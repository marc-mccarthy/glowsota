\set ON_ERROR_STOP 1
set search_path = public, extensions;
create function t(label text, ok boolean) returns void language plpgsql as $$
begin if ok then raise notice 'PASS %', label; else raise exception 'FAIL %', label; end if; end $$;
-- A refusal makes the check pass; a typo in the check (bad syntax, a missing column, table or function) is an error.
create function fails(sql text) returns boolean language plpgsql as $$
begin execute sql; return false;
exception when others then
  if sqlstate in ('42601', '42702', '42703', '42804', '42883', '42P01') then raise; end if;
  return true;
end $$;
grant execute on function t(text,boolean), fails(text) to anon, authenticated;
select t('fails() counts a refusal', fails('select 1 / 0'));
do $$ begin
  perform fails('select no_such_column from profiles');
  raise exception 'FAIL fails() counted a typo as a refusal';
exception when undefined_column then raise notice 'PASS fails() reports a typo as an error';
end $$;

insert into auth.users (id) values
 ('11111111-1111-1111-1111-111111111111'),('22222222-2222-2222-2222-222222222222'),
 ('33333333-3333-3333-3333-333333333333'),('99999999-9999-9999-9999-999999999999');
select t('profile auto-created', (select count(*) = 4 from profiles));
update profiles set trust_level = 2 where id = '99999999-9999-9999-9999-999999999999';
insert into street_segments values (1, 'Test St', 'Blaine', st_geomfromtext('LINESTRING(-93.240 45.1600, -93.220 45.1600)', 4326));
insert into address_points (id, full_address, city, zip, geom) values
 (1, '123 Test St NE', 'Blaine', '55434', st_point(-93.2300, 45.1601, 4326)::geography);

set role authenticated;
set test.uid = '11111111-1111-1111-1111-111111111111';
select t('anonymous cannot post', fails($$ set test.uid = ''; select * from create_display('X house','',-93.23,45.16,'1 Test St','Blaine') $$));
set test.uid = '11111111-1111-1111-1111-111111111111';
create temp table r as select * from create_display('The Big Glow!', 'Lots of lights', -93.2300, 45.1602, '123 Test St NE', 'Blaine', '55434', '{drive_by}');
select t('new user post is pending', (select status = 'pending' from r));
select t('slug built', (select slug like 'the-big-glow-%' from r));
select t('street snapped', (select street_segment_id = 1 from displays));
select t('poster sees own pending', (select count(*) = 1 from displays));
select t('duplicate within 25 m refused', fails($$ select * from create_display('Same house','',-93.2301,45.1602,'123 Test St NE','Blaine') $$));
select t('cannot insert display directly', fails($$ insert into displays (slug, confirmed_year, title, location, address, city, created_by) values ('x',2026,'hack',st_point(0,0,4326)::geography,'abc','x','11111111-1111-1111-1111-111111111111') $$));
select t('cannot raise own trust', fails($$ update profiles set trust_level = 2 where id = auth.uid() $$));
select t('photo path must be own folder', fails($$ select add_photo((select id from r), 'someone-else/x.jpg', 'someone-else/t.jpg') $$));
select add_photo((select id from r), (select id from r) || '/' || photo_folder((select id::text from r)) || '/a.jpg', (select id from r) || '/' || photo_folder((select id::text from r)) || '/a_t.jpg', 2048, 1536);
select t('cover photo set', (select cover_photo_id is not null from displays));
select t('non-moderator cannot open queue', fails($$ select * from admin_queue() $$));

set test.uid = '22222222-2222-2222-2222-222222222222';
select t('others cannot see pending', (select count(*) = 0 from displays));
select t('pending not on map', (select count(*) = 0 from displays_in_bbox(-93.3,45.1,-93.2,45.2)));

set test.uid = '99999999-9999-9999-9999-999999999999';
select t('queue lists the pending display', (select count(*) = 1 from admin_queue() where kind = 'display'));
select admin_set_display((select id from r), 'live');

reset role; set role anon; set test.uid = '';
select t('anon sees pin on map', (select count(*) = 1 from displays_in_bbox(-93.3,45.1,-93.2,45.2)));
select t('pin has approved thumb', (select thumb like '%a_t.jpg' from displays_in_bbox(-93.3,45.1,-93.2,45.2)));
select t('anon reads photos', (select count(*) = 1 from photos));
select t('anon cannot read checkins', (select count(*) = 0 from checkins));
select t('anon cannot check in', fails($$ select check_in((select id from displays limit 1), -93.23, 45.1602, 'lit') $$));
select t('nearest address', (select full_address = '123 Test St NE' from nearest_address(-93.2301, 45.16)));

reset role; set role authenticated;
set test.uid = '22222222-2222-2222-2222-222222222222';
select t('far check-in refused', fails($$ select check_in((select id from displays limit 1), -93.0, 45.0, 'lit') $$));
select check_in((select id from displays limit 1), -93.2301, 45.1602, 'lit');
select t('lit on map', (select lit_state = 'lit' from displays_in_bbox(-93.3,45.1,-93.2,45.2)));
select t('second check-in refused', fails($$ select check_in((select id from displays limit 1), -93.2301, 45.1602, 'lit') $$));
select t('checkins unreadable by users', (select count(*) = 0 from checkins));
insert into likes (display_id, user_id) select id, auth.uid() from displays;
select t('like counted', (select like_count = 1 from displays));
select t('cannot like as someone else', fails($$ insert into likes (display_id, user_id) select id, '33333333-3333-3333-3333-333333333333' from displays $$));
insert into comments (display_id, user_id, body) select id, auth.uid(), 'Wow' from displays;
select t('comment counted', (select comment_count = 1 from displays));
select t('address search', (select count(*) = 1 from search_addresses('123 te')));

set test.uid = '33333333-3333-3333-3333-333333333333';
select report('display', (select id::text from displays limit 1), 'my_home_remove', 'please remove');
select t('home removal hides at once', (select count(*) = 0 from displays));

set test.uid = '99999999-9999-9999-9999-999999999999';
select t('report in queue', (select count(*) = 1 from admin_queue() where kind = 'report'));
reset role;
