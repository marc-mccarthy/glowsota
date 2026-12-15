# QA sweep

Created: 2026-12-15 · Last updated: 2026-12-15

Each slice of the app tested with the Playwright CLI against real DEV data, riskiest first. Decisions and what each
pass found live in [app-build.md, QA sweep on DEV (2026-12-14)](app-build.md#qa-sweep-on-dev-2026-12-14) and the
dated QA sweep sections after it. Depth: none, broad (one walk-through of every screen), or deep (every rule and path
of the slice, with fixes).

| Slice | Depth | Last tested | Bugs fixed (commit) | Not testable here and why |
| --- | --- | --- | --- | --- |
| 1. Stars and check-ins: anonymous first tap, the 150 m and 6-hour rules, dark consensus, season "not seen", lit state on pins and lists | deep | 2026-12-15 | A pin lit by the status file or the display's own state stayed faded as "not seen this season" on the signed-out map until the pins file reloaded (commit "fix(qa): stars and check-ins slice") | The anonymous first tap past the robot check: Cloudflare Turnstile blocks the automated browser, so an anonymous star or check-in on real DEV is untested (the mocked path is in `e2e/stars.spec.ts`; the check's 60-second give-up was seen on DEV). GPS accuracy on a real phone. |
| 2. Add a display: My house and A place I saw, address search, pin and nearest address, photos, the review hold, duplicates, word checks | deep | 2026-12-15 | The "already on the map" card was silent to screen readers; it is now an alert (commit "fix(qa): add a display slice") | DEV has no address points, so the nearest-address snap and local address search were tested with two temporary rows. A real "Block" answer to the location prompt (headless Firefox never answers it; a stubbed refusal was used). The phone camera and photo library, and camera GPS data in photos (the web re-encodes every photo, which drops it). The AI text screen's answer (it runs by cron and is not shown to the poster). |
| 3. Owner claims and owner panel: claim code photo, moderator decision, on/off tonight, hours and times, remove listing | deep | 2026-12-15 | None needed; one finding went to Later (commit "fix(qa): owner claims slice") | A real claim photo of a code in a window (test images stood in). DEV had no self-listed live home, so one was posted for the test and removed. The moderator flag was set on a demo account and set back. |
| 4. Moderation /admin: queue, approve, remove, ban, blocked words, reported photos and tours, claim photos | deep | 2026-12-15 | A ban wrote `banned_until = infinity`, which broke the auth service's user list; bans now run 100 years (commit "fix(qa): moderation slice"). "Remove for good" blocked the address on every display report; now only on a homeowner's request (owner's decision, commit "fix(qa): remove for good blocks only a homeowner's address"). Claim photos were tested in slice 3. | The AI text screen's "Flagged by the screen" note (OpenAI answers by cron; no way to force a flag). "Files left by deleted accounts" (none on DEV; slice 6 makes some). The migration reaches DEV only with the next push. |
| 5. Comments and social: post, reply, delete, report, block and unblock, profiles, Follow, /me name | deep | 2026-12-15 | None needed; the raw comment-limit message went to Later (commit "fix(qa): comments and social slice") | Follow alerts on a phone (slice 18). |
| 6. Sign-in and accounts: email link, guest-to-email upgrade, sign out, delete account | deep | 2026-12-15 | None needed (commit "fix(qa): sign-in and accounts slice") | Following an emailed link back to a local build: DEV's redirect allow-list has no `localhost`, so a generated link lands on the deployed DEV site behind Cloudflare Access (changing the list is a live DEV setting). The guest-to-email upgrade: an anonymous sign-in needs the Turnstile robot check. Real email delivery. |
| 7. Route planner and date night: every Where, Goal, Time and Travel choice, routing failure, Google and Apple Maps parts | deep | 2026-12-15 | None needed; a few minutes over the time limit went to Later (commit "fix(qa): route planner slice") | Opening the Google and Apple Maps parts in the real apps. Real GPS. |
| 8. Tonight card: before and after 4 pm, cold night, Not tonight and Undo, follows the map | deep | 2026-12-15 | None needed; four findings went to Later (commit "fix(qa): Tonight card slice") | The real evening: the browser clock was set to 7 p.m. (the database's own "tonight" still ran on the real time). A real cold night (the weather answer was stubbed at −30 °F wind chill). Location refused in a real prompt (a stubbed refusal was used). |
| 9. Tours: save, tour page, star, share, popular tours, add to tour, remove stop, delete, report | broad | 2026-12-14 | | |
| 10. Drive mode: next stop, 150 m auto-advance, lit/dark asks, Navigate apps, offline | broad | 2026-12-14 | | |
| 11. Map, pins and map files: clusters, counts, key, heat map, hot streets, trending, files vs database | broad | 2026-12-14 | | |
| 12. Search, filters and seasons | broad | 2026-12-14 | | |
| 13. Near-me lists: From chips, distances, Home | broad | 2026-12-14 | | |
| 14. City pages | broad | 2026-12-14 | | |
| 15. Kids' light hunt | broad | 2026-12-14 | | |
| 16. Layout and accessibility: sheet stops, side panel, URL state, back button, 404, 320 px, keyboard, screen reader names | broad | 2026-12-14 | | |
| 17. PWA offline, link previews and sitemap (the worker) | broad | 2026-12-14 | | |
| 18. Phone apps: iPhone and Android | none | | | Needs a development build or an EAS build. |
