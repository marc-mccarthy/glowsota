\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Cover first (0048): display_detail lists the cover photo first, then the rest oldest first; with no cover, oldest first.
insert into auth.users (id) values ('c3900001-0000-4000-a000-000000000001');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('cf39-a', 'christmas', season_year(), 'Coverfirst One', st_point(-103.9000, 41.9000, 4326)::geography, '1 Cf St',
   'Cfton, WI', 'c3900001-0000-4000-a000-000000000001', 'live'),
  ('cf39-b', 'christmas', season_year(), 'Coverfirst Two', st_point(-103.9020, 41.9000, 4326)::geography, '2 Cf St',
   'Cfton, WI', 'c3900001-0000-4000-a000-000000000001', 'live');
insert into photos (display_id, user_id, path_full, path_thumb, moderation, created_at)
  select d.id, 'c3900001-0000-4000-a000-000000000001', d.slug || '/' || n || '.jpg', d.slug || '/' || n || '-t.jpg',
         'approved', now() - (10 - n) * interval '1 minute'
  from displays d, generate_series(1, 3) n where d.slug like 'cf39-%';
update displays set cover_photo_id = (select p.id from photos p where p.path_full = 'cf39-a/2.jpg') where slug = 'cf39-a';
update displays set cover_photo_id = null where slug = 'cf39-b';

set role anon;
select t('the cover photo comes first, then the rest oldest first',
  (select array_agg(p ->> 'full') from jsonb_array_elements(display_detail('cf39-a') -> 'photos') p)
    = array['cf39-a/2.jpg', 'cf39-a/1.jpg', 'cf39-a/3.jpg']);
select t('with no cover the photos stay oldest first',
  (select array_agg(p ->> 'full') from jsonb_array_elements(display_detail('cf39-b') -> 'photos') p)
    = array['cf39-b/1.jpg', 'cf39-b/2.jpg', 'cf39-b/3.jpg']);
reset role;
