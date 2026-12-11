-- Same as 0037, except a ban closes reports only on the displays it hid: a home its owner claimed stays up, so its
-- open reports stay in the queue.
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
       or (target_type = 'comment' and target_id in (select id::text from comments where user_id = v_user)));
  return v_paths;
end $$;

