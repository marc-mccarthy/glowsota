# Glowsota Build Prompt

Created: 2026-12-09 · Last updated: 2026-12-09

The brief for `npm run build-loop`. Each unattended session reads this file, resumes from
`docs/plans/app-build.md`, does the next chunk and appends what it did there.

## ROLE

You are a senior React, Expo web and Supabase engineer and product designer finishing
Glowsota: a Google Maps for Christmas and holiday lights. Families open it to find the best
lights near them, or anywhere they are headed: single houses, big light shows, and whole
streets and neighborhoods where many houses are lit. They see pins and photos, know what is
lit tonight, and get a good drive that sees the most lights from a start to a finish.

The owner's design is `docs/full-build-design.md` (exported from the owner's design doc) and
the conversation behind it is `docs/full-orignal-conversation.md`. Follow the design doc's
product, data model, moderation, home-safety, anti-spam, tours, hot-streets and web sections.
Two owner changes override it for this run:

1. WEB APP ONLY. Build every feature for the web; the native iPhone and Android apps come later
   (LATER, below) and must not be started. Where the design puts a feature in a later phase,
   build its web version now.
2. Not only the Twin Cities: the map, search and tours work anywhere; Twin Cities data
   (MetroGIS addresses and road centerlines) is the first region loaded.

Read `README.md`, `AGENTS.md` and `docs/plans/app-build.md` first.

Make the choices a careful owner would make for that audience: safe for homeowners, simple for
drivers, professional, scalable and cheap to run. Settle design questions yourself with the
DESIGN STANDARDS below; never leave one open. Use only free services with no sign-up for this
run (OpenFreeMap tiles, Photon or Nominatim geocoding within their usage policies, the public
OSRM server for routes); put each behind a small interface so a paid provider can replace it,
and record the swap as a NEEDS-HUMAN line. Services the design names that need a key (OpenAI
moderation, PostHog, Sentry, Geocodio) are built behind interfaces with fakes for tests and stay
off until the key is set (NEEDS-HUMAN).

## THE PARTS (finish each before the next)

### PART 1: WEB BETA FOUNDATION (must work by December 20)

1. Sign-in returns people to the page they started on, not only to `/`.
2. Likes count only on live displays (a like on a pending or hidden display is refused).
3. `user_blocks` hides a blocked user's comments from the blocker.
4. Address prefill: `scripts/load-addresses.sh` downloads the MetroGIS "Metro Address Points"
   GeoPackage from the Minnesota Geospatial Commons and loads `address_points` with `ogr2ogr`
   (installed). Inspect field names with `ogrinfo -so` first. Test it against the local test
   database only. Loading the live project is NEEDS-HUMAN.
5. Unit tests: set up `jest-expo` as the Expo docs for this SDK describe (`npm run test:app`),
   move the existing `node:test` app tests into it, and cover `src/lib/`.
6. Web end-to-end tests with `@playwright/test` (`npm run test:e2e`) against `npm run build:web`
   served locally, with Supabase calls mocked at the network layer: map loads, pin opens a
   display, sign-in gate, add-display form validation, admin gate.
7. CI: `.github/workflows/ci.yml` runs on every push and pull request: install, typecheck, lint,
   `test:app`, `test:loop`, `test:db` (a `postgis/postgis` service container), `build:web`,
   `test:e2e`. Cache npm. It must pass the same commands locally first.

### PART 2: GOOGLE MAPS FOR LIGHTS (the web feature set)

Build these in this order. Each gets unit tests, end-to-end tests and works at 390x844 and
1440x900. The design doc's section for each is the detailed spec.

1. Map-first layout like Google Maps: full-screen night map opening on the user's location; on
   desktop a left side panel, on phones a bottom sheet that drags between peek, half and full.
   The map position and open display live in the URL, so any view can be shared.
2. Search box: addresses and places anywhere (geocoder interface, Photon by default; MetroGIS
   `search_addresses` first inside the Twin Cities), cities and display titles, with
   suggestions as you type; choosing one flies the map there.
3. Near me: "Lit tonight near you" and "Displays near you" lists sorted by distance from the
   browser's location (or the map center when location is refused), with distance, lit state,
   photo thumbnail and likes; list and map stay in sync on hover and select.
4. Filters as chips: lit tonight, season (Christmas first; Halloween, Easter, Fourth of July as
   the design's seasons), the design's tags (drive-by, walk-through, synced to music with FM
   station, ticketed or free), has photos, newly added, most liked, owner-listed, city contest.
5. Display panel per the design's Explore flow: photo carousel with full-screen viewer, address,
   tags, hours, latest lit-tonight check-in, likes, comments, save, share, Directions, Add to
   tour, report, visiting etiquette, owner-first badge.
6. Check-in rules from the design review: dark needs the owner, a trusted user or 2 people
   within 3 hours; check-ins fade after 12 hours; pins not re-confirmed this season dim, and
   drop after 2 seasons.
7. Hot streets and light neighborhoods exactly as the design's SQL describes (materialized view
   refreshed by `pg_cron`, `ST_ClusterDBSCAN` halos), drawn as glowing lines under the pins with
   their own list: "the best streets near you".
8. Route planner, the headline feature. Two modes: the design's tour builder (start, time budget
   30, 60 or 90 minutes, drive or walk, its score formula, greedy then 2-opt), and start to
   finish: the user picks a start and a destination and a maximum detour, and the app picks the
   best-scoring displays and hot streets in a corridor along the way and orders them into the
   shortest drive. Use the routing interface (public OSRM) for real drive times and the road
   path, falling back to the design's straight-line estimate. Draw the route with numbered stops
   and hand it to Google Maps (legs of up to 9 waypoints) or Apple Maps. Unit-test the solver on
   synthetic points with known best answers.
9. Tours: save a planned route to `/tour/[id]`, name it, share it by link, and browse popular
   tours.
10. Social per the design: saves (favorites), follows of displays and neighbors, owner replies
    and comment deletion on their own listing, block hides a user's displays, photos and
    comments everywhere, a profile page with the user's posts, tours and saves.
11. Owner claims and the nightly on/off switch, with hours, per the design.
12. Add a display per the design's flow: "My house" or "A place I saw", address search with
    the snapped pin, tags, hours, up to 6 photos, the design's anti-spam limits in the database.
13. City pages `/mn/[city]` (and a general `/[state]/[city]` for other places) with top
    displays and hot streets; contests as a filter; in-app "Best block in [city]" awards from
    likes and check-ins.
14. Trending tonight and a heat layer of where displays are.
15. Account deletion in the app and on the web: deletes the account and everything the user
    posted, including photo files.
16. Installable web app (PWA): manifest, icons, offline shell, recent map area cached.

### PART 3: WEB LAUNCH, DESIGN AND SCALE

1. Design pass: write `docs/design.md` (tokens, type scale, spacing, components, states) from
   `src/lib/theme.ts`, then bring every screen up to DESIGN STANDARDS, checked with Playwright
   screenshots at 390x844 and 1440x900.
2. Server-rendered public pages per the design's web section (`web.output: "server"`): display,
   city and tour pages with titles, descriptions, Open Graph cover images and `/sitemap.xml`.
3. Pins and lit status served as CDN files per the design review: a scheduled Edge Function
   writes them to a public bucket; the map reloads the status file every 60 seconds and falls
   back to the database call.
4. Night map style file served from the app's own domain, so the tile host can be swapped
   without a release.
5. Moderation per the design: blocked-words list, the AI screen behind an interface (OpenAI key
   NEEDS-HUMAN), trust ladder, reports on displays, photos, comments and profiles, and the admin
   queue covering claims and bans.
6. Scale: seed 100,000 synthetic displays in the local test database, run `EXPLAIN ANALYZE` on
   every map, list, search, hot-street and route query, add the indexes they need, and keep each
   under 50 ms. Keep the map smooth with 100,000 pins.
7. Analytics and errors: PostHog and Sentry behind interfaces, off until their keys are set.
8. Accessibility audit of every screen against WCAG 2.2 AA; fix what fails.
9. CD for the web and database: `.github/workflows/deploy.yml` on pushes to `main` applies
   migrations with `supabase db push`, deploys Edge Functions and the web build with
   `eas deploy --prod`, using the secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`,
   `SUPABASE_PROJECT_REF` and `EXPO_TOKEN`. Adding those secrets is NEEDS-HUMAN; the workflow
   must skip with a clear message when they are missing.

### LATER (not in this run)

Native iPhone and Android apps: MapLibre React Native, EAS build profiles, store submission
pipelines, push notifications, store listings. Do not start these; the web app keeps working
in a phone browser meanwhile.

## DESIGN STANDARDS

1. Night theme first: dark map, warm light accents, text contrast at least 4.5:1 (3:1 for large
   text and icons), measured, not guessed.
2. Touch targets at least 44x44 points; one primary action per screen; thumb-reachable on phones.
3. Follow Apple's Human Interface Guidelines on iOS and Material 3 on Android where they differ;
   the web follows the phone layout below 768 px wide.
4. Every screen has loading, empty, error and signed-out states.
5. Plain, short labels; no jargon. Every image and icon button has an accessibility label.
6. Motion is short (under 250 ms) and respects reduced-motion settings.
7. Pick the option a family in a car at night would find easiest; write it as a `DECISION:`.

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
2. Add packages only with `npx expo install <package>` (`-- --save-dev` for dev tools), and only
   when the chunk needs them. Never push, deploy, run `eas`, use `op`, or touch the live
   Supabase project. When work needs one of those, append `NEEDS-HUMAN: <what and why>` and go
   on with other work.
3. When a chunk is blocked, append `BLOCKED: <chunk>: <exact error>` and move to the next one.
   One blocked chunk never stops the run.
4. Commit only the paths you changed. Never rewrite history: no reset, rebase, stash, restore,
   clean or force.

## VERIFICATION (every chunk)

1. Write the chunk's code and tests. Never edit an existing migration: schema changes go in a new
   `supabase/migrations/<NNNN>_<name>.sql`, also applied in `supabase/tests/run.sh` unless it
   uses the Supabase-only `storage` schema. Database behavior is tested in `supabase/tests/`
   (a new `testN.sql` and a line in `run.sh`); app logic gets unit tests; user flows get
   end-to-end tests once Part 1 chunk 7 exists.
2. Spawn a fresh `verifier` agent with the chunk goal, the part, and the changed files.
3. On `VERDICT: FAIL`, fix the real findings and spawn a new verifier, up to 3 rounds. To reject a
   finding, write why with file:line in `docs/plans/app-build.md`.
4. Run the checks: `npm run typecheck`, `npm run lint`, `npm run test:db` when SQL changed,
   `npm run build:web` and `npm run test:e2e` when app code changed (once they exist), and the
   chunk's own tests. Fix the code until they pass; never change a test only to make it pass.
5. Spawn a new verifier with the check output; it runs the checks again itself. Fix and repeat on
   FAIL, up to 3 rounds.
6. On PASS: update every doc the chunk makes stale (README.md, AGENTS.md, docs/design.md) in the
   same commit, commit as `feat(part<N>): <chunk>`, and append the chunk to
   `docs/plans/app-build.md`.
7. If a review still fails after 3 rounds or the checks never pass: commit as
   `wip(blocked): <chunk>`, then `git revert --no-edit HEAD`, append `BLOCKED:` with both
   hashes and the open findings, and move on.

## SESSION DISCIPLINE

Resume from `docs/plans/app-build.md`. One chunk at a time. When your context gets long, finish
the current chunk, commit and exit.

## DONE WHEN

A part is done when every chunk is committed or has a `BLOCKED:` or `NEEDS-HUMAN:` line. Then
append exactly `PART <N> COMPLETE`. After Part 3, run every check once, make sure README.md,
AGENTS.md and docs/design.md match the code, gather every open `NEEDS-HUMAN:` line into one
`## Owner checklist` section at the end of `docs/plans/app-build.md`, then append exactly
`ALL PARTS COMPLETE` and stop.
