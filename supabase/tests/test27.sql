\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Map files hold what a signed-out visitor's map call returns, and nothing that names a poster.
-- pg_net and Vault exist only on Supabase; these stand-ins record what would be uploaded.
create schema net;
create table net.sent (url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net.sent values (url, body, headers); select 1::bigint $$;
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);

insert into auth.users (id) values ('c2700001-0000-4000-a000-000000000001');
insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, status, like_count) values
  ('map27-lit', 'christmas', season_year(), 'Lit', st_point(-93.1, 44.9, 4326)::geography, '1 A St', 'Saint Paul', '55101', 'pin', '{drive_by}', 'c2700001-0000-4000-a000-000000000001', 'live', 2),
  ('map27-top', 'christmas', season_year() - 1, 'Top', st_point(-93.2, 44.8, 4326)::geography, '2 A St', 'Saint Paul', '55101', 'pin', '{}', 'c2700001-0000-4000-a000-000000000001', 'live', 9),
  ('map27-dark', 'christmas', season_year(), 'Dark', st_point(-93.1, 44.9, 4326)::geography, '3 A St', 'Saint Paul', '55101', 'pin', '{}', 'c2700001-0000-4000-a000-000000000001', 'live', 0),
  ('map27-stale', 'christmas', season_year(), 'Stale', st_point(-93.1, 44.9, 4326)::geography, '4 A St', 'Saint Paul', '55101', 'pin', '{}', 'c2700001-0000-4000-a000-000000000001', 'live', 0),
  ('map27-spooky', 'halloween', season_year(), 'Spooky', st_point(-93.1, 44.9, 4326)::geography, '5 A St', 'Edina', '55424', 'pin', '{}', 'c2700001-0000-4000-a000-000000000001', 'live', 0),
  ('map27-pending', 'christmas', season_year(), 'Pending', st_point(-93.1, 44.9, 4326)::geography, '6 A St', 'Blaine', '55434', 'pin', '{}', 'c2700001-0000-4000-a000-000000000001', 'pending', 0),
  ('map27-hidden', 'christmas', season_year(), 'Hidden', st_point(-93.1, 44.9, 4326)::geography, '7 A St', 'Blaine', '55434', 'pin', '{}', 'c2700001-0000-4000-a000-000000000001', 'hidden', 0),
  ('map27-faded', 'christmas', season_year() - 2, 'Faded', st_point(-93.1, 44.9, 4326)::geography, '8 A St', 'Blaine', '55434', 'pin', '{}', 'c2700001-0000-4000-a000-000000000001', 'live', 0);
update displays set last_lit_at = now() - interval '1 hour', owner_id = created_by where slug = 'map27-lit';
update displays set last_lit_at = now() - interval '3 hours', last_dark_at = now() - interval '1 hour' where slug in ('map27-dark', 'map27-pending');
update displays set last_lit_at = now() - interval '13 hours' where slug = 'map27-stale';
insert into photos (display_id, user_id, path_full, path_thumb, moderation)
select id, 'c2700001-0000-4000-a000-000000000001'::uuid, 'm27/a.jpg', 'm27/a_t.jpg', 'approved'::moderation_state from displays where slug = 'map27-lit'
union all
select id, 'c2700001-0000-4000-a000-000000000001'::uuid, 'm27/b.jpg', 'm27/b_t.jpg', 'pending' from displays where slug = 'map27-top';
update displays d set cover_photo_id = (select p.id from photos p where p.display_id = d.id) where slug in ('map27-lit', 'map27-top');

create function row27(p_slug text) returns jsonb language sql as $$
  select r from jsonb_array_elements(map_pins('christmas') -> 'rows') r where r ->> 1 = p_slug $$;
create function id27(p_slug text) returns jsonb language sql as $$ select to_jsonb(id) from displays where slug = p_slug $$;

set role anon;
select t('visitors cannot build or publish map files themselves',
  fails('select map_pins(''christmas'')') and fails('select map_status()') and fails('select publish_map_files()'));
reset role;
set role authenticated;
select t('signed-in people cannot build or publish map files themselves',
  fails('select map_pins(''christmas'')') and fails('select map_status()') and fails('select publish_map_files()'));
reset role;

select t('the pins file holds the season''s live, current displays and leaves out pending, hidden, faded and other seasons',
  row27('map27-lit') is not null and row27('map27-top') is not null and row27('map27-dark') is not null
  and row27('map27-stale') is not null and row27('map27-spooky') is null and row27('map27-pending') is null
  and row27('map27-hidden') is null and row27('map27-faded') is null);
select t('a pin row carries the map fields in order, with only an approved cover as its thumbnail',
  row27('map27-lit') = jsonb_build_array(id27('map27-lit'), 'map27-lit', 'Lit', -93.1, 44.9, 'lit', true, 2, 'm27/a_t.jpg',
                                         '["drive_by"]'::jsonb, (select extract(epoch from created_at)::bigint from displays where slug = 'map27-lit'), true)
  and row27('map27-top') -> 8 = 'null' and row27('map27-top') -> 6 = 'false');
select t('lit state follows the 12-hour rule: dark after lit is dark, an old check-in is unknown',
  row27('map27-dark') ->> 5 = 'dark' and row27('map27-stale') ->> 5 = 'unknown');
select t('pins are ordered by stars, most first',
  (select min(o) from jsonb_array_elements(map_pins('christmas') -> 'rows') with ordinality e(r, o) where r ->> 1 = 'map27-top')
  < (select min(o) from jsonb_array_elements(map_pins('christmas') -> 'rows') with ordinality e(r, o) where r ->> 1 = 'map27-lit'));
select t('no pin row names a poster',
  position('c2700001' in map_pins('christmas')::text) = 0 and position('c2700001' in map_status()::text) = 0);
select t('the status file lists lit and dark live displays and nothing stale or pending',
  map_status() -> 'lit' @> jsonb_build_array(id27('map27-lit')) and map_status() -> 'dark' @> jsonb_build_array(id27('map27-dark'))
  and not map_status() -> 'lit' @> jsonb_build_array(id27('map27-stale'))
  and not map_status() -> 'dark' @> jsonb_build_array(id27('map27-stale'))
  and not map_status() -> 'dark' @> jsonb_build_array(id27('map27-pending')));
select t('both files carry the time they were built',
  (map_pins('christmas') ->> 'at')::bigint between (extract(epoch from now()) * 1000)::bigint - 1000 and (extract(epoch from now()) * 1000)::bigint + 1000
  and (map_status() ->> 'at')::bigint = (map_pins('christmas') ->> 'at')::bigint);

select t('without the Vault secrets nothing is uploaded', publish_map_files() = 0 and not exists (select 1 from net.sent));
insert into vault.decrypted_secrets values ('project_url', 'https://ref.supabase.co/'), ('map_files_key', 'sb_secret_test');
select publish_map_files() as queued \gset
select t('with the secrets a pins file per season and the status file are uploaded, replacing the old ones',
  :queued = 6
  and (select count(*) from net.sent) = 6
  and exists (select 1 from net.sent where url = 'https://ref.supabase.co/storage/v1/object/map/pins-christmas.json'
              and body -> 'rows' @> jsonb_build_array(row27('map27-lit')))
  and exists (select 1 from net.sent where url = 'https://ref.supabase.co/storage/v1/object/map/status.json' and body ? 'lit')
  and not exists (select 1 from net.sent where headers ->> 'apikey' <> 'sb_secret_test' or headers ->> 'x-upsert' <> 'true'
                  or headers ->> 'cache-control' <> 'max-age=60'));

insert into displays (slug, season, confirmed_year, title, location, address, city, zip, address_source, tags, created_by, status)
select 'many27-' || g, 'july4', season_year(), 'M ' || g, st_point(-97.0 + g * 0.00001, 47.0, 4326)::geography,
  g || ' Many St', 'Manyville', '56009', 'pin', '{}', 'c2700001-0000-4000-a000-000000000001', 'live'
from generate_series(1, 20001) g;
select t('a season with more than 20,000 displays gets no rows, so the app asks the database',
  map_pins('july4') -> 'rows' = 'null' and jsonb_typeof(map_pins('christmas') -> 'rows') = 'array');

delete from displays where slug like 'map27-%' or slug like 'many27-%';
delete from auth.users where id = 'c2700001-0000-4000-a000-000000000001';
drop function row27(text), id27(text);
drop schema net cascade;
drop schema vault cascade;
