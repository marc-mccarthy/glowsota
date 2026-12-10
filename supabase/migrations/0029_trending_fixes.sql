set search_path = public, extensions;
-- Trending review fixes: the people counts are kept in a table pg_cron refreshes every 5 minutes, and
-- count from the most recent noon in Minnesota, so in the evening they are tonight's crowd; the heat
-- layer refuses very large areas, coarsens its grid with the area, and reads photos only when asked.

-- The most recent noon in America/Chicago: "tonight" runs from noon to noon.
create or replace function trend_since(p_at timestamptz default now()) returns timestamptz
language sql stable
set search_path = public
as $$
  select (date_trunc('day', (p_at at time zone 'America/Chicago') - interval '12 hours') + interval '12 hours')
         at time zone 'America/Chicago';
$$;

-- Display and people count only: no API role reads it directly.
create table recent_people_counts (
  display_id uuid primary key references displays (id) on delete cascade,
  people int not null
);
alter table recent_people_counts enable row level security;
revoke all on recent_people_counts from public, anon, authenticated;

-- Live displays that at least 2 different people other than the poster and the owner starred,
-- checked in lit or commented on since noon.
create or replace function refresh_recent_people() returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_since timestamptz := trend_since();
begin
  if auth.uid() is not null and not is_moderator() then raise exception 'moderators only'; end if;
  -- Two refreshes at once wait in turn rather than insert the same display twice; readers are not blocked.
  lock table recent_people_counts in share row exclusive mode;
  delete from recent_people_counts;
  insert into recent_people_counts (display_id, people)
  select a.display_id, count(distinct a.user_id)::int
  from (
    select l.display_id, l.user_id from likes l where l.created_at > v_since
    union all
    select c.display_id, c.user_id from checkins c where c.state = 'lit' and c.created_at > v_since
    union all
    select m.display_id, m.user_id from comments m where m.status = 'approved' and m.created_at > v_since
  ) a
  join displays d on d.id = a.display_id and d.status = 'live'
  where a.user_id is distinct from d.created_by and a.user_id is distinct from d.owner_id
  group by a.display_id
  having count(distinct a.user_id) >= 2;
end $$;
revoke execute on function refresh_recent_people() from public, anon, authenticated;

-- Same columns as 0026, read from the table; counts only, never a single person's visit.
create or replace function recent_people()
returns table (display_id uuid, people int)
language sql stable security definer
set search_path = public
as $$
  select r.display_id, r.people
  from recent_people_counts r
  join displays d on d.id = r.display_id and d.status = 'live';
$$;

select refresh_recent_people();

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('refresh-recent-people', '*/5 * * * *', 'select public.refresh_recent_people()');
  else
    raise notice 'pg_cron is not available: trending counts refresh only when refresh_recent_people() is called';
  end if;
end $$;

-- Same as 0026, but an area over 1,000 square degrees (wider than a few states) is refused, the
-- smallest cell grows with the area so the answer stays near 10,000 cells, and photos are read only
-- for the photo filter. The app's heatTooWide matches the limit.
create or replace function display_heat(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8, p_cell float8,
  p_season season default 'christmas', p_tags text[] default '{}', p_lit_only boolean default false,
  p_photos boolean default false, p_new boolean default false, p_owner boolean default false)
returns table (lng float8, lat float8, n int)
language plpgsql stable
set search_path = public, extensions
as $$
declare
  v_area float8 := abs(max_lng - min_lng) * abs(max_lat - min_lat);
begin
  if v_area is null or v_area > 1000 then
    raise exception 'Zoom in to see the heat map' using errcode = '22023';
  end if;
  return query
  with cells as (
    select st_snaptogrid(d.location::geometry, greatest(p_cell, 0.0005, sqrt(v_area) / 100)) as g, count(*)::int as n
    from displays d
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= season_year() - 1
      and d.location && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::geography
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_lit_only or (d.last_lit_at > now() - interval '12 hours'
                              and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at)))
      and (not p_photos or exists (select 1 from photos p where p.id = d.cover_photo_id and p.moderation = 'approved'))
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_id is not null)
    group by 1
  )
  select st_x(c.g), st_y(c.g), c.n from cells c order by c.n desc limit 5000;
end $$;
