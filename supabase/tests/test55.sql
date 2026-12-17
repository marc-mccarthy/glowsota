\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Report cards name the display (0063): a report on a listing or on one of its photos says which listing.
insert into auth.users (id) values
  ('c5500001-0000-4000-a000-000000000001'), ('c5500002-0000-4000-a000-000000000002'),
  ('c5500003-0000-4000-a000-000000000003');
update profiles set trust_level = 2 where id = 'c5500003-0000-4000-a000-000000000003';
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('rq55-a', 'christmas', season_year(), 'Named Lights', st_point(-104.1000, 42.1000, 4326)::geography, '1 Rq St',
   'Rqton, WI', 'c5500001-0000-4000-a000-000000000001', 'live');
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select id, 'c5500001-0000-4000-a000-000000000001', 'x/rq55.jpg', 'x/rq55_t.jpg', 'approved' from displays where slug = 'rq55-a';
insert into reports (reporter_id, target_type, target_id, reason)
  select 'c5500002-0000-4000-a000-000000000002', 'display', id::text, 'wrong_address' from displays where slug = 'rq55-a';
insert into reports (reporter_id, target_type, target_id, reason)
  select 'c5500002-0000-4000-a000-000000000002', 'photo', p.id::text, 'safety'
    from photos p join displays d on d.id = p.display_id where d.slug = 'rq55-a';

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c5500003-0000-4000-a000-000000000003';
select t('a report on a listing names it',
  exists (select 1 from admin_queue() q where q.kind = 'report' and q.target_type = 'display' and q.detail = 'display: Named Lights'));
select t('a report on a photo names its listing',
  exists (select 1 from admin_queue() q where q.kind = 'report' and q.target_type = 'photo' and q.detail = 'photo: Named Lights'));
reset role;

-- 0067: a reported comment with a line break stays on its line, so nothing of it reads as the reporter's note.
insert into comments (display_id, user_id, body, status)
  select id, 'c5500001-0000-4000-a000-000000000001', E'nice\nbuy pills at x.com', 'approved' from displays where slug = 'rq55-a';
insert into reports (reporter_id, target_type, target_id, reason)
  select 'c5500002-0000-4000-a000-000000000002', 'comment', c.id::text, 'spam'
    from comments c where c.body like 'nice%buy pills%';
set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c5500003-0000-4000-a000-000000000003';
select t('a reported comment''s line breaks stay on its own line',
  exists (select 1 from admin_queue() q where q.kind = 'report' and q.target_type = 'comment'
          and q.detail = 'comment: nice buy pills at x.com'));
reset role;
