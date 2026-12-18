# TODO

Created: 2026-12-18 · Last updated: 2026-12-18

Everything still open for Lit & Found, checked one by one on 2026-12-18 against the code, DEV, PROD
and the live sites. `## Later` is work an agent can do in the owner's session; items marked "owner's OK first"
write to PROD, change live settings or merge, so the agent asks before that step.
`## Owner checklist` needs the owner's accounts, money or choice. Each item says how it
was checked. Delete an item in the same commit that finishes it.

## Later

### Repo and pipeline

- [ ] Five open Dependabot PRs (#1 to #5: `actions/cache`, `actions/checkout`,
  `actions/setup-node`, `actions/upload-artifact`, `supabase/setup-cli`), and CI warns that Node 20
  actions are deprecated. Owner's OK first to merge. Checked: `gh pr list`, the CI log.
- [ ] Finish `docs/plans/dev-prod-split.md`: every step is done except the email sender (owner,
  below). Move what lasts to README.md and delete the plan.
- [ ] QA sweep slice 18 (`docs/plans/qa-sweep.md`) is still pending. Checked: the plan.
- [ ] After a DEV deploy, check `/d/<a live slug>` through Cloudflare Access has the display's
  `og:title` and `/sitemap.xml` lists displays. Checked: PROD after the PR #18 deploy; DEV not.

### Website and Worker

- [ ] Worker: `/tour/<not a uuid>` answers 200 without `noindex` (`pageFor` returns the plain page).
  Checked: `curl https://lit-and-found.mccorlabs.com/tour/not-a-tour` gave 200 and no `noindex`.
- [ ] `src/lib/outside.ts`: a run with no `EXPO_PUBLIC_ROOT_DOMAIN` builds share links as
  `https://lit-and-found.undefined`. Checked: real, but only in a run without the env file, which
  also has no Supabase settings; `op run --env-file=app.dev.env` sets it. Low priority.
- [ ] `app.config.ts:20` (`if (!url) return null`): a set variant with no
  `EXPO_PUBLIC_SUPABASE_URL` passes the project check, and a future PROD custom domain would slip
  past the ref match. Refuse it once EAS env vars exist (whether they are set was not checked).
  Checked: the code.
- [ ] Location: the 20-second give-up (`ASK_LIMIT_MS`, `src/lib/location.ts`) also counts the time
  a person takes to answer the prompt, so a slow Allow can flash "Location is off". A browser
  cannot tell a slow answer from a closed prompt. Checked: the code.

### Phone apps (confirm on a phone or emulator first)

- [ ] iPhone has never run. Xcode 27.3 is installed at `/Applications/Xcode.app`, so build for the
  simulator and go through every feature as was done on the Android emulator.
- [ ] Native map "Show my location" (`goToMe`, `Map.tsx`) gives no message when location is refused
  or off, and waits on `phonePoint` with no time limit. Checked: the code.
- [ ] Native map has no zoom buttons (the web has + and −). Checked: the code.
- [ ] Native heat map button reports `accessibilityState.selected` where the web reports pressed.
  Checked: the code.
- [ ] A fitted route can put numbered stops under the search box and chips: `routeFitPadding` top
  is 136, which may be short on phones with no status-bar inset. Unsure; seen once on Android.
- [ ] Light hunt content scrolls under the status bar. Not checked: needs a phone.
- [ ] The add form closes on the phone's Back button without asking, losing what was typed.
  Checked: no `usePreventRemove`, `beforeRemove` or `BackHandler` in the add screen.
- [ ] iPhone: `Share.share({ title, message: url, url })` (`src/lib/display.ts:58`) may show the
  link twice in some share targets. Checked: the code; the effect needs an iPhone.
- [ ] A DEV app shares PROD-site links, so a DEV-only display opens as not found (`siteOrigin`
  returns `SITE` for every variant). DEV's site is behind Access, so per-variant links help only
  the owner. Checked: the code.

### Alerts

- [ ] Push receipts are not read (only tickets), so removed phones are forgotten late, and a ticket
  Expo refuses inside a 200 answer is not sent again. Checked: `send_pushes`.
- [ ] After an offline sign-out or an expired session the phone keeps the old account's alerts
  (`signOut`, `src/lib/push.ts`, swallows the failed unregister). Checked: the code.
- [ ] The refused card stays after allowing alerts in Settings until the switch is tapped again; a
  first "Don't allow" shows the settings card at once; a tap on an alert for the open page stacks
  a second copy. Not checked: needs a device.
- [ ] `Alerts.tsx` and `pushDevice.ts` have no unit tests, and `app.json` sets no Android
  notification icon for `expo-notifications`. Checked: no test files; no `icon` in the plugin entry.
- [ ] A failed send is taken back per person, not per phone, so a person whose phones fell into two
  batches gets the alert twice on the other phone; a request that timed out but reached Expo is
  sent again (`0067_queue_lines_and_retries.sql`). Checked: the SQL.
- [ ] The tour alert for a lit stop is dropped when any of the person's phones has display alerts
  on, so a phone with only tour alerts misses it (`0064_one_alert_per_display.sql`). Checked: the
  SQL.

### Database and data

- [ ] Drop the old no-argument `delete_my_account()` in a new migration (the apps have never
  shipped, and the web release before `0033` is long gone). Checked: it still exists on DEV and
  PROD.
- [ ] Supabase Redirect URLs lack the app schemes: add `litandfound://**` on PROD, and
  `litandfound-dev://**` and `litandfound-preview://**` on DEV (README step 3). Without them a
  sign-in link opens the website, not the app. Owner's OK first. Checked: PROD lists only
  `https://lit-and-found.mccorlabs.com/**`; DEV lists `http://localhost:8081/**` and
  `https://dev.lit-and-found.mccorlabs.com/**`.
- [ ] `address_points` and `street_segments` are empty on DEV and PROD: run
  `bash scripts/load-addresses.sh <database URL>` (about 1.1 million rows, needs GDAL) and
  `bash scripts/load-streets.sh <database URL>`. Public data, fine on PROD; owner's OK first for
  PROD. Checked: `count(*)` is 0 on both.
- [ ] Reseed DEV demo data (`scripts/seed-demo.mjs`) to get demo tours. It sets recent lit times in
  bulk, which alerts every registered follower once; unschedule `send-pushes` while seeding.
  Checked: DEV has 0 tours. PROD has 0 demo rows, as it must. DEV "My house" posts made between
  `0024` and `0029` still name their poster (DEV demo data only).
- [ ] Rerun `scripts/load-places.mjs` on DEV and PROD (README "Places") so the guide account is
  named Lit & Found and guide places get nightly times. Owner's OK first for PROD. Not rechecked.
- [ ] Both projects run Postgres 17.12, but `scripts/scale-check.sh` was timed on 18: rerun it on a
  local Postgres 17 and add any index it needs. Checked: `select version()` on both.
### Tests (from the 2026-12-18 test audit)

- [ ] Weak unit tests that pass today but would miss a real bug:
  - `src/lib/push.test.ts:100` checks only that sign-out ran, not that `set_push` was tried first.
  - `push.test.ts:121` never checks that `rpc` was not called.
  - `signin.test.ts:46` and `:66` check that `signInWithOtp` was called, but not with which email
    or captcha token.
  - `account.test.ts:148` never checks the logged message, and its `console.error` spy leaks if an
    earlier assertion fails.
  - `hunt.test.ts:184-187` rebuilds the cell-size formula to get its expected value.
  - `route.test.ts:86` checks `length > 0` where the exact count is known.
  Only push, account, signin, route, hunt and social were read closely; the other test files need
  the same read.
- [ ] `src/lib` files with no unit tests: `awake.ts`, `focus.ts`, `motion.ts`, `tabTitle.ts`,
  `useMapPins.ts` (`pushDevice.ts` is under Alerts). Low line coverage: `checkin.ts` 36%,
  `telemetry.ts` 75%, `search.ts` 78%, `tonight.ts` 82%, `signin.ts` 84%. `src/lib` as a whole is
  at 88.9% of statements; components and screens rely on Playwright. Checked: `jest --coverage`.
- [ ] No test loads `scripts/build-map-style.mjs` or `scripts/copy-map-worker.js`; the lowest
  covered scripts are `deploy.mjs` (72%) and `eas-env.mjs` (75%). Checked:
  `node --test --experimental-test-coverage`.
- [ ] Make the SQL `fails()` helper check the error code: `supabase/tests/test.sql:6` catches
  `when others`, so a typo inside a `fails()` check passes as a refusal.

## Owner checklist

### Accounts and paid services (before inviting the public)

- [ ] Place search: Photon's public server allows only "very occasional searches" since 2026-12-07
  (komoot/photon PR #1169 and README), and the search box sends one per typing pause. Run a Photon
  instance or move `src/lib/geocoder.ts` to a paid geocoder (Geocodio, per the design), then set `EXPO_PUBLIC_GEOCODER_URL` or
  the key. The most pressing one.
- [ ] Routes: the public OSRM server is for "reasonable, non-commercial use", at most 1 request a
  second (OSRM wiki, Demo server). Run OSRM on Minnesota data or use a paid router, and set
  `EXPO_PUBLIC_ROUTER_URL`; a foot profile there can replace the straight-line walk estimate.
- [ ] Weather: Open-Meteo's free API is non-commercial only (open-meteo.com/en/terms), and it
  counts a business website as commercial even with no revenue. Take its paid plan (the Standard
  plan's commercial endpoint is `customer-api.open-meteo.com`) or point `EXPO_PUBLIC_WEATHER_URL`
  elsewhere.
- [ ] Email: connect Resend, Postmark or SES under Authentication > Emails > SMTP on both projects.
  Checked: no SMTP host on either, and the built-in sender's limit is 2 an hour.
- [ ] Analytics and errors: make PostHog and Sentry projects; add `POSTHOG_KEY`, `SENTRY_DSN` and
  `ENVIRONMENT` to both 1Password items with their `EXPO_PUBLIC_*` lines in `app.dev.env` and
  `app.prod.env`; turn on "Discard client IP data" in PostHog and "Prevent storing of IP addresses"
  in Sentry; set a PostHog billing cap. Checked: neither is in the env files.
- [ ] For readable web stack traces, upload source maps to Sentry with each build (a Sentry auth
  token in the deploy job). Needs the Sentry project first.
- [ ] Optional: a places provider with opening hours (date night skips a closed treat), a postcard
  service such as Lob for mailed claim codes, paid CDN purging of the map files, and a narrower key
  than `map_files_key` for the map-files bucket (`0036_map_files.sql:69`).
- [ ] Google Search Console: add the site and check which page titles Google keeps; if the app's
  tab titles differ from the Worker's, the two should share one title builder.

### iPhone and Android

- [ ] Confirm the bundle ids `com.litandfound.app[.dev|.preview]` before the first store build; they
  cannot change once an app is in a store.
- [ ] Apple and Google developer accounts under the LLC, then fill `submit.production` in
  `eas.json` (now `{}`).
- [ ] Alerts: give EAS the Android FCM V1 key (with `google-services.json`) and the iOS APNs key,
  then rebuild. Until then an alerts switch says "Could not change your alerts". Checked: no
  `google-services.json` and no `googleServicesFile` in the config.
- [ ] Phone checks: go through every feature on a real iPhone and Android phone, plus these
  checks the emulator could not do:
  - [ ] In the add form on Android, a long-press drag on the dropped pin moved the map with the pin, not the pin
    (`adb shell input draganddrop`, which may not make the long press MapLibre's draggable view waits for). A tap on the
    map moves the pin. Check dragging the pin on a real phone.
  - [ ] Native location was not seen on the emulator: the headless emulator gave Google's location service no fix
    (`ERR_CURRENT_LOCATION_IS_UNAVAILABLE`, even with `geo fix`), so Near me fell back to the map center as designed.
    Check on a real phone that Near me and Tonight use the phone's location.
  - [ ] At half, a sideways swipe on the display's photo row moves the photos, not the sheet (`Sheet.tsx` drags only on
    mostly vertical moves); check on both phones.
  - [ ] A delete or block message is read only from the comment's card, which the refresh removes at once; check on
    VoiceOver (Part 4 chunk 4) that it is still read, else let the Post row's copy announce instead.
  - [ ] iPhone keyboard: the keyboard covers the app on iOS too (Expo's keyboard guide), and pan is Android only. Check on
    iOS that the add form's lower fields and the comment box stay in view while typing; if not, use
    `react-native-keyboard-controller`'s `KeyboardAwareScrollView` there.
  - [ ] Alerts (chunk 5), once push credentials exist: switch each alert on (the phone's permission question, then the
    switch on), mark a followed display lit from another account and check one alert arrives and its tap opens the
    display, from a closed app and a running one; refuse permission and check the settings card; sign out in airplane
    mode with alerts on and check it finishes within about 5 seconds; check the Android status-bar icon is not a blob.
  - [ ] Sign-in in the apps (PKCE, orchestrator request 1): ask for a link in the app, open the email on the same phone and
    check it signs in on the page you started from; open the same link on another phone and check it signs no one in.
  - [ ] Accessibility: on iPhone the Tonight card reads its line again each time it comes back after a display or the
    planner closes (`useAnnounce` speaks on mount); check with VoiceOver in Part 4 chunk 4.

### Choices

- [ ] Alerts: a cap per person per night (pick the number; today there is none).
- [ ] Alerts: quiet hours. Displays carry no time zone, so a 2 am check-in alerts at 2 am.
- [ ] Alerts on a display's nightly hours, not only on a lit check-in or the owner's switch
  (`last_lit_at` is set only by `check_in` and `set_display_tonight`).
- [ ] Sign out signs out every device (`client.auth.signOut()` in `push.ts:67` is global); switch
  to `scope: 'local'`?
- [ ] The sitemap lists user-posted homes as well as public places; public places only is
  `home_of is null` in `sitemap_entries()`.
- [ ] Idle anonymous accounts (stars and check-ins only) are never cleared; clear them after a
  time, count them for less, or leave them.
- [ ] Tag some guide places "Photo spot" at import? None are today (0 of 235 on DEV, 0 of 116 on
  PROD), so date night on PROD favors walk-throughs.
- [ ] Tests: add mutation testing with StrykerJS (a new dependency)? Pick a Jest
  `coverageThreshold` for `src/lib` (none in `package.json`; today 88.9% of statements).

### Art and tools (not rechecked)

- [ ] Antigravity's image backend failed with HTTP 500 on every try. When it works: the app icon,
  pin and cluster sprites, empty-state and onboarding pictures, share images, one picture per light
  hunt item, and real night photos for the DEV demo pool.
- [ ] mj-baton's default agy model `gemini-3.8-flash-high` is no longer offered, and Gemini 4
  Hydrogen runs stopped at 330 s; update baton's model and timeout.

### Each season

- [ ] Rerun `scripts/build-map-style.mjs` and commit the style; it pins OpenFreeMap's sprite
  `sprites/ofm_f384`, which may be retired.
- [ ] If a season nears 20,000 displays in one project, lower the map files' cap or split them by
  region.

## Checked and dropped

- Cover OpenAI in the privacy policy: `/about` already says listings, photos and comments are
  checked by the OpenAI moderation service.
- "This Mac has no Xcode": Xcode 27.3 is installed (the iPhone run itself is under `## Later`).
- Check the cron jobs exist (and turn on `pg_cron` by hand if a migration could not): all seven
  are scheduled on DEV and PROD.
- Restart the build loop: the loop finished (`ALL PARTS COMPLETE`) and is removed; its log,
  `docs/plans/app-build.md`, is in git history.
- Delete a test account on DEV once: done in QA sweep slice 6.
