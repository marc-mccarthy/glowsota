-- Same as 0056, plus `claimable`: whether the caller may claim the listing, by request_claim's own rule.
set search_path = public, extensions;

create or replace function display_detail(p_slug text)
returns jsonb
language sql stable security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    -- The server's clock, which also dates the map files, so the map can tell which news is newer.
    'as_of', (extract(epoch from now()) * 1000)::bigint,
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
    'lights_on', to_char(d.lights_on, 'HH24:MI'), 'lights_off', to_char(d.lights_off, 'HH24:MI'),
    'mine', d.created_by = auth.uid(),
    'owner', coalesce(d.owner_id = auth.uid(), false),
    -- The same rule as request_claim, so "Claim it" shows only where a claim can go through (the owner chose to
    -- show this, though it tells a stranger that a home was posted by the person who lives there).
    'claimable', d.status = 'live' and d.owner_id is null and (not d.self_listed or d.created_by is not distinct from auth.uid()),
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
                 order by (p.id = d.cover_photo_id) is true desc, p.created_at)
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
                 'pending', c.status <> 'approved',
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
