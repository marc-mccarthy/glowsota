# Glowsota

A shared map of holiday light displays, starting in the Twin Cities. One Expo codebase (web now, iPhone and Android next) on Supabase (Postgres + PostGIS).

## What works in this beta build

- Map of displays with clustering, lit-tonight glow, and a night-tinted OpenFreeMap base map
- Map-first layout: a full-screen map that opens on your location (when the browser allows it), a left side panel on screens 768 px and wider, and a bottom sheet on phones that drags or taps between peek, half and full
- Shareable views: the address bar keeps the map position (`?at=lat,lng,zoom`) and the open display (`&d=<slug>`); a link with only `?d=` flies to that display. `/d/<slug>` is still a full page for a single display
- Display panel: photos, address, tags, likes (live displays only), comments (block a person to hide their comments from you), directions, report
- Lit tonight / It's dark check-ins (must be within 150 m; one per display per 6 hours)
- Add a display: tap the map or use your location, details, up to 6 photos resized on the device
- Email-link sign-in; first posts wait for review; `/admin` moderation queue
- "This is my home, remove it" hides a listing at once (one per account per day) and puts it in the moderation queue; a moderator's "Remove for good" stops the spot being posted again
- Rejected photos, and the photos of a removed display, are deleted from storage

Not in yet: native map, address autocomplete, AI photo screening, push, tours, hot streets, in-app account deletion.

## Set up (about 30 minutes)

1. **Supabase.** Create a project (Pro before you invite the public; Free projects pause). In the SQL editor run every file in `supabase/migrations/` in number order. Or with the CLI: `npx supabase link` then `npx supabase db push`.
2. **Email.** Authentication > Emails > SMTP: connect Resend, Postmark or SES. The built-in sender is capped at 2 emails an hour and is for testing only.
3. **Sign-in URLs.** Authentication > URL Configuration: set Site URL to your domain and add `https://<your domain>/**` and `http://localhost:8081/**` to Redirect URLs. The `/**` lets the sign-in link return people to the page they started on.
4. **Settings.** Values live in 1Password, in the `Glowsota` vault under the `Glowsota` item: `SUPABASE_URL`, `SUPABASE_KEY` (the publishable key) and `CONTACT_EMAIL`. The committed `app.env` holds only `op://` references to them, and `npm run start`, `web`, `ios`, `android` and `build:prod` resolve them with `op run`, so no `.env` file is written. Install the 1Password CLI and sign in first. A new setting needs its field in the item and its line in `app.env`. The optional `EXPO_PUBLIC_MAP_STYLE` (your own map style URL) and `EXPO_PUBLIC_MAP_NIGHT=0` (turn off the night recolor) can be set in your shell.
5. **Run.** `npm install`, then `npm run web`.
6. **Make yourself a moderator.** Sign in once in the app, then in the SQL editor:
   ```sql
   update profiles set trust_level = 2
   where id = (select id from auth.users where email = 'you@example.com');
   ```
   Open `/admin` to approve posts.
7. **Deploy.** `npm run build:prod` (`build:web` with the 1Password settings; plain `build:web` is for CI and tests), then `npx eas-cli@latest deploy --prod`. A custom domain needs a paid Expo plan.

## Checks

| Command | What it proves |
| --- | --- |
| `npm run typecheck` | TypeScript compiles |
| `npm run lint` | Lint rules pass |
| `npm run build:web` | The web app builds |
| `npm run test:db` | 78 database checks: posting rules, duplicates, opt-outs, check-in rules, privacy policies, moderation, photo clean-up, likes on live displays only, blocking, the address loader (needs local PostgreSQL 16 or newer + PostGIS, and GDAL; exits non-zero on the first failure) |
| `npm run test:loop` | The build loop's script works |
| `npm run test:app` | Unit tests with Jest (`jest-expo/web` preset, `src/**/*.test.ts(x)`; hooks through React Native Testing Library): the sign-in return path, sessions, photo upload, theme contrast, the map view in the URL, the bottom sheet stops |
| `npm run test:e2e` | Web end-to-end tests with Playwright at 1440x900 and 390x844 (`e2e/*.spec.ts`): the map loads, a pin opens its display, shareable map links, the side panel and the bottom sheet, the sign-in gate and return path, add-display form checks, the admin gate. It builds the site into `dist-e2e/` with Supabase and the map style pointed at fake hosts, serves it with `e2e/serve.mjs`, and answers every network call in `e2e/mock.ts`; any request to another site, or to a Supabase function with no mock, is blocked and fails the test. First run `npx playwright install chromium`. `npx playwright test e2e/screens.spec.ts` instead saves design-review screenshots of each screen at both sizes to `test-results/screens/`; normal runs skip it |

GitHub Actions (`.github/workflows/ci.yml`) runs all of these on every push and pull request, on
Node 26, with a `postgis/postgis:16-3.5` service container for `test:db`. When end-to-end tests
fail, their Playwright traces are kept as the `playwright-traces` artifact for 7 days.

## Unattended build

`npm run build-loop` runs headless Claude Code sessions, one after another, until the app is done. Each session reads the brief in `docs/build-prompt.md`, resumes from `docs/plans/app-build.md`, builds one chunk, has a fresh reviewer agent check it, runs the checks and commits. It never asks: unclear points become `DECISION:` lines, and anything that needs you (accounts, keys, deploys, the live database) becomes a `NEEDS-HUMAN:` line in `docs/plans/app-build.md`. The loop stops at `ALL PARTS COMPLETE`, or after 3 sessions in a row with no progress. Edit the brief to change what gets built.

## Layout

```
src/app/            screens: index (map), d/[slug], add, login, admin, about
src/components/     Map.web.tsx (MapLibre GL JS), Map.tsx (native placeholder), Sheet (phone bottom sheet), DisplayView (display panel), Button
src/lib/            supabase client, photo upload, types, theme, mapView (URL view, pin area, sheet stops)
e2e/                Playwright web tests, network mocks, static server for the test build
supabase/migrations 0001_init.sql (schema, policies, functions), 0002_storage.sql (photo bucket), then one file per later change
supabase/tests      stubs + tests for plain Postgres
scripts/            copy-map-worker.js (runs before npm run web and build:web), build-loop.mjs, load-addresses.sh
docs/               build-prompt.md (the build loop's brief), plans/app-build.md (its progress log)
```

## Address data (optional for the beta)

The add screen works without it: people place the pin and type the address. To prefill addresses, run `bash scripts/load-addresses.sh <database>` (a local database name, or a `postgresql://` connection URI). It needs GDAL (`brew install gdal`). The script downloads the MetroGIS address points (about 1.3 million, public domain) from the Metropolitan Council. It checks the field names with `ogrinfo -so` and stages the rows with `ogr2ogr`. Then it replaces `address_points` in one transaction:

- It keeps active addresses and merges apartment units into one row per building.
- It writes addresses the way people type them ("3832 232nd Ave NW").

`nearest_address` and `search_addresses` then return results with no app change. The download is cached in `.cache/addresses/` and fetched again only when the source file changes. A second argument loads any GDAL source with an `AddressPoints` layer instead (the tests use `supabase/tests/fixtures/addresses.geojson`).
