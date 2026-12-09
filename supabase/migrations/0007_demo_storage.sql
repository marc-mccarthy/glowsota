-- The shared demo photo pool under demo/ is never deleted through the Storage API.
-- Runs only on Supabase (uses its storage schema); not covered by the local tests.
drop policy "moderators delete photos" on storage.objects;
create policy "moderators delete photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_moderator() and name not like 'demo/%');
