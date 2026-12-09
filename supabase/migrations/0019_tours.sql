set search_path = public, extensions;
-- Saved lights tours (design: "Tour builder", step 6). A tour keeps only its stops in order, never
-- where it started or ended, because those can be a home or where someone was standing.

create table tours (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users on delete cascade,
  name text not null check (char_length(name) between 3 and 60 and name = btrim(name)),
  travel text not null check (travel in ('drive', 'walk')),
  season season not null default 'christmas',
  -- [{"kind": "display" | "street", "id": "<display uuid or street segment id>"}], in driving order.
  stops jsonb not null check (jsonb_typeof(stops) = 'array' and jsonb_array_length(stops) between 1 and 25),
  -- The first stop, so tours can be listed near a place.
  start geography(point, 4326) not null,
  star_count int not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index tours_start on tours using gist (start);
create index tours_by on tours (created_by, created_at desc);

create table tour_stars (
  tour_id uuid not null references tours on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tour_id, user_id)
);
create index tour_stars_user on tour_stars (user_id);

alter table tours enable row level security;
alter table tour_stars enable row level security;
-- Tours are shared by link, so anyone may read one. They are written only through the functions below.
create policy "tours are public" on tours for select using (true);
-- Moderators take down a tour with an offensive or spam name.
create policy "delete own tours" on tours for delete using (created_by = auth.uid() or is_moderator());
revoke insert, update on tours from anon, authenticated;
-- A star needs no email, as on displays.
create policy "own tour stars" on tour_stars for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on tour_stars to anon, authenticated;
grant select, delete on tours to anon, authenticated;

create or replace function bump_tour_stars() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update tours set star_count = star_count + 1 where id = new.tour_id;
  else
    update tours set star_count = greatest(star_count - 1, 0) where id = old.tour_id;
  end if;
  return null;
end $$;
create trigger tour_stars_count after insert or delete on tour_stars
  for each row execute function bump_tour_stars();

-- A stop's id as the key it names, or null when it is not one, so lookups use the primary key.
create or replace function stop_uuid(p_id text) returns uuid
language sql immutable set search_path = public as $$
  select case when p_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_id::uuid end;
$$;
create or replace function stop_bigint(p_id text) returns bigint
language sql immutable set search_path = public as $$
  select case when p_id ~ '^[0-9]{1,18}$' then p_id::bigint end;
$$;

-- Where a stop is: a display's pin, or the middle of a street.
create or replace function tour_stop_point(p_stop jsonb) returns geometry
language sql stable security definer set search_path = public, extensions as $$
  select case p_stop ->> 'kind'
    when 'display' then (select d.location::geometry from displays d
                         where d.id = stop_uuid(p_stop ->> 'id') and d.status = 'live')
    when 'street' then (select st_closestpoint(s.geom, st_centroid(s.geom)) from street_segments s
                        where s.id = stop_bigint(p_stop ->> 'id'))
  end;
$$;
revoke execute on function tour_stop_point(jsonb) from public, anon, authenticated;

-- 20 tours per account per day, against spam.
create or replace function limit_tours() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from tours where created_by = new.created_by and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You saved 20 tours today. Try again tomorrow.';
  end if;
  return new;
end $$;
create trigger tours_limit before insert on tours for each row execute function limit_tours();

-- Saves a planned route. Only live displays and known streets are kept, so a tour never names a
-- place that is not on the map. Tours carry a public name, so they need an email account.
create or replace function save_tour(p_name text, p_travel text, p_season season, p_stops jsonb)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_stops jsonb;
  v_start geometry;
  v_id uuid;
begin
  if auth.uid() is null or is_anonymous() then
    raise exception 'Sign in with email to save tours';
  end if;
  if jsonb_typeof(p_stops) is distinct from 'array' then
    raise exception 'A tour needs its stops';
  end if;
  -- Before any lookup, so a huge list costs nothing.
  if jsonb_array_length(p_stops) > 25 then
    raise exception 'A tour has at most 25 stops';
  end if;
  -- Ids are kept in one standard form, so a repeat or a later Add to tour or Remove always matches.
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'id', id) order by n), '[]'::jsonb)
    into v_stops
  from (select distinct on (kind, id) kind, id, n
        from (select e ->> 'kind' as kind, n,
                     coalesce(stop_uuid(e ->> 'id')::text, stop_bigint(e ->> 'id')::text) as id
              from jsonb_array_elements(p_stops) with ordinality as x(e, n)
              where tour_stop_point(e) is not null) found
        order by kind, id, n) kept;
  if jsonb_array_length(v_stops) = 0 then
    raise exception 'None of these stops are on the map any more';
  end if;
  v_start := tour_stop_point(v_stops -> 0);
  insert into tours (created_by, name, travel, season, stops, start)
  values (auth.uid(), btrim(p_name), p_travel, coalesce(p_season, 'christmas'), v_stops, v_start::geography)
  returning id into v_id;
  return v_id;
end $$;
grant execute on function save_tour(text, text, season, jsonb) to authenticated;

-- The tour page: its stops as they are now. A display that is no longer live drops out.
create or replace function tour_detail(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'id', t.id, 'name', t.name, 'travel', t.travel, 'season', t.season, 'created_at', t.created_at,
    'handle', p.handle, 'mine', t.created_by = auth.uid(), 'is_demo', t.is_demo,
    'star_count', t.star_count,
    'starred', exists (select 1 from tour_stars s where s.tour_id = t.id and s.user_id = auth.uid()),
    'stops', coalesce((
      select jsonb_agg(x.stop order by x.n)
      from (
        select n, jsonb_build_object(
          'kind', 'display', 'id', d.id, 'slug', d.slug, 'title', d.title, 'city', d.city,
          'lng', st_x(d.location::geometry), 'lat', st_y(d.location::geometry),
          'displays', 1, 'lit', (d.last_lit_at > now() - interval '12 hours'
                                 and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at))::int,
          'popular', 0, 'lights', 0) as stop
        from jsonb_array_elements(t.stops) with ordinality e(s, n)
        join displays d on e.s ->> 'kind' = 'display' and d.id = stop_uuid(e.s ->> 'id') and d.status = 'live'
        union all
        select n, jsonb_build_object(
          'kind', 'street', 'id', g.id::text, 'slug', null, 'title', g.name, 'city', g.city,
          'lng', st_x(m.pt), 'lat', st_y(m.pt),
          'displays', (select count(*) from displays d where d.street_segment_id = g.id and d.status = 'live'
                         and d.season = t.season and d.confirmed_year >= season_year() - 1),
          'lit', (select count(*) from displays d where d.street_segment_id = g.id and d.status = 'live'
                    and d.season = t.season and d.last_lit_at > now() - interval '12 hours'
                    and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at)),
          'popular', 0, 'lights', 0)
        from jsonb_array_elements(t.stops) with ordinality e(s, n)
        join street_segments g on e.s ->> 'kind' = 'street' and g.id = stop_bigint(e.s ->> 'id')
        cross join lateral (select st_closestpoint(g.geom, st_centroid(g.geom)) as pt) m
      ) x), '[]'::jsonb))
  from tours t join profiles p on p.id = t.created_by
  where t.id = p_id;
$$;
grant execute on function tour_detail(uuid) to anon, authenticated;

-- Popular tours whose first stop is near a place: the most starred first, then the newest.
create or replace function popular_tours(
  p_lng float8, p_lat float8, p_meters float8 default 40234, p_season season default 'christmas', p_limit int default 10)
returns table (id uuid, name text, stops int, star_count int, handle text, meters float8, is_demo boolean)
language sql stable security definer set search_path = public, extensions as $$
  select t.id, t.name, jsonb_array_length(t.stops), t.star_count, p.handle,
         st_distance(t.start, st_point(p_lng, p_lat, 4326)::geography), t.is_demo
  from tours t join profiles p on p.id = t.created_by
  where t.season = p_season
    and st_dwithin(t.start, st_point(p_lng, p_lat, 4326)::geography, least(greatest(coalesce(p_meters, 0), 0), 40234))
  order by t.star_count desc, t.created_at desc, t.id
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;
grant execute on function popular_tours(float8, float8, float8, season, int) to anon, authenticated;

-- The owner's stops changed: keep the first stop as the tour's place.
create or replace function set_tour_stops(p_tour uuid, p_stops jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  update tours set stops = p_stops, start = coalesce(tour_stop_point(p_stops -> 0)::geography, start) where id = p_tour;
end $$;
revoke execute on function set_tour_stops(uuid, jsonb) from public, anon, authenticated;

-- The display panel's "Add to tour": the display goes where it adds the least straight-line distance.
-- Returns its stop number, or null when it was already on the tour.
create or replace function add_to_tour(p_tour uuid, p_display uuid) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_tour tours;
  v_new geometry;
  v_pts geometry[];
  v_best int := 0;
  v_best_cost float8 := 'infinity';
  v_cost float8;
  v_n int;
begin
  select * into v_tour from tours where id = p_tour and created_by = auth.uid() for update;
  if v_tour.id is null or is_anonymous() then
    raise exception 'You can only change your own tours';
  end if;
  select location::geometry into v_new from displays where id = p_display and status = 'live';
  if v_new is null then
    raise exception 'This display is not on the map';
  end if;
  if v_tour.stops @> jsonb_build_array(jsonb_build_object('kind', 'display', 'id', p_display::text)) then
    return null;
  end if;
  v_n := jsonb_array_length(v_tour.stops);
  if v_n >= 25 then
    raise exception 'A tour has at most 25 stops';
  end if;
  -- Stops no longer on the map have no point; they cost nothing to sit beside.
  select array_agg(tour_stop_point(e) order by n) into v_pts
  from jsonb_array_elements(v_tour.stops) with ordinality x(e, n);
  for k in 0..v_n loop
    v_cost := coalesce(st_distance(v_pts[k]::geography, v_new::geography), 0)
            + coalesce(st_distance(v_new::geography, v_pts[k + 1]::geography), 0)
            - coalesce(st_distance(v_pts[k]::geography, v_pts[k + 1]::geography), 0);
    if v_cost < v_best_cost - 1e-6 then
      v_best := k;
      v_best_cost := v_cost;
    end if;
  end loop;
  perform set_tour_stops(p_tour,
    coalesce((select jsonb_agg(e order by n) from jsonb_array_elements(v_tour.stops) with ordinality x(e, n) where n <= v_best), '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object('kind', 'display', 'id', p_display::text))
    || coalesce((select jsonb_agg(e order by n) from jsonb_array_elements(v_tour.stops) with ordinality x(e, n) where n > v_best), '[]'::jsonb));
  return v_best + 1;
end $$;
grant execute on function add_to_tour(uuid, uuid) to authenticated;

-- The owner takes a stop off their tour; the last stop stays (delete the tour instead).
create or replace function remove_tour_stop(p_tour uuid, p_kind text, p_id text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_tour tours;
  v_left jsonb;
begin
  select * into v_tour from tours where id = p_tour and created_by = auth.uid() for update;
  if v_tour.id is null or is_anonymous() then
    raise exception 'You can only change your own tours';
  end if;
  select coalesce(jsonb_agg(e order by n), '[]'::jsonb) into v_left
  from jsonb_array_elements(v_tour.stops) with ordinality x(e, n)
  where not (e ->> 'kind' = p_kind and e ->> 'id' = p_id);
  if jsonb_array_length(v_left) = 0 then
    raise exception 'A tour needs at least one stop. Delete the tour instead.';
  end if;
  if jsonb_array_length(v_left) < jsonb_array_length(v_tour.stops) then
    perform set_tour_stops(p_tour, v_left);
  end if;
end $$;
grant execute on function remove_tour_stop(uuid, text, text) to authenticated;
