-- Filter chips: the map and the near lists take the same filters, written out in both so the
-- planner sees them ("new" is posted in the last 7 days). Both still run as the caller, so the
-- displays read policy applies.

drop function if exists displays_in_bbox(float8, float8, float8, float8, season, int);
drop function if exists nearby_displays(float8, float8, float8, boolean, int, season);

create or replace function displays_in_bbox(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8,
  p_season season default 'christmas', p_year int default null,
  p_tags text[] default '{}', p_lit_only boolean default false, p_photos boolean default false,
  p_new boolean default false, p_owner boolean default false, p_top boolean default false)
returns table (id uuid, slug text, title text, lng float8, lat float8,
               lit_state text, confirmed boolean, like_count int, thumb text)
language sql stable
set search_path = public, extensions
as $$
  with v as (
    select d.*, p.path_thumb,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
             else 'unknown'
           end as lit
    from displays d
    left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= coalesce(p_year, extract(year from now())::int) - 1
      and d.location && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::geography
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_photos or p.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_id is not null)
  ), kept as (
    select v.* from v where not p_lit_only or v.lit = 'lit'
  ), shown as (
    -- Without top rated the first 2,000 in view do, unsorted, so a wide view stops early.
    (select k.*, null::float8 as score from kept k where not p_top limit 2000)
    union all
    -- Top rated keeps the 100 best in view, so the map shows only the standouts.
    (select k.*, coalesce(s.score, 0) from kept k left join display_scores s on s.display_id = k.id
     where p_top order by coalesce(s.score, 0) desc, k.id limit 100)
  )
  select w.id, w.slug, w.title, st_x(w.location::geometry), st_y(w.location::geometry), w.lit,
         w.confirmed_year >= coalesce(p_year, extract(year from now())::int), w.like_count, w.path_thumb
  from shown w
  order by w.score desc nulls last;
$$;

create or replace function nearby_displays(
  p_lng float8, p_lat float8, p_miles float8 default 5, p_lit_only boolean default false,
  p_limit int default 20, p_season season default 'christmas',
  p_tags text[] default '{}', p_photos boolean default false, p_new boolean default false,
  p_owner boolean default false, p_top boolean default false)
returns table (id uuid, slug text, title text, lng float8, lat float8,
               lit_state text, confirmed boolean, like_count int, thumb text, meters float8)
language sql stable
set search_path = public, extensions
as $$
  with here as (select st_point(p_lng, p_lat, 4326)::geography as g),
  near as (
    select d.*, p.path_thumb,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
             else 'unknown'
           end as lit,
           st_distance(d.location, here.g) as dist
    from displays d
    cross join here
    left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= extract(year from now())::int - 1
      and st_dwithin(d.location, here.g, least(greatest(p_miles, 0), 25) * 1609.344)
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_photos or p.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_id is not null)
  ),
  kept as (
    select n.*
    from near n
    left join display_scores s on s.display_id = n.id
    where not p_lit_only or n.lit = 'lit'
    -- Top rated keeps the best within the distance; the list still reads nearest first.
    order by case when p_top then coalesce(s.score, 0) end desc nulls last, n.dist, n.id
    limit least(greatest(p_limit, 1), 50)
  )
  select k.id, k.slug, k.title, st_x(k.location::geometry), st_y(k.location::geometry),
         k.lit, k.confirmed_year >= extract(year from now())::int, k.like_count, k.path_thumb, k.dist
  from kept k
  order by k.dist, k.id;
$$;

-- City contest entries come from the cities' contest maps: only moderators (and the owner's own
-- scripts, which run with no signed-in user) set or clear the contest tag.
create or replace function keep_contest_tag() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is null or is_moderator() then return new; end if;
  new.tags := array_remove(new.tags, 'contest');
  if tg_op = 'UPDATE' and 'contest' = any(old.tags) then new.tags := array_append(new.tags, 'contest'); end if;
  return new;
end $$;
revoke execute on function keep_contest_tag() from public, anon, authenticated;
create trigger displays_contest_tag before insert or update of tags on displays
  for each row execute function keep_contest_tag();

grant execute on function displays_in_bbox(float8, float8, float8, float8, season, int, text[], boolean, boolean, boolean, boolean, boolean) to anon, authenticated;
grant execute on function nearby_displays(float8, float8, float8, boolean, int, season, text[], boolean, boolean, boolean, boolean) to anon, authenticated;
