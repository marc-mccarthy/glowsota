-- A deleted tour's open reports close with it, so the moderation queue never keeps a report with nothing to act on.
create function close_tour_reports() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update reports set resolved_at = now()
   where target_type = 'tour' and target_id = old.id::text and resolved_at is null;
  return old;
end $$;
revoke execute on function close_tour_reports() from public, anon, authenticated;

create trigger tours_close_reports after delete on tours for each row execute function close_tour_reports();

update reports r set resolved_at = now()
 where r.target_type = 'tour' and r.resolved_at is null
   and not exists (select 1 from tours t where t.id::text = r.target_id);
