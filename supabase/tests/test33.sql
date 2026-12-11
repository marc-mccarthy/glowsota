\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Held comments (0042): the writer still sees a comment waiting for review, and display_detail marks it pending.
insert into auth.users (id) values ('c3300001-0000-4000-a000-000000000001');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('hc-a', 'christmas', season_year(), 'Heldglow', st_point(-103.4000, 41.4000, 4326)::geography, '1 Hc St',
   'Hcton, WI', 'c3300001-0000-4000-a000-000000000001', 'live');
insert into comments (display_id, user_id, body, status)
  select id, 'c3300001-0000-4000-a000-000000000001', 'Held one', 'pending' from displays where slug = 'hc-a';
insert into comments (display_id, user_id, body, status)
  select id, 'c3300001-0000-4000-a000-000000000001', 'Shown one', 'approved' from displays where slug = 'hc-a';

set role authenticated;
set test.uid = 'c3300001-0000-4000-a000-000000000001';
select t('the writer sees their held comment marked pending',
  (select (c ->> 'pending')::boolean from jsonb_array_elements(display_detail('hc-a') -> 'comments') c
   where c ->> 'body' = 'Held one'));
select t('an approved comment is not marked pending',
  not (select (c ->> 'pending')::boolean from jsonb_array_elements(display_detail('hc-a') -> 'comments') c
       where c ->> 'body' = 'Shown one'));
reset role;
delete from displays where slug = 'hc-a';
delete from auth.users where id = 'c3300001-0000-4000-a000-000000000001';
