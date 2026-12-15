\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Tour reports close with their tour (0060): when the maker deletes a reported tour, its open reports close, so the
-- queue keeps nothing to act on but Dismiss; reports on other tours stay open.
insert into auth.users (id) values
  ('c5200001-0000-4000-a000-000000000001'), ('c5200002-0000-4000-a000-000000000002'),
  ('c5200003-0000-4000-a000-000000000003');
update profiles set trust_level = 2 where id = 'c5200003-0000-4000-a000-000000000003';
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('tr52-a', 'christmas', season_year(), 'Closing One', st_point(-103.8000, 41.8000, 4326)::geography, '1 Cl St',
   'Clton, WI', 'c5200003-0000-4000-a000-000000000003', 'live');
create temp table stop52 as
  select jsonb_build_array(jsonb_build_object('kind', 'display', 'id', id)) as stops from displays where slug = 'tr52-a';
grant select on stop52 to authenticated;

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c5200001-0000-4000-a000-000000000001';
create temp table t52 as select save_tour('Gone loop', 'drive', 'christmas', (select stops from stop52)) as id;
create temp table t52b as select save_tour('Kept loop', 'drive', 'christmas', (select stops from stop52)) as id;

set test.uid = 'c5200002-0000-4000-a000-000000000002';
select report('tour', (select id::text from t52), 'spam');
select report('tour', (select id::text from t52b), 'spam');

set test.uid = 'c5200001-0000-4000-a000-000000000001';
delete from tours where id = (select id from t52);

set test.uid = 'c5200003-0000-4000-a000-000000000003';
select t('a tour its maker deletes leaves no open report in the queue',
  not exists (select 1 from admin_queue() q where q.kind = 'report' and q.target_type = 'tour'
              and q.target_id = (select id::text from t52)));
select t('a report on another tour stays in the queue',
  exists (select 1 from admin_queue() q where q.kind = 'report' and q.target_type = 'tour'
          and q.target_id = (select id::text from t52b)));
reset role;
select t('the deleted tour''s report is kept, closed',
  exists (select 1 from reports where target_type = 'tour' and target_id = (select id::text from t52)
          and resolved_at is not null));
