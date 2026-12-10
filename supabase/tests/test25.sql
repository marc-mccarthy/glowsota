\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Account deletion fixes. A owns 300 displays with photos, comments, owner replies, stars and check-ins, among
-- 20,000 other displays and comments from B, and C's turned-down claims sit on every display. The brief's bound
-- is 3 seconds; the test holds it to 0.5, because without the 0033 indexes this took 1.7 to 6 seconds, and
-- without the 0034 claims index 1.1, against 0.04 with them. A comments on B's place, B (its owner) replies,
-- and C reports the reply.
create function error_of(sql text) returns text language plpgsql as $$
begin execute sql; return null; exception when others then return sqlerrm; end $$;
grant execute on function error_of(text) to authenticated;

insert into auth.users (id) values
  ('c2500001-0000-4000-a000-000000000001'), ('c2500002-0000-4000-a000-000000000002'),
  ('c2500003-0000-4000-a000-000000000003');
alter table comments disable trigger comments_limit;
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, owner_id, status)
select 'gone25-' || g, 'christmas', season_year(), 'A ' || g, st_point(-95.0 + g * 0.0001, 45.0, 4326)::geography,
  g || ' Fast St', 'Fastville', '56002', 'pin', '{}', 'c2500001-0000-4000-a000-000000000001',
  'c2500001-0000-4000-a000-000000000001', 'live'
from generate_series(1, 300) g;
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, status)
select 'keep25-' || g, 'christmas', season_year(), 'B ' || g, st_point(-96.0 + g * 0.00001, 46.0, 4326)::geography,
  g || ' Slow St', 'Keepville', '56003', 'pin', '{}', 'c2500002-0000-4000-a000-000000000002', 'live'
from generate_series(1, 20000) g;
update displays set owner_id = created_by where slug = 'keep25-1';
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
select d.id, d.created_by, d.id || '/k/' || g || '.jpg', d.id || '/k/' || g || '_t.jpg', 'approved'
from displays d, generate_series(1, 2) g where d.slug like 'gone25-%';
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
select id, 'c2500002-0000-4000-a000-000000000002', id || '/j/b25.jpg', id || '/j/b25_t.jpg', 'approved'
from displays where slug = 'gone25-1';
update displays d set cover_photo_id = (select p.id from photos p where p.display_id = d.id limit 1) where d.slug like 'gone25-%';
insert into comments (display_id, user_id, body)
select d.id, 'c2500002-0000-4000-a000-000000000002', 'nice ' || g from displays d, generate_series(1, 3) g where d.slug like 'gone25-%';
insert into comments (display_id, user_id, body, reply_to)
select c.display_id, 'c2500001-0000-4000-a000-000000000001', 'thanks', c.id
from comments c join displays d on d.id = c.display_id where d.slug like 'gone25-%';
insert into comments (display_id, user_id, body)
select d.id, 'c2500002-0000-4000-a000-000000000002', 'mine' from displays d where d.slug like 'keep25-%';
insert into comments (display_id, user_id, body)
select id, 'c2500001-0000-4000-a000-000000000001', 'A on B place' from displays where slug = 'keep25-1';
insert into comments (display_id, user_id, body, reply_to)
select c.display_id, 'c2500002-0000-4000-a000-000000000002', 'B replies to A', c.id from comments c where c.body = 'A on B place';
alter table comments enable trigger comments_limit;
insert into likes (display_id, user_id)
select id, 'c2500002-0000-4000-a000-000000000002' from displays where slug like 'gone25-%';
insert into checkins (display_id, user_id, state)
select id, 'c2500002-0000-4000-a000-000000000002', 'lit' from displays where slug like 'gone25-%';
insert into reports (reporter_id, target_type, target_id, reason)
select 'c2500003-0000-4000-a000-000000000003', 'comment', id::text, 'offensive' from comments where body = 'B replies to A';
insert into owner_claims (display_id, user_id, status)
select d.id, 'c2500003-0000-4000-a000-000000000003', 'rejected' from displays d, generate_series(1, 6) g
where d.slug like 'keep25-%' or d.slug like 'gone25-%';

select t('the previous release''s call without arguments stays beside the new one, for signed-in callers',
  has_function_privilege('authenticated', 'delete_my_account()', 'execute')
  and has_function_privilege('authenticated', 'delete_my_account(boolean)', 'execute'));

set role authenticated;
set test.uid = 'c2500001-0000-4000-a000-000000000001';
select t('the check finds nothing wrong and says so with its known error',
  error_of($$ select delete_my_account(true) $$) = 'account check passed');
reset role;
set role authenticated;
select t('a check sent as null is still only a check',
  error_of($$ select delete_my_account(null) $$) = 'account check passed');
reset role;
select t('the check leaves the account and everything it posted in place',
  exists (select 1 from auth.users where id = 'c2500001-0000-4000-a000-000000000001')
  and (select count(*) = 300 from displays where created_by = 'c2500001-0000-4000-a000-000000000001')
  and (select count(*) = 600 from photos where user_id = 'c2500001-0000-4000-a000-000000000001')
  and exists (select 1 from reports where reporter_id = 'c2500003-0000-4000-a000-000000000003')
  and not exists (select 1 from file_trash where path like '%/j/b25%'));

set role authenticated;
select set_config('test.t0', clock_timestamp()::text, false);
select delete_my_account(false);
select t('an account with 300 displays, their photos and comments deletes in under half a second',
  clock_timestamp() - current_setting('test.t0')::timestamptz < interval '0.5 seconds');
reset role;
select t('B''s photo on A''s display waits in the trash',
  (select count(*) = 2 from file_trash where path like '%/j/b25%'));
select t('the account and its 300 displays are gone',
  not exists (select 1 from auth.users where id = 'c2500001-0000-4000-a000-000000000001')
  and not exists (select 1 from displays where slug like 'gone25-%'));
select t('the owner''s reply to A''s comment goes, and so do reports on it',
  not exists (select 1 from comments where body = 'B replies to A')
  and not exists (select 1 from reports where reporter_id = 'c2500003-0000-4000-a000-000000000003'));
select t('B''s displays and comments stay',
  (select count(*) = 20000 from displays where slug like 'keep25-%')
  and (select count(*) = 20000 from comments where body = 'mine'));

delete from file_trash where path like '%/j/b25%';
delete from owner_claims where user_id = 'c2500003-0000-4000-a000-000000000003';
delete from displays where slug like 'keep25-%';
delete from auth.users where id::text like 'c25000%';
drop function error_of(text);
