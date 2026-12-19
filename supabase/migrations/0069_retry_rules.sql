-- Same as 0068's due_pushes and send_pushes, except that a retried alert is checked against the alert rules again
-- (still followed or starred, poster not blocked, not checked in as lit), a request the retries gave up on takes
-- back its people's marks as 0067 did, and send_pushes counts what it sent again.
set search_path = public, extensions;

-- Who wants which alert right now, before "already sent tonight": one home for the rules, so a retry obeys them too.
create function wanted_pushes() returns table (user_id uuid, kind text, target_id uuid, title text, body text, url text, as_display boolean)
language sql stable security definer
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
  )
  select w.user_id, w.kind, w.target_id, min(w.title), min(w.body), min(w.url),
         -- Every lit stop behind a tour alert is one the person follows, so a phone with display alerts on hears it.
         bool_and(w.kind = 'tour' and exists (select 1 from display_follows f
                                              where f.user_id = w.user_id and f.display_id = w.display_id))
  from wanted w
  where w.user_id is distinct from w.owner_id
    and not exists (select 1 from checkins c
                    where c.display_id = w.display_id and c.user_id = w.user_id and c.state = 'lit'
                      and c.created_at > now() - interval '12 hours')
    -- As in 0030, a block never hides a home, or the missing alert would show whose home it is.
    and not exists (select 1 from user_blocks b
                    where b.blocker_id = w.user_id
                      and ((w.home_of is null and b.blocked_id = w.created_by) or b.blocked_id = w.tour_by))
  group by w.user_id, w.kind, w.target_id;
$$;

create or replace function due_pushes() returns table (token text, user_id uuid, title text, body text, url text)
language sql security definer
set search_path = public, extensions
as $$
  with picked as (
    select k.* from wanted_pushes() k
    where not exists (select 1 from push_sent s
                      where s.user_id = k.user_id and s.kind = k.kind and s.target_id = k.target_id
                        and s.sent_at > now() - interval '12 hours')
  ),
  reach as (
    select k.user_id, k.kind, k.target_id, k.title, k.body, k.url, p.token
    from picked k
    join push_tokens p on p.user_id = k.user_id
     and case k.kind when 'display' then p.follows else p.tours and not (k.as_display and p.follows) end
  ),
  marked as (
    insert into push_sent (user_id, kind, target_id)
    select distinct user_id, kind, target_id from reach
    on conflict (user_id, kind, target_id) do update set sent_at = now()
    returning user_id, kind, target_id
  )
  select r.token, r.user_id, r.title, r.body, r.url
  from reach r
  join marked m using (user_id, kind, target_id)
  order by r.token, r.url;
$$;

create or replace function send_pushes() returns int
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_batch record;
  v_id bigint;
  v_sent int := 0;
begin
  if exists (select 1 from push_requests) then
    -- A failure a retry can fix (no answer, a server error, too many requests) that is not sent again takes back its
    -- people's marks, so lights still on can alert them once Expo recovers: a request from before 0068 (it kept no
    -- messages), or one past the 30 minutes retries last.
    delete from push_sent s
     using push_requests r, net._http_response h, push_tokens p
     where r.body is null and h.id = r.id and (h.status_code is null or h.status_code >= 500 or h.status_code = 429)
       and p.token = any(r.tokens) and s.user_id = p.user_id and s.sent_at = r.sent_at;
    delete from push_sent s
     using push_requests r, net._http_response h
     where r.body is not null and h.id = r.id and (h.status_code is null or h.status_code >= 500 or h.status_code = 429)
       and r.sent_at <= now() - interval '30 minutes' and s.user_id = any(r.users) and s.sent_at = r.sent_at;
    delete from push_tokens
     where token in (select dead_push_tokens(r.tokens, h.content)
                     from push_requests r join net._http_response h on h.id = r.id);
    -- Otherwise the same messages go again, each only to a phone still its person's, with that kind of alert on, for
    -- an alert the person still wants. A request that timed out may have reached Expo, so a phone can hear it twice;
    -- that beats missing it.
    for v_batch in
      with w as (select * from wanted_pushes())
      select r.sent_at, array_agg(e.m->>'to' order by e.n) as tokens, array_agg(p.user_id order by e.n) as users,
             jsonb_agg(e.m order by e.n) as body
      from push_requests r
      join net._http_response h on h.id = r.id
      cross join lateral jsonb_array_elements(r.body) with ordinality e(m, n)
      join push_tokens p on p.token = e.m->>'to' and p.user_id = r.users[e.n]
      where r.body is not null and (h.status_code is null or h.status_code >= 500 or h.status_code = 429)
        and r.sent_at > now() - interval '30 minutes'
        and exists (select 1 from w
                    where w.user_id = p.user_id and w.url = e.m->'data'->>'url'
                      and case w.kind when 'display' then p.follows else p.tours and not (w.as_display and p.follows) end)
      group by r.id, r.sent_at
    loop
      v_id := push_post(v_batch.body);
      insert into push_requests (id, tokens, users, body, sent_at)
      values (v_id, v_batch.tokens, v_batch.users, v_batch.body, v_batch.sent_at)
      on conflict (id) do nothing;
      v_sent := v_sent + array_length(v_batch.tokens, 1);
    end loop;
    delete from push_requests r
     where r.sent_at < now() - interval '1 hour'
        or exists (select 1 from net._http_response h where h.id = r.id);
  end if;
  for v_batch in
    select array_agg(m.token order by m.n) as tokens, array_agg(m.user_id order by m.n) as users,
           jsonb_agg(jsonb_build_object('to', m.token, 'title', m.title, 'body', m.body, 'sound', 'default',
                                        'channelId', 'lights', 'data', jsonb_build_object('url', m.url)) order by m.n) as body
    from (select d.*, row_number() over () as n from due_pushes() d) m
    group by (m.n - 1) / 100
  loop
    v_id := push_post(v_batch.body);
    insert into push_requests (id, tokens, users, body) values (v_id, v_batch.tokens, v_batch.users, v_batch.body)
    on conflict (id) do nothing;
    v_sent := v_sent + array_length(v_batch.tokens, 1);
  end loop;
  return v_sent;
end $$;

revoke execute on function wanted_pushes(), due_pushes(), send_pushes() from public, anon, authenticated;
