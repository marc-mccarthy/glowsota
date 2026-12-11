\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Held cover (0044): when the screen holds a display's cover photo, the cover moves to another approved photo;
-- with no other, it stays, so an approval brings it back.
insert into auth.users (id) values ('c3500001-0000-4000-a000-000000000001');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('hcv-a', 'christmas', season_year(), 'Covertwo', st_point(-103.5000, 41.5000, 4326)::geography, '1 Hcv St',
   'Hcvton, WI', 'c3500001-0000-4000-a000-000000000001', 'live'),
  ('hcv-b', 'christmas', season_year(), 'Coverone', st_point(-103.5020, 41.5000, 4326)::geography, '2 Hcv St',
   'Hcvton, WI', 'c3500001-0000-4000-a000-000000000001', 'live');
insert into photos (display_id, user_id, path_full, path_thumb, moderation, created_at)
  select id, 'c3500001-0000-4000-a000-000000000001', id || '/f/a.jpg', id || '/f/a_t.jpg', 'approved', now() - interval '2 hours'
  from displays where slug in ('hcv-a', 'hcv-b');
insert into photos (display_id, user_id, path_full, path_thumb, moderation, created_at)
  select id, 'c3500001-0000-4000-a000-000000000001', id || '/f/b.jpg', id || '/f/b_t.jpg', 'approved', now() - interval '1 hour'
  from displays where slug = 'hcv-a';
update displays d set cover_photo_id = (select p.id from photos p where p.display_id = d.id and p.path_full like '%/f/a.jpg')
 where slug in ('hcv-a', 'hcv-b');

select screen_apply('photo', (select cover_photo_id from displays where slug = 'hcv-a'), '{"results":[{"flagged":true}]}');
select t('a held cover moves to the other approved photo',
  (select p.path_full like '%/f/b.jpg' from displays d join photos p on p.id = d.cover_photo_id where d.slug = 'hcv-a'));

select screen_apply('photo', (select cover_photo_id from displays where slug = 'hcv-b'), '{"results":[{"flagged":true}]}');
select t('a held cover with no other approved photo stays the cover',
  (select p.path_full like '%/f/a.jpg' and p.moderation = 'pending'
   from displays d join photos p on p.id = d.cover_photo_id where d.slug = 'hcv-b'));

select t('an unflagged answer leaves the cover alone',
  not screen_apply('photo', (select cover_photo_id from displays where slug = 'hcv-a'), '{"results":[{"flagged":false}]}')
  and (select p.path_full like '%/f/b.jpg' from displays d join photos p on p.id = d.cover_photo_id where d.slug = 'hcv-a'));

delete from displays where slug in ('hcv-a', 'hcv-b');
delete from auth.users where id = 'c3500001-0000-4000-a000-000000000001';
