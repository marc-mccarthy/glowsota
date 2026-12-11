-- Times every map, list, search, hot-street and route query against a large demo seed (scripts/scale-check.sh).
-- Each query runs 3 times as a signed-out visitor; the best time must be under its own limit, else scale.limit_ms.
-- The scheduled jobs run once each as the database owner and must finish under scale.job_limit_ms.
set search_path = public, extensions;
create temp table scale_queries (n serial, label text, q text, limit_ms float8);
create temp table scale_jobs (n serial, label text, q text);
insert into scale_jobs (label, q) values
  ('job: map pins file', $q$select map_pins('christmas')$q$),
  ('job: map status file', $q$select map_status()$q$),
  ('job: display scores', $q$select refresh_display_scores()$q$),
  ('job: hot streets', $q$select refresh_hot_streets()$q$),
  ('job: recent people', $q$select refresh_recent_people()$q$);
insert into scale_queries (label, q) values
  ('map: city view', $q$select * from displays_in_bbox(-93.33, 44.94, -93.20, 45.01)$q$),
  ('map: metro view', $q$select * from displays_in_bbox(-93.70, 44.70, -92.80, 45.25)$q$),
  ('map: metro view, lit tonight', $q$select * from displays_in_bbox(-93.70, 44.70, -92.80, 45.25, p_lit_only => true)$q$),
  ('map: metro view, top rated', $q$select * from displays_in_bbox(-93.70, 44.70, -92.80, 45.25, p_top => true)$q$),
  ('map: metro view, walk-through', $q$select * from displays_in_bbox(-93.70, 44.70, -92.80, 45.25, p_tags => '{walk_through}')$q$),
  ('map: metro view, has photos', $q$select * from displays_in_bbox(-93.70, 44.70, -92.80, 45.25, p_photos => true)$q$),
  ('map: heat, state view', $q$select * from display_heat(-97.50, 43.40, -89.50, 49.40, 0.176)$q$),
  ('map: heat, metro view', $q$select * from display_heat(-93.70, 44.70, -92.80, 45.25, 0.01)$q$),
  ('map: heat, city view', $q$select * from display_heat(-93.33, 44.94, -93.20, 45.01, 0.0007)$q$),
  ('map: hot streets, metro view', $q$select * from hot_streets_in_bbox(-93.70, 44.70, -92.80, 45.25)$q$),
  ('map: light neighborhoods, metro view', $q$select * from light_neighborhoods_in_bbox(-93.70, 44.70, -92.80, 45.25)$q$),
  ('list: near me, 5 miles', $q$select * from nearby_displays(-93.265, 44.977, 5)$q$),
  ('list: near me, 25 miles', $q$select * from nearby_displays(-93.265, 44.977, 25)$q$),
  ('list: lit tonight, 25 miles', $q$select * from nearby_displays(-93.265, 44.977, 25, p_lit_only => true)$q$),
  ('list: top rated, 25 miles', $q$select * from nearby_displays(-93.265, 44.977, 25, p_top => true)$q$),
  ('list: newly added, 25 miles', $q$select * from nearby_displays(-93.265, 44.977, 25, p_new => true)$q$),
  ('list: ticketed, 25 miles', $q$select * from nearby_displays(-93.265, 44.977, 25, p_tags => '{ticketed}')$q$),
  ('list: top rated, ticketed, 25 miles', $q$select * from nearby_displays(-93.265, 44.977, 25, p_tags => '{ticketed}', p_top => true)$q$),
  ('list: trending, 25 miles', $q$select * from trending_near(-93.265, 44.977, 25)$q$),
  ('list: best streets, 25 miles', $q$select * from hot_streets_near(-93.265, 44.977, 25)$q$),
  ('list: popular tours, 25 miles', $q$select * from popular_tours(-93.265, 44.977)$q$),
  ('search: display titles', $q$select * from search_displays('icicle', -93.265, 44.977)$q$),
  ('search: one letter word', $q$select * from search_displays('st', -93.265, 44.977)$q$),
  ('search: addresses', $q$select * from search_addresses('100 main', -93.265, 44.977)$q$),
  ('search: nearest address', $q$select * from nearest_address(-93.265, 44.977)$q$),
  ('display panel', $q$select * from display_detail((select slug from displays where status = 'live' order by id limit 1))$q$),
  ('city: page', $q$select * from city_page('mn', 'minneapolis')$q$),
  ('city: streets', $q$select * from city_streets('mn', 'minneapolis')$q$),
  ('city: best block', $q$select * from best_block('mn', 'minneapolis')$q$),
  ('route: this map area', $q$select * from route_stops('{"type":"Polygon","coordinates":[[[-93.40,44.90],[-93.10,44.90],[-93.10,45.05],[-93.40,45.05],[-93.40,44.90]]]}')$q$),
  ('route: around me, 10 miles', $q$select * from route_stops('{"type":"Point","coordinates":[-93.265,44.977]}', 16093, 'lights')$q$),
  ('route: around me, 25 miles', $q$select * from route_stops('{"type":"Point","coordinates":[-93.265,44.977]}', 40234)$q$),
  ('route: tonight, 10 miles', $q$select * from route_stops('{"type":"Point","coordinates":[-93.265,44.977]}', 16093, 'popular', p_tonight => true)$q$),
  ('route: date night, 1 mile', $q$select * from route_stops('{"type":"Point","coordinates":[-93.265,44.977]}', 1609, 'date')$q$),
  ('route: start to finish', $q$select * from route_stops('{"type":"LineString","coordinates":[[-93.47,44.86],[-93.10,44.95],[-92.98,45.02]]}', 3219)$q$);

-- These add up every display in a metro, a city or a route area, so they get their own limits (docs/plans/app-build.md).
update scale_queries set limit_ms = 200 where label in ('map: heat, state view', 'map: heat, metro view');
update scale_queries set limit_ms = 100 where label in ('city: page', 'city: best block');
update scale_queries set limit_ms = 400 where label like 'route:%' and label <> 'route: date night, 1 mile';

grant select on scale_queries to anon;
set role anon;
do $$
declare
  r record;
  t0 timestamptz;
  best float8;
  limit_ms float8;
begin
  for r in select * from scale_queries order by n loop
    limit_ms := coalesce(r.limit_ms, current_setting('scale.limit_ms')::float8);
    best := null;
    for i in 1..3 loop
      t0 := clock_timestamp();
      execute 'select count(*) from (' || r.q || ') q';
      best := least(coalesce(best, 1e9), extract(epoch from clock_timestamp() - t0) * 1000);
    end loop;
    raise notice '% %: % ms', case when best < limit_ms then 'PASS' else 'FAIL' end, r.label, round(best::numeric, 1);
  end loop;
end $$;
reset role;

do $$
declare
  r record;
  t0 timestamptz;
  ms float8;
  limit_ms constant float8 := coalesce(current_setting('scale.job_limit_ms', true), '5000')::float8;
begin
  for r in select * from scale_jobs order by n loop
    t0 := clock_timestamp();
    execute r.q;
    ms := extract(epoch from clock_timestamp() - t0) * 1000;
    raise notice '% %: % ms', case when ms < limit_ms then 'PASS' else 'FAIL' end, r.label, round(ms::numeric, 1);
  end loop;
end $$;
