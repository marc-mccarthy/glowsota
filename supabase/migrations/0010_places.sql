-- Places imported from a public guide (scripts/load-places.mjs). `source` names the guide and
-- `source_id` its own id, so a re-import updates the same row; user-posted displays have neither.
alter table displays
  add column source text,
  add column source_id text,
  add column website text check (website ~ '^https?://'),
  add column starts_on date,
  add column ends_on date,
  add column light_count bigint check (light_count >= 0),
  add column cost text check (char_length(cost) <= 80),
  add constraint displays_source_pair check ((source is null) = (source_id is null)),
  add constraint displays_source_unique unique (source, source_id);
