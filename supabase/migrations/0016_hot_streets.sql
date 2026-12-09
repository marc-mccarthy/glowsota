set search_path = public, extensions;
-- Hot streets and light neighborhoods (design: "Light tours and hot streets"). A street segment
-- with 3 or more live displays glows, brighter as more are lit tonight; 4 or more displays within
-- 150 m of each other form a light neighborhood. Both are materialized views that pg_cron
-- refreshes every 15 minutes, read through the functions below, per season.

-- The nearest road centerline within 60 m, measured in meters. The box (about 80 m at 60 degrees
-- north) lets the index skip the search where there are no roads, such as outside the loaded region.
create or replace function nearest_street(p_at geography) returns bigint
language sql stable security definer
set search_path = public, extensions
as $$
  select s.id from street_segments s
  where s.geom && st_expand(p_at::geometry, 0.0015)
    and st_dwithin(s.geom::geography, p_at, 60)
  order by st_distance(s.geom::geography, p_at), s.id
  limit 1;
$$;
revoke execute on function nearest_street(geography) from public, anon, authenticated;

-- Every display sits on its nearest street, however it was written (the add form, the demo seed,
-- the guide import). Security definer: street_segments has no policy.
create or replace function snap_display_street() returns trigger
language plpgsql security definer
set search_path = public, extensions
as $$
begin
  if tg_op = 'INSERT' and new.street_segment_id is not null then return new; end if;
  new.street_segment_id := nearest_street(new.location);
  return new;
end $$;
revoke execute on function snap_display_street() from public, anon, authenticated;

create trigger displays_snap_street before insert or update of location on displays
  for each row execute function snap_display_street();

-- Same as 0015, with the street from nearest_street (meters, and fast where there are no roads).
create or replace function create_display(
  p_title text, p_description text, p_lng float8, p_lat float8,
  p_address text, p_city text, p_zip text default null,
  p_tags text[] default '{}', p_is_owner boolean default false,
  p_season season default 'christmas', p_address_source text default 'pin')
returns table (id uuid, slug text, status display_status)
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_pt geography := st_point(p_lng, p_lat, 4326)::geography;
  v_trust smallint;
  v_slug text;
  v_id uuid;
  v_status display_status;
  v_old record;
begin
  if v_uid is null then raise exception 'login required'; end if;
  -- the insert trigger from 0011 cannot see a revival, which is an update
  if is_anonymous() then
    raise exception 'Sign in with your email to do this' using errcode = '42501';
  end if;
  if p_lng is null or p_lat is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid location';
  end if;
  select trust_level into v_trust from profiles where profiles.id = v_uid;
  if not found then raise exception 'profile missing'; end if;

  if (select count(*) from displays d
      where d.created_by = v_uid and d.created_at > now() - interval '1 day') >= 5 then
    raise exception 'daily limit reached: 5 displays per day';
  end if;

  if exists (select 1 from location_optouts o where st_dwithin(o.location, v_pt, 30)) then
    raise exception 'this address has asked not to be listed';
  end if;

  select d.id, d.slug, d.status, d.confirmed_year < season_year() - 1 as dropped into v_old
    from displays d
   where d.season = p_season and d.status in ('pending','live')
     and st_dwithin(d.location, v_pt, 25)
   order by d.confirmed_year desc
   limit 1;
  if found and v_old.status = 'live' and v_old.dropped then
    update displays set confirmed_year = season_year() where displays.id = v_old.id;
    return query select v_old.id, v_old.slug, v_old.status;
    return;
  end if;
  if found then
    raise exception 'duplicate:%', v_old.slug using errcode = 'P0001';
  end if;

  v_slug := trim(both '-' from lower(regexp_replace(p_title, '[^a-zA-Z0-9]+', '-', 'g')));
  v_slug := left(coalesce(nullif(v_slug, ''), 'display'), 48) || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
  v_status := case when v_trust >= 1 then 'live' else 'pending' end;

  insert into displays (slug, season, confirmed_year, title, description, location, address, city, zip,
                        address_source, tags, created_by, owner_id, status, street_segment_id)
  values (v_slug, p_season, season_year(), trim(p_title), nullif(trim(p_description), ''),
          v_pt, trim(p_address), trim(p_city), p_zip, p_address_source, coalesce(p_tags, '{}'),
          v_uid, case when p_is_owner then v_uid end, v_status,
          nearest_street(v_pt))
  returning displays.id into v_id;

  return query select v_id, v_slug, v_status;
end $$;

create index if not exists displays_street_segment on displays (street_segment_id) where street_segment_id is not null;

-- After road centerlines are (re)loaded, every display is snapped again.
create or replace function snap_displays_to_streets() returns int
language plpgsql security definer
set search_path = public, extensions
as $$
declare v_count int;
begin
  if auth.uid() is not null and not is_moderator() then raise exception 'moderators only'; end if;
  update displays d set street_segment_id = n.id
  from (select x.id as display_id, nearest_street(x.location) as id from displays x) n
  where n.display_id = d.id and d.street_segment_id is distinct from n.id;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke execute on function snap_displays_to_streets() from public, anon, authenticated;

-- The design's view, kept per season and without displays that dropped off the map, and with
-- "lit tonight" read the way the pins read it (a later dark report wins).
create materialized view hot_streets as
with d as (
  select d.id, d.season, d.street_segment_id,
         d.last_lit_at > now() - interval '12 hours'
           and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) as lit
  from displays d
  where d.status = 'live' and d.street_segment_id is not null
    and d.confirmed_year >= season_year() - 1
)
select s.id, d.season, s.name, s.city, s.geom,
       count(*)::int                         as display_count,
       count(*) filter (where d.lit)::int    as lit_tonight,
       (count(*) + 2 * count(*) filter (where d.lit))::int as glow_score
from street_segments s
join d on d.street_segment_id = s.id
group by s.id, d.season
having count(*) >= 3;

create unique index hot_streets_id on hot_streets (id, season);
create index hot_streets_gix on hot_streets using gist (geom);

-- DBSCAN needs meters, so each display is clustered in its own UTM zone.
create materialized view light_neighborhoods as
with d as (
  select d.id, d.season, d.city,
         coalesce(s.name, nullif(regexp_replace(d.address, '^\s*[0-9][^ ]*\s+', ''), '')) as street,
         d.last_lit_at > now() - interval '12 hours'
           and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) as lit,
         (case when st_y(d.location::geometry) >= 0 then 32600 else 32700 end
           + least(60, floor((st_x(d.location::geometry) + 180) / 6)::int + 1)) as utm,
         d.location::geometry as pt
  from displays d
  left join street_segments s on s.id = d.street_segment_id
  where d.status = 'live' and d.confirmed_year >= season_year() - 1
), c as (
  select d.*, st_clusterdbscan(st_transform(d.pt, d.utm), eps => 150, minpoints => 4)
                over (partition by d.season, d.utm) as cluster
  from d
)
select min(c.id::text) as id, c.season,
       -- the street most of its displays are on names it: "Elm St"
       mode() within group (order by c.street) as street,
       mode() within group (order by c.city) as city,
       count(*)::int as display_count,
       count(*) filter (where c.lit)::int as lit_tonight,
       st_x(st_centroid(st_collect(c.pt))) as lng,
       st_y(st_centroid(st_collect(c.pt))) as lat,
       st_transform(st_buffer(st_convexhull(st_collect(st_transform(c.pt, c.utm))), 80), 4326) as halo
from c
where c.cluster is not null
group by c.season, c.utm, c.cluster;

create unique index light_neighborhoods_id on light_neighborhoods (id, season);
create index light_neighborhoods_gix on light_neighborhoods using gist (halo);

-- Read only through the functions below.
revoke all on hot_streets, light_neighborhoods from public, anon, authenticated;

create or replace function refresh_hot_streets() returns void
language plpgsql security definer
set search_path = public, extensions
as $$
begin
  if auth.uid() is not null and not is_moderator() then raise exception 'moderators only'; end if;
  refresh materialized view concurrently hot_streets;
  refresh materialized view concurrently light_neighborhoods;
end $$;
revoke execute on function refresh_hot_streets() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('refresh-hot-streets', '*/15 * * * *', 'select public.refresh_hot_streets()');
  else
    raise notice 'pg_cron is not available: hot streets refresh only when refresh_hot_streets() is called';
  end if;
end $$;

-- The map's glowing lines: the brightest 500 in view.
create or replace function hot_streets_in_bbox(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8, p_season season default 'christmas')
returns table (id bigint, name text, city text, display_count int, lit_tonight int, glow_score int, geom jsonb)
language sql stable security definer
set search_path = public, extensions
as $$
  select h.id, h.name, h.city, h.display_count, h.lit_tonight, h.glow_score, st_asgeojson(h.geom, 6)::jsonb
  from hot_streets h
  where h.season = p_season
    and h.geom && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)
  order by h.glow_score desc, h.id
  limit 500;
$$;
grant execute on function hot_streets_in_bbox(float8, float8, float8, float8, season) to anon, authenticated;

-- The map's halos: the biggest 200 in view.
create or replace function light_neighborhoods_in_bbox(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8, p_season season default 'christmas')
returns table (id text, street text, city text, display_count int, lit_tonight int, lng float8, lat float8, halo jsonb)
language sql stable security definer
set search_path = public, extensions
as $$
  select n.id, n.street, n.city, n.display_count, n.lit_tonight, n.lng, n.lat, st_asgeojson(n.halo, 6)::jsonb
  from light_neighborhoods n
  where n.season = p_season
    and n.halo && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)
  order by n.display_count desc, n.id
  limit 200;
$$;
grant execute on function light_neighborhoods_in_bbox(float8, float8, float8, float8, season) to anon, authenticated;

-- "The best streets near you": the brightest within the distance, the nearest first on a tie.
-- The point is the spot on the street nearest its middle, where the map flies to.
create or replace function hot_streets_near(
  p_lng float8, p_lat float8, p_miles float8 default 5, p_season season default 'christmas', p_limit int default 5)
returns table (id bigint, name text, city text, display_count int, lit_tonight int, glow_score int,
               lng float8, lat float8, meters float8)
language sql stable security definer
set search_path = public, extensions
as $$
  with o as (select st_point(p_lng, p_lat, 4326) as g),
  near as (
    select h.*, st_distance(h.geom::geography, o.g::geography) as meters
    from hot_streets h, o
    where h.season = p_season
      and st_dwithin(h.geom::geography, o.g::geography, least(greatest(p_miles, 0), 25) * 1609.344)
  ),
  -- A long street is many blocks; it is listed once, at its brightest block.
  best as (
    select distinct on (coalesce(n.name, n.id::text), n.city) n.*
    from near n
    order by coalesce(n.name, n.id::text), n.city, n.glow_score desc, n.meters, n.id
  )
  select b.id, b.name, b.city, b.display_count, b.lit_tonight, b.glow_score,
         st_x(m.pt), st_y(m.pt), b.meters
  from best b, lateral (select st_closestpoint(b.geom, st_centroid(b.geom)) as pt) m
  order by b.glow_score desc, b.meters, b.id
  limit least(greatest(p_limit, 1), 20);
$$;
grant execute on function hot_streets_near(float8, float8, float8, season, int) to anon, authenticated;
