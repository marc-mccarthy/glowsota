-- Same as 0011, except that a banned person counts as anonymous: their sign-in stays valid until it expires (about an
-- hour), and every write anonymous accounts are refused checks this function, so a ban takes effect at once.
create or replace function is_anonymous() returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
      or exists (select 1 from auth.users where id = auth.uid() and banned_until > now());
$$;
