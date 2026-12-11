set search_path = public, extensions;
-- A tonight route drops displays whose season dates (`starts_on`, `ends_on`) leave tonight out. Same arguments as
-- 0040, so the previous release's call is unchanged.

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
  -- Tonight's date in Minnesota, from noon to noon, so a show ending today stays on its route after midnight.
  v_night date := (trend_since() at time zone 'America/Chicago')::date;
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
      and not (coalesce(p_tonight, false) and coalesce(d.starts_on > v_night or d.ends_on < v_night, false))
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
