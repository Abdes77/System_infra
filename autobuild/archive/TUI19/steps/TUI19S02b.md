# TUI19S02b · Alerts: the first page, the places for routes and menu, the first browser part

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI19S02a.
Requirements: QU19.1, QU19.13, QU19.14, QU19.15, QU19.16, QU19.17, QU19.18, QU19.20.

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below, `--only typecheck`, `--only lint`, `--only check` of `node tools/verify.mjs`, and holds the verify line of your report against the log and the test record of the run. You run the full verify **once**, last, when the step's own tests pass; it takes up to 50 minutes on a loaded machine. Code changed after it began: it does not count, run it again.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S02b)"` (log `.tmp/TUI19S02b-verify.log`, record `.tmp/TUI19S02b-vitest.json`)
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI19S02b-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUI19S02b-verify.log`
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S02b: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S02b: <path>, known cause: <cause>.`
   Red under load before (TUI08's baseline): `packages/server/test/inbox/send/window.test.ts` (5 s limit), `packages/permissions/test/matrix/delegation.test.ts`, `packages/ads-wire-tiktok/test/harden/answers.test.ts`.
   A red assertion never passes, also when it is about a duration (`packages/ads-wire-tiktok/test/harden/files.test.ts`: "less than a second"): repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Reviewer:** if the build's line is the `exit 1` form, read the log and write `Log read: no red case is an assertion`. If you changed code (anything but `autobuild/`, `docs/`, `*.md`), run the full verify again with `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S02b review)"` (log `.tmp/TUI19S02b-review-verify.log`) and write your own `Verify:` line after the same rules. Changed no code: no second verify.
Every `fc.assert` is awaited or returned, else the test cannot fail (board order 118). `git grep -nE '(^|[^.[:alnum:]_])fc\.assert\(' -- apps/admin apps/client apps/workspace packages/blocks packages/blocks-staff packages/i18n e2e tools` lists them: each stands behind `await` or `return`, or is the whole body of an arrow function. One that floats is repaired, and the report says whether its property then holds.
Write under "For the chain session:" of your review: `e2e/plan-pages.ts is in commit <hash>`, the hash from `git log -1 --format=%H -- e2e/plan-pages.ts` (the gate commits the step before your review), and whether you changed the file after it.
- Board order 143: every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited (without `await` it proves nothing and stays green, and no lint sees it). The builder checks it, and the reviewer reads every new or changed spec and helper for it.

The checks of this step:
- `pnpm test --project browser apps/admin/test/alerts.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`
- `node autobuild/steps/tui19-checks.mjs lazy alerts`
- `node autobuild/steps/tui19-checks.mjs views apps/admin/src/routes/alerts`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; mkdir -p .tmp && PLAYWRIGHT_JSON_OUTPUT_FILE=.tmp/TUI19S02b-browser.json flock /tmp/erp-e2e.lock pnpm test:e2e e2e/a11y/staff-care.spec.ts --reporter=list,json`
- `node autobuild/steps/tui19-checks.mjs seconds 7 .tmp/TUI19S02b-browser.json`
- `node autobuild/steps/tui19-checks.mjs scans .tmp/TUI19S02b-browser.json alerts`
- `node autobuild/steps/tui19-checks.mjs pictures 300 alerts`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S02b) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S02b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

Staff see what needs attention at `/alerts`, open the alert of a mail directly, take it on, and run the isolation check; every later page has one place for its route, its menu entry and its browser test, and a pattern that was seen in a real browser.

## Read

- autobuild/SPEC.md: QU19.1, QU19.13 to QU19.18, QU19.20, sections 6 to 8, Decisions 2, 3, 16, 18
- apps/admin/src/router.tsx, src/api.ts, src/views/shell.tsx, src/views/shell.test.tsx, src/views/page-parts.tsx, src/views/care/confirm.tsx
- use, do not rebuild: `useFormat` of apps/admin/src/routes/operations/format.ts, `Toast` of routes/operations/toast.tsx
- packages/api-contract-admin/src/contract.ts: `alerts`, `isolation`, `fleet`; packages/server-admin/src/procedures/fleet.ts; packages/server-admin/src/fleet/alerts.ts near line 595 (the address in the mail)
- e2e/helpers.ts, e2e/db.ts, e2e/admin/helpers.ts, e2e/a11y/{scan.ts,admin.spec.ts}, e2e/plan-pages.ts (commit 442d25f13, merged; never run yet); `apps/admin/test/care-support.tsx` (the faked staff API, TUI19S02a)

## Owns

- apps/admin/src/routes/alerts/{page.tsx,alerts-view.tsx,queries.ts}, apps/admin/src/views/care/{nav.ts,routes.tsx}
- one line each in apps/admin/src/router.tsx (`...careRoutes(authRoute)`) and apps/admin/src/views/shell.tsx (`...careNav`)
- e2e/a11y/staff-care.spec.ts, e2e/care-pages.ts, new functions in e2e/db.ts, in e2e/plan-pages.ts only additions and what its first run proves wrong, docs/pictures/TUI19/alerts-*.jpg
- apps/admin/test/alerts.test.tsx; `admin.alerts`
- lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- Existing entries, addresses and tests of the console; `scan.ts`; `playwright.config.ts`; `apps/admin/tailwind.ts` (it already scans blocks-staff).
- TUI08's files `apps/admin/src/views/page-parts.tsx` (its exports: SPEC section 4) and `e2e/plan-pages.ts`: used, not copied. Beyond what stands under "Interfaces", changed only by adding, only with a test that fails without it, and named with its reason under "For the chain session:".
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report.

## Interfaces

- `careNav`: entries `{ to, labelKey, permission }`; today one: `/alerts`, `fleet.read`. No label may contain "Upgrades" or "Operations" (existing browser tests find these by part of the name). `careRoutes(authRoute)`: routes whose pages load by `lazyRouteComponent`; if its types do not hold, one marked block in router.tsx instead, said in the report.
- Every page and tab of the track draws `data-care-page="care-page:<name>"` on its root, one literal string in its own file. Here `alerts`.
- The page is a container and a view (QU19.20): the view gets data, callbacks and link targets by props and imports no api, router, query or oRPC; the check `views` proves it, helpers included.
- The list is read again every 60 s, not in a hidden window. Name of a customer: `tenants.list({ health: "bad" })` once, `tenants.get` for an opened alert without a name; a link the reader may not follow is a sentence.
- **`e2e/plan-pages.ts` stands** (missing: `STATUS: BLOCKED`, never write it): `scanEverywhere(page, label)` four readings; `scanPhone(page, label)` the two at phone width; `scanOpen(page, label)` desktop in English and phone in `ar-XB`, **only with a dialog or drawer open: it waits for one**. Each phone reading also fails for sideways scrolling and for a control under 44 px in `main` or a dialog, also behind an open drawer. It has never run: this step is its first proof. Most pages of the track have no dialog open, so add `scanTwice(page, label)`, the two readings of `scanOpen` without waiting for a dialog; existing names and what they do stay. If `sizePhone` and `accessProblems` or a faster scan of TUI08 are in the tree, use them, build no second one.
- `staff-care.spec.ts` holds **one** test, one journey with one sign-in, `test.setTimeout(120_000)` and one `test.step` per page; S10a and S10b add their pages to it. It walks all staff screens (SPEC section 8). `care-pages.ts`: `fullRun` (true with `CARE_FULL=1` or `CARE_PICTURES=1`: the only place for `wave-take-back`; a full run only adds steps, it leaves none out); `fourTimes`, the names read in all four combinations in the suites too, empty here, filled by S10b and S14; `scanned(page, name)`, which reads a state twice (desktop in English, phone in `ar-XB`; `scanOpen` with a dialog open, else `scanTwice`; a name in `fourTimes` by `scanEverywhere`) inside `test.step("scan: <name>")`, and with `CARE_FULL=1` in all four combinations by `scanEverywhere` inside `"scan: <name>-full"`; `picture(page, name)`, which writes `docs/pictures/TUI19/<name>-desktop.jpg` (1600 px) and `-phone.jpg` (390 px), quality 70, only with `CARE_PICTURES=1`.
- **`e2e/a11y/staff-care.spec.ts` stands alone** (SPEC section 8): GitHub runs the suite in three parts, each on a fresh database, so it needs no row that another spec file made. Beyond the seed it makes or seeds everything itself with `unique()` names, compares only with its own rows and never with totals of the platform, and removes or closes what it wrote. The gate proves it by a run of this file alone: `pnpm test:e2e <file>` rebuilds the database first.
- If the time does not fit: SPEC section 8 gives the order in which room is found; no name leaves the list. Still too long: `STATUS: BLOCKED` with the measured seconds of each state and journey.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- component tests: open, resolved, all; severity; "Load more"; an alert opened by `?id=` from the open list, from a later page, and not found after five pages; customer name known, unknown, and of a resolved alert (`tenants.get`)
- acknowledge: only with `alerts.manage`, without a second question; the row shows "you", a name with `staff.manage`, else "a colleague"; `alert_resolved` said and the list read again
- isolation check: asks first, shows time, databases and defects, `isolation_running` in words, the last ten checks
- loading, empty, error with "Try again", no permission, read only; without `fleet.read` no call of `fleet`, `alerts` or `isolation`; without `tenants.read` no call of `tenants`; support finds no dead link to waves
- the menu entry appears with `fleet.read` only; shell.test.tsx and page-data.test.tsx pass unchanged; the page is no part of the first load
- browser: the row of SPEC section 8 with the isolation check run through its confirmation, at most 7 s, alone on a fresh database (the gate), three times in a row by `--repeat-each=3` once; what the test writes it removes; no skip, retry or `waitForTimeout`
- the report gives the measured seconds of one `scanEverywhere` and one reading in two (`scanTwice` or `scanOpen`), and what the plan of SPEC section 8 costs with these figures
- under "For the chain session:" the report says of `e2e/plan-pages.ts`: which of its functions ran for the first time here, every changed line with the failure that proved it, or "unchanged but for `scanTwice`"; TUI19S02a's lines on `page-parts.tsx` are repeated
- both pictures looked at by you: no cut text, nothing overlapping

## Out of scope

- Health tab and figures (S03, S04). Every other browser journey (S10a, S10b, S14).
