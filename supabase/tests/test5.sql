\set ON_ERROR_STOP 1
set search_path = public, extensions;
set role authenticated;

set test.uid = '99999999-9999-9999-9999-999999999999';
create temp table block_d as select * from create_display('Blockable lights', '', -93.1900, 45.1900, '7 Block St', 'Blaine');
grant select on block_d to anon;
set test.uid = '11111111-1111-1111-1111-111111111111';
insert into comments (display_id, user_id, body) select id, auth.uid(), 'From one' from block_d;
set test.uid = '22222222-2222-2222-2222-222222222222';
insert into comments (display_id, user_id, body) select id, auth.uid(), 'From two' from block_d;

set test.uid = '11111111-1111-1111-1111-111111111111';
select t('both comments visible before blocking',
  (select count(*) = 2 from comments where display_id = (select id from block_d)));
select t('display page lists comment authors',
  (select bool_and(c ? 'user_id') from jsonb_array_elements(display_detail((select slug from block_d)) -> 'comments') c));
select t('cannot block on someone else''s behalf', fails($$
  insert into user_blocks values ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222') $$));
select t('cannot block yourself', fails($$
  insert into user_blocks values ('11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111') $$));
insert into user_blocks values ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');

select t('blocked comments hidden from the blocker',
  (select array_agg(body) = '{From one}' from comments where display_id = (select id from block_d)));
select t('display page hides blocked comments',
  (select jsonb_array_length(display_detail((select slug from block_d)) -> 'comments') = 1));

set test.uid = '22222222-2222-2222-2222-222222222222';
select t('blocked person still sees own comment and the blocker''s',
  (select count(*) = 2 from comments where display_id = (select id from block_d)));
select t('blocked person cannot see who blocked them', (select count(*) = 0 from user_blocks));

set test.uid = '33333333-3333-3333-3333-333333333333';
select t('others still see both comments',
  (select count(*) = 2 from comments where display_id = (select id from block_d)));

reset role; set role anon; set test.uid = '';
select t('signed-out visitors see both comments',
  (select jsonb_array_length(display_detail((select slug from block_d)) -> 'comments') = 2));

reset role; set role authenticated;
set test.uid = '11111111-1111-1111-1111-111111111111';
delete from user_blocks where blocked_id = '22222222-2222-2222-2222-222222222222';
select t('unblocking shows the comments again',
  (select count(*) = 2 from comments where display_id = (select id from block_d)));
