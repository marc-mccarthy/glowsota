\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Owner claims and the owner's controls. A claims, B also claims, C is a stranger, D is anonymous,
-- M is a moderator.
insert into auth.users (id) values
  ('90000001-0000-4000-a000-000000000001'), ('90000002-0000-4000-a000-000000000002'),
  ('90000003-0000-4000-a000-000000000003'), ('90000004-0000-4000-a000-000000000004'),
  ('90000009-0000-4000-a000-000000000009');
update profiles set trust_level = 2 where id = '90000009-0000-4000-a000-000000000009';
update profiles set handle = 'claimer_a' where id = '90000001-0000-4000-a000-000000000001';

insert into displays (slug, season, confirmed_year, title, location, address, city, created_by, status) values
  ('cl-a', 'christmas', season_year(), 'Claim A', st_point(-96.5000, 48.5000, 4326)::geography, '1 Claim St', 'Claimville', '90000003-0000-4000-a000-000000000003', 'live'),
  ('cl-b', 'christmas', season_year(), 'Claim B', st_point(-96.4980, 48.5000, 4326)::geography, '3 Claim St', 'Claimville', '90000003-0000-4000-a000-000000000003', 'live'),
  ('cl-pending', 'christmas', season_year(), 'Claim Pending', st_point(-96.4990, 48.5000, 4326)::geography, '2 Claim St', 'Claimville', '90000003-0000-4000-a000-000000000003', 'pending');
create temp table cl as select slug, id from displays where slug like 'cl-%';
grant select on cl to authenticated, anon;
-- Where a person's claim photo for a listing goes in the claims bucket.
create function cpath(p_user text, p_slug text) returns text language sql as $$
  select p_user || '/' || (select id from cl where slug = p_slug) || '/1702-ab12.jpg' $$;
grant execute on function cpath(text, text) to authenticated;

set role authenticated;
set test.uid = '90000004-0000-4000-a000-000000000004';
set request.jwt.claims = '{"is_anonymous": true}';
select t('an anonymous visitor cannot claim a listing',
  fails($$ select request_claim((select id from cl where slug = 'cl-a'), cpath('90000004-0000-4000-a000-000000000004', 'cl-a'), 'mine') $$));
reset request.jwt.claims;

set test.uid = '90000001-0000-4000-a000-000000000001';
select t('a claim code is the same each time for one person and listing, and differs between people',
  claim_code((select id from cl where slug = 'cl-a')) ~ '^[0-9A-F]{6}$'
  and claim_code((select id from cl where slug = 'cl-a')) = claim_code((select id from cl where slug = 'cl-a'))
  and claim_code((select id from cl where slug = 'cl-a')) <> claim_code((select id from cl where slug = 'cl-b')));
select t('a claim needs a photo in the claimant''s own folder for that listing',
  fails($$ select request_claim((select id from cl where slug = 'cl-a'), null, 'mine') $$)
  and fails($$ select request_claim((select id from cl where slug = 'cl-a'), cpath('90000002-0000-4000-a000-000000000002', 'cl-a'), 'mine') $$)
  and fails($$ select request_claim((select id from cl where slug = 'cl-a'), cpath('90000001-0000-4000-a000-000000000001', 'cl-b'), 'mine') $$)
  and fails($$ select request_claim((select id from cl where slug = 'cl-a'), cpath('90000001-0000-4000-a000-000000000001', 'cl-a') || '/../x.jpg', 'mine') $$));
select t('a listing waiting for review cannot be claimed',
  fails($$ select request_claim((select id from cl where slug = 'cl-pending'), cpath('90000001-0000-4000-a000-000000000001', 'cl-pending'), 'mine') $$));
select t('a note longer than 500 letters is refused',
  fails($$ select request_claim((select id from cl where slug = 'cl-a'), cpath('90000001-0000-4000-a000-000000000001', 'cl-a'), repeat('x', 501)) $$));
select t('the claimant claims with their photo',
  request_claim((select id from cl where slug = 'cl-a'), cpath('90000001-0000-4000-a000-000000000001', 'cl-a'), 'I live here') is not null);
select t('a second claim while one waits is refused',
  fails($$ select request_claim((select id from cl where slug = 'cl-a'), cpath('90000001-0000-4000-a000-000000000001', 'cl-a'), 'again') $$));
select t('the claimant sees their claim waiting on the display page',
  display_detail('cl-a') ->> 'claim' = 'pending');
select t('claims stay unreadable to clients', fails($$ select * from owner_claims $$)
  or (select count(*) = 0 from owner_claims));
select t('the claimant is not the owner yet',
  not (display_detail('cl-a') ->> 'owner')::boolean
  and fails($$ select set_display_tonight((select id from cl where slug = 'cl-a'), true) $$));
select t('only moderators see the claim queue', fails($$ select * from admin_queue() $$));

set test.uid = '90000002-0000-4000-a000-000000000002';
select t('another person may also claim, and sees no claim of their own yet',
  display_detail('cl-a') ->> 'claim' is null
  and request_claim((select id from cl where slug = 'cl-a'), cpath('90000002-0000-4000-a000-000000000002', 'cl-a'), null) is not null);

set test.uid = '90000009-0000-4000-a000-000000000009';
select request_claim((select id from cl where slug = 'cl-b'), cpath('90000009-0000-4000-a000-000000000009', 'cl-b'), null);
set test.uid = '90000002-0000-4000-a000-000000000002';
reset role;
create temp table claim_ids as select user_id, id, code from owner_claims where display_id in (select id from cl);
grant select on claim_ids to authenticated;
set role authenticated;
select t('only moderators decide claims',
  fails($$ select admin_set_claim((select id from claim_ids where user_id = '90000001-0000-4000-a000-000000000001'), true) $$));
set test.uid = '90000009-0000-4000-a000-000000000009';
select t('the moderator queue lists both claims with the private photo, the code and the note',
  (select count(*) = 2 from admin_queue() q where q.kind = 'claim' and q.slug = 'cl-a')
  and exists (select 1 from admin_queue() q where q.kind = 'claim' and q.thumb = cpath('90000001-0000-4000-a000-000000000001', 'cl-a')
              and q.reporter = 'claimer_a' and q.detail like '%I live here%'
              and q.detail like '%Code: ' || (select code from claim_ids where user_id = '90000001-0000-4000-a000-000000000001') || '%'));
select t('a moderator cannot approve their own claim',
  fails($$ select admin_set_claim((select id from claim_ids where user_id = '90000009-0000-4000-a000-000000000009'), true) $$));
select t('approving returns both decided claims'' photos, for deleting from the private bucket',
  (select array_agg(x order by x) from unnest(admin_set_claim((select id from claim_ids where user_id = '90000001-0000-4000-a000-000000000001'), true)) x)
  = (select array_agg(x order by x) from unnest(array[cpath('90000001-0000-4000-a000-000000000001', 'cl-a'), cpath('90000002-0000-4000-a000-000000000002', 'cl-a')]) x));
reset role;
select t('decided claims keep no photo path, so their photos are never listed again',
  (select bool_and(photo_path is null) from owner_claims where display_id = (select id from cl where slug = 'cl-a')));
select t('approving a claim makes the claimant the owner and turns down the other claim',
  (select owner_id = '90000001-0000-4000-a000-000000000001' from displays where slug = 'cl-a')
  and (select status = 'rejected' from owner_claims where user_id = '90000002-0000-4000-a000-000000000002'));
set role authenticated;
select t('decided claims leave the queue',
  not exists (select 1 from admin_queue() q where q.kind = 'claim' and q.slug = 'cl-a'));
select t('a decided claim cannot be decided again',
  fails($$ select admin_set_claim((select id from claim_ids where user_id = '90000002-0000-4000-a000-000000000002'), true) $$));

set test.uid = '90000002-0000-4000-a000-000000000002';
select t('the turned-down claimant sees it was turned down',
  display_detail('cl-a') ->> 'claim' = 'rejected');
select t('an owned listing cannot be claimed again',
  fails($$ select request_claim((select id from cl where slug = 'cl-a'), cpath('90000002-0000-4000-a000-000000000002', 'cl-a'), 'no, mine') $$));
select t('a stranger cannot switch the lights or set the hours',
  fails($$ select set_display_tonight((select id from cl where slug = 'cl-a'), false) $$)
  and fails($$ select set_display_hours((select id from cl where slug = 'cl-a'), '5 to 10 pm') $$));

set test.uid = '90000001-0000-4000-a000-000000000001';
select t('the new owner is the owner on the display page', (display_detail('cl-a') ->> 'owner')::boolean);
select t('the owner switches the lights off tonight in one tap',
  set_display_tonight((select id from cl where slug = 'cl-a'), false) = 'dark');
select t('and the display shows dark', display_detail('cl-a') ->> 'lit_state' = 'dark');
set test.uid = '90000002-0000-4000-a000-000000000002';
select t('a passer-by''s "lit" does not overrule the owner''s "off" tonight',
  check_in((select id from cl where slug = 'cl-a'), -96.5, 48.5, 'lit') = 'owner_off');
select t('so it stays dark', display_detail('cl-a') ->> 'lit_state' = 'dark');
set test.uid = '90000001-0000-4000-a000-000000000001';
reset role;
delete from checkins where display_id in (select id from cl);
update displays set confirmed_year = season_year() - 1 where slug = 'cl-a';
set role authenticated;
select t('and back on', set_display_tonight((select id from cl where slug = 'cl-a'), true) = 'lit');
select t('which shows lit and confirms the display this season',
  display_detail('cl-a') ->> 'lit_state' = 'lit' and (display_detail('cl-a') ->> 'confirmed')::boolean);
reset role;
select t('the owner switch stores no check-in, so it never records where anyone was',
  (select count(*) = 0 from checkins c join cl on cl.id = c.display_id));
set role authenticated;
select t('the owner sets the hours, trimmed',
  set_display_hours((select id from cl where slug = 'cl-a'), '  5 to 10 pm nightly  ') = '5 to 10 pm nightly');
select t('and the display shows them', display_detail('cl-a') ->> 'hours' = '5 to 10 pm nightly');
select t('empty hours clear them', set_display_hours((select id from cl where slug = 'cl-a'), '  ') is null);
select t('and the display shows none', display_detail('cl-a') ->> 'hours' is null);
select t('hours longer than 100 letters are refused',
  fails($$ select set_display_hours((select id from cl where slug = 'cl-a'), repeat('x', 101)) $$));
set test.uid = '90000002-0000-4000-a000-000000000002';
select t('a stranger cannot remove the listing', fails($$ select remove_my_listing((select id from cl where slug = 'cl-a')) $$));
set test.uid = '90000001-0000-4000-a000-000000000001';
select remove_my_listing((select id from cl where slug = 'cl-a'));
reset role;
select t('the owner removes the listing at once, and a moderator is asked to remove it for good',
  (select status = 'hidden' from displays where slug = 'cl-a')
  and exists (select 1 from reports where target_id = (select id from cl where slug = 'cl-a')::text
              and reason = 'my_home_remove' and reporter_id = '90000001-0000-4000-a000-000000000001' and resolved_at is null));
update displays set status = 'hidden' where slug = 'cl-b';
select t('a listing leaving the map turns down the claims waiting on it',
  (select status = 'rejected' from owner_claims where user_id = '90000009-0000-4000-a000-000000000009'));
set role authenticated;
set test.uid = '90000009-0000-4000-a000-000000000009';
select t('so none of them can be approved later, and none waits in the queue',
  fails($$ select admin_set_claim((select id from claim_ids where user_id = '90000009-0000-4000-a000-000000000009'), false) $$)
  and not exists (select 1 from admin_queue() q where q.kind = 'claim'));
select t('its photo waits in the queue to be deleted',
  exists (select 1 from admin_queue() q where q.kind = 'claim_photo' and q.slug = 'cl-b' and q.thumb is null
          and q.id = (select id from claim_ids where user_id = '90000009-0000-4000-a000-000000000009')::text));
set test.uid = '90000002-0000-4000-a000-000000000002';
select t('only moderators delete claim photos',
  fails($$ select admin_clear_claim_photo((select id from claim_ids where user_id = '90000009-0000-4000-a000-000000000009')) $$));
set test.uid = '90000009-0000-4000-a000-000000000009';
select t('deleting returns the photo path for the claims bucket',
  admin_clear_claim_photo((select id from claim_ids where user_id = '90000009-0000-4000-a000-000000000009')) = array[cpath('90000009-0000-4000-a000-000000000009', 'cl-b')]);
select t('and the photo leaves the queue, and cannot be deleted twice',
  not exists (select 1 from admin_queue() q where q.kind = 'claim_photo')
  and fails($$ select admin_clear_claim_photo((select id from claim_ids where user_id = '90000009-0000-4000-a000-000000000009')) $$));
set test.uid = '90000001-0000-4000-a000-000000000001';
select t('a hidden listing cannot be switched on',
  fails($$ select set_display_tonight((select id from cl where slug = 'cl-a'), true) $$));
reset role;

delete from displays where slug like 'cl-%';
delete from auth.users where id in ('90000001-0000-4000-a000-000000000001', '90000002-0000-4000-a000-000000000002',
  '90000003-0000-4000-a000-000000000003', '90000004-0000-4000-a000-000000000004', '90000009-0000-4000-a000-000000000009');
select t('deleting the listing and accounts deletes their claims',
  (select count(*) = 0 from owner_claims where display_id in (select id from cl)));
drop function cpath(text, text);
