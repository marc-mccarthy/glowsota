\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- A failed send is sent again (0065): when Expo's answer to a request is not a success, the next run takes back the
-- "sent" marks of the people in it, so their alert goes out again while the lights are still recent.
create schema if not exists net;
create table if not exists net.sent57 (id bigint generated always as identity, body jsonb);
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                                         headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net.sent57 (body) values (body) returning id + 5700000 $$;
create table if not exists net._http_response (id bigint, status_code int, content text);
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text, decrypted_secret text);

insert into auth.users (id) values ('c5700001-0000-4000-a000-000000000001'), ('c5700002-0000-4000-a000-000000000002');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('p57-a', 'christmas', season_year(), 'Retry House', st_point(-104.4, 42.4, 4326)::geography, '1 R St', 'Rton',
   'c5700001-0000-4000-a000-000000000001', 'live');
insert into display_follows (display_id, user_id)
select id, 'c5700002-0000-4000-a000-000000000002' from displays where slug = 'p57-a';
insert into push_tokens (token, user_id, platform, follows, tours)
values ('ExponentPushToken[r57]', 'c5700002-0000-4000-a000-000000000002', 'android', true, false);
update displays set last_lit_at = now(), last_dark_at = null where slug = 'p57-a';

create function sends57() returns bigint language sql as $$
  select count(*) from net.sent57 where body::text like '%r57%' $$;
select send_pushes();
select t('the alert goes out once', sends57() = 1);
insert into net._http_response (id, status_code, content)
select id, 503, '' from push_requests where 'ExponentPushToken[r57]' = any(tokens);
select send_pushes();
select t('a request Expo failed is sent again on the next run', sends57() = 2);
insert into net._http_response (id, status_code, content)
select id, 200, '{"data":[{"status":"ok"}]}' from push_requests where 'ExponentPushToken[r57]' = any(tokens)
   and id not in (select id from net._http_response);
select send_pushes();
select t('a request Expo took is not sent again', sends57() = 2);

-- 0067: a refusal that a retry cannot fix (a revoked key: 401) is not sent again on every run.
delete from push_sent where user_id = 'c5700002-0000-4000-a000-000000000002';
update displays set last_lit_at = now(), last_dark_at = null where slug = 'p57-a';
select send_pushes();
create temp table before57 as select sends57() as n;
insert into net._http_response (id, status_code, content)
select id, 401, '' from push_requests where 'ExponentPushToken[r57]' = any(tokens)
   and id not in (select id from net._http_response);
select send_pushes();
select t('a request Expo refused as unauthorised is not sent again', sends57() = (select n from before57));
