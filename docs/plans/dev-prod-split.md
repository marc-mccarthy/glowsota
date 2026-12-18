# Dev and prod split

Created: 2026-12-09 · Last updated: 2026-12-18

Real families use Glowsota this season, so the public site must hold only real, public places,
while every feature is still built and tested against a full map. This plan splits the app into
a public PROD and a private DEV, the same way on web now and on iPhone and Android later. The
data side (places loader, demo data, fake dev activity, migration `0010`) is the data session's
work; this plan covers settings, projects and deploys.

## Design

| | PROD | DEV |
| --- | --- | --- |
| Supabase project | `lit-and-found` (`iyxxyjqfchbumpilwdyl`), us-east-2 (nearest to Minnesota) | `lit-and-found-dev` (`jmsosrmkkvepxkytlzbk`), us-west-2 |
| 1Password item (vault `Lit and Found`) | `Lit and Found Prod` | `Lit and Found Dev` |
| Settings file (committed, `op://` refs only) | `app.prod.env` | `app.dev.env` |
| Data | public places only: no demo or fake rows | all guide places, demo seed, fake activity |
| Web host | Cloudflare Worker `lit-and-found` (static assets, `preview_urls: false`) | Worker `lit-and-found-dev`, the whole Worker behind Cloudflare Access |
| Deployed by | the CI `deploy` job on push to `main` | the CI `deploy` job on push to any other branch; `pnpm run deploy:dev` |
| Native (later) | EAS profile `production` | EAS profiles `development`, `preview`; one `APP_VARIANT` switch, EAS env vars |

- Item fields: `SUPABASE_URL`, `SUPABASE_KEY` (publishable), `SUPABASE_PROJECT_REF`,
  `CONTACT_EMAIL`, plus the deploy values CI needs. No service role key until a script needs one.
- Local `pnpm start|web|ios|android` use DEV, and the local checkout is linked to DEV, so
  nobody touches PROD by accident. Scripts and CI always name the project with
  `--remote=<ref>`. `build:dev` and `build:prod` build with `--clear` and fail when the bundle
  holds the other project's ref. `build:web` stays plain for CI and e2e tests.
- Migrations: the same files on both projects; database first, then the web build. A migration
  is frozen once it reaches DEV; fixes go in a new file. PROD migrates only from `main`.
- CI: one `deploy` job in `ci.yml`, `needs: check`, pushes only, its own concurrency group per
  environment with `cancel-in-progress: false`. It reads the env files through a 1Password
  service account (`OP_SERVICE_ACCOUNT_TOKEN`), given only to the two steps that use `op`, and one
  Supabase access token from the `Lit and Found Prod` item for both projects.
  Risk accepted: any branch's workflow could read the PROD item; only the owner pushes, and the
  build loop cannot push or deploy.
- Sign-in: magic links need a real email sender (the built-in one sends only to the Supabase
  team, 2 an hour), set per project with its Site URL, Redirect URLs (`<site>/**`, and on DEV
  `http://localhost:8081/**`), a raised email rate limit and Turnstile on sign-in.
- Guards: `seed-demo` refuses the PROD ref; the build loop also may not run `wrangler`,
  `pnpm exec wrangler` or `pnpm deploy`; nobody runs `wrangler login` here (the token comes through
  `op`).

## Steps

Each step ends with checks run and an independent expert review before the next starts.

1. Create the PROD project in us-east-2; rename `Glowsota` to `Glowsota Dev`; create
   `Glowsota Prod`.
2. Replace `app.env` with `app.dev.env` and `app.prod.env`; scripts with `--clear` and the ref
   check; link the checkout to DEV; extend the loop's blocked list; rewrite the brief's CD item;
   update README and CLAUDE.md.
3. Sign-in per project: email sender, Site URL, Redirect URLs, rate limit, Turnstile.
4. Migrations: commit `0009`, then migrate DEV and PROD to the latest committed migration.
5. Web hosting: Worker config (SPA fallback), deploy both by hand, Access on DEV; check sign-in
   and a `/d/<slug>` link on PROD.
6. CI deploy job.
7. Restart the build loop.

## Status

- Owner approved the design on 2026-12-09. An independent release-engineering review the same
  day led to: the PROD and DEV swap (PROD nearer users), the sign-in step, migrating PROD before
  the first deploy, linking locally to DEV, `--clear` builds with a ref check, deploys after the
  checks in `ci.yml`, frozen migrations, and the extra guards. Dropped on its advice: the
  service role key and a DEV `noindex` header (Access already blocks crawlers).
- Owner decisions: stay on the free plan (a nightly backup from CI instead), no email sender yet
  (anonymous sign-in for stars and check-ins, in the brief's chunk 5), and the McCor Labs root domain
  (lit-and-found.mccorlabs.com and dev.lit-and-found.mccorlabs.com) since 2026-12-16.
- Done: both projects at `0067`, migrated by the CI deploy job (the first two were pushed from a
  clean copy of the committed migrations, because `supabase db push` sends every file on disk); both Workers live and deployed from a clean copy
  of HEAD; captcha (Turnstile) and anonymous sign-in on for DEV and PROD; DEV holds the 235 guide
  places plus 5,000 demo displays, PROD the 116 public guide places and nothing fake (counted with
  psql). CI: checks, the deploy job and the live-site check run on every push; the nightly backup
  and rollback are written.
- CI reads 1Password through the service account `Lit and Found 1Pass SA Token`, read-only on the
  `Lit and Found` vault; its token is the GitHub secret `OP_SERVICE_ACCOUNT_TOKEN`, with a copy in
  the owner's Private vault. The DEV and PROD deploys for PR #18 ran with it.
- The Cloudflare token is Lit & Found's own, "Lit & Found Cloudflare API Token" (Account Settings Read and Workers
  Scripts Write only), in `Lit and Found Prod` as `CLOUDFLARE_API_TOKEN`; it replaced the borrowed Sleeper token on
  2026-12-15 and deployed PR #18 to DEV and PROD.
- Open: the email sender (step 3), tracked in `TODO.md`. Step 7 is moot: the build loop is
  finished (`ALL PARTS COMPLETE`).
