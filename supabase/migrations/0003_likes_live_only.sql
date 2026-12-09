-- Likes count only on live displays. The old "for all" policy also allowed update,
-- which could move a like onto a pending or hidden display; likes now have no update.
drop policy "own likes" on likes;

create policy "read own likes" on likes for select using (user_id = auth.uid());
create policy "like live displays" on likes for insert
  with check (user_id = auth.uid()
              and exists (select 1 from displays d where d.id = display_id and d.status = 'live'));
create policy "unlike own" on likes for delete using (user_id = auth.uid());
