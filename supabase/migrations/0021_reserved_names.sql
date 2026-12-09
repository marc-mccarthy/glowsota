-- The app is now Lit & Found: its names are reserved too, as `glowsota` was in 0020_social.sql.
create or replace function check_handle() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and new.handle is distinct from old.handle
     and (new.handle ~ '^(user_|glowsota|givemethemike|lit_?(and_?|n_?)?found)'
          or new.handle ~ '^(admin|administrator|moderator|mod|support|help|staff|official|owner)(_|$)') then
    raise exception 'That name is reserved' using errcode = '23514';
  end if;
  return new;
end $$;
