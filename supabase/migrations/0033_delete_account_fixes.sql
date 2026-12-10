-- Account deletion fixes. Deleting a comment or photo checked every comment and display for rows pointing
-- at it, because these foreign keys had no index: about 90 ms per display on DEV, past the API's 8 s limit.
create index comments_reply_to_idx on comments (reply_to);
create index displays_cover_photo_id_idx on displays (cover_photo_id);
create index display_revivals_display_id_idx on display_revivals (display_id);
create index displays_created_by_idx on displays (created_by);

-- Same as 0032, plus a check mode and reports on replies. With p_check it does all the work, then raises
-- 'account check passed' so it all rolls back: the app runs the check before it removes any file. Reports
-- on every comment that goes, including the owner's replies to the person's comments, go too. No default,
-- so a call without arguments still reaches the old function below, which the previous release calls.
create function delete_my_account(p_check boolean)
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
  if p_check then raise exception 'account check passed'; end if;
end $$;
revoke execute on function delete_my_account(boolean) from public;
grant execute on function delete_my_account(boolean) to authenticated;

-- The previous release's call; drop it once no installed app runs that release.
create or replace function delete_my_account()
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  perform delete_my_account(false);
end $$;
