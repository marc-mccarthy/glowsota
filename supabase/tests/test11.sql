\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- 4444 is an anonymous visitor, 5555 an email account; 6666 to 8888 only give stars and check-ins.
insert into auth.users (id) values
 ('44444444-4444-4444-4444-444444444444'),('55555555-5555-5555-5555-555555555555'),
 ('66666666-6666-6666-6666-666666666666'),('77777777-7777-7777-7777-777777777777'),
 ('88888888-8888-8888-8888-888888888888');
insert into displays (slug, confirmed_year, title, location, address, city, created_by, status) values
  ('score-a', extract(year from now()), 'Fresh Stars', st_point(-93.50, 45.30, 4326)::geography, '1 Score St', 'Anoka', '99999999-9999-9999-9999-999999999999', 'live'),
  ('score-b', extract(year from now()), 'Old Stars', st_point(-93.51, 45.30, 4326)::geography, '2 Score St', 'Anoka', '99999999-9999-9999-9999-999999999999', 'live'),
  ('score-c', extract(year from now()), 'Lit Tonight', st_point(-93.52, 45.30, 4326)::geography, '3 Score St', 'Anoka', '99999999-9999-9999-9999-999999999999', 'live'),
  ('score-d', extract(year from now()), 'Photos Only', st_point(-93.53, 45.30, 4326)::geography, '4 Score St', 'Anoka', '99999999-9999-9999-9999-999999999999', 'live'),
  ('score-e', extract(year from now()), 'Last Season', st_point(-93.54, 45.30, 4326)::geography, '5 Score St', 'Anoka', '99999999-9999-9999-9999-999999999999', 'live'),
  ('score-f', extract(year from now()), 'Many Photos', st_point(-93.55, 45.30, 4326)::geography, '6 Score St', 'Anoka', '99999999-9999-9999-9999-999999999999', 'live'),
  ('score-pending', extract(year from now()), 'Waiting', st_point(-93.56, 45.30, 4326)::geography, '7 Score St', 'Anoka', '99999999-9999-9999-9999-999999999999', 'pending');
create temp table ids as select slug, id from displays where slug like 'score-%';
grant select on ids to anon, authenticated;

insert into likes (display_id, user_id, created_at)
  select (select id from ids where slug = 'score-a'), u::uuid, now()
  from unnest(array['66666666-6666-6666-6666-666666666666','77777777-7777-7777-7777-777777777777','88888888-8888-8888-8888-888888888888']) u
  union all
  select (select id from ids where slug = 'score-b'), u::uuid, now() - interval '120 days'
  from unnest(array['66666666-6666-6666-6666-666666666666','77777777-7777-7777-7777-777777777777','88888888-8888-8888-8888-888888888888']) u
  union all
  select (select id from ids where slug = 'score-c'), '66666666-6666-6666-6666-666666666666'::uuid, now();
insert into checkins (display_id, user_id, state, created_at)
  select (select id from ids where slug = 'score-c'), u::uuid, 'lit'::checkin_state, now() - interval '1 minute'
  from unnest(array['77777777-7777-7777-7777-777777777777','88888888-8888-8888-8888-888888888888',
                    '88888888-8888-8888-8888-888888888888']) u
  union all
  select (select id from ids where slug = 'score-c'), '66666666-6666-6666-6666-666666666666'::uuid, 'dark'::checkin_state, now()
  union all
  select (select id from ids where slug = 'score-e'), u::uuid, 'lit'::checkin_state, season_start() - interval '1 day'
  from unnest(array['77777777-7777-7777-7777-777777777777','88888888-8888-8888-8888-888888888888']) u;
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
  select (select id from ids where slug = 'score-d'), '99999999-9999-9999-9999-999999999999'::uuid, 'score/d.jpg', 'score/d_t.jpg', m::moderation_state
  from unnest(array['approved','approved','pending']) m
  union all
  select (select id from ids where slug = 'score-f'), '99999999-9999-9999-9999-999999999999'::uuid, 'score/f.jpg', 'score/f_t.jpg', 'approved'::moderation_state
  from generate_series(1, 5);
insert into likes (display_id, user_id)
  select id, '66666666-6666-6666-6666-666666666666' from ids where slug = 'score-pending';

create temp table scores as
  select i.slug, c.score from compute_display_scores() c join ids i on i.id = c.display_id;
select t('fresh stars outrank lit check-ins, which outrank photos, which outrank old stars and last season',
  (select array_agg(slug order by score desc) = '{score-a,score-c,score-f,score-d,score-b,score-e}' from scores));
select t('a star counts 1 and halves every 60 days',
  (select abs(score - 3) < 0.01 from scores where slug = 'score-a') and
  (select abs(score - 0.75) < 0.01 from scores where slug = 'score-b'));
select t('a lit check-in counts 0.5, once per person per day; dark check-ins and last season count nothing',
  (select abs(score - 2) < 0.01 from scores where slug = 'score-c') and
  (select score = 0 from scores where slug = 'score-e'));
select t('each approved photo adds 0.5, up to 3 photos; pending photos add nothing',
  (select score = 1 from scores where slug = 'score-d') and (select score = 1.5 from scores where slug = 'score-f'));
select t('pending displays get no score', (select count(*) = 0 from scores where slug = 'score-pending'));
select t('the same moment gives the same scores',
  (select bool_and(a.score = b.score) from compute_display_scores(now()) a join compute_display_scores(now()) b using (display_id)));

select refresh_display_scores();
select t('the refresh fills the score table with every live display''s score',
  (select count(*) = 6 from display_scores s join ids i on i.id = s.display_id) and
  (select bool_and(abs(s.score - x.score) < 1e-4) from display_scores s join ids i on i.id = s.display_id join scores x on x.slug = i.slug));
update displays set status = 'hidden' where slug = 'score-a';
select refresh_display_scores();
select t('a hidden display leaves the score table',
  (select count(*) = 0 from display_scores s join ids i on i.id = s.display_id where i.slug = 'score-a'));
update displays set status = 'live' where slug = 'score-a';

set role anon;
select t('anyone can read scores', (select count(*) = 5 from display_scores s join ids i on i.id = s.display_id));
select t('visitors cannot refresh, compute or write scores',
  fails($$ select refresh_display_scores() $$) and fails($$ select * from compute_display_scores() $$) and
  fails($$ update display_scores set score = 99 $$));
reset role;

-- An anonymous visitor: signed in without an email.
set role authenticated;
set test.uid = '44444444-4444-4444-4444-444444444444';
set request.jwt.claims = '{"is_anonymous": true}';
select t('an anonymous account is seen as anonymous', is_anonymous());
insert into likes (display_id, user_id) select id, auth.uid() from ids where slug = 'score-a';
select t('an anonymous visitor can star a live display',
  (select count(*) = 1 from likes where user_id = auth.uid()));
delete from likes where user_id = auth.uid();
select t('and take the star back', (select count(*) = 0 from likes where user_id = auth.uid()));
select check_in((select id from ids where slug = 'score-d'), -93.53, 45.30, 'lit');
select t('an anonymous visitor can check in',
  (select last_lit_at > now() - interval '1 minute' from displays where slug = 'score-d'));
select t('an anonymous visitor cannot post a display',
  fails($$ select * from create_display('Anon House', '', -93.60, 45.30, '9 Anon St', 'Anoka') $$));
select t('cannot add a photo',
  fails($$ select add_photo((select id from ids where slug = 'score-a'),
    (select id from ids where slug = 'score-a') || '/' || photo_folder((select id::text from ids where slug = 'score-a')) || '/a.jpg',
    (select id from ids where slug = 'score-a') || '/' || photo_folder((select id::text from ids where slug = 'score-a')) || '/a_t.jpg') $$));
select t('cannot comment',
  fails($$ insert into comments (display_id, user_id, body) select id, auth.uid(), 'hi' from ids where slug = 'score-a' $$));
select t('cannot report',
  fails($$ select report('display', (select id::text from ids where slug = 'score-a'), 'spam') $$));
select t('cannot save, block or add a push token',
  fails($$ insert into saves (display_id, user_id) select id, auth.uid() from ids where slug = 'score-a' $$) and
  fails($$ insert into user_blocks (blocker_id, blocked_id) values (auth.uid(), '55555555-5555-5555-5555-555555555555') $$) and
  fails($$ insert into push_tokens (token, user_id, platform) values ('anon-token', auth.uid(), 'web') $$));
select t('cannot save a home', fails($$ select set_home(-93.2, 44.9) $$));
update profiles set display_name = 'Anon' where id = auth.uid();
select t('a profile update changes nothing', (select display_name is null from profiles where id = auth.uid()));
reset request.jwt.claims;
set test.uid = '66666666-6666-6666-6666-666666666666';
select check_in((select id from ids where slug = 'score-b'), -93.51, 45.30, 'dark');
set request.jwt.claims = '{"is_anonymous": true}';
set test.uid = '44444444-4444-4444-4444-444444444444';
select check_in((select id from ids where slug = 'score-b'), -93.51, 45.30, 'dark');
select t('two dark check-ins with an anonymous one do not switch a display to dark',
  (select last_dark_at is null from displays where slug = 'score-b'));
reset request.jwt.claims;
set test.uid = '77777777-7777-7777-7777-777777777777';
select check_in((select id from ids where slug = 'score-b'), -93.51, 45.30, 'dark');
select t('two from email accounts do',
  (select last_dark_at > now() - interval '1 minute' from displays where slug = 'score-b'));
set request.jwt.claims = '{"is_anonymous": true}';
set test.uid = '44444444-4444-4444-4444-444444444444';
reset role;
select t('cannot claim a display, even through a function that skips row level security',
  fails($$ insert into owner_claims (display_id, user_id) select id, '44444444-4444-4444-4444-444444444444' from ids where slug = 'score-a' $$));
reset request.jwt.claims;

-- The same steps from an email account go through, so the refusals above are about anonymity.
set role authenticated;
set test.uid = '55555555-5555-5555-5555-555555555555';
set request.jwt.claims = '{"is_anonymous": false}';
select t('an email account is not anonymous', not is_anonymous());
insert into comments (display_id, user_id, body) select id, auth.uid(), 'Lovely' from ids where slug = 'score-a';
insert into saves (display_id, user_id) select id, auth.uid() from ids where slug = 'score-a';
insert into user_blocks (blocker_id, blocked_id) values (auth.uid(), '44444444-4444-4444-4444-444444444444');
select set_home(-93.2, 44.9);
select clear_home();
select t('an email account can comment, save, block and save a home',
  (select count(*) = 1 from comments where body = 'Lovely' and display_id = (select id from ids where slug = 'score-a')) and
  (select count(*) = 1 from saves where user_id = auth.uid()) and
  (select count(*) = 1 from user_blocks where blocker_id = auth.uid()));
select t('and report', (select report('display', (select id::text from ids where slug = 'score-b'), 'spam') is not null));
reset role;
reset request.jwt.claims;
