-- Same as 0058's due_pushes, except that a lit display the person follows never alerts them again through a tour.
set search_path = public, extensions;

create or replace function due_pushes() returns table (token text, title text, body text, url text)
language sql security definer
set search_path = public, extensions
as $$
  with lit as (
    select d.id, d.slug, d.title, d.created_by, d.owner_id, d.home_of
    from displays d
    where d.status = 'live' and d.last_lit_at > now() - interval '30 minutes'
      and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at)
  ),
  wanted as (
    select f.user_id, 'display' as kind, l.id as target_id, l.title, 'The lights are on tonight.' as body,
           '/d/' || l.slug as url, l.id as display_id, l.created_by, l.owner_id, l.home_of, null::uuid as tour_by
    from lit l join display_follows f on f.display_id = l.id
    union all
    select u.user_id, 'tour', t.id, t.name, 'A stop on this tour is lit tonight.', '/tour/' || t.id, l.id, l.created_by, l.owner_id, l.home_of, t.created_by
    from lit l
    join tours t on t.stops @> jsonb_build_array(jsonb_build_object('kind', 'display', 'id', l.id::text))
    cross join lateral (select t.created_by as user_id union select ts.user_id from tour_stars ts where ts.tour_id = t.id) u
  ),
  picked as (
    select distinct on (w.user_id, w.kind, w.target_id) w.user_id, w.kind, w.target_id, w.title, w.body, w.url
    from wanted w
    where w.user_id is distinct from w.owner_id
      and exists (select 1 from push_tokens p
                  where p.user_id = w.user_id and case w.kind when 'display' then p.follows else p.tours end)
      and not exists (select 1 from checkins c
                      where c.display_id = w.display_id and c.user_id = w.user_id and c.state = 'lit'
                        and c.created_at > now() - interval '12 hours')
      -- As in 0030, a block never hides a home, or the missing alert would show whose home it is.
      and not exists (select 1 from user_blocks b
                      where b.blocker_id = w.user_id
                        and ((w.home_of is null and b.blocked_id = w.created_by) or b.blocked_id = w.tour_by))
      and not exists (select 1 from push_sent s
                      where s.user_id = w.user_id and s.kind = w.kind and s.target_id = w.target_id
                        and s.sent_at > now() - interval '12 hours')
      -- A stop the person follows, with display alerts on, is told once, as the display, not again through a tour.
      and not (w.kind = 'tour'
               and exists (select 1 from display_follows f where f.user_id = w.user_id and f.display_id = w.display_id)
               and exists (select 1 from push_tokens p where p.user_id = w.user_id and p.follows))
    order by w.user_id, w.kind, w.target_id
  ),
  marked as (
    insert into push_sent (user_id, kind, target_id)
    select user_id, kind, target_id from picked
    on conflict (user_id, kind, target_id) do update set sent_at = now()
    returning user_id, kind, target_id
  )
  select p.token, k.title, k.body, k.url
  from picked k
  join marked m using (user_id, kind, target_id)
  join push_tokens p on p.user_id = k.user_id and case k.kind when 'display' then p.follows else p.tours end
  order by p.token, k.url;
$$;

revoke execute on function due_pushes() from public, anon, authenticated;
