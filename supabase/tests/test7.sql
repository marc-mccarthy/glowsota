\set ON_ERROR_STOP 1
-- Demo data, after scripts/seed-demo.mjs ran twice with --count :count (run.sh passes -v count=N).
set search_path = public, extensions;

select t('the same seed gives the same rows', (select demo_fingerprint() = f from demo_first));
select t('seeding again replaces the demo data instead of adding to it',
  (select count(*) = :count from displays where is_demo));
select t('200 demo accounts, each with a profile',
  (select count(*) = 200 from profiles where is_demo)
  and (select count(*) = 200 from auth.users where email like '%@demo.glowsota.invalid'));
select t('every demo display is live and has 1 or 2 approved demo photos',
  (select bool_and(status = 'live') from displays where is_demo)
  and (select bool_and(n between 1 and 2) from (select count(p.id) n from displays d left join photos p on p.display_id = d.id
                                               where d.is_demo group by d.id) x)
  and (select bool_and(moderation = 'approved' and path_full like 'demo/%' and path_thumb like 'demo/%')
       from photos p join displays d on d.id = p.display_id where d.is_demo));
select t('every cover is one of the display''s own photos',
  (select bool_and(p.display_id = d.id) from displays d join photos p on p.id = d.cover_photo_id where d.is_demo)
  and (select count(*) = 0 from displays where is_demo and cover_photo_id is null));
select t('demo content is written by demo accounts and sits only on demo displays and guide places',
  (select bool_and(pr.is_demo) from displays d join profiles pr on pr.id = d.created_by where d.is_demo)
  and (select count(*) = 0 from comments c join profiles pr on pr.id = c.user_id join displays d on d.id = c.display_id
       where pr.is_demo and not d.is_demo and d.source is null or d.is_demo and not pr.is_demo)
  and (select count(*) = 0 from likes l join profiles pr on pr.id = l.user_id join displays d on d.id = l.display_id
       where pr.is_demo and not d.is_demo and d.source is null or d.is_demo and not pr.is_demo)
  and (select count(*) = 0 from checkins c join profiles pr on pr.id = c.user_id join displays d on d.id = c.display_id
       where pr.is_demo and not d.is_demo and d.source is null or d.is_demo and not pr.is_demo)
  and (select count(*) = 0 from photos p join profiles pr on pr.id = p.user_id join displays d on d.id = p.display_id
       where pr.is_demo and not d.is_demo and d.source is null));
select t('guide places get demo stars, comments, check-ins and photos, with counts that match the rows',
  (select count(distinct l.display_id) > 0 from likes l join displays d on d.id = l.display_id where d.source is not null)
  and (select count(distinct c.display_id) > 0 from comments c join displays d on d.id = c.display_id where d.source is not null)
  and (select count(distinct c.display_id) > 0 from checkins c join displays d on d.id = c.display_id where d.source is not null)
  and (select count(distinct p.display_id) > 0 from photos p join displays d on d.id = p.display_id where d.source is not null)
  and (select count(*) = 0 from displays d where d.source is not null and (
     d.like_count <> (select count(*) from likes l where l.display_id = d.id)
     or d.comment_count <> (select count(*) from comments c where c.display_id = d.id)
     or d.last_lit_at is distinct from (select max(created_at) from checkins k where k.display_id = d.id and k.state = 'lit'))));
select t('no two displays of a season within 25 m (the duplicate rule)',
  (select count(*) = 0 from displays a join displays b
     on a.id <> b.id and a.season = b.season and st_dwithin(a.location, b.location, 25)
   where a.is_demo and b.status in ('pending', 'live')));
select t('no demo display within 30 m of an opted-out home',
  (select count(*) = 0 from displays d join location_optouts o on st_dwithin(o.location, d.location, 30) where d.is_demo));
select t('at most 5 new displays per account per day',
  (select coalesce(max(n), 0) <= 5 from (
     select count(*) n from displays a join displays b on b.created_by = a.created_by
       and b.created_at >= a.created_at and b.created_at < a.created_at + interval '1 day'
     where a.is_demo group by a.id) x));
select t('at most 30 comments per account per hour',
  (select coalesce(max(n), 0) <= 30 from (
     select count(*) n from comments a join comments b on b.user_id = a.user_id
       and b.created_at >= a.created_at and b.created_at < a.created_at + interval '1 hour'
     join profiles pr on pr.id = a.user_id where pr.is_demo group by a.id) x));
select t('one check-in per person per display every 6 hours, never before the display was posted',
  (select count(*) = 0 from checkins a join checkins b on a.display_id = b.display_id and a.user_id = b.user_id
     and a.id < b.id and abs(extract(epoch from a.created_at - b.created_at)) < 6 * 3600
   join displays d on d.id = a.display_id where d.is_demo)
  and (select count(*) = 0 from checkins c join displays d on d.id = c.display_id
       where d.is_demo and c.created_at < d.created_at));
select t('a display shows dark only after a trusted person or its owner said so',
  (select bool_and(exists (select 1 from checkins c join profiles pr on pr.id = c.user_id
                           where c.display_id = d.id and c.state = 'dark' and c.created_at = d.last_dark_at
                             and (pr.trust_level >= 1 or c.user_id = d.owner_id)))
   from displays d where d.is_demo and d.last_dark_at is not null));
select t('star and comment counts match the rows',
  (select count(*) = 0 from displays d where d.is_demo and (
     d.like_count <> (select count(*) from likes l where l.display_id = d.id)
     or d.comment_count <> (select count(*) from comments c where c.display_id = d.id))));
select t('nobody stars their own display', (select count(*) = 0 from likes l join displays d on d.id = l.display_id
  where d.is_demo and l.user_id = d.created_by));
select t('the latest lit check-in sets last_lit_at',
  (select count(*) = 0 from displays d where d.is_demo and d.last_lit_at is distinct from
     (select max(c.created_at) from checkins c where c.display_id = d.id and c.state = 'lit')));
select t('with address points loaded, demo displays sit exactly on real addresses',
  (select count(*) > 0 from displays where is_demo and address_source = 'metrogis')
  and (select bool_and(exists (select 1 from address_points a where a.full_address = d.address
                                and st_distance(a.geom, d.location) < 0.5))
       from displays d where d.is_demo and d.address_source = 'metrogis'));
select t('demo accounts get the auth columns Supabase Auth needs filled in, and nobody else is touched',
  (select bool_and(aud = 'authenticated' and confirmation_token = '' and raw_app_meta_data ->> 'provider' = 'email')
   from auth.users where email like '%@demo.glowsota.invalid')
  and (select bool_and(aud is null and confirmation_token is null) from auth.users
       where email is null or email not like '%@demo.glowsota.invalid'));
select t('the star and comment triggers are back on',
  (select bool_and(tgenabled = 'O') from pg_trigger
   where tgname in ('likes_count', 'comments_count', 'comments_limit')));

set role anon; set test.uid = '';
create temp table pins as select * from displays_in_bbox(-94.1, 44.4, -92.5, 45.5);
select t('signed-out visitors see demo pins with demo photos on the map',
  (select count(*) >= 900 and bool_and(thumb like 'demo/%') from pins where id in (select id from displays where is_demo)));
select t('the map shows lit, dark and unknown pins',
  (select count(distinct lit_state) = 3 from pins));
select t('a demo display page shows its photos and comments and says it is a demo',
  (select jsonb_array_length(x -> 'photos') >= 1 and (x ->> 'comment_count')::int = jsonb_array_length(x -> 'comments')
          and (x -> 'is_demo')::boolean
   from (select display_detail(slug) x from displays where is_demo and comment_count > 0 order by slug limit 1) y));
select t('a real display page says it is not a demo',
  (select not (display_detail(slug) -> 'is_demo')::boolean from displays where not is_demo and status = 'live' limit 1));
reset role;

set role authenticated; set test.uid = '99999999-9999-9999-9999-999999999999';
begin;
select t('rejecting a demo photo never returns the shared demo/ file for deletion',
  (select admin_set_photo((select p.id from photos p join displays d on d.id = p.display_id where d.is_demo order by p.id limit 1),
                          'rejected') = '{}'));
select t('removing a demo display never returns the shared demo/ files for deletion',
  (select admin_set_display((select id from displays where is_demo order by id limit 1), 'removed') = '{}'));
rollback;
reset role;
select t('about one demo tour per 50 demo displays, each by a demo account, marked demo',
  (select count(*) between 1 and (:count / 50) from tours where is_demo)
  and (select bool_and(p.is_demo) from tours t join profiles p on p.id = t.created_by where t.is_demo));
select t('every demo tour has 3 to 7 live demo displays and starts at its first one',
  (select bool_and(jsonb_array_length(stops) between 3 and 7) from tours where is_demo)
  and (select count(*) = 0 from tours t cross join jsonb_array_elements(t.stops) e
       left join displays d on d.id::text = e ->> 'id' and d.status = 'live' and d.is_demo
       where t.is_demo and d.id is null)
  and (select bool_and(st_dwithin(t.start, d.location, 1)) from tours t join displays d on d.id::text = t.stops -> 0 ->> 'id' where t.is_demo));
select t('demo tour stars come from demo accounts, and the counts match the rows',
  (select count(*) > 0 from tour_stars s join tours t on t.id = s.tour_id where t.is_demo)
  and (select count(*) = 0 from tours t where t.is_demo and t.star_count <> (select count(*) from tour_stars s where s.tour_id = t.id)));
