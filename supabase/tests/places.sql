\set ON_ERROR_STOP 1
-- Guide places, after scripts/load-places.mjs ran twice on this local database (every place loads).
set search_path = public, extensions;

select t('every guide place loads once, live, even after a second run',
  (select count(*) = 235 and count(distinct source_id) = 235 and bool_and(status = 'live')
   from displays where source = 'givemethemike-2026'));
select t('guide places belong to the one guide account, have no owner and are not demo rows',
  (select bool_and(d.created_by = '00000000-0000-4000-a000-000000000001' and d.owner_id is null and not d.is_demo)
   from displays d where d.source is not null)
  and (select handle = 'glowsota_guide' and display_name = 'Lit & Found' and not is_demo
       from profiles where id = '00000000-0000-4000-a000-000000000001'));
select t('guide facts come through: dates, light count, cost, website, tags',
  (select starts_on = '2026-11-27' and ends_on = '2027-01-02' and light_count = 26000000 and cost = '$12-25'
          and website = 'https://samschristmasvillage.com/' and tags = '{ticketed}' and city = 'Somerset, WI'
   from displays where source_id = '606B884B6D000001'));
select t('guide hours come through as nightly times',
  (select lights_on = '16:45' and lights_off = '22:30' from displays where source_id = '606B884B6D000006')
  and (select lights_on = '17:00' and lights_off = '21:00' from displays where source_id = '606B884B6D000001'));
select t('every guide place has a unique slug and a point in Minnesota or Wisconsin',
  (select count(distinct slug) = 235 and bool_and(st_y(location::geometry) between 43 and 49.5)
   from displays where source is not null));
select t('a display without a source must not claim a guide id',
  fails($$insert into displays (slug, confirmed_year, title, location, address, city, created_by, source_id)
          values ('x-1', 2026, 'Test', st_point(-93, 45, 4326)::geography, '1 Main St', 'X',
                  '00000000-0000-4000-a000-000000000001', 'abc')$$));

-- For places-reload.sql: a moderator removes one place, and another home is deleted and opted out.
update displays set status = 'removed' where source_id = '606B884B6D000002';
insert into location_optouts (location, address) select location, 'places test opt-out' from displays where source_id = '606B884B6D000003';
delete from displays where source_id = '606B884B6D000003';
-- An owner sets their own times on a claimed guide place.
update displays set owner_id = '00000000-0000-4000-a000-000000000001', lights_on = '18:00', lights_off = '23:00'
 where source_id = '606B884B6D000004';
