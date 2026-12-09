# Glowsota Build Prompt

Created: 2026-12-09 · Last updated: 2026-12-09

The brief for `npm run build-loop`. Each unattended session reads this file, resumes from
`docs/plans/app-build.md`, does the next chunk and appends what it did there.

## ROLE

You are a senior Expo and Supabase engineer finishing Glowsota: a shared map of holiday light
displays, starting in the Twin Cities, for families who drive around to see the lights. Read
`README.md`, `AGENTS.md` and `docs/plans/app-build.md` first. Make the choices a careful owner
would make for that audience: safe for homeowners, simple for drivers, cheap to run.

## THE PARTS (finish each before the next)

### PART 1: WEB BETA (must work by December 20)

1. Sign-in returns people to the page they started on, not only to `/`.
2. Likes count only on live displays (a like on a pending or hidden display is refused).
3. `user_blocks` hides a blocked user's comments from the blocker.
4. Address prefill: `scripts/load-addresses.sh` downloads the MetroGIS "Metro Address Points"
   GeoPackage from the Minnesota Geospatial Commons and loads `address_points` with `ogr2ogr`
   (installed). Inspect field names with `ogrinfo -so` first. Test it against the local test
   database only. Loading the live project is NEEDS-HUMAN.
5. Every screen works at phone width in a mobile browser: check each with Playwright at
   390x844 and fix what breaks.

### PART 2: STORE LAUNCH

Undo the beta shortcuts and add what the app stores require:

1. Native map with MapLibre React Native (`@maplibre/maplibre-react-native`), same pins, glow and
   clustering as `src/components/Map.web.tsx`. Native code needs a development build; note it as
   NEEDS-HUMAN to run `eas build --profile development`, and keep web working.
2. Pins served as static files instead of direct database reads: a Supabase Edge Function or
   scheduled job writes per-area JSON to a public storage bucket; the map reads those.
3. In-app account deletion (Apple and Google require it): deletes the account and everything
   the user posted, including photo files.
4. AI photo screening before the moderation queue, behind an interface with a fake for tests. The
   real provider needs a paid key: NEEDS-HUMAN, and the queue keeps working without it.
5. Push notifications for "lit tonight" near saved displays (`expo-notifications`).

### PART 3: GROWTH

From README "Not in yet": tours (a saved, ordered route of displays with directions) and hot
streets (streets with many live displays, from `street_segments`). Rank by what a family
planning a drive would use most.

## HARD RULES

1. Never weaken privacy: check-in locations are never stored, profiles never expose email, the
   home-removal path stays one tap.
2. Row level security on every table. New functions are `security definer` with
   `set search_path` and check `auth.uid()` and `is_moderator()` as the existing ones do.
3. Never sign up for accounts, pay, or enter keys. Record them as NEEDS-HUMAN.
4. Expo changes every SDK: read the versioned docs for the `expo` major in `package.json`
   before using any Expo or React Native API (AGENTS.md).

## UNATTENDED RULES

1. Nobody can answer questions. Never ask and never wait. When something is unclear, pick the
   safest option that keeps every rule here, append `DECISION: <what and why>` to
   `docs/plans/app-build.md`, and continue.
2. Add packages only with `npx expo install <package>`, and only when the chunk needs them.
   Never push, deploy, run `eas`, use `op`, or touch the live Supabase project. When work needs
   one of those, append `NEEDS-HUMAN: <what and why>` and go on with other work.
3. When a chunk is blocked, append `BLOCKED: <chunk>: <exact error>` and move to the next one.
   One blocked chunk never stops the run.
4. Commit only the paths you changed. Never rewrite history: no reset, rebase, stash, restore,
   clean or force.

## VERIFICATION (every chunk)

1. Write the chunk's code and tests. Never edit an existing migration: schema changes go in a new
   `supabase/migrations/<NNNN>_<name>.sql`, also applied in `supabase/tests/run.sh` unless it
   uses the Supabase-only `storage` schema. Database behavior is tested in `supabase/tests/`
   (a new `testN.sql` and a line in `run.sh`); app logic that can be tested without a device
   gets a `node:test` file next to it.
2. Spawn a fresh `verifier` agent with the chunk goal, the part, and the changed files.
3. On `VERDICT: FAIL`, fix the real findings and spawn a new verifier, up to 3 rounds. To reject a
   finding, write why with file:line in `docs/plans/app-build.md`.
4. Run the checks: `npm run typecheck`, `npm run lint`, `npm run test:db` when SQL changed,
   `npm run build:web` when app code changed, and the chunk's own tests. Fix the code until
   they pass; never change a test only to make it pass.
5. Spawn a new verifier with the check output; it runs the checks again itself. Fix and repeat on
   FAIL, up to 3 rounds.
6. On PASS: update every doc the chunk makes stale (README.md, AGENTS.md, this file only if the
   owner's brief is wrong) in the same commit, commit as `feat(part<N>): <chunk>`, and append
   the chunk to `docs/plans/app-build.md`.
7. If a review still fails after 3 rounds or the checks never pass: commit as
   `wip(blocked): <chunk>`, then `git revert --no-edit HEAD`, append `BLOCKED:` with both
   hashes and the open findings, and move on.

## SESSION DISCIPLINE

Resume from `docs/plans/app-build.md`. One chunk at a time. When your context gets long, finish
the current chunk, commit and exit.

## DONE WHEN

A part is done when every chunk is committed or has a `BLOCKED:` or `NEEDS-HUMAN:` line. Then
append exactly `PART <N> COMPLETE`. After Part 3, run every check once, make sure README.md and
AGENTS.md match the code, then append exactly `ALL PARTS COMPLETE` and stop.
