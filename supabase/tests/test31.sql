\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Scale (0040): the map, heat, search and city reads run as security definer over shown_displays.
-- A posts a display with a photo; C posts one whose cover photo A took; V blocked A.
insert into auth.users (id) values
  ('c3100001-0000-4000-a000-000000000001'), ('c3100002-0000-4000-a000-000000000002'),
  ('c3100003-0000-4000-a000-000000000003');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('sc-a', 'christmas', season_year(), 'Scaleglow North', st_point(-102.3000, 40.3000, 4326)::geography, '1 Sc St', 'Scaleton, WI',
   'c3100001-0000-4000-a000-000000000001', 'live'),
  ('sc-c', 'christmas', season_year(), 'Scaleglow South', st_point(-102.3010, 40.3000, 4326)::geography, '2 Sc St', 'Scaleton, WI',
   'c3100003-0000-4000-a000-000000000003', 'live'),
  ('sc-pending', 'christmas', season_year(), 'Scaleglow Pending', st_point(-102.3020, 40.3000, 4326)::geography, '3 Sc St', 'Scaleton, WI',
   'c3100003-0000-4000-a000-000000000003', 'pending');
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select id, 'c3100001-0000-4000-a000-000000000001', slug || '/full.jpg', slug || '/thumb.jpg', 'approved'
  from displays where slug in ('sc-a', 'sc-c');
update displays d set cover_photo_id = p.id from photos p where p.display_id = d.id and d.slug in ('sc-a', 'sc-c');
insert into user_blocks (blocker_id, blocked_id) values
  ('c3100002-0000-4000-a000-000000000002', 'c3100001-0000-4000-a000-000000000001');

create function sc_seen() returns text language sql as $$
  select concat_ws(' | ',
    (select string_agg(title || ':' || coalesce(thumb, '-'), ',' order by title)
     from displays_in_bbox(-102.31, 40.29, -102.29, 40.31, p_year => season_year())),
    (select coalesce(sum(n), 0)::text from display_heat(-102.31, 40.29, -102.29, 40.31, 0.0005)),
    (select coalesce(sum(n), 0)::text from display_heat(-102.31, 40.29, -102.29, 40.31, 0.0005, p_photos => true)),
    (select string_agg(title, ',' order by title) from search_displays('scaleglow')),
    (select (p ->> 'display_count') || ':' || (select string_agg((x ->> 'title') || ':' || coalesce(x ->> 'thumb', '-'), ','
                                                order by x ->> 'title') from jsonb_array_elements(p -> 'top') x)
     from city_page('WI', 'Scaleton') p)) $$;
grant execute on function sc_seen() to anon, authenticated;

set role anon;
set test.uid = '';
select t('a visitor sees both live displays and their photos on the map, heat, search and city page',
  sc_seen() = 'Scaleglow North:sc-a/thumb.jpg,Scaleglow South:sc-c/thumb.jpg | 2 | 2 | Scaleglow North,Scaleglow South'
              || ' | 2:Scaleglow North:sc-a/thumb.jpg,Scaleglow South:sc-c/thumb.jpg');
select t('the view behind them is not readable through the API',
  denied_as('select * from shown_displays', 'permission denied for view shown_displays'));
reset role;

set role authenticated;
set test.uid = 'c3100002-0000-4000-a000-000000000002';
select t('someone who blocked A sees neither A''s display nor A''s photo anywhere',
  sc_seen() = 'Scaleglow South:- | 1 | 0 | Scaleglow South | 1:Scaleglow South:-');
select t('the view is not readable by a signed-in person either',
  denied_as('select * from shown_displays', 'permission denied for view shown_displays'));
reset role;

set role authenticated;
set test.uid = 'c3100003-0000-4000-a000-000000000003';
select t('a poster''s own pending display stays off the map, heat, search and city page',
  sc_seen() = 'Scaleglow North:sc-a/thumb.jpg,Scaleglow South:sc-c/thumb.jpg | 2 | 2 | Scaleglow North,Scaleglow South'
              || ' | 2:Scaleglow North:sc-a/thumb.jpg,Scaleglow South:sc-c/thumb.jpg');
reset role;

select t('the scores are the same in float8 as the numeric sum they replace',
  (select bool_and(abs(c.score - o.score) < 1e-9) and bool_or(o.score > 0)
   from compute_display_scores(now()) c
   join (select d.id,
                coalesce((select sum(power(0.5, extract(epoch from now() - l.created_at) / 86400 / 60))
                          from likes l where l.display_id = d.id and l.created_at <= now()), 0)::float8 as score
         from displays d where d.status = 'live'
           and not exists (select 1 from checkins ch where ch.display_id = d.id)
           and not exists (select 1 from photos p where p.display_id = d.id and p.moderation = 'approved')) o
     on o.id = c.display_id));
