# TUI19S05a · Upgrades in waves: the list and the form

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI19S02b.
Requirements: QU19.4, QU19.13, QU19.14, QU19.20.

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below, `--only typecheck`, `--only lint`, `--only check` of `node tools/verify.mjs`, and holds the verify line of your report against the log and the test record of the run. You run the full verify **once**, last, when the step's own tests pass; it takes up to 50 minutes on a loaded machine. Code changed after it began: it does not count, run it again.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S05a)"` (log `.tmp/TUI19S05a-verify.log`, record `.tmp/TUI19S05a-vitest.json`)
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI19S05a-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUI19S05a-verify.log`
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S05a: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S05a: <path>, known cause: <cause>.`
   Red under load before (TUI08's baseline): `packages/server/test/inbox/send/window.test.ts` (5 s limit), `packages/permissions/test/matrix/delegation.test.ts`, `packages/ads-wire-tiktok/test/harden/answers.test.ts`.
   A red assertion never passes, also when it is about a duration (`packages/ads-wire-tiktok/test/harden/files.test.ts`: "less than a second"): repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Reviewer:** if the build's line is the `exit 1` form, read the log and write `Log read: no red case is an assertion`. If you changed code (anything but `autobuild/`, `docs/`, `*.md`), run the full verify again with `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S05a review)"` (log `.tmp/TUI19S05a-review-verify.log`) and write your own `Verify:` line after the same rules. Changed no code: no second verify.
Every `fc.assert` is awaited or returned, else the test cannot fail (board order 118). `git grep -nE '(^|[^.[:alnum:]_])fc\.assert\(' -- apps/admin apps/client apps/workspace packages/blocks packages/blocks-staff packages/i18n e2e tools` lists them: each stands behind `await` or `return`, or is the whole body of an arrow function. One that floats is repaired, and the report says whether its property then holds.

The checks of this step:
- `pnpm test --project browser apps/admin/test/waves.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`
- `node autobuild/steps/tui19-checks.mjs lazy waves`
- `node autobuild/steps/tui19-checks.mjs views apps/admin/src/routes/waves`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S05a) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S05a.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

Staff see every upgrade in waves and plan a new one with the right template, customers and limits, without changing anything at a customer.

## Read

- autobuild/SPEC.md: QU19.4, QU19.20, sections 6 and 7, Decisions 3 and 21
- apps/admin/src/routes/upgrades/page.tsx, apps/admin/src/views/care/**, src/routes/alerts/** (the pattern)
- use, do not rebuild: `templatesQuery`, `templateVersionsQuery` of routes/templates/queries.ts; `plansQuery`, `tenantsQuery`, `issuesOf` of src/api.ts
- packages/api-contract-admin/src/contract.ts: `rollouts.list`, `create`; packages/server-admin/src/fleet/rollouts/plan.ts lines 1 to 60 (limits, selector)
- `apps/admin/test/care-support.tsx` (the faked staff API, TUI19S02a)

## Owns

- apps/admin/src/routes/waves/{page.tsx,waves-view.tsx,form.tsx,queries.ts}
- apps/admin/src/views/care/upgrade-tabs.tsx, its line in apps/admin/src/routes/upgrades/page.tsx, one route in care/routes.tsx
- apps/admin/test/waves.test.tsx; `admin.waves`
- lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- The page "Upgrades" one customer after the other, its heading and its label "Template". `/upgrades/waves` and `UpgradeTabs`: At 390 px every control in `main` is at least 44 px high, by `TOUCH` of page-parts.tsx: the browser scan of S10a measures the whole page.
- TUI08's files `apps/admin/src/views/page-parts.tsx` (its exports: SPEC section 4) and `e2e/plan-pages.ts`: used, not copied. Changed only by adding, only with a test that fails without it, and named with its reason under "For the chain session:".
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report.

## Interfaces

- Route `/upgrades/waves?state=&new=1&template=&version=`; marker `care-page:waves`. `?new=1` opens the drawer filled in and calls nothing that writes.
- `UpgradeTabs({ current })`: "One after the other" and "In waves" (`upgrades.run`); TUI19S07 adds "Change sets" (`templates.read`). It stands above the message "may not run upgrades" too.
- Regions are typed; each shows its customers from `tenants.list({ region, limit: 1 }).total`, and one with none is refused in the form.
- A second permission that is missing: one line says so, and no call is made that would be refused.
- The page is a container and a view (QU19.20): the view gets data, callbacks and link targets by props and imports no api, router, query or oRPC; the check `views` proves it, helpers included.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- component tests, list: states in words, filter in the address, "Load more", who made it ("you", a name, "a colleague")
- form: defaults, each limit at its field, sizes added and removed, plans, regions with 0 and 3 customers, customers chosen by search and left out, `rollout_open` with a link, `unknown_template_version`, the note
- `?new=1&template=&version=` fills the form and makes no `rollouts.create`; after creating, the page of the new upgrade opens
- without `upgrades.run` no call of `rollouts`; without `templates.read` the template by its id and no form; without `tenants.read` a form for everybody only; each says why
- the existing tests of "Upgrades" pass unchanged

## Out of scope

- The page of one upgrade (S05b). Change sets (S07). A browser test (S10a).

## Found by the review of S02a (binding for this step)

Details, with line numbers: `autobuild/reports/TUI19S02a.review.md`, "For the chain session". The page of this step must not show these faults, each with a component test that fails without the guard (`page-parts.tsx` is changed only by adding, and not where TUI08 has repaired it in the meantime):

- Point 1: the focus is lost on pages that are no StaffPage: give their h1 data-slot="page-title" tabIndex={-1}.
- Point 3: two fast clicks on Save in FormDrawer send twice: guard the page, also while the drawer fades out.
- Point 4: a bare ConfirmDialog calls twice on two fast clicks: use ConfirmCare.

## Before the full verify (chain D, 24 December 2026)

The local test database `erp_test` grows with every run and makes cases hit their time limits (`autobuild/FINDINGS.md` line 194). Directly before every full `pnpm verify`, builder and reviewer alike, with no test run and no server of this container still running, under `flock /tmp/erp-test.lock`: drop the database `erp_test` (only this one: it holds nothing but leftovers of test runs), then `pnpm db:setup` and `pnpm db:migrate`. Do it also before a red time limit is called "load". Nothing else runs beside a verify. The report gives the seconds of the verify.

## The call must really be sent (board order 160)

`@orpc/client` 1.17.3 sends no request for a procedure whose last name is `bind`, `valueOf`, `toString` or `toJSON`, and the page takes that for success; a test that fakes the whole client does not see it. Name no procedure so. For every action of this step after which the page shows success, at least one component test runs the REAL client of `apps/admin/src/api.ts` with `fetch` faked under its link, and asserts the request that was sent (path and input) as well as the message shown.

## What the review of this step does (chain D, 24 December 2026)

This replaces any sentence above that lets the reviewer run nothing. The reviewer runs the tests of this step and tries to break them (takes the guard out, sees the test go red, puts it back), follows each new or changed function, procedure or operation to ALL its callers, and lists in the review what was run, with results, and which files were read. A second full `pnpm verify` is needed only when the review changed code. A review of sign-in, permissions, money or isolation that ran nothing is done again.
