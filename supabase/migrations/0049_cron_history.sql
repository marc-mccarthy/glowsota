-- pg_cron writes a run record per job run (about 1,440 a day from the every-minute jobs); keep one week of them.
create or replace function public.clear_cron_history()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from cron.job_run_details where end_time < now() - interval '7 days';
end;
$$;

revoke execute on function public.clear_cron_history() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('clear-cron-history', '17 4 * * *', 'select public.clear_cron_history()');
  else
    raise notice 'pg_cron is not installed: run clear_cron_history() by hand';
  end if;
end $$;
