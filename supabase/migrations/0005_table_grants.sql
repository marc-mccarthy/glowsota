-- Newer Supabase projects no longer grant table rights to anon, authenticated and
-- service_role by default; without them every API call fails before row level security runs.
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

-- trust_level must never be self-assigned
revoke update on profiles from anon, authenticated;
grant update (handle, display_name, avatar_path) on profiles to authenticated;

alter default privileges in schema public
  grant select, insert, update, delete on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant usage, select on sequences to anon, authenticated, service_role;
