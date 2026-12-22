# Lit & Found

Created: 2026-12-09 · Last updated: 2026-12-22

Lit & Found: a Google Maps for Christmas and holiday lights: a night map of displays, photos, stars, lit-tonight
check-ins and the best lights routes. One Expo codebase, web first, iPhone and Android next, on
Supabase (Postgres + PostGIS). `AGENTS.md` is a symlink to this file. What it does, setup and
checks: `README.md`. Open work: `TODO.md`.

## How the app works

- Shape: a map-first Expo Router app (`src/app/` screens, `src/components/`, `src/lib/` logic,
  tests next to the code). Supabase holds the data and the rules: tables with row level security,
  and SQL functions the app calls. The schema's home is `supabase/migrations/`; database behaviour
  is tested in `supabase/tests/`. The web build is a static site on a Cloudflare Worker; the Worker (`worker/`) answers `/` and every path that is not a file, adding page heads for shared links and the sitemap.
- Flow: a feature branch push runs CI checks, then migrates and deploys DEV; a push to `main`
  does the same for PROD. Migrations reach DEV first and are frozen there: fix forward with a new
  file. Each migration file runs in its own session on Supabase, so one that names a PostGIS type
  starts with `set search_path = public, extensions;`. The database migrates before the web
  deploy, and the offline service worker can keep a phone on the previous release for a session,
  so a migration never drops, renames or changes the arguments of a function the previous release
  calls: add the new one first and remove the old one a release later.
- Privacy never weakens: check-in locations are never stored, profiles never show an email, and
  removing a home stays one tap. Every table has row level security; a new function is
  `security definer` with `set search_path` and checks `auth.uid()` and `is_moderator()` as the
  existing ones do.
- `displays`, `photos` and `comments` grant select column by column (`0030_hide_posters.sql`), so
  the poster's id never reaches the API: a new column there needs its own `grant select`, and a
  function that reads `owner_id`, `created_by` or `user_id` runs as `security definer`.
- Specifics live in: README.md (features, setup, commands, deploys), docs/design.md (the visual system), TODO.md
  (open work).
- Features: `README.md` has one entry per feature under `## Features`, with its control names, rules and expected
  results. `pnpm test:node` fails when a screen, database call, scheduled job, Worker path or control name in the code
  is not in it, and `e2e/a11y.spec.ts` fails when a page draws a control it does not list.

## Stack and services

- Cloudflare (Workers Paid): the web Workers `lit-and-found` (PROD) and `lit-and-found-dev` (DEV, behind
  Cloudflare Access), at https://lit-and-found.mccorlabs.com and https://dev.lit-and-found.mccorlabs.com (custom
  domains on the McCor Labs root domain, the only addresses they have). Make Cloudflare changes through the
  Cloudflare MCP connector, not the dashboard.
- Supabase (free plan): PROD `iyxxyjqfchbumpilwdyl` (us-east-2), DEV `jmsosrmkkvepxkytlzbk`
  (us-west-2, linked locally). Always name the project (`--remote=<ref>` or an explicit database
  URL); never rely on the local link for PROD. PROD never gets demo or fake rows.
- 1Password is the only home for credentials: vault `Lit and Found`, items `Lit and Found Prod` and
  `Lit and Found Dev` (`op://` names cannot contain `&`). Committed env files hold only `op://`
  references by name: `app.*.env` (the app),
  `db.*.env` (data scripts), `deploy.env` (deploys). Never hardcode or echo a secret.
- GitHub Actions `ci.yml`: checks, then the deploy job, through a 1Password service account.
- Expo SDK 58 with pnpm. Web now; iPhone and Android store builds through EAS under the owner's
  LLC in about two weeks, with `APP_VARIANT` as the one native DEV/PROD switch.

## How work runs here

- Work through the whole task without the owner. Break big work into small verified steps, make
  the best call, say it in one `DECISION:` line in the commit message, and keep going. Ask
  only when truly blocked (a missing credential or a paid action), once, with everything batched.
  A decision the owner has made stands; never raise it again.
- mj-baton routes the work: scout or Antigravity (`baton`) for big reads, executor for fixed-design
  work a script can prove, architect for hard or risky work. Antigravity also makes brand and UI
  assets. Independent expert subagents check each step.
- Every change ships with real pass/fail tests, seen to fail and then pass. Run only the tests for
  changed files, Playwright end to end before a push, and look at screenshots for screens.
- As simple as possible without giving up robustness. One home per fact; no dead code.

## Owner decisions (settled; never re-ask)

- Data use is settled. PROD starts with every public-facing place from GiveMeTheMike's 2026
  Minnesota Holiday Lights Guide map (a website or Facebook page, businesses, churches, cities,
  nonprofits, parks), credited to the guide, with no fake rows of any kind. DEV holds the whole
  guide, private homes included, plus demo accounts and fake activity, so every feature can be
  tested there.
- Every display shows where it came from: imported from the guide (`displays.source`), demo data
  (`is_demo`, DEV only), or posted by a user (neither).
- Partnering with GiveMeTheMike waits until DEV and PROD work well on all three platforms; the
  owner then sends `docs/givemethemike-partner-message.md`.
- Platforms: web first; iPhone and Android store apps in about two weeks. Build every feature for
  all three.
- DEV and PROD pipelines stay professional and as simple as possible while robust.

This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

This repo uses pnpm (`pnpm-lock.yaml`): `pnpm <script>`, `pnpm exec <bin>`, `pnpm dlx <tool>`; never npm or npx. pnpm 12 runs dependency build scripts only for packages listed under `allowBuilds` in `pnpm-workspace.yaml`, and refuses versions published less than a day ago.

```bash
pnpm expo install <package>  # ALWAYS use instead of pnpm add: it resolves SDK-compatible versions
pnpm expo start              # start the dev server
pnpm expo lint               # lint
pnpm exec tsc --noEmit            # typecheck
pnpm dlx expo-doctor             # diagnose dependency and config issues
pnpm expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `pnpm dlx eas-cli@latest <command>`; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `pnpm expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
