-- Check-in rules. "This season" is the season year (July 1 to June 30, from season_start in
-- 0011), not the calendar year, so a Christmas seen lit on December 31 is still confirmed on
-- January 2. Pins unconfirmed this season dim; after 2 seasons they drop off the map.

create or replace function season_year(p_at timestamptz default now()) returns int
language sql stable
set search_path = public
as $$
  select extract(year from season_start(p_at))::int;
$$;
grant execute on function season_year(timestamptz) to anon, authenticated;

-- Same as 0011, except that it confirms the season year and says what happened, so the app can
-- tell a lone dark report that it waits for a second one: 'lit', 'dark' or 'dark_pending'.
drop function check_in(uuid, float8, float8, checkin_state);
create function check_in(p_display uuid, p_lng float8, p_lat float8, p_state checkin_state)
returns text language plpgsql security definer
set search_path = public, extensions
as $$
declare v_owner uuid; v_trust smallint; v_dark int;
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  select owner_id into v_owner from displays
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
  if p_state = 'lit' then
    update displays set last_lit_at = now(), confirmed_year = season_year() where id = p_display;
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

-- Same as 0001, except that new displays are confirmed for the season year, and posting a live
-- display that dropped off the map (unconfirmed for 2 seasons) brings that one back instead of
-- a copy, keeping its stars and comments. The poster then adds their photos to it.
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
          (select s.id from street_segments s
            where st_dwithin(s.geom::geography, v_pt, 60)
            order by s.geom <-> v_pt::geometry limit 1))
  returning displays.id into v_id;

  return query select v_id, v_slug, v_status;
end $$;


-- Same as 0013 and 0014, with the season year.
create or replace function displays_in_bbox(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8,
  p_season season default 'christmas', p_year int default null,
  p_tags text[] default '{}', p_lit_only boolean default false, p_photos boolean default false,
  p_new boolean default false, p_owner boolean default false, p_top boolean default false)
returns table (id uuid, slug text, title text, lng float8, lat float8,
               lit_state text, confirmed boolean, like_count int, thumb text)
language sql stable
set search_path = public, extensions
as $$
  with v as (
    select d.*, p.path_thumb,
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
      and (not p_owner or d.owner_id is not null)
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
  p_limit int default 20, p_season season default 'christmas',
  p_tags text[] default '{}', p_photos boolean default false, p_new boolean default false,
  p_owner boolean default false, p_top boolean default false)
returns table (id uuid, slug text, title text, lng float8, lat float8,
               lit_state text, confirmed boolean, like_count int, thumb text, meters float8)
language sql stable
set search_path = public, extensions
as $$
  with here as (select st_point(p_lng, p_lat, 4326)::geography as g),
  near as (
    select d.*, p.path_thumb,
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
      and (not p_owner or d.owner_id is not null)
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
    'mine', d.created_by = auth.uid(),
    'confirmed', d.confirmed_year >= season_year(),
    'lit_state', case
        when d.last_lit_at > now() - interval '12 hours'
             and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
        when d.last_dark_at > now() - interval '12 hours' then 'dark'
        else 'unknown' end,
    'last_lit_at', d.last_lit_at,
    'liked', exists (select 1 from likes l where l.display_id = d.id and l.user_id = auth.uid()),
    'saved', exists (select 1 from saves v where v.display_id = d.id and v.user_id = auth.uid()),
    'photos', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'full', p.path_full, 'thumb', p.path_thumb, 'pending', p.moderation <> 'approved')
                 order by p.created_at)
               from photos p where p.display_id = d.id), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', c.id, 'body', c.body, 'created_at', c.created_at, 'handle', pr.handle,
                 'user_id', c.user_id)
                 order by c.created_at desc)
               from comments c join profiles pr on pr.id = c.user_id
               where c.display_id = d.id), '[]'::jsonb))
  from displays d where d.slug = p_slug;
$$;

-- Same as 0008, with the season year, so search finds what the map shows.
create or replace function search_displays(
  p_query text, p_lng float8 default null, p_lat float8 default null, p_season season default 'christmas')
returns table (slug text, title text, city text, lng float8, lat float8)
language sql stable
set search_path = public, extensions
as $$
  with q as (
    select replace(replace(replace(lower(trim(p_query)), '\', '\\'), '%', '\%'), '_', '\_') as pattern,
           char_length(trim(p_query)) as len
  )
  select d.slug, d.title, d.city, st_x(d.location::geometry), st_y(d.location::geometry)
  from displays d, q
  where q.len >= 3
    and d.status = 'live'
    and d.season = p_season
    and d.confirmed_year >= season_year() - 1
    and lower(d.title) like '%' || q.pattern || '%'
  order by lower(d.title) like q.pattern || '%' desc,
           case when p_lng is null or p_lat is null then 0
                else d.location <-> st_point(p_lng, p_lat, 4326)::geography end,
           d.like_count desc,
           d.title
  limit 5;
$$;
