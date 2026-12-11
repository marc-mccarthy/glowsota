-- Same as 0037, plus a held cover photo hands the cover to another approved photo (it stays when there is none,
-- so an approval brings it back).
create or replace function screen_apply(p_kind text, p_id uuid, p_response jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not screen_flagged(p_response) then return false; end if;
  insert into screen_flags (kind, target_id) values (p_kind, p_id) on conflict do nothing;
  if p_kind = 'display' then
    update displays set status = 'pending', updated_at = now() where id = p_id and status = 'live';
  elsif p_kind = 'photo' then
    update photos set moderation = 'pending' where id = p_id and moderation = 'approved';
    update displays set cover_photo_id = coalesce(
      (select id from photos where display_id = displays.id and moderation = 'approved' order by created_at limit 1),
      cover_photo_id)
    where cover_photo_id = p_id;
  elsif p_kind = 'comment' then
    update comments set status = 'pending' where id = p_id and status = 'approved';
  end if;
  return true;
end $$;

revoke execute on function screen_apply(text, uuid, jsonb) from public, anon, authenticated;
