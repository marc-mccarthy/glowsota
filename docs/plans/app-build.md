# App build

Created: 2026-12-09 · Last updated: 2026-12-09

The progress log for `npm run build-loop`. The brief, with the parts and rules, is
`docs/build-prompt.md`. Sessions append below; the loop stops at the line `ALL PARTS COMPLETE`.

## Owner steps (interactive, not the loop)

1. Sign up at supabase.com and run `supabase login`.
2. Create the project with the CLI, apply the migrations, set Site URL and redirect URLs, write
   `.env.local`, make the owner a moderator.
3. Smoke-test against the live project: sign-in, add a display, photo, approve, check-in, report.
4. Connect an email sender (Resend, Postmark or SES) before inviting the public.
5. Deploy with `npm run build:web` and `npx eas-cli@latest deploy --prod`.

## Log

- Done: local checks pass (typecheck, lint, web build, database tests).
- Done: `test:db` fails on a failing test; the map worker ships in dev and in the build.
- Done: instant home removals limited to one per account per day; rejected photos deleted from
  storage (46 database tests).
- DECISION: "This is my home, remove it" keeps hiding a listing at once, because a homeowner's
  privacy outweighs a griefer's nuisance and a moderator can restore. Later requests from the
  same account that day become normal reports for the moderation queue.
- DECISION: the photo bucket stays public so map thumbnails load fast; pending photos are
  reachable only by their random path until a moderator rejects them.
- DECISION: the migrations are edited in place, because no database has run them yet.
- DECISION: the architecture diagram file is unreadable (vertical stripes only, in both copies),
  so the review used the code and README.
