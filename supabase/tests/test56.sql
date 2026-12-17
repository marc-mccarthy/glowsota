\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- One alert per lit display (0064): a person who follows a display and also has it on a starred tour hears about it
-- once, as the followed display; the tour still alerts for a lit stop they do not follow.
create schema if not exists net;
create table if not exists net._http_response (id bigint, status_code int, content text);
insert into auth.users (id) values ('c5600001-0000-4000-a000-000000000001'), ('c5600002-0000-4000-a000-000000000002');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('p56-a', 'christmas', season_year(), 'Followed Stop', st_point(-104.3, 42.3, 4326)::geography, '1 Q St', 'Qton',
   'c5600001-0000-4000-a000-000000000001', 'live'),
  ('p56-b', 'christmas', season_year(), 'Other Stop', st_point(-104.31, 42.3, 4326)::geography, '2 Q St', 'Qton',
   'c5600001-0000-4000-a000-000000000001', 'live');
insert into display_follows (display_id, user_id)
select id, 'c5600002-0000-4000-a000-000000000002' from displays where slug = 'p56-a';
insert into tours (id, created_by, name, travel, stops, start)
select 'c5600009-0000-4000-a000-000000000009', 'c5600001-0000-4000-a000-000000000001', 'Both Loop', 'drive',
       jsonb_agg(jsonb_build_object('kind', 'display', 'id', id::text) order by slug), min(location::text)::geography
  from displays where slug in ('p56-a', 'p56-b');
insert into tour_stars (tour_id, user_id) values ('c5600009-0000-4000-a000-000000000009', 'c5600002-0000-4000-a000-000000000002');
insert into push_tokens (token, user_id, platform, follows, tours)
values ('ExponentPushToken[q56]', 'c5600002-0000-4000-a000-000000000002', 'android', true, true);

update displays set last_lit_at = now(), last_dark_at = null where slug = 'p56-a';
create table due56 as select * from due_pushes() where token = 'ExponentPushToken[q56]';
select t('a followed display on a starred tour alerts once, as the display',
  (select count(*) = 1 and bool_and(url = '/d/p56-a') from due56));

delete from push_sent where user_id = 'c5600002-0000-4000-a000-000000000002';
update displays set last_lit_at = null where slug = 'p56-a';
update displays set last_lit_at = now(), last_dark_at = null where slug = 'p56-b';
select t('the tour still alerts for a lit stop the person does not follow',
  (select count(*) = 1 and bool_and(url = '/tour/c5600009-0000-4000-a000-000000000009')
     from due_pushes() where token = 'ExponentPushToken[q56]'));
