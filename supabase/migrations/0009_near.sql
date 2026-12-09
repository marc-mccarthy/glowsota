-- Near me: nearest displays from a point, and one private home point per person.

-- Runs as the caller, like displays_in_bbox and search_displays, so the displays read policy applies.
create or replace function nearby_displays(
  p_lng float8, p_lat float8, p_miles float8 default 5, p_lit_only boolean default false,
  p_limit int default 20, p_season season default 'christmas')
returns table (id uuid, slug text, title text, lng float8, lat float8,
               lit_state text, confirmed boolean, like_count int, thumb text, meters float8)
language sql stable
set search_path = public, extensions
as $$
  with here as (select st_point(p_lng, p_lat, 4326)::geography as g),
  near as (
    select d.*,
           case
             when d.last_lit_at > now() - interval '12 hours'
                  and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
             when d.last_dark_at > now() - interval '12 hours' then 'dark'
             else 'unknown'
           end as lit,
           st_distance(d.location, here.g) as dist
    from displays d, here
    where d.status = 'live'
      and d.season = p_season
      and d.confirmed_year >= extract(year from now())::int - 1
      and st_dwithin(d.location, here.g, least(greatest(p_miles, 0), 25) * 1609.344)
  )
  select n.id, n.slug, n.title, st_x(n.location::geometry), st_y(n.location::geometry),
         n.lit, n.confirmed_year >= extract(year from now())::int, n.like_count, p.path_thumb, n.dist
  from near n
  left join photos p on p.id = n.cover_photo_id and p.moderation = 'approved'
  where not p_lit_only or n.lit = 'lit'
  order by n.dist, n.id
  limit least(greatest(p_limit, 1), 50);
$$;

grant execute on function nearby_displays(float8, float8, float8, boolean, int, season) to anon, authenticated;

-- No policies: only the owner reaches their home, through the functions below. Moderators cannot read it.
create table homes (
  user_id uuid primary key references profiles on delete cascade,
  lng float8 not null check (lng between -180 and 180),
  lat float8 not null check (lat between -90 and 90),
  updated_at timestamptz not null default now()
);
alter table homes enable row level security;
revoke all on homes from anon, authenticated;

create or replace function my_home()
returns table (lng float8, lat float8)
language sql stable security definer
set search_path = public
as $$
  select h.lng, h.lat from homes h where h.user_id = auth.uid();
$$;

create or replace function set_home(p_lng float8, p_lat float8)
returns void language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to save your home'; end if;
  insert into homes (user_id, lng, lat) values (auth.uid(), p_lng, p_lat)
  on conflict (user_id) do update set lng = excluded.lng, lat = excluded.lat, updated_at = now();
end;
$$;

create or replace function clear_home()
returns void language sql security definer
set search_path = public
as $$
  delete from homes where user_id = auth.uid();
$$;

revoke execute on function my_home(), set_home(float8, float8), clear_home() from public, anon;
grant execute on function my_home(), set_home(float8, float8), clear_home() to authenticated;
