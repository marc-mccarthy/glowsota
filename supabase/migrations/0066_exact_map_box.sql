-- Same as 0040's displays_in_bbox, except that the view is a longitude and latitude box, as the map files are cut, so an
-- email account's map counts the same displays as a signed-out visitor's.
set search_path = public, extensions;

create or replace function displays_in_bbox(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8,
  p_season season default 'christmas', p_year int default null, p_tags text[] default '{}',
  p_lit_only boolean default false, p_photos boolean default false, p_new boolean default false,
  p_owner boolean default false, p_top boolean default false)
returns table (id uuid, slug text, title text, lng float8, lat float8, lit_state text,
               confirmed boolean, like_count int, thumb text)
language plpgsql stable security definer
set search_path = public, extensions
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
begin
  return query
  with v as not materialized (
    select d.id, d.slug, d.title, d.location, d.confirmed_year, d.like_count, d.path_thumb,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
             else 'unknown'
           end as lit
    from shown_displays d
    where d.season = p_season
      and d.confirmed_year >= coalesce(p_year, (select season_year())) - 1
      and d.location && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::geography
      -- The geography box above reaches past the view's edges (over 1 km on a metro view), so the exact longitude and
      -- latitude test follows, as the map files are cut.
      and st_x(d.location::geometry) between min_lng and max_lng and st_y(d.location::geometry) between min_lat and max_lat
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_photos or d.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_listed)
  ),
  -- Top rated first tries the 2,000 best scores; it stands when its last pick beats every score left out and 0.
  best as materialized (
    select s.display_id, s.score from display_scores s where p_top order by s.score desc limit 2000
  ), scored as (
    select v.*, b.score from best b join v on v.id = b.display_id
    where not p_lit_only or v.lit = 'lit'
    order by b.score desc, v.id
    limit 100
  ), scored_ok as (
    select count(*) = 100 and min(c.score) > 0
           and ((select count(*) from best) < 2000 or min(c.score) > (select min(b.score) from best b)) as ok
    from scored c
  ), shown as (
    -- Without top rated the first 2,000 in view do, unsorted, so a wide view stops early.
    (select v.*, null::float8 as score from v where not p_top and (not p_lit_only or v.lit = 'lit') limit 2000)
    union all
    -- Top rated keeps the 100 best in view, so the map shows only the standouts.
    (select c.* from scored c where (select ok from scored_ok))
    union all
    (select v.*, coalesce(s.score, 0) from v left join display_scores s on s.display_id = v.id
     where p_top and not coalesce((select ok from scored_ok), false) and (not p_lit_only or v.lit = 'lit')
     order by coalesce(s.score, 0) desc, v.id limit 100)
  )
  select w.id, w.slug, w.title, st_x(w.location::geometry), st_y(w.location::geometry), w.lit,
         w.confirmed_year >= coalesce(p_year, (select season_year())), w.like_count, w.path_thumb
  from shown w
  order by w.score desc nulls last;
end $$;
