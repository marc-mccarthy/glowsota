# Lit & Found Build Prompt

Created: 2026-12-09 · Last updated: 2026-12-10

The brief for `pnpm build-loop`. Each unattended session reads this file, resumes from
`docs/plans/app-build.md`, does the next chunk and appends what it did there.

## ROLE

You are a senior React, Expo web and Supabase engineer and product designer finishing
Glowsota: a Google Maps for Christmas and holiday lights. Families open it to find the best
lights near them, or anywhere they are headed: single houses, big light shows, and whole
streets and neighborhoods where many houses are lit. They see pins and photos, know what is
lit tonight, and get a good drive that sees the most lights from a start to a finish.

Most people will use it on a phone, in a car or on a sidewalk at night, the way they use Google
Maps. Build the web app phone-first (390x844 is the main layout; desktop is the wide version of
it) so the native apps that follow can reuse every screen. Every feature must be something a
family heading out to see lights would actually use; skip anything that is not. Keep each one as
simple as it can be, and make the whole app feel like one polished product.

The owner's design is `docs/full-build-design.md` (exported from the owner's design doc) and
the conversation behind it is `docs/full-orignal-conversation.md`. Follow the design doc's
product, data model, moderation, home-safety, anti-spam, tours, hot-streets and web sections.
Two owner changes override it for this run:

1. ALL THREE PLATFORMS. Web ships first, and iPhone and Android store apps follow in about two
   weeks from the same codebase (PART 4). Build every feature so it works on all three: shared
   logic in `src/lib/`, platform files (`.web.tsx`, `.native.tsx`) only where the platform truly
   differs, such as the map. Where the design puts a feature in a later phase, build it now.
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

FIRST, before the next chunk: do every ORCHESTRATOR REQUEST below that `docs/plans/app-build.md`
does not yet mark done. The owner's session writes this list, because loop sessions cannot receive
its messages. Mark each one done in the log as `Done: orchestrator request <N>: <what>`; the owner's
session then removes it from here.

ORCHESTRATOR REQUESTS

2. Chunk 14 review fixes, as one commit `fix(part2): add a display review fixes`, with tests that
   fail first. An independent expert review of 00dcbc5 found these, confirmed against the code:
   1. Medium, `src/app/add.tsx:144`: the SearchBox gets `near={form.spot}`, which is empty before a
      pin exists, so the first search skips the MetroGIS address search (`src/lib/search.ts:30`)
      and Photon gets no location bias (`src/lib/geocoder.ts:64`). Pass the map center, or a Twin
      Cities default, when there is no pin.
   2. Medium, home safety, `src/lib/geocoder.ts:45` and `src/app/add.tsx:84-85`: Photon `street`
      results become kind `address`, and `chooseSearched` snaps to the nearest address point and
      fills that house's address, so picking "Maple St" posts a random house. Only house-level
      results snap and fill the form; a street only moves the map.
   3. Low, `src/app/add.tsx:63`: a tap or drag still copies the nearest address, overwriting an
      address the person typed. Fill it only when it is empty or came from a lookup.
   4. Low, `src/lib/addDisplay.ts:43-44`: `placeFields` never clears the ZIP, so a stale ZIP is
      posted; local results put "Minneapolis 55401" in the detail, so the city can keep the ZIP.
      Clear the ZIP and keep city and ZIP apart (chunk 15's state comes from the ZIP).
   5. Low, `0024_add_display.sql:70`: bringing a dropped display back is an update the 5-a-day
      limit does not count. `0024` is on DEV, so fix it in a new migration.
   6. Tests: `test20.sql` only checks that the advisory lock appears in the function's source; the
      sixth-display and long-hours tests use `fails()` instead of the exact message; `place()` and
      `chooseSearched` have no unit tests (move that logic into `src/lib/addDisplay.ts`).
   7. The design's "Take or pick photos": the form only picks from the library; add the camera.
3. Home safety, before chunk 14 reaches PROD: do the OPEN item for Part 3 chunk 6 now (log lines
   824 and 893). Checked on DEV: an anonymous REST call
   `GET /rest/v1/displays?select=created_by` returns the poster's id, and profile ids map to public
   handles, so anyone can tie a handle to the house its owner posted as "My house". The grant is
   `0005_table_grants.sql:3` and the read policy `0020_social.sql:15-17`. Withhold
   `displays.owner_id` and `displays.created_by`, `photos.user_id` and `comments.user_id` from the
   API roles (column grants), move every app read that needs them into functions (for example
   `display_detail`, which then runs with owner rights and keeps its own checks), and stop public
   photo paths from starting with the uploader's id for new uploads. Database tests prove an
   anonymous and a signed-in caller cannot read those columns. Commit as
   `fix(part2): hide who posted each display, photo and comment from the API`.
4. Chunk 15 review fixes (from an independent review of 1664fde), one commit, after request 3:
   1. Medium, `supabase/tests/test21.sql:37-39`: the pending, dropped and Halloween displays sit on
      Glow St, which already qualifies, so removing the `status`, `confirmed_year` or `season`
      filters in `0025_city_pages.sql:114-115, 139-146` still passes. Put them on a segment with no
      other display and assert `city_streets` leaves it out; add stars to a dropped display and
      assert `best_block` ignores them.
   2. Medium, `0025_city_pages.sql:39, 48`: only ", XX" with a comma is read as a state, so
      "Minneapolis MN", "Minneapolis, Minnesota" and "Minneapolis 55401" each get their own page,
      and "Minneapolis, NE" (Northeast) becomes Nebraska over its 554xx ZIP. Clean the city in
      `create_display` (strip a trailing ZIP and a state name or code, with or without a comma),
      and trust a state suffix over the ZIP only for guide rows or when there is no ZIP.
   3. Low, `src/components/DisplayView.tsx:174`: "More lights in X" shows on any live display, but
      the city page lists only current Christmas displays, so a Halloween or dropped display links
      to a page without it. Return an `on_city_page` flag from `display_detail` and show the link
      only then.
   4. Low, `0025_city_pages.sql:110-116, 136-146`: `city_streets` and `best_block` scan every
      `hot_streets` row of the season on each page view. Start from the `displays_city` index
      (distinct `street_segment_id` for the city) and join `hot_streets` on `(id, season)`.
5. Chunk 16 review fixes (from an independent review of 627d3ee), one commit, after request 4:
   1. Medium, `0026_trending_heat.sql:12-28, 46`: `recent_people()` recounts every star, lit
      check-in and comment of the last 24 hours on every `trending_near` call, and the map asks
      again every 5 minutes and on every move of about 100 m. Keep the counts in a small table
      that `pg_cron` refreshes every 5 minutes, as `display_scores` does, and read that.
   2. Medium, `0026_trending_heat.sql:81-105`: `display_heat` counts every display in any area a
      caller asks for before its `limit 5000`, and joins photos even when the photo filter is off;
      anyone can call it for the whole world. Refuse very large areas or raise the smallest cell
      with the area, and join photos only when `p_photos` is on.
   3. Medium, `0026_trending_heat.sql:19-23`: "tonight" is the last 24 hours, so at 6 PM the
      count is mostly last night's crowd under a "people today" label. Count from the most recent
      noon in `America/Chicago`, or label the rows "in the last 24 hours"; log which as a DECISION.
   4. Low, `0026_trending_heat.sql:26`: no test covers the rule that an owner's own activity does
      not count (no display in `test22.sql` has an `owner_id`). Add one.
   5. Low, `src/app/index.tsx` (the heat query): it still runs at zoom 17 and up, where the layer
      is not drawn. Enable it only below zoom 17.

PROD stays at migration 0023 until requests 2 to 5 are done and reviewed; the owner's session then
migrates and deploys it.

### PART 1: WEB BETA FOUNDATION (must work by December 20)

1. Sign-in returns people to the page they started on, not only to `/`.
2. Likes count only on live displays (a like on a pending or hidden display is refused).
3. `user_blocks` hides a blocked user's comments from the blocker.
4. Address prefill: `scripts/load-addresses.sh` downloads the MetroGIS "Metro Address Points"
   GeoPackage from the Minnesota Geospatial Commons and loads `address_points` with `ogr2ogr`
   (installed). Inspect field names with `ogrinfo -so` first. Test it against the local test
   database only. Loading the live project is NEEDS-HUMAN.
5. Unit tests: set up `jest-expo` as the Expo docs for this SDK describe (`pnpm test:app`),
   move the existing `node:test` app tests into it, and cover `src/lib/`.
6. Web end-to-end tests with `@playwright/test` (`pnpm test:e2e`) against `pnpm build:web`
   served locally, with Supabase calls mocked at the network layer: map loads, pin opens a
   display, sign-in gate, add-display form validation, admin gate.
7. CI: `.github/workflows/ci.yml` runs on every push and pull request: install, typecheck, lint,
   `test:app`, `test:loop`, `test:db` (a `postgis/postgis` service container), `build:web`,
   `test:e2e`. Cache the package store. It must pass the same commands locally first.

### PART 2: GOOGLE MAPS FOR LIGHTS (the web feature set)

Build these in this order. Each gets unit tests, end-to-end tests and works at 390x844 and
1440x900. The design doc's section for each is the detailed spec.

1. Map-first layout like Google Maps: full-screen night map opening on the user's location; on
   desktop a left side panel, on phones a bottom sheet that drags between peek, half and full.
   The map position and open display live in the URL, so any view can be shared.
2. Demo data, so every later chunk is built and tested against a full, realistic map.
   `scripts/seed-demo.mjs <database URL> [--count N] [--remove]` (default 5,000; works from
   1,000 to 20,000) writes demo displays from a fixed random seed, so the same input gives the
   same rows. Displays sit on real `address_points` rows when that table is loaded, otherwise
   on generated points along real-looking street grids across the Twin Cities metro, and they
   cluster the way real neighborhoods do, so hot streets and light neighborhoods appear. Each
   display gets a title and a description in the voice of the person who posted it, tags, hours,
   1 or 2 approved photos, stars, comments and a mix of lit-tonight check-ins, from about 200
   demo accounts. Photos come from a pool of about 48 night photos of houses, yards, streets
   and light shows made with Antigravity (TOOLS AND TEAM), stored once under `demo/` in the
   photo bucket and shared by many displays; photo and account clean-up never deletes a
   `demo/` file. Every demo row is marked as demo, and `--remove` deletes all of them and
   nothing else. Database tests: the same seed gives the same rows, the counts are right, the
   rows obey every policy, and `--remove` leaves real rows alone. Seed the local test database
   with 20,000 to check speed. Demo data goes only on the DEV project, never PROD; loading DEV is
   the orchestrator's job, not the loop's.
3. Search box: addresses and places anywhere (geocoder interface, Photon by default; MetroGIS
   `search_addresses` first inside the Twin Cities), cities and display titles, with
   suggestions as you type; choosing one flies the map there.
4. Near me: "Lit tonight near you" and "Displays near you" lists sorted by distance from the
   browser's location (or the map center when location is refused), with distance, lit state,
   photo thumbnail and stars; list and map stay in sync on hover and select. A distance chip
   (1, 3, 5, 10 or 25 miles) and a "From" chip (my location, home, the map center, or a searched
   place). Home is one private point a signed-in person saves; nobody else can ever read it.
5. Stars: the existing one-tap like becomes a star (an upvote: one per person per display, tap
   again to remove), shown as "★ 128" on pins, lists and the display panel. Rankings ("Top
   rated", the route planner's "Most popular" goal, city pages, trending) all use one score in
   SQL: stars, plus lit-tonight check-ins this season, plus a small boost for photos, with older
   activity counting less. Unit- and database-test the score's ordering.
   Starring and lit/dark check-ins need no email: the first tap signs the visitor in
   anonymously (`supabase.auth.signInAnonymously`, with Cloudflare Turnstile when its site key
   is set), because Supabase sends sign-in emails only to the project team until an email
   sender is connected. Anonymous accounts may star and check in only; posting displays,
   photos, comments, reports and claims still need an email account. Enforce that in row level
   security (`auth.jwt() ->> 'is_anonymous'`), with database tests that an anonymous user is
   refused each of those. PROD keeps anonymous sign-in switched off until this chunk is live.
6. Filters as chips: lit tonight, season (Christmas first; Halloween, Easter, Fourth of July as
   the design's seasons), the design's tags (drive-by, walk-through, synced to music with FM
   station, ticketed or free), has photos, newly added, top rated, owner-listed, city contest.
7. Display panel per the design's Explore flow: photo carousel with full-screen viewer, address,
   tags, hours, latest lit-tonight check-in, star, comments, save, share, Directions, Add to
   tour, report, visiting etiquette, owner-first badge.
8. Check-in rules from the design review: dark needs the owner, a trusted user or 2 people
   within 3 hours; check-ins fade after 12 hours; pins not re-confirmed this season dim, and
   drop after 2 seasons.
9. Hot streets and light neighborhoods exactly as the design's SQL describes (materialized view
   refreshed by `pg_cron`, `ST_ClusterDBSCAN` halos), drawn as glowing lines under the pins with
   their own list: "the best streets near you".
10. Route planner, the headline feature. One "Plan a lights route" sheet, plus a "Best route
    here" button on the map that plans for the current view in one tap.
    - Where: this map area (the visible bounds, at any zoom), around me, around home, around a
      searched place (with the 1 to 25 mile distance chip), or start to finish (a start, a
      destination and a maximum detour; displays and hot streets in a corridor along the way).
    - Goal: "Most popular" (the highest total score from chunk 5) or "Most lights" (the most lit
      displays and hot-street houses seen per minute, so dense streets win).
    - Time: 30, 60 or 90 minutes or no limit; drive or walk.
    - Solver: the design's tour builder (greedy then 2-opt) with the goal's score. Use the
      routing interface (public OSRM) for real drive times and the road path, falling back to
      the design's straight-line estimate. Show numbered stops, minutes, miles and how many
      displays you will pass, and hand the route to Google Maps (legs of up to 9 waypoints) or
      Apple Maps.
    - Unit-test the solver on synthetic points with known best answers for each goal, and
      end-to-end test every "Where" mode against the demo data.
11. Tours: save a planned route to `/tour/[id]`, name it, share it by link, and browse popular
    tours.
12. Social per the design: saves (favorites), follows of displays and neighbors, owner replies
    and comment deletion on their own listing, block hides a user's displays, photos and
    comments everywhere, a profile page with the user's posts, tours, saves and home.
13. Owner claims and the nightly on/off switch, with hours, per the design.
14. Add a display per the design's flow: "My house" or "A place I saw", address search with
    the snapped pin, a title and a description in the poster's own words, tags, hours, up to 6
    photos, the design's anti-spam limits in the database.
15. City pages `/mn/[city]` (and a general `/[state]/[city]` for other places) with top
    displays and hot streets; contests as a filter; in-app "Best block in [city]" awards from
    stars and check-ins.
16. Trending tonight and a heat layer of where displays are.
17. Account deletion in the app and on the web: deletes the account and everything the user
    posted, including photo files.
18. Installable web app (PWA): manifest, icons (made with Antigravity), offline shell, recent
    map area cached.

### PART 3: WEB LAUNCH, DESIGN AND SCALE

1. Design pass with the `impeccable` skill: write `docs/design.md` (tokens, type scale, spacing,
   components, states) from `src/lib/theme.ts`, then critique and polish every screen up to
   DESIGN STANDARDS against the demo data, checked with Playwright screenshots at 390x844 and
   1440x900. Replace placeholder art with Antigravity assets: app icon, map pin and cluster
   sprites, empty-state and onboarding illustrations, and share images.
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
9. CD: the orchestrator builds it (`docs/plans/dev-prod-split.md`): a `deploy` job in `ci.yml`
   that migrates and deploys DEV from feature-branch pushes and PROD from `main`. The loop does
   not build or run deploys.

### PART 4: IPHONE AND ANDROID (start after Part 2 chunk 10)

1. Native map with MapLibre React Native (the same night style, pins, hot streets and route line
   as the web), in a development build; `Map.tsx` stops being a placeholder.
2. `app.config.ts` with `APP_VARIANT` (`development`, `preview`, `production`): app name, bundle
   id and Supabase settings per variant, so DEV and PROD apps install side by side.
3. `eas.json` profiles `development`, `preview` (DEV) and `production` (PROD), with their public
   settings as EAS environment variables. Running `eas build` and store submission is the
   orchestrator's job (NEEDS-HUMAN until the owner's developer accounts exist).
4. Every Part 2 feature checked on the iOS simulator and Android emulator where available, with
   native unit tests where the code differs from the web.
5. Push notifications for followed displays and saved tours, behind a setting, off by default.

## TOOLS AND TEAM

1. mj-baton routes the work (its policy loads with the session): `mj-baton:scout` for reading
   more than 3 files you will not edit, `mj-baton:executor` for a medium task whose design is
   fixed and whose tests prove it, `mj-baton:architect` for hard work (SQL security, the route
   solver, concurrency, anything that failed once). You keep the design and review every diff.
2. Antigravity makes every image: demo photos, icons, pin sprites, illustrations, share images.
   Load the `antigravity` skill, then `baton run <task.json>` with `"kind": "asset"`. Look at
   every image before using it; reject any with text, logos, faces or a fake look. Compress them
   (WebP, the size they show at) and keep the source prompt next to each set. When `baton`
   exits 4 (budget spent), go on with other work and add the asset to a later chunk.
3. Every chunk with screens uses the `impeccable` skill: shape the screen before building it,
   then critique and polish it from Playwright screenshots at 390x844 and 1440x900 against the
   demo data. Look at the screenshots yourself before you commit.
4. Before you commit a chunk, also spawn one fresh expert subagent for an outside view, named for
   the chunk's topic (for example "senior mobile maps UX designer", "PostGIS and routing
   engineer", "Supabase security reviewer"). Give it the goal, the screenshots or the diff and
   the brief, not your conclusions. It reports what a real user or expert would hit.
5. Before fixing any finding, from a verifier, an expert or a failing check, confirm it is
   real: reproduce it or point to the exact file:line. Drop findings you cannot confirm, with a
   one-line reason in the log, so the run never circles on problems that are not there.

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
2. Add packages only with `pnpm expo install <package>` (`-- -D` for dev tools), and only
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
   end-to-end tests once Part 1 chunk 7 exists. Prove each new test can fail: run it before the
   code exists (or against a deliberately broken copy) and see it fail for the right reason, then
   see it pass with the real code. Note both results in the chunk's log line.
2. Spawn a fresh `verifier` agent with the chunk goal, the part, and the changed files.
3. On `VERDICT: FAIL`, fix the real findings and spawn a new verifier, up to 3 rounds. To reject a
   finding, write why with file:line in `docs/plans/app-build.md`.
4. Run the checks: `pnpm typecheck`, `pnpm lint`, `pnpm test:db` when SQL changed,
   `pnpm build:web` and `pnpm test:e2e` when app code changed (once they exist), and the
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
