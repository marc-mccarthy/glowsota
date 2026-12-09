-- Demo data (scripts/seed-demo.mjs). Demo accounts and displays carry is_demo; their photos,
-- comments, stars and check-ins are demo because a demo account wrote them.
-- Demo photos are one shared pool under demo/ in the photo bucket, so clean-up never returns them.
set search_path = public, extensions;

alter table profiles add column is_demo boolean not null default false;
alter table displays add column is_demo boolean not null default false;

-- Same as 0004, plus is_demo so the page can say a demo listing is not a place to visit.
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
    'lit_state', case
        when d.last_lit_at > now() - interval '12 hours'
             and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
        when d.last_dark_at > now() - interval '12 hours' then 'dark'
        else 'unknown' end,
    'last_lit_at', d.last_lit_at,
    'liked', exists (select 1 from likes l where l.display_id = d.id and l.user_id = auth.uid()),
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

-- Same as 0001, except demo/ photo files are never returned for deletion.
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
    update photos set moderation = 'approved' where display_id = p_display and moderation = 'pending';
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

-- Same as 0001, except demo/ photo files are never returned for deletion.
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
  return v_paths;
end $$;
