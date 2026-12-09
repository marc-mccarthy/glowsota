# Dev and prod split

Created: 2026-12-09 · Last updated: 2026-12-09

Real families use Glowsota this season, so the public site must hold only real, public places,
while every feature is still built and tested against a full map. This plan splits the app into
a public PROD and a private DEV, the same way on web now and on iPhone and Android later. The
data side (places loader, demo data, fake dev activity, migration `0010`) is the data session's
work; this plan covers settings, projects and deploys.

## Design

| | PROD | DEV |
| --- | --- | --- |
| Supabase project | `jmsosrmkkvepxkytlzbk` (exists, empty) | new free project `glowsota-dev`, same org and region |
| 1Password item (vault `Glowsota`) | `Glowsota Prod` (today's `Glowsota`, renamed) | `Glowsota Dev` |
| Settings file (committed, `op://` refs only) | `app.prod.env` | `app.dev.env` |
| Data | public places only: no demo or fake rows | all guide places, demo seed, fake activity |
| Web host | Cloudflare Worker `glowsota` (static assets) | Worker `glowsota-dev`, behind Cloudflare Access, `X-Robots-Tag: noindex` |
| Deployed by | CI on push to `main` | CI on push to any other branch; `npm run deploy:dev` locally |
| Native (later) | EAS profile `production` | EAS profiles `development`, `preview`; one `APP_VARIANT` switch |

- Item fields: `SUPABASE_URL`, `SUPABASE_KEY` (publishable), `SUPABASE_SERVICE_ROLE_KEY` (secret
  key, scripts only, never `EXPO_PUBLIC_`), `SUPABASE_PROJECT_REF`, `CONTACT_EMAIL`, plus the
  deploy values the CI step needs.
- Local `npm run start|web|ios|android` use DEV, so nobody works against PROD by accident.
  `build:prod` and `build:dev` pick the file; `build:web` stays plain for CI and e2e tests.
- Migrations: the same files on both projects, PROD only from `main`. CI uses
  `SUPABASE_ACCESS_TOKEN`; the CLI needs no database password.
- CI reads the env files through a 1Password service account (`OP_SERVICE_ACCOUNT_TOKEN`, the
  only GitHub secret), as the owner's other repos do.

## Steps

Each step ends with checks run and an independent expert review before the next starts.

1. Create the DEV project; create `Glowsota Dev`, rename `Glowsota` to `Glowsota Prod`, add the
   service role key and project ref to both.
2. Replace `app.env` with `app.prod.env` and `app.dev.env`; update `package.json` scripts,
   README, CLAUDE.md and the build brief. Push the committed migrations to DEV.
3. Web hosting: Worker config, `deploy:dev` and `deploy:prod` scripts, Access and noindex on DEV.
   First deploy of both by hand.
4. `.github/workflows/deploy.yml`: migrate and deploy DEV on feature-branch pushes, PROD on
   `main`; the 1Password service account and its GitHub secret.
5. Restart the build loop with the brief updated for DEV and PROD.

## Status

- Owner approved the design on 2026-12-09.
