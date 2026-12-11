-- Tour reports: a tour name with a listed word or a link is refused, a tour can be reported, the queue shows the
-- report with the tour's name and maker, and a moderator removes the tour. A ban also deletes the person's tours and
-- turns down their pending claims.
alter table reports drop constraint reports_target_type_check,
  add constraint reports_target_type_check check (target_type in ('display','photo','comment','user','tour'));

-- Runs as the owner to reach held_text, as check_profile_words does.
create or replace function check_tour_words() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if held_text(new.name) then
    raise exception 'That name is not allowed' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger tours_words before insert or update of name on tours
  for each row execute function check_tour_words();
revoke execute on function check_tour_words() from public, anon, authenticated;

-- Same as 0037, plus the tour maker.
create or replace function queue_person(p_kind text, p_id text) returns uuid
language sql stable security definer set search_path = public as $$
  with t as (
    select p_kind as kind, p_id as id where p_kind <> 'report'
    union all
    select r.target_type, r.target_id from reports r where p_kind = 'report' and r.id::text = p_id
  )
  select coalesce(
    (select d.created_by from t join displays d on t.kind = 'display' and d.id::text = t.id),
    (select ph.user_id from t join photos ph on t.kind = 'photo' and ph.id::text = t.id),
    (select cm.user_id from t join comments cm on t.kind = 'comment' and cm.id::text = t.id),
    (select pr.id from t join profiles pr on t.kind = 'user' and pr.id::text = t.id),
    (select tr.created_by from t join tours tr on t.kind = 'tour' and tr.id::text = t.id));
$$;

-- Same as 0045, plus pending claims and tours.
create or replace function admin_ban(p_kind text, p_id text)
returns text[] language plpgsql security definer set search_path = public as $$
declare v_user uuid := queue_person(p_kind, p_id); v_paths text[];
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  if v_user is null then raise exception 'nobody to ban'; end if;
  if v_user = auth.uid() or (select trust_level from profiles where id = v_user) >= 2 then
    raise exception 'moderators cannot be banned here';
  end if;
  -- The account the guide's places are imported under is never banned, as that would hide every place.
  if exists (select 1 from displays where created_by = v_user and source is not null) then
    raise exception 'this account holds imported places: hide the listing instead';
  end if;
  update auth.users set banned_until = 'infinity' where id = v_user;
  -- A claim that waits is turned down; its photo stays listed in the queue for deletion.
  update owner_claims set status = 'rejected', decided_at = now() where user_id = v_user and status = 'pending';
  -- A home its owner has claimed stays theirs.
  update displays set status = 'hidden', updated_at = now()
   where created_by = v_user and status in ('live', 'pending') and coalesce(owner_id, v_user) = v_user;
  update comments set status = 'rejected' where user_id = v_user;
  select coalesce(array_agg(x), '{}') into v_paths
    from photos, unnest(array[path_full, path_thumb]) x
   where user_id = v_user and moderation <> 'rejected' and x not like 'demo/%';
  update photos set moderation = 'rejected' where user_id = v_user;
  update displays d set cover_photo_id =
    (select p.id from photos p where p.display_id = d.id and p.moderation = 'approved' order by p.created_at limit 1)
  where cover_photo_id in (select id from photos where user_id = v_user);
  -- An owner's removal request stays open: while it waits, the home cannot be posted again.
  update reports set resolved_at = now()
   where resolved_at is null and reason <> 'my_home_remove'
     and ((target_type = 'user' and target_id = v_user::text)
       or (target_type = 'display' and target_id in (select id::text from displays
                                                      where created_by = v_user and coalesce(owner_id, v_user) = v_user))
       or (target_type = 'photo' and target_id in (select id::text from photos where user_id = v_user))
       or (target_type = 'comment' and target_id in (select id::text from comments where user_id = v_user))
       or (target_type = 'tour' and target_id in (select id::text from tours where created_by = v_user)));
  -- Tours have no hidden state; a tour is only its name and stops, so the ban deletes it.
  delete from tours where created_by = v_user;
  return v_paths;
end $$;

-- Same as 0037, plus the name of a reported tour.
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
           'Claim turned down when the listing left the map. Delete its photo.', d.slug, null, pr.handle, null, null
    from owner_claims c
    join displays d on d.id = c.display_id
    join profiles pr on pr.id = c.user_id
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

create or replace function admin_remove_tour(p_tour uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  update reports set resolved_at = now()
   where target_type = 'tour' and target_id = p_tour::text and resolved_at is null;
  delete from tours where id = p_tour;
end $$;
revoke execute on function admin_remove_tour(uuid) from public, anon;
grant execute on function admin_remove_tour(uuid) to authenticated;
