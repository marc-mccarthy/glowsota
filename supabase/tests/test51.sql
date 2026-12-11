\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Push notifications (0058): off until a phone switches them on; one alert a night for a followed display or a saved
-- or starred tour that lights up; tokens never reach the API.
-- pg_net and Vault exist only on Supabase; these stand-ins record what would be sent.
create schema net;
create table net.sent (id bigint generated always as identity, url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net.sent (url, body, headers) values (url, body, headers) returning id $$;
create table net._http_response (id bigint, status_code int, content text);
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);

insert into auth.users (id) values
  ('c5100001-0000-4000-a000-000000000001'), ('c5100002-0000-4000-a000-000000000002'),
  ('c5100003-0000-4000-a000-000000000003'), ('c5100004-0000-4000-a000-000000000004');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, owner_id, status) values
  ('p51-a', 'christmas', season_year(), 'Alert House', st_point(-104.6, 43.6, 4326)::geography, '1 P St', 'Pushville',
   'c5100001-0000-4000-a000-000000000001', 'c5100001-0000-4000-a000-000000000001', 'live'),
  ('p51-b', 'christmas', season_year(), 'Tour Stop', st_point(-104.61, 43.6, 4326)::geography, '2 P St', 'Pushville',
   'c5100001-0000-4000-a000-000000000001', null, 'live'),
  ('p51-c', 'christmas', season_year(), 'Waiting House', st_point(-104.62, 43.6, 4326)::geography, '3 P St', 'Pushville',
   'c5100001-0000-4000-a000-000000000001', null, 'pending');
insert into display_follows (display_id, user_id)
select d.id, u.id from displays d, auth.users u
 where d.slug in ('p51-a', 'p51-c') and u.id::text like 'c51000%';
insert into tours (id, created_by, name, travel, stops, start)
select 'c5100009-0000-4000-a000-000000000009', 'c5100003-0000-4000-a000-000000000003', 'Push Loop', 'drive',
       jsonb_build_array(jsonb_build_object('kind', 'display', 'id', id::text)), location
  from displays where slug = 'p51-b';
insert into tour_stars (tour_id, user_id) values ('c5100009-0000-4000-a000-000000000009', 'c5100002-0000-4000-a000-000000000002');
create function lit51(p_slug text) returns void language sql as $$
  update displays set last_lit_at = now(), last_dark_at = null where slug = p_slug;
  delete from push_sent where user_id::text like 'c51000%' $$;

set role anon;
set test.uid = '';
select t('a signed-out visitor cannot set alerts', fails($$ select set_push('ExponentPushToken[a51]', 'android', true, true) $$));
select t('the API cannot read tokens or queue alerts',
  fails('select * from push_tokens') and fails('select * from push_sent') and fails('select * from due_pushes()')
  and fails('select send_pushes()'));
reset role;
set role authenticated;
set test.uid = 'c5100002-0000-4000-a000-000000000002';
set request.jwt.claims = '{"is_anonymous": true}';
select t('an account without email cannot set alerts', fails($$ select set_push('ExponentPushToken[a51]', 'android', true, true) $$));
set request.jwt.claims = '{"is_anonymous": false}';
select t('a signed-in person cannot read the token table', fails('select * from push_tokens'));
select t('a made-up token is refused', fails($$ select set_push('not a token', 'android', true, true) $$));
select t('alerts start off', my_push('ExponentPushToken[a51]') = '{"follows": false, "tours": false}');
reset role;

select lit51('p51-a');
select lit51('p51-b');
select t('nobody is alerted until a phone switches alerts on', (select count(*) = 0 from due_pushes()));

set role authenticated;
select set_push('ExponentPushToken[a51]', 'android', true, false);
select t('the phone remembers its switches', my_push('ExponentPushToken[a51]') = '{"follows": true, "tours": false}');
set test.uid = 'c5100003-0000-4000-a000-000000000003';
select t('another account does not see that phone''s switches', my_push('ExponentPushToken[a51]') = '{"follows": false, "tours": false}');
select set_push('ExponentPushToken[b51]', 'android', false, true);
set test.uid = 'c5100001-0000-4000-a000-000000000001';
select set_push('ExponentPushToken[owner51]', 'android', true, true);
reset role;

select lit51('p51-a');
create table due51 as select * from due_pushes();
select t('a followed display that lights up alerts its follower once, with its page',
  (select count(*) = 1 from due51 where token = 'ExponentPushToken[a51]' and title = 'Alert House' and url = '/d/p51-a'));
select t('the tours switch alone gets the tour, not the followed display',
  (select count(*) = 1 and bool_and(title = 'Push Loop' and url = '/tour/c5100009-0000-4000-a000-000000000009')
     from due51 where token = 'ExponentPushToken[b51]'));
select t('a starred tour stays quiet with the tours switch off, and an owner is not told about their own listing',
  (select count(*) = 0 from due51 where token = 'ExponentPushToken[owner51]' or (token = 'ExponentPushToken[a51]' and url like '/tour/%')));
select t('a display waiting for review alerts nobody', (select count(*) = 0 from due51 where url = '/d/p51-c'));
select t('the same lights alert only once a night', (select count(*) = 0 from due_pushes()));
update push_sent set sent_at = now() - interval '13 hours';
select t('they alert again the next night', (select count(*) = 2 from due_pushes()));

update displays set last_dark_at = now() + interval '1 second' where slug in ('p51-a', 'p51-b');
delete from push_sent;
select t('a display marked dark since alerts nobody', (select count(*) = 0 from due_pushes()));
update displays set last_lit_at = now() - interval '2 hours', last_dark_at = null where slug in ('p51-a', 'p51-b');
select t('lights that came on hours ago alert nobody', (select count(*) = 0 from due_pushes()));

select lit51('p51-a');
update displays set last_lit_at = now() - interval '2 hours' where slug = 'p51-b';
insert into checkins (display_id, user_id, state)
select id, 'c5100002-0000-4000-a000-000000000002', 'lit' from displays where slug = 'p51-a';
select t('the person who marked it lit is not alerted', (select count(*) = 0 from due_pushes()));
delete from checkins where user_id = 'c5100002-0000-4000-a000-000000000002';
select lit51('p51-a');
insert into user_blocks values ('c5100002-0000-4000-a000-000000000002', 'c5100001-0000-4000-a000-000000000001');
select t('a home whose owner you blocked still alerts you, so a block never shows whose home it is',
  (select count(*) = 1 from due_pushes() where token = 'ExponentPushToken[a51]' and url = '/d/p51-a'));
insert into display_follows (display_id, user_id)
select id, 'c5100002-0000-4000-a000-000000000002' from displays where slug = 'p51-b';
select lit51('p51-b');
select t('a display posted by someone you blocked does not alert you',
  (select count(*) = 0 from due_pushes() where token = 'ExponentPushToken[a51]' and url = '/d/p51-b'));
delete from display_follows
 where user_id = 'c5100002-0000-4000-a000-000000000002' and display_id = (select id from displays where slug = 'p51-b');
delete from user_blocks where blocker_id = 'c5100002-0000-4000-a000-000000000002';
select lit51('p51-b');
update push_tokens set tours = true where token = 'ExponentPushToken[a51]';
insert into user_blocks values ('c5100002-0000-4000-a000-000000000002', 'c5100003-0000-4000-a000-000000000003');
select t('a starred tour from someone you blocked does not alert you',
  (select count(*) = 0 from due_pushes() where token = 'ExponentPushToken[a51]' and url like '/tour/%'));
delete from user_blocks where blocker_id = 'c5100002-0000-4000-a000-000000000002';
delete from push_sent;
select t('without the block that tour alerts you',
  (select count(*) = 1 from due_pushes() where token = 'ExponentPushToken[a51]' and url like '/tour/%'));

-- The phone moves to the account that last switched alerts on there, and both off forgets it.
set role authenticated;
set test.uid = 'c5100004-0000-4000-a000-000000000004';
select set_push('ExponentPushToken[a51]', 'android', true, true);
reset role;
select t('a phone belongs to the last account that switched alerts on',
  (select count(*) = 1 and bool_and(user_id = 'c5100004-0000-4000-a000-000000000004') from push_tokens where token = 'ExponentPushToken[a51]'));
set role authenticated;
set test.uid = 'c5100002-0000-4000-a000-000000000002';
select set_push('ExponentPushToken[a51]', 'android', false, false);
reset role;
select t('another account cannot switch that phone off', (select count(*) = 1 from push_tokens where token = 'ExponentPushToken[a51]'));
set role authenticated;
set test.uid = 'c5100004-0000-4000-a000-000000000004';
select set_push('ExponentPushToken[a51]', 'android', false, false);
select set_push('ExponentPushToken[k' || n || ']', 'android', true, true) from generate_series(1, 12) n;
reset role;
select t('both switches off forgets the phone', (select count(*) = 0 from push_tokens where token = 'ExponentPushToken[a51]'));
select t('an account keeps at most 10 phones',
  (select count(*) = 10 from push_tokens where user_id = 'c5100004-0000-4000-a000-000000000004'));

-- Sending: one request to Expo with each alert's page, and a phone Expo says is gone is forgotten on the next run.
delete from push_tokens where user_id = 'c5100004-0000-4000-a000-000000000004';
set role authenticated;
set test.uid = 'c5100002-0000-4000-a000-000000000002';
select set_push('ExponentPushToken[a51]', 'android', true, true);
reset role;
select lit51('p51-a');
select lit51('p51-b');
delete from net.sent;
select t('send_pushes queues every due alert', send_pushes() = 3);
select t('they go to Expo in one request, each with its page to open',
  (select count(*) = 1 and bool_and(url = 'https://exp.host/--/api/v2/push/send' and jsonb_array_length(body) = 3
            and body @> '[{"to": "ExponentPushToken[a51]", "title": "Alert House", "data": {"url": "/d/p51-a"}}]'
            and not headers ? 'Authorization')
     from net.sent));
insert into net._http_response
select id, 200, (select jsonb_build_object('data', jsonb_agg(
         case when tk = 'ExponentPushToken[a51]'
              then '{"status": "error", "message": "gone", "details": {"error": "DeviceNotRegistered"}}'::jsonb
              else '{"status": "ok", "id": "x"}'::jsonb end order by n))::text
       from unnest(tokens) with ordinality u(tk, n))
  from push_requests;
select send_pushes();
select t('a phone Expo says is gone is forgotten, the others stay',
  (select count(*) = 0 from push_tokens where token = 'ExponentPushToken[a51]')
  and (select count(*) = 1 from push_tokens where token = 'ExponentPushToken[b51]')
  and (select count(*) = 0 from push_requests));
select t('an answer that is not JSON drops nobody', (select count(*) = 0 from dead_push_tokens(array['x'], '<html>')));

delete from auth.users where id::text like 'c51000%';
select t('deleting an account removes its phones and alert history',
  (select count(*) = 0 from push_tokens) and (select count(*) = 0 from push_sent));
delete from displays where slug like 'p51-%';
drop schema net cascade;
drop schema vault cascade;
drop table due51;
drop function lit51(text);
