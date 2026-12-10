\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Check-in rules: the season runs July 1 to June 30, so a Christmas seen lit on December 31 is
-- still confirmed on January 2; one stranger's dark report waits for a second; pins unconfirmed
-- this season dim, and after 2 seasons drop off, until someone posts them again.
select t('December and the January after are the same season',
  season_year('2026-12-09 20:00-06') = 2026 and season_year('2027-01-03 20:00-06') = 2026);
select t('a new season starts on July 1', season_year('2027-06-30 12:00-05') = 2026 and season_year('2027-07-01 12:00-05') = 2027);

insert into auth.users (id) values
 ('e1111111-1111-1111-1111-111111111111'), ('e2222222-2222-2222-2222-222222222222'),
 ('e3333333-3333-3333-3333-333333333333'), ('e4444444-4444-4444-4444-444444444444');
update profiles set trust_level = 1 where id = 'e4444444-4444-4444-4444-444444444444';
insert into displays (slug, confirmed_year, title, location, address, city, created_by, owner_id, status, last_lit_at) values
  ('rule-lit', season_year() - 1, 'Last Year Lights', st_point(-93.70, 45.40, 4326)::geography, '1 Rule St', 'Anoka', '99999999-9999-9999-9999-999999999999', null, 'live', null),
  ('rule-dark', season_year(), 'Dark Votes', st_point(-93.71, 45.40, 4326)::geography, '2 Rule St', 'Anoka', '99999999-9999-9999-9999-999999999999', null, 'live', null),
  ('rule-owner', season_year(), 'Owner Off', st_point(-93.72, 45.40, 4326)::geography, '3 Rule St', 'Anoka', '99999999-9999-9999-9999-999999999999', 'e3333333-3333-3333-3333-333333333333', 'live', now() - interval '1 hour'),
  ('rule-trusted', season_year(), 'Trusted Off', st_point(-93.73, 45.40, 4326)::geography, '4 Rule St', 'Anoka', '99999999-9999-9999-9999-999999999999', null, 'live', null),
  ('rule-faded', season_year(), 'Faded', st_point(-93.74, 45.40, 4326)::geography, '5 Rule St', 'Anoka', '99999999-9999-9999-9999-999999999999', null, 'live', now() - interval '13 hours'),
  ('rule-gone', season_year() - 2, 'Two Seasons Gone', st_point(-93.75, 45.40, 4326)::geography, '6 Rule St', 'Anoka', '99999999-9999-9999-9999-999999999999', null, 'live', null);
create temp table rule_ids as select id, slug from displays where slug like 'rule-%';
grant select on rule_ids to authenticated, anon;

select t('a display confirmed last season shows dim on the map',
  (select not confirmed from displays_in_bbox(-93.8, 45.3, -93.6, 45.5) where slug = 'rule-lit'));
select t('the panel says it too',
  (display_detail('rule-lit') ->> 'confirmed')::boolean = false and (display_detail('rule-dark') ->> 'confirmed')::boolean);
select t('a display unconfirmed for 2 seasons is off the map and the near lists',
  not exists (select 1 from displays_in_bbox(-93.8, 45.3, -93.6, 45.5) where slug = 'rule-gone') and
  not exists (select 1 from nearby_displays(-93.75, 45.40, 1) where slug = 'rule-gone') and
  not exists (select 1 from search_displays('Two Seasons Gone')));
select t('search still finds one confirmed last season', exists (select 1 from search_displays('Last Year Lights')));
select t('a lit check-in fades after 12 hours', display_detail('rule-faded') ->> 'lit_state' = 'unknown');

set role anon;
select t('a signed-out visitor cannot check in',
  fails($$ select check_in((select id from rule_ids where slug = 'rule-lit'), -93.70, 45.40, 'lit') $$));
reset role;

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'e1111111-1111-1111-1111-111111111111';
select t('a lit check-in says it counted',
  check_in((select id from rule_ids where slug = 'rule-lit'), -93.70, 45.40, 'lit') = 'lit');
select t('and confirms the display for this season',
  (select confirmed from displays_in_bbox(-93.8, 45.3, -93.6, 45.5) where slug = 'rule-lit') and
  (select confirmed_year = season_year() from displays where slug = 'rule-lit'));
-- each read is its own statement: a stable function does not see writes made earlier in its statement
select t('one stranger''s dark report waits for a second',
  check_in((select id from rule_ids where slug = 'rule-dark'), -93.71, 45.40, 'dark') = 'dark_pending');
select t('so the display does not show dark', display_detail('rule-dark') ->> 'lit_state' = 'unknown');
set test.uid = 'e2222222-2222-2222-2222-222222222222';
select t('a second person within 3 hours switches it to dark',
  check_in((select id from rule_ids where slug = 'rule-dark'), -93.71, 45.40, 'dark') = 'dark');
select t('and it shows dark', display_detail('rule-dark') ->> 'lit_state' = 'dark');
set test.uid = 'e3333333-3333-3333-3333-333333333333';
select t('the owner switches it to dark at once',
  check_in((select id from rule_ids where slug = 'rule-owner'), -93.72, 45.40, 'dark') = 'dark');
select t('even though it was seen lit an hour ago', display_detail('rule-owner') ->> 'lit_state' = 'dark');
set test.uid = 'e4444444-4444-4444-4444-444444444444';
select t('so does a trusted user',
  check_in((select id from rule_ids where slug = 'rule-trusted'), -93.73, 45.40, 'dark') = 'dark');
set request.jwt.claims = '{"is_anonymous": true}';
select t('an anonymous visitor cannot bring back a display that dropped off',
  fails($$ select * from create_display('Two Seasons Back', '', -93.75, 45.40, '6 Rule St', 'Anoka') $$) and
  (select confirmed_year < season_year() - 1 from displays where slug = 'rule-gone'));
set request.jwt.claims = '{"is_anonymous": false}';
select t('posting a display that dropped off brings the old one back instead of a copy',
  (select slug = 'rule-gone' and status = 'live' from create_display('Two Seasons Back', '', -93.75, 45.40, '6 Rule St', 'Anoka')));
select t('it is back on the map, confirmed, with its own title and no new owner',
  exists (select 1 from displays_in_bbox(-93.8, 45.3, -93.6, 45.5) where slug = 'rule-gone' and confirmed) and
  (select title = 'Two Seasons Gone' and not owner_listed from displays where slug = 'rule-gone'));
select t('posting one still on the map is refused as a duplicate',
  fails($$ select * from create_display('Copy', '', -93.71, 45.40, '2 Rule St', 'Anoka') $$));
select slug from create_display('New Rule Lights', '', -93.76, 45.40, '7 Rule St', 'Anoka') \gset
select t('a new display is confirmed for this season',
  (select confirmed_year = season_year() from displays where slug = :'slug'));
reset role;
reset request.jwt.claims;
