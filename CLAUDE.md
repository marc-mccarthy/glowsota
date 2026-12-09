# Glowsota

Created: 2026-12-09 · Last updated: 2026-12-09

A Google Maps for Christmas and holiday lights: a night map of displays, photos, stars, lit-tonight
check-ins and the best lights routes. One Expo codebase, web first, iPhone and Android next, on
Supabase (Postgres + PostGIS). `AGENTS.md` is a symlink to this file. What it does, setup and
checks: `README.md`. The product brief and build order: `docs/build-prompt.md`. Progress and
decisions: `docs/plans/app-build.md`.

## How work runs here

- Keep working until the task is done. Never stop to ask the owner and never wait for approval.
- When something is unclear, pick the option that best fits `docs/build-prompt.md` and a family
  heading out to see lights, append `DECISION: <what and why>` to `docs/plans/app-build.md`, and
  go on. The owner reviews those lines later.
- `npm run build-loop` runs unattended sessions through the brief until `ALL PARTS COMPLETE`.
  Loop sessions never push, deploy, use `op`, run `supabase` or `eas`, or rewrite git history;
  the owner's own session does those (migrations and demo data on the live project, secrets,
  deploys).
- Verify every step before the next: tests that were seen to fail and then pass, typecheck, lint,
  and Playwright screenshots for screens.

## Settings and secrets

- Values live in the 1Password item `Glowsota` (vault `Glowsota`); the committed `app.env` holds
  only `op://` references. `npm run start|web|ios|android|build:prod` resolve them with `op run`.
  `build:web` stays plain for CI and the e2e tests, which set fake values.
- Live Supabase project ref `jmsosrmkkvepxkytlzbk` (linked). Migrations: `supabase db push --remote`.

This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
