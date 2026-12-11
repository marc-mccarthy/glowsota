set search_path = public, extensions;

-- Date night: a "Photo spot" tag, and a route goal that favors walk-through and photo-spot displays.

-- Same as 0037, plus the photo_spot tag.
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

-- Same as 0038, plus the 'date' goal: a walk-through or photo-spot display counts its score twice plus one, so
-- even a new one is worth a stop; everything else ranks as 'popular'.
create or replace function route_stops(p_area jsonb, p_meters double precision DEFAULT 0, p_goal text DEFAULT 'popular'::text, p_season season DEFAULT 'christmas'::season, p_limit integer DEFAULT 60, p_tonight boolean DEFAULT false)
 RETURNS TABLE(kind text, id text, slug text, title text, city text, lng double precision, lat double precision, displays integer, lit integer, popular double precision, lights double precision, lights_on text, lights_off text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_area geometry;
begin
  if p_goal is null or p_goal not in ('popular', 'lights', 'date') then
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
           case when f.favored then 2 * coalesce(s.score, 0) + 1 else coalesce(s.score, 0) end::float8 as score
    from displays d
    left join display_scores s on s.display_id = d.id
    cross join lateral (select p_goal = 'date' and d.tags && array['walk_through', 'photo_spot'] as favored) f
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
