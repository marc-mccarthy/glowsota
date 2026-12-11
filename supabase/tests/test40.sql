\set ON_ERROR_STOP 1
set search_path = public, extensions;

-- Cron history (0049): clear_cron_history() keeps a week of pg_cron run records. The test database has no pg_cron,
-- so a stand-in cron.job_run_details is made inside a transaction and rolled back.
begin;
create schema cron;
create table cron.job_run_details (runid bigint primary key, end_time timestamptz);
insert into cron.job_run_details values (1, now() - interval '8 days'), (2, now() - interval '6 days'), (3, null);
select clear_cron_history();
select t('run records older than a week are deleted, newer and unfinished ones stay',
  (select array_agg(runid order by runid) from cron.job_run_details) = array[2, 3]::bigint[]);
rollback;

select t('the API roles cannot clear the run history',
  not has_function_privilege('anon', 'clear_cron_history()', 'execute')
  and not has_function_privilege('authenticated', 'clear_cron_history()', 'execute'));
