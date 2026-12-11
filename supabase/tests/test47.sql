\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Scale (0040): a home stays on the map for someone who blocked its owner, with the owner's cover photo, since hiding
-- it would tell them whose home it is. A lists their own home and posts a place they saw, each with A's cover photo;
-- V blocked A.
insert into auth.users (id) values
  ('c4700001-0000-4000-a000-000000000001'), ('c4700002-0000-4000-a000-000000000002');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, self_listed, status) values
  ('sc47-home', 'christmas', season_year(), 'Homeglow House', st_point(-103.3000, 41.3000, 4326)::geography, '1 Hg St', 'Homeglow, WI',
   'c4700001-0000-4000-a000-000000000001', true, 'live'),
  ('sc47-place', 'christmas', season_year(), 'Homeglow Park', st_point(-103.3010, 41.3000, 4326)::geography, '2 Hg St', 'Homeglow, WI',
   'c4700001-0000-4000-a000-000000000001', false, 'live');
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select id, 'c4700001-0000-4000-a000-000000000001', slug || '/full.jpg', slug || '/thumb.jpg', 'approved'
  from displays where slug like 'sc47-%';
update displays d set cover_photo_id = p.id from photos p where p.display_id = d.id and d.slug like 'sc47-%';
insert into user_blocks (blocker_id, blocked_id) values
  ('c4700002-0000-4000-a000-000000000002', 'c4700001-0000-4000-a000-000000000001');

create function sc47_seen() returns text language sql as $$
  select concat_ws(' | ',
    (select string_agg(title || ':' || coalesce(thumb, '-'), ',' order by title)
     from displays_in_bbox(-103.31, 41.29, -103.29, 41.31, p_year => season_year())),
    (select coalesce(sum(n), 0)::text from display_heat(-103.31, 41.29, -103.29, 41.31, 0.0005, p_photos => true)),
    (select string_agg(title, ',' order by title) from search_displays('homeglow')),
    (select (p ->> 'display_count') || ':' || (select string_agg((x ->> 'title') || ':' || coalesce(x ->> 'thumb', '-'), ','
                                                order by x ->> 'title') from jsonb_array_elements(p -> 'top') x)
     from city_page('WI', 'Homeglow') p)) $$;
grant execute on function sc47_seen() to authenticated;

set role authenticated;
set test.uid = 'c4700002-0000-4000-a000-000000000002';
select t('someone who blocked a home''s owner still sees the home and its cover photo, but not the owner''s other post',
  sc47_seen() = 'Homeglow House:sc47-home/thumb.jpg | 1 | Homeglow House | 1:Homeglow House:sc47-home/thumb.jpg');
reset role;

drop function sc47_seen();
delete from user_blocks where blocker_id = 'c4700002-0000-4000-a000-000000000002';
update displays set cover_photo_id = null where slug like 'sc47-%';
delete from photos where display_id in (select id from displays where slug like 'sc47-%');
delete from displays where slug like 'sc47-%';
delete from auth.users where id in ('c4700001-0000-4000-a000-000000000001', 'c4700002-0000-4000-a000-000000000002');
