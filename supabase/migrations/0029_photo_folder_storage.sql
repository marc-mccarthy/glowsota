-- New photo files go under photos/<display id>/<photo_folder(display id)>/<file> (0028), so a public link
-- never starts with the uploader's id. Files under the old <user id>/ folders stay readable and deletable.
-- Runs only on Supabase (uses its storage schema); not covered by the local tests.
drop policy "upload to own folder" on storage.objects;
create policy "upload to own photo folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos'
              and (storage.foldername(name))[2] = public.photo_folder((storage.foldername(name))[1]));

drop policy "delete from own folder" on storage.objects;
create policy "delete from own folder" on storage.objects for delete to authenticated
  using (bucket_id = 'photos'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or (storage.foldername(name))[2] = public.photo_folder((storage.foldername(name))[1])));

drop policy "moderators read photos" on storage.objects;
create policy "moderators read photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos'
         and (public.is_moderator()
              or (storage.foldername(name))[1] = auth.uid()::text
              or (storage.foldername(name))[2] = public.photo_folder((storage.foldername(name))[1])));
