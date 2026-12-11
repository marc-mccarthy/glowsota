#!/usr/bin/env bash
# Makes a fresh database $1 with every migration the local tests use (Supabase-only storage migrations are skipped).
set -euo pipefail
cd "$(dirname "$0")"
DB=$1
dropdb --if-exists "$DB"; createdb "$DB"
# One psql call per file, as Supabase applies each migration in its own session, so a search path set in one never leaks into the next.
for f in stubs.sql ../migrations/0001_init.sql ../migrations/0003_likes_live_only.sql ../migrations/0004_block_comments.sql ../migrations/0005_table_grants.sql ../migrations/0006_demo.sql ../migrations/0008_search.sql ../migrations/0009_near.sql ../migrations/0010_places.sql ../migrations/0011_stars.sql ../migrations/0013_filters.sql ../migrations/0014_display_saved.sql ../migrations/0015_checkin_rules.sql ../migrations/0016_hot_streets.sql ../migrations/0017_display_source.sql ../migrations/0018_routes.sql ../migrations/0019_tours.sql ../migrations/0020_social.sql ../migrations/0021_reserved_names.sql ../migrations/0022_owner_claims.sql ../migrations/0024_add_display.sql ../migrations/0025_city_pages.sql ../migrations/0026_trending_heat.sql ../migrations/0027_count_revivals.sql ../migrations/0028_city_page_fixes.sql ../migrations/0029_trending_fixes.sql ../migrations/0030_hide_posters.sql ../migrations/0032_delete_account.sql ../migrations/0033_delete_account_fixes.sql ../migrations/0034_delete_account_followups.sql ../migrations/0035_sitemap.sql ../migrations/0036_map_files.sql ../migrations/0037_moderation.sql ../migrations/0038_tonight.sql ../migrations/0039_date_night.sql ../migrations/0040_scale.sql ../migrations/0041_insert_columns.sql ../migrations/0042_held_comments.sql ../migrations/0043_word_checks.sql ../migrations/0044_held_cover.sql ../migrations/0045_ban_reports.sql ../migrations/0046_tour_reports.sql ../migrations/0047_claim_queue_wording.sql ../migrations/0048_cover_first.sql ../migrations/0049_cron_history.sql; do
  psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"
done
