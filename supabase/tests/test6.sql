\set ON_ERROR_STOP 1
set search_path = public, extensions;

select t('loader keeps active and unknown-status buildings, one row per building',
  (select count(*) = 7 from address_points));
select t('loader drops retired, proposed and numberless addresses',
  (select count(*) = 0 from address_points where full_address ~ '(Old|Future)' or full_address like 'Hennepin%'));
select t('loader writes USPS style addresses, keeping number suffixes apart and units out',
  (select array_agg(full_address order by full_address collate "C") =
     '{"1001 1/2 Stoughton Ave","1200 County Road 10 NE","1400 1 Winthrop St N","150 W Kellogg Blvd",'
     '"345 Meridian St S","3832 232nd Ave NW","77A Rose Abbey"}' from address_points));
select t('loader prefers the postal city',
  (select city = 'St Paul' and zip = '55102' from address_points where full_address = '150 W Kellogg Blvd'));
select t('loader falls back to the city name',
  (select city = 'Saint Francis' from address_points where full_address = '3832 232nd Ave NW'));
select t('loader reprojects to longitude and latitude',
  (select st_distance(geom, st_point(-93.10, 44.95, 4326)::geography) < 1
   from address_points where full_address = '150 W Kellogg Blvd'));
select t('loader drops its staging schema',
  (select count(*) = 0 from pg_namespace where nspname = 'address_import'));

set role authenticated;
select t('search finds a loaded address',
  (select array_agg(full_address) = '{"3832 232nd Ave NW"}' from search_addresses('3832 232nd')));
set role anon;
select t('nearest address finds a loaded address',
  (select full_address = '150 W Kellogg Blvd' and meters < 1 from nearest_address(-93.10, 44.95)));
reset role;
