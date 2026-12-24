# TUI19S05b · Upgrades in waves: the page of one upgrade with its report

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI19S05a.
Requirements: QU19.4, QU19.13, QU19.14, QU19.20.

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below, `--only typecheck`, `--only lint`, `--only check` of `node tools/verify.mjs`, and holds the verify line of your report against the log and the test record of the run. You run the full verify **once**, last, when the step's own tests pass; it takes up to 50 minutes on a loaded machine. Code changed after it began: it does not count, run it again.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S05b)"` (log `.tmp/TUI19S05b-verify.log`, record `.tmp/TUI19S05b-vitest.json`)
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI19S05b-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUI19S05b-verify.log`
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S05b: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S05b: <path>, known cause: <cause>.`
   Red under load before (TUI08's baseline): `packages/server/test/inbox/send/window.test.ts` (5 s limit), `packages/permissions/test/matrix/delegation.test.ts`, `packages/ads-wire-tiktok/test/harden/answers.test.ts`.
   A red assertion never passes, also when it is about a duration (`packages/ads-wire-tiktok/test/harden/files.test.ts`: "less than a second"): repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Reviewer:** if the build's line is the `exit 1` form, read the log and write `Log read: no red case is an assertion`. If you changed code (anything but `autobuild/`, `docs/`, `*.md`), run the full verify again with `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S05b review)"` (log `.tmp/TUI19S05b-review-verify.log`) and write your own `Verify:` line after the same rules. Changed no code: no second verify.
Every `fc.assert` is awaited or returned, else the test cannot fail (board order 118). `git grep -nE '(^|[^.[:alnum:]_])fc\.assert\(' -- apps/admin apps/client apps/workspace packages/blocks packages/blocks-staff packages/i18n e2e tools` lists them: each stands behind `await` or `return`, or is the whole body of an arrow function. One that floats is repaired, and the report says whether its property then holds.

The checks of this step:
- `pnpm test --project browser apps/admin/test/wave.test.tsx apps/admin/test/waves.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`
- `node autobuild/steps/tui19-checks.mjs lazy wave`
- `node autobuild/steps/tui19-checks.mjs views apps/admin/src/routes/waves`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S05b) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S05b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

Staff read, before anything changes, who gets what and who cannot be upgraded, and later why somebody was not.

## Read

- autobuild/SPEC.md: QU19.4, QU19.20
- apps/admin/src/routes/waves/**, src/routes/alerts/** (the pattern); the words `admin.upgradesPage.group.*` (used by routes/upgrades/change-list.tsx)
- packages/api-contract-admin/src/contract.ts: `rollouts.get`, `rollouts.targets`; packages/server-admin/src/fleet/rollouts/plan.ts lines 200 to 460 (codes `at_target`, `not_active`, issues)
- `apps/admin/test/care-support.tsx` (the faked staff API, TUI19S02a)

## Owns

- apps/admin/src/routes/waves/wave/{page.tsx,wave-view.tsx,targets-view.tsx,words.ts}, a first apps/admin/src/routes/waves/control/index.tsx (TUI19S06 owns that folder from then on)
- new queries in routes/waves/queries.ts, one route in care/routes.tsx
- apps/admin/test/wave.test.tsx; `admin.wave`
- lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- List and form of TUI19S05a, but for a defect you prove.
- TUI08's files `apps/admin/src/views/page-parts.tsx` (its exports: SPEC section 4) and `e2e/plan-pages.ts`: used, not copied. Changed only by adding, only with a test that fails without it, and named with its reason under "For the chain session:".
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report.

## Interfaces

- Route `/upgrades/waves/$rolloutId?state=&wave=`; marker `care-page:wave`.
- `waveQuery(rolloutId)`, `waveTargetsQuery(...)` in `queries.ts`, used by S06. While `planning` the page reads again every 5 s, not in a hidden window.
- A place `<WaveControl rollout={...} />` from `routes/waves/control/index.tsx`; here that file draws the state in words and nothing else.
- `targetReason(target, t)` in `words.ts`: words for `at_target`, `not_active`, each kind of issue, and for a failed customer `errorCode` with `errorMessage` below; the codes S06 also meets when taking back (`workflow_issues`, `not_upgraded`, `not_provisioned`, `VALIDATION`, `CONFLICT`, `CONFIG_FORMAT`, `TENANT_NOT_FOUND`, `ERROR`); a code without words is shown as it is.
- The page is a container and a view (QU19.20): the view gets data, callbacks and link targets by props and imports no api, router, query or oRPC; the check `views` proves it, helpers included.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- component tests: `planning` with a count and no total, `empty`, `ready`; counts per state; filter by state and wave in the address; "Load more"
- each code of `targetReason`, an unknown code as it is, a failed customer with its message, the sentence that failed customers are not tried again with its link
- wave 0 named as the own workspace; `name` and `subdomain` null
- not found; without `upgrades.run` no call of `rollouts`; without `templates.read` the template by its id, said why

## Out of scope

- Start, pause, resume, cancel, take back, progress (S06). A browser test (S10a).

## Found by the review of S02a (binding for this step)

Details, with line numbers: `autobuild/reports/TUI19S02a.review.md`, "For the chain session". The page of this step must not show these faults, each with a component test that fails without the guard (`page-parts.tsx` is changed only by adding, and not where TUI08 has repaired it in the meantime):

- Point 4: a bare ConfirmDialog calls twice on two fast clicks: use ConfirmCare.
- Point 5: a failed refresh with old data on screen is silent in PageState: the page says it itself.

## Before the full verify (chain D, 24 December 2026)

The local test database `erp_test` grows with every run and makes cases hit their time limits (`autobuild/FINDINGS.md` line 194). Directly before every full `pnpm verify`, builder and reviewer alike, with no test run and no server of this container still running, under `flock /tmp/erp-test.lock`: drop the database `erp_test` (only this one: it holds nothing but leftovers of test runs), then `pnpm db:setup` and `pnpm db:migrate`. Do it also before a red time limit is called "load". Nothing else runs beside a verify. The report gives the seconds of the verify.

## What the review of this step does (chain D, 24 December 2026)

This replaces any sentence above that lets the reviewer run nothing. The reviewer runs the tests of this step and tries to break them (takes the guard out, sees the test go red, puts it back), follows each new or changed function, procedure or operation to ALL its callers, and lists in the review what was run, with results, and which files were read. A second full `pnpm verify` is needed only when the review changed code. A review of sign-in, permissions, money or isolation that ran nothing is done again.
