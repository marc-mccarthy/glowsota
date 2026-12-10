-- /sitemap.xml (worker/index.mjs): the public display pages the map shows, and the city pages that list them.
-- Demo rows are DEV-only test data and never go to search engines. One jsonb value, so the API's row cap
-- does not cut the list; a sitemap file holds at most 50,000 links.
create or replace function sitemap_entries()
returns jsonb
language sql stable security definer
set search_path = public
as $$
  with shown as (
    select d.slug, d.state, d.city_slug, d.season, d.like_count
    from displays d
    where d.status = 'live' and not d.is_demo and d.confirmed_year >= season_year() - 1
  )
  select jsonb_build_object(
    'displays', coalesce((select jsonb_agg(slug order by like_count desc, slug)
                          from (select slug, like_count from shown order by like_count desc, slug limit 45000) top), '[]'),
    'cities', coalesce((select jsonb_agg(path order by path)
                        from (select distinct lower(state) || '/' || city_slug as path from shown
                              where season = 'christmas' and state is not null and city_slug is not null) c), '[]'));
$$;
grant execute on function sitemap_entries() to anon, authenticated;
