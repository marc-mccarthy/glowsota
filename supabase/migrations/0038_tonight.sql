set search_path = public, extensions;

-- Tonight in one tap: when the lights are on each night, in the display's local time. Null means not
-- known, which the app counts as dusk to 10 p.m.
alter table displays add column lights_on time, add column lights_off time;
grant select (lights_on, lights_off) on displays to anon, authenticated;

create function set_lights_times(p_display uuid, p_on time, p_off time)
returns void language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  if p_on is not null and p_on = p_off then raise exception 'The lights cannot go off when they come on'; end if;
  update displays set lights_on = p_on, lights_off = p_off, updated_at = now()
   where id = p_display and owner_id = auth.uid() and status in ('live', 'pending');
  if not found then raise exception 'owners only'; end if;
end $$;
revoke execute on function set_lights_times(uuid, time, time) from public, anon;
grant execute on function set_lights_times(uuid, time, time) to authenticated;

-- create_display plus the nightly times, under a new name so the previous release's create_display calls
-- keep working; drop create_display a release later.
create function post_display(p_title text, p_description text, p_lng double precision, p_lat double precision, p_address text, p_city text, p_zip text DEFAULT NULL::text, p_tags text[] DEFAULT '{}'::text[], p_hours text DEFAULT NULL::text, p_season season DEFAULT 'christmas'::season, p_address_source text DEFAULT 'pin'::text, p_self boolean DEFAULT false, p_lights_on time DEFAULT NULL, p_lights_off time DEFAULT NULL)
 RETURNS TABLE(id uuid, slug text, status display_status)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v record;
begin
  if p_lights_on is not null and p_lights_on = p_lights_off then
    raise exception 'The lights cannot go off when they come on';
  end if;
  select c.id, c.slug, c.status into v
    from create_display(p_title, p_description, p_lng, p_lat, p_address, p_city, p_zip, p_tags, p_hours, p_season,
                        p_address_source, p_self) c;
  -- Only a listing this call made: a revived one keeps its owner's times.
  update displays d set lights_on = p_lights_on, lights_off = p_lights_off where d.id = v.id and d.created_at = now();
  return query select v.id, v.slug, v.status;
end $function$;
revoke execute on function post_display(text, text, float8, float8, text, text, text, text[], text, season, text, boolean, time, time) from public, anon;
grant execute on function post_display(text, text, float8, float8, text, text, text, text[], text, season, text, boolean, time, time) to authenticated;

-- 0030's route_candidates plus each display's nightly times; with p_tonight, only displays confirmed this
-- season and not seen dark tonight. A new name, so the previous release keeps route_candidates; drop it a
-- release later.
create function route_stops(p_area jsonb, p_meters double precision DEFAULT 0, p_goal text DEFAULT 'popular'::text, p_season season DEFAULT 'christmas'::season, p_limit integer DEFAULT 60, p_tonight boolean DEFAULT false)
 RETURNS TABLE(kind text, id text, slug text, title text, city text, lng double precision, lat double precision, displays integer, lit integer, popular double precision, lights double precision, lights_on text, lights_off text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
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
  if st_length(st_boundingdiagonal(v_area)::geography) > 200000 then
    raise exception 'Zoom in to plan a route: the area is too big';
  end if;

  return query
  with d as (
    select d.id, d.slug, d.title, d.city, d.location, d.street_segment_id, d.lights_on, d.lights_off,
           coalesce(d.last_lit_at > now() - interval '12 hours'
             and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at), false) as lit,
           coalesce(s.score, 0)::float8 as score
    from displays d
    left join display_scores s on s.display_id = d.id
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= season_year() - case when coalesce(p_tonight, false) then 0 else 1 end
      and not (coalesce(p_tonight, false) and coalesce(d.last_dark_at > now() - interval '12 hours'
             and (d.last_lit_at is null or d.last_dark_at >= d.last_lit_at), false))
      and (d.created_by not in (select blocked_ids()) or d.home_of is not null)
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
           o.n as displays, o.n_lit as lit, o.score as popular, (o.n + o.n_lit)::float8 as lights,
           null::text as lights_on, null::text as lights_off
    from on_street o
    join hot_streets h on h.id = o.sid and h.season = p_season
    cross join lateral (select st_closestpoint(h.geom, st_centroid(h.geom)) as pt) m
    union all
    select 'display', d.id::text, d.slug, d.title, d.city,
           st_x(d.location::geometry), st_y(d.location::geometry),
           1, d.lit::int, d.score, (1 + d.lit::int)::float8,
           to_char(d.lights_on, 'HH24:MI'), to_char(d.lights_off, 'HH24:MI')
    from d
    where d.street_segment_id is null or d.street_segment_id not in (select o.sid from on_street o)
  )
  select s.kind, s.id, s.slug, s.title, s.city, s.lng, s.lat, s.displays, s.lit, s.popular, s.lights, s.lights_on, s.lights_off
  from stops s
  order by case when p_goal = 'lights' then s.lights else s.popular end desc,
           case when p_goal = 'lights' then s.popular else s.lights end desc, s.id
  limit least(greatest(coalesce(p_limit, 60), 1), 100);
end $function$;
grant execute on function route_stops(jsonb, float8, text, season, int, boolean) to anon, authenticated;
