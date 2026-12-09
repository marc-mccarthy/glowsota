# Glowsota

A shared map of holiday light displays, starting in the Twin Cities. One Expo codebase (web now, iPhone and Android next) on Supabase (Postgres + PostGIS).

## What works in this beta build

- Map of displays with clustering, lit-tonight glow, and a night-tinted OpenFreeMap base map
- Map-first layout: a full-screen map that opens on your location (when the browser allows it), a left side panel on screens 768 px and wider, and a bottom sheet on phones that drags or taps between peek, half and full
- Shareable views: the address bar keeps the map position (`?at=lat,lng,zoom`) and the open display (`&d=<slug>`); a link with only `?d=` flies to that display. `/d/<slug>` is still a full page for a single display
- Search box (floating over the map on phones, top of the side panel on desktop): suggestions as you type from display titles, Twin Cities street addresses (the loaded address points, tried first for a house number in the metro) and addresses, cities and places anywhere (the free Photon geocoder, behind an interface in `src/lib/geocoder.ts` so a paid one can replace it); choosing one flies the map there, and a display also opens
- Filter chips (under the search box; floating over the map on phones): lit tonight, top rated (the 100 highest-scoring displays in view, or the best within the distance in the near lists), drive-by, walk-through, synced to music, free, ticketed, has photos, new this week, owner-listed, city contest (the `contest` tag, which only moderators can set) and accessible, plus a season chip that swaps the row for Christmas, Halloween, Easter and Fourth of July. Drive-by and walk-through, and free and ticketed, are one-or-the-other. The map and the near-me lists use the same filters (`0013_filters.sql`), and the link keeps them (`&f=halloween,lit,free`)
- Near me: "Lit tonight near you" and "More displays near you" lists, nearest first, with distance, lit state, photo and stars; hovering a row rings its pin. Distance chips (1 to 25 miles) and a "From" chip: your location (the map center when the browser refuses it), your home, the map center, or the last searched place. Home is one private point you save while signed in; only you can read it, and "Remove my home" deletes it in one tap
- Display panel: title, address, lit-tonight line with the latest check-in ("Lit tonight · seen 25 min ago"), owner-listed badge, Directions, stars ("★ 128"; one per person, tap again to remove; live displays only; also under pins when zoomed in and in the near-me lists), Save (email accounts; `0014_display_saved.sql`), Share (the phone's share sheet, or copies the link), photos that open full screen (arrow keys and Escape on the web), hours, FM station, tags, visiting etiquette, comments (block a person to hide their comments from you), report
- Lit tonight / It's dark check-ins (must be within 150 m; one per display per 6 hours; `0015_checkin_rules.sql`). A check-in shows for 12 hours. Dark shows only when the owner, a trusted user or 2 email accounts within 3 hours say so; a lone report is told it waits for more people. The season runs July 1 to June 30: a lit check-in confirms the display for the season, pins not seen lit yet this season are dimmed ("Not seen this season" in the lists and panel), and after 2 seasons without one they leave the map, lists and search. Posting a display that dropped off brings the old one back, with its stars and comments
- Stars and check-ins need no email: the first tap signs the visitor in anonymously (behind a Cloudflare Turnstile check when `EXPO_PUBLIC_TURNSTILE_SITE_KEY` is set). Anonymous accounts may only star and check in; the database refuses them everything else (displays, photos and photo files, comments, reports, claims, saves, blocks, home, profile edits), and their "It's dark" check-ins never count toward the two-person rule. Signing in with email from a guest session adds the email to the same account, so its stars stay; if the email already has an account, the guest's stars are dropped and the link signs in to that account
- One ranking score for every "top" list (`0011_stars.sql`): each star counts 1 and each lit check-in this season 0.5 (one per person per day), both halving every 60 days, plus 0.5 per approved photo up to 3. `pg_cron` refreshes the `display_scores` table every 10 minutes
- Hot streets and light neighborhoods (`0016_hot_streets.sql`): a block (one road centerline segment) with 3 or more live displays of the chosen season glows under the pins from zoom 13, wider and brighter with more lit tonight (glow = displays + 2 per lit one); 4 or more displays within 150 m of each other (`ST_ClusterDBSCAN`) form a light neighborhood, a labeled halo from zoom 10 to 14 (a tap zooms in) named for its main street. Both are materialized views that `pg_cron` refreshes every 15 minutes. "Best streets near …" (the 5 brightest within the distance chip) sits between the lit list and the rest of the near-me lists; a tap flies the map to the street. Hot streets need road centerlines (see Road data); light neighborhoods work anywhere
- Route planner (`0018_routes.sql`, `src/lib/route.ts`): "Plan a lights route" in the list, or "Best route here" over the map to plan the visible area in one tap. Where: this map area, around me, around home, around a searched place (1 to 25 miles), or start to finish (up to 1, 3 or 5 miles off the way). Goal: most popular (the ranking score) or most lights (lit displays and hot-street houses per minute). Time: 30, 60 or 90 minutes or no limit; drive or walk. `route_candidates` returns the best 60 stops, with each hot street folded into one stop; the app picks and orders them (greedy by value per minute, 2-opt, then fills leftover time, 3 minutes a stop, at most 25 stops) on real drive times from the public OSRM server (`src/lib/router.ts`, `EXPO_PUBLIC_ROUTER_URL`), falling back to the design's straight-line estimate when it fails and always for walking. The route draws on the map with numbered stops and opens in Google Maps (legs of 9 waypoints, starting where the phone is) or Apple Maps (one stop at a time)
- Tours (`0019_tours.sql`, `src/lib/tours.ts`, `/tour/[id]`): an email account saves a planned route under a name; the page shows the route on a map, its stops as they are now (a display no longer live drops out), Google and Apple Maps buttons, a star (no email needed) and Share. Only the stops are saved, never the start or finish, which can be a home. The planner lists popular tours near you (most stars first) before a route is planned; "Add to tour" on a display puts it where it adds the least distance on one of your tours; the owner can take stops off or delete the tour. At most 25 stops and 20 new tours per account a day
- Add a display: tap the map or use your location, details, up to 6 photos resized on the device
- Email-link sign-in; first posts wait for review; `/admin` moderation queue
- "This is my home, remove it" hides a listing at once (one per account per day) and puts it in the moderation queue; a moderator's "Remove for good" stops the spot being posted again
- Rejected photos, and the photos of a removed display, are deleted from storage

Not in yet: native map, address autocomplete on the add screen, AI photo screening, push, in-app account deletion.

## Set up (about 30 minutes)

1. **Supabase.** Two projects: PROD (`iyxxyjqfchbumpilwdyl`, us-east-2), the public site with real places only, and DEV (`jmsosrmkkvepxkytlzbk`, us-west-2), for building and testing with demo data. Both get the same migrations (`supabase db push --remote=<ref> --yes`), DEV first; a migration is frozen once it reaches DEV, so fix forward with a new file. The local checkout is linked to DEV. Design and steps: `docs/plans/dev-prod-split.md`.
2. **Email.** Authentication > Emails > SMTP: connect Resend, Postmark or SES. The built-in sender is capped at 2 emails an hour and is for testing only.
3. **Sign-in URLs.** Authentication > URL Configuration: set Site URL to your domain and add `https://<your domain>/**` and `http://localhost:8081/**` to Redirect URLs. The `/**` lets the sign-in link return people to the page they started on. Under Sign In / Providers, allow anonymous sign-ins (stars and check-ins without email); under Attack Protection, turn on CAPTCHA with Cloudflare Turnstile and its secret key only once the app build carries `EXPO_PUBLIC_TURNSTILE_SITE_KEY`, because every sign-in then needs a token.
4. **Settings.** Values live in 1Password, vault `Lit & Found`, items `Lit & Found Dev` and `Lit & Found Prod`: `SUPABASE_URL`, `SUPABASE_KEY` (the publishable key), `CONTACT_EMAIL`, `SUPABASE_PROJECT_REF` and `SUPABASE_DB_URL` (the `postgres` role through the session pooler). The committed `app.dev.env` and `app.prod.env` hold only `op://` references for the app, by vault and item ID because `op://` names cannot contain `&`; `db.dev.env` and `db.prod.env` hold only the database URL, for data scripts (`op run --env-file=db.dev.env -- sh -c 'node scripts/<script> "$SUPABASE_DB_URL"'`; the `sh -c` makes the variable expand after `op run` sets it). `pnpm start`, `web`, `ios` and `android` use DEV; `build:dev` and `build:prod` build with `--clear` and then `scripts/check-bundle.mjs` fails the build unless the bundle names only the project in `SUPABASE_PROJECT_REF`; plain `build:web` is for CI and tests, which set fake values. No `.env` file is ever written. Install the 1Password CLI and sign in first. A new setting needs its field in both items and its line in both matching files. The optional `EXPO_PUBLIC_MAP_STYLE` (your own map style URL), `EXPO_PUBLIC_MAP_NIGHT=0` (turn off the night recolor), `EXPO_PUBLIC_GEOCODER_URL` (a Photon-compatible place search; default `https://photon.komoot.io`) and `EXPO_PUBLIC_ROUTER_URL` (an OSRM server for drive times; default `https://router.project-osrm.org`) can be set in your shell.
5. **Run.** `pnpm install`, then `pnpm web`.
6. **Make yourself a moderator.** Sign in once in the app, then in the SQL editor:
   ```sql
   update profiles set trust_level = 2
   where id = (select id from auth.users where email = 'you@example.com');
   ```
   Open `/admin` to approve posts.
7. **Deploy.** `pnpm run deploy:dev` builds with DEV settings, checks the bundle and deploys the Cloudflare Worker `glowsota-dev` (https://glowsota-dev.theory-of-mars.workers.dev, behind Cloudflare Access: only the owner gets in). `pnpm run deploy:prod` does the same for PROD, the Worker `glowsota` (https://glowsota.theory-of-mars.workers.dev). Both build a clean copy of the last commit (`scripts/deploy.mjs`), never uncommitted files, and read the Cloudflare token from `deploy.env`; `public/_headers` sets long caching for hashed files and basic security headers; `wrangler.jsonc` serves `dist/` with every unknown path answered by `index.html`, so links like `/d/<slug>` open. Migrate the database before deploying the site.

## Checks

| Command | What it proves |
| --- | --- |
| `pnpm typecheck` | TypeScript compiles |
| `pnpm lint` | Lint rules pass |
| `pnpm build:web` | The web app builds |
| `pnpm test:db` | 298 database checks: posting rules, duplicates, opt-outs, check-in rules, privacy policies, moderation, photo clean-up, likes on live displays only, blocking, the address loader, the guide places loader (re-runs, removed and opted-out places stay off), demo data (the same seed gives the same rows, every rule holds, `--remove` leaves real rows alone), display title search, near-me lists and the private home, the ranking score's order, what anonymous accounts may and may not do, hot streets, route stops, tours (saving, owner-only changes, stars, the popular list, what anonymous visitors may do) (needs local PostgreSQL 16 or newer + PostGIS, and GDAL; exits non-zero on the first failure) |
| `pnpm test:loop` | The build loop's script, the deploy script, the guide places import and loader (PROD gets only public places), and the demo data generator (it refuses PROD) work (`node --test scripts/`) |
| `pnpm test:app` | Unit tests with Jest (`jest-expo/web` preset, `src/**/*.test.ts(x)`; hooks through React Native Testing Library): the sign-in return path, sessions, photo upload, theme contrast, the map view in the URL, the bottom sheet stops, the geocoder and search ranking, near-me lists, stars, anonymous sign-in, the Turnstile check, the route solver, planner and map links, the routing service with its fallback, and tours |
| `pnpm test:e2e` | Web end-to-end tests with Playwright at 1440x900 and 390x844 (`e2e/*.spec.ts`): the map loads, a pin opens its display, shareable map links, the side panel and the bottom sheet, the sign-in gate and return path, add-display form checks, the admin gate, search, near me, one-tap stars without email and the email gate for anonymous visitors, the route planner in every "Where" mode (the OSRM server is mocked in `e2e/mock.ts`), saving a route as a tour, the tour page, popular tours and Add to tour, and a dark first paint with a loading message before the app code arrives. It builds the site into `dist-e2e/` with Supabase, the map style and the geocoder pointed at fake hosts, serves it with `e2e/serve.mjs`, and answers every network call in `e2e/mock.ts`; any request to another site, or to a Supabase function with no mock, is blocked and fails the test. First run `pnpm exec playwright install chromium`. `pnpm exec playwright test e2e/screens.spec.ts` instead saves design-review screenshots of each screen at both sizes to `test-results/screens/`; normal runs skip it |

GitHub Actions (`.github/workflows/ci.yml`) runs all of these on every push and pull request, on
Node 26, with a `postgis/postgis:16-3.5` service container for `test:db`. When end-to-end tests
fail, their Playwright traces are kept as the `playwright-traces` artifact for 7 days.

After the checks pass on a push, the `deploy` job migrates the database and then deploys the site:
pushes to `main` go to PROD, pushes to any other branch go to DEV. It reads `app.<target>.env` and
`deploy.env` through the `OP_SERVICE_ACCOUNT_TOKEN` repository secret (a 1Password service account
that can read the `Glowsota` vault), and a running deploy is never cancelled. After each deploy it
checks the live site (PROD answers a deep link; DEV is behind Cloudflare Access). Pushes that change
only Markdown skip CI. `backup.yml` dumps PROD's database every night (kept 30 days, since the free
plan keeps no backups; sign-in sessions and tokens are left out, and photo files are not included); `rollback.yml` redeploys the site from an earlier commit (PROD only from `main`).

## Unattended build

`pnpm build-loop` runs headless Claude Code sessions, one after another, until the app is done. Each session reads the brief in `docs/build-prompt.md`, resumes from `docs/plans/app-build.md`, builds one chunk, has a fresh reviewer agent check it, runs the checks and commits. It never asks: unclear points become `DECISION:` lines, and anything that needs you (accounts, keys, deploys, the live database) becomes a `NEEDS-HUMAN:` line in `docs/plans/app-build.md`. The loop stops at `ALL PARTS COMPLETE`, or after 3 sessions in a row with no progress. Edit the brief to change what gets built.

## Layout

```
src/app/            screens: index (map), d/[slug], tour/[id], add, login, admin, about
src/components/     Map.web.tsx (MapLibre GL JS), Map.tsx (native placeholder), Sheet (phone bottom sheet), DisplayView (display panel), SearchBox, FilterBar and Chip (filter chips), NearList (near-me lists and chips), RoutePlanner (the route sheet), RouteParts (route stops and maps buttons), SaveTour, PopularTours, AddToTour, Icon (SVG line icons), Button
src/lib/            supabase client, photo upload, types, theme, mapView (URL view, pin area, sheet stops), geocoder (Photon), search (suggestion sources and ranking), near (near-me origin and labels), location (browser location), route (route requests, solver and map links), router (OSRM drive times with a straight-line fallback), tours (saving, stars and the tour route)
public/             index.html (the web page shell: dark background and a loading message until the app starts), _headers, maplibre-gl-worker.mjs (copied)
e2e/                Playwright web tests, network mocks, static server for the test build
supabase/migrations 0001_init.sql (schema, policies, functions), 0002_storage.sql (photo bucket), then one file per later change
supabase/tests      stubs + tests for plain Postgres
scripts/            copy-map-worker.js (runs before pnpm web and build:web), build-loop.mjs, load-addresses.sh, load-streets.sh, pull-places.mjs and load-places.mjs (guide places), seed-demo.mjs (+ demo-content.mjs word lists), db.mjs and projects.mjs (shared by the data scripts)
data/               givemethemike-2026.json (the guide's places, each marked public or not)
docs/               build-prompt.md (the build loop's brief), plans/app-build.md (its progress log)
```

## Address data (optional for the beta)

The add screen works without it: people place the pin and type the address. To prefill addresses, run `bash scripts/load-addresses.sh <database>` (a local database name, or a `postgresql://` connection URI). It needs GDAL (`brew install gdal`). The script downloads the MetroGIS address points (about 1.3 million, public domain) from the Metropolitan Council. It checks the field names with `ogrinfo -so` and stages the rows with `ogr2ogr`. Then it replaces `address_points` in one transaction:

- It keeps active addresses and merges apartment units into one row per building.
- It writes addresses the way people type them ("3832 232nd Ave NW").

`nearest_address` and `search_addresses` then return results with no app change. The download is cached in `.cache/addresses/` and fetched again only when the source file changes. A second argument loads any GDAL source with an `AddressPoints` layer instead (the tests use `supabase/tests/fixtures/addresses.geojson`).

## Road data (for hot streets)

Hot streets glow along road centerlines. Run `bash scripts/load-streets.sh <database>` (same database argument as above, needs GDAL) to load the MetroGIS road centerlines (about 200,000 blocks, public domain) from the Metropolitan Council into `street_segments`, with names written like addresses ("181st Ave NW") and nameless pieces (ramps) left out. In one transaction it replaces the table and snaps every display to the nearest block within 60 m; it then refreshes the hot streets. New displays snap on insert, however they are written. The download is cached in `.cache/streets/`. A second argument loads any GDAL source with a `RoadCenterline` layer and the MetroGIS field names (the tests use `supabase/tests/fixtures/streets.geojson`). Other regions get hot streets once their centerlines are loaded the same way.

## Guide places (real data)

PROD and DEV start with real places from GiveMeTheMike's public 2026 Minnesota Holiday Lights Guide map. `data/givemethemike-2026.json` holds all 235, each marked `public` (its own website or Facebook page, a business, church, city, park or nonprofit, or a news story about it; `public_why` and `public_url` say which) or not (a private home with nothing public of its own).

- `op run --env-file=db.<dev|prod>.env -- node scripts/load-places.mjs` loads them as live displays. The database URL comes from `SUPABASE_DB_URL` (or a first argument, such as a local database name). PROD gets only the public places; DEV and local databases get all 235. Every row has `source = 'givemethemike-2026'` and its map id in `source_id` (`0010_places.sql`), and belongs to one guide account (`glowsota_guide`). Deleting that account deletes every guide place.
- Re-running is safe. It updates the same rows, a place a moderator removed stays removed, opted-out homes are skipped, and a place that left the file (or stopped being public, on PROD) goes off the map.
- `node scripts/pull-places.mjs` downloads the map again (the KML export plus the viewer page for ids and points) and rewrites the file. A new place is public when it has a website; check the rest by hand and set `public`, `public_why` and `public_url`. A re-pull keeps those choices.
- The display page says where each listing came from (`src/lib/source.ts`, `0017_display_source.sql`): the guide (with a link), the owner, or a visitor. Demo listings keep their sample note.

## Demo data (DEV and local only)

`op run --env-file=db.dev.env -- node scripts/seed-demo.mjs [--count N] [--real-addresses] [--remove]` fills the map with realistic demo displays (default 5,000; tested from 1,000 to 20,000; 20,000 take about 5 seconds locally). The database URL comes from `SUPABASE_DB_URL` or a first argument (a local database name or a `postgresql://` URI). It refuses the PROD project. It needs the table owner (`postgres`), because it turns the star and comment triggers off while it loads (stars and comments wait until it finishes). On Supabase use the direct connection or the session pooler, not the transaction pooler. It needs `psql` and migration `0006_demo.sql` (and `0007_demo_storage.sql` on Supabase, which keeps the shared demo photos from being deleted). Load the guide places first: demo accounts also star, comment, check in and add photos on them, so every feature has data on real places too.

- Displays cluster into neighborhoods with hot streets on made-up street grids across the Twin Cities metro. With `--real-addresses` they sit on real `address_points` rows instead, until the table runs out. Use that only on a local database: on the live map a demo listing at a real family's address would send strangers there.
- About 200 demo accounts post them, with titles and descriptions in the poster's voice, tags, hours, 1 or 2 photos, stars (most have a few, a rare few many), comments and a mix of lit-tonight (about 40%), dark and older check-ins. Every rule a real post meets holds (no duplicates within 25 m, no opted-out homes, 5 posts a day, 30 comments an hour).
- About one saved tour for every 50 displays: 3 to 7 nearby Christmas displays in driving order, from demo accounts, with a few stars, so the planner's popular tours list has rows on DEV.
- "Lit tonight" counts from the moment of seeding and fades after 12 hours; seed again to refresh it.
- A fixed random seed makes the same rows every time for the same count and database. Seeding again replaces the earlier demo data.
- Demo accounts and displays have `is_demo = true`; their photos, comments, stars and check-ins belong to them. A demo display's page says it is a sample, not a place to visit. `--remove` deletes all of it and nothing else, except what real people added to demo displays (their stars, comments and check-ins go with the display). It then recounts the stars, comments and lit state of the real places demo accounts touched, so they are exactly as before seeding.
- Photos point at a shared pool, `demo/night-01.jpg` to `demo/night-48.jpg` (with `-thumb.jpg` versions), in the `photos` bucket (1200x900 and 400x300 JPEGs). DEV has a placeholder pool of drawn night scenes. `bash scripts/upload-demo-photos.sh <folder>` crops and resizes any `night-01` to `night-48` PNG or JPEG files and uploads them to DEV only, so better photos can replace the pool at any time. Photo clean-up never deletes a `demo/` file.
