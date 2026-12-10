-- Map files (design: Rendering pins): every minute the database writes a pins file per season and a small lit
-- status file to the public `map` bucket, so signed-out map views read the CDN, not the database.
-- They hold only what a signed-out visitor's displays_in_bbox call returns. The upload needs two Vault secrets,
-- `project_url` and `map_files_key` (a secret API key); until both exist the job does nothing.
set search_path = public, extensions;

-- Rows are arrays to keep the file small: [id, slug, title, lng, lat, lit state, confirmed, stars, thumb, tags,
-- created (epoch seconds), owner listed]. Past 20,000 displays `rows` is null and the app asks the database.
create or replace function map_pins(p_season season)
returns jsonb
language sql stable security definer
set search_path = public, extensions
as $$
  with v as (
    select d.id, d.slug, d.title, d.location, d.confirmed_year, d.like_count, d.tags, d.created_at, d.owner_listed,
           p.path_thumb,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
             else 'unknown'
           end as lit
    from displays d
    left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
    where d.status = 'live' and d.season = p_season and d.confirmed_year >= season_year() - 1
  )
  select jsonb_build_object(
    'at', (extract(epoch from now()) * 1000)::bigint,
    'rows', case when (select count(*) from v) > 20000 then null else coalesce((
      select jsonb_agg(jsonb_build_array(
               v.id, v.slug, v.title, round(st_x(v.location::geometry)::numeric, 6), round(st_y(v.location::geometry)::numeric, 6),
               v.lit, v.confirmed_year >= season_year(), v.like_count, v.path_thumb, to_jsonb(v.tags),
               extract(epoch from v.created_at)::bigint, v.owner_listed)
             order by v.like_count desc, v.id)
      from v), '[]') end);
$$;

-- Lit and dark display ids in every season; the app reloads this every minute while the map is open.
create or replace function map_status()
returns jsonb
language sql stable security definer
set search_path = public, extensions
as $$
  with s as (
    select d.id,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
           end as lit
    from displays d
    where d.status = 'live' and d.confirmed_year >= season_year() - 1
      and (d.last_lit_at > now() - interval '12 hours' or d.last_dark_at > now() - interval '12 hours')
  )
  select jsonb_build_object(
    'at', (extract(epoch from now()) * 1000)::bigint,
    'lit', coalesce((select jsonb_agg(id order by id) from s where lit = 'lit'), '[]'),
    'dark', coalesce((select jsonb_agg(id order by id) from s where lit = 'dark'), '[]'));
$$;

-- Queues one upload per file through pg_net; returns how many were queued (0 without the Vault secrets).
create or replace function publish_map_files()
returns int
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
  v_key text := (select decrypted_secret from vault.decrypted_secrets where name = 'map_files_key');
  v_season season;
  v_files int := 0;
begin
  if v_url is null or v_key is null then return 0; end if;
  for v_season in select unnest(enum_range(null::season)) loop
    perform net.http_post(
      url := rtrim(v_url, '/') || '/storage/v1/object/map/pins-' || v_season || '.json',
      body := map_pins(v_season),
      headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', v_key, 'x-upsert', 'true',
                                    'cache-control', 'max-age=60'),
      timeout_milliseconds := 20000);
    v_files := v_files + 1;
  end loop;
  perform net.http_post(
    url := rtrim(v_url, '/') || '/storage/v1/object/map/status.json',
    body := map_status(),
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', v_key, 'x-upsert', 'true',
                                  'cache-control', 'max-age=60'),
    timeout_milliseconds := 20000);
  return v_files + 1;
end $$;

revoke execute on function map_pins(season), map_status(), publish_map_files() from public, anon, authenticated;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('map', 'map', true, 20971520, array['application/json'])
    on conflict (id) do nothing;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_net;
    create extension if not exists pg_cron;
    perform cron.schedule('publish-map-files', '* * * * *', 'select public.publish_map_files()');
  else
    raise notice 'pg_net or pg_cron is not available: map files are written only when publish_map_files() is called';
  end if;
end $$;
