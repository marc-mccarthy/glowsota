-- 0030's policy, plus the owner: an owner who did not post the listing reads it while it waits for review or after
-- blocking its poster, so the owner panel loads its nightly times.
drop policy "read live or own displays" on displays;
create policy "read live or own displays" on displays for select
  using ((status = 'live' and (created_by not in (select blocked_ids()) or home_of is not null))
         or created_by = auth.uid() or owner_id = auth.uid() or is_moderator());
