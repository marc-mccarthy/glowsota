-- A banned account counts as anonymous until its sign-in expires (0051), so its writes said "Sign in with your
-- email". They now say the account is closed: in the shared guest refusal, in post_display and request_claim, and on
-- comments, which answered with a raw row-security error.

create function refuse_if_banned() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from auth.users where id = auth.uid() and banned_until > now()) then
    raise exception 'This account is closed for breaking the rules.' using errcode = '42501';
  end if;
end $$;
revoke execute on function refuse_if_banned() from public, anon, authenticated;

-- Same as 0011, with the ban checked first.
create or replace function refuse_anonymous() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  perform refuse_if_banned();
  if is_anonymous() then
    raise exception 'Sign in with your email to do this' using errcode = '42501';
  end if;
  return new;
end $$;

-- Named to run before comments_limit, so a banned account hears why before any count.
create trigger comments_email_only before insert on comments for each row execute function refuse_anonymous();

-- Same as 0057, with the ban checked first (create_display's own check would say "Sign in with your email").
create or replace function post_display(p_title text, p_description text, p_lng double precision, p_lat double precision, p_address text, p_city text, p_zip text DEFAULT NULL::text, p_tags text[] DEFAULT '{}'::text[], p_hours text DEFAULT NULL::text, p_season season DEFAULT 'christmas'::season, p_address_source text DEFAULT 'pin'::text, p_self boolean DEFAULT false, p_lights_on time DEFAULT NULL, p_lights_off time DEFAULT NULL)
 RETURNS TABLE(id uuid, slug text, status display_status)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v record;
begin
  perform refuse_if_banned();
  if p_lights_on is not null and p_lights_on = p_lights_off then
    raise exception 'The lights cannot go off when they come on';
  end if;
  select c.id, c.slug, c.status into v
    from create_display(p_title, p_description, p_lng, p_lat, p_address, p_city, p_zip, p_tags, p_hours, p_season,
                        p_address_source, p_self) c;
  update displays d set lights_on = p_lights_on, lights_off = p_lights_off
   where d.id = v.id
     and (d.created_at = now()
          or (auth.uid() = coalesce(d.owner_id, d.created_by) and (p_lights_on is not null or p_lights_off is not null)));
  return query select v.id, v.slug, v.status;
end $function$;

-- Same as 0030, with the ban checked first.
create or replace function request_claim(p_display uuid, p_photo_path text, p_note text default null)
returns bigint language plpgsql security definer
set search_path = public
as $$
declare v_uid uuid := auth.uid(); v_id bigint;
begin
  if v_uid is null then raise exception 'login required'; end if;
  perform refuse_if_banned();
  if is_anonymous() then
    raise exception 'Sign in with your email to do this' using errcode = '42501';
  end if;
  perform 1 from displays where id = p_display and status = 'live' and owner_id is null
                            and (not self_listed or created_by = v_uid) for update;
  if not found then raise exception 'This listing cannot be claimed'; end if;
  if p_photo_path is null or p_photo_path !~ ('^' || v_uid::text || '/' || p_display::text || '/[A-Za-z0-9_-]+\.jpg$') then
    raise exception 'invalid photo path';
  end if;
  if exists (select 1 from owner_claims where display_id = p_display and user_id = v_uid and status = 'pending') then
    raise exception 'Your claim is already waiting for review';
  end if;
  if (select count(*) from owner_claims where user_id = v_uid and created_at > now() - interval '1 day') >= 3 then
    raise exception 'claim limit reached: 3 per day';
  end if;
  insert into owner_claims (display_id, user_id, photo_path, code, note, evidence)
  values (p_display, v_uid, p_photo_path, claim_code(p_display), nullif(btrim(p_note), ''), 'photo with code')
  returning id into v_id;
  return v_id;
end $$;
