# Health check of /home/user/System_infra (MVP) against docs/BUILD_REPORT.md

**Verdict:** the code matches the report on `verify`, K1, K2, `test:a11y` and `test:e2e`. It does not match on K3: `pnpm kpi:k3` finishes here every time with a reading (target still missed), and the report's account of when and why K3 failed contradicts the repository's own history.

Nothing was fixed or committed, and the working tree is clean at the end. Machine: 4 cores, 15 GB RAM, Node 22.23.5, pnpm 10.28.0, PostgreSQL 16.

## Results per command

| # | Command | Exit | Duration | Result | vs BUILD_REPORT |
|---|---|---|---|---|---|
| 1 | `pg_ctlcluster 16 main start` | 0 | ~2 s | cluster online on 5432 | not in report |
| 2 | `pnpm install --frozen-lockfile` | 0 | 6 s | 660 packages, lockfile up to date | not in report |
| 3 | `pnpm db:setup` | 0 | 0.8 s | `db:setup ok: 4 roles, 5 databases` | not in report |
| 4 | `pnpm verify` (run 1, cold) | 0 | 232.9 s | `verify: ok`; 196 test files passed, 4 skipped; 3888 tests passed, 4 skipped; 21 checks ok; lint 9 warnings | same result; slower (report: 174.9 s) |
| 4b | `pnpm verify` (run 2, extra, typecheck cached) | 0 | 201.8 s | identical counts | same; no flake in 2 runs |
| 5 | `pnpm kpi:k1` | 0 | 16.5 s | `0 leaks (343 cases, 0 failed; tenant tables covered 9 of 9; tenant procedures covered 35 of 35)` | same |
| 6 | `pnpm kpi:k2` | 0 | 6.6 s | `100% (737 of 737 matrix cases pass, 0 fail)` | same |
| 7 | `pnpm test:a11y` | 1 | 57.1 s | 6 passed, 4 failed | same (report: 4 of 10 fail, 49.5 s) |
| 8 | `timeout 720 pnpm kpi:k3` (run 1, fresh seed) | 0 | 213.4 s (61 s of it seeding) | finished; list p95 597.5 ms, grouped total 851.6 ms; "target missed" | better: no statement timeout, a reading is recorded. Verdict unchanged: K3 fails its 300 ms target (report figure: 569.8 ms) |
| 8b | `timeout 720 pnpm kpi:k3` (run 2, extra, already seeded) | 0 | 136.9 s | list p95 627 ms, grouped total 935.3 ms; "target missed" | better, as above |
| 9 | `timeout 900 pnpm test:e2e` | 1 | 602.1 s | 93 tests: 89 passed, 4 failed, 0 skipped | same (report: 89/4, 542.7 s) |
| 10 | `git status --short` | 0 | – | empty | – |

`verify` passed on the first run, so the second run was not required; I ran it for a warm timing and a second flakiness sample.

## Failure details

### test:a11y and test:e2e: the same four tests, one root cause

All four fail on the same axe rule and the same element:

- **Rule:** `aria-allowed-attr` (critical), "ARIA attribute is not allowed: aria-expanded="false"".
- **Element:** `<input data-slot="input" type="search" placeholder="Search records…" aria-label="Search records" aria-controls="_r_7_" aria-expanded="false" autocomplete="off">`.
- **Source:** `/home/user/System_infra/apps/client/src/views/search.tsx` lines 115-122, where line 121 is `aria-expanded={open && searching}`. This is the global record search of extra R63, shown in the app shell on every signed-in screen.

| Test (`e2e/a11y/client.spec.ts`) | Screen where it stopped |
|---|---|
| :49 CRM dashboard, companies list and the deals board | CRM dashboard (en) |
| :66 a record form in a drawer, and a record detail page | record detail page (en); the drawer scan passed |
| :86 billing and members | billing (en) |
| :106 the builder's page editor, roles editor and version history | page editor (en) |

Each test stops at its first failing screen, so the suite never scanned 8 of the 12 screens in these tests. To size the fix I ran a temporary inventory with the same navigation that collects every finding in both languages (files in git-ignored `.tmp/`, deleted afterwards):

- **Serious or critical:** the search input is the only one, on 20 of 24 scans. The 4 clean scans are the two modal screens (record form drawer, change-roles dialog).
- **Fix size:** one element in one file should turn R27's gate green.
- **Moderate findings (do not fail the gate):**
  - `landmark-main-is-top-level`, `landmark-no-duplicate-main`, `landmark-unique`: `<main class="flex-1 p-4">` is nested inside `<main data-slot="sidebar-inset">`.
  - `region`: the sidebar header and menu items sit outside any landmark.
  - `heading-order`: the h3 "Deals by stage" on the dashboard, h3 "Lead" on the deals board, h3 "Main" on record detail.

### kpi:k3: the documented statement timeout does not reproduce

- **Three attempts, all completed:** fresh seed, already seeded, and the harness alone after dropping the OS file cache (list p95 626.1 ms, grouped total 849.1 ms).
- **PostgreSQL log:** no error on `erp_perf`. The only two "canceling statement due to statement timeout" lines in the whole log are on `erp_test`, from the F-10 test that provokes them on purpose.
- **Which query timed out in the build:** unknown. The recorded tail holds only `k3: refusing to record a reading: canceling statement due to statement timeout`, and nothing here came near the limit: the list query ran about 0.5-0.6 s and totals under 1 s.
- **The limit:** 10 s by default, `packages/db/src/tenant-db.ts:17` (security fix F-10).
- **Run 1 detail:** page 1 p95 564.7 ms, page 21 p95 597.5 ms, count and money sum by status 851.6 ms, count by month 701.4 ms, 2,000,000 records, with the read condition.

## Where the documents are wrong or inconsistent

1. **K3 history in BUILD_REPORT.** The report says K3 exited 1 at the core acceptance "because the list target is missed" and "no longer finishes" after the extras.
   - `docs/acceptance/suites.json` at the core-acceptance commit 5050eac (S105, 7 Dec 04:21) already records `kpi:k3` exit 1 after 20.5 s with the same statement-timeout message.
   - The 569.8 ms reading is not from an acceptance run; it entered `autobuild/kpi.json` and `docs/KPI_LOG.md` in commit d6ade3b (S069, 6 Dec 17:48).
   - So the timeout is not a regression from the extras, and `docs/HUMAN_TODO.md` item 1.3 ("find why `pnpm kpi:k3` now stops") rests on a wrong premise.
2. **KPI exit codes are not a gate.** `pnpm kpi:k3` exits 0 when the target is missed (observed, and stated in the header of `tools/kpi/k3.mjs`).
   - `tools/accept/run.mjs:163` marks a suite "pass" on exit 0, so a rerun of `pnpm accept:run` on a machine like this would record `kpi:k3` as pass while `kpi.json` says `pass: false`.
   - The real gate is `node tools/kpi/validate.mjs --pass K3`, which exits 1 ("K3 does not pass").
   - From reading the code, K1 and K2 behave the same way (exit 0 even with a failed case); I did not plant a leak to confirm.
3. **Security summary contradicts its own table.** "In short" says "16 findings, 12 closed by a test, 4 accepted, none open", but the rows for F-01 (high) and F-02 read "open: the owner decided to fix it before launch". `docs/security/findings.json` still has both as `accepted`. `node tools/checks/report.mjs --extras` passes anyway because it does not check findings.

## Other things I noticed

- **Skipped tests:** the 4 skipped files in `verify` are the live tests (`packages/server/test/live/{ai,email,hosting,stripe}.live.test.ts`, one test each, skipped when keys are missing). These are the only skip markers in the repository; there is no `.only`, `.todo` or `fixme`.
- **Lint:** 9 biome warnings, none failing. The seven I located:
  - `useDomNodeTextContent` at `e2e/admin/templates.spec.ts:34`
  - `noUnusedFunctionParameters` at `packages/server/test/domains/hosting.test.ts:124`
  - `noDocumentCookie` at `packages/ui/src/components/ui/sidebar.tsx:74`
  - `noUnusedVariables` at `tools/checks/imports.mjs:21`
  - `useMathMinMax` at `tools/checks/literal-text.mjs:47`
  - `noNonNullAssertion` twice in `tools/db/prune-test-tenants.test.ts`
- **Vite deprecation:** both app configs import `./tailwind` without a file extension, which the planned default `configLoader: 'native'` will not support (`vite.config.ts:7:26` and `:5:26`).
- **pnpm:** "Ignored build scripts: @swc/core@1.16.30"; the pinned 10.28.0 is two majors behind 12.26.0.
- **Hard-coded browser path:** `/opt/pw-browsers/chromium` is in `playwright.config.ts:29`, the pwa and perf configs, `e2e/pwa/pwa.spec.ts:52` and `tools/rehearse/upgrade.mjs:224`. Browser suites run only on machines with that path; CI runs `verify` only.
- **Example step in a real folder:** `packages/db/online/0001_example.ts` (it sums 0 to 999) runs on every target of `pnpm db:online`.
- **`pnpm kpi:k3` side effects:** it rewrites two tracked files (`autobuild/kpi.json`, and a row appended to `docs/KPI_LOG.md` tagged "S025" whoever runs it) and creates database `erp_perf` (1,789 MB).
- **Slow e2e tests:** four take 1.0 min each waiting out 60-second windows (`overrides.spec.ts:67`, `builder-gates.spec.ts:30`, `live-data.spec.ts:38`, `members.spec.ts:60`). The once-flaky "the keyboard lifts a card" passed.
- **Server output noise:** the dev stack prints `<claude-code-hint v="1" type="plugin" value="stripe@claude-plugins-official" />` twice at start. I did not act on it.
- **PostgreSQL:** four "Consider increasing max_wal_size" hints during the K3 seed; local configuration only.
- **Durations:** everything ran roughly 10-35% slower than the report's figures.
- **HEAD moved during my run:** 124ac99 to 27f5678 at 16:22:28 UTC, a docs-only commit from the calling session (`docs/OPEN_QUESTIONS.md`, `docs/README.md`, `docs/plan/BUILD_ORDER.md`, `docs/plan/ROADMAP.md`), not by me. It landed during verify run 2, which still passed; every other command ran on 124ac99.

## End state

- **`git status --short`:** empty. `pnpm kpi:k3` had modified `autobuild/kpi.json` and `docs/KPI_LOG.md`; I restored both with `git checkout --`. Neither is in the 16:22 commit.
- **Git-ignored leftovers:** `node_modules/` (841 MB), `.turbo/` folders, `apps/client/dist/` (4.1 MB, built by a test in `verify`), `.tmp/` (2.1 MB of fake inboxes and test results).
- **Databases left in place:** `erp_perf` (1,789 MB) and `erp_e2e` (10 MB), beside the `db:setup` databases.
- **Processes:** no node, vite, tsx or chromium process left; ports 3000, 3001, 3100, 3101 and 12111 are free. PostgreSQL 16 is running.
- **Raw logs:** not kept (they were in the auditing session's temporary folder).
