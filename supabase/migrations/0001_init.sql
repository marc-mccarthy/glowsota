-- Glowsota: core schema, security policies and API functions.
-- Tested on PostgreSQL 16 + PostGIS 3.4 (see supabase/tests/run.sh).

create schema if not exists extensions;
create extension if not exists postgis with schema extensions;
create extension if not exists pg_trgm with schema extensions;
set search_path = public, extensions;

create type season as enum ('christmas','halloween','easter','july4','other');
create type display_status as enum ('pending','live','hidden','removed');
create type checkin_state as enum ('lit','dark');
create type moderation_state as enum ('pending','approved','rejected');

-- ---------------------------------------------------------------- tables

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  handle text unique not null check (handle ~ '^[a-z0-9_]{3,24}$'),
  display_name text,
  avatar_path text,
  trust_level smallint not null default 0,  -- 0 new, 1 trusted, 2 moderator
  created_at timestamptz not null default now()
);

create table street_segments (
  id bigint primary key,
  name text,
  city text,
  geom geometry(Geometry, 4326) not null
);
create index street_segments_gix on street_segments using gist (geom);

create table address_points (
  id bigint primary key,
  full_address text not null,
  city text,
  zip text,
  geom geography(Point, 4326) not null,
  search text generated always as (lower(full_address)) stored
);
create index address_points_trgm on address_points using gin (search extensions.gin_trgm_ops);
create index address_points_gix on address_points using gist (geom);
create index address_points_prefix on address_points (search text_pattern_ops);

create table displays (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  season season not null default 'christmas',
  confirmed_year smallint not null,           -- last year someone confirmed it is up
  title text not null check (char_length(title) between 3 and 80),
  description text check (char_length(description) <= 2000),
  location geography(Point, 4326) not null,
  address text not null check (char_length(address) between 3 and 200),
  city text not null,
  zip text,
  address_source text not null default 'pin',  -- metrogis | geocodio | pin
  tags text[] not null default '{}',
  fm_station text,
  hours text,
  created_by uuid not null references profiles on delete cascade,
  owner_id uuid references profiles on delete set null,
  status display_status not null default 'pending',
  cover_photo_id uuid,
  street_segment_id bigint references street_segments,
  like_count int not null default 0,
  comment_count int not null default 0,
  last_lit_at timestamptz,
  last_dark_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index displays_location_gix on displays using gist (location);
create index displays_live_season on displays (season, confirmed_year) where status = 'live';
create index displays_pending on displays (created_at) where status = 'pending';

create table photos (
  id uuid primary key default gen_random_uuid(),
  display_id uuid not null references displays on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  path_full text not null,
  path_thumb text not null,
  width int, height int,
  blurhash text,
  moderation moderation_state not null default 'pending',
  created_at timestamptz not null default now()
);
create index photos_display on photos (display_id, created_at);
alter table displays add constraint displays_cover_fk
  foreign key (cover_photo_id) references photos on delete set null;

create table comments (
  id uuid primary key default gen_random_uuid(),
  display_id uuid not null references displays on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  status moderation_state not null default 'approved',
  created_at timestamptz not null default now()
);
create index comments_display on comments (display_id, created_at desc);

create table likes (
  display_id uuid references displays on delete cascade,
  user_id uuid references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (display_id, user_id)
);

create table saves (
  display_id uuid references displays on delete cascade,
  user_id uuid references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (display_id, user_id)
);

create table checkins (
  id bigint generated always as identity primary key,
  display_id uuid not null references displays on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  state checkin_state not null,
  created_at timestamptz not null default now()
);
create index checkins_recent on checkins (display_id, created_at desc);

create table reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references profiles on delete cascade,
  target_type text not null check (target_type in ('display','photo','comment','user')),
  target_id text not null,
  reason text not null check (reason in ('not_lit_up','wrong_address','my_home_remove','offensive','spam','safety')),
  details text check (char_length(details) <= 1000),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create table user_blocks (
  blocker_id uuid references profiles on delete cascade,
  blocked_id uuid references profiles on delete cascade,
  primary key (blocker_id, blocked_id)
);

create table owner_claims (
  id bigint generated always as identity primary key,
  display_id uuid not null references displays on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  evidence text,
  status moderation_state not null default 'pending',
  created_at timestamptz not null default now()
);

-- Homes removed for good: nothing may be posted within 30 m of these points.
create table location_optouts (
  id bigint generated always as identity primary key,
  location geography(Point, 4326) not null,
  address text,
  created_at timestamptz not null default now()
);
create index location_optouts_gix on location_optouts using gist (location);

create table push_tokens (
  token text primary key,
  user_id uuid not null references profiles on delete cascade,
  platform text not null check (platform in ('ios','android','web')),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- triggers

-- A profile for every new account.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, handle)
  values (new.id, 'user_' || substr(replace(new.id::text, '-', ''), 1, 12));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

create or replace function bump_comment_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update displays set comment_count = comment_count + 1 where id = new.display_id;
  else
    update displays set comment_count = greatest(comment_count - 1, 0) where id = old.display_id;
  end if;
  return null;
end $$;
create trigger comments_count after insert or delete on comments
  for each row execute function bump_comment_count();

create or replace function bump_like_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update displays set like_count = like_count + 1 where id = new.display_id;
  else
    update displays set like_count = greatest(like_count - 1, 0) where id = old.display_id;
  end if;
  return null;
end $$;
create trigger likes_count after insert or delete on likes
  for each row execute function bump_like_count();

-- Comment rate limit: 30 per account per hour.
create or replace function limit_comments() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from comments
      where user_id = new.user_id and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'comment limit reached, try again later';
  end if;
  return new;
end $$;
create trigger comments_limit before insert on comments
  for each row execute function limit_comments();

create or replace function is_moderator() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and trust_level >= 2);
$$;

-- ---------------------------------------------------------------- row-level security
-- Every table has RLS on. A table with no policy can only be reached through
-- the security-definer functions below.

alter table profiles enable row level security;
alter table street_segments enable row level security;
alter table address_points enable row level security;
alter table displays enable row level security;
alter table photos enable row level security;
alter table comments enable row level security;
alter table likes enable row level security;
alter table saves enable row level security;
alter table checkins enable row level security;
alter table reports enable row level security;
alter table user_blocks enable row level security;
alter table owner_claims enable row level security;
alter table location_optouts enable row level security;
alter table push_tokens enable row level security;

create policy "profiles are public" on profiles for select using (true);
create policy "edit own profile" on profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
-- trust_level must never be self-assigned
revoke update on profiles from anon, authenticated;
grant update (handle, display_name, avatar_path) on profiles to authenticated;

create policy "read live or own displays" on displays for select
  using (status = 'live' or created_by = auth.uid() or is_moderator());
-- no insert/update/delete policies: displays change only through functions

create policy "read approved or own photos" on photos for select
  using (moderation = 'approved' or user_id = auth.uid() or is_moderator());

create policy "read approved comments" on comments for select
  using (status = 'approved' or user_id = auth.uid() or is_moderator());
create policy "write own comments" on comments for insert
  with check (user_id = auth.uid()
              and exists (select 1 from displays d where d.id = display_id and d.status = 'live'));
create policy "delete own comments" on comments for delete using (user_id = auth.uid());

create policy "own likes" on likes for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own saves" on saves for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own blocks" on user_blocks for all
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());
create policy "own push tokens" on push_tokens for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------- API functions

-- Pins inside a map view.
create or replace function displays_in_bbox(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8,
  p_season season default 'christmas', p_year int default null)
returns table (id uuid, slug text, title text, lng float8, lat float8,
               lit_state text, confirmed boolean, like_count int, thumb text)
language sql stable
set search_path = public, extensions
as $$
  select d.id, d.slug, d.title,
         st_x(d.location::geometry), st_y(d.location::geometry),
         case
           when d.last_lit_at > now() - interval '12 hours'
                and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
           when d.last_dark_at > now() - interval '12 hours' then 'dark'
           else 'unknown'
         end,
         d.confirmed_year >= coalesce(p_year, extract(year from now())::int),
         d.like_count, p.path_thumb
  from displays d
  left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
  where d.status = 'live'
    and d.season = p_season
    and d.confirmed_year >= coalesce(p_year, extract(year from now())::int) - 1
    and d.location && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::geography
  limit 2000;
$$;

-- Nearest known address to a point (empty until address_points is loaded).
create or replace function nearest_address(p_lng float8, p_lat float8)
returns table (full_address text, city text, zip text, lng float8, lat float8, meters float8)
language sql stable security definer
set search_path = public, extensions
as $$
  select a.full_address, a.city, a.zip,
         st_x(a.geom::geometry), st_y(a.geom::geometry),
         st_distance(a.geom, st_point(p_lng, p_lat, 4326)::geography)
  from address_points a
  order by a.geom <-> st_point(p_lng, p_lat, 4326)::geography
  limit 1;
$$;

-- Address autocomplete: prefix match first, typo-tolerant match within 3 km second.
create or replace function search_addresses(p_query text, p_lng float8 default null, p_lat float8 default null)
returns table (full_address text, city text, zip text, lng float8, lat float8)
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare q text := lower(trim(p_query));
begin
  if char_length(q) < 4 then return; end if;
  return query
    select a.full_address, a.city, a.zip, st_x(a.geom::geometry), st_y(a.geom::geometry)
    from address_points a
    where a.search like replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    limit 8;
  if found or p_lng is null or p_lat is null then return; end if;
  return query
    select a.full_address, a.city, a.zip, st_x(a.geom::geometry), st_y(a.geom::geometry)
    from address_points a
    where st_dwithin(a.geom, st_point(p_lng, p_lat, 4326)::geography, 3000)
      and a.search % q
    order by similarity(a.search, q) desc
    limit 8;
end $$;

-- Post a display. New accounts are held for review until 3 posts are approved.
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
  v_dup text;
  v_slug text;
  v_id uuid;
  v_status display_status;
begin
  if v_uid is null then raise exception 'login required'; end if;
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

  select d.slug into v_dup from displays d
   where d.season = p_season and d.status in ('pending','live')
     and st_dwithin(d.location, v_pt, 25)
   limit 1;
  if v_dup is not null then
    raise exception 'duplicate:%', v_dup using errcode = 'P0001';
  end if;

  v_slug := trim(both '-' from lower(regexp_replace(p_title, '[^a-zA-Z0-9]+', '-', 'g')));
  v_slug := left(coalesce(nullif(v_slug, ''), 'display'), 48) || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
  v_status := case when v_trust >= 1 then 'live' else 'pending' end;

  insert into displays (slug, season, confirmed_year, title, description, location, address, city, zip,
                        address_source, tags, created_by, owner_id, status, street_segment_id)
  values (v_slug, p_season, extract(year from now())::int, trim(p_title), nullif(trim(p_description), ''),
          v_pt, trim(p_address), trim(p_city), p_zip, p_address_source, coalesce(p_tags, '{}'),
          v_uid, case when p_is_owner then v_uid end, v_status,
          (select s.id from street_segments s
            where st_dwithin(s.geom::geography, v_pt, 60)
            order by s.geom <-> v_pt::geometry limit 1))
  returning displays.id into v_id;

  return query select v_id, v_slug, v_status;
end $$;

-- Register an uploaded photo. Files live at photos/<user id>/<display id>/<name>.
create or replace function add_photo(
  p_display uuid, p_path_full text, p_path_thumb text, p_width int default null, p_height int default null)
returns uuid
language plpgsql security definer
set search_path = public, extensions
as $$
declare v_uid uuid := auth.uid(); v_trust smallint; v_id uuid; v_prefix text;
begin
  if v_uid is null then raise exception 'login required'; end if;
  v_prefix := v_uid::text || '/' || p_display::text || '/';
  if position(v_prefix in p_path_full) <> 1 or position(v_prefix in p_path_thumb) <> 1 then
    raise exception 'invalid photo path';
  end if;
  if not exists (select 1 from displays d where d.id = p_display
                 and (d.status = 'live' or d.created_by = v_uid)) then
    raise exception 'display not found';
  end if;
  if (select count(*) from photos p where p.display_id = p_display and p.user_id = v_uid
      and p.created_at > now() - interval '1 day') >= 6 then
    raise exception 'photo limit reached: 6 per display per day';
  end if;
  select trust_level into v_trust from profiles where id = v_uid;
  insert into photos (display_id, user_id, path_full, path_thumb, width, height, moderation)
  values (p_display, v_uid, p_path_full, p_path_thumb, p_width, p_height,
          case when v_trust >= 1 then 'approved'::moderation_state else 'pending' end)
  returning id into v_id;
  update displays set cover_photo_id = v_id where id = p_display and cover_photo_id is null;
  return v_id;
end $$;

-- Lit / dark check-in: within 150 m, once per display per 6 hours.
create or replace function check_in(p_display uuid, p_lng float8, p_lat float8, p_state checkin_state)
returns void language plpgsql security definer
set search_path = public, extensions
as $$
declare v_owner uuid; v_trust smallint; v_dark int;
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  select owner_id into v_owner from displays
   where id = p_display and status = 'live'
     and st_dwithin(location, st_point(p_lng, p_lat, 4326)::geography, 150);
  if not found then raise exception 'too far from display'; end if;
  if exists (select 1 from checkins
             where display_id = p_display and user_id = auth.uid()
               and created_at > now() - interval '6 hours') then
    raise exception 'already checked in';
  end if;
  insert into checkins (display_id, user_id, state) values (p_display, auth.uid(), p_state);
  if p_state = 'lit' then
    update displays set last_lit_at = now(),
                        confirmed_year = extract(year from now())::int
     where id = p_display;
  else
    -- one stranger cannot switch a display to dark:
    -- it takes the owner, a trusted user, or 2 people within 3 hours
    select trust_level into v_trust from profiles where id = auth.uid();
    select count(distinct user_id) into v_dark from checkins
     where display_id = p_display and state = 'dark'
       and created_at > now() - interval '3 hours';
    if v_owner = auth.uid() or v_trust >= 1 or v_dark >= 2 then
      update displays set last_dark_at = now() where id = p_display;
    end if;
  end if;
end $$;

-- Report anything. "This is my home, remove it" hides the listing at once, once per account
-- per day; later ones wait in the queue. Returns true when the listing was hidden.
create or replace function report(p_target_type text, p_target_id text, p_reason text, p_details text default null)
returns boolean language plpgsql security definer
set search_path = public, extensions
as $$
declare v_hid_today boolean;
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  if (select count(*) from reports
      where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'report limit reached';
  end if;
  v_hid_today := exists (select 1 from reports
    where reporter_id = auth.uid() and reason = 'my_home_remove' and created_at > now() - interval '1 day');
  insert into reports (reporter_id, target_type, target_id, reason, details)
  values (auth.uid(), p_target_type, p_target_id, p_reason, p_details);
  if p_target_type = 'display' and p_reason = 'my_home_remove' and not v_hid_today then
    update displays set status = 'hidden', updated_at = now()
     where id = p_target_id::uuid and status = 'live';
    return found;
  end if;
  return false;
end $$;

-- ---------------------------------------------------------------- moderation

create or replace function admin_queue()
returns table (kind text, id text, display_id uuid, created_at timestamptz, title text, detail text,
               slug text, thumb text, reporter text)
language plpgsql stable security definer
set search_path = public, extensions
as $$
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  return query
    select 'display'::text, d.id::text, d.id, d.created_at, d.title,
           d.address || ', ' || d.city || coalesce(E'\n' || d.description, ''),
           d.slug, p.path_thumb, pr.handle
    from displays d
    join profiles pr on pr.id = d.created_by
    left join photos p on p.id = d.cover_photo_id
    where d.status = 'pending'
  union all
    select 'photo', ph.id::text, d.id, ph.created_at, d.title, 'New photo', d.slug, ph.path_thumb, pr.handle
    from photos ph
    join displays d on d.id = ph.display_id and d.status = 'live'
    join profiles pr on pr.id = ph.user_id
    where ph.moderation = 'pending'
  union all
    select 'report', r.id::text,
           (select d.id from displays d where r.target_type = 'display' and d.id::text = r.target_id),
           r.created_at, r.reason,
           r.target_type || ' ' || r.target_id || coalesce(E'\n' || r.details, ''),
           (select d.slug from displays d where r.target_type = 'display' and d.id::text = r.target_id),
           null, pr.handle
    from reports r join profiles pr on pr.id = r.reporter_id
    where r.resolved_at is null
  order by 4;
end $$;

-- Approve / hide / remove a display. Approving also approves its pending photos and,
-- after 3 approved displays, makes the poster trusted. 'removed' with p_optout adds
-- the spot to the permanent opt-out list. 'removed' also rejects the display's photos and
-- returns their storage paths, which the caller deletes through the Storage API.
create or replace function admin_set_display(p_display uuid, p_status display_status, p_optout boolean default false)
returns text[] language plpgsql security definer
set search_path = public, extensions
as $$
declare v_creator uuid; v_paths text[] := '{}';
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  update displays set status = p_status, updated_at = now() where id = p_display
    returning created_by into v_creator;
  if not found then raise exception 'display not found'; end if;
  if p_status = 'live' then
    update photos set moderation = 'approved' where display_id = p_display and moderation = 'pending';
    update profiles set trust_level = 1
     where id = v_creator and trust_level = 0
       and (select count(*) from displays where created_by = v_creator and status = 'live') >= 3;
  end if;
  if p_status = 'removed' and p_optout then
    insert into location_optouts (location, address)
    select location, address from displays where id = p_display;
  end if;
  if p_status = 'removed' then
    update photos set moderation = 'rejected' where display_id = p_display;
    select coalesce(array_agg(x), '{}') into v_paths
      from photos, unnest(array[path_full, path_thumb]) x where display_id = p_display;
  end if;
  update reports set resolved_at = now()
   where target_type = 'display' and target_id = p_display::text and resolved_at is null;
  return v_paths;
end $$;

-- Rejecting returns the photo's storage paths, which the caller deletes through the Storage API.
create or replace function admin_set_photo(p_photo uuid, p_state moderation_state)
returns text[] language plpgsql security definer
set search_path = public, extensions
as $$
declare v_paths text[] := '{}';
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  update photos set moderation = p_state where id = p_photo
    returning case when p_state = 'rejected' then array[path_full, path_thumb] else '{}' end into v_paths;
  if not found then raise exception 'photo not found'; end if;
  if p_state = 'rejected' then
    update displays set cover_photo_id =
      (select id from photos where display_id = displays.id and moderation = 'approved' order by created_at limit 1)
    where cover_photo_id = p_photo;
  end if;
  return v_paths;
end $$;

create or replace function admin_resolve_report(p_report bigint)
returns void language plpgsql security definer
set search_path = public, extensions
as $$
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  update reports set resolved_at = now() where id = p_report;
end $$;

-- Functions are callable by signed-in users only, except public reads.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function displays_in_bbox(float8,float8,float8,float8,season,int) to anon;
grant execute on function nearest_address(float8,float8) to anon;
grant execute on function is_moderator() to anon;  -- used inside read policies

-- Everything the display page shows, in one call. Runs with the caller's rights,
-- so pending or hidden content stays invisible to people who may not see it.
create or replace function display_detail(p_slug text) returns jsonb
language sql stable
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'id', d.id, 'slug', d.slug, 'title', d.title, 'description', d.description,
    'address', d.address, 'city', d.city, 'zip', d.zip, 'tags', d.tags,
    'hours', d.hours, 'fm_station', d.fm_station, 'status', d.status,
    'lng', st_x(d.location::geometry), 'lat', st_y(d.location::geometry),
    'like_count', d.like_count, 'comment_count', d.comment_count,
    'owner_listed', d.owner_id is not null,
    'mine', d.created_by = auth.uid(),
    'lit_state', case
        when d.last_lit_at > now() - interval '12 hours'
             and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
        when d.last_dark_at > now() - interval '12 hours' then 'dark'
        else 'unknown' end,
    'last_lit_at', d.last_lit_at,
    'liked', exists (select 1 from likes l where l.display_id = d.id and l.user_id = auth.uid()),
    'photos', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'full', p.path_full, 'thumb', p.path_thumb, 'pending', p.moderation <> 'approved')
                 order by p.created_at)
               from photos p where p.display_id = d.id), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', c.id, 'body', c.body, 'created_at', c.created_at, 'handle', pr.handle)
                 order by c.created_at desc)
               from comments c join profiles pr on pr.id = c.user_id
               where c.display_id = d.id), '[]'::jsonb))
  from displays d where d.slug = p_slug;
$$;
grant execute on function display_detail(text) to anon, authenticated;
