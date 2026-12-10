set search_path = public, extensions;
-- City pages (design: web routes `/mn/[city]`, and contests and awards): a city's top displays, its
-- hot streets and the "Best block in [city]" award. A display's state comes from a ", WI" at the end
-- of its city (the guide's style for places outside Minnesota), else its ZIP, else Minnesota for rows
-- known to be there (guide imports, demo rows, MetroGIS addresses).

-- The state of a US ZIP from its first three digits (USPS ranges); null for military and unknown ones.
create or replace function zip_state(p_zip text) returns text
language sql immutable
set search_path = public
as $$
  select case
    when p_zip is null or p_zip !~ '^[0-9]{5}$' then null
    else (select st from (values
      (5, 5, 'NY'), (6, 7, 'PR'), (8, 8, 'VI'), (9, 9, 'PR'), (10, 27, 'MA'), (28, 29, 'RI'),
      (30, 38, 'NH'), (39, 49, 'ME'), (50, 54, 'VT'), (55, 55, 'MA'), (56, 59, 'VT'), (60, 69, 'CT'),
      (70, 89, 'NJ'), (100, 149, 'NY'), (150, 196, 'PA'), (197, 199, 'DE'), (200, 200, 'DC'),
      (201, 201, 'VA'), (202, 205, 'DC'), (206, 219, 'MD'), (220, 246, 'VA'), (247, 268, 'WV'),
      (270, 289, 'NC'), (290, 299, 'SC'), (300, 319, 'GA'), (320, 339, 'FL'), (341, 349, 'FL'),
      (350, 369, 'AL'), (370, 385, 'TN'), (386, 397, 'MS'), (398, 399, 'GA'), (400, 427, 'KY'),
      (430, 459, 'OH'), (460, 479, 'IN'), (480, 499, 'MI'), (500, 528, 'IA'), (530, 549, 'WI'),
      (550, 567, 'MN'), (569, 569, 'DC'), (570, 577, 'SD'), (580, 588, 'ND'), (590, 599, 'MT'),
      (600, 629, 'IL'), (630, 658, 'MO'), (660, 679, 'KS'), (680, 693, 'NE'), (700, 714, 'LA'),
      (716, 729, 'AR'), (730, 731, 'OK'), (733, 733, 'TX'), (734, 749, 'OK'), (750, 799, 'TX'),
      (800, 816, 'CO'), (820, 831, 'WY'), (832, 838, 'ID'), (840, 847, 'UT'), (850, 865, 'AZ'),
      (870, 884, 'NM'), (885, 885, 'TX'), (889, 898, 'NV'), (900, 961, 'CA'), (967, 968, 'HI'),
      (969, 969, 'GU'), (970, 979, 'OR'), (980, 994, 'WA'), (995, 999, 'AK')) r(lo, hi, st)
     where left(p_zip, 3)::int between r.lo and r.hi)
  end;
$$;

-- "Blaine" and "Hudson, WI" become "blaine" and "hudson"; accents drop and "Saint Paul" reads
-- "st-paul" like "St. Paul", so one town has one page. The app's citySlug matches it.
create or replace function city_slug(p_city text) returns text
language sql immutable
set search_path = public
as $$
  select nullif(btrim(regexp_replace(regexp_replace(
           translate(lower(btrim(regexp_replace(p_city, ',\s*[A-Za-z]{2}\s*$', ''))),
                     'àáâäãåāçčèéêëēìíîïīñòóôöõøōšùúûüūýÿž', 'aaaaaaacceeeeeiiiiinooooooosuuuuuyyz'),
           '[^a-z0-9]+', '-', 'g'), '(^|-)saint(?=-|$)', '\1st', 'g'), '-'), '');
$$;

create or replace function display_state(p_zip text, p_city text, p_known_mn boolean) returns text
language sql immutable
set search_path = public
as $$
  select coalesce(upper(substring(p_city from ',\s*([A-Za-z]{2})\s*$')), zip_state(p_zip),
                  case when p_known_mn then 'MN' end);
$$;

alter table displays
  add column state text generated always as
    (display_state(zip, city, source is not null or is_demo or address_source = 'metrogis')) stored,
  add column city_slug text generated always as (city_slug(city)) stored;
create index displays_city on displays (state, city_slug, season) where status = 'live';

-- The page: the city's name as most of its displays spell it, counts, the extent of the shown ones
-- (so one misplaced pin does not zoom the map out), and its 20 best
-- displays by the one score (0011). Reads as the caller, so blocks and policies apply. Null when the
-- city has no display on the map.
create or replace function city_page(p_state text, p_city text, p_season season default 'christmas')
returns jsonb
language sql stable
set search_path = public, extensions
as $$
  with d as (
    select d.id, d.slug, d.title, d.city, d.tags, d.like_count, d.confirmed_year, d.created_at,
           st_x(d.location::geometry) as lng, st_y(d.location::geometry) as lat,
           p.path_thumb, coalesce(s.score, 0) as score,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
             else 'unknown'
           end as lit
    from displays d
    left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
    left join display_scores s on s.display_id = d.id
    where d.status = 'live' and d.season = p_season
      and d.confirmed_year >= season_year() - 1
      and d.state = upper(btrim(p_state)) and d.city_slug = city_slug(p_city)
  ), top as (
    select * from d order by d.score desc, d.like_count desc, d.created_at, d.id limit 20
  )
  select jsonb_build_object(
    'name', (select mode() within group (order by btrim(regexp_replace(d.city, ',\s*[A-Za-z]{2}\s*$', ''))) from d),
    'state', upper(btrim(p_state)),
    'slug', city_slug(p_city),
    'display_count', (select count(*) from d),
    'lit_tonight', (select count(*) from d where d.lit = 'lit'),
    'contest_count', (select count(*) from d where 'contest' = any(d.tags)),
    'bounds', (select jsonb_build_array(min(t.lng), min(t.lat), max(t.lng), max(t.lat)) from top t),
    'top', (select jsonb_agg(jsonb_build_object(
              'id', t.id, 'slug', t.slug, 'title', t.title, 'lng', t.lng, 'lat', t.lat, 'lit_state', t.lit,
              'confirmed', t.confirmed_year >= season_year(), 'like_count', t.like_count, 'thumb', t.path_thumb)
              order by t.score desc, t.like_count desc, t.created_at, t.id)
            from top t))
  where exists (select 1 from d);
$$;
grant execute on function city_page(text, text, season) to anon, authenticated;

-- The city's hot streets (blocks with at least one of its displays), brightest first, each street
-- once at its brightest block, with the point the map flies to.
create or replace function city_streets(p_state text, p_city text, p_season season default 'christmas', p_limit int default 5)
returns table (id bigint, name text, city text, display_count int, lit_tonight int, glow_score int, lng float8, lat float8)
language sql stable security definer
set search_path = public, extensions
as $$
  with seg as (
    select h.* from hot_streets h
    where h.season = p_season
      and exists (select 1 from displays d
                  where d.street_segment_id = h.id and d.status = 'live' and d.season = p_season
                    and d.confirmed_year >= season_year() - 1
                    and d.state = upper(btrim(p_state)) and d.city_slug = city_slug(p_city))
  ), best as (
    select distinct on (coalesce(g.name, g.id::text)) g.*
    from seg g
    order by coalesce(g.name, g.id::text), g.glow_score desc, g.id
  )
  select b.id, b.name, b.city, b.display_count, b.lit_tonight, b.glow_score, st_x(m.pt), st_y(m.pt)
  from best b, lateral (select st_closestpoint(b.geom, st_centroid(b.geom)) as pt) m
  order by b.glow_score desc, b.id
  limit least(greatest(p_limit, 1), 20);
$$;
grant execute on function city_streets(text, text, season, int) to anon, authenticated;

-- "Best block in [city]": the city's hot-street block whose displays add up to the highest score
-- (stars, lit check-ins and photos, 0011). None until some block has a star or a check-in.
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
    from hot_streets h
    where h.season = p_season
      and exists (select 1 from displays d
                  where d.street_segment_id = h.id and d.status = 'live' and d.season = p_season
                    and d.confirmed_year >= season_year() - 1
                    and d.state = upper(btrim(p_state)) and d.city_slug = city_slug(p_city))
  )
  select g.id, g.name, g.display_count, g.lit_tonight, g.score, st_x(m.pt), st_y(m.pt)
  from seg g, lateral (select st_closestpoint(g.geom, st_centroid(g.geom)) as pt) m
  where g.score > 0
  order by g.score desc, g.display_count desc, g.id
  limit 1;
$$;
grant execute on function best_block(text, text, season) to anon, authenticated;

-- Same as 0022, plus the state and city slug, so the page links to its city.
create or replace function display_detail(p_slug text) returns jsonb
language sql stable
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'id', d.id, 'slug', d.slug, 'title', d.title, 'description', d.description,
    'address', d.address, 'city', d.city, 'zip', d.zip, 'tags', d.tags,
    'state', d.state, 'city_slug', d.city_slug,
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
