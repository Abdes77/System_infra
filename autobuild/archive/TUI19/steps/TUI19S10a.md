# TUI19S10a · Waves and change sets in the browser

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI19S06, TUI19S07.
Requirements: QU19.4, QU19.5, QU19.6, QU19.14, QU19.17, QU19.18.

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below, `--only typecheck`, `--only lint`, `--only check` of `node tools/verify.mjs`, and holds the verify line of your report against the log and the test record of the run. You run the full verify **once**, last, when the step's own tests pass; it takes up to 50 minutes on a loaded machine. Code changed after it began: it does not count, run it again.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S10a)"` (log `.tmp/TUI19S10a-verify.log`, record `.tmp/TUI19S10a-vitest.json`)
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI19S10a-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUI19S10a-verify.log`
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S10a: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S10a: <path>, known cause: <cause>.`
   Red under load before (TUI08's baseline): `packages/server/test/inbox/send/window.test.ts` (5 s limit), `packages/permissions/test/matrix/delegation.test.ts`, `packages/ads-wire-tiktok/test/harden/answers.test.ts`.
   A red assertion never passes, also when it is about a duration (`packages/ads-wire-tiktok/test/harden/files.test.ts`: "less than a second"): repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Reviewer:** if the build's line is the `exit 1` form, read the log and write `Log read: no red case is an assertion`. If you changed code (anything but `autobuild/`, `docs/`, `*.md`), run the full verify again with `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S10a review)"` (log `.tmp/TUI19S10a-review-verify.log`) and write your own `Verify:` line after the same rules. Changed no code: no second verify.
Every `fc.assert` is awaited or returned, else the test cannot fail (board order 118). `git grep -nE '(^|[^.[:alnum:]_])fc\.assert\(' -- apps/admin apps/client apps/workspace packages/blocks packages/blocks-staff packages/i18n e2e tools` lists them: each stands behind `await` or `return`, or is the whole body of an arrow function. One that floats is repaired, and the report says whether its property then holds.
- Board order 143: every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited (without `await` it proves nothing and stays green, and no lint sees it). The builder checks it, and the reviewer reads every new or changed spec and helper for it.

The checks of this step:
- `pg_ctlcluster 16 main start >/dev/null 2>&1; mkdir -p .tmp && PLAYWRIGHT_JSON_OUTPUT_FILE=.tmp/TUI19S10a-browser.json flock /tmp/erp-e2e.lock pnpm test:e2e e2e/a11y/staff-care.spec.ts --reporter=list,json`
- `node autobuild/steps/tui19-checks.mjs seconds 32 .tmp/TUI19S10a-browser.json`
- `node autobuild/steps/tui19-checks.mjs scans .tmp/TUI19S10a-browser.json alerts change-sets change-set waves waves-new wave`
- `node autobuild/steps/tui19-checks.mjs pictures 1500 alerts change-sets change-set waves waves-new wave wave-take-back`
- `node autobuild/steps/tui19-checks.mjs lazy waves wave change-sets change-set`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S10a) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S10a.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

A change set goes through a real server into a template, out to a customer in waves and back again, at desktop and phone width, in both languages, and the staff journey so far stays within 32 s.

## Read

- autobuild/SPEC.md: section 8, QU19.14, QU19.17, QU19.18, Decisions 16 to 18
- e2e/{care-pages,plan-pages,db,helpers}.ts, e2e/a11y/staff-care.spec.ts, e2e/admin/helpers.ts, .env.e2e (names only)
- packages/server-admin/src/fleet/rollouts/tick.ts (`runRolloutTick` and its options)
- the blocks "Closing block" of the reports TUI19S02b, S05a, S05b, S06, S07

## Owns

- e2e/a11y/staff-care.spec.ts (its part "change sets and waves"), tools/e2e/rollout-tick.ts, new helpers in e2e/care-pages.ts and functions in e2e/db.ts
- docs/pictures/TUI19/{waves,waves-new,wave,wave-take-back,change-sets,change-set}-*.jpg
- defects in the files of TUI19S05a, S05b, S06 and S07, each named in the report
- lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- Existing browser tests, limits, `scan.ts`, the stack. No skip, retry, `waitForTimeout` or excluded rule.
- TUI08's files `apps/admin/src/views/page-parts.tsx` (its exports: SPEC section 4) and `e2e/plan-pages.ts`: used, not copied. Changed only by adding, only with a test that fails without it, and named with its reason under "For the chain session:".
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report.

## Interfaces

- `tools/e2e/rollout-tick.ts <rolloutId>`: refuses any database but `erp_e2e`; ticks this one upgrade by its id with a cursor of its own until it is no longer open or 20 s are over. No other fleet work runs.
- Template and customer are made by the staff API, the planning and the wave by the tick from outside. By hand in the browser: the change set made in its form, previewed and applied; from its button to the filled-in drawer (`waves-new` scanned), the waves made, started, one wave done, taken back, each change with its confirmation; both lists opened, checked for the made row and scanned. `wave-take-back` is scanned only in the full run.
- **`e2e/a11y/staff-care.spec.ts` stands alone** (SPEC section 8): GitHub runs the suite in three parts, each on a fresh database, so it needs no row that another spec file made. Beyond the seed it makes or seeds everything itself with `unique()` names, compares only with its own rows and never with totals of the platform, and removes or closes what it wrote. The gate proves it by a run of this file alone: `pnpm test:e2e <file>` rebuilds the database first.
- The change set and the waves use a template of their own and one chosen customer of their own (`unique()`), so that no other suite in the same database sees them. What the tests write they remove or leave closed.
- If the time does not fit: SPEC section 8 gives the order in which room is found; no name leaves the list. Still too long: `STATUS: BLOCKED` with the measured seconds of each state and journey.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- the journey does what its row in SPEC section 8 says; it passes three times in a row by one run with `--repeat-each=3`
- the file passes alone on a fresh database: the first check of the gate runs nothing else
- the five named states of this part are scanned without a serious or critical finding
- the keyboard alone opens, fills and sends the drawer and confirms the start of the waves, and the focus comes back
- at most 32 s for the whole journey so far, by the record, and the seconds of each `test.step` in the report; the twelve pictures looked at by you: no cut text, nothing overlapping
- "Plan changes needed:" stands in the report

## Out of scope

- Health, list, restore (S10b). The workspace app (S14).

## Before the full verify (chain D, 24 December 2026)

The local test database `erp_test` grows with every run and makes cases hit their time limits (`autobuild/FINDINGS.md` line 194). Directly before every full `pnpm verify`, builder and reviewer alike, with no test run and no server of this container still running, under `flock /tmp/erp-test.lock`: drop the database `erp_test` (only this one: it holds nothing but leftovers of test runs), then `pnpm db:setup` and `pnpm db:migrate`. Do it also before a red time limit is called "load". Nothing else runs beside a verify. The report gives the seconds of the verify.

## The alert of a double subscription (chain D, 24 December 2026, from TUI08S12a)

TUI08 adds a kind of row to `platform.alerts`, shown by the existing `alerts.list`: rule and code `billing_duplicate`, key `billing_duplicate:<subscription id>`, subject the tenant, params `tenantId`, `keptSubscriptionId`, `duplicateSubscriptionId`, `invoiceId` (or `none`), `state`: `not_cancelled_yet` (critical), `cancelled` (warning; open until staff have refunded), `kept` (resolved: the second became the subscription because the first had ended). When this was written it was not reviewed: before you start, read the newest names in `git show origin/claude/final-build-tui08` (after `git fetch origin claude/final-build-tui08`); if they are not there, build on the names above and say so under "For the chain session".

- The alerts page and the customer's health tab say what staff have to DO, per state, from the catalog, for example: refund invoice <id> in Stripe, then acknowledge. `invoiceId` `none` has a sentence of its own and never shows the word "none" as an invoice.
- Both subscription ids and the invoice id can be copied by mouse and keyboard, and a screen reader hears that they were copied.
- Staff can only acknowledge it. The page sends nothing to Stripe and offers no refund button.
- An unknown state shows the state as it is, never an empty row.
- Component tests: each state, `none`, an unknown state, copying. No browser seconds for it.

TUI08 brings three kinds, not one (chain D, 03:28 UTC); the rules above hold for each, with their own sentence of what to do: `billing_duplicate` (as above), `billing_unattached` (critical: a customer pays and has nothing for it; the platform does not cancel it) and `billing_unprovisioned` (a paid signup whose workspace could not be made; closed once it exists). Take their exact fields from TUI08's branch or from the lines the orchestrator adds here.

## What the review of this step does (chain D, 24 December 2026)

This replaces any sentence above that lets the reviewer run nothing. The reviewer runs the tests of this step and tries to break them (takes the guard out, sees the test go red, puts it back), follows each new or changed function, procedure or operation to ALL its callers, and lists in the review what was run, with results, and which files were read. A second full `pnpm verify` is needed only when the review changed code. A review of sign-in, permissions, money or isolation that ran nothing is done again.

### Exact fields (TUI08S12a and S12c, as of 24 Dec 04:28; they replace the names above; write "fields as of 24 Dec 04:28" in the report)

Platform alerts, none is mailed; a missing id is the text `none`.

1. `billing_duplicate`: rule `billing_duplicate`; code `billing_duplicate` or `billing_duplicate_late`; key `billing_duplicate:<duplicateSubscriptionId>`; subject `tenant/<tenantId>`. Params `tenantId`, `keptSubscriptionId`, `duplicateSubscriptionId`, `invoiceId`, `kind` (`second_checkout` | `late_payment`), `state`: `not_cancelled_yet` (critical), `cancelled` (warning, stays open: a refund is a person's decision), `kept` (resolved).
2. `billing_unattached`: rule and code the same; key `billing_unattached:<subscriptionId>`; subject `tenant/<tenantId>`; critical. Params `tenantId`, `subscriptionId`, `invoiceId`, `reason` (`workspace_closed` | `other_customer` | `customer_of_another_workspace`).
3. `billing_unprovisioned`: rule and code the same; key `billing_unprovisioned:<signupId>`; subject `platform/<signupId>`; critical. Params `signupId`, `subscriptionId`, `invoiceId`, `reason` (`address_taken` | `failed`). Resolved once the workspace exists.

Each kind has its own plain sentence of what happened and what staff do next: a second payment was cancelled, decide on the refund; somebody paid and has nothing, find the payer; a paid signup has no workspace, make it or refund. The ids are copyable text, with a link to the customer where there is one (`billing_unprovisioned` has none). No refund button.

Closing with a note comes in S10b (`alerts.resolve`, built by TUI08). In this step: the server has no procedure for it (`alerts.acknowledge` takes only the id and leaves the alert open). Build no server code. The page offers "Acknowledge" and says plainly that the alert stays open.


From the review of S05a: the counts of customers per region leave out closed customers (the server plans active ones only); the expected numbers of this step do too.

## Added 24 December 2026, 13:00 UTC (from the review of S05b)
- A button that goes away after its click leaves the focus on nothing: "Try again" of a "stale" line, "Load more" on the last page, "Show every customer" (S02b, S05a, S05b). Repair it in ONE place under `apps/admin/src/views/care/` (or `views/`), before the scans, and use it on every page of the track; one test per kind of button, each red with the repair taken out (QU19.14).
- From S06 and its review: `useKeepFocus` in `routes/waves/control/control-view.tsx` already keeps the focus for that page; make it the one place, not a second one. Nothing is chosen beforehand in "Take back": the browser test chooses "Everybody who has it" before "Take back..." can be pressed. Slots: `wave-actions`, `wave-said`, `wave-conflict`, `take-back`, `taking`, `taking-end`; the progress has `data-phase="wave-<n>"`.
- From the review of S07: "restore" never works on a template (`applyOps` answers `not_found`; a template has no layer below). Take it out of the choices of the builder in `apps/admin/src/routes/change-sets/`, and refuse a pasted one at its operation with words from the catalogue: a removed object is added again instead. The three operations and the refusal are tested; one line in `docs/DECISIONS.md`. The server stays as it is.
- "Load more" of `routes/waves/waves-view.tsx` loses the focus on its last page too; the list of change sets has its own repair since S07's review: bring both into the one place.
- Of a change set the browser test uses: markers `care-page:change-sets`, `care-page:change-set`; slots `preview`, `results`, `runs`, `applied-said`, `read-only`; "Paste operations as JSON" then "Add pasted operations" is the shortest way to make one.
