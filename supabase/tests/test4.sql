\set ON_ERROR_STOP 1
set search_path = public, extensions;
set role authenticated;

set test.uid = '99999999-9999-9999-9999-999999999999';
create temp table live_d as select * from create_display('Likeable lights', '', -93.2100, 45.1700, '9 Like St', 'Blaine');
set test.uid = '33333333-3333-3333-3333-333333333333';
create temp table pending_d as select * from create_display('Pending lights', '', -93.2000, 45.1800, '8 Wait St', 'Blaine');
reset role;
create temp table like_ids as
  select (select id from displays where title = 'Likeable lights') as live,
         (select id from displays where title = 'Pending lights') as pending,
         (select id from displays where title = 'Other house') as hidden;
grant select on like_ids to authenticated;
select t('fixtures are live, pending and hidden',
  (select array_agg(status order by title) = '{live,hidden,pending}'
     from displays where title in ('Likeable lights', 'Other house', 'Pending lights')));

set role authenticated;
set test.uid = '22222222-2222-2222-2222-222222222222';
select t('like on live display counts', not fails($$
  insert into likes (display_id, user_id) select live, '22222222-2222-2222-2222-222222222222' from like_ids $$));
select t('like_count went up', (select like_count = 1 from displays where id = (select live from like_ids)));
select t('like on pending display refused', fails($$
  insert into likes (display_id, user_id) select pending, '22222222-2222-2222-2222-222222222222' from like_ids $$));
select t('like on hidden display refused', fails($$
  insert into likes (display_id, user_id) select hidden, '22222222-2222-2222-2222-222222222222' from like_ids $$));
select t('like for someone else refused', fails($$
  insert into likes (display_id, user_id) select live, '11111111-1111-1111-1111-111111111111' from like_ids $$));

set test.uid = '33333333-3333-3333-3333-333333333333';
select t('poster cannot like own pending display', fails($$
  insert into likes (display_id, user_id) select pending, '33333333-3333-3333-3333-333333333333' from like_ids $$));
set test.uid = '99999999-9999-9999-9999-999999999999';
select t('moderator cannot like a hidden display', fails($$
  insert into likes (display_id, user_id) select hidden, '99999999-9999-9999-9999-999999999999' from like_ids $$));
reset role;
select t('pending and hidden like counts unchanged',
  (select bool_and(like_count = 0) from displays where id in (select pending from like_ids union select hidden from like_ids)));
set role authenticated;
set test.uid = '22222222-2222-2222-2222-222222222222';

update likes set display_id = (select hidden from like_ids) where user_id = '22222222-2222-2222-2222-222222222222';
select t('a like cannot be moved to another display',
  (select count(*) = 1 from likes where display_id = (select live from like_ids)));

set test.uid = '99999999-9999-9999-9999-999999999999';
select admin_set_display((select live from like_ids), 'hidden');
set test.uid = '22222222-2222-2222-2222-222222222222';
delete from likes where display_id = (select live from like_ids);
select t('unlike still works after the display is hidden',
  (select count(*) = 0 from likes where display_id = (select live from like_ids)));
reset role;
select t('like_count back to zero',
  (select like_count = 0 from displays where id = (select live from like_ids)));
