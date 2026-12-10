set search_path = public, extensions;
-- Who posted a display, photo or comment never reaches the API, so a public handle never leads to the
-- home its owner listed. The API roles read every other column; the app reads the rest through functions.
alter table displays add column owner_listed boolean generated always as (owner_id is not null) stored;
-- A "My house" post is a home before anyone claims it; home_of is the person whose home it is, if any.
alter table displays add column self_listed boolean not null default false;
alter table displays add column home_of uuid generated always as
  (coalesce(owner_id, case when self_listed then created_by end)) stored;
-- When the home became home_of's: only what they add from then on goes unnamed, so a claim never
-- changes how their earlier comments and photos look.
alter table displays add column owner_since timestamptz;

create or replace function set_owner_since() returns trigger
language plpgsql set search_path = public as $$
declare
  v_new uuid := coalesce(new.owner_id, case when new.self_listed then new.created_by end);
  v_old uuid := case when tg_op = 'UPDATE' then coalesce(old.owner_id, case when old.self_listed then old.created_by end) end;
begin
  if tg_op = 'INSERT' or v_new is distinct from v_old then
    -- A new row's home starts when the row does, as the backfill below; demo rows come back-dated.
    new.owner_since := case when v_new is not null
                            then case when tg_op = 'INSERT' then coalesce(new.created_at, now()) else now() end end;
  end if;
  return new;
end $$;
create trigger displays_owner_since before insert or update of owner_id, self_listed, created_by on displays
  for each row execute function set_owner_since();

update displays d
   set owner_since = coalesce((select max(c.decided_at) from owner_claims c
                               where c.display_id = d.id and c.user_id = d.owner_id and c.status = 'approved'),
                              d.created_at)
 where d.owner_id is not null;

-- A block hides a person's posts, so it must never hide a home or what its owner adds to it: comparing
-- before and after a block would show which home is theirs. Keyed on the row, so no caller can ask about a person.
create or replace function home_photo(p_photo uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from photos p join displays d on d.id = p.display_id
                 where p.id = p_photo and p.user_id = d.home_of and p.created_at >= d.owner_since);
$$;
create or replace function home_comment(p_comment uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from comments c join displays d on d.id = c.display_id
                 where c.id = p_comment and c.user_id = d.home_of and c.created_at >= d.owner_since);
$$;
revoke execute on function home_photo(uuid), home_comment(uuid) from public;
grant execute on function home_photo(uuid), home_comment(uuid) to anon, authenticated;

-- A block stops comments and follows only on a place someone saw, whose poster is public; on a home it would
-- tell the blocked person which home belongs to the person who blocked them.
create or replace function blocked_by_display(p_display uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from displays d join user_blocks b on b.blocker_id = d.created_by
                 where d.id = p_display and d.home_of is null and b.blocked_id = auth.uid());
$$;

-- A block ends the blocked person's follows of the blocker and the places the blocker saw, never of their home.
create or replace function drop_blocked_follows() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from user_follows where follower_id = new.blocked_id and followed_id = new.blocker_id;
  delete from display_follows f using displays d
   where f.user_id = new.blocked_id and d.id = f.display_id and d.home_of is null and d.created_by = new.blocker_id;
  return new;
end $$;

-- Only its poster may claim a "My house" post: another person's claim would make the poster's unnamed comments
-- and photos there name them. A false "My house" post is reported instead.
create or replace function request_claim(p_display uuid, p_photo_path text, p_note text default null)
returns bigint language plpgsql security definer
set search_path = public
as $$
declare v_uid uuid := auth.uid(); v_id bigint;
begin
  if v_uid is null then raise exception 'login required'; end if;
  if is_anonymous() then
    raise exception 'Sign in with your email to do this' using errcode = '42501';
  end if;
  perform 1 from displays where id = p_display and status = 'live' and owner_id is null
                            and (not self_listed or created_by = v_uid) for update;
  if not found then raise exception 'This listing cannot be claimed'; end if;
  if p_photo_path is null or p_photo_path !~ ('^' || v_uid::text || '/' || p_display::text || '/[A-Za-z0-9_-]+\.jpg$') then
    raise exception 'invalid photo path';
  end if;
  if exists (select 1 from owner_claims where display_id = p_display and user_id = v_uid and status = 'pending') then
    raise exception 'Your claim is already waiting for review';
  end if;
  if (select count(*) from owner_claims where user_id = v_uid and created_at > now() - interval '1 day') >= 3 then
    raise exception 'claim limit reached: 3 per day';
  end if;
  insert into owner_claims (display_id, user_id, photo_path, code, note, evidence)
  values (p_display, v_uid, p_photo_path, claim_code(p_display), nullif(btrim(p_note), ''), 'photo with code')
  returning id into v_id;
  return v_id;
end $$;

drop policy "read live or own displays" on displays;
create policy "read live or own displays" on displays for select
  using ((status = 'live' and (created_by not in (select blocked_ids()) or home_of is not null))
         or created_by = auth.uid() or is_moderator());
drop policy "read approved or own photos" on photos;
create policy "read approved or own photos" on photos for select
  using ((moderation = 'approved' and (user_id not in (select blocked_ids()) or home_photo(id)))
         or user_id = auth.uid() or is_moderator());
drop policy "read approved comments" on comments;
create policy "read approved comments" on comments for select
  using ((status = 'approved' or user_id = auth.uid() or is_moderator())
         and (user_id not in (select blocked_ids()) or is_display_owner(display_id) or home_comment(id)));

revoke select on displays, photos, comments from anon, authenticated;
-- A column added to these tables later needs its own select grant here.
grant select (id, slug, season, confirmed_year, title, description, location, address, city, zip, address_source,
              tags, fm_station, hours, status, cover_photo_id, street_segment_id, like_count, comment_count,
              last_lit_at, last_dark_at, created_at, updated_at, is_demo, source, source_id, website, starts_on,
              ends_on, light_count, cost, owner_dark_at, state, city_slug, owner_listed)
  on displays to anon, authenticated;
grant select (id, display_id, path_full, path_thumb, width, height, blurhash, moderation, created_at)
  on photos to anon, authenticated;
grant select (id, display_id, body, status, created_at, reply_to) on comments to anon, authenticated;

-- New photo files go under <display id>/<folder>/, where the folder is a keyed hash of the uploader and the
-- display, so a public photo link never names who took it. Nobody can read the key.
create table photo_folder_key (
  id boolean primary key default true check (id),
  key bytea not null
);
alter table photo_folder_key enable row level security;
revoke all on photo_folder_key from public, anon, authenticated;
insert into photo_folder_key (key)
  values (decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'));

create or replace function photo_folder(p_display text)
returns text
language sql stable security definer
set search_path = public, extensions
as $$
  select left(encode(sha256(k.key || convert_to(auth.uid()::text || '/' || p_display, 'UTF8')), 'hex'), 32)
  from photo_folder_key k
  where auth.uid() is not null;
$$;
revoke execute on function photo_folder(text) from public;
grant execute on function photo_folder(text) to authenticated;

create or replace function add_photo(
  p_display uuid, p_path_full text, p_path_thumb text, p_width int default null, p_height int default null)
returns uuid
language plpgsql security definer
set search_path = public, extensions
as $$
declare v_uid uuid := auth.uid(); v_trust smallint; v_id uuid; v_prefix text;
begin
  if v_uid is null then raise exception 'login required'; end if;
  v_prefix := p_display::text || '/' || photo_folder(p_display::text) || '/';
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

-- The map and list calls name their columns and use owner_listed, as callers can no longer read owner_id.
create or replace function displays_in_bbox(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8,
  p_season season default 'christmas', p_year int default null, p_tags text[] default '{}',
  p_lit_only boolean default false, p_photos boolean default false, p_new boolean default false,
  p_owner boolean default false, p_top boolean default false)
returns table (id uuid, slug text, title text, lng float8, lat float8, lit_state text,
               confirmed boolean, like_count int, thumb text)
language sql stable
set search_path = public, extensions
as $$
  with v as (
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
      and d.confirmed_year >= coalesce(p_year, season_year()) - 1
      and d.location && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::geography
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_photos or p.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_listed)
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
         w.confirmed_year >= coalesce(p_year, season_year()), w.like_count, w.path_thumb
  from shown w
  order by w.score desc nulls last;
$$;

create or replace function nearby_displays(
  p_lng float8, p_lat float8, p_miles float8 default 5, p_lit_only boolean default false,
  p_limit int default 20, p_season season default 'christmas', p_tags text[] default '{}',
  p_photos boolean default false, p_new boolean default false, p_owner boolean default false,
  p_top boolean default false)
returns table (id uuid, slug text, title text, lng float8, lat float8, lit_state text,
               confirmed boolean, like_count int, thumb text, meters float8)
language sql stable
set search_path = public, extensions
as $$
  with here as (select st_point(p_lng, p_lat, 4326)::geography as g),
  near as (
    select d.id, d.slug, d.title, d.location, d.confirmed_year, d.like_count, p.path_thumb,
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
      and d.confirmed_year >= season_year() - 1
      and st_dwithin(d.location, here.g, least(greatest(p_miles, 0), 25) * 1609.344)
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_photos or p.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_listed)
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
         k.lit, k.confirmed_year >= season_year(), k.like_count, k.path_thumb, k.dist
  from kept k
  order by k.dist, k.id;
$$;

create or replace function trending_near(
  p_lng float8, p_lat float8, p_miles float8 default 5, p_season season default 'christmas',
  p_tags text[] default '{}', p_lit_only boolean default false, p_photos boolean default false,
  p_new boolean default false, p_owner boolean default false, p_limit int default 5)
returns table (id uuid, slug text, title text, lng float8, lat float8, lit_state text,
               confirmed boolean, like_count int, thumb text, meters float8, people int)
language sql stable
set search_path = public, extensions
as $$
  with here as (select st_point(p_lng, p_lat, 4326)::geography as g),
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
           st_distance(d.location, here.g) as dist
    from busy b
    join displays d on d.id = b.display_id
    cross join here
    left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
    left join display_scores sc on sc.display_id = d.id
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= season_year() - 1
      and st_dwithin(d.location, here.g, least(greatest(p_miles, 0), 25) * 1609.344)
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_photos or p.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_listed)
  )
  select n.id, n.slug, n.title, st_x(n.location::geometry), st_y(n.location::geometry),
         n.lit, n.confirmed_year >= season_year(), n.like_count, n.path_thumb, n.dist, n.people
  from near n
  where n.lit <> 'dark' and (not p_lit_only or n.lit = 'lit')
  order by n.score desc, n.people desc, n.dist, n.id
  limit least(greatest(p_limit, 1), 20);
$$;

create or replace function display_heat(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8, p_cell float8,
  p_season season default 'christmas', p_tags text[] default '{}', p_lit_only boolean default false,
  p_photos boolean default false, p_new boolean default false, p_owner boolean default false)
returns table (lng float8, lat float8, n int)
language plpgsql stable
set search_path = public, extensions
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
    from displays d
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= season_year() - 1
      and d.location && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::geography
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_lit_only or (d.last_lit_at > now() - interval '12 hours'
                              and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at)))
      and (not p_photos or exists (select 1 from photos p where p.id = d.cover_photo_id and p.moderation = 'approved'))
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_listed)
    group by 1
  )
  select st_x(c.g), st_y(c.g), c.n from cells c order by c.n desc limit 5000;
end $$;

-- Same as 0029, but everyone counts, the poster and the owner too: leaving them out let a home's count,
-- set against its named commenters, single out its hidden poster. Trending still needs 2 people.
create or replace function refresh_recent_people() returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_since timestamptz := trend_since();
begin
  if auth.uid() is not null and not is_moderator() then raise exception 'moderators only'; end if;
  -- Two refreshes at once wait in turn rather than insert the same display twice; readers are not blocked.
  lock table recent_people_counts in share row exclusive mode;
  delete from recent_people_counts;
  insert into recent_people_counts (display_id, people)
  select a.display_id, count(distinct a.user_id)::int
  from (
    select l.display_id, l.user_id from likes l where l.created_at > v_since
    union all
    select c.display_id, c.user_id from checkins c where c.state = 'lit' and c.created_at > v_since
    union all
    select m.display_id, m.user_id from comments m where m.status = 'approved' and m.created_at > v_since
  ) a
  join displays d on d.id = a.display_id and d.status = 'live'
  group by a.display_id
  having count(distinct a.user_id) >= 2;
end $$;
select refresh_recent_people();

-- The display panel and profiles need the hidden columns, so they run with owner rights and repeat the
-- read rules of displays, photos and comments themselves.
create or replace function display_detail(p_slug text)
returns jsonb
language sql stable security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'id', d.id, 'slug', d.slug, 'title', d.title, 'description', d.description,
    'address', d.address, 'city', d.city, 'zip', d.zip, 'tags', d.tags,
    'state', d.state, 'city_slug', d.city_slug,
    'on_city_page', d.status = 'live' and d.season = 'christmas' and d.confirmed_year >= season_year() - 1
                    and d.state is not null and d.city_slug is not null,
    'hours', d.hours, 'fm_station', d.fm_station, 'status', d.status,
    'lng', st_x(d.location::geometry), 'lat', st_y(d.location::geometry),
    'like_count', d.like_count, 'comment_count', d.comment_count,
    'owner_listed', d.owner_listed,
    'is_demo', d.is_demo,
    'source', d.source, 'website', d.website, 'starts_on', d.starts_on, 'ends_on', d.ends_on,
    'light_count', d.light_count, 'cost', d.cost,
    'mine', d.created_by = auth.uid(),
    'owner', coalesce(d.owner_id = auth.uid(), false),
    'claim', case when auth.uid() is not null and d.owner_id is distinct from auth.uid() then my_claim(d.id) end,
    -- Imported places credit their guide; a home never names whose it is.
    'poster', case when d.source is null and d.home_of is null then pr.handle end,
    'confirmed', d.confirmed_year >= season_year(),
    'lit_state', case
        when d.last_lit_at > now() - interval '12 hours'
             and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
        when d.last_dark_at > now() - interval '12 hours' then 'dark'
        else 'unknown' end,
    'last_lit_at', d.last_lit_at,
    'liked', exists (select 1 from likes l where l.display_id = d.id and l.user_id = auth.uid()),
    'saved', exists (select 1 from saves v where v.display_id = d.id and v.user_id = auth.uid()),
    'following', exists (select 1 from display_follows f where f.display_id = d.id and f.user_id = auth.uid()),
    'photos', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'full', p.path_full, 'thumb', p.path_thumb, 'pending', p.moderation <> 'approved')
                 order by p.created_at)
               from photos p
               where p.display_id = d.id
                 and ((p.moderation = 'approved' and (p.user_id not in (select blocked_ids())
                                                      or (p.user_id = d.home_of and p.created_at >= d.owner_since)))
                      or p.user_id = auth.uid() or is_moderator())), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(jsonb_build_object(
                 -- What the owner writes from owner_since on carries no name or id, so nothing ties a person to
                 -- their home; what they wrote before keeps their name, so a claim changes nothing already seen.
                 'id', c.id, 'body', c.body, 'created_at', c.created_at,
                 'handle', case when not c.by_owner then cp.handle end,
                 'user_id', case when not c.by_owner then c.user_id end,
                 'reply_to', c.reply_to,
                 'mine', coalesce(c.user_id = auth.uid(), false),
                 'by_owner', c.by_owner)
                 order by c.created_at desc)
               from (select c.*, coalesce(c.user_id = d.home_of and c.created_at >= d.owner_since, false) as by_owner
                     from comments c where c.display_id = d.id) c
               join profiles cp on cp.id = c.user_id
               where (c.status = 'approved' or c.user_id = auth.uid() or is_moderator())
                 and (c.user_id not in (select blocked_ids()) or d.owner_id = auth.uid() or c.by_owner)), '[]'::jsonb))
  from displays d join profiles pr on pr.id = d.created_by
  where d.slug = p_slug
    and ((d.status = 'live' and (d.created_by not in (select blocked_ids()) or d.home_of is not null))
         or d.created_by = auth.uid() or is_moderator());
$$;

create or replace function profile_detail(p_handle text)
returns jsonb
language sql stable security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'id', p.id, 'handle', p.handle, 'joined', p.created_at,
    'mine', p.id = auth.uid(),
    'blocked', p.id in (select blocked_ids()),
    'following', exists (select 1 from user_follows f where f.follower_id = auth.uid() and f.followed_id = p.id),
    'displays', coalesce((select jsonb_agg(to_jsonb(x) order by x.like_count desc, x.slug) from (
        select d.slug, d.title, d.city, d.like_count, d.status, ph.path_thumb as thumb
        from displays d
        left join photos ph on ph.id = d.cover_photo_id and ph.moderation = 'approved'
                           and (ph.user_id not in (select blocked_ids()) or is_moderator())
        -- A home stays off its poster's public profile, so a name never leads to an address.
        where d.created_by = p.id and d.source is null and (d.home_of is null or p.id = auth.uid())
          and ((d.status = 'live' and p.id not in (select blocked_ids())) or p.id = auth.uid() or is_moderator())
        order by d.like_count desc, d.slug
        limit 50) x), '[]'::jsonb),
    'tours', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select t.id, t.name, jsonb_array_length(t.stops) as stops, t.star_count, t.created_at
        from tours t
        where t.created_by = p.id and p.id not in (select blocked_ids())
        order by t.created_at desc
        limit 50) x), '[]'::jsonb))
  from profiles p
  where p.handle = lower(btrim(p_handle));
$$;

-- Route and tour stops keep a home through a block, as the read rules above do.
create or replace function route_candidates(p_area jsonb, p_meters double precision DEFAULT 0, p_goal text DEFAULT 'popular'::text, p_season season DEFAULT 'christmas'::season, p_limit integer DEFAULT 60)
 RETURNS TABLE(kind text, id text, slug text, title text, city text, lng double precision, lat double precision, displays integer, lit integer, popular double precision, lights double precision)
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
end $function$;

create or replace function tour_detail(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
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
          and (d.created_by not in (select blocked_ids()) or d.home_of is not null)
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
  where t.id = p_id and t.created_by not in (select blocked_ids());
$function$;

-- Same as 0028, plus "My house", so the home never names its poster before it is claimed.
drop function create_display(text, text, float8, float8, text, text, text, text[], text, season, text);
create function create_display(p_title text, p_description text, p_lng double precision, p_lat double precision, p_address text, p_city text, p_zip text DEFAULT NULL::text, p_tags text[] DEFAULT '{}'::text[], p_hours text DEFAULT NULL::text, p_season season DEFAULT 'christmas'::season, p_address_source text DEFAULT 'pin'::text, p_self boolean DEFAULT false)
 RETURNS TABLE(id uuid, slug text, status display_status)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_pt geography := st_point(p_lng, p_lat, 4326)::geography;
  v_hours text := nullif(btrim(p_hours), '');
  v_city text;
  v_zip text;
  v_trust smallint;
  v_slug text;
  v_id uuid;
  v_status display_status;
  v_old record;
begin
  if v_uid is null then raise exception 'login required'; end if;
  if is_anonymous() then
    raise exception 'Sign in with your email to do this' using errcode = '42501';
  end if;
  if p_lng is null or p_lat is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid location';
  end if;
  if char_length(v_hours) > 100 then raise exception 'Keep the hours under 100 letters'; end if;
  select c.city, c.zip into v_city, v_zip from clean_city(p_city, p_zip) c;
  if char_length(v_city) not between 2 and 80 then raise exception 'Add the city'; end if;
  if v_zip !~ '^[0-9]{5}$' then raise exception 'The ZIP is 5 digits'; end if;
  if not coalesce(p_tags, '{}') <@ array['drive_by','walk_through','music_sync','free','ticketed','accessible','contest']
     or cardinality(p_tags) > 7 then
    raise exception 'unknown tag';
  end if;
  if p_address_source not in ('pin', 'metrogis') then raise exception 'invalid address source'; end if;
  select trust_level into v_trust from profiles where profiles.id = v_uid;
  if not found then raise exception 'profile missing'; end if;

  perform pg_advisory_xact_lock(hashtext('create_display:' || v_uid::text));
  if (select count(*) from displays d
      where d.created_by = v_uid and d.created_at > now() - interval '1 day')
     + (select count(*) from display_revivals r
         where r.user_id = v_uid and r.created_at > now() - interval '1 day') >= 5 then
    raise exception 'daily limit reached: 5 displays per day';
  end if;

  if exists (select 1 from location_optouts o where st_dwithin(o.location, v_pt, 30)) then
    raise exception 'this address has asked not to be listed';
  end if;
  -- While an owner's removal request (an open report on the hidden listing) waits for a moderator, the spot cannot be posted again.
  if exists (select 1 from displays d
             where d.status = 'hidden' and st_dwithin(d.location, v_pt, 25)
               and exists (select 1 from reports r where r.target_type = 'display' and r.target_id = d.id::text
                                                     and r.resolved_at is null)) then
    raise exception 'this address cannot be listed right now';
  end if;

  select d.id, d.slug, d.status, d.confirmed_year < season_year() - 1 as dropped into v_old
    from displays d
   where d.season = p_season and d.status in ('pending','live')
     and st_dwithin(d.location, v_pt, 25)
   order by d.confirmed_year desc, d.status = 'live' desc
   limit 1;
  -- A trusted poster brings back a display that dropped off; a new account's post goes to review as a new listing.
  if found and v_old.status = 'live' and v_old.dropped and v_trust >= 1 then
    update displays set confirmed_year = season_year() where displays.id = v_old.id;
    insert into display_revivals (display_id, user_id) values (v_old.id, v_uid);
    return query select v_old.id, v_old.slug, v_old.status;
    return;
  end if;
  if found and not v_old.dropped then
    -- Another person's post waiting for review stays unseen, so its slug is not given out.
    if v_old.status = 'pending' and not exists (select 1 from displays d where d.id = v_old.id and d.created_by = v_uid) then
      raise exception 'duplicate pending' using errcode = 'P0001';
    end if;
    raise exception 'duplicate:%', v_old.slug using errcode = 'P0001';
  end if;

  v_slug := trim(both '-' from lower(regexp_replace(p_title, '[^a-zA-Z0-9]+', '-', 'g')));
  v_slug := left(coalesce(nullif(v_slug, ''), 'display'), 48) || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
  v_status := case when v_trust >= 1 then 'live' else 'pending' end;

  insert into displays (slug, season, confirmed_year, title, description, location, address, city, zip,
                        address_source, tags, hours, created_by, self_listed, status, street_segment_id)
  values (v_slug, p_season, season_year(), trim(p_title), nullif(trim(p_description), ''),
          v_pt, trim(p_address), v_city, v_zip, p_address_source, coalesce(p_tags, '{}'), v_hours,
          v_uid, coalesce(p_self, false), v_status, nearest_street(v_pt))
  returning displays.id into v_id;

  return query select v_id, v_slug, v_status;
end $function$;
revoke execute on function create_display(text, text, float8, float8, text, text, text, text[], text, season, text, boolean) from public, anon;
grant execute on function create_display(text, text, float8, float8, text, text, text, text[], text, season, text, boolean) to authenticated;

-- The comment triggers run before row security, so a row naming another person once got an answer about
-- them ("Only the owner of this listing can reply" told whether they own the home). This one fires first
-- and refuses such a row from an API caller with row security's own error.
create or replace function comment_writer_is_caller() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('role', true) in ('anon', 'authenticated') and new.user_id is distinct from auth.uid() then
    raise exception 'new row violates row-level security policy for table "comments"' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger comments_0_writer before insert or update of user_id, reply_to on comments
  for each row execute function comment_writer_is_caller();
