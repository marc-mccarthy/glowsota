\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- A quiet spot far from the other tests' displays, each about 0.05 miles apart along one street.
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, owner_id,
                      status, tags, last_lit_at, created_at) values
  ('f-plain', 'christmas', extract(year from now()), 'Plain', st_point(-100.000, 40.0, 4326)::geography, '1 Filter St', 'Testville', '99999999-9999-9999-9999-999999999999', null, 'live', '{drive_by,free}', null, now() - interval '30 days'),
  ('f-music', 'christmas', extract(year from now()), 'Music', st_point(-100.001, 40.0, 4326)::geography, '2 Filter St', 'Testville', '99999999-9999-9999-9999-999999999999', null, 'live', '{drive_by,music_sync,free}', now() - interval '1 hour', now() - interval '30 days'),
  ('f-ticket', 'christmas', extract(year from now()), 'Ticketed Show', st_point(-100.002, 40.0, 4326)::geography, '3 Filter St', 'Testville', '99999999-9999-9999-9999-999999999999', null, 'live', '{walk_through,music_sync,ticketed}', null, now() - interval '30 days'),
  ('f-contest', 'christmas', extract(year from now()), 'Contest Entry', st_point(-100.003, 40.0, 4326)::geography, '4 Filter St', 'Testville', '99999999-9999-9999-9999-999999999999', '99999999-9999-9999-9999-999999999999', 'live', '{drive_by,free,contest}', null, now() - interval '30 days'),
  ('f-new', 'christmas', extract(year from now()), 'Brand New', st_point(-100.004, 40.0, 4326)::geography, '5 Filter St', 'Testville', '99999999-9999-9999-9999-999999999999', null, 'live', '{drive_by}', null, now() - interval '2 days'),
  ('f-photo', 'christmas', extract(year from now()), 'With Photo', st_point(-100.005, 40.0, 4326)::geography, '6 Filter St', 'Testville', '99999999-9999-9999-9999-999999999999', null, 'live', '{drive_by}', null, now() - interval '30 days'),
  ('f-spooky', 'halloween', extract(year from now()), 'Spooky', st_point(-100.006, 40.0, 4326)::geography, '7 Filter St', 'Testville', '99999999-9999-9999-9999-999999999999', null, 'live', '{walk_through,free}', now() - interval '1 hour', now() - interval '2 days'),
  ('f-pending', 'christmas', extract(year from now()), 'Waiting', st_point(-100.007, 40.0, 4326)::geography, '8 Filter St', 'Testville', '99999999-9999-9999-9999-999999999999', '99999999-9999-9999-9999-999999999999', 'pending', '{drive_by,music_sync,free,contest}', now(), now());
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select id, created_by, 'f/' || slug || '.jpg', 'f/' || slug || '-t.jpg', case when slug = 'f-photo' then 'approved' else 'pending' end::moderation_state
  from displays where slug in ('f-photo', 'f-plain');
update displays d set cover_photo_id = p.id from photos p where p.display_id = d.id and d.slug in ('f-photo', 'f-plain');
-- Scores as the 10-minute refresh would leave them.
insert into display_scores (display_id, score)
  select id, case slug when 'f-ticket' then 9 when 'f-new' then 7 when 'f-plain' then 5 when 'f-music' then 3 else 1 end
  from displays where slug like 'f-%' and status = 'live'
  on conflict (display_id) do update set score = excluded.score;

create function f_box(p_season season default 'christmas', p_tags text[] default '{}', p_lit_only boolean default false,
  p_photos boolean default false, p_new boolean default false, p_owner boolean default false, p_top boolean default false)
returns text[] language sql as $$
  select coalesce(array_agg(slug order by slug), '{}') from displays_in_bbox(-100.01, 39.99, -99.99, 40.01,
    p_season, null, p_tags, p_lit_only, p_photos, p_new, p_owner, p_top);
$$;
create function f_near(p_season season default 'christmas', p_tags text[] default '{}', p_lit_only boolean default false,
  p_photos boolean default false, p_new boolean default false, p_owner boolean default false, p_top boolean default false,
  p_limit int default 50)
returns text[] language sql as $$
  select coalesce(array_agg(slug order by meters), '{}') from nearby_displays(-100.0, 40.0, 1, p_lit_only, p_limit,
    p_season, p_tags, p_photos, p_new, p_owner, p_top);
$$;
grant execute on function f_box, f_near to anon;

set role anon;
select t('no filters: every live Christmas display in view, never pending ones or other seasons',
  f_box() = '{f-contest,f-music,f-new,f-photo,f-plain,f-ticket}');
select t('the old call with only a view still works', (select count(*) = 6 from displays_in_bbox(-100.01, 39.99, -99.99, 40.01)));
select t('a season shows only that season', f_box('halloween') = '{f-spooky}');
select t('a tag keeps displays that have it', f_box(p_tags => '{music_sync}') = '{f-music,f-ticket}');
select t('two tags keep displays that have both', f_box(p_tags => '{music_sync,free}') = '{f-music}');
select t('city contest is the contest tag', f_box(p_tags => '{contest}') = '{f-contest}');
select t('lit tonight keeps displays lit in the last 12 hours', f_box(p_lit_only => true) = '{f-music}');
select t('has photos needs an approved cover photo', f_box(p_photos => true) = '{f-photo}');
select t('newly added means posted in the last 7 days', f_box(p_new => true) = '{f-new}');
select t('owner-listed keeps displays an owner has listed', f_box(p_owner => true) = '{f-contest}');
select t('filters combine', f_box(p_tags => '{drive_by}', p_owner => true) = '{f-contest}' and
  f_box(p_tags => '{drive_by}', p_lit_only => true, p_photos => true) = '{}');
select t('top rated on the map lists the best first',
  (select array_agg(slug) = '{f-ticket,f-new,f-plain,f-music}'
   from (select slug from displays_in_bbox(-100.01, 39.99, -99.99, 40.01, p_top => true) limit 4) x));
select t('top rated near me keeps the best within the distance, nearest first',
  f_near(p_top => true, p_limit => 3) = '{f-plain,f-ticket,f-new}');
select t('without top rated the near list is the nearest',
  f_near(p_limit => 3) = '{f-plain,f-music,f-ticket}');
select t('the near list takes the same filters as the map',
  f_near(p_tags => '{music_sync}') = '{f-music,f-ticket}' and f_near(p_photos => true) = '{f-photo}' and
  f_near(p_new => true) = '{f-new}' and f_near(p_owner => true) = '{f-contest}' and
  f_near('halloween', p_lit_only => true) = '{f-spooky}' and f_near(p_tags => '{contest}') = '{f-contest}');
select t('a filter that matches nothing gives no rows', f_box(p_tags => '{no_such_tag}') = '{}');
reset role;

set role authenticated;
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333"}';
select t('signed-in people get the same filtered results', f_box(p_tags => '{music_sync}') = '{f-music,f-ticket}');
reset role;
reset request.jwt.claims;

set test.uid = '33333333-3333-3333-3333-333333333333';
set role authenticated;
select id from create_display('Contest Hopeful', null, -100.5, 40.0, '9 Filter St', 'Testville', null, '{drive_by,contest}') \gset
select t('a poster cannot mark their own display as a city contest entry',
  (select tags = '{drive_by}' from displays where id = :'id'));
reset role;
-- Still that person, as a function that skips row level security would run.
update displays set tags = '{free}' where slug = 'f-contest';
update displays set tags = '{free,contest}' where slug = 'f-plain';
select t('nor add or remove the tag through an update',
  (select tags = '{free,contest}' from displays where slug = 'f-contest') and
  (select tags = '{free}' from displays where slug = 'f-plain'));
set test.uid = '99999999-9999-9999-9999-999999999999';
update displays set tags = '{free,contest}' where slug = 'f-plain';
select t('a moderator can', (select tags = '{free,contest}' from displays where slug = 'f-plain'));
reset test.uid;
