\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Retries follow the alert rules (0069): a failed alert is sent again only while the person still wants it, and one
-- the retries gave up on can alert again, as under 0067.
create schema if not exists net;
create table if not exists net.sent60 (id bigint generated always as identity, body jsonb);
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                                         headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net.sent60 (body) values (body) returning id + 6000000 $$;
create table if not exists net._http_response (id bigint, status_code int, content text);
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text, decrypted_secret text);

insert into auth.users (id) values ('c6000001-0000-4000-a000-000000000001'), ('c6000002-0000-4000-a000-000000000002');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('p60-a', 'christmas', season_year(), 'Rules House', st_point(-104.6, 42.6, 4326)::geography, '1 T St', 'Tton',
   'c6000001-0000-4000-a000-000000000001', 'live');
insert into display_follows (display_id, user_id)
select id, 'c6000002-0000-4000-a000-000000000002' from displays where slug = 'p60-a';
insert into push_tokens (token, user_id, platform, follows, tours)
values ('ExponentPushToken[r60]', 'c6000002-0000-4000-a000-000000000002', 'android', true, false);

create function sends60() returns bigint language sql as $$
  select count(*) from net.sent60 s, jsonb_array_elements(s.body) m where m->>'to' = 'ExponentPushToken[r60]' $$;
-- Lights the display, sends its alert, and has Expo fail that request.
create function failed_send60() returns void language plpgsql as $$
begin
  delete from push_sent where user_id = 'c6000002-0000-4000-a000-000000000002';
  update displays set last_lit_at = now(), last_dark_at = null where slug = 'p60-a';
  perform send_pushes();
  insert into net._http_response (id, status_code, content)
  select id, 503, '{"data":[]}' from push_requests where id not in (select id from net._http_response);
end $$;

select failed_send60();
insert into user_blocks (blocker_id, blocked_id)
values ('c6000002-0000-4000-a000-000000000002', 'c6000001-0000-4000-a000-000000000001');
select send_pushes();
select t('a retry is dropped once the person blocked who posted the display', sends60() = 1);
delete from user_blocks where blocker_id = 'c6000002-0000-4000-a000-000000000002';

select failed_send60();
delete from display_follows where user_id = 'c6000002-0000-4000-a000-000000000002';
select send_pushes();
select t('a retry is dropped once the person stopped following the display', sends60() = 2);
insert into display_follows (display_id, user_id)
select id, 'c6000002-0000-4000-a000-000000000002' from displays where slug = 'p60-a';

select failed_send60();
insert into checkins (display_id, user_id, state)
select id, 'c6000002-0000-4000-a000-000000000002', 'lit' from displays where slug = 'p60-a';
select send_pushes();
select t('a retry is dropped once the person checked the display in as lit', sends60() = 3);
delete from checkins where user_id = 'c6000002-0000-4000-a000-000000000002';

select failed_send60();
select t('a retry still wanted is sent, and counted in what send_pushes returns', send_pushes() = 1 and sends60() = 5);

-- The retry fails too, past the 30 minutes retries last; the lights are still recent, so the alert is due again.
insert into net._http_response (id, status_code, content)
select id, 503, '{"data":[]}' from push_requests where id not in (select id from net._http_response);
update push_requests set sent_at = sent_at - interval '31 minutes';
update push_sent set sent_at = sent_at - interval '31 minutes' where user_id = 'c6000002-0000-4000-a000-000000000002';
update displays set last_lit_at = now(), last_dark_at = null where slug = 'p60-a';
select send_pushes();
select t('an alert the retries gave up on is due again, not held for 12 hours', sends60() = 6);
