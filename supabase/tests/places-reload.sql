\set ON_ERROR_STOP 1
-- Guide places, after scripts/load-places.mjs ran again with every place except the last 5 in the file.
set search_path = public, extensions;

select t('a place a moderator removed stays removed after a reload',
  (select status = 'removed' from displays where source_id = '606B884B6D000002'));
select t('an opted-out home is not added back',
  (select count(*) = 0 from displays where source_id = '606B884B6D000003'));
select t('places that left the file go off the map, and the rest stay live',
  (select count(*) = 5 from displays where source is not null and status = 'removed' and source_id <> '606B884B6D000002')
  and (select count(*) = 228 from displays where source is not null and status = 'live'));
select t('a reload keeps the times an owner set, and still sets guide times on unowned places',
  (select lights_on = '18:00' and lights_off = '23:00' from displays where source_id = '606B884B6D000004')
  and (select lights_on = '16:45' and lights_off = '22:30' from displays where source_id = '606B884B6D000006'));
