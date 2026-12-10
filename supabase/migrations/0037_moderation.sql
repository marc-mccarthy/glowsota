set search_path = public, extensions;

-- Moderation (Part 3 chunk 5): a blocked-words list, the AI screen, bans, and reports on photos and comments in
-- the queue.

-- ---------------------------------------------------------------- blocked words
-- Text with a listed word, or with a link, is held for review: displays and comments wait as pending.
-- Moderators edit the list on /admin; nobody else can read it.
create table blocked_words (
  term text primary key check (term = lower(btrim(term)) and char_length(term) between 2 and 60),
  created_at timestamptz not null default now()
);
alter table blocked_words enable row level security;
insert into blocked_words (term) values
  ('casino'), ('viagra'), ('cialis'), ('bitcoin'), ('crypto'), ('forex'), ('onlyfans'), ('porn'), ('xxx'),
  ('escort'), ('payday loan'), ('click here'), ('buy followers'), ('free money'), ('whatsapp'), ('telegram');

create or replace function held_text(p_text text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_text ~* '(https?://|www\.)'
    or exists (select 1 from blocked_words w
               where lower(p_text) ~ ('(^|[^[:alnum:]])' || regexp_replace(w.term, '([^[:alnum:] ])', '\\\1', 'g')
                                      || '($|[^[:alnum:]])')), false);
$$;

create or replace function hold_held_comment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if held_text(new.body) then new.status := 'pending'; end if;
  return new;
end $$;
create trigger comments_held before insert on comments
  for each row execute function hold_held_comment();

create or replace function admin_words()
returns setof text language plpgsql stable security definer set search_path = public as $$
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  return query select term from blocked_words order by term;
end $$;

create or replace function admin_set_word(p_term text, p_blocked boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  if p_blocked then
    insert into blocked_words (term) values (lower(btrim(p_term))) on conflict do nothing;
  else
    delete from blocked_words where term = lower(btrim(p_term));
  end if;
end $$;

-- ---------------------------------------------------------------- AI screen
-- Every user's new display, photo and comment is queued here. A pg_cron job sends each to the screening
-- provider through pg_net and holds what it flags. With no `moderation_key` in Vault the screen is off and
-- the queue is cleared after a day. The provider lives in screen_request and screen_flagged only.
create table screenings (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('display', 'photo', 'comment')),
  target_id uuid not null,
  request_id bigint,
  created_at timestamptz not null default now()
);
alter table screenings enable row level security;
-- What the screen flagged, so approving a display never approves a flagged photo with it, and the queue says why.
create table screen_flags (
  kind text not null,
  target_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (kind, target_id)
);
alter table screen_flags enable row level security;

create or replace function queue_screening() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Separate ifs, as a row has only its own table's fields.
  if tg_table_name = 'displays' then
    if new.source is not null or new.is_demo then return null; end if;
  elsif tg_table_name = 'photos' then
    if new.path_thumb like 'demo/%' then return null; end if;
  elsif exists (select 1 from profiles where id = new.user_id and is_demo) then
    return null;
  end if;
  insert into screenings (kind, target_id) values (left(tg_table_name, -1), new.id);
  return null;
end $$;
create trigger displays_screen after insert on displays for each row execute function queue_screening();
create trigger photos_screen after insert on photos for each row execute function queue_screening();
create trigger comments_screen after insert on comments for each row execute function queue_screening();

-- What the provider is asked: OpenAI's omni-moderation-latest, text or one image. Null when the post is gone.
create or replace function screen_request(p_kind text, p_id uuid, p_project_url text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('model', 'omni-moderation-latest', 'input', x.input)
  from (
    select to_jsonb(d.title || coalesce(E'\n' || d.description, '')) as input
      from displays d where p_kind = 'display' and d.id = p_id
    union all
    select jsonb_build_array(jsonb_build_object('type', 'image_url', 'image_url', jsonb_build_object(
             'url', rtrim(p_project_url, '/') || '/storage/v1/object/public/photos/' || ph.path_thumb)))
      from photos ph where p_kind = 'photo' and ph.id = p_id
    union all
    select to_jsonb(cm.body) from comments cm where p_kind = 'comment' and cm.id = p_id
  ) x;
$$;

create or replace function screen_flagged(p_response jsonb) returns boolean
language sql immutable as $$
  select coalesce(bool_or((r ->> 'flagged')::boolean), false)
  from jsonb_array_elements(coalesce(p_response -> 'results', '[]')) r;
$$;

-- Holds a flagged post for review: a live display or an approved photo or comment becomes pending.
create or replace function screen_apply(p_kind text, p_id uuid, p_response jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not screen_flagged(p_response) then return false; end if;
  insert into screen_flags (kind, target_id) values (p_kind, p_id) on conflict do nothing;
  if p_kind = 'display' then
    update displays set status = 'pending', updated_at = now() where id = p_id and status = 'live';
  elsif p_kind = 'photo' then
    update photos set moderation = 'pending' where id = p_id and moderation = 'approved';
  elsif p_kind = 'comment' then
    update comments set status = 'pending' where id = p_id and status = 'approved';
  end if;
  return true;
end $$;

-- Reads the answers that came back, then sends up to 50 new posts. Returns how many were sent.
-- A failed or lost answer lets the post stand, as it would with the screen off.
create or replace function screen_posts()
returns int language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
  v_key text := (select decrypted_secret from vault.decrypted_secrets where name = 'moderation_key');
  v_row record;
  v_body jsonb;
  v_sent int := 0;
begin
  if v_url is null or v_key is null then
    delete from screenings where created_at < now() - interval '1 day';
    return 0;
  end if;
  for v_row in
    select s.id, s.kind, s.target_id, r.status_code, r.content
      from screenings s join net._http_response r on r.id = s.request_id
  loop
    if v_row.status_code = 200 then
      begin
        perform screen_apply(v_row.kind, v_row.target_id, v_row.content::jsonb);
      exception when invalid_text_representation then
        raise warning 'screen answer % is not JSON', v_row.id;
      end;
    end if;
    delete from screenings where id = v_row.id;
  end loop;
  delete from screenings where request_id is not null and created_at < now() - interval '1 day';
  for v_row in select s.id, s.kind, s.target_id from screenings s where s.request_id is null order by s.id limit 50 loop
    v_body := screen_request(v_row.kind, v_row.target_id, v_url);
    if v_body is null then
      delete from screenings where id = v_row.id;
      continue;
    end if;
    update screenings set request_id = net.http_post(
      url := 'https://api.openai.com/v1/moderations',
      body := v_body,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
      timeout_milliseconds := 20000)
    where id = v_row.id;
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end $$;

-- Same as 0030, except a trusted poster's display with held text waits for review too.
create or replace function create_display(p_title text, p_description text, p_lng double precision, p_lat double precision, p_address text, p_city text, p_zip text DEFAULT NULL::text, p_tags text[] DEFAULT '{}'::text[], p_hours text DEFAULT NULL::text, p_season season DEFAULT 'christmas'::season, p_address_source text DEFAULT 'pin'::text, p_self boolean DEFAULT false)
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
  v_status := case when v_trust >= 1 and not held_text(p_title || ' ' || coalesce(p_description, '')) then 'live'
                   else 'pending' end;

  insert into displays (slug, season, confirmed_year, title, description, location, address, city, zip,
                        address_source, tags, hours, created_by, self_listed, status, street_segment_id)
  values (v_slug, p_season, season_year(), trim(p_title), nullif(trim(p_description), ''),
          v_pt, trim(p_address), v_city, v_zip, p_address_source, coalesce(p_tags, '{}'), v_hours,
          v_uid, coalesce(p_self, false), v_status, nearest_street(v_pt))
  returning displays.id into v_id;

  return query select v_id, v_slug, v_status;
end $function$;

-- ---------------------------------------------------------------- comments in the queue

create or replace function admin_set_comment(p_comment uuid, p_state moderation_state)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  update comments set status = p_state where id = p_comment;
  if not found then raise exception 'comment not found'; end if;
  update reports set resolved_at = now()
   where target_type = 'comment' and target_id = p_comment::text and resolved_at is null;
end $$;

-- ---------------------------------------------------------------- bans
-- The person behind a queue item: its poster, or for a report, whoever posted (or is) its target.
create or replace function queue_person(p_kind text, p_id text) returns uuid
language sql stable security definer set search_path = public as $$
  with t as (
    select p_kind as kind, p_id as id where p_kind <> 'report'
    union all
    select r.target_type, r.target_id from reports r where p_kind = 'report' and r.id::text = p_id
  )
  select coalesce(
    (select d.created_by from t join displays d on t.kind = 'display' and d.id::text = t.id),
    (select ph.user_id from t join photos ph on t.kind = 'photo' and ph.id::text = t.id),
    (select cm.user_id from t join comments cm on t.kind = 'comment' and cm.id::text = t.id),
    (select pr.id from t join profiles pr on t.kind = 'user' and pr.id::text = t.id));
$$;

-- Bans the person behind a queue item: they can no longer sign in or renew a session, and everything they
-- posted leaves the map. Returns their photo paths, which the caller deletes through the Storage API.
create or replace function admin_ban(p_kind text, p_id text)
returns text[] language plpgsql security definer set search_path = public as $$
declare v_user uuid := queue_person(p_kind, p_id); v_paths text[];
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  if v_user is null then raise exception 'nobody to ban'; end if;
  if v_user = auth.uid() or (select trust_level from profiles where id = v_user) >= 2 then
    raise exception 'moderators cannot be banned here';
  end if;
  -- The account the guide's places are imported under is never banned, as that would hide every place.
  if exists (select 1 from displays where created_by = v_user and source is not null) then
    raise exception 'this account holds imported places: hide the listing instead';
  end if;
  update auth.users set banned_until = 'infinity' where id = v_user;
  -- A home its owner has claimed stays theirs.
  update displays set status = 'hidden', updated_at = now()
   where created_by = v_user and status in ('live', 'pending') and coalesce(owner_id, v_user) = v_user;
  update comments set status = 'rejected' where user_id = v_user;
  select coalesce(array_agg(x), '{}') into v_paths
    from photos, unnest(array[path_full, path_thumb]) x
   where user_id = v_user and moderation <> 'rejected' and x not like 'demo/%';
  update photos set moderation = 'rejected' where user_id = v_user;
  update displays d set cover_photo_id =
    (select p.id from photos p where p.display_id = d.id and p.moderation = 'approved' order by p.created_at limit 1)
  where cover_photo_id in (select id from photos where user_id = v_user);
  -- An owner's removal request stays open: while it waits, the home cannot be posted again.
  update reports set resolved_at = now()
   where resolved_at is null and reason <> 'my_home_remove'
     and ((target_type = 'user' and target_id = v_user::text)
       or (target_type = 'display' and target_id in (select id::text from displays where created_by = v_user))
       or (target_type = 'photo' and target_id in (select id::text from photos where user_id = v_user))
       or (target_type = 'comment' and target_id in (select id::text from comments where user_id = v_user)));
  return v_paths;
end $$;

-- ---------------------------------------------------------------- photo decisions
-- Same as 0006, except approving a display leaves the photos the screen flagged waiting in the queue.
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
    update photos set moderation = 'approved'
     where display_id = p_display and moderation = 'pending'
       and not exists (select 1 from screen_flags f where f.kind = 'photo' and f.target_id = photos.id);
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
      from photos, unnest(array[path_full, path_thumb]) x
     where display_id = p_display and x not like 'demo/%';
  end if;
  update reports set resolved_at = now()
   where target_type = 'display' and target_id = p_display::text and resolved_at is null;
  return v_paths;
end $$;

-- Same as 0006, plus a decision resolves the photo's open reports.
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
  select coalesce(array_agg(x), '{}') into v_paths from unnest(v_paths) x where x not like 'demo/%';
  if p_state = 'rejected' then
    update displays set cover_photo_id =
      (select id from photos where display_id = displays.id and moderation = 'approved' order by created_at limit 1)
    where cover_photo_id = p_photo;
  end if;
  update reports set resolved_at = now()
   where target_type = 'photo' and target_id = p_photo::text and resolved_at is null;
  return v_paths;
end $$;

-- ---------------------------------------------------------------- the queue
-- Same as 0032, plus pending comments, each report's target (with its display, photo or comment text), what the
-- screen flagged, and the name of whoever a ban on the item would hit.
drop function admin_queue();
create function admin_queue()
returns table (kind text, id text, display_id uuid, created_at timestamptz, title text, detail text,
               slug text, thumb text, reporter text, target_type text, target_id text, ban_name text)
language plpgsql stable security definer
set search_path = public, extensions
as $$
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  return query
  select q.kind, q.id, q.display_id, q.created_at, q.title,
         q.detail || case when exists (select 1 from screen_flags f where f.kind = q.kind and f.target_id::text = q.id)
                          then E'\nFlagged by the screen' else '' end,
         q.slug, q.thumb, q.reporter, q.target_type, q.target_id,
         (select pr.handle from profiles pr where pr.id = queue_person(q.kind, q.id))
  from (
    select 'display'::text as kind, d.id::text as id, d.id as display_id, d.created_at, d.title,
           d.address || ', ' || d.city || coalesce(E'\n' || d.description, '') as detail,
           d.slug, p.path_thumb as thumb, pr.handle as reporter, null::text as target_type, null::text as target_id
    from displays d
    join profiles pr on pr.id = d.created_by
    left join photos p on p.id = d.cover_photo_id
    where d.status = 'pending'
  union all
    select 'photo', ph.id::text, d.id, ph.created_at, d.title, 'New photo', d.slug, ph.path_thumb, pr.handle, null, null
    from photos ph
    join displays d on d.id = ph.display_id and d.status = 'live'
    join profiles pr on pr.id = ph.user_id
    where ph.moderation = 'pending'
  union all
    select 'comment', cm.id::text, d.id, cm.created_at, d.title, cm.body, d.slug, null, pr.handle, null, null
    from comments cm
    join displays d on d.id = cm.display_id
    join profiles pr on pr.id = cm.user_id
    where cm.status = 'pending'
  union all
    select 'report', r.id::text, td.id, r.created_at, r.reason,
           r.target_type || coalesce(': ' || tc.body, ': ' || tu.handle, '') || coalesce(E'\n' || r.details, ''),
           td.slug, tp.path_thumb, coalesce(pr.handle, 'a deleted account'), r.target_type, r.target_id
    from reports r
    left join profiles pr on pr.id = r.reporter_id
    left join photos tp on r.target_type = 'photo' and tp.id::text = r.target_id
    left join comments tc on r.target_type = 'comment' and tc.id::text = r.target_id
    left join profiles tu on r.target_type = 'user' and tu.id::text = r.target_id
    left join displays td on td.id::text = case r.target_type when 'display' then r.target_id
                                                             when 'photo' then tp.display_id::text
                                                             when 'comment' then tc.display_id::text end
    where r.resolved_at is null
  union all
    -- thumb is a path in the private claims bucket; the code is what the photo must show.
    select 'claim', c.id::text, d.id, c.created_at, d.title,
           d.address || ', ' || d.city || E'\nCode: ' || c.code || coalesce(E'\n' || c.note, ''),
           d.slug, c.photo_path, pr.handle, null, null
    from owner_claims c
    join displays d on d.id = c.display_id and d.status = 'live'
    join profiles pr on pr.id = c.user_id
    where c.status = 'pending'
  union all
    select 'claim_photo', c.id::text, d.id, c.decided_at, d.title,
           'Claim turned down when the listing left the map. Delete its photo.', d.slug, null, pr.handle, null, null
    from owner_claims c
    join displays d on d.id = c.display_id
    join profiles pr on pr.id = c.user_id
    where c.status <> 'pending' and c.photo_path is not null
  union all
    select 'trash', t.bucket, null::uuid, min(t.created_at), 'Files left by deleted accounts',
           count(*) || ' files in ' || t.bucket || '. Delete them (100 at a time).', null, null, 'a deleted account',
           null, null
    from file_trash t
    group by t.bucket
  ) q
  order by q.created_at;
end $$;

-- ---------------------------------------------------------------- add_photo
-- Same as 0030, plus a lock per person and display, so parallel uploads cannot pass 6 a day.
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
  perform pg_advisory_xact_lock(hashtext('add_photo:' || v_uid::text || p_display::text));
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

revoke all on blocked_words, screenings, screen_flags from anon, authenticated;
revoke execute on function held_text(text), hold_held_comment(), queue_screening(), screen_request(text, uuid, text),
  screen_flagged(jsonb), screen_apply(text, uuid, jsonb), screen_posts(), queue_person(text, text)
  from public, anon, authenticated;
revoke execute on function admin_words(), admin_set_word(text, boolean), admin_set_comment(uuid, moderation_state),
  admin_ban(text, text), admin_queue() from public, anon;
grant execute on function admin_words(), admin_set_word(text, boolean), admin_set_comment(uuid, moderation_state),
  admin_ban(text, text), admin_queue() to authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_net;
    create extension if not exists pg_cron;
    perform cron.schedule('screen-posts', '* * * * *', 'select public.screen_posts()');
  else
    raise notice 'pg_net or pg_cron is not available: posts are screened only when screen_posts() is called';
  end if;
end $$;
