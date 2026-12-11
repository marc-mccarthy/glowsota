\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Scale shortcuts (0040): each fast path fills here and gives the same rows as the full query it stands in for.
-- Near: 200 displays on a grid, every third lit, so the nearest-first walk fills. Far: 2,000 high scores, so the
-- top-rated list holds a full 2,000 and only the near grid's best 150 make it. Streets: 60 glowing blocks on 28 names,
-- so the brightest 50 set a floor; Few: 55 blocks on 3 street names, so the floor's blocks name too few streets.
insert into auth.users (id) values ('c4600001-0000-4000-a000-000000000001');
insert into street_segments (id, name, city, geom)
  select 4600000 + k, case when k <= 60 then 'Glow ' || (k % 28) else 'Few ' || (k % 3) end, 'Shortcut',
         st_makeline(st_point(x, y, 4326), st_point(x + 0.0008, y, 4326))
  from generate_series(1, 115) k,
       lateral (select case when k <= 60 then -106.26 else -106.06 end + (k % 10) * 0.0021 as x,
                       case when k <= 60 then 46.26 else 46.06 end + (k / 10) * 0.0017 as y) p;
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status, is_demo,
                      last_lit_at, street_segment_id)
  select 'sc46-near-' || i, 'christmas'::season, season_year(), 'Near ' || i,
         st_point(-106.46 + (i % 20) * 0.0013 + i * 0.000003, 46.46 + (i / 20) * 0.0011, 4326)::geography,
         i || ' Near St', 'Shortcut', 'c4600001-0000-4000-a000-000000000001'::uuid, 'live'::display_status, true,
         case when i % 3 = 0 then now() - interval '1 hour' end, null::bigint
  from generate_series(0, 199) i
  union all
  select 'sc46-far-' || i, 'christmas', season_year(), 'Far ' || i,
         st_point(-105.46 + (i % 50) * 0.001, 46.46 + (i / 50) * 0.001, 4326)::geography,
         i || ' Far St', 'Shortcut', 'c4600001-0000-4000-a000-000000000001', 'live', true, null, null
  from generate_series(0, 1999) i
  union all
  select 'sc46-street-' || k || '-' || j, 'christmas', season_year(), 'Block ' || k || '-' || j,
         st_point(s.x + j * 0.0001, s.y, 4326)::geography,
         j || ' Block St', 'Shortcut', 'c4600001-0000-4000-a000-000000000001', 'live', true,
         case when j < k % 4 then now() - interval '1 hour' end, 4600000 + k
  from generate_series(1, 115) k,
       lateral (select st_x(st_startpoint(geom)) as x, st_y(st_startpoint(geom)) as y
                from street_segments where id = 4600000 + k) s,
       generate_series(0, 2 + k % 7) j;
insert into display_scores (display_id, score)
  select id, case when slug like 'sc46-far-%' then 1000 + split_part(slug, '-', 3)::int
                  when split_part(slug, '-', 3)::int < 150 then 5000 + split_part(slug, '-', 3)::int
                  else 0.5 + split_part(slug, '-', 3)::int * 0.001 end
  from displays where slug like 'sc46-near-%' or slug like 'sc46-far-%'
  on conflict (display_id) do update set score = excluded.score;
refresh materialized view hot_streets;

create function sc46_near(p_lit boolean, p_limit int, p_miles float8) returns uuid[] language sql as $$
  select array_agg(d.id order by st_distance(d.location, h.g), d.id)
  from (select st_point(-106.447, 46.4705, 4326)::geography as g) h
  cross join lateral (
    select x.id, x.location from displays x
    where x.status = 'live' and x.season = 'christmas' and x.confirmed_year >= season_year() - 1
      and st_dwithin(x.location, h.g, least(p_miles, 25) * 1609.344)
      and (not p_lit or x.last_lit_at > now() - interval '12 hours')
    order by st_distance(x.location, h.g), x.id limit p_limit) d $$;
create function sc46_got(p_lit boolean, p_limit int, p_miles float8, p_top boolean default false) returns uuid[]
language sql as $$
  select array_agg(n.id order by case when p_top then null else n.meters end, n.id)
  from nearby_displays(-106.447, 46.4705, p_miles, p_lit, p_limit, p_top => p_top) n $$;
create function sc46_top(p_limit int) returns uuid[] language sql as $$
  select array_agg(d.id order by d.id)
  from (select x.id from displays x
        left join display_scores s on s.display_id = x.id
        where x.status = 'live' and x.season = 'christmas' and x.confirmed_year >= season_year() - 1
          and st_dwithin(x.location, st_point(-106.447, 46.4705, 4326)::geography, 5 * 1609.344)
        order by coalesce(s.score, 0) desc, st_distance(x.location, st_point(-106.447, 46.4705, 4326)::geography), x.id
        limit p_limit) d $$;
create function sc46_streets(p_lng float8, p_lat float8) returns bigint[] language sql as $$
  select array_agg(b.id order by b.glow_score desc, b.meters, b.id)
  from (select * from (
          select distinct on (coalesce(h.name, h.id::text), h.city) h.id, h.glow_score,
                 st_distance(h.geom::geography, st_point(p_lng, p_lat, 4326)::geography) as meters
          from hot_streets h
          where h.season = 'christmas' and st_dwithin(h.geom::geography, st_point(p_lng, p_lat, 4326)::geography, 5 * 1609.344)
          order by coalesce(h.name, h.id::text), h.city, h.glow_score desc,
                   st_distance(h.geom::geography, st_point(p_lng, p_lat, 4326)::geography), h.id) s
        order by s.glow_score desc, s.meters, s.id limit 5) b $$;

select t('the nearest-first walk fills and gives the 20 nearest',
  (select count(*) from displays where slug like 'sc46-near-%') > 20 * 2 + 20
  and sc46_got(false, 20, 5) = sc46_near(false, 20, 5));
select t('the walk fills with lit only and gives the 20 nearest lit',
  sc46_got(true, 20, 5) = sc46_near(true, 20, 5) and cardinality(sc46_near(true, 20, 5)) = 20);
select t('the walk fills at the 50 limit and gives the 50 nearest',
  sc46_got(false, 50, 5) = sc46_near(false, 50, 5));
select t('the walk fills past a small radius and gives only the displays inside it',
  sc46_got(false, 20, 0.1) = sc46_near(false, 20, 0.1) and cardinality(sc46_near(false, 20, 0.1)) between 1 and 19);
select t('top rated holds a full 2,000 and gives the 20 best near',
  (select count(*) from display_scores) > 2000
  and sc46_got(false, 20, 5, true) = sc46_top(20)
  and (select bool_and(s.score >= 5000) from display_scores s where s.display_id = any(sc46_top(20))));
select t('the map''s top rated holds a full 2,000 and gives the 100 best in view',
  (select array_agg(b.id order by b.id) from displays_in_bbox(-106.47, 46.45, -106.43, 46.48, p_top => true) b)
  = (select array_agg(x.id order by x.id) from (
       select d.id from displays d left join display_scores s on s.display_id = d.id
       where d.status = 'live' and d.location && st_makeenvelope(-106.47, 46.45, -106.43, 46.48, 4326)::geography
       order by coalesce(s.score, 0) desc, d.id limit 100) x));
select t('the brightest blocks set a floor and give the 5 brightest streets',
  (select count(*) from hot_streets where name like 'Glow %') >= 50
  and (select array_agg(h.id order by h.glow_score desc, h.meters, h.id) from hot_streets_near(-106.25, 46.27) h)
      = sc46_streets(-106.25, 46.27));
select t('blocks on too few streets skip the floor and still give every street',
  (select count(*) from hot_streets where name like 'Few %') >= 50
  and (select array_agg(h.id order by h.glow_score desc, h.meters, h.id) from hot_streets_near(-106.05, 46.07) h)
      = sc46_streets(-106.05, 46.07)
  and cardinality(sc46_streets(-106.05, 46.07)) = 3);

drop function sc46_near(boolean, int, float8);
drop function sc46_got(boolean, int, float8, boolean);
drop function sc46_top(int);
drop function sc46_streets(float8, float8);
delete from displays where slug like 'sc46-%';
delete from street_segments where id between 4600001 and 4600115;
refresh materialized view hot_streets;
delete from auth.users where id = 'c4600001-0000-4000-a000-000000000001';
