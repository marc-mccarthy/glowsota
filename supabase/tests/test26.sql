\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- The sitemap lists live, current, real displays and their city pages; never pending, hidden, faded or demo ones.
insert into auth.users (id) values ('c2600001-0000-4000-a000-000000000001');
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, status, is_demo, like_count) values
  ('map26-live', 'christmas', season_year(), 'Live', st_point(-93.1, 44.9, 4326)::geography, '1 A St', 'Saint Paul', '55101', 'pin', '{}', 'c2600001-0000-4000-a000-000000000001', 'live', false, 3),
  ('map26-top', 'christmas', season_year() - 1, 'Top', st_point(-93.1, 44.9, 4326)::geography, '2 A St', 'Hudson, WI', '54016', 'pin', '{}', 'c2600001-0000-4000-a000-000000000001', 'live', false, 9),
  ('map26-spooky', 'halloween', season_year(), 'Spooky', st_point(-93.1, 44.9, 4326)::geography, '3 A St', 'Edina', '55424', 'pin', '{}', 'c2600001-0000-4000-a000-000000000001', 'live', false, 0),
  ('map26-pending', 'christmas', season_year(), 'Pending', st_point(-93.1, 44.9, 4326)::geography, '4 A St', 'Blaine', '55434', 'pin', '{}', 'c2600001-0000-4000-a000-000000000001', 'pending', false, 0),
  ('map26-hidden', 'christmas', season_year(), 'Hidden', st_point(-93.1, 44.9, 4326)::geography, '5 A St', 'Blaine', '55434', 'pin', '{}', 'c2600001-0000-4000-a000-000000000001', 'hidden', false, 0),
  ('map26-faded', 'christmas', season_year() - 2, 'Faded', st_point(-93.1, 44.9, 4326)::geography, '6 A St', 'Blaine', '55434', 'pin', '{}', 'c2600001-0000-4000-a000-000000000001', 'live', false, 0),
  ('map26-demo', 'christmas', season_year(), 'Demo', st_point(-93.1, 44.9, 4326)::geography, '7 A St', 'Anoka', '55303', 'pin', '{}', 'c2600001-0000-4000-a000-000000000001', 'live', true, 0);

set role anon;
select t('an anonymous visitor gets the live, current, real displays, most starred first',
  (select array(select jsonb_array_elements_text(sitemap_entries() -> 'displays')) )
    @> array['map26-top', 'map26-live', 'map26-spooky']
  and (select array_position(array(select jsonb_array_elements_text(sitemap_entries() -> 'displays')), 'map26-top')
       < array_position(array(select jsonb_array_elements_text(sitemap_entries() -> 'displays')), 'map26-live')));
select t('pending, hidden, faded and demo displays are left out',
  not (sitemap_entries() -> 'displays') ?| array['map26-pending', 'map26-hidden', 'map26-faded', 'map26-demo']);
select t('city pages come from the Christmas displays shown, as state/city paths',
  (sitemap_entries() -> 'cities') @> '["mn/st-paul", "wi/hudson"]'
  and not (sitemap_entries() -> 'cities') ?| array['mn/edina', 'mn/blaine', 'mn/anoka']);
reset role;

delete from displays where slug like 'map26-%';
delete from auth.users where id = 'c2600001-0000-4000-a000-000000000001';
