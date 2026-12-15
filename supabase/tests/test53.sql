\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Who may claim (0061): display_detail's `claimable` follows request_claim, so "Claim it" shows only where a claim
-- can go through: a live listing with no owner, and a "My house" post only to the person who posted it.
insert into auth.users (id) values
  ('c5300001-0000-4000-a000-000000000001'), ('c5300002-0000-4000-a000-000000000002');
insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, self_listed, owner_id, status) values
  ('cl53-home', 'christmas', season_year(), 'Own Home', st_point(-103.9000, 41.9000, 4326)::geography, '1 Cl St',
   'Clmton, WI', 'c5300001-0000-4000-a000-000000000001', true, null, 'live'),
  ('cl53-place', 'christmas', season_year(), 'Seen Place', st_point(-103.9020, 41.9000, 4326)::geography, '2 Cl St',
   'Clmton, WI', 'c5300001-0000-4000-a000-000000000001', false, null, 'live'),
  ('cl53-owned', 'christmas', season_year(), 'Owned Place', st_point(-103.9040, 41.9000, 4326)::geography, '3 Cl St',
   'Clmton, WI', 'c5300001-0000-4000-a000-000000000001', false, 'c5300001-0000-4000-a000-000000000001', 'live');

set role anon;
set test.uid = '';
select t('signed out, a "My house" post is not offered for a claim',
  (display_detail('cl53-home')->>'claimable')::boolean = false);
select t('signed out, a place nobody owns is offered for a claim',
  (display_detail('cl53-place')->>'claimable')::boolean);

set role authenticated;
set request.jwt.claims = '{"is_anonymous": false}';
set test.uid = 'c5300002-0000-4000-a000-000000000002';
select t('a stranger is not offered someone else''s "My house" post',
  (display_detail('cl53-home')->>'claimable')::boolean = false);
select t('a stranger is offered a place nobody owns',
  (display_detail('cl53-place')->>'claimable')::boolean);
select t('nobody is offered an owned place',
  (display_detail('cl53-owned')->>'claimable')::boolean = false);

set test.uid = 'c5300001-0000-4000-a000-000000000001';
select t('the poster is offered their own "My house" post',
  (display_detail('cl53-home')->>'claimable')::boolean);
reset role;
