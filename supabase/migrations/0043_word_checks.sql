set search_path = public, extensions;

-- Word checks: a bare domain (spamdeals.com, bit.ly) counts as a link; a post's address and hours are held like its
-- title and description; the owner's hours edit and profile names refuse a listed word or a link.

create or replace function held_text(p_text text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_text ~* '(https?://|www\.)'
    or p_text ~* '[[:alnum:]-]+\.(com|net|org|info|biz|io|xyz|top|ru|shop|site|online|ly)($|[^[:alnum:]])'
    or exists (select 1 from blocked_words w
               where lower(p_text) ~ ('(^|[^[:alnum:]])' || regexp_replace(w.term, '([^[:alnum:] ])', '\\\1', 'g')
                                      || '($|[^[:alnum:]])')), false);
$$;

-- Same as 0039, with the address and hours in the held check.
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
  if not coalesce(p_tags, '{}') <@ array['drive_by','walk_through','music_sync','free','ticketed','accessible','contest','photo_spot']
     or cardinality(p_tags) > 8 then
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
  v_status := case when v_trust >= 1 and not held_text(concat_ws(' ', p_title, p_description, p_address, v_hours)) then 'live'
                   else 'pending' end;

  insert into displays (slug, season, confirmed_year, title, description, location, address, city, zip,
                        address_source, tags, hours, created_by, self_listed, status, street_segment_id)
  values (v_slug, p_season, season_year(), trim(p_title), nullif(trim(p_description), ''),
          v_pt, trim(p_address), v_city, v_zip, p_address_source, coalesce(p_tags, '{}'), v_hours,
          v_uid, coalesce(p_self, false), v_status, nearest_street(v_pt))
  returning displays.id into v_id;

  return query select v_id, v_slug, v_status;
end $function$;

-- Same as 0022, refusing a listed word or a link: the listing is live, so holding it would take it off the map.
create or replace function set_display_hours(p_display uuid, p_hours text)
returns text language plpgsql security definer
set search_path = public
as $$
declare v_hours text := nullif(btrim(p_hours), '');
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  if char_length(v_hours) > 100 then raise exception 'Keep the hours under 100 letters'; end if;
  if held_text(v_hours) then raise exception 'Those hours have a word or link that is not allowed'; end if;
  update displays set hours = v_hours, updated_at = now()
   where id = p_display and owner_id = auth.uid() and status in ('live', 'pending');
  if not found then raise exception 'owners only'; end if;
  return v_hours;
end $$;

-- Runs as the owner to reach held_text; the role setting is still the API role, so data scripts may name anyone.
create or replace function check_profile_words() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('role') in ('anon', 'authenticated')
     and (new.handle is distinct from old.handle or new.display_name is distinct from old.display_name)
     and held_text(concat_ws(' ', new.handle, new.display_name)) then
    raise exception 'That name is not allowed' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger profiles_words before update of handle, display_name on profiles
  for each row execute function check_profile_words();
revoke execute on function check_profile_words() from public, anon, authenticated;
