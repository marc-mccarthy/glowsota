-- Owner claims and the owner's controls. A person claims a listing with a photo, taken from the
-- street, that shows a code the app gave them for it (in a window or on the door), so an old photo
-- or a passer-by's snapshot will not do. The photo sits in the private `claims` bucket
-- (0023_claim_storage.sql), which only moderators and the claimant read, so it never ties a name to a home. A
-- moderator's approval makes the claimant the owner (`owner_id`). The owner switches the lights on or
-- off for tonight, sets the hours and removes the listing.

alter table owner_claims
  add column photo_path text,
  add column code text,
  add column note text check (char_length(note) <= 500),
  add column decided_at timestamptz;
create unique index owner_claims_one_pending on owner_claims (display_id, user_id) where status = 'pending';
create index owner_claims_pending on owner_claims (created_at) where status = 'pending';
create index owner_claims_user on owner_claims (user_id, created_at);

-- When the owner switched the lights off tonight; a passer-by's "lit" does not overrule it.
alter table displays add column owner_dark_at timestamptz;

-- The caller's code for claiming one listing: the same each time this season, different per person.
create or replace function claim_code(p_display uuid) returns text
language plpgsql stable security definer
set search_path = public, extensions
as $$
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  return upper(substr(md5(auth.uid()::text || ':' || p_display::text || ':' || season_year()), 1, 6));
end $$;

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
  perform 1 from displays where id = p_display and status = 'live' and owner_id is null for update;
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

-- The caller's latest claim on a display: 'pending', 'approved', 'rejected' or null.
create or replace function my_claim(p_display uuid) returns text
language sql stable security definer
set search_path = public
as $$
  select status::text from owner_claims
   where display_id = p_display and user_id = auth.uid()
   order by created_at desc, id desc limit 1;
$$;

-- Approving makes the claimant the owner of a live listing and turns down the other claims on it.
-- Returns the decided claims' photo paths, which the caller deletes from the claims bucket.
create or replace function admin_set_claim(p_claim bigint, p_approve boolean)
returns text[] language plpgsql security definer
set search_path = public
as $$
declare v_display uuid; v_user uuid; v_paths text[];
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  select display_id, user_id into v_display, v_user from owner_claims
   where id = p_claim and status = 'pending' for update;
  if not found then raise exception 'claim not found'; end if;
  if p_approve and v_user = auth.uid() then raise exception 'Another moderator decides your own claim'; end if;
  if p_approve then
    update displays set owner_id = v_user, updated_at = now()
     where id = v_display and owner_id is null and status = 'live';
    if not found then raise exception 'This listing already has an owner or is off the map'; end if;
  end if;
  select coalesce(array_agg(photo_path) filter (where photo_path is not null), '{}') into v_paths from owner_claims
   where status = 'pending' and (id = p_claim or (p_approve and display_id = v_display));
  update owner_claims
     set status = case when p_approve and id = p_claim then 'approved'::moderation_state else 'rejected' end,
         decided_at = now(), photo_path = null
   where status = 'pending' and (id = p_claim or (p_approve and display_id = v_display));
  return v_paths;
end $$;

-- A claim turned down when its listing left the map keeps its photo path until a moderator deletes
-- the photo from the queue; returns the path, which the caller deletes from the claims bucket.
create or replace function admin_clear_claim_photo(p_claim bigint)
returns text[] language plpgsql security definer
set search_path = public
as $$
declare v_path text;
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  select photo_path into v_path from owner_claims
   where id = p_claim and status <> 'pending' and photo_path is not null for update;
  if not found then raise exception 'claim photo not found'; end if;
  update owner_claims set photo_path = null where id = p_claim;
  return array[v_path];
end $$;

-- A listing that leaves the map turns down the claims waiting on it, so none is approved later.
-- Their photos then wait in the moderator queue to be deleted (admin_clear_claim_photo).
create or replace function drop_claims_off_map() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  update owner_claims set status = 'rejected', decided_at = now()
   where display_id = new.id and status = 'pending';
  return new;
end $$;
create trigger displays_drop_claims after update of status on displays
  for each row when (old.status = 'live' and new.status <> 'live') execute function drop_claims_off_map();

-- Tonight's switch. It stores no check-in, so it never records where the owner was.
create or replace function set_display_tonight(p_display uuid, p_on boolean)
returns text language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  if p_on then
    update displays set last_lit_at = now(), owner_dark_at = null, confirmed_year = season_year()
     where id = p_display and owner_id = auth.uid() and status = 'live';
  else
    update displays set last_dark_at = now(), owner_dark_at = now()
     where id = p_display and owner_id = auth.uid() and status = 'live';
  end if;
  if not found then raise exception 'owners only'; end if;
  return case when p_on then 'lit' else 'dark' end;
end $$;

create or replace function set_display_hours(p_display uuid, p_hours text)
returns text language plpgsql security definer
set search_path = public
as $$
declare v_hours text := nullif(btrim(p_hours), '');
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  if char_length(v_hours) > 100 then raise exception 'Keep the hours under 100 letters'; end if;
  update displays set hours = v_hours, updated_at = now()
   where id = p_display and owner_id = auth.uid() and status in ('live', 'pending');
  if not found then raise exception 'owners only'; end if;
  return v_hours;
end $$;

-- The owner takes their listing off the map at once, whatever its state and however often; a
-- "This is my home" report asks a moderator to remove it for good, with its photos.
create or replace function remove_my_listing(p_display uuid)
returns void language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  update displays set status = 'hidden', updated_at = now()
   where id = p_display and owner_id = auth.uid() and status in ('live', 'pending');
  if not found then raise exception 'owners only'; end if;
  insert into reports (reporter_id, target_type, target_id, reason, details)
  values (auth.uid(), 'display', p_display::text, 'my_home_remove', 'Removed by the owner');
end $$;

-- Same as 0015, except that a "lit" check-in does not overrule the owner's "off" tonight: it still
-- confirms the season, and says 'owner_off' so the app can explain.
drop function check_in(uuid, float8, float8, checkin_state);
create function check_in(p_display uuid, p_lng float8, p_lat float8, p_state checkin_state)
returns text language plpgsql security definer
set search_path = public, extensions
as $$
declare v_owner uuid; v_trust smallint; v_dark int; v_owner_off boolean;
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  select owner_id, coalesce(owner_dark_at > now() - interval '12 hours', false) into v_owner, v_owner_off from displays
   where id = p_display and status = 'live'
     and st_dwithin(location, st_point(p_lng, p_lat, 4326)::geography, 150)
  -- one check-in per display at a time, so two dark reports at once both see each other
  for update;
  if not found then raise exception 'too far from display'; end if;
  if exists (select 1 from checkins
             where display_id = p_display and user_id = auth.uid()
               and created_at > now() - interval '6 hours') then
    raise exception 'already checked in';
  end if;
  insert into checkins (display_id, user_id, state, anonymous) values (p_display, auth.uid(), p_state, is_anonymous());
  if p_state = 'lit' and v_owner_off and v_owner is distinct from auth.uid() then
    update displays set confirmed_year = season_year() where id = p_display;
    return 'owner_off';
  end if;
  if p_state = 'lit' then
    update displays set last_lit_at = now(), owner_dark_at = null, confirmed_year = season_year() where id = p_display;
    return 'lit';
  end if;
  -- it takes the owner, a trusted user, or 2 email accounts within 3 hours
  select trust_level into v_trust from profiles where id = auth.uid();
  select count(distinct user_id) into v_dark from checkins
   where display_id = p_display and state = 'dark' and not anonymous
     and created_at > now() - interval '3 hours';
  if v_owner = auth.uid() or v_trust >= 1 or v_dark >= 2 then
    update displays set last_dark_at = now() where id = p_display;
    return 'dark';
  end if;
  return 'dark_pending';
end $$;
revoke execute on function check_in(uuid, float8, float8, checkin_state) from public, anon;
grant execute on function check_in(uuid, float8, float8, checkin_state) to authenticated;

revoke execute on function claim_code(uuid), request_claim(uuid, text, text), admin_set_claim(bigint, boolean), admin_clear_claim_photo(bigint),
  set_display_tonight(uuid, boolean), set_display_hours(uuid, text), remove_my_listing(uuid) from public, anon;
grant execute on function claim_code(uuid), request_claim(uuid, text, text), admin_set_claim(bigint, boolean), admin_clear_claim_photo(bigint),
  set_display_tonight(uuid, boolean), set_display_hours(uuid, text), remove_my_listing(uuid) to authenticated;
-- display_detail calls it for everyone; with no signed-in user it finds nothing.
grant execute on function my_claim(uuid) to anon, authenticated;

-- Same as 0001, plus pending claims on live listings, with the photo, the code and the note, and
-- photos of claims turned down when their listing left the map, to delete.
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
  union all
    -- thumb is a path in the private claims bucket; the code is what the photo must show.
    select 'claim', c.id::text, d.id, c.created_at, d.title,
           d.address || ', ' || d.city || E'\nCode: ' || c.code || coalesce(E'\n' || c.note, ''),
           d.slug, c.photo_path, pr.handle
    from owner_claims c
    join displays d on d.id = c.display_id and d.status = 'live'
    join profiles pr on pr.id = c.user_id
    where c.status = 'pending'
  union all
    select 'claim_photo', c.id::text, d.id, c.decided_at, d.title,
           'Claim turned down when the listing left the map. Delete its photo.', d.slug, null, pr.handle
    from owner_claims c
    join displays d on d.id = c.display_id
    join profiles pr on pr.id = c.user_id
    where c.status <> 'pending' and c.photo_path is not null
  order by 4;
end $$;

-- Same as 0020, plus the caller's claim.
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
    'claim', case when auth.uid() is not null and d.owner_id is distinct from auth.uid() then my_claim(d.id) end,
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
