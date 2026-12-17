-- Same as 0063's admin_queue and 0065's send_pushes, except that a reported comment's line breaks become spaces, so
-- nothing of it reads as the reporter's note, and only a failure a retry can fix is sent again.
set search_path = public, extensions;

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
           r.target_type || coalesce(': ' || regexp_replace(tc.body, '\s*\n\s*', ' ', 'g'), ': ' || tu.handle, ': ' || tt.name, ': ' || td.title, '') || coalesce(E'\n' || r.details, ''),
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

create or replace function send_pushes() returns int
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_key text;
  v_batch record;
  v_id bigint;
  v_sent int := 0;
begin
  if exists (select 1 from push_requests) then
    -- A request that failed in a way a retry can fix (no answer, a server error, too many requests) takes back its
    -- people's marks, so they are due again; a refusal such as a revoked key is not retried every minute.
    delete from push_sent s
     using push_requests r, net._http_response h, push_tokens p
     where h.id = r.id and (h.status_code is null or h.status_code >= 500 or h.status_code = 429)
       and p.token = any(r.tokens) and s.user_id = p.user_id and s.sent_at = r.sent_at;
    delete from push_tokens
     where token in (select dead_push_tokens(r.tokens, h.content)
                     from push_requests r join net._http_response h on h.id = r.id);
    delete from push_requests r
     where r.sent_at < now() - interval '1 hour' or exists (select 1 from net._http_response h where h.id = r.id);
  end if;
  for v_batch in
    select array_agg(m.token order by m.n) as tokens,
           jsonb_agg(jsonb_build_object('to', m.token, 'title', m.title, 'body', m.body, 'sound', 'default',
                                        'channelId', 'lights', 'data', jsonb_build_object('url', m.url)) order by m.n) as body
    from (select d.*, row_number() over () as n from due_pushes() d) m
    group by (m.n - 1) / 100
  loop
    if v_sent = 0 then
      v_key := (select decrypted_secret from vault.decrypted_secrets where name = 'expo_access_token');
    end if;
    v_id := net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_batch.body,
      headers := jsonb_strip_nulls(jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json',
                                                     'Authorization', 'Bearer ' || v_key)),
      timeout_milliseconds := 20000);
    insert into push_requests (id, tokens) values (v_id, v_batch.tokens) on conflict (id) do nothing;
    v_sent := v_sent + array_length(v_batch.tokens, 1);
  end loop;
  return v_sent;
end $$;

revoke execute on function send_pushes() from public, anon, authenticated;
