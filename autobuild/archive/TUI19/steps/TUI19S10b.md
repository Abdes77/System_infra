# TUI19S10b · Health, customer list and restore in the browser; all staff pages together

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI19S03, TUI19S04, TUI19S09, TUI19S10a.
Requirements: QU19.1, QU19.2, QU19.3, QU19.7, QU19.8, QU19.14, QU19.17, QU19.18.

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below, `--only typecheck`, `--only lint`, `--only check` of `node tools/verify.mjs`, and holds the verify line of your report against the log and the test record of the run. You run the full verify **once**, last, when the step's own tests pass; it takes up to 50 minutes on a loaded machine. Code changed after it began: it does not count, run it again.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S10b)"` (log `.tmp/TUI19S10b-verify.log`, record `.tmp/TUI19S10b-vitest.json`)
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI19S10b-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUI19S10b-verify.log`
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S10b: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S10b: <path>, known cause: <cause>.`
   Red under load before (TUI08's baseline): `packages/server/test/inbox/send/window.test.ts` (5 s limit), `packages/permissions/test/matrix/delegation.test.ts`, `packages/ads-wire-tiktok/test/harden/answers.test.ts`.
   A red assertion never passes, also when it is about a duration (`packages/ads-wire-tiktok/test/harden/files.test.ts`: "less than a second"): repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Reviewer:** if the build's line is the `exit 1` form, read the log and write `Log read: no red case is an assertion`. If you changed code (anything but `autobuild/`, `docs/`, `*.md`), run the full verify again with `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S10b review)"` (log `.tmp/TUI19S10b-review-verify.log`) and write your own `Verify:` line after the same rules. Changed no code: no second verify.
Every `fc.assert` is awaited or returned, else the test cannot fail (board order 118). `git grep -nE '(^|[^.[:alnum:]_])fc\.assert\(' -- apps/admin apps/client apps/workspace packages/blocks packages/blocks-staff packages/i18n e2e tools` lists them: each stands behind `await` or `return`, or is the whole body of an arrow function. One that floats is repaired, and the report says whether its property then holds.
- Board order 143: every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited (without `await` it proves nothing and stays green, and no lint sees it). The builder checks it, and the reviewer reads every new or changed spec and helper for it.

The checks of this step:
- `pg_ctlcluster 16 main start >/dev/null 2>&1; mkdir -p .tmp && PLAYWRIGHT_JSON_OUTPUT_FILE=.tmp/TUI19S10b-browser.json flock /tmp/erp-e2e.lock pnpm test:e2e e2e/a11y/staff-care.spec.ts e2e/a11y/admin.spec.ts e2e/admin --reporter=list,json`
- `node autobuild/steps/tui19-checks.mjs seconds 52 .tmp/TUI19S10b-browser.json e2e/a11y/staff-care.spec.ts`
- `node autobuild/steps/tui19-checks.mjs scans .tmp/TUI19S10b-browser.json alerts change-sets change-set waves waves-new wave tenants health restore restore-start restore-run`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; mkdir -p .tmp && CARE_FULL=1 PLAYWRIGHT_JSON_OUTPUT_FILE=.tmp/TUI19S10b-full-browser.json flock /tmp/erp-e2e.lock pnpm test:e2e e2e/a11y/staff-care.spec.ts --reporter=list,json`
- `node autobuild/steps/tui19-checks.mjs scans .tmp/TUI19S10b-full-browser.json alerts-full change-sets-full change-set-full waves-full waves-new-full wave-full tenants-full health-full restore-full restore-start-full restore-run-full wave-take-back-full`
- `node autobuild/steps/tui19-checks.mjs pictures 2600 alerts change-sets change-set waves waves-new wave tenants health restore restore-start restore-run wave-take-back`
- `node autobuild/steps/tui19-checks.mjs lazy alerts health figures waves wave change-sets change-set restore care-part:phase-progress care-part:metric-chart`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S10b) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S10b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

All eight staff screens work against the real server at desktop and phone width, in both languages, within 52 s of browser time, beside the staff suites that stand, and the owner can look at pictures of them.

## Read

- autobuild/SPEC.md: sections 3 and 8, QU19.14, QU19.17, QU19.18, Decisions 16 to 18
- e2e/{care-pages,plan-pages,db,helpers}.ts, e2e/a11y/{staff-care,admin}.spec.ts, e2e/admin/helpers.ts
- packages/db/migrations/platform: 1110_fleet_health.sql and the file that creates `tenant_restore_runs`; packages/server-admin/src/restore/engine.ts lines 200 to 250
- the blocks "Closing block" of the reports TUI19S02b to S10a

## Owns

- e2e/a11y/staff-care.spec.ts (its parts "customers and health" and "restore"), new helpers in e2e/care-pages.ts and functions in e2e/db.ts (health rows, restore runs)
- docs/pictures/TUI19/{tenants,health,restore,restore-start,restore-run}-*.jpg
- defects in the files of TUI19S01 to S10a, each named in the report
- lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- Existing browser tests, limits, `scan.ts`, the stack. No skip, retry, `waitForTimeout` or excluded rule.
- TUI08's files `apps/admin/src/views/page-parts.tsx` (its exports: SPEC section 4) and `e2e/plan-pages.ts`: used, not copied. Changed only by adding, only with a test that fails without it, and named with its reason under "For the chain session:".
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report.

## Interfaces

- Restore: a finished preview and a running restore are written as the worker writes them; `list`, `get`, `cancel` and the switch are real; the real refusal `source_unavailable` is shown once; only the answer of `start` comes from the test. What the tests write they remove.
- By hand in the browser: from a figure to the filtered list, to the customer, to the health tab with 90 days; the switch on and off; moment, reason and "Show what would change"; the finished preview's report; the start with its typed subdomain; the running restore over a reload, its cancel; past runs, an opened one, its undo point in the form.
- The running restore also proves the guard: while it is open "Stop allowing" is not there.
- **`e2e/a11y/staff-care.spec.ts` stands alone** (SPEC section 8): GitHub runs the suite in three parts, each on a fresh database, so it needs no row that another spec file made. Beyond the seed it makes or seeds everything itself with `unique()` names, compares only with its own rows and never with totals of the platform, and removes or closes what it wrote. The gate proves it by a run of this file alone: `pnpm test:e2e <file>` rebuilds the database first.
- `fourTimes`: once the journey stands and is measured, add names in the order of SPEC section 8 while the slowest of three runs stays at or under 50 s. None fits: it stays empty, and the report shows the seconds that say so.
- If the time does not fit: SPEC section 8 gives the order in which room is found; no name leaves the list. Still too long: `STATUS: BLOCKED` with the measured seconds of each state and journey.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- the staff journey does what SPEC section 8 says for S10b and passes three times in a row by one run with `--repeat-each=3`
- the eleven named states of the staff console are scanned without a serious or critical finding, and the full run (`CARE_FULL=1`: twelve states, all four combinations) as well
- `staff-care.spec.ts` passes alone on a fresh database (the full run of the gate runs nothing else) and beside the old staff suites (the first check)
- the whole folder e2e/admin and e2e/a11y/admin.spec.ts pass unchanged in the same run and database
- at most 52 s for the journey, by the record; the report gives the seconds of each `test.step`, the names in `fourTimes`, and what went back to component tests, if anything had to; the new pictures looked at by you: no cut text, nothing overlapping
- none of the pages, the figures, `PhaseProgress` and `MetricChart` is in the first load of the console; its size stands in the report
- "Plan changes needed:" stands in the report

## Out of scope

- The workspace app (S13a to S14). The other suites (S15).

## Before the full verify (chain D, 24 December 2026)

The local test database `erp_test` grows with every run and makes cases hit their time limits (`autobuild/FINDINGS.md` line 194). Directly before every full `pnpm verify`, builder and reviewer alike, with no test run and no server of this container still running, under `flock /tmp/erp-test.lock`: drop the database `erp_test` (only this one: it holds nothing but leftovers of test runs), then `pnpm db:setup` and `pnpm db:migrate`. Do it also before a red time limit is called "load". Nothing else runs beside a verify. The report gives the seconds of the verify.

## What the review of this step does (chain D, 24 December 2026)

This replaces any sentence above that lets the reviewer run nothing. The reviewer runs the tests of this step and tries to break them (takes the guard out, sees the test go red, puts it back), follows each new or changed function, procedure or operation to ALL its callers, and lists in the review what was run, with results, and which files were read. A second full `pnpm verify` is needed only when the review changed code. A review of sign-in, permissions, money or isolation that ran nothing is done again.

## "Close with a note" on the billing alerts (chain D's ruling, 24 December 2026, 04:33 UTC)

TUI08 builds `alerts.resolve({ id, note })` as its step S12d: grant `alerts.manage`; only for kinds whose rule says "closed by a person" (`billing_duplicate` in state `cancelled`, `billing_unattached`, `billing_unprovisioned` with reason `address_taken`), every other alert answers `not_allowed`; note 3 to 500 characters, kept in the staff audit row; `already_resolved` on a resolved alert. The exact shape is added below this line when it is known. Without it here or in the tree, build no button and no server code, and say so under "For the chain session".

With it: a button "Close with a note" beside "Acknowledge" on these alerts only, through `ConfirmCare` with the customer's name where there is one and the note as its reason. Component tests: note too short; not allowed for this kind; already resolved by a colleague (the page says so and reads the list again); no grant (no button); the request really sent (real client, `fetch` faked). No browser seconds for it.

Addition (04:35 UTC): each alert of the list answer says whether a person can close it. The page shows the button by that answer alone, keeps no list of kinds of its own, and takes a missing field for "no" (a test for each).

### Shape of `alerts.resolve` (TUI08S12d, as of 24 Dec 04:37; write "shape as of 24 Dec 04:37" in the report)

- Call `alerts.resolve({ id: string, note: string })`, answers the alert, closed (`resolvedAt` set). Grant `alerts.manage`, feature `admin.core`. Exported `ALERT_NOTE_MIN = 3`, `ALERT_NOTE_MAX = 500`, counted after trimming; the server trims.
- Every alert of `list`, `acknowledge` and `resolve` has `resolvable?: boolean`; false or absent: no button. Closed by hand, the alert carries `params.resolvedBy = 'staff'`; absent when the system closed it. Who and the note stand only in the staff audit row (action `alerts.resolve`, target `alert:<id>`, `detail.note`): the page says "closed by staff" and points to the audit log, and never shows a note.
- Refusals leave the alert as it was. 422 `VALIDATION`, issues `[{ path, code }]`: id `invalid_id`; note `required`, `too_short`, `too_long` (issues of both come together). 404 `NOT_FOUND`. 409 `CONFLICT` reason `already_resolved` (asked first) or `not_allowed` (also when its state changed meanwhile): the page reads the list again and says in words what happened. 403 `FORBIDDEN`, 401 `UNAUTHENTICATED`.
- The contract is not in this branch unless the orchestrator merged TUI08's commit before this step: look for `resolve` under `alerts` in `packages/api-contract-admin/src/contract.ts`. If it is not there, do not copy it and do not cast types around it: leave the button out and say so; everything else of this step is built.

Correction (04:47 UTC): a `billing_duplicate` closed by hand never opens again as `not_cancelled_yet`; it opens anew only after `kept`. `billing_unattached` and `billing_unprovisioned` closed by hand open again only for a NEW reason. The page's words promise nothing else.

## Added 24 December 2026, 11:16 UTC (chain session, from TUI08's review of S12d)
- "Close with a note": the note cannot be erased later. Beside the field stands a short hint from the catalogue: no name, e-mail address or card number in the note.
- When Stripe refuses our cancelling of a second subscription and staff cancel it by hand at Stripe, that alert stays on the list: it can only be marked as seen, the system does not close it. Say so in the alert's text and give it no button that promises more (the button follows `resolvable`, never the kind).

**Every form of this step (chain session, 24 December 2026, 12:02 UTC).** The builder tests it, the reviewer asks it again AND RUNS it, and both write the answers in their report:
1. Opened and saved without touching anything: what exactly is sent, and is it what the server does by itself for a record made without the form? (Read the server's own defaults, not the test's expectation.)
2. An edit saved untouched changes nothing: no field written, no default over a stored value, no empty over a limit, setting or filter.
3. Does the procedure read a missing or empty member as "none", "all" or "unlimited"? Then the form never sends or leaves out that member by accident (an empty choice is refused, not sent as "everybody").

**State kept on the client (order 387).** What a screen keeps in the browser (a module-level map, a store, sessionStorage or localStorage, a draft kept between visits) is never served to another staff member in the same browser: keyed by the signed-in user's id, or dropped when that id changes; customer data never goes into localStorage. A step that adds such state: the reviewer asks and runs "sign in as B in the same browser, is anything of A's shown or sent?" The gap of the shared query cache (`packages/runtime`, `apps/admin/src/api.ts`) is not ours: do not repair it.
- From the review of S10a: "Next page" and "Previous page" of the customer list (`apps/admin/src/views/tenants/list.tsx`) lose the focus when the click brings the last (or first) page, because the button becomes `disabled`. `useKeepFocus` (`views/care/keep-focus.tsx`) does not cover a button that stays but is disabled: repair it there or in the list, with a test that is red without it.
