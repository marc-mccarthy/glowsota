-- Stars, one ranking score, and anonymous accounts that may only star and check in.

-- ---------------------------------------------------------------- anonymous accounts

create or replace function is_anonymous() returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
$$;
grant execute on function is_anonymous() to anon, authenticated;

-- Tables written directly through the API.
create policy "email accounts write comments" on comments as restrictive for insert
  to anon, authenticated with check (not is_anonymous());
create policy "email accounts save" on saves as restrictive for insert
  to anon, authenticated with check (not is_anonymous());
create policy "email accounts block" on user_blocks as restrictive for insert
  to anon, authenticated with check (not is_anonymous());
create policy "email accounts add push tokens" on push_tokens as restrictive for insert
  to anon, authenticated with check (not is_anonymous());
create policy "email accounts edit profiles" on profiles as restrictive for update
  to anon, authenticated using (not is_anonymous());

-- Security definer functions skip row level security, so tables written only through them get a trigger.
create or replace function refuse_anonymous() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if is_anonymous() then
    raise exception 'Sign in with your email to do this' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger displays_email_only before insert on displays for each row execute function refuse_anonymous();
create trigger photos_email_only before insert on photos for each row execute function refuse_anonymous();
create trigger reports_email_only before insert on reports for each row execute function refuse_anonymous();
create trigger owner_claims_email_only before insert on owner_claims for each row execute function refuse_anonymous();
create trigger homes_email_only before insert or update on homes for each row execute function refuse_anonymous();

-- Anonymous accounts cost nothing to make, so their dark check-ins never count toward the 2-person rule.
alter table checkins add column anonymous boolean not null default false;

-- Same as 0001, except that the check-in records whether the account is anonymous.
create or replace function check_in(p_display uuid, p_lng float8, p_lat float8, p_state checkin_state)
returns void language plpgsql security definer
set search_path = public, extensions
as $$
declare v_owner uuid; v_trust smallint; v_dark int;
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  select owner_id into v_owner from displays
   where id = p_display and status = 'live'
     and st_dwithin(location, st_point(p_lng, p_lat, 4326)::geography, 150);
  if not found then raise exception 'too far from display'; end if;
  if exists (select 1 from checkins
             where display_id = p_display and user_id = auth.uid()
               and created_at > now() - interval '6 hours') then
    raise exception 'already checked in';
  end if;
  insert into checkins (display_id, user_id, state, anonymous) values (p_display, auth.uid(), p_state, is_anonymous());
  if p_state = 'lit' then
    update displays set last_lit_at = now(),
                        confirmed_year = extract(year from now())::int
     where id = p_display;
  else
    -- it takes the owner, a trusted user, or 2 email accounts within 3 hours
    select trust_level into v_trust from profiles where id = auth.uid();
    select count(distinct user_id) into v_dark from checkins
     where display_id = p_display and state = 'dark' and not anonymous
       and created_at > now() - interval '3 hours';
    if v_owner = auth.uid() or v_trust >= 1 or v_dark >= 2 then
      update displays set last_dark_at = now() where id = p_display;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------- ranking score

-- The season runs July 1 to June 30, so a Christmas season spans New Year.
create or replace function season_start(p_at timestamptz default now()) returns timestamptz
language sql stable
set search_path = public
as $$
  select make_date(extract(year from p_at)::int - (extract(month from p_at) < 7)::int, 7, 1)::timestamptz;
$$;

-- The one score every ranking uses: each star counts 1 and each lit check-in this season 0.5
-- (one per person per day), both halving every 60 days, plus 0.5 per approved photo up to 3.
create or replace function compute_display_scores(p_at timestamptz default now())
returns table (display_id uuid, score float8)
language sql stable
set search_path = public
as $$
  with stars as (
    select l.display_id, sum(power(0.5, extract(epoch from p_at - l.created_at) / 86400 / 60)) as pts
    from likes l
    where l.created_at <= p_at
    group by l.display_id
  ), lit as (
    select c.display_id, sum(0.5 * power(0.5, extract(epoch from p_at - c.at) / 86400 / 60)) as pts
    from (select ch.display_id, max(ch.created_at) as at
          from checkins ch
          where ch.state = 'lit' and ch.created_at >= season_start(p_at) and ch.created_at <= p_at
          group by ch.display_id, ch.user_id, ch.created_at::date) c
    group by c.display_id
  ), pics as (
    select p.display_id, 0.5 * least(count(*), 3) as pts
    from photos p
    where p.moderation = 'approved'
    group by p.display_id
  )
  select d.id, coalesce(s.pts, 0) + coalesce(l.pts, 0) + coalesce(p.pts, 0)
  from displays d
  left join stars s on s.display_id = d.id
  left join lit l on l.display_id = d.id
  left join pics p on p.display_id = d.id
  where d.status = 'live';
$$;
revoke execute on function compute_display_scores(timestamptz) from public, anon, authenticated;

-- Kept in a table so rankings sort without adding up every star; pg_cron refreshes it every 10 minutes.
create table display_scores (
  display_id uuid primary key references displays on delete cascade,
  score float8 not null
);
create index display_scores_rank on display_scores (score desc);
alter table display_scores enable row level security;
create policy "scores are public" on display_scores for select using (true);
revoke insert, update, delete on display_scores from anon, authenticated;

create or replace function refresh_display_scores() returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not is_moderator() then raise exception 'moderators only'; end if;
  delete from display_scores s where not exists (select 1 from displays d where d.id = s.display_id and d.status = 'live');
  insert into display_scores (display_id, score)
  select c.display_id, c.score from compute_display_scores() c
  on conflict (display_id) do update set score = excluded.score
    where display_scores.score is distinct from excluded.score;
end $$;
revoke execute on function refresh_display_scores() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('refresh-display-scores', '*/10 * * * *', 'select public.refresh_display_scores()');
  end if;
end $$;
