\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Near me (0055): runs as security definer over shown_displays, so its filters use the indexes, and still shows only
-- what the caller may see. A lists their own home, posts a place they saw (both with A's cover photo), a live place
-- whose cover photo is still held, and a pending post; V blocked A.
insert into auth.users (id) values
  ('c4800001-0000-4000-a000-000000000001'), ('c4800002-0000-4000-a000-000000000002');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, self_listed, status, tags) values
  ('sc48-home', 'christmas', season_year(), 'Nearglow House', st_point(-104.3000, 42.3000, 4326)::geography, '1 Ng St', 'Nearglow, WI',
   'c4800001-0000-4000-a000-000000000001', true, 'live', '{drive-by}'),
  ('sc48-place', 'christmas', season_year(), 'Nearglow Park', st_point(-104.3010, 42.3000, 4326)::geography, '2 Ng St', 'Nearglow, WI',
   'c4800001-0000-4000-a000-000000000001', false, 'live', '{drive-by}'),
  ('sc48-held', 'christmas', season_year(), 'Nearglow Held', st_point(-104.3015, 42.3000, 4326)::geography, '4 Ng St', 'Nearglow, WI',
   'c4800001-0000-4000-a000-000000000001', false, 'live', '{drive-by}'),
  ('sc48-wait', 'christmas', season_year(), 'Nearglow Wait', st_point(-104.3020, 42.3000, 4326)::geography, '3 Ng St', 'Nearglow, WI',
   'c4800001-0000-4000-a000-000000000001', false, 'pending', '{drive-by}');
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select id, 'c4800001-0000-4000-a000-000000000001', slug || '/full.jpg', slug || '/thumb.jpg',
         case when slug = 'sc48-held' then 'pending' else 'approved' end::moderation_state
  from displays where slug like 'sc48-%';
update displays d set cover_photo_id = p.id from photos p where p.display_id = d.id and d.slug like 'sc48-%';
insert into user_blocks (blocker_id, blocked_id) values
  ('c4800002-0000-4000-a000-000000000002', 'c4800001-0000-4000-a000-000000000001');

create function sc48_near() returns text language sql as $$
  select concat_ws(' | ',
    (select string_agg(title || ':' || coalesce(thumb, '-'), ',' order by title) from nearby_displays(-104.30, 42.30, 1)),
    (select string_agg(title, ',' order by title)
     from nearby_displays(-104.30, 42.30, 1, p_tags => '{drive-by}', p_photos => true, p_top => true))) $$;
grant execute on function sc48_near() to anon, authenticated;

select t('near me runs as security definer, so row security keeps no filter off its index',
  (select prosecdef from pg_proc where oid = 'nearby_displays'::regproc));

set role anon;
select t('a visitor sees live displays near them with approved cover photos only, never a pending display',
  sc48_near() = 'Nearglow Held:-,Nearglow House:sc48-home/thumb.jpg,Nearglow Park:sc48-place/thumb.jpg | Nearglow House,Nearglow Park');
reset role;

set role authenticated;
set test.uid = 'c4800002-0000-4000-a000-000000000002';
select t('someone who blocked a home''s owner still sees the home near them, but not the owner''s other post',
  sc48_near() = 'Nearglow House:sc48-home/thumb.jpg | Nearglow House');
reset role;

drop function sc48_near();
delete from user_blocks where blocker_id = 'c4800002-0000-4000-a000-000000000002';
update displays set cover_photo_id = null where slug like 'sc48-%';
delete from photos where display_id in (select id from displays where slug like 'sc48-%');
delete from displays where slug like 'sc48-%';
delete from auth.users where id in ('c4800001-0000-4000-a000-000000000001', 'c4800002-0000-4000-a000-000000000002');
