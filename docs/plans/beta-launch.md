# Beta launch

Created: 2026-12-09 · Last updated: 2026-12-09

Goal: the web beta live on a real Supabase project and deployed before December 20, with the
review's serious issues fixed. Native apps, address data and AI photo screening come after.

## Steps

1. Done: local checks pass (typecheck, lint, web build, 36 database tests).
2. Done: `test:db` fails on a failing test; the map worker ships in dev and in the build.
3. Fix the review's serious issues (below).
4. Owner: sign up at supabase.com and run `supabase login`.
5. Create the project with the CLI, apply the migrations, set Site URL and redirect URLs,
   write `.env.local`, make the owner a moderator.
6. Smoke-test against the live project: sign-in, add a display, photo, approve, check-in, report.
7. Owner: connect an email sender (Resend, Postmark or SES) before inviting the public.
8. Deploy with `npm run build:web` and `npx eas-cli@latest deploy --prod`.

## Decisions

- "This is my home, remove it" keeps hiding a listing at once, because a homeowner's privacy
  outweighs a griefer's nuisance and a moderator can restore. Each account can hide only one
  listing a day this way; later requests become normal reports for the moderation queue.
- Rejected photos, and the photos of a removed display, are deleted from storage. The bucket
  stays public so map thumbnails load fast; pending photos are reachable only by their random
  path until a moderator rejects them.
- The migrations are edited in place, because no database has run them yet.
- The architecture diagram file is unreadable (vertical stripes only, in both copies), so the
  review used the code and README.
