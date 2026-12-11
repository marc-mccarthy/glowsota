\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Tour reports (0046): a tour name with a listed word is refused; a tour can be reported, shows in the queue with its
-- name and its maker, and a moderator removes it; a ban removes the person's tours and turns down their pending claims.
insert into auth.users (id) values
  ('c3700001-0000-4000-a000-000000000001'), ('c3700002-0000-4000-a000-000000000002'),
  ('c3700003-0000-4000-a000-000000000003');
update profiles set trust_level = 2 where id = 'c3700001-0000-4000-a000-000000000001';
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('tr37-a', 'christmas', season_year(), 'Tourreport One', st_point(-103.7000, 41.7000, 4326)::geography, '1 Tr St',
   'Trton, WI', 'c3700001-0000-4000-a000-000000000001', 'live'),
  ('tr37-b', 'christmas', season_year(), 'Tourreport Two', st_point(-103.7020, 41.7000, 4326)::geography, '2 Tr St',
   'Trton, WI', 'c3700001-0000-4000-a000-000000000001', 'live');
create temp table stop37 as
  select jsonb_build_array(jsonb_build_object('kind', 'display', 'id', id)) as stops from displays where slug = 'tr37-a';
grant select on stop37 to authenticated;
insert into owner_claims (display_id, user_id, photo_path, code, status)
  select id, 'c3700002-0000-4000-a000-000000000002', 'c3700002/x.jpg', 'ABC123', 'pending' from displays where slug = 'tr37-b';

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c3700002-0000-4000-a000-000000000002';
select t('a tour name with a listed word is refused',
  fails($$ select save_tour('Casino night loop', 'drive', 'christmas', (select stops from stop37)) $$));
select t('a tour name with a link is refused',
  fails($$ select save_tour('Deals at spamdeals.com', 'drive', 'christmas', (select stops from stop37)) $$));
create temp table t37 as select save_tour('Bad name loop', 'drive', 'christmas', (select stops from stop37)) as id;
create temp table t37b as select save_tour('Second loop', 'drive', 'christmas', (select stops from stop37)) as id;

set test.uid = 'c3700003-0000-4000-a000-000000000003';
select t('a tour can be reported', not report('tour', (select id::text from t37), 'offensive'));
select t('a tour report with no such tour is still taken (the queue shows it without a name)',
  not report('tour', '00000000-0000-4000-a000-0000000000ff', 'spam'));

set test.uid = 'c3700001-0000-4000-a000-000000000001';
select t('the queue shows the tour report with its name and maker',
  exists (select 1 from admin_queue() q where q.kind = 'report' and q.target_type = 'tour'
          and q.target_id = (select id::text from t37) and q.detail like 'tour: Bad name loop%'
          and q.ban_name = (select handle from profiles where id = 'c3700002-0000-4000-a000-000000000002')));

set test.uid = 'c3700003-0000-4000-a000-000000000003';
select t('only moderators remove a tour', fails($$ select admin_remove_tour((select id from t37)) $$));

set test.uid = 'c3700001-0000-4000-a000-000000000001';
select admin_remove_tour((select id from t37));
reset role;
select t('removing a tour deletes it and closes its reports',
  not exists (select 1 from tours where id = (select id from t37))
  and not exists (select 1 from reports where target_type = 'tour' and target_id = (select id::text from t37)
                  and resolved_at is null));
select t('the other tour stays', exists (select 1 from tours where id = (select id from t37b)));

set role authenticated;
set test.uid = 'c3700003-0000-4000-a000-000000000003';
select report('tour', (select id::text from t37b), 'spam');
reset role;
select id::text as rep37 from reports where target_type = 'tour' and target_id = (select id::text from t37b) \gset
set role authenticated;
set test.uid = 'c3700001-0000-4000-a000-000000000001';
select admin_ban('report', :'rep37');
reset role;
select t('a ban deletes the person''s tours and closes reports on them',
  not exists (select 1 from tours where created_by = 'c3700002-0000-4000-a000-000000000002')
  and not exists (select 1 from reports where target_type = 'tour' and target_id = (select id::text from t37b)
                  and resolved_at is null));
select t('a ban turns down the person''s pending claims and keeps the photo for deletion',
  (select status = 'rejected' and decided_at is not null and photo_path is not null from owner_claims
    where user_id = 'c3700002-0000-4000-a000-000000000002'));

delete from reports where target_type = 'tour' or target_id in (select id::text from displays where slug like 'tr37-%');
delete from displays where slug like 'tr37-%';
delete from auth.users where id::text like 'c370000%';
