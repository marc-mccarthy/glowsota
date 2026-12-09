-- Photo storage. Runs only on Supabase (uses its storage schema); not covered by the local tests.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

-- Signed-in users may upload only into their own folder: photos/<user id>/<display id>/<file>
create policy "upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "delete from own folder" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Moderators delete rejected photos. The Storage API's remove needs select as well as delete.
create policy "moderators read photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (public.is_moderator() or (storage.foldername(name))[1] = auth.uid()::text));
create policy "moderators delete photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_moderator());
