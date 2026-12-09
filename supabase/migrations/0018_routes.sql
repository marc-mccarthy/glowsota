set search_path = public, extensions;
-- Route planner stops: live displays in an area, with the displays on a hot street folded into
-- one stop for the street, so a bright block is one stop and its houses are never counted twice.

-- p_area is GeoJSON (a point, a line or a polygon) and p_meters the distance around it:
-- a map view is its polygon with 0, "around me" a point with the distance chip, and "start to
-- finish" the line between them with the detour. The best p_limit stops for the goal come back.
create or replace function route_candidates(
  p_area jsonb, p_meters float8 default 0, p_goal text default 'popular',
  p_season season default 'christmas', p_limit int default 60)
returns table (kind text, id text, slug text, title text, city text, lng float8, lat float8,
               displays int, lit int, popular float8, lights float8)
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare
  v_area geometry;
begin
  if p_goal is null or p_goal not in ('popular', 'lights') then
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
  -- About 125 miles across: a whole metro or a long drive, never a country.
  if st_length(st_boundingdiagonal(v_area)::geography) > 200000 then
    raise exception 'Zoom in to plan a route: the area is too big';
  end if;

  return query
  with d as (
    select d.id, d.slug, d.title, d.city, d.location, d.street_segment_id,
           coalesce(d.last_lit_at > now() - interval '12 hours'
             and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at), false) as lit,
           coalesce(s.score, 0)::float8 as score
    from displays d
    left join display_scores s on s.display_id = d.id
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= season_year() - 1
      and st_dwithin(d.location, v_area::geography, least(greatest(coalesce(p_meters, 0), 0), 25 * 1609.344))
  ),
  on_street as (
    select d.street_segment_id as sid, count(*)::int as n, count(*) filter (where d.lit)::int as n_lit,
           sum(d.score)::float8 as score
    from d
    join hot_streets h on h.id = d.street_segment_id and h.season = p_season
    group by d.street_segment_id
  ),
  stops as (
    select 'street'::text as kind, h.id::text as id, null::text as slug, h.name as title, h.city,
           st_x(m.pt) as lng, st_y(m.pt) as lat,
           o.n as displays, o.n_lit as lit, o.score as popular, (o.n + o.n_lit)::float8 as lights
    from on_street o
    join hot_streets h on h.id = o.sid and h.season = p_season
    cross join lateral (select st_closestpoint(h.geom, st_centroid(h.geom)) as pt) m
    union all
    select 'display', d.id::text, d.slug, d.title, d.city,
           st_x(d.location::geometry), st_y(d.location::geometry),
           1, d.lit::int, d.score, (1 + d.lit::int)::float8
    from d
    where d.street_segment_id is null or d.street_segment_id not in (select o.sid from on_street o)
  )
  select s.kind, s.id, s.slug, s.title, s.city, s.lng, s.lat, s.displays, s.lit, s.popular, s.lights
  from stops s
  order by case when p_goal = 'lights' then s.lights else s.popular end desc,
           case when p_goal = 'lights' then s.popular else s.lights end desc, s.id
  limit least(greatest(coalesce(p_limit, 60), 1), 100);
end $$;

grant execute on function route_candidates(jsonb, float8, text, season, int) to anon, authenticated;
