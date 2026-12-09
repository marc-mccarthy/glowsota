\set ON_ERROR_STOP 1
set search_path = public, extensions;
set role authenticated;
set test.uid = '99999999-9999-9999-9999-999999999999';
select admin_set_display(display_id, 'removed', true) from admin_queue() where kind = 'report';
select t('report resolved', (select count(*) = 0 from admin_queue()));
set test.uid = '11111111-1111-1111-1111-111111111111';
select t('opted-out spot refused', fails($$ select * from create_display('Again','',-93.2300,45.1602,'123 Test St NE','Blaine') $$));
create temp table r2 as select * from create_display('Other house','',-93.2250,45.1602,'200 Test St NE','Blaine');
select t('other spot accepted', (select count(*) = 1 from r2));
grant select on r2 to anon;
reset role; set role anon; set test.uid = '';
select t('detail hidden for pending', (select display_detail((select slug from r2)) is null));
reset role; set role authenticated; set test.uid = '11111111-1111-1111-1111-111111111111';
select t('detail visible to poster', (select display_detail((select slug from r2)) ->> 'title' = 'Other house'));
