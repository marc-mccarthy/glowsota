-- Search box: display titles, and address search for signed-out visitors too.
create index displays_title_trgm on displays using gin (lower(title) extensions.gin_trgm_ops);

-- Runs as the caller, like displays_in_bbox, so the displays read policy applies.
create or replace function search_displays(
  p_query text, p_lng float8 default null, p_lat float8 default null, p_season season default 'christmas')
returns table (slug text, title text, city text, lng float8, lat float8)
language sql stable
set search_path = public, extensions
as $$
  with q as (
    select replace(replace(replace(lower(trim(p_query)), '\', '\\'), '%', '\%'), '_', '\_') as pattern,
           char_length(trim(p_query)) as len
  )
  select d.slug, d.title, d.city, st_x(d.location::geometry), st_y(d.location::geometry)
  from displays d, q
  where q.len >= 3
    and d.status = 'live'
    and d.season = p_season
    and d.confirmed_year >= extract(year from now())::int - 1
    and lower(d.title) like '%' || q.pattern || '%'
  order by lower(d.title) like q.pattern || '%' desc,
           case when p_lng is null or p_lat is null then 0
                else d.location <-> st_point(p_lng, p_lat, 4326)::geography end,
           d.like_count desc,
           d.title
  limit 5;
$$;

grant execute on function search_displays(text, float8, float8, season) to anon, authenticated;
grant execute on function search_addresses(text, float8, float8) to anon;
