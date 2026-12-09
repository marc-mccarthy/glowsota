\set ON_ERROR_STOP 1
set search_path = public, extensions;

insert into displays (slug, confirmed_year, title, location, address, city, created_by, status, like_count) values
  ('search-near', extract(year from now()), 'Candy Cane Lane', st_point(-93.20, 44.97, 4326)::geography, '1 Search St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'live', 1),
  ('search-far', extract(year from now()), 'Candy Cane Corner', st_point(-93.60, 45.20, 4326)::geography, '2 Search St', 'Anoka', '99999999-9999-9999-9999-999999999999', 'live', 50),
  ('search-inside', extract(year from now()), 'The Big Candy Cane Show', st_point(-93.21, 44.97, 4326)::geography, '3 Search St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'live', 9),
  ('search-pending', extract(year from now()), 'Candy Cane Pending', st_point(-93.22, 44.97, 4326)::geography, '4 Search St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'pending', 0),
  ('search-old', extract(year from now()) - 2, 'Candy Cane Old', st_point(-93.23, 44.97, 4326)::geography, '5 Search St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'live', 0),
  ('search-odd', extract(year from now()), 'Lights 100% Free_Show', st_point(-93.24, 44.97, 4326)::geography, '6 Search St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'live', 0),
  ('search-wild', extract(year from now()), 'Lights 100% FreeXShow', st_point(-93.25, 44.97, 4326)::geography, '7 Search St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'live', 0);

set role anon;
select t('signed-out search finds live displays by title, starts-with first, then nearest',
  (select array_agg(slug) = '{search-near,search-far,search-inside}'
   from search_displays('candy CANE', -93.20, 44.97)));
select t('without a point, starts-with first, then most stars',
  (select array_agg(slug) = '{search-far,search-near,search-inside}' from search_displays('Candy Cane')));
select t('search returns the display''s place and city',
  (select city = 'Minneapolis' and abs(lng + 93.20) < 1e-9 and abs(lat - 44.97) < 1e-9
   from search_displays('candy cane lane')));
select t('pending and two-season-old displays are not found',
  (select count(*) = 0 from search_displays('candy cane') where slug in ('search-pending', 'search-old')));
select t('fewer than 3 letters finds nothing', (select count(*) = 0 from search_displays(' ca ')));
select t('percent and underscore match only themselves',
  (select array_agg(slug) = '{search-odd}' from search_displays('100% free_')) and
  (select count(*) = 0 from search_displays('100%%')));
select t('signed-out visitors can search addresses', not fails($$ select * from search_addresses('3832 232nd') $$));
reset role;

delete from displays where slug like 'search-%';
