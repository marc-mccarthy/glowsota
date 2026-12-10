set search_path = public, extensions;

-- Trending tonight and the heat layer of where displays are.

create index if not exists likes_recent on likes (created_at);
create index if not exists checkins_created on checkins (created_at);
create index if not exists comments_created on comments (created_at);

-- Live displays that at least 2 different people other than the poster and the owner starred,
-- checked in lit or commented on in the last 24 hours, and how many. Definer, as stars and
-- check-ins are private; it gives counts only, and never a single person's visit.
create or replace function recent_people()
returns table (display_id uuid, people int)
language sql stable security definer
set search_path = public
as $$
  select a.display_id, count(distinct a.user_id)::int
  from (
    select l.display_id, l.user_id from likes l where l.created_at > now() - interval '24 hours'
    union all
    select c.display_id, c.user_id from checkins c where c.state = 'lit' and c.created_at > now() - interval '24 hours'
    union all
    select m.display_id, m.user_id from comments m where m.status = 'approved' and m.created_at > now() - interval '24 hours'
  ) a
  join displays d on d.id = a.display_id and d.status = 'live'
  where a.user_id is distinct from d.created_by and a.user_id is distinct from d.owner_id
  group by a.display_id
  having count(distinct a.user_id) >= 2;
$$;
revoke execute on function recent_people() from public;
grant execute on function recent_people() to anon, authenticated;

-- Displays near a point that are busy today (recent_people) and not reported dark tonight,
-- by the one ranking score, then the most people. Reads as the caller, like nearby_displays, so
-- blocks and policies apply.
create or replace function trending_near(
  p_lng float8, p_lat float8, p_miles float8 default 5, p_season season default 'christmas',
  p_tags text[] default '{}', p_lit_only boolean default false, p_photos boolean default false,
  p_new boolean default false, p_owner boolean default false, p_limit int default 5)
returns table (id uuid, slug text, title text, lng float8, lat float8, lit_state text,
               confirmed boolean, like_count int, thumb text, meters float8, people int)
language sql stable
set search_path = public, extensions
as $$
  with here as (select st_point(p_lng, p_lat, 4326)::geography as g),
  busy as (select r.display_id, r.people from recent_people() r),
  near as (
    select d.*, p.path_thumb, b.people, coalesce(sc.score, 0) as score,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
             else 'unknown'
           end as lit,
           st_distance(d.location, here.g) as dist
    from busy b
    join displays d on d.id = b.display_id
    cross join here
    left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
    left join display_scores sc on sc.display_id = d.id
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= season_year() - 1
      and st_dwithin(d.location, here.g, least(greatest(p_miles, 0), 25) * 1609.344)
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_photos or p.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_id is not null)
  )
  select n.id, n.slug, n.title, st_x(n.location::geometry), st_y(n.location::geometry),
         n.lit, n.confirmed_year >= season_year(), n.like_count, n.path_thumb, n.dist, n.people
  from near n
  where n.lit <> 'dark' and (not p_lit_only or n.lit = 'lit')
  order by n.score desc, n.people desc, n.dist, n.id
  limit least(greatest(p_limit, 1), 20);
$$;
grant execute on function trending_near(float8, float8, float8, season, text[], boolean, boolean, boolean, boolean, int) to anon, authenticated;

-- The displays in view that match the map's filters, counted by grid cell (in degrees, at least
-- about 50 m), for the heat layer. Reads as the caller.
create or replace function display_heat(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8, p_cell float8,
  p_season season default 'christmas', p_tags text[] default '{}', p_lit_only boolean default false,
  p_photos boolean default false, p_new boolean default false, p_owner boolean default false)
returns table (lng float8, lat float8, n int)
language sql stable
set search_path = public, extensions
as $$
  with cells as (
    select st_snaptogrid(d.location::geometry, greatest(p_cell, 0.0005)) as g, count(*)::int as n
    from displays d
    left join photos p on p.id = d.cover_photo_id and p.moderation = 'approved'
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= season_year() - 1
      and d.location && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::geography
      and d.tags @> coalesce(p_tags, '{}')
      and (not p_lit_only or (d.last_lit_at > now() - interval '12 hours'
                              and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at)))
      and (not p_photos or p.path_thumb is not null)
      and (not p_new or d.created_at > now() - interval '7 days')
      and (not p_owner or d.owner_id is not null)
    group by 1
  )
  select st_x(c.g), st_y(c.g), c.n from cells c order by c.n desc limit 5000;
$$;
grant execute on function display_heat(float8, float8, float8, float8, float8, season, text[], boolean, boolean, boolean, boolean) to anon, authenticated;
