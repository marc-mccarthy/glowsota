\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Season dates (0050): a tonight route drops displays whose dates leave tonight out. Tonight is the evening that
-- started at the last noon in Minnesota, so a show ending today still counts after midnight.
insert into auth.users (id) values ('c4100001-0000-4000-a000-000000000001');
create temp table sd_night as select (trend_since() at time zone 'America/Chicago')::date as night;

insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status, starts_on, ends_on)
select v.slug, 'christmas', season_year(), v.title, st_point(-101.5000 - v.i * 0.0005, 41.5000, 4326)::geography,
       v.i || ' Sd St', 'Dateville', 'c4100001-0000-4000-a000-000000000001', 'live', v.starts_on, v.ends_on
from sd_night n, (values
  (1, 'sd-open', 'Open', null::date, null::date),
  (2, 'sd-now', 'Now', (select night from sd_night) - 3, (select night from sd_night) + 3),
  (3, 'sd-first', 'First', (select night from sd_night), null),
  (4, 'sd-last', 'Last', null, (select night from sd_night)),
  (5, 'sd-ended', 'Ended', null, (select night from sd_night) - 1),
  (6, 'sd-later', 'Later', (select night from sd_night) + 1, null)
) as v(i, slug, title, starts_on, ends_on);

create function sd_stops(p_tonight boolean) returns text language sql as $$
  select string_agg(title, ',' order by title)
  from route_stops('{"type":"Point","coordinates":[-101.501,41.5]}'::jsonb, 1000, 'lights', 'christmas', 60, p_tonight) $$;
grant execute on function sd_stops(boolean) to anon, authenticated;

set role anon;
select t('a tonight route drops a display whose dates have ended or not begun, and keeps one on its first or last night',
  sd_stops(true) = 'First,Last,Now,Open');
select t('any other route keeps every display, whatever its dates',
  sd_stops(false) = 'Ended,First,Last,Later,Now,Open');
reset role;
