\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Add a display and the design's anti-spam limits. P posts, Q is a new account, M is a moderator.
insert into auth.users (id) values
  ('a0000001-0000-4000-a000-000000000001'), ('a0000002-0000-4000-a000-000000000002'),
  ('a0000009-0000-4000-a000-000000000009');
update profiles set trust_level = 1 where id = 'a0000001-0000-4000-a000-000000000001';
update profiles set trust_level = 2 where id = 'a0000009-0000-4000-a000-000000000009';

create function refused_with(p_sql text, p_msg text) returns boolean language plpgsql as $f$
begin execute p_sql; return false; exception when others then return sqlerrm = p_msg; end $f$;
grant execute on function refused_with(text, text) to authenticated;

set role authenticated;
set test.uid = 'a0000001-0000-4000-a000-000000000001';
create temp table mine as
  select * from create_display('Add House One', 'Our lights', -97.5000, 47.5000, '1 Add St', 'Addville', null,
                               '{drive_by}', '  5 to 10 pm nightly  ');
select t('a post keeps the hours it was given, trimmed',
  (select hours = '5 to 10 pm nightly' from displays where id = (select id from mine)));
select t('a "My house" post does not make the poster the owner; a claim does',
  (select not (d ->> 'owner_listed')::boolean and (d ->> 'mine')::boolean from display_detail((select slug from mine)) d));
select id as two from create_display('Add House Two', '', -97.4980, 47.5000, '2 Add St', 'Addville', null, '{}', '   ') \gset
select t('blank hours are stored as none', (select hours is null from displays where id = :'two'));
select t('hours over 100 letters are refused',
  refused_with($$ select * from create_display('Long Hours', '', -97.4960, 47.5000, '3 Add St', 'Addville', null, '{}', repeat('x', 101)) $$,
               'Keep the hours under 100 letters'));
select t('the old owner flag is gone from the function',
  fails($$ select * from create_display('Old Call', '', -97.4960, 47.5000, '3 Add St', 'Addville', null, '{}', true) $$));
select * from create_display('Add House Three', '', -97.4940, 47.5000, '4 Add St', 'Addville') \gset
select * from create_display('Add House Four', '', -97.4920, 47.5000, '5 Add St', 'Addville') \gset
select * from create_display('Add House Five', '', -97.4900, 47.5000, '6 Add St', 'Addville') \gset
select t('a sixth display in a day is refused',
  refused_with($$ select * from create_display('Add House Six', '', -97.4880, 47.5000, '7 Add St', 'Addville') $$,
               'daily limit reached: 5 displays per day'));
select t('the five a day all went on the map', (select count(*) = 5 from displays where title like 'Add House %'));

-- Photos: 6 per display per account per day.
reset role;
create function addp(p_n int) returns uuid language sql as $$
  select add_photo((select id from mine),
    (select id from mine) || '/' || photo_folder((select id::text from mine)) || '/p' || p_n || '.jpg',
    (select id from mine) || '/' || photo_folder((select id::text from mine)) || '/p' || p_n || '_t.jpg', 2048, 1536) $$;
grant execute on function addp(int) to authenticated;
set role authenticated;
select addp(n) from generate_series(1, 6) n;
select t('a seventh photo on one display in a day is refused', fails($$ select addp(7) $$));

-- Comments: 30 per account per hour.
insert into comments (display_id, user_id, body)
  select (select id from mine), auth.uid(), 'Nice ' || n from generate_series(1, 30) n;
select t('a 31st comment within the hour is refused',
  fails($$ insert into comments (display_id, user_id, body) values ((select id from mine), auth.uid(), 'One more') $$));
reset role;
update comments set created_at = now() - interval '61 minutes' where user_id = 'a0000001-0000-4000-a000-000000000001';
set role authenticated;
select t('comments open again after an hour',
  not fails($$ insert into comments (display_id, user_id, body) values ((select id from mine), auth.uid(), 'Later') $$));

-- Reports: 20 per account per day.
select report('display', (select id::text from mine), 'spam') from generate_series(1, 20);
select t('a 21st report in a day is refused', fails($$ select report('display', (select id::text from mine), 'spam') $$));

-- A new account's post waits for review.
set test.uid = 'a0000002-0000-4000-a000-000000000002';
select t('a new account''s post waits for review',
  (select status = 'pending' from create_display('Newcomer Lights', '', -97.4000, 47.5000, '9 Add St', 'Addville')));

-- Refusals that keep homes and unreviewed posts private.
reset role;
insert into auth.users (id) values ('a0000003-0000-4000-a000-000000000003'), ('a0000004-0000-4000-a000-000000000004');
update profiles set trust_level = 1 where id = 'a0000004-0000-4000-a000-000000000004';
insert into displays (slug, confirmed_year, title, location, address, city, created_by, status) values
  ('add-hidden', season_year(), 'Hidden Home', st_point(-97.2000, 47.5000, 4326)::geography, '20 Add St', 'Addville', 'a0000001-0000-4000-a000-000000000001', 'hidden'),
  ('add-dropped', season_year() - 2, 'Dropped Lights', st_point(-97.1000, 47.5000, 4326)::geography, '21 Add St', 'Addville', 'a0000001-0000-4000-a000-000000000001', 'live');
insert into reports (reporter_id, target_type, target_id, reason)
  select 'a0000001-0000-4000-a000-000000000001', 'display', id::text, 'my_home_remove' from displays where slug = 'add-hidden';
set role authenticated;
set test.uid = 'a0000003-0000-4000-a000-000000000003';
select t('a home its owner just hid cannot be posted again while it waits for review',
  refused_with($$ select * from create_display('Hidden Again', '', -97.2001, 47.5000, '20 Add St', 'Addville') $$,
               'this address cannot be listed right now'));
reset role;
update reports set resolved_at = now() where target_id = (select id::text from displays where slug = 'add-hidden');
set role authenticated;
select t('once a moderator decides, the spot can be posted again',
  (select status = 'pending' from create_display('Hidden Decided', '', -97.2001, 47.5000, '20 Add St', 'Addville', ' 55434 ')));
select t('the ZIP is stored trimmed', (select zip = '55434' from displays where title = 'Hidden Decided'));
select id as revived from create_display('Back Again', 'New words', -97.1001, 47.5000, '21 Add St', 'Addville') \gset
select t('a new account''s post at a dropped display goes to review as its own listing',
  (select status = 'pending' and slug <> 'add-dropped' and title = 'Back Again' from displays where id = :'revived') and
  (select confirmed_year = season_year() - 2 from displays where slug = 'add-dropped'));
select t('the poster''s own post waiting for review is named as the duplicate',
  refused_with($$ select * from create_display('Mine Twice', '', -97.1002, 47.5000, '21 Add St', 'Addville') $$,
               'duplicate:' || (select slug from displays where id = :'revived')));
set test.uid = 'a0000004-0000-4000-a000-000000000004';
select t('someone else''s post waiting for review is a duplicate with no slug given out',
  refused_with($$ select * from create_display('Their Copy', '', -97.1002, 47.5000, '21 Add St', 'Addville') $$, 'duplicate pending'));
reset role;
insert into displays (slug, confirmed_year, title, location, address, city, created_by, status) values
  ('add-tie-pending', season_year(), 'Tie Pending', st_point(-96.9000, 47.5000, 4326)::geography, '40 Add St', 'Addville', 'a0000003-0000-4000-a000-000000000003', 'pending'),
  ('add-tie-live', season_year(), 'Tie Live', st_point(-96.9001, 47.5000, 4326)::geography, '41 Add St', 'Addville', 'a0000001-0000-4000-a000-000000000001', 'live');
set role authenticated;
select t('a live listing is named as the duplicate before a pending one of the same year',
  refused_with($$ select * from create_display('Tie Copy', '', -96.9000, 47.5000, '40 Add St', 'Addville') $$, 'duplicate:add-tie-live'));
select t('a ZIP is 5 digits',
  refused_with($$ select * from create_display('Zip House', '', -97.0000, 47.5000, '30 Add St', 'Addville', '5543x') $$, 'The ZIP is 5 digits'));
select t('a city name is at most 80 letters',
  fails($$ select * from create_display('City House', '', -97.0000, 47.5000, '30 Add St', repeat('x', 81)) $$));
select t('only the app''s tags are kept',
  refused_with($$ select * from create_display('Tag House', '', -97.0000, 47.5000, '30 Add St', 'Addville', null, '{free,spam}') $$, 'unknown tag'));
select t('a typed address cannot claim to come from MetroGIS by another name',
  fails($$ select * from create_display('Src House', '', -97.0000, 47.5000, '30 Add St', 'Addville', null, '{}', null, 'christmas', 'geocodio-fake') $$));
select t('a valid post with a ZIP and tags still goes live for a trusted account',
  (select status = 'live' from create_display('Good House', '', -97.0000, 47.5000, '30 Add St', 'Addville', '55434', '{free,drive_by}')));

-- Bringing back a dropped display counts toward the 5 a day, so it cannot be used to post without limit.
reset role;
insert into auth.users (id) values ('a0000005-0000-4000-a000-000000000005');
update profiles set trust_level = 1 where id = 'a0000005-0000-4000-a000-000000000005';
insert into displays (slug, confirmed_year, title, location, address, city, created_by, status) values
  ('add-dropped-a', season_year() - 2, 'Dropped A', st_point(-96.5000, 47.5000, 4326)::geography, '50 Add St', 'Addville', 'a0000001-0000-4000-a000-000000000001', 'live'),
  ('add-dropped-b', season_year() - 2, 'Dropped B', st_point(-96.4000, 47.5000, 4326)::geography, '51 Add St', 'Addville', 'a0000001-0000-4000-a000-000000000001', 'live');
set role authenticated;
set test.uid = 'a0000005-0000-4000-a000-000000000005';
select * from create_display('Five One', '', -96.6000, 47.5000, '61 Add St', 'Addville') \gset
select * from create_display('Five Two', '', -96.6020, 47.5000, '62 Add St', 'Addville') \gset
select * from create_display('Five Three', '', -96.6040, 47.5000, '63 Add St', 'Addville') \gset
select * from create_display('Five Four', '', -96.6060, 47.5000, '64 Add St', 'Addville') \gset
select t('a trusted poster brings back a dropped display',
  (select slug = 'add-dropped-a' from create_display('Dropped A Again', '', -96.5001, 47.5000, '50 Add St', 'Addville')));
select t('it is confirmed for this season', (select confirmed_year = season_year() from displays where slug = 'add-dropped-a'));
select t('a display brought back counts toward the 5 a day',
  refused_with($$ select * from create_display('Five Six', '', -96.6080, 47.5000, '66 Add St', 'Addville') $$,
               'daily limit reached: 5 displays per day'));
select t('a display cannot be brought back past the 5 a day',
  refused_with($$ select * from create_display('Dropped B Again', '', -96.4001, 47.5000, '51 Add St', 'Addville') $$,
               'daily limit reached: 5 displays per day') and
  (select confirmed_year = season_year() - 2 from displays where slug = 'add-dropped-b'));
select t('nobody can read who brought a display back',
  fails($$ select * from display_revivals $$));

-- While one of a person's posts is still being saved, their next one waits for it, so parallel requests cannot pass the limit.
reset role;
insert into auth.users (id) values ('a0000006-0000-4000-a000-000000000006'), ('a0000007-0000-4000-a000-000000000007');
update profiles set trust_level = 1 where id in ('a0000006-0000-4000-a000-000000000006', 'a0000007-0000-4000-a000-000000000007');
create extension if not exists dblink;
select dblink_connect('other', 'dbname=' || current_database() || ' user=' || current_user);
select dblink_exec('other', $$begin; set local role authenticated; set local test.uid = 'a0000006-0000-4000-a000-000000000006'$$);
select * from dblink('other', $$select id from create_display('Busy One', '', -96.3000, 47.5000, '70 Add St', 'Addville')$$) as x(id uuid);
set role authenticated;
set lock_timeout = '300ms';
set test.uid = 'a0000006-0000-4000-a000-000000000006';
select t('a second post by the same person waits for the first one to finish',
  refused_with($$ select * from create_display('Busy Two', '', -96.3020, 47.5000, '71 Add St', 'Addville') $$,
               'canceling statement due to lock timeout'));
set test.uid = 'a0000007-0000-4000-a000-000000000007';
select t('another person''s post does not wait',
  not fails($$ select * from create_display('Other Busy', '', -96.3040, 47.5000, '72 Add St', 'Addville') $$));
reset lock_timeout;
reset role;
select dblink_exec('other', 'rollback');
select dblink_disconnect('other');
drop extension dblink;

select t('anon cannot post',
  not has_function_privilege('anon', 'create_display(text, text, float8, float8, text, text, text, text[], text, season, text, boolean)', 'execute'));
delete from displays where address like '% Add St';
delete from auth.users where id::text like 'a000000%';
drop function addp(int);
drop function refused_with(text, text);
