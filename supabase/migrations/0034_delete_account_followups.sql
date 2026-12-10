-- Account deletion follow-ups. Every deleted display looked for its claims through the whole table,
-- because the 0022 index on display_id covers only waiting claims.
create index owner_claims_display_id_idx on owner_claims (display_id);

-- Same as 0033, except a null p_check counts as a check, so only an explicit false deletes for real.
create or replace function delete_my_account(p_check boolean)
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
  with gone_comments as (
    select c.id from comments c join displays d on d.id = c.display_id
    where c.user_id = v_uid or d.created_by = v_uid
    union
    select r.id from comments r join comments c on c.id = r.reply_to where c.user_id = v_uid)
  delete from reports r
  where (r.reporter_id = v_uid and not (r.reason = 'my_home_remove' and r.resolved_at is null))
     or (r.target_type = 'user' and r.target_id = v_uid::text)
     or (r.target_type = 'display' and r.target_id in (select d.id::text from displays d where d.created_by = v_uid))
     or (r.target_type = 'photo' and r.target_id in (
           select p.id::text from photos p join displays d on d.id = p.display_id
           where p.user_id = v_uid or d.created_by = v_uid))
     or (r.target_type = 'comment' and r.target_id in (select g.id::text from gone_comments g));
  delete from auth.users where id = v_uid;
  if coalesce(p_check, true) then raise exception 'account check passed'; end if;
end $$;
