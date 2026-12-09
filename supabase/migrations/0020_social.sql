set search_path = public, extensions;
-- Social (design: "Social features"): follows of displays and neighbors, owner replies and
-- deletes on their own listing, profile pages, and a block that hides a person's displays,
-- photos, comments and tours from the blocker everywhere.

-- The people the caller blocked. `x not in (select blocked_ids())` reads them once per query.
create or replace function blocked_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select blocked_id from user_blocks where blocker_id = auth.uid();
$$;
grant execute on function blocked_ids() to anon, authenticated;

-- Every display list (map, near, search, display page, profile) reads through these policies.
drop policy "read live or own displays" on displays;
create policy "read live or own displays" on displays for select
  using ((status = 'live' and created_by not in (select blocked_ids()))
         or created_by = auth.uid() or is_moderator());

drop policy "read approved or own photos" on photos;
create policy "read approved or own photos" on photos for select
  using ((moderation = 'approved' and user_id not in (select blocked_ids()))
         or user_id = auth.uid() or is_moderator());

-- Only id, handle, name, picture, join date and the demo flag are public; trust levels would
-- name the moderators.
revoke select on profiles from anon, authenticated;
grant select (id, handle, display_name, avatar_path, created_at, is_demo) on profiles to anon, authenticated;

-- New accounts get `user_` and 12 letters, shown as "A neighbor"; no one chooses a name like
-- that, or one that passes for the app or its staff. Data scripts (not the API roles) may, for the
-- guide's own account. Runs as the caller, so `current_user` is the API role.
create or replace function check_handle() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and new.handle is distinct from old.handle
     and (new.handle ~ '^(user_|glowsota|givemethemike)'
          or new.handle ~ '^(admin|administrator|moderator|mod|support|help|staff|official|owner)(_|$)') then
    raise exception 'That name is reserved' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger profiles_handle before update of handle on profiles
  for each row execute function check_handle();

-- ------------------------------------------------------------------- owner replies and deletes

-- A reply hangs under one comment on the same listing; only the listing's owner replies.
alter table comments add column reply_to uuid references comments on delete cascade;

-- The owner is the person who listed their own home or had a claim approved (`owner_id`), never
-- just whoever posted the place.
create or replace function is_display_owner(p_display uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from displays d where d.id = p_display and d.owner_id = auth.uid());
$$;
grant execute on function is_display_owner(uuid) to anon, authenticated;

-- The person who posted or owns the listing blocked the caller.
create or replace function blocked_by_display(p_display uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from displays d join user_blocks b on b.blocker_id in (d.created_by, d.owner_id)
                 where d.id = p_display and b.blocked_id = auth.uid());
$$;
grant execute on function blocked_by_display(uuid) to anon, authenticated;

create or replace function blocked_by(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_blocks b where b.blocker_id = p_user and b.blocked_id = auth.uid());
$$;
grant execute on function blocked_by(uuid) to anon, authenticated;

-- Someone blocked cannot comment on the blocker's listing; the owner still sees every comment on
-- their own listing, so they can delete what a blocked person wrote before.
create policy "no comments where blocked" on comments as restrictive for insert
  to anon, authenticated with check (not blocked_by_display(display_id));
drop policy "read approved comments" on comments;
create policy "read approved comments" on comments for select
  using ((status = 'approved' or user_id = auth.uid() or is_moderator())
         and (user_id not in (select blocked_ids()) or is_display_owner(display_id)));

create or replace function check_comment_reply() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reply_to is null then
    return new;
  end if;
  if not exists (select 1 from comments c where c.id = new.reply_to
                 and c.display_id = new.display_id and c.reply_to is null) then
    raise exception 'You can only reply to a comment on this listing' using errcode = '23514';
  end if;
  if not exists (select 1 from displays d where d.id = new.display_id and d.owner_id = new.user_id) then
    raise exception 'Only the owner of this listing can reply' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger comments_reply before insert or update of reply_to on comments
  for each row execute function check_comment_reply();

create policy "owners delete comments on their listing" on comments for delete
  using (is_display_owner(display_id) or is_moderator());

-- ------------------------------------------------------------------- follows

create table display_follows (
  display_id uuid not null references displays on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, display_id)
);
create index display_follows_display on display_follows (display_id);

create table user_follows (
  follower_id uuid not null references profiles on delete cascade,
  followed_id uuid not null references profiles on delete cascade check (followed_id <> follower_id),
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id)
);
create index user_follows_followed on user_follows (followed_id);

alter table display_follows enable row level security;
alter table user_follows enable row level security;
-- Who follows whom stays private: each person sees only their own follows.
create policy "own display follows" on display_follows for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from displays d where d.id = display_id and d.status = 'live'));
create policy "own user follows" on user_follows for all
  using (follower_id = auth.uid()) with check (follower_id = auth.uid());
create policy "email accounts follow displays" on display_follows as restrictive for insert
  to anon, authenticated with check (not is_anonymous());
create policy "email accounts follow people" on user_follows as restrictive for insert
  to anon, authenticated with check (not is_anonymous());
create policy "no follows where blocked" on display_follows as restrictive for insert
  to anon, authenticated with check (not blocked_by_display(display_id));
create policy "no follows of a person who blocked you" on user_follows as restrictive for insert
  to anon, authenticated with check (not blocked_by(followed_id));
revoke update on display_follows, user_follows from anon, authenticated;

-- A block ends the blocked person's follows of the blocker and of the blocker's listings.
create or replace function drop_blocked_follows() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from user_follows where follower_id = new.blocked_id and followed_id = new.blocker_id;
  delete from display_follows f using displays d
   where f.user_id = new.blocked_id and d.id = f.display_id and new.blocker_id in (d.created_by, d.owner_id);
  return new;
end $$;
create trigger user_blocks_drop_follows after insert on user_blocks
  for each row execute function drop_blocked_follows();

-- ------------------------------------------------------------------- pages

-- Same as 0017, plus follow and owner state, who posted it, and replies on comments.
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
    'is_demo', d.is_demo,
    'source', d.source, 'website', d.website, 'starts_on', d.starts_on, 'ends_on', d.ends_on,
    'light_count', d.light_count, 'cost', d.cost,
    'mine', d.created_by = auth.uid(),
    'owner', coalesce(d.owner_id = auth.uid(), false),
    -- Imported places credit their guide; an owner's own home never names them.
    'poster', case when d.source is null and d.owner_id is null then pr.handle end,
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
               from photos p where p.display_id = d.id), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(jsonb_build_object(
                 -- The owner's comments carry no name or id, so nothing ties a person to their home.
                 'id', c.id, 'body', c.body, 'created_at', c.created_at,
                 'handle', case when c.user_id is distinct from d.owner_id then cp.handle end,
                 'user_id', case when c.user_id is distinct from d.owner_id then c.user_id end,
                 'reply_to', c.reply_to,
                 'by_owner', coalesce(c.user_id = d.owner_id, false))
                 order by c.created_at desc)
               from comments c join profiles cp on cp.id = c.user_id
               where c.display_id = d.id), '[]'::jsonb))
  from displays d join profiles pr on pr.id = d.created_by
  where d.slug = p_slug;
$$;

-- A public profile: the person's handle, the lights they posted and their tours. Row level
-- security keeps it to live displays, plus the caller's own ones waiting for review.
create or replace function profile_detail(p_handle text) returns jsonb
language sql stable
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
        -- A home its owner listed stays off their public profile, so a name never leads to an address.
        where d.created_by = p.id and d.source is null and (d.owner_id is null or p.id = auth.uid())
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
grant execute on function profile_detail(text) to anon, authenticated;

-- The caller's own lists for their profile: saves, follows and the people they blocked.
-- Saved or followed displays that are no longer shown drop out through row level security.
create or replace function my_social() returns jsonb
language sql stable
set search_path = public, extensions
as $$
  with mine as (
    select 'saved' as list, v.display_id, v.created_at from saves v where v.user_id = auth.uid()
    union all
    select 'following', f.display_id, f.created_at from display_follows f where f.user_id = auth.uid()
  ),
  shown as (
    select m.list, m.created_at, d.slug, d.title, d.city, ph.path_thumb as thumb,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
             else 'unknown'
           end as lit_state
    from mine m
    join displays d on d.id = m.display_id and d.status = 'live'
    left join photos ph on ph.id = d.cover_photo_id and ph.moderation = 'approved'
  )
  select jsonb_build_object(
    'saved', coalesce((select jsonb_agg(to_jsonb(s) - 'list' - 'created_at' order by s.created_at desc)
                       from shown s where s.list = 'saved'), '[]'::jsonb),
    'following', coalesce((select jsonb_agg(to_jsonb(s) - 'list' - 'created_at' order by s.created_at desc)
                           from shown s where s.list = 'following'), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'handle', p.handle) order by f.created_at desc)
                        from user_follows f join profiles p on p.id = f.followed_id
                        where f.follower_id = auth.uid()), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'handle', p.handle) order by p.handle)
                         from user_blocks b join profiles p on p.id = b.blocked_id
                         where b.blocker_id = auth.uid()), '[]'::jsonb))
  where auth.uid() is not null;
$$;
grant execute on function my_social() to authenticated;

-- ------------------------------------------------------------------- blocks in definer functions

-- Same as 0018, without displays posted by people the caller blocked.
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
      and d.created_by not in (select blocked_ids())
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


-- Same as 0019, without the stops or tours of people the caller blocked.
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
          and d.created_by not in (select blocked_ids())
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
    and t.created_by not in (select blocked_ids())
    and st_dwithin(t.start, st_point(p_lng, p_lat, 4326)::geography, least(greatest(coalesce(p_meters, 0), 0), 40234))
  order by t.star_count desc, t.created_at desc, t.id
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;
grant execute on function popular_tours(float8, float8, float8, season, int) to anon, authenticated;

