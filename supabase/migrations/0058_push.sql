-- Push notifications (Part 4 chunk 5): a phone that switched alerts on hears when a display its person follows, or
-- a stop on a tour they saved or starred, lights up. Off by default: no row here means no alerts.
set search_path = public, extensions;

-- One row per phone, in 0001's table. Read and written only through the functions below, so a token never reaches
-- the API and a phone can move to the account that now uses it.
alter table push_tokens
  add column follows boolean not null default false,
  add column tours boolean not null default false,
  add constraint push_tokens_expo check (token ~ '^Expo(nent)?PushToken\[[^\]]{1,200}\]$') not valid;
create index push_tokens_user on push_tokens (user_id);

-- The last alert a person got about a display or tour, so each one alerts at most once a night.
create table push_sent (
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('display', 'tour')),
  target_id uuid not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, target_id)
);

-- A batch handed to Expo, kept until its answer is read for phones that removed the app.
create table push_requests (
  id bigint primary key,
  tokens text[] not null,
  sent_at timestamptz not null default now()
);

alter table push_sent enable row level security;
alter table push_requests enable row level security;
revoke all on push_tokens, push_sent, push_requests from anon, authenticated;
drop policy "own push tokens" on push_tokens;
drop policy "email accounts add push tokens" on push_tokens;

create index displays_lit_at on displays (last_lit_at) where status = 'live';
create index tours_stops on tours using gin (stops jsonb_path_ops);

-- Sets this phone's alerts for the signed-in person; both off forgets the phone. A phone belongs to the last
-- account that switched alerts on there, and an account keeps its 10 newest phones.
create function set_push(p_token text, p_platform text, p_follows boolean, p_tours boolean) returns void
language plpgsql security definer
set search_path = public, extensions
as $$
begin
  if auth.uid() is null or is_anonymous() then
    raise exception 'Sign in with email to get alerts';
  end if;
  if not (coalesce(p_follows, false) or coalesce(p_tours, false)) then
    delete from push_tokens where token = p_token and user_id = auth.uid();
    return;
  end if;
  insert into push_tokens (token, user_id, platform, follows, tours)
  values (p_token, auth.uid(), p_platform, coalesce(p_follows, false), coalesce(p_tours, false))
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, follows = excluded.follows, tours = excluded.tours,
        updated_at = now();
  delete from push_tokens
   where user_id = auth.uid()
     and token not in (select token from push_tokens where user_id = auth.uid() order by updated_at desc, token limit 10);
end $$;

-- This phone's alerts for the signed-in person.
create function my_push(p_token text) returns jsonb
language sql stable security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'follows', coalesce((select follows from push_tokens where token = p_token and user_id = auth.uid()), false),
    'tours', coalesce((select tours from push_tokens where token = p_token and user_id = auth.uid()), false));
$$;
grant execute on function set_push(text, text, boolean, boolean), my_push(text) to authenticated;

-- The alerts due now, marked as sent: one per person for each followed display, or saved or starred tour, that lit up
-- in the last 30 minutes, at most once every 12 hours. Nobody hears about their own listing, a display they marked
-- lit themselves, or a display (never a home) or tour from a person they blocked.
create function due_pushes() returns table (token text, title text, body text, url text)
language sql security definer
set search_path = public, extensions
as $$
  with lit as (
    select d.id, d.slug, d.title, d.created_by, d.owner_id, d.home_of
    from displays d
    where d.status = 'live' and d.last_lit_at > now() - interval '30 minutes'
      and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at)
  ),
  wanted as (
    select f.user_id, 'display' as kind, l.id as target_id, l.title, 'The lights are on tonight.' as body,
           '/d/' || l.slug as url, l.id as display_id, l.created_by, l.owner_id, l.home_of, null::uuid as tour_by
    from lit l join display_follows f on f.display_id = l.id
    union all
    select u.user_id, 'tour', t.id, t.name, 'A stop on this tour is lit tonight.', '/tour/' || t.id, l.id, l.created_by, l.owner_id, l.home_of, t.created_by
    from lit l
    join tours t on t.stops @> jsonb_build_array(jsonb_build_object('kind', 'display', 'id', l.id::text))
    cross join lateral (select t.created_by as user_id union select ts.user_id from tour_stars ts where ts.tour_id = t.id) u
  ),
  picked as (
    select distinct on (w.user_id, w.kind, w.target_id) w.user_id, w.kind, w.target_id, w.title, w.body, w.url
    from wanted w
    where w.user_id is distinct from w.owner_id
      and exists (select 1 from push_tokens p
                  where p.user_id = w.user_id and case w.kind when 'display' then p.follows else p.tours end)
      and not exists (select 1 from checkins c
                      where c.display_id = w.display_id and c.user_id = w.user_id and c.state = 'lit'
                        and c.created_at > now() - interval '12 hours')
      -- As in 0030, a block never hides a home, or the missing alert would show whose home it is.
      and not exists (select 1 from user_blocks b
                      where b.blocker_id = w.user_id
                        and ((w.home_of is null and b.blocked_id = w.created_by) or b.blocked_id = w.tour_by))
      and not exists (select 1 from push_sent s
                      where s.user_id = w.user_id and s.kind = w.kind and s.target_id = w.target_id
                        and s.sent_at > now() - interval '12 hours')
    order by w.user_id, w.kind, w.target_id
  ),
  marked as (
    insert into push_sent (user_id, kind, target_id)
    select user_id, kind, target_id from picked
    on conflict (user_id, kind, target_id) do update set sent_at = now()
    returning user_id, kind, target_id
  )
  select p.token, k.title, k.body, k.url
  from picked k
  join marked m using (user_id, kind, target_id)
  join push_tokens p on p.user_id = k.user_id and case k.kind when 'display' then p.follows else p.tours end
  order by p.token, k.url;
$$;

-- The tokens in a batch that Expo's answer says are gone (the app was removed from that phone).
create function dead_push_tokens(p_tokens text[], p_answer text) returns setof text
language plpgsql immutable
set search_path = public, extensions
as $$
begin
  return query
    select p_tokens[t.n::int]
    from jsonb_array_elements(p_answer::jsonb -> 'data') with ordinality as t(e, n)
    where t.e #>> '{details,error}' = 'DeviceNotRegistered';
exception when invalid_text_representation or invalid_parameter_value then
  return;
end $$;

-- Hands the due alerts to Expo's push service through pg_net, 100 a request, and forgets the phones that earlier
-- answers said are gone. Returns how many alerts were queued. The Vault secret `expo_access_token` is sent when set.
create function send_pushes() returns int
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_key text;
  v_batch record;
  v_id bigint;
  v_sent int := 0;
begin
  if exists (select 1 from push_requests) then
    delete from push_tokens
     where token in (select dead_push_tokens(r.tokens, h.content)
                     from push_requests r join net._http_response h on h.id = r.id);
    delete from push_requests r
     where r.sent_at < now() - interval '1 hour' or exists (select 1 from net._http_response h where h.id = r.id);
  end if;
  for v_batch in
    select array_agg(m.token order by m.n) as tokens,
           jsonb_agg(jsonb_build_object('to', m.token, 'title', m.title, 'body', m.body, 'sound', 'default',
                                        'channelId', 'lights', 'data', jsonb_build_object('url', m.url)) order by m.n) as body
    from (select d.*, row_number() over () as n from due_pushes() d) m
    group by (m.n - 1) / 100
  loop
    if v_sent = 0 then
      v_key := (select decrypted_secret from vault.decrypted_secrets where name = 'expo_access_token');
    end if;
    v_id := net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_batch.body,
      headers := jsonb_strip_nulls(jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json',
                                                     'Authorization', 'Bearer ' || v_key)),
      timeout_milliseconds := 20000);
    insert into push_requests (id, tokens) values (v_id, v_batch.tokens) on conflict (id) do nothing;
    v_sent := v_sent + array_length(v_batch.tokens, 1);
  end loop;
  return v_sent;
end $$;

revoke execute on function due_pushes(), dead_push_tokens(text[], text), send_pushes() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_net;
    create extension if not exists pg_cron;
    perform cron.schedule('send-pushes', '* * * * *', 'select public.send_pushes()');
  else
    raise notice 'pg_net or pg_cron is not available: alerts are sent only when send_pushes() is called';
  end if;
end $$;
