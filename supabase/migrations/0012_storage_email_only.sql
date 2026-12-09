-- Anonymous accounts may not upload photo files (0011 refuses them the photos row).
-- Runs only on Supabase (uses its storage schema); not covered by the local tests.
create policy "email accounts upload photos" on storage.objects as restrictive for insert to authenticated
  with check (not public.is_anonymous());
