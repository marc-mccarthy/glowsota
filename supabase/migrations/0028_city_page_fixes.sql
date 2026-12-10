set search_path = public, extensions;
-- City page review fixes: a posted city is cleaned so "Minneapolis MN", "Minneapolis, Minnesota" and
-- "Minneapolis 55401" share one page and a typed state never outranks the ZIP; the display page says
-- whether its city page lists it; city streets and the Best block start from the city's displays.

-- A US state, DC or Puerto Rico, by its code or its name in any case; null for anything else.
create or replace function state_code(p_name text) returns text
language sql immutable
set search_path = public
as $$
  select s.code from (values
    ('AL','alabama'),('AK','alaska'),('AZ','arizona'),('AR','arkansas'),('CA','california'),('CO','colorado'),
    ('CT','connecticut'),('DE','delaware'),('DC','district of columbia'),('FL','florida'),('GA','georgia'),
    ('HI','hawaii'),('ID','idaho'),('IL','illinois'),('IN','indiana'),('IA','iowa'),('KS','kansas'),
    ('KY','kentucky'),('LA','louisiana'),('ME','maine'),('MD','maryland'),('MA','massachusetts'),
    ('MI','michigan'),('MN','minnesota'),('MS','mississippi'),('MO','missouri'),('MT','montana'),
    ('NE','nebraska'),('NV','nevada'),('NH','new hampshire'),('NJ','new jersey'),('NM','new mexico'),
    ('NY','new york'),('NC','north carolina'),('ND','north dakota'),('OH','ohio'),('OK','oklahoma'),
    ('OR','oregon'),('PA','pennsylvania'),('PR','puerto rico'),('RI','rhode island'),('SC','south carolina'),
    ('SD','south dakota'),('TN','tennessee'),('TX','texas'),('UT','utah'),('VT','vermont'),('VA','virginia'),
    ('WA','washington'),('WV','west virginia'),('WI','wisconsin'),('WY','wyoming')) s(code, name)
  where lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g')) in (lower(s.code), s.name);
$$;

-- A trailing ZIP moves to the ZIP when none was given, and a trailing state (a code with or without a
-- comma, a full name after a comma, since "Port Washington" is a town) comes off. With a ZIP the ZIP
-- names the state; without one the state stays as ", XX", the form city_slug and display_state read.
create or replace function clean_city(p_city text, p_zip text, out city text, out zip text)
language plpgsql immutable
set search_path = public
as $$
declare
  v text := btrim(regexp_replace(p_city, '\s+', ' ', 'g'));
  v_zip text;
  v_state text;
  m text[];
begin
  m := regexp_match(v, '^(.*?)[\s,]+([0-9]{5})(-[0-9]{4})?$');
  if m is not null and btrim(m[1]) <> '' then
    v := btrim(m[1]);
    v_zip := m[2];
  end if;
  m := regexp_match(v, '^(.*\S)\s*,\s*([^,]+?)\.?$');
  if m is not null and state_code(m[2]) is not null then
    v := m[1];
    v_state := state_code(m[2]);
  else
    m := regexp_match(v, '^(.*\S)\s+([A-Za-z]{2})\.?$');
    if m is not null and state_code(m[2]) is not null then
      v := m[1];
      v_state := state_code(m[2]);
    end if;
  end if;
  zip := coalesce(nullif(btrim(p_zip), ''), v_zip);
  city := case when zip is null and v_state is not null then v || ', ' || v_state else v end;
end $$;

-- Same as 0027, with the city cleaned before it is checked and stored.
create or replace function create_display(
  p_title text, p_description text, p_lng float8, p_lat float8,
  p_address text, p_city text, p_zip text default null,
  p_tags text[] default '{}', p_hours text default null,
  p_season season default 'christmas', p_address_source text default 'pin')
returns table (id uuid, slug text, status display_status)
language plpgsql security definer
set search_path = public, extensions
as $$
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
                        address_source, tags, hours, created_by, status, street_segment_id)
  values (v_slug, p_season, season_year(), trim(p_title), nullif(trim(p_description), ''),
          v_pt, trim(p_address), v_city, v_zip, p_address_source, coalesce(p_tags, '{}'), v_hours,
          v_uid, v_status, nearest_street(v_pt))
  returning displays.id into v_id;

  return query select v_id, v_slug, v_status;
end $$;

-- Posts made before this get the same cleaning; guide rows keep the guide's own spelling.
update displays d set city = c.city, zip = c.zip
  from displays o, lateral clean_city(o.city, o.zip) c
 where o.id = d.id and o.source is null and not o.is_demo
   and (c.city, c.zip) is distinct from (o.city, o.zip);

-- The city's blocks, found from its displays (the displays_city index) rather than every hot street.
create or replace function city_segments(p_state text, p_city text, p_season season)
returns table (sid bigint)
language sql stable
set search_path = public
as $$
  select distinct d.street_segment_id
  from displays d
  where d.status = 'live' and d.season = p_season
    and d.state = upper(btrim(p_state)) and d.city_slug = city_slug(p_city)
    and d.confirmed_year >= season_year() - 1
    and d.street_segment_id is not null;
$$;
revoke execute on function city_segments(text, text, season) from public, anon, authenticated;

create or replace function city_streets(p_state text, p_city text, p_season season default 'christmas', p_limit int default 5)
returns table (id bigint, name text, city text, display_count int, lit_tonight int, glow_score int, lng float8, lat float8)
language sql stable security definer
set search_path = public, extensions
as $$
  with best as (
    select distinct on (coalesce(h.name, h.id::text)) h.*
    from city_segments(p_state, p_city, p_season) c
    join hot_streets h on h.id = c.sid and h.season = p_season
    order by coalesce(h.name, h.id::text), h.glow_score desc, h.id
  )
  select b.id, b.name, b.city, b.display_count, b.lit_tonight, b.glow_score, st_x(m.pt), st_y(m.pt)
  from best b, lateral (select st_closestpoint(b.geom, st_centroid(b.geom)) as pt) m
  order by b.glow_score desc, b.id
  limit least(greatest(p_limit, 1), 20);
$$;

create or replace function best_block(p_state text, p_city text, p_season season default 'christmas')
returns table (id bigint, name text, display_count int, lit_tonight int, score float8, lng float8, lat float8)
language sql stable security definer
set search_path = public, extensions
as $$
  with seg as (
    select h.id, h.name, h.display_count, h.lit_tonight, h.geom,
           (select coalesce(sum(s.score), 0) from displays d join display_scores s on s.display_id = d.id
             where d.street_segment_id = h.id and d.status = 'live' and d.season = p_season
               and d.confirmed_year >= season_year() - 1) as score
    from city_segments(p_state, p_city, p_season) c
    join hot_streets h on h.id = c.sid and h.season = p_season
  )
  select g.id, g.name, g.display_count, g.lit_tonight, g.score, st_x(m.pt), st_y(m.pt)
  from seg g, lateral (select st_closestpoint(g.geom, st_centroid(g.geom)) as pt) m
  where g.score > 0
  order by g.score desc, g.display_count desc, g.id
  limit 1;
$$;

-- Same as 0025, plus whether the city page (live, current Christmas displays with a state) lists it.
create or replace function display_detail(p_slug text) returns jsonb
language sql stable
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
