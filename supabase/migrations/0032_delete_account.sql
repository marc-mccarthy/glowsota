-- Account deletion. The app first removes the person's own files through the Storage API (my_account_files
-- lists them), then calls delete_my_account; every row they posted goes with the account through the
-- foreign keys. Other people's files on the displays that go with it wait in the moderators' queue.

-- Files the database knows are the caller's: their photos and their claim photos (never the demo pool).
create or replace function my_account_files()
returns table (bucket text, path text)
language sql stable security definer
set search_path = public
as $$
  select 'photos', f.path
  from photos p
  cross join lateral (values (p.path_full), (p.path_thumb)) f(path)
  where auth.uid() is not null and p.user_id = auth.uid() and f.path is not null and f.path not like 'demo/%'
  union
  select 'claims', c.photo_path
  from owner_claims c
  where auth.uid() is not null and c.user_id = auth.uid() and c.photo_path is not null;
$$;
revoke execute on function my_account_files() from public;
grant execute on function my_account_files() to authenticated;

-- Other people's files that went with a deleted account's displays. The deleted person could not remove
-- them, so a moderator does (admin_take_trash); no API role reads the table.
create table file_trash (
  id bigint generated always as identity primary key,
  bucket text not null check (bucket in ('photos', 'claims')),
  path text not null,
  created_at timestamptz not null default now()
);
alter table file_trash enable row level security;
revoke all on file_trash from anon, authenticated;

-- A "remove my home" request outlives the account that sent it, so a moderator still removes the home
-- for good; the person's other reports go with them.
alter table reports alter column reporter_id drop not null,
  drop constraint reports_reporter_id_fkey,
  add constraint reports_reporter_id_fkey foreign key (reporter_id) references profiles on delete set null;

-- Deletes the caller's account and everything they posted. A display they posted that someone else owns
-- (an approved claim) passes to its owner instead, so the owner keeps their listing. A display that goes
-- while a "remove my home" request waits on it leaves its address opted out, so deleting the account that
-- posted a home cannot undo the homeowner's request. Reports about the person or their posts go too, so the
-- moderators' queue never points at nothing.
create or replace function delete_my_account()
returns void
language plpgsql security definer
set search_path = public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'login required'; end if;
  update displays set created_by = owner_id
   where created_by = v_uid and owner_id is not null and owner_id <> v_uid;
  insert into location_optouts (location, address)
    select d.location, d.address from displays d
    where d.created_by = v_uid and exists (
      select 1 from reports r where r.target_type = 'display' and r.target_id = d.id::text
        and r.reason = 'my_home_remove' and r.resolved_at is null);
  insert into file_trash (bucket, path)
    select 'photos', f.path
    from photos p
    join displays d on d.id = p.display_id
    cross join lateral (values (p.path_full), (p.path_thumb)) f(path)
    where d.created_by = v_uid and p.user_id <> v_uid and f.path is not null and f.path not like 'demo/%'
    union
    select 'claims', c.photo_path
    from owner_claims c
    join displays d on d.id = c.display_id
    where d.created_by = v_uid and c.user_id <> v_uid and c.photo_path is not null;
  delete from reports r
  where (r.reporter_id = v_uid and not (r.reason = 'my_home_remove' and r.resolved_at is null))
     or (r.target_type = 'user' and r.target_id = v_uid::text)
     or (r.target_type = 'display' and r.target_id in (select d.id::text from displays d where d.created_by = v_uid))
     or (r.target_type = 'photo' and r.target_id in (
           select p.id::text from photos p join displays d on d.id = p.display_id
           where p.user_id = v_uid or d.created_by = v_uid))
     or (r.target_type = 'comment' and r.target_id in (
           select c.id::text from comments c join displays d on d.id = c.display_id
           where c.user_id = v_uid or d.created_by = v_uid));
  delete from auth.users where id = v_uid;
end $$;
revoke execute on function delete_my_account() from public;
grant execute on function delete_my_account() to authenticated;

-- Hands a moderator up to 100 of one bucket's waiting files to delete, and forgets them.
create or replace function admin_take_trash(p_bucket text)
returns text[] language plpgsql security definer
set search_path = public
as $$
declare v_paths text[];
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  with taken as (
    delete from file_trash where id in (
      select id from file_trash where bucket = p_bucket order by id limit 100 for update skip locked)
    returning path)
  select coalesce(array_agg(path), '{}') into v_paths from taken;
  return v_paths;
end $$;
revoke execute on function admin_take_trash(text) from public;
grant execute on function admin_take_trash(text) to authenticated;

-- Same as 0022, plus reports whose sender deleted their account, and one item per bucket with files left by
-- deleted accounts.
create or replace function admin_queue()
returns table (kind text, id text, display_id uuid, created_at timestamptz, title text, detail text,
               slug text, thumb text, reporter text)
language plpgsql stable security definer
set search_path = public, extensions
as $$
begin
  if not is_moderator() then raise exception 'moderators only'; end if;
  return query
    select 'display'::text, d.id::text, d.id, d.created_at, d.title,
           d.address || ', ' || d.city || coalesce(E'\n' || d.description, ''),
           d.slug, p.path_thumb, pr.handle
    from displays d
    join profiles pr on pr.id = d.created_by
    left join photos p on p.id = d.cover_photo_id
    where d.status = 'pending'
  union all
    select 'photo', ph.id::text, d.id, ph.created_at, d.title, 'New photo', d.slug, ph.path_thumb, pr.handle
    from photos ph
    join displays d on d.id = ph.display_id and d.status = 'live'
    join profiles pr on pr.id = ph.user_id
    where ph.moderation = 'pending'
  union all
    select 'report', r.id::text,
           (select d.id from displays d where r.target_type = 'display' and d.id::text = r.target_id),
           r.created_at, r.reason,
           r.target_type || ' ' || r.target_id || coalesce(E'\n' || r.details, ''),
           (select d.slug from displays d where r.target_type = 'display' and d.id::text = r.target_id),
           null, coalesce(pr.handle, 'a deleted account')
    from reports r left join profiles pr on pr.id = r.reporter_id
    where r.resolved_at is null
  union all
    -- thumb is a path in the private claims bucket; the code is what the photo must show.
    select 'claim', c.id::text, d.id, c.created_at, d.title,
           d.address || ', ' || d.city || E'\nCode: ' || c.code || coalesce(E'\n' || c.note, ''),
           d.slug, c.photo_path, pr.handle
    from owner_claims c
    join displays d on d.id = c.display_id and d.status = 'live'
    join profiles pr on pr.id = c.user_id
    where c.status = 'pending'
  union all
    select 'claim_photo', c.id::text, d.id, c.decided_at, d.title,
           'Claim turned down when the listing left the map. Delete its photo.', d.slug, null, pr.handle
    from owner_claims c
    join displays d on d.id = c.display_id
    join profiles pr on pr.id = c.user_id
    where c.status <> 'pending' and c.photo_path is not null
  union all
    select 'trash', t.bucket, null::uuid, min(t.created_at), 'Files left by deleted accounts',
           count(*) || ' files in ' || t.bucket || '. Delete them (100 at a time).', null, null, 'a deleted account'
    from file_trash t
    group by t.bucket
  order by 4;
end $$;
