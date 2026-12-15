\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- A banned account's writes (0062): while its sign-in lasts, a post, a claim, a comment and a report each say the
-- account is closed, not "Sign in with your email"; a guest is still asked to sign in with email.
insert into auth.users (id) values
  ('c5400001-0000-4000-a000-000000000001'), ('c5400002-0000-4000-a000-000000000002');
update auth.users set banned_until = now() + interval '100 years' where id = 'c5400001-0000-4000-a000-000000000001';
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('bn54-a', 'christmas', season_year(), 'Banned Test', st_point(-104.0000, 42.0000, 4326)::geography, '1 Bn St',
   'Bnton, WI', 'c5400002-0000-4000-a000-000000000002', 'live');
create function err54(sql text) returns text language plpgsql as $$
begin execute sql; return null; exception when others then return sqlerrm; end $$;
grant execute on function err54(text) to authenticated;
create temp table d54 as select id from displays where slug = 'bn54-a';
grant select on d54 to authenticated;

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c5400001-0000-4000-a000-000000000001';
select t('a banned account posting a display hears the account is closed',
  err54($$ select post_display('Closed Lights', 'x', -104.01, 42.0, '2 Bn St', 'Bnton', '55401') $$)
  = 'This account is closed for breaking the rules.');
select t('a banned account claiming hears the account is closed',
  err54($$ select request_claim((select id from d54), 'c5400001-0000-4000-a000-000000000001/x/a.jpg') $$)
  = 'This account is closed for breaking the rules.');
select t('a banned account commenting hears the account is closed',
  err54($$ insert into comments (display_id, user_id, body) values ((select id from d54), 'c5400001-0000-4000-a000-000000000001', 'hello') $$)
  = 'This account is closed for breaking the rules.');
select t('a banned account reporting hears the account is closed',
  err54($$ select report('display', (select id::text from d54), 'spam') $$)
  = 'This account is closed for breaking the rules.');

set request.jwt.claims = '{"is_anonymous": true}';
set test.uid = 'c5400002-0000-4000-a000-000000000002';
select t('a guest posting is still asked to sign in with email',
  err54($$ select post_display('Guest Lights', 'x', -104.02, 42.0, '3 Bn St', 'Bnton', '55401') $$)
  = 'Sign in with your email to do this');
reset role;
