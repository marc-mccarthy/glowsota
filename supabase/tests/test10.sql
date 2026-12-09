\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- About 0.5, 1.6, 4 and 30 miles east of (-93.20, 44.97); 1 degree of longitude here is about 49 miles.
insert into displays (slug, confirmed_year, title, location, address, city, created_by, status, last_lit_at, last_dark_at) values
  ('near-half', extract(year from now()), 'Half Mile Lights', st_point(-93.19, 44.97, 4326)::geography, '1 Near St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'live', null, null),
  ('near-lit', extract(year from now()), 'Lit Mile Lights', st_point(-93.1675, 44.97, 4326)::geography, '2 Near St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '1 hour', null),
  ('near-dark', extract(year from now()), 'Dark Lights', st_point(-93.1185, 44.97, 4326)::geography, '3 Near St', 'St Paul', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '3 hours', now() - interval '1 hour'),
  ('near-far', extract(year from now()), 'Far Lights', st_point(-92.59, 44.97, 4326)::geography, '4 Near St', 'Hudson', '99999999-9999-9999-9999-999999999999', 'live', now(), null),
  ('near-pending', extract(year from now()), 'Pending Lights', st_point(-93.195, 44.97, 4326)::geography, '5 Near St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'pending', now(), null),
  ('near-old', extract(year from now()) - 2, 'Old Lights', st_point(-93.196, 44.97, 4326)::geography, '6 Near St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'live', now(), null),
  ('near-stale-lit', extract(year from now()) - 1, 'Last Year Lights', st_point(-93.198, 44.97, 4326)::geography, '7 Near St', 'Minneapolis', '99999999-9999-9999-9999-999999999999', 'live', now() - interval '13 hours', null);
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select id, created_by, 'near/full.jpg', 'near/thumb.jpg', 'approved' from displays where slug = 'near-lit';
update displays set cover_photo_id = (select id from photos where path_full = 'near/full.jpg') where slug = 'near-lit';

set role anon;
select t('signed-out visitors get live, recent displays nearest first, within the distance',
  (select array_agg(slug order by meters) = '{near-stale-lit,near-half,near-lit,near-dark}'
   from nearby_displays(-93.20, 44.97, 5) where slug like 'near-%'));
select t('the order is by distance, and meters are right to within 1%',
  (select array_agg(slug) = '{near-stale-lit,near-half,near-lit,near-dark}'
   from nearby_displays(-93.20, 44.97, 5) where slug like 'near-%') and
  (select abs(meters - 789) < 8 from nearby_displays(-93.20, 44.97, 5) where slug = 'near-half'));
select t('a 1 mile distance leaves out displays farther away',
  (select array_agg(slug order by meters) = '{near-stale-lit,near-half}'
   from nearby_displays(-93.20, 44.97, 1) where slug like 'near-%'));
select t('lit only returns only displays lit in the last 12 hours, with photo, stars and last-year dimming',
  (select array_agg(slug) = '{near-lit}' and bool_and(thumb = 'near/thumb.jpg') and bool_and(confirmed)
   from nearby_displays(-93.20, 44.97, 25, true) where slug like 'near-%') and
  (select lit_state = 'unknown' and not confirmed from nearby_displays(-93.20, 44.97, 5) where slug = 'near-stale-lit') and
  (select lit_state = 'dark' from nearby_displays(-93.20, 44.97, 5) where slug = 'near-dark'));
select t('distance is capped at 25 miles',
  (select count(*) = 0 from nearby_displays(-93.20, 44.97, 500) where slug = 'near-far'));
select t('the row limit is applied and capped at 50',
  (select count(*) = 2 from nearby_displays(-93.20, 44.97, 25, false, 2) where slug like 'near-%') and
  (select count(*) <= 50 from nearby_displays(-93.20, 44.97, 25, false, 1000)));
select t('no point means no rows', (select count(*) = 0 from nearby_displays(null, null, 5)));
select t('signed-out visitors cannot read or save a home',
  fails($$ select * from my_home() $$) and fails($$ select set_home(-93.2, 44.9) $$) and fails($$ select * from homes $$));
reset role;

set role authenticated;
set test.uid = '11111111-1111-1111-1111-111111111111';
select set_home(-93.25, 44.95);
select set_home(-93.26, 44.96);
select t('a person saves one home and reads it back',
  (select count(*) = 1 and bool_and(lng = -93.26 and lat = 44.96) from my_home()));
set test.uid = '22222222-2222-2222-2222-222222222222';
select t('nobody else can read it', (select count(*) = 0 from my_home()) and fails($$ select * from homes $$));
select t('nobody can write the table directly',
  fails($$ insert into homes values ('22222222-2222-2222-2222-222222222222', 0, 0) $$) and
  fails($$ update homes set lng = 0 $$) and fails($$ delete from homes $$));
select t('another person''s clear leaves it alone', (select clear_home() is null));
set test.uid = '99999999-9999-9999-9999-999999999999';
select t('a moderator cannot read it either', is_moderator() and (select count(*) = 0 from my_home()) and fails($$ select * from homes $$));
set test.uid = '11111111-1111-1111-1111-111111111111';
select t('the owner still has it', (select count(*) = 1 from my_home()));
select t('an impossible point is refused', fails($$ select set_home(-200, 44.9) $$));
select clear_home();
select t('removing it is one call', (select count(*) = 0 from my_home()));
reset role;

delete from displays where slug like 'near-%';
