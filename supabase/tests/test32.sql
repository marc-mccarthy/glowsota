\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Insert columns (0041): the server stamps created_at and status, so a client cannot backdate a comment past the
-- 30-an-hour limit or date a star into the future to lift trending.
insert into auth.users (id) values ('c3200001-0000-4000-a000-000000000001');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('ic-a', 'christmas', season_year(), 'Insertglow', st_point(-103.3000, 41.3000, 4326)::geography, '1 Ic St',
   'Icton, WI', 'c3200001-0000-4000-a000-000000000001', 'live');

set role authenticated;
set test.uid = 'c3200001-0000-4000-a000-000000000001';
select t('a client cannot send its own created_at on a comment',
  fails($$insert into comments (display_id, user_id, body, created_at)
          select id, 'c3200001-0000-4000-a000-000000000001', 'backdated', now() - interval '2 hours'
          from displays where slug = 'ic-a'$$));
select t('a client cannot send its own status on a comment',
  fails($$insert into comments (display_id, user_id, body, status)
          select id, 'c3200001-0000-4000-a000-000000000001', 'self approved', 'approved'
          from displays where slug = 'ic-a'$$));
select t('a client cannot send its own created_at on a star',
  fails($$insert into likes (display_id, user_id, created_at)
          select id, 'c3200001-0000-4000-a000-000000000001', now() + interval '1 year'
          from displays where slug = 'ic-a'$$));
insert into comments (display_id, user_id, body, reply_to)
  select id, 'c3200001-0000-4000-a000-000000000001', 'Lovely', null from displays where slug = 'ic-a';
insert into likes (display_id, user_id)
  select id, 'c3200001-0000-4000-a000-000000000001' from displays where slug = 'ic-a';
reset role;
select t('the comment and star are stamped now',
  (select count(*) from comments c join displays d on d.id = c.display_id
   where d.slug = 'ic-a' and c.created_at > now() - interval '1 minute') = 1
  and (select count(*) from likes l join displays d on d.id = l.display_id
       where d.slug = 'ic-a' and l.created_at <= now()) = 1);
delete from displays where slug = 'ic-a';
delete from auth.users where id = 'c3200001-0000-4000-a000-000000000001';
