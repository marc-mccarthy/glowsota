\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Moderation: blocked words hold text for review, the AI screen queues and holds flagged posts, moderators edit
-- the words and ban the person behind a queue item, reports on photos and comments reach the queue with their
-- target, and add_photo locks before counting. M moderates, P is trusted, Q is new, D is a demo account.
-- pg_net and Vault exist only on Supabase; these stand-ins record what would be sent, each with its own id.
create schema net;
create sequence net.ids;
create table net.sent (url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net.sent values (url, body, headers); select nextval('net.ids') $$;
create table net._http_response (id bigint, status_code int, content text);
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
-- Earlier test files queued their own rows.
delete from screenings;

insert into auth.users (id) values
  ('c2800001-0000-4000-a000-000000000001'), ('c2800002-0000-4000-a000-000000000002'),
  ('c2800003-0000-4000-a000-000000000003'), ('c2800004-0000-4000-a000-000000000004');
update profiles set trust_level = 2 where id = 'c2800001-0000-4000-a000-000000000001';
update profiles set trust_level = 1 where id = 'c2800002-0000-4000-a000-000000000002';
update profiles set is_demo = true where id = 'c2800004-0000-4000-a000-000000000004';

select t('a listed word is held', held_text('Big CASINO night'));
select t('a link is held', held_text('see https://x.co') and held_text('www.lights.biz'));
select t('a word inside another word is not held', not held_text('Scasinos and occasional cryptography'));
select t('plain text and no text are not held', not held_text('Lovely lights on Elm') and not held_text(null));

set role authenticated;
set test.uid = 'c2800002-0000-4000-a000-000000000002';
create temp table r28 as
  select 'clean' as k, * from create_display('Elm lights', 'Merry', -97.50, 47.50, '1 Elm St', 'Fargoville', '58102')
  union all
  select 'spam', * from create_display('Free money', 'Click here for www.win.biz', -97.52, 47.52, '9 Elm St', 'Fargoville', '58102');
select t('a trusted poster''s clean display goes live', (select status = 'live' from r28 where k = 'clean'));
select t('a trusted poster''s display with held text waits for review', (select status = 'pending' from r28 where k = 'spam'));
select t('anyone is refused the blocked words', fails('select * from blocked_words'));
select t('a non-moderator is refused the word list', fails('select admin_words()') and fails($$ select admin_set_word('lights', true) $$));
select t('a non-moderator is refused the screen', fails('select screen_posts()') and fails($$ select screen_apply('comment', gen_random_uuid(), '{}') $$));
insert into comments (display_id, user_id, body)
  select id, auth.uid(), 'Buy followers now' from r28 where k = 'clean'
  union all select id, auth.uid(), 'So pretty' from r28 where k = 'clean';
reset role;
select t('a comment with held text waits, a clean one is live',
  (select array_agg(status order by body) from comments where user_id = 'c2800002-0000-4000-a000-000000000002')
  = array['pending', 'approved']::moderation_state[]);
set role authenticated;
set test.uid = 'c2800003-0000-4000-a000-000000000003';
select t('another person does not see a held comment',
  not exists (select 1 from comments where body = 'Buy followers now') and exists (select 1 from comments where body = 'So pretty'));
reset role;

-- Moderators edit the list.
set role authenticated;
set test.uid = 'c2800001-0000-4000-a000-000000000001';
select admin_set_word('  Grinch Deals ', true);
select t('a moderator adds a word', 'grinch deals' in (select admin_words()));
select admin_set_word('grinch deals', false);
select t('a moderator removes a word', 'grinch deals' not in (select admin_words()));
reset role;

-- The screen: every user's new post is queued, demo and imported rows are not.
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, status, is_demo)
values ('demo28', 'christmas', season_year(), 'Demo', st_point(-97.6, 47.6, 4326)::geography, '2 Elm St', 'Fargoville', '58102', 'pin', '{}', 'c2800004-0000-4000-a000-000000000004', 'live', true);
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, status, source, source_id)
values ('guide28', 'christmas', season_year(), 'Guide', st_point(-97.7, 47.7, 4326)::geography, '3 Elm St', 'Fargoville', '58102', 'pin', '{}', 'c2800004-0000-4000-a000-000000000004', 'live', 'givemethemike', 'g28');
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
select id, 'c2800002-0000-4000-a000-000000000002'::uuid, id || '/f/a.jpg', id || '/f/a_t.jpg', 'approved'::moderation_state from r28 where k = 'clean'
union all
select id, 'c2800004-0000-4000-a000-000000000004', 'demo/a.jpg', 'demo/a_t.jpg', 'approved' from displays where slug = 'demo28';
insert into comments (display_id, user_id, body) select id, 'c2800004-0000-4000-a000-000000000004', 'Demo note' from displays where slug = 'demo28';
select t('the user''s displays, photo and comments are queued; demo and imported rows are not',
  (select array_agg(kind order by kind) from screenings) = array['comment', 'comment', 'display', 'display', 'photo']);

select t('with no key the screen sends nothing', screen_posts() = 0 and not exists (select 1 from net.sent));
insert into vault.decrypted_secrets values ('project_url', 'https://p.example'), ('moderation_key', 'sk-test');
select t('with a key each queued post is sent once', screen_posts() = 5 and screen_posts() = 0);
select t('the request names the model and the key, and a photo goes as its public thumb',
  (select bool_and(url = 'https://api.openai.com/v1/moderations' and headers ->> 'Authorization' = 'Bearer sk-test'
                   and body ->> 'model' = 'omni-moderation-latest') from net.sent)
  and exists (select 1 from net.sent where body -> 'input' -> 0 -> 'image_url' ->> 'url'
                like 'https://p.example/storage/v1/object/public/photos/%/f/a_t.jpg'));

-- The answers: the clean display, its photo and its clean comment are flagged; the spam display's answer failed.
insert into net._http_response
select s.request_id, case when s.target_id = (select id from r28 where k = 'spam') then 500 else 200 end,
       '{"results":[{"flagged":true}]}'
from screenings s
where s.kind <> 'comment' or s.target_id = (select id from comments where body = 'So pretty');
select screen_posts();
select t('a flagged display, photo and comment are held for review',
  (select status = 'pending' from displays where id = (select id from r28 where k = 'clean'))
  and (select moderation = 'pending' from photos where path_thumb like '%/f/a_t.jpg')
  and (select status = 'pending' from comments where body = 'So pretty'));
select t('answered posts leave the queue, the unanswered one stays',
  (select array_agg(kind) from screenings) = array['comment']);
select t('an unflagged answer holds nothing', not screen_apply('display', (select id from displays where slug = 'demo28'),
  '{"results":[{"flagged":false}]}') and (select status = 'live' from displays where slug = 'demo28'));
insert into screenings (kind, target_id, request_id) values ('comment', gen_random_uuid(), 9999);
insert into net._http_response values (9999, 200, '<html>busy</html>');
select t('an answer that is not JSON does not stop the job', screen_posts() = 0);
select t('and that answer leaves the queue', not exists (select 1 from screenings where request_id = 9999));

-- A flagged photo on a display waiting for review stays held when the display is approved, and the queue says why.
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
select id, 'c2800002-0000-4000-a000-000000000002'::uuid, id || '/f/x.jpg', id || '/f/x_t.jpg', 'pending'::moderation_state from r28 where k = 'spam'
union all
select id, 'c2800002-0000-4000-a000-000000000002'::uuid, id || '/f/y.jpg', id || '/f/y_t.jpg', 'pending'::moderation_state from r28 where k = 'spam';
select screen_apply('photo', (select id from photos where path_thumb like '%/f/x_t.jpg'), '{"results":[{"flagged":true}]}');
select id as x28 from photos where path_thumb like '%/f/x_t.jpg' \gset
set role authenticated;
set test.uid = 'c2800003-0000-4000-a000-000000000003';
select report('photo', :'x28', 'offensive');
set test.uid = 'c2800001-0000-4000-a000-000000000001';
select admin_set_display((select id from r28 where k = 'spam'), 'live');
reset role;
select t('approving a display approves its photos except a flagged one',
  (select array_agg(moderation order by path_thumb) from photos where path_thumb like '%/f/x_t.jpg' or path_thumb like '%/f/y_t.jpg')
  = array['pending', 'approved']::moderation_state[]);
set role authenticated;
select t('the queue lists the flagged photo and says the screen flagged it', exists (select 1 from admin_queue()
  where kind = 'photo' and thumb like '%/f/x_t.jpg' and detail like '%Flagged by the screen'));
select admin_set_photo((select id from photos where path_thumb like '%/f/x_t.jpg'), 'rejected');
reset role;
select t('rejecting a photo resolves its reports',
  not exists (select 1 from reports where resolved_at is null and target_id = (select id::text from photos where path_thumb like '%/f/x_t.jpg')));

-- Reports on a photo and a comment reach the queue with their target and display.
update photos set moderation = 'approved' where path_thumb like '%/f/a_t.jpg';
update comments set status = 'approved' where user_id = 'c2800002-0000-4000-a000-000000000002';
update displays set status = 'live' where created_by = 'c2800002-0000-4000-a000-000000000002';
update displays set cover_photo_id = (select id from photos where path_thumb like '%/f/a_t.jpg') where id = (select id from r28 where k = 'clean');
-- P also posted a home its owner Q has since claimed, and a home whose owner asked for it to be removed.
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, owner_id, status)
values ('claimed28', 'christmas', season_year(), 'Claimed', st_point(-97.8, 47.8, 4326)::geography, '4 Elm St', 'Fargoville', '58102', 'pin', '{}', 'c2800002-0000-4000-a000-000000000002', 'c2800003-0000-4000-a000-000000000003', 'live'),
       ('home28', 'christmas', season_year(), 'Home', st_point(-97.9, 47.9, 4326)::geography, '5 Elm St', 'Fargoville', '58102', 'pin', '{}', 'c2800002-0000-4000-a000-000000000002', null, 'live');
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
select id, 'c2800002-0000-4000-a000-000000000002'::uuid, 'demo/p.jpg', 'demo/p_t.jpg', 'approved'::moderation_state from displays where slug = 'home28';
set role authenticated;
set test.uid = 'c2800003-0000-4000-a000-000000000003';
select report('photo', (select id::text from photos where path_thumb like '%/f/a_t.jpg'), 'offensive');
select report('comment', (select id::text from comments where body = 'So pretty'), 'spam');
select report('display', (select id::text from displays where slug = 'home28'), 'my_home_remove');
select t('a non-moderator is refused the queue, comment decisions and bans',
  fails('select * from admin_queue()') and fails($$ select admin_set_comment(gen_random_uuid(), 'rejected') $$)
  and fails($$ select admin_ban('user', 'c2800002-0000-4000-a000-000000000002') $$));
reset role;
update comments set status = 'pending' where body = 'Buy followers now';
set role authenticated;
set test.uid = 'c2800001-0000-4000-a000-000000000001';
create temp table q28 as select * from admin_queue();
select t('a held comment is in the queue', exists (select 1 from q28 where kind = 'comment' and detail = 'Buy followers now'));
select t('a photo report carries its photo, display and thumb', exists (select 1 from q28
  where kind = 'report' and target_type = 'photo' and display_id = (select id from r28 where k = 'clean')
    and thumb like '%/f/a_t.jpg'));
select t('a report names whoever a ban would hit, not only who sent it', (select ban_name = (select handle from profiles where id = 'c2800002-0000-4000-a000-000000000002')
  and reporter = (select handle from profiles where id = 'c2800003-0000-4000-a000-000000000003') from q28 where target_type = 'comment'));
select t('a comment report shows the comment', exists (select 1 from q28
  where kind = 'report' and target_type = 'comment' and detail like 'comment: So pretty%' and slug is not null));
select admin_set_comment((select id::uuid from q28 where kind = 'comment'), 'rejected');
select t('rejecting a comment takes it out of the queue',
  not exists (select 1 from admin_queue() where kind = 'comment'));

-- Banning the poster behind the comment report.
select t('a moderator cannot ban a moderator', fails($$ select admin_ban('user', 'c2800001-0000-4000-a000-000000000001') $$));
select t('the account holding imported places is never banned', fails($$ select admin_ban('display', (select id::text from displays where slug = 'guide28')) $$));
create temp table b28 as select admin_ban('report', (select id from q28 where target_type = 'comment')) as paths;
reset role;
select t('the banned person cannot sign in again, until a date the auth service can read (not infinity)',
  (select banned_until > now() + interval '99 years' and banned_until < 'infinity' from auth.users where id = 'c2800002-0000-4000-a000-000000000002'));
select t('everything they posted leaves the map',
  not exists (select 1 from displays where created_by = 'c2800002-0000-4000-a000-000000000002' and status <> 'hidden' and slug <> 'claimed28')
  and not exists (select 1 from comments where user_id = 'c2800002-0000-4000-a000-000000000002' and status <> 'rejected')
  and not exists (select 1 from photos where user_id = 'c2800002-0000-4000-a000-000000000002' and moderation <> 'rejected')
  and (select cover_photo_id is null from displays where id = (select id from r28 where k = 'clean')));
select t('the ban returns their photo files, never shared demo files', (select cardinality(paths) = 4 and not 'demo/p.jpg' = any(paths) from b28));
select t('a home someone else claimed stays on the map', (select status = 'live' from displays where slug = 'claimed28'));
select t('an owner''s removal request stays open, so the home cannot be posted again',
  exists (select 1 from reports where resolved_at is null and reason = 'my_home_remove'
          and target_id = (select id::text from displays where slug = 'home28')));
select t('reports on their posts are resolved',
  not exists (select 1 from reports where resolved_at is null and target_type in ('photo', 'comment')));
select t('nobody else is touched',
  (select status = 'live' from displays where slug = 'demo28') and (select banned_until is null from auth.users where id = 'c2800003-0000-4000-a000-000000000003'));

-- add_photo takes a lock per person and display before counting (two sessions cannot run in one psql file).
select t('add_photo locks before counting',
  (select prosrc ~ 'pg_advisory_xact_lock[^;]*;\s*if \(select count\(\*\) from photos' from pg_proc where proname = 'add_photo'));

reset role;
delete from displays where created_by in (select id from auth.users where id::text like 'c28%');
delete from auth.users where id::text like 'c28%';
drop schema net cascade;
drop schema vault cascade;
