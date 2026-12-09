-- A blocked person's comments are hidden from the person who blocked them.
alter table user_blocks add constraint user_blocks_not_self check (blocker_id <> blocked_id);

drop policy "read approved comments" on comments;
create policy "read approved comments" on comments for select
  using ((status = 'approved' or user_id = auth.uid() or is_moderator())
         and not exists (select 1 from user_blocks b
                         where b.blocker_id = auth.uid() and b.blocked_id = comments.user_id));

-- Same as 0001, plus each comment's author id so the page can offer "Block".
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
