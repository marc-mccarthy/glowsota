\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Alerts per phone (0068). A tour alert is held back only from a phone that also gets the display alert, and a failed
-- request is sent again as it was, so a person's phone that Expo already reached in another request hears it once.
create schema if not exists net;
create table if not exists net.sent59 (id bigint generated always as identity, body jsonb);
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                                         headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net.sent59 (body) values (body) returning id + 5900000 $$;
create table if not exists net._http_response (id bigint, status_code int, content text);
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text, decrypted_secret text);

insert into auth.users (id) values
  ('c5900001-0000-4000-a000-000000000001'), ('c5900002-0000-4000-a000-000000000002'),
  ('c5900003-0000-4000-a000-000000000003');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('p59-a', 'christmas', season_year(), 'Phone House', st_point(-104.5, 42.5, 4326)::geography, '1 S St', 'Ston',
   'c5900001-0000-4000-a000-000000000001', 'live');
insert into display_follows (display_id, user_id)
select id, u from displays, unnest(array['c5900002-0000-4000-a000-000000000002',
                                         'c5900003-0000-4000-a000-000000000003']::uuid[]) u
 where slug = 'p59-a';
insert into tours (id, created_by, name, travel, stops, start)
select 'c5900009-0000-4000-a000-000000000009', 'c5900001-0000-4000-a000-000000000001', 'Phone Loop', 'drive',
       jsonb_build_array(jsonb_build_object('kind', 'display', 'id', id::text)), location
  from displays where slug = 'p59-a';
insert into tour_stars (tour_id, user_id) values ('c5900009-0000-4000-a000-000000000009', 'c5900002-0000-4000-a000-000000000002');

-- Person 2 has a display-alerts phone and a tour-alerts phone.
insert into push_tokens (token, user_id, platform, follows, tours) values
  ('ExponentPushToken[d59]', 'c5900002-0000-4000-a000-000000000002', 'android', true, false),
  ('ExponentPushToken[t59]', 'c5900002-0000-4000-a000-000000000002', 'ios', false, true);
update displays set last_lit_at = now(), last_dark_at = null where slug = 'p59-a';
create table due59 as select * from due_pushes() where token in ('ExponentPushToken[d59]', 'ExponentPushToken[t59]');
select t('the display-alerts phone hears the lit stop as the display',
  (select count(*) = 1 and bool_and(url = '/d/p59-a') from due59 where token = 'ExponentPushToken[d59]'));
select t('a phone with only tour alerts on still hears it through the tour',
  (select count(*) = 1 and bool_and(url = '/tour/c5900009-0000-4000-a000-000000000009')
     from due59 where token = 'ExponentPushToken[t59]'));

-- Person 3 has phones at both ends of a 101-phone send, so they fall into two requests of up to 100.
delete from push_sent;
delete from push_tokens where user_id = 'c5900002-0000-4000-a000-000000000002';
insert into push_tokens (token, user_id, platform, follows, tours)
select 'ExponentPushToken[m59-' || lpad(n::text, 3, '0') || ']', 'c5900003-0000-4000-a000-000000000003', 'android', true, false
  from generate_series(1, 99) n;
insert into push_tokens (token, user_id, platform, follows, tours) values
  ('ExponentPushToken[a59]', 'c5900003-0000-4000-a000-000000000003', 'android', true, false),
  ('ExponentPushToken[z59]', 'c5900003-0000-4000-a000-000000000003', 'ios', true, false);
update displays set last_lit_at = now(), last_dark_at = null where slug = 'p59-a';

create function sends59(p_token text) returns bigint language sql as $$
  select count(*) from net.sent59 s, jsonb_array_elements(s.body) m where m->>'to' = p_token $$;
select send_pushes();
select t('one alert per phone, in two requests', sends59('ExponentPushToken[a59]') = 1
  and sends59('ExponentPushToken[z59]') = 1 and (select count(*) from net.sent59) = 2);

-- The request holding z59 fails with a server error; the one holding a59 went through.
insert into net._http_response (id, status_code, content)
select id, case when 'ExponentPushToken[z59]' = any(tokens) then 503 else 200 end, '{"data":[]}'
  from push_requests;
select send_pushes();
select t('the failed request is sent again', sends59('ExponentPushToken[z59]') = 2);
select t('a phone Expo already reached in the other request is not sent it twice', sends59('ExponentPushToken[a59]') = 1);

-- A phone that another account has used since is left out of the retry: the alert was for person 3.
insert into net._http_response (id, status_code, content)
select id, 503, '{"data":[]}' from push_requests where id not in (select id from net._http_response);
-- Person 1 posted the display and follows nothing, so nothing new is due to them.
update push_tokens set user_id = 'c5900001-0000-4000-a000-000000000001' where token = 'ExponentPushToken[z59]';
select send_pushes();
select t('a retry leaves out a phone that now belongs to another account', sends59('ExponentPushToken[z59]') = 2);

-- A phone that has switched that kind of alert off since is left out too.
update push_tokens set user_id = 'c5900003-0000-4000-a000-000000000003' where token = 'ExponentPushToken[z59]';
delete from push_sent;
update displays set last_lit_at = now(), last_dark_at = null where slug = 'p59-a';
select send_pushes();
create temp table off59 as select sends59('ExponentPushToken[z59]') as n;
insert into net._http_response (id, status_code, content)
select id, 503, '{"data":[]}' from push_requests where id not in (select id from net._http_response);
update push_tokens set follows = false, tours = true where token = 'ExponentPushToken[z59]';
select send_pushes();
select t('a retry leaves out a phone that switched display alerts off', sends59('ExponentPushToken[z59]') = (select n from off59));

-- A request that keeps failing stops being sent once its lights are no longer recent.
update push_tokens set follows = true, tours = false where token = 'ExponentPushToken[z59]';
delete from push_sent;
update displays set last_lit_at = now(), last_dark_at = null where slug = 'p59-a';
select send_pushes();
update push_requests set sent_at = now() - interval '31 minutes';
insert into net._http_response (id, status_code, content)
select id, 503, '{"data":[]}' from push_requests where id not in (select id from net._http_response);
create temp table before59 as select count(*) as n from net.sent59;
select send_pushes();
select t('a request older than 30 minutes is not sent again', (select count(*) from net.sent59) = (select n from before59));
