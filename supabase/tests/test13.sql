\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- The display panel's Save button: display_detail says whether the person viewing saved it.
insert into auth.users (id) values ('d1111111-1111-1111-1111-111111111111'), ('d2222222-2222-2222-2222-222222222222');
insert into displays (slug, confirmed_year, title, location, address, city, created_by, status) values
  ('panel-a', extract(year from now()), 'Panel Lights', st_point(-93.60, 45.30, 4326)::geography, '1 Panel St', 'Anoka', '99999999-9999-9999-9999-999999999999', 'live');

set role authenticated;
set test.uid = 'd1111111-1111-1111-1111-111111111111';
set request.jwt.claims = '{"is_anonymous": false}';
select t('a display nobody saved reads as not saved', (display_detail('panel-a') ->> 'saved')::boolean = false);
insert into saves (display_id, user_id) select id, auth.uid() from displays where slug = 'panel-a';
select t('after saving, the display reads as saved', (display_detail('panel-a') ->> 'saved')::boolean);

set test.uid = 'd2222222-2222-2222-2222-222222222222';
select t('another person''s save does not show as theirs', (display_detail('panel-a') ->> 'saved')::boolean = false);
select t('nobody can read another person''s saves', (select count(*) = 0 from saves));
reset role;

set role anon;
set test.uid = '';
set request.jwt.claims = '{}';
select t('a signed-out visitor sees not saved', (display_detail('panel-a') ->> 'saved')::boolean = false);
reset role;

set role authenticated;
set test.uid = 'd1111111-1111-1111-1111-111111111111';
delete from saves where display_id = (select id from displays where slug = 'panel-a');
select t('unsaving clears it', (display_detail('panel-a') ->> 'saved')::boolean = false);
reset role;
