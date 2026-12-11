-- Near me reads shown_displays as security definer, like the map, so row security no longer keeps the tag and other
-- filters off their indexes; same arguments and rows as 0040.
set search_path = public, extensions;

create or replace function nearby_displays(
  p_lng float8, p_lat float8, p_miles float8 default 5, p_lit_only boolean default false,
  p_limit int default 20, p_season season default 'christmas', p_tags text[] default '{}',
  p_photos boolean default false, p_new boolean default false, p_owner boolean default false,
  p_top boolean default false)
returns table (id uuid, slug text, title text, lng float8, lat float8, lit_state text,
               confirmed boolean, like_count int, thumb text, meters float8)
language plpgsql stable security definer
set search_path = public, extensions
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
begin
  return query
  with here as not materialized (
    select st_point(p_lng, p_lat, 4326)::geography as g, least(greatest(p_miles, 0), 25) * 1609.344 as r
  ),
  shown as not materialized (
    select d.id, d.slug, d.title, d.location, d.confirmed_year, d.like_count, d.path_thumb,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
             else 'unknown'
           end as lit
    from shown_displays d
    where d.season = p_season
      and d.confirmed_year >= (select season_year()) - 1
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_lit_only or (d.last_lit_at > now() - interval '12 hours'
                              and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at)))
      and (not p_photos or d.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_listed)
  ),
  -- <-> walks the spatial index nearest first.
  walk as (
    select s.*, s.location <-> h.g as near, st_distance(s.location, h.g) as dist
    from shown s, here h
    where not p_top
    order by s.location <-> h.g
    limit least(greatest(p_limit, 1), 50) * 2 + 20
  ),
  picked as (
    select w.* from walk w, here h
    where st_dwithin(w.location, h.g, h.r)
    order by w.dist, w.id
    limit least(greatest(p_limit, 1), 50)
  ),
  -- <-> is sphere distance and WGS84 spheroid distance is never under 0.994 of it, so no display past the walk can rank.
  complete as (
    select (select count(*) from walk) < least(greatest(p_limit, 1), 50) * 2 + 20
        or (select case when count(*) = least(greatest(p_limit, 1), 50) then max(p.dist) else (select r from here) end
            from picked p) < 0.99 * (select max(w.near) from walk w) as ok
  ),
  by_distance as (
    select p.id, p.slug, p.title, p.location, p.confirmed_year, p.like_count, p.path_thumb, p.lit, p.dist
    from picked p
    where (select ok from complete)
    union all
    (select s.*, st_distance(s.location, h.g) as dist
     from shown s, here h
     where not p_top and not coalesce((select ok from complete), false)
       and st_dwithin(s.location, h.g, h.r)
     order by dist, s.id
     limit least(greatest(p_limit, 1), 50))
  ),
  -- Top rated first tries the 2,000 best scores; it stands when its last pick beats every score left out and 0.
  best as materialized (
    select sc.display_id, sc.score from display_scores sc where p_top order by sc.score desc limit 2000
  ),
  scored as (
    select s.*, st_distance(s.location, h.g) as dist, b.score
    from best b
    join shown s on s.id = b.display_id
    cross join here h
    where st_dwithin(s.location, h.g, h.r)
    order by b.score desc, dist, s.id
    limit least(greatest(p_limit, 1), 50)
  ),
  scored_ok as (
    select count(*) = least(greatest(p_limit, 1), 50) and min(c.score) > 0
           and ((select count(*) from best) < 2000 or min(c.score) > (select min(b.score) from best b)) as ok
    from scored c
  ),
  -- st_dwithin spelled out as its box test and check, so the planner sees how many rows the radius keeps.
  by_score as (
    select c.id, c.slug, c.title, c.location, c.confirmed_year, c.like_count, c.path_thumb, c.lit, c.dist
    from scored c
    where (select ok from scored_ok)
    union all
    (select s.id, s.slug, s.title, s.location, s.confirmed_year, s.like_count, s.path_thumb, s.lit,
            st_distance(s.location, h.g) as dist
     from shown s
     left join display_scores sc on sc.display_id = s.id
     cross join here h
     where p_top and not coalesce((select ok from scored_ok), false)
       and s.location && _st_expand(h.g, h.r) and _st_dwithin(s.location, h.g, h.r, true)
     order by coalesce(sc.score, 0) desc, dist, s.id
     limit least(greatest(p_limit, 1), 50))
  ),
  kept as (
    select b.id, b.slug, b.title, b.location, b.confirmed_year, b.like_count, b.path_thumb, b.lit, b.dist from by_distance b
    union all
    select b.id, b.slug, b.title, b.location, b.confirmed_year, b.like_count, b.path_thumb, b.lit, b.dist from by_score b
  )
  select k.id, k.slug, k.title, st_x(k.location::geometry), st_y(k.location::geometry),
         k.lit, k.confirmed_year >= (select season_year()), k.like_count, k.path_thumb, k.dist
  from kept k
  order by k.dist, k.id;
end $$;
