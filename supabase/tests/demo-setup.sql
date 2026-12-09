\set ON_ERROR_STOP 1
-- Fingerprints for the demo data tests (test7.sql, test8.sql). Times are left out: they count back from the seeding moment.
set search_path = public, extensions;

-- A few of the columns Supabase's auth.users has and the plain test stub lacks.
alter table auth.users add column aud varchar(255), add column confirmation_token varchar(255),
  add column raw_app_meta_data jsonb;

create function real_fingerprint() returns text language sql stable set search_path = public, extensions as $$
  select md5(concat_ws('|',
    (select string_agg((id, handle, display_name, trust_level)::text, ',' order by id) from profiles where not is_demo),
    (select string_agg((d.*)::text, ',' order by id) from displays d where not is_demo),
    (select string_agg((p.*)::text, ',' order by p.id) from photos p join displays d on d.id = p.display_id where not d.is_demo),
    (select string_agg((c.*)::text, ',' order by c.id) from comments c join displays d on d.id = c.display_id where not d.is_demo),
    (select string_agg((l.*)::text, ',' order by l.display_id, l.user_id) from likes l join displays d on d.id = l.display_id where not d.is_demo),
    (select string_agg((c.*)::text, ',' order by c.id) from checkins c join displays d on d.id = c.display_id where not d.is_demo),
    (select string_agg((u.*)::text, ',' order by u.id) from auth.users u join profiles p on p.id = u.id where not p.is_demo),
    (select count(*)::text from address_points), (select count(*)::text from location_optouts)));
$$;

create function demo_fingerprint() returns text language sql stable set search_path = public, extensions as $$
  select md5(concat_ws('|',
    (select string_agg((id, handle, display_name, trust_level)::text, ',' order by id) from profiles where is_demo),
    (select string_agg((id, slug, season, confirmed_year, title, description, st_astext(location), address, city, zip,
                        address_source, tags, fm_station, hours, created_by, owner_id, status, like_count, comment_count,
                        cover_photo_id, last_lit_at is null, last_dark_at is null)::text, ',' order by id)
       from displays where is_demo),
    (select string_agg((p.id, p.display_id, p.user_id, p.path_full, p.path_thumb, p.moderation)::text, ',' order by p.id)
       from photos p join displays d on d.id = p.display_id where d.is_demo),
    (select string_agg((c.id, c.display_id, c.user_id, c.body)::text, ',' order by c.id)
       from comments c join displays d on d.id = c.display_id where d.is_demo),
    (select string_agg((l.display_id, l.user_id)::text, ',' order by l.display_id, l.user_id)
       from likes l join displays d on d.id = l.display_id where d.is_demo),
    (select string_agg((c.display_id, c.user_id, c.state)::text, ',' order by c.display_id, c.user_id, c.state)
       from checkins c join displays d on d.id = c.display_id where d.is_demo),
    (select string_agg((t.id, t.created_by, t.name, t.travel, t.stops, st_astext(t.start), t.star_count)::text, ',' order by t.id)
       from tours t where t.is_demo)));
$$;

create table real_before as select real_fingerprint() as f;
