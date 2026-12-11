-- Same as 0046, except that a claim photo left by a ban says the sender was banned, not that the listing left the map.
create or replace function admin_queue()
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
           r.target_type || coalesce(': ' || tc.body, ': ' || tu.handle, ': ' || tt.name, '') || coalesce(E'\n' || r.details, ''),
           td.slug, tp.path_thumb, coalesce(pr.handle, 'a deleted account'), r.target_type, r.target_id
    from reports r
    left join profiles pr on pr.id = r.reporter_id
    left join photos tp on r.target_type = 'photo' and tp.id::text = r.target_id
    left join comments tc on r.target_type = 'comment' and tc.id::text = r.target_id
    left join profiles tu on r.target_type = 'user' and tu.id::text = r.target_id
    left join tours tt on r.target_type = 'tour' and tt.id::text = r.target_id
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
           case when u.banned_until > now() then 'Claim turned down when its sender was banned. Delete its photo.'
                else 'Claim turned down when the listing left the map. Delete its photo.' end,
           d.slug, null, pr.handle, null, null
    from owner_claims c
    join displays d on d.id = c.display_id
    join profiles pr on pr.id = c.user_id
    left join auth.users u on u.id = c.user_id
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
