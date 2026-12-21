# Feature list

Created: 2026-12-21 · Last updated: 2026-12-21

A complete list of what the app does, in `README.md`, with two checks that keep it complete.

## Why

Agents test this app from the README. Today "What works in this beta build" is 34 long paragraphs
that mix what a person sees with migration names and internals, so an agent cannot tell where one
testable feature ends or which buttons belong to it. It is also incomplete: the live site has
controls it never names (Map key, Zoom in and out, the Rules page, "Look within 10 miles", Add
photos, a display's Website link).

The list must serve two jobs:

1. Asked to test one feature, an agent finds in its entry everything the feature does and every
   control it uses, and can test all of it in the UI.
2. Testing every entry tests the whole app, with nothing left out.

## Goals

- One entry per feature, in the same fields every time, short and complete.
- Every screen, every control and every database call the app makes is named in the list.
- A change that adds a screen, control or database call without a list entry fails a test.
- What a browser cannot test is marked, with the test that covers it.

## Non-goals

- No new features and no fixes to the app. A bug found during the audit goes to `TODO.md`.
- No per-feature test scripts. An entry says what to test, not the clicks.
- The checks do not prove an entry's wording is right, or that every rule and limit is written
  down. The audit does that once; review keeps it true after.

## What would make this a failure

- A list that passes the checks by naming controls in one long dump instead of under their feature.
- Checks loose enough that a new button passes unlisted, or so strict that every wording change to
  a button breaks the build with no clear message.
- Facts kept in two places: the old paragraphs left beside the new list.

## Approaches

1. Source check only. A script reads the source and fails when a screen, database call or fixed
   control name is missing from the list. Fast, but 75 of about 140 control names are built at run
   time ("Star, 0 stars"), and it cannot see those.
2. Source check plus a rendered-name check. Chosen by the owner. An end-to-end test also collects
   the names actually drawn on every screen, which closes the gap in 1 for every state the test
   opens.
3. The list kept as a data file and the README section generated from it. Strictest, but the README
   is no longer edited by hand and a build step is added. Dropped.

## The list

`## Features` replaces `## What works in this beta build` in `README.md`. Features are grouped by
where a person meets them, in this order: Map, Search and filters, Near-me lists, Display panel,
Check-ins and stars, Add a display, Routes and Tonight, Drive mode, Light hunt, Tours, Profiles and
social, Owner, Sign-in and account, Moderation, City pages, Rules page, Installed app and offline,
Phone apps, Behind the scenes (scheduled jobs, map files, link previews, sitemap, analytics).

Each group is a `###` heading. Each feature is a `####` heading and these lines, in this order. A line with nothing to say is left
out, except Controls and Expect.

- **Where:** the path and how to get there ("`/`, tap a pin").
- **Who:** anyone, a guest (anonymous sign-in), an email account, the listing's owner, a moderator.
- **Controls:** every button, link, input and switch the feature uses, each by its on-screen name in
  backticks. A part that changes is written `<like this>`: `` `Star, <n> stars` ``,
  `` `<display>, <distance> · ★ <n>` ``.
- **Does:** what happens, with every rule and limit (distances, counts per day, time windows) and
  each different result (signed out, refused, empty, failed).
- **Expect:** what the screen shows or says when it works, in the app's own words where it has them.
- **Database:** the functions and tables the feature calls, in backticks.
- **Not in a browser:** the part a browser cannot drive (a phone alert, the camera, real GPS, the
  robot check, a scheduled job), and the test file that covers it.

What leaves the README with the old section: migration file names (the function names in Database
lines find them) and source file paths already in `## Layout`. Setup steps the old paragraphs
carried stay in `## Set up`.

`CLAUDE.md` gains one line under "Specifics live in": to test a feature, read its entry in
`README.md` and cover every Controls name, every rule in Does and every result in Expect.

## The audit

Done once, screen by screen. For each screen: read the screen file, its components, its `src/lib`
code, the database functions it calls, its `e2e` spec and its `supabase/tests` file, then write the
entries. Rules and limits come from the database code, not from the old README text; where the two
disagree, the code wins and the difference is noted in the commit. Each screen is then opened with
the Playwright CLI to confirm the control names: the live site signed out, and DEV for signed-in,
owner and moderator states.

## Check 1: source

`scripts/feature-list.test.mjs`, run by `pnpm test:node`. It reads the Features section and fails,
naming each missing item and the file it came from, when any of these is not in the list:

- a screen: each file under `src/app/` except `_layout`, as its path (`/d/[slug]`);
- a database function: each `rpc('name')` in `src/`;
- a table: each `from('name')` in `src/`;
- a scheduled job: each `cron.schedule('name'` in `supabase/migrations/`;
- a Worker path: `/sitemap.xml`, `/robots.txt`;
- a fixed control name: each string literal given to `title`, `label`, `accessibilityLabel` or
  `placeholder` in `src/app/` and `src/components/`.

It also fails the other way for screens, functions, tables and jobs: a name in the list that the
source no longer has. Screens, functions, tables and jobs must sit on a Where or Database line, and
control names on a Controls line, so a dump elsewhere does not pass.

## Check 2: rendered names

One end-to-end helper, called at every point where `e2e/a11y.spec.ts` already scans a screen (map,
display panel, search, planned route, photo viewer, drive mode, light hunt, owner view, tour,
profile, my page, add display, city page, admin queue, login, about). It collects the accessible
name of every button, link, text box, combo box, switch and checkbox on the page and fails, listing
them, when a name matches no Controls entry. Matching ignores case and extra spaces, treats any
number as equal to any other, and lets `<…>` in the list stand for any text.

Names drawn by the map library itself (its credits links) are on one short allow list in the helper.

Screen states the accessibility test does not open today (a signed-out refusal, an empty list, an
error) are added to it where the audit finds controls only those states show.

## Parsing

Both checks read the README through one small module, `scripts/feature-list.mjs`: it returns each
feature with its Where, Controls and Database names, and a function that says whether a drawn name
matches a Controls entry. It has its own unit tests in the same test file.

## Tests for the checks

Each check is seen to fail and then pass: on a fixture README missing a screen, a function, a job
and a control; on a stale name; on a name in the wrong line; and for the matcher, on numbers,
`<…>` parts and case. Mutation checks cover the two new script files per the owner's rule.

## Docs changed in the same commits

- `README.md`: the Features section; the Checks table rows for `test:node` and `test:e2e`; the
  Layout line for `scripts/`.
- `CLAUDE.md`: the one pointer line.
- This plan is deleted when the work is merged; its lasting content is the README text above.

## Decided by the owner

- The list lives in `README.md` and replaces "What works in this beta build".
- Every feature has the same fields, and what the UI cannot test is marked with its covering test.
- Approach 2.

## My calls (correct any)

- The field names and their order, and the `<…>` form for changing parts.
- The group order, and a "Behind the scenes" group for what has no screen.
- Migration file names leave the README.
- Check 2 lives inside the accessibility test's visits, not a new crawl.
- The reverse (stale name) check covers screens, functions, tables and jobs, not controls.
- Work order: parser and Check 1 first (it lists what the README lacks), then the audit one group
  per commit, then Check 2, then the docs rows.

## Left to the builder

- How source literals are pulled out (a regular expression over the files is enough; no parser
  dependency).
- The exact allow list for map library names.
- Which extra screen states Check 2 needs, found during the audit.

## Change to the design after approval

The audit no longer needs a DEV sign-in. Signed-in, owner and moderator control names are confirmed
by Check 2 on the mocked build, which already opens those screens. The Playwright CLI walk covers
the live site signed out.

## Implementation plan

> **For agentic workers:** work task by task, in order. Steps use checkbox (`- [ ]`) syntax.

**Goal:** `README.md` holds one entry per feature in fixed fields, and two tests fail when a
screen, control or database call is not in it.

**Architecture:** One Node module parses the README's Features section and pulls the names out of
the source. A `node --test` file compares the two (Check 1). The accessibility end-to-end test
calls a small helper at each screen it already scans, which compares drawn control names with the
parsed Controls entries (Check 2).

**Tech stack:** Node 26 built-in test runner (`pnpm test:node`), Playwright (`e2e/`), StrykerJS for
mutation checks. No new dependency.

### Global constraints

- pnpm only; never npm or npx.
- No code comments except a short why-comment.
- Run only the tests for changed files; the one end-to-end file changed, not the whole suite.
- Every new test is seen to fail, then pass.
- Mutation checks on `scripts/feature-list.mjs` and `e2e/feature-names.ts` as
  `~/.claude/rules/typescript.md` and the `mutation-testing` skill say for Node's test runner; list
  each mutant no test can catch with a one-line reason.
- One commit per task, conventional commit message, a `DECISION:` line for each call made.
- No app code changes. A bug found goes to `TODO.md`.
- README prose is plain English; app wording is quoted as the app writes it.

### Review focus

1. The Features heading is missing or renamed: the check fails with "no Features section", never
   passes with nothing to compare. (Task 1)
2. A control name built from a template or a choice (`` `Star, ${n} stars` ``, `on ? 'Saved' : 'Save'`):
   every string inside the attribute is checked, and `${…}` counts as a changing part. (Task 2)
3. An entry that is only `<…>` would match every name: the parser refuses it. A control whose whole
   name is data (a profile handle) is passed to the helper by the test as known data. (Tasks 1, 9)
4. One name used by two features ("Lit tonight" is a filter chip and a check-in button): listed
   under both, and the checks pass. (Task 1)
5. Names with marks or symbols (`‹ Back to the map`, `Christmas ▾`, `+ Add lights`, a literal `<`):
   matched as written. (Task 1)

### Files

- Create `scripts/feature-list.mjs`: parse the list, read the source, compare, and a command line
  that prints what is missing.
- Create `scripts/feature-list.test.mjs`: its unit tests, and the test against the real README.
- Create `e2e/feature-names.ts`: `expectNamesListed`.
- Modify `e2e/a11y.spec.ts`: call the helper inside `expectNoViolations`'s 17 call sites.
- Modify `README.md`, `CLAUDE.md`.

### Task 1: Parse the list and match names

**Files:** create `scripts/feature-list.mjs`, `scripts/feature-list.test.mjs`.

**Produces:**
- `parseFeatures(markdown: string): Feature[]`, where `Feature` is
  `{ group: string, name: string, where: string[], controls: string[], database: string[] }`. Each
  array holds the backticked names on that line. Throws `Error('no Features section')` when
  `## Features` is absent, and `Error` naming the feature when an entry has no Controls or no Expect
  line, a field out of order, or a Controls entry that is only `<…>`. The section ends at the next
  `## ` heading; a `## ` group heading inside it is written `### ` for groups and `#### ` for
  features.
- `nameMatches(drawn: string, entry: string): boolean`. Ignores case and runs of spaces, treats any
  run of digits (with `.` or `,` inside) as equal to any other, and lets `<…>` stand for one or more
  characters. Everything else must match in full.

- [ ] Write failing tests: a two-group fixture parses to the expected features; the missing-section,
  missing-Controls, missing-Expect, wrong-order and only-`<…>` errors; a name listed under two
  features is kept in both; `nameMatches('Star, 128 stars', 'Star, <n> stars')`,
  `('Star, 0 stars', 'Star, 5 stars')`, `('within 5 MILES', 'Within 5 miles')`,
  `('‹ Back to the map', '‹ Back to the map')`, `('Christmas ▾', 'Christmas ▾')` are true;
  `('Starred', 'Star')`, `('Save', 'Saved')`, `('a < b', 'a <x> c')` are false.
- [ ] Run `node --test scripts/feature-list.test.mjs`: fails, module not found.
- [ ] Implement both functions.
- [ ] Run again: passes.
- [ ] Mutation check on `scripts/feature-list.mjs`; add tests until only listed mutants survive.
- [ ] Commit: `feat(docs): parse the README feature list`.

### Task 2: Read the source and compare (Check 1 on fixtures)

**Files:** modify the two files from Task 1.

**Consumes:** `parseFeatures`, `nameMatches`.

**Produces:**
- `sourceItems(root: string): Item[]`, `Item` is `{ kind, name, file }`, `kind` one of `screen`,
  `function`, `table`, `job`, `path`, `control`. Screens: each file under `src/app/` except
  `_layout.tsx`, as its route (`index.tsx` is `/`, `d/[slug].tsx` is `/d/[slug]`, `+not-found.tsx`
  is `+not-found`). Functions: `rpc('…')` in `src/`, test files left out. Tables: `from('…')` in
  `src/`. Jobs: `cron.schedule('…'` in `supabase/migrations/`. Paths: `/sitemap.xml` and
  `/robots.txt` when `worker/index.mjs` has them. Controls: every string literal inside a `title`,
  `label`, `accessibilityLabel` or `placeholder` attribute in `src/app/` and `src/components/`,
  with `${…}` in a template turned into `<…>`; strings with no letter are left out.
- `problems(features: Feature[], items: Item[]): string[]`. One line per problem, sorted, each
  naming the kind, the name and the file: a screen not on any Where line; a function, table, job or
  path not on any Database line (screens and paths may be on Where); a control with no matching
  entry on any Controls or Where line; and, for screens, functions, tables and jobs, a listed name
  the source does not have ("listed but gone").
- Run as `node scripts/feature-list.mjs`: prints `problems` for the real repo, exit code 1 when any.

- [ ] Write failing tests on a temp-folder fixture repo (as `check-bundle.test.mjs` builds one):
  each kind is found with its file; a template and a two-way choice give the expected control
  names; a fixture list missing one of each kind gives exactly those lines; a stale function gives
  "listed but gone"; a function named only on a Controls line still counts as missing; a complete
  list gives `[]`.
- [ ] Run: fails.
- [ ] Implement with regular expressions; no parser dependency.
- [ ] Run: passes. Run `node scripts/feature-list.mjs`: prints "no Features section", exit 1.
- [ ] Mutation check; same rule as Task 1.
- [ ] Commit: `feat(docs): compare the feature list with the source`.

### Tasks 3 to 8: the audit, one commit each

Each task writes the entries for its groups under `## Features` and, in the same commit, deletes
the "What works in this beta build" paragraphs those entries replace. Task 3 creates the
`## Features` heading above the old section, with two opening lines: what the fields mean, and that
`<…>` marks a changing part. Task 8 deletes the old heading, which is empty by then.

Procedure for every group:

- [ ] Read the screen file, its components, its `src/lib` code, the database functions it calls
  (their latest definition in `supabase/migrations/`), its `e2e` spec and its `supabase/tests`
  file.
- [ ] Write one entry per feature in the fields and order of "The list". Rules and limits come from
  the code. Where the old paragraph disagrees with the code, the code wins; note it in the commit.
- [ ] Open the screen on the live site with the Playwright CLI, signed out, at 390 px and 1440 px,
  and confirm each Controls name it shows. Delete `.playwright-cli/` after.
- [ ] Run `node scripts/feature-list.mjs`: no remaining line names a file read for this task.
- [ ] Commit: `docs: feature list for <groups>`.

| Task | Groups | Main files |
| --- | --- | --- |
| 3 | Map; Search and filters; Near-me lists | `src/app/index.tsx`, `Map.web.tsx`, `Map.tsx`, `Sheet`, `SearchBox`, `FilterBar`, `Chip`, `ChipRow`, `NearList`, `BestStreets`, `DisplayRow` |
| 4 | Display panel; Check-ins and stars; Add a display | `src/app/d/[slug].tsx`, `DisplayView`, `PhotoViewer`, `Comments`, `LightsTimes`, `ActionNote`, `src/app/add.tsx` |
| 5 | Routes and Tonight; Drive mode; Light hunt; Tours | `RoutePlanner`, `RouteParts`, `TonightCard`, `src/app/drive.tsx`, `DriveMode`, `src/app/hunt.tsx`, `LightHunt`, `src/app/tour/[id].tsx`, `SaveTour`, `PopularTours`, `AddToTour` |
| 6 | Profiles and social; Owner; Sign-in and account | `src/app/u/[handle].tsx`, `src/app/me.tsx`, `MyLists`, `Alerts`, `ClaimListing`, `OwnerPanel`, `src/app/login.tsx`, `DeleteAccount` |
| 7 | Moderation; City pages; Rules page; Not found and crash screens | `src/app/admin.tsx`, `src/app/[state]/[city].tsx`, `src/app/about.tsx`, `src/app/+not-found.tsx`, `Crash` |
| 8 | Installed app and offline; Phone apps; Behind the scenes | `public/sw.js`, `src/lib/pwa.ts`, `app.config.ts`, `worker/`, the `cron.schedule` jobs, `src/lib/mapFiles.ts`, `src/lib/telemetry.ts`, `src/lib/push.ts` |

Task 8 also adds the last test to `scripts/feature-list.test.mjs`:
`problems(parseFeatures(README), sourceItems(repo))` equals `[]`. It is seen to fail first by
running it before the last entries are written.

### Task 9: Check 2, rendered names

**Files:** create `e2e/feature-names.ts`; modify `e2e/a11y.spec.ts`.

**Consumes:** `parseFeatures`, `nameMatches`.

**Produces:** `expectNamesListed(page: Page, data?: string[]): Promise<void>`. It collects the
accessible name of every visible element with role button, link, textbox, combobox, switch,
checkbox, radio or option, drops empty names, names in `data`, and the map library's own names
(one constant list in the file), and expects the names that match no Controls entry to equal `[]`.

- [ ] Add the call inside `expectNoViolations` in `e2e/a11y.spec.ts`, passing the mock's display,
  tour and profile names as `data`. Add a test that sets a button's `aria-label` to
  `Not a listed control` on the map and expects the helper to throw with that name.
- [ ] Run `pnpm exec playwright test e2e/a11y.spec.ts`: the planted-name test passes; any other
  failure names a control the audit missed. Add each to its feature's Controls line, never to the
  allow list unless the map library draws it.
- [ ] For each control the audit found that only shows in a state the file does not open (a
  refusal, an empty list, an error), add a visit of that state with the helper.
- [ ] Run again: passes at both sizes.
- [ ] Mutation check on `e2e/feature-names.ts` where a unit test can reach it; list the rest.
- [ ] Commit: `test: every drawn control is in the feature list`.

### Task 10: Docs and the done-gate

- [ ] `README.md`: in the Checks table, add to `pnpm test:node` that it checks the feature list
  against every screen, database call, scheduled job and fixed control name, and to `pnpm test:e2e`
  that the accessibility scan also checks every drawn control name; add `feature-list.mjs` to the
  `scripts/` line in Layout.
- [ ] `CLAUDE.md`: under "Specifics live in", add: to test a feature, read its entry under Features
  in `README.md` and cover every Controls name, every rule in Does and every result in Expect; a
  new screen, control or database call needs its entry in the same change.
- [ ] Run `pnpm typecheck`, `pnpm lint`, `pnpm test:node`, `pnpm exec playwright test e2e/a11y.spec.ts`.
- [ ] Read the whole diff once; read the Features section top to bottom against the app's 14
  screens.
- [ ] Commit: `docs: point agents at the feature list`.
