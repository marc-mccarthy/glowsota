\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Word checks (0043): a bare domain is held; a trusted post with a listed word in its address or hours waits for
-- review; the owner's hours edit and profile names refuse a listed word or a link.
insert into auth.users (id) values ('c3400001-0000-4000-a000-000000000001');
update profiles set trust_level = 1 where id = 'c3400001-0000-4000-a000-000000000001';

select t('a bare domain is held', held_text('Visit spamdeals.com tonight'));
select t('bit.ly links are held', held_text('see bit.ly/abc'));
select t('ordinary text with a period is not held', not held_text('Open 5-9 p.m. on St. Paul Ave.'));

set role authenticated;
set test.uid = 'c3400001-0000-4000-a000-000000000001';
select t('a trusted post with a clean address and hours goes live',
  (select status = 'live' from create_display('Wordcheck One', 'Nice lights', -104.5000, 42.5000, '1 Wc St',
                                              'Wcville', '59999', '{}', '5 to 10 pm')));
select t('a listed word in the address holds the post',
  (select status = 'pending' from create_display('Wordcheck Two', 'Nice lights', -104.4980, 42.5000,
                                                 '2 Casino Rd', 'Wcville', '59999')));
select t('a link in the hours holds the post',
  (select status = 'pending' from create_display('Wordcheck Three', 'Nice lights', -104.4960, 42.5000, '3 Wc St',
                                                 'Wcville', '59999', '{}', 'see spamdeals.com')));
reset role;

update displays set owner_id = 'c3400001-0000-4000-a000-000000000001' where title = 'Wordcheck One';
set role authenticated;
set test.uid = 'c3400001-0000-4000-a000-000000000001';
select t('the owner hours edit refuses a listed word',
  fails($$ select set_display_hours((select id from displays where title = 'Wordcheck One'), 'casino night 5-9') $$));
select t('the owner hours edit takes clean hours',
  (select set_display_hours((select id from displays where title = 'Wordcheck One'), '5 to 9 pm') = '5 to 9 pm'));
select t('a handle with a listed word is refused',
  fails($$ update profiles set handle = 'casino_king' where id = 'c3400001-0000-4000-a000-000000000001' $$));
select t('a display name with a link is refused',
  fails($$ update profiles set display_name = 'Lights www.spam.io' where id = 'c3400001-0000-4000-a000-000000000001' $$));
update profiles set handle = 'merry_lights', display_name = 'Merry Lights' where id = 'c3400001-0000-4000-a000-000000000001';
select t('a clean name saves',
  (select handle = 'merry_lights' and display_name = 'Merry Lights' from profiles
   where id = 'c3400001-0000-4000-a000-000000000001'));
reset role;
update profiles set handle = 'casino_guide' where id = 'c3400001-0000-4000-a000-000000000001';
select t('a data script may still set any name',
  (select handle = 'casino_guide' from profiles where id = 'c3400001-0000-4000-a000-000000000001'));

delete from displays where title like 'Wordcheck %';
delete from auth.users where id = 'c3400001-0000-4000-a000-000000000001';
