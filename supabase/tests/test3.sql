\set ON_ERROR_STOP 1
set search_path = public, extensions;
create temp table ids as
  select (select id from displays where title = 'Other house') as other,
         (select id from displays where title = 'The Big Glow!') as first,
         (select id from photos limit 1) as photo,
         (select array[path_full, path_thumb] from photos limit 1) as paths;
grant select on ids to authenticated;

set role authenticated;
set test.uid = '99999999-9999-9999-9999-999999999999';
select t('approving returns no paths', (select admin_set_display((select other from ids), 'live') = '{}'));

set test.uid = '33333333-3333-3333-3333-333333333333';
select t('second home removal in a day does not hide',
  (select report('display', (select other::text from ids), 'my_home_remove') = false));
select t('listing still live', (select count(*) = 1 from displays_in_bbox(-93.3,45.1,-93.2,45.2)));

set test.uid = '22222222-2222-2222-2222-222222222222';
select t('first home removal hides',
  (select report('display', (select other::text from ids), 'my_home_remove') = true));
select t('listing hidden', (select count(*) = 0 from displays_in_bbox(-93.3,45.1,-93.2,45.2)));
select t('other reasons do not hide',
  (select report('display', (select other::text from ids), 'spam') = false));

set test.uid = '99999999-9999-9999-9999-999999999999';
select t('removed display returns its photo paths',
  (select array_length(admin_set_display((select first from ids), 'removed'), 1) = 2));
select t('rejected photo returns its paths',
  (select admin_set_photo((select photo from ids), 'rejected') = (select paths from ids)));
select t('approved photo returns no paths', (select admin_set_photo((select photo from ids), 'approved') = '{}'));
select t('unknown photo refused', fails($$ select admin_set_photo(gen_random_uuid(), 'rejected') $$));
reset role;
