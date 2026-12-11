-- Keeps every map, list, city and route query fast at 100,000 displays: same results, cheaper plans.
-- Row security keeps indexes out of filters that are not leakproof, so the map, heat, search and city reads run as
-- security definer over shown_displays, the live branch of the displays and photos read policies. They are plpgsql
-- with force_custom_plan, so every call plans for its own view and filters on every Postgres version.
set search_path = public, extensions;

-- Live displays and their cover thumbnails as the caller may see them; only security definer reads use it.
create view shown_displays with (security_invoker = true) as
  select d.id, d.slug, d.title, d.city, d.state, d.city_slug, d.location, d.season, d.confirmed_year, d.tags,
         d.like_count, d.created_at, d.owner_listed, d.last_lit_at, d.last_dark_at, p.path_thumb
  from displays d
  left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
    and (p.user_id not in (select blocked_ids()) or home_photo(p.id))
  where d.status = 'live'
    and (d.created_by not in (select blocked_ids()) or d.home_of is not null);
revoke all on shown_displays from public, anon, authenticated;

create or replace function nearby_displays(
  p_lng float8, p_lat float8, p_miles float8 default 5, p_lit_only boolean default false,
  p_limit int default 20, p_season season default 'christmas', p_tags text[] default '{}',
  p_photos boolean default false, p_new boolean default false, p_owner boolean default false,
  p_top boolean default false)
returns table (id uuid, slug text, title text, lng float8, lat float8, lit_state text,
               confirmed boolean, like_count int, thumb text, meters float8)
language plpgsql stable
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
    select d.id, d.slug, d.title, d.location, d.confirmed_year, d.like_count, p.path_thumb,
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
      and d.confirmed_year >= (select season_year()) - 1
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_lit_only or (d.last_lit_at > now() - interval '12 hours'
                              and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at)))
      and (not p_photos or p.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_listed)
  ),
  -- Row security keeps the spatial index out of filters, but <-> can still walk it nearest first.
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

create index if not exists displays_live_id on displays (id) where status = 'live';

-- One display's count from recent_people(), so trending reads only the displays it walks; cost keeps it the last filter.
create or replace function recent_people_at(p_display uuid)
returns int
language sql stable security definer
set search_path = public
cost 10000
as $$
  select r.people
  from recent_people_counts r
  join displays d on d.id = r.display_id and d.status = 'live'
  where r.display_id = p_display;
$$;
revoke execute on function recent_people_at(uuid) from public;
grant execute on function recent_people_at(uuid) to anon, authenticated;

create or replace function trending_near(
  p_lng float8, p_lat float8, p_miles float8 default 5, p_season season default 'christmas',
  p_tags text[] default '{}', p_lit_only boolean default false, p_photos boolean default false,
  p_new boolean default false, p_owner boolean default false, p_limit int default 5)
returns table (id uuid, slug text, title text, lng float8, lat float8, lit_state text,
               confirmed boolean, like_count int, thumb text, meters float8, people int)
language plpgsql stable
set search_path = public, extensions
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
begin
  return query
  with here as not materialized (
    select st_point(p_lng, p_lat, 4326)::geography as g, least(greatest(p_miles, 0), 25) * 1609.344 as r
  ),
  -- First tries the 2,000 best scores; it stands when its last pick beats every score left out and 0.
  best as materialized (
    select sc.display_id, sc.score from display_scores sc order by sc.score desc limit 2000
  ),
  walked as (
    select n.* from (
      select d.id, d.slug, d.title, d.location, d.confirmed_year, d.like_count, p.path_thumb, rp.people,
             case
               when d.last_lit_at > now() - interval '12 hours'
                    and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
               when d.last_dark_at > now() - interval '12 hours' then 'dark'
               else 'unknown'
             end as lit,
             st_distance(d.location, h.g) as dist, b.score
      from best b
      join displays d on d.id = b.display_id
      cross join here h
      cross join lateral (select recent_people_at(d.id) as people) rp
      left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
      where d.status = 'live'
        and d.season = p_season
        and d.confirmed_year >= (select season_year()) - 1
        and st_dwithin(d.location, h.g, h.r)
        and d.tags @> coalesce(p_tags, '{}')
        and (not p_photos or p.path_thumb is not null)
        and (not p_new or d.created_at > now() - interval '7 days')
        and (not p_owner or d.owner_listed)
        and rp.people is not null
    ) n
    where n.lit <> 'dark' and (not p_lit_only or n.lit = 'lit')
    order by n.score desc, n.people desc, n.dist, n.id
    limit least(greatest(p_limit, 1), 20)
  ),
  walked_ok as (
    select count(*) = least(greatest(p_limit, 1), 20) and min(w.score) > 0
           and ((select count(*) from best) < 2000 or min(w.score) > (select min(b.score) from best b)) as ok
    from walked w
  ),
  busy as (select r.display_id, r.people from recent_people() r),
  near as (
    select d.id, d.slug, d.title, d.location, d.confirmed_year, d.like_count,
           p.path_thumb, b.people, coalesce(sc.score, 0) as score,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
             else 'unknown'
           end as lit,
           st_distance(d.location, h.g) as dist
    from busy b
    join displays d on d.id = b.display_id
    cross join here h
    left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
    left join display_scores sc on sc.display_id = d.id
    where not coalesce((select ok from walked_ok), false)
      and d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= (select season_year()) - 1
      -- st_dwithin spelled out as its box test and check, so the planner sees how many rows the radius keeps.
      and d.location && _st_expand(h.g, h.r) and _st_dwithin(d.location, h.g, h.r, true)
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_photos or p.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_listed)
  ),
  picked as (
    select w.id, w.slug, w.title, w.location, w.confirmed_year, w.like_count, w.path_thumb, w.lit, w.dist, w.people, w.score
    from walked w
    where (select ok from walked_ok)
    union all
    (select n.id, n.slug, n.title, n.location, n.confirmed_year, n.like_count, n.path_thumb, n.lit, n.dist, n.people, n.score
     from near n
     where n.lit <> 'dark' and (not p_lit_only or n.lit = 'lit')
     order by n.score desc, n.people desc, n.dist, n.id
     limit least(greatest(p_limit, 1), 20))
  )
  select t.id, t.slug, t.title, st_x(t.location::geometry), st_y(t.location::geometry),
         t.lit, t.confirmed_year >= (select season_year()), t.like_count, t.path_thumb, t.dist, t.people
  from picked t
  order by t.score desc, t.people desc, t.dist, t.id;
end $$;

create index if not exists hot_streets_geog on hot_streets using gist ((geom::geography));
create index if not exists hot_streets_glow on hot_streets (season, glow_score desc);

create or replace function hot_streets_near(
  p_lng float8, p_lat float8, p_miles float8 default 5, p_season season default 'christmas', p_limit int default 5)
returns table (id bigint, name text, city text, display_count int, lit_tonight int, glow_score int,
               lng float8, lat float8, meters float8)
language plpgsql stable security definer
set search_path = public, extensions
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
begin
  return query
  with o as not materialized (
    select st_point(p_lng, p_lat, 4326)::geography as g, least(greatest(p_miles, 0), 25) * 1609.344 as r
  ),
  -- st_dwithin spelled out as its box test and check, so the planner sees how many blocks the radius keeps.
  near as not materialized (
    select h.*, st_distance(h.geom::geography, o.g) as meters
    from hot_streets h, o
    where h.season = p_season
      and h.geom::geography && _st_expand(o.g, o.r) and _st_dwithin(h.geom::geography, o.g, o.r, true)
  ),
  -- The brightest blocks in reach set a floor; once blocks at or above it cover enough streets, dimmer ones cannot place.
  bright as (
    select n.glow_score from near n order by n.glow_score desc limit least(greatest(p_limit, 1), 20) * 10
  ),
  floor as (
    select case when count(*) = least(greatest(p_limit, 1), 20) * 10 then min(b.glow_score) end as v from bright b
  ),
  -- A long street is many blocks; it is listed once, at its brightest block.
  best_bright as (
    select distinct on (coalesce(n.name, n.id::text), n.city) n.*
    from near n
    where (select v from floor) is not null and (n.glow_score >= (select v from floor) or n.glow_score is null)
    order by coalesce(n.name, n.id::text), n.city, n.glow_score desc, n.meters, n.id
  ),
  bright_ok as (select count(*) >= least(greatest(p_limit, 1), 20) as v from best_bright),
  best as (
    select * from best_bright where (select v from bright_ok)
    union all
    (select distinct on (coalesce(n.name, n.id::text), n.city) n.*
     from near n
     where not (select v from bright_ok)
     order by coalesce(n.name, n.id::text), n.city, n.glow_score desc, n.meters, n.id)
  )
  select b.id, b.name, b.city, b.display_count, b.lit_tonight, b.glow_score,
         st_x(m.pt), st_y(m.pt), b.meters
  from best b, lateral (select st_closestpoint(b.geom, st_centroid(b.geom)) as pt) m
  order by b.glow_score desc, b.meters, b.id
  limit least(greatest(p_limit, 1), 20);
end $$;

create or replace function city_page(p_state text, p_city text, p_season season default 'christmas')
returns jsonb
language plpgsql stable security definer
set search_path = public, extensions
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
begin
  return (
    with d as (
      select d.id, d.slug, d.title, d.city, d.tags, d.like_count, d.confirmed_year, d.created_at, d.location,
             d.path_thumb, coalesce(s.score, 0) as score,
             case
               when d.last_lit_at > now() - interval '12 hours'
                    and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
               when d.last_dark_at > now() - interval '12 hours' then 'dark'
               else 'unknown'
             end as lit
      from shown_displays d
      left join display_scores s on s.display_id = d.id
      where d.season = p_season
        and d.confirmed_year >= (select season_year()) - 1
        and d.state = upper(btrim(p_state)) and d.city_slug = city_slug(p_city)
    ), top as (
      select t.*, st_x(t.location::geometry) as lng, st_y(t.location::geometry) as lat
      from (select * from d order by d.score desc, d.like_count desc, d.created_at, d.id limit 20) t
    )
    select jsonb_build_object(
      -- The most common spelling, ties to the first in order, as mode() does; counted per spelling before the regexp.
      'name', (select n.name
               from (select btrim(regexp_replace(c.city, ',\s*[A-Za-z]{2}\s*$', '')) as name, sum(c.n) as n
                     from (select d.city, count(*) as n from d group by d.city) c
                     group by 1) n
               order by n.n desc, n.name
               limit 1),
      'state', upper(btrim(p_state)),
      'slug', city_slug(p_city),
      'display_count', (select count(*) from d),
      'lit_tonight', (select count(*) from d where d.lit = 'lit'),
      'contest_count', (select count(*) from d where 'contest' = any(d.tags)),
      'bounds', (select jsonb_build_array(min(t.lng), min(t.lat), max(t.lng), max(t.lat)) from top t),
      'top', (select jsonb_agg(jsonb_build_object(
                'id', t.id, 'slug', t.slug, 'title', t.title, 'lng', t.lng, 'lat', t.lat, 'lit_state', t.lit,
                'confirmed', t.confirmed_year >= (select season_year()), 'like_count', t.like_count, 'thumb', t.path_thumb)
                order by t.score desc, t.like_count desc, t.created_at, t.id)
              from top t))
    where exists (select 1 from d)
  );
end $$;

-- season_year() sits in a subquery wherever it filters rows, so it runs once per query instead of once per display.
create or replace function city_segments(p_state text, p_city text, p_season season)
returns table (sid bigint)
language sql stable
set search_path = public
as $$
  select distinct d.street_segment_id
  from displays d
  where d.status = 'live' and d.season = p_season
    and d.state = upper(btrim(p_state)) and d.city_slug = city_slug(p_city)
    and d.confirmed_year >= (select season_year()) - 1
    and d.street_segment_id is not null;
$$;

create or replace function best_block(p_state text, p_city text, p_season season default 'christmas')
returns table (id bigint, name text, display_count int, lit_tonight int, score float8, lng float8, lat float8)
language plpgsql stable security definer
set search_path = public, extensions
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
begin
  return query
  with seg as materialized (
    select h.id, h.name, h.display_count, h.lit_tonight, h.geom,
           (select coalesce(sum(s.score), 0) from displays d join display_scores s on s.display_id = d.id
             where d.street_segment_id = h.id and d.status = 'live' and d.season = p_season
               and d.confirmed_year >= (select season_year()) - 1) as score
    from city_segments(p_state, p_city, p_season) c
    join hot_streets h on h.id = c.sid and h.season = p_season
  )
  select g.id, g.name, g.display_count, g.lit_tonight, g.score, st_x(m.pt), st_y(m.pt)
  from seg g, lateral (select st_closestpoint(g.geom, st_centroid(g.geom)) as pt) m
  where g.score > 0
  order by g.score desc, g.display_count desc, g.id
  limit 1;
end $$;

-- Ranks on the few columns the order needs and fetches names, points and hours only for the stops returned.
create or replace function route_stops(p_area jsonb, p_meters double precision default 0, p_goal text default 'popular',
  p_season season default 'christmas', p_limit integer default 60, p_tonight boolean default false)
returns table (kind text, id text, slug text, title text, city text, lng double precision, lat double precision,
               displays integer, lit integer, popular double precision, lights double precision,
               lights_on text, lights_off text)
language plpgsql stable security definer
set search_path = public, extensions
-- A plan cached for one area is slow for another, so each call plans for its own area.
set plan_cache_mode = force_custom_plan
as $$
declare
  v_area geometry;
begin
  if p_goal is null or p_goal not in ('popular', 'lights', 'date') then
    raise exception 'Unknown route goal: %', p_goal;
  end if;
  begin
    v_area := st_setsrid(st_geomfromgeojson(p_area::text), 4326);
  exception when others then
    raise exception 'The route area is not a point, line or polygon';
  end;
  if v_area is null or geometrytype(v_area) not in ('POINT', 'LINESTRING', 'POLYGON') then
    raise exception 'The route area is not a point, line or polygon';
  end if;
  if st_length(st_boundingdiagonal(v_area)::geography) > 200000 then
    raise exception 'Zoom in to plan a route: the area is too big';
  end if;

  return query
  with d as (
    select d.id, d.street_segment_id,
           coalesce(d.last_lit_at > now() - interval '12 hours'
             and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at), false) as lit,
           case when f.favored then 2 * coalesce(s.score, 0) + 1 else coalesce(s.score, 0) end::float8 as score
    from displays d
    left join display_scores s on s.display_id = d.id
    cross join lateral (select p_goal = 'date' and d.tags && array['walk_through', 'photo_spot'] as favored) f
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= (select season_year()) - case when coalesce(p_tonight, false) then 0 else 1 end
      and not (coalesce(p_tonight, false) and coalesce(d.last_dark_at > now() - interval '12 hours'
             and (d.last_lit_at is null or d.last_dark_at >= d.last_lit_at), false))
      and (d.created_by not in (select blocked_ids()) or d.home_of is not null)
      -- st_dwithin spelled out as its box test and check, so the planner sees how many rows the area keeps.
      and d.location && _st_expand(v_area::geography, least(greatest(coalesce(p_meters, 0), 0), 25 * 1609.344))
      and _st_dwithin(d.location, v_area::geography, least(greatest(coalesce(p_meters, 0), 0), 25 * 1609.344), true)
  ),
  on_street as (
    select d.street_segment_id as sid, count(*)::int as n, count(*) filter (where d.lit)::int as n_lit,
           sum(d.score)::float8 as score
    from d
    join hot_streets h on h.id = d.street_segment_id and h.season = p_season
    group by d.street_segment_id
  ),
  stops as (
    select 'street'::text as kind, o.sid::text as id, o.sid, null::uuid as did,
           o.n as displays, o.n_lit as lit, o.score as popular, (o.n + o.n_lit)::float8 as lights
    from on_street o
    union all
    select 'display', d.id::text, null, d.id, 1, d.lit::int, d.score, (1 + d.lit::int)::float8
    from d
    where d.street_segment_id is null or d.street_segment_id not in (select o.sid from on_street o)
  ),
  top as (
    select s.* from stops s
    order by case when p_goal = 'lights' then s.lights else s.popular end desc,
             case when p_goal = 'lights' then s.popular else s.lights end desc, s.id
    limit least(greatest(coalesce(p_limit, 60), 1), 100)
  )
  select t.kind, t.id, x.slug, coalesce(h.name, x.title), coalesce(h.city, x.city),
         coalesce(st_x(m.pt), st_x(x.location::geometry)), coalesce(st_y(m.pt), st_y(x.location::geometry)),
         t.displays, t.lit, t.popular, t.lights,
         to_char(x.lights_on, 'HH24:MI'), to_char(x.lights_off, 'HH24:MI')
  from top t
  left join hot_streets h on h.id = t.sid and h.season = p_season
  left join displays x on x.id = t.did
  left join lateral (select st_closestpoint(h.geom, st_centroid(h.geom)) as pt) m on t.kind = 'street'
  order by case when p_goal = 'lights' then t.lights else t.popular end desc,
           case when p_goal = 'lights' then t.popular else t.lights end desc, t.id;
end $$;

create or replace function search_displays(
  p_query text, p_lng float8 default null, p_lat float8 default null, p_season season default 'christmas')
returns table (slug text, title text, city text, lng float8, lat float8)
language plpgsql stable security definer
set search_path = public, extensions
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
begin
  return query
  with q as (
    select replace(replace(replace(lower(trim(p_query)), '\', '\\'), '%', '\%'), '_', '\_') as pattern,
           char_length(trim(p_query)) as len
  )
  select d.slug, d.title, d.city, st_x(d.location::geometry), st_y(d.location::geometry)
  from shown_displays d, q
  where q.len >= 3
    and d.season = p_season
    and d.confirmed_year >= (select season_year()) - 1
    and lower(d.title) like '%' || q.pattern || '%'
  -- Sphere distance, as <-> gives, without the index walk the title filter has already replaced.
  order by lower(d.title) like q.pattern || '%' desc,
           case when p_lng is null or p_lat is null then 0
                else st_distance(d.location, st_point(p_lng, p_lat, 4326)::geography, false) end,
           d.like_count desc,
           d.title
  limit 5;
end $$;

create or replace function display_heat(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8, p_cell float8,
  p_season season default 'christmas', p_tags text[] default '{}', p_lit_only boolean default false,
  p_photos boolean default false, p_new boolean default false, p_owner boolean default false)
returns table (lng float8, lat float8, n int)
language plpgsql stable security definer
set search_path = public, extensions
set plan_cache_mode = force_custom_plan
as $$
declare
  v_area float8 := abs(max_lng - min_lng) * abs(max_lat - min_lat);
begin
  if v_area is null or v_area > 1000 then
    raise exception 'Zoom in to see the heat map' using errcode = '22023';
  end if;
  return query
  with cells as (
    select st_snaptogrid(d.location::geometry, greatest(p_cell, 0.0005, sqrt(v_area) / 100)) as g, count(*)::int as n
    from shown_displays d
    where d.season = p_season
      and d.confirmed_year >= (select season_year()) - 1
      and d.location && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::geography
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_lit_only or (d.last_lit_at > now() - interval '12 hours'
                              and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at)))
      and (not p_photos or d.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_listed)
    group by 1
  )
  select st_x(c.g), st_y(c.g), c.n from cells c order by c.n desc limit 5000;
end $$;

-- The same score in float8: extract() returns numeric, and power() on numeric took seconds over every star.
create or replace function compute_display_scores(p_at timestamptz default now())
returns table (display_id uuid, score float8)
language sql stable
set search_path = public
as $$
  with stars as (
    select l.display_id, sum(power(0.5::float8, extract(epoch from p_at - l.created_at)::float8 / 86400 / 60)) as pts
    from likes l
    where l.created_at <= p_at
    group by l.display_id
  ), lit as (
    select c.display_id, sum(0.5 * power(0.5::float8, extract(epoch from p_at - c.at)::float8 / 86400 / 60)) as pts
    from (select ch.display_id, max(ch.created_at) as at
          from checkins ch
          where ch.state = 'lit' and ch.created_at >= season_start(p_at) and ch.created_at <= p_at
          group by ch.display_id, ch.user_id, ch.created_at::date) c
    group by c.display_id
  ), pics as (
    select p.display_id, 0.5 * least(count(*), 3) as pts
    from photos p
    where p.moderation = 'approved'
    group by p.display_id
  )
  select d.id, coalesce(s.pts, 0) + coalesce(l.pts, 0) + coalesce(p.pts, 0)
  from displays d
  left join stars s on s.display_id = d.id
  left join lit l on l.display_id = d.id
  left join pics p on p.display_id = d.id
  where d.status = 'live';
$$;
