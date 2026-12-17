-- Same as 0058's send_pushes, except that a request Expo did not take is sent again: the marks it made, which
-- share its time, are taken back before the next alerts are picked.
set search_path = public, extensions;

create or replace function send_pushes() returns int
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
    -- A request Expo did not take (an error status, or none) takes back its people's marks, so they are due again.
    delete from push_sent s
     using push_requests r, net._http_response h, push_tokens p
     where h.id = r.id and (h.status_code is null or h.status_code not between 200 and 299)
       and p.token = any(r.tokens) and s.user_id = p.user_id and s.sent_at = r.sent_at;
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

revoke execute on function send_pushes() from public, anon, authenticated;
