\set ON_ERROR_STOP 1
-- After scripts/seed-demo.mjs --remove (run.sh).
set search_path = public, extensions;

select t('--remove deletes every demo row',
  (select count(*) = 0 from displays where is_demo) and (select count(*) = 0 from profiles where is_demo)
  and (select count(*) = 0 from auth.users where email like '%@demo.glowsota.invalid')
  and (select count(*) = 0 from photos where path_full like 'demo/%')
  and (select count(*) = 0 from tours where is_demo) and (select count(*) = 0 from tour_stars s join profiles p on p.id = s.user_id where p.is_demo));
select t('--remove leaves every real row as it was', (select real_fingerprint() = f from real_before));
select t('the star and comment triggers are back on after --remove',
  (select bool_and(tgenabled = 'O') from pg_trigger
   where tgname in ('likes_count', 'comments_count', 'comments_limit')));
