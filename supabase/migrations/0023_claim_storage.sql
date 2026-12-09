-- Claim photos: a private bucket that only moderators and the claimant read, so a claim never ties a
-- person to a home in public.
-- Runs only on Supabase (uses its storage schema); not covered by the local tests.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('claims', 'claims', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

-- Email accounts upload only into their own folder: claims/<user id>/<display id>/<file>
create policy "claimants upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'claims' and (storage.foldername(name))[1] = auth.uid()::text and not public.is_anonymous());
-- Moderators read them to decide, and delete them once decided; the claimant may delete their own.
-- The Storage API's remove needs select as well as delete.
create policy "moderators and claimants read claim photos" on storage.objects for select to authenticated
  using (bucket_id = 'claims' and (public.is_moderator() or (storage.foldername(name))[1] = auth.uid()::text));
create policy "moderators and claimants delete claim photos" on storage.objects for delete to authenticated
  using (bucket_id = 'claims' and (public.is_moderator() or (storage.foldername(name))[1] = auth.uid()::text));
