\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Bans (0051): a banned person's sign-in stays valid until it expires (about an hour), so their writes are refused
-- from the moment of the ban, as anonymous accounts' are.
insert into auth.users (id) values ('c4200001-0000-4000-a000-000000000001'), ('c4200002-0000-4000-a000-000000000002');
update auth.users set banned_until = 'infinity' where id = 'c4200001-0000-4000-a000-000000000001';
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('ban42', 'christmas', season_year(), 'Bantown Lights', st_point(-104.2000, 42.2000, 4326)::geography, '1 Ban St',
   'Bantown', 'c4200002-0000-4000-a000-000000000002', 'live');
create temp table ban42 as select id from displays where slug = 'ban42';
grant select on ban42 to authenticated;

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c4200001-0000-4000-a000-000000000001';
select t('a banned person cannot comment while their sign-in lasts',
  fails($$ insert into comments (display_id, user_id, body) select id, auth.uid(), 'spam' from ban42 $$));
select t('a banned person cannot save a display while their sign-in lasts',
  fails($$ insert into saves (display_id, user_id) select id, auth.uid() from ban42 $$));
select t('a banned person cannot post a display while their sign-in lasts',
  fails($$ insert into displays (slug, season, confirmed_year, title, location, address, city, created_by)
           values ('ban42-new', 'christmas', season_year(), 'Spam', st_point(-104.2010, 42.2000, 4326)::geography,
                   '2 Ban St', 'Bantown', auth.uid()) $$));
set test.uid = 'c4200002-0000-4000-a000-000000000002';
insert into comments (display_id, user_id, body) select id, auth.uid(), 'Lovely' from ban42;
reset role;
select t('someone not banned still comments', exists (select 1 from comments c join ban42 b on b.id = c.display_id));

delete from comments where display_id in (select id from ban42);
delete from displays where slug like 'ban42%';
delete from auth.users where id::text like 'c420000%';
