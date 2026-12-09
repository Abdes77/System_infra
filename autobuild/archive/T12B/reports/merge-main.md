# T12B: merge of `origin/main` (a06f002, after T12A)

Branch `claude/final-build-t12b`, `git merge origin/main` (main had merged T01B, T08B, T11B,
T07B, T10P, T14P, T10C, T11C, T02A and T12A since the last merge). Resolved by the rules of
`autobuild/CHAIN.md` ("Rules that keep parallel tracks from colliding"). Left staged, not committed.

## Conflicts and how each was resolved

| File | Resolution |
| --- | --- |
| `packages/db/src/schema/tenant.ts` | Both: T12B's `orgUnits`, `orgUnitClosure`, `userOrgUnits`, `userGroups`, `userGroupMembers`, then main's `jobsDone` (T02A). |
| `packages/db/test/client-role.extras.json` | Both: T12B's five `tenant.org_*`/`user_*` grants, then main's `record_index`, `record_index_fields`, `jobs` schema/`jobs.due`, `jobs_done`. |
| `packages/db/test/tenant-rows.ts` | Both: T12B's five row factories, then main's `jobs_done`. |
| `packages/server/src/testing.ts` | Both: the test plan leaves out `calendar.view` (T10C) and `org.units` (T12B); both comment lines kept. |
| `packages/server/test/billing/support.ts` | Same as `testing.ts`: both keys left out of the helper plan, both comments kept. |
| `packages/api-contract/test/contract.test.ts` | Test title names both `calendar.view` and `org.units`; the key list (already merged cleanly) has both. Not a frozen file. |
| `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` | Both sides kept: main's sections (T11B ... T12A), then T12B's section. |
| `docs/KPI_LOG.md` | Both sides kept: main's rows, then T12B's rows (one table, no blank line). |
| `autobuild/kpi.json` | Main's readings taken (rule 5), then K1, K2, K4, K6 measured again (below). |
| `docs/acceptance/suites.json` | Main's entries taken (rule 8), then `test:org-closure`, `frozen:reviewed`, `e2e-gate:reviewed` run again with `accept:run --only`. |
| `tools/accept/suites.json` | Combined: main's `staff-roles` and T12B's `test:org-closure` both kept; `minPassed` the larger number: `test:e2e` 124 (main; T12B had 101), `test:a11y` 17 (main; T12B had 14). |

Time budget: with both suites the extras limits added up to 16,260 s, over the 16,200 s cap of
`tools/accept/test/accept.test.ts`. The limit of `test:pwa` was tightened from 600 s to 540 s (it
runs in about 20 s); totals now core 11,580 s, extras 16,200 s. No cap or check changed. Recorded
in `docs/DECISIONS.md` ("T12B merge of main").

## Rule 10 (checks that grew)

Nothing was needed: `pnpm verify` (including `pnpm check` with T02A's job isolation rule, the
feature-keys and contract checks) passed on the first run after the merge. T01A (`effect`) and
T04 (`ctx.grants`) are not on `main` yet (T01A is still running per `autobuild/tracks.json`), so
the `org.*` procedures keep `meta { feature, scope, grant? }`; the read/write split for that later
merge stays in `docs/DECISIONS.md` (`- T12BS05:` lines). No permission, sign-in or isolation code
was changed by this merge beyond combining both sides' test fixtures and schema definitions.

## Commands and exit codes

| Command | Exit |
| --- | --- |
| `pg_ctlcluster 16 main start` | 2 (cluster already running) |
| `pnpm install` | 0 (lockfile unchanged) |
| `pnpm db:setup` | 0 |
| `pnpm db:migrate` | 0 (9 files applied: main's 0111, 0200-0202 and others) |
| `pnpm verify` (first run) | 0 (375 test files, 10,953 tests passed, 13 skipped) |
| `node tools/checks/frozen.mjs --reviewed` | 0 (52 frozen files match and are reviewed) |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 |
| `pnpm contract:record` | 0 ("nothing to record"; manifest unchanged) |
| `node tools/checks/findings.mjs --report --write` | 0 (security line already current) |
| `pnpm kpi:k1 --gate` | 0 |
| `pnpm kpi:k2 --gate` | 0 |
| `pnpm kpi:k4 --gate` | 0 |
| `pnpm kpi:k6` | 0 |
| `pnpm accept:run --only test:org-closure,frozen:reviewed,e2e-gate:reviewed --strict` | 0 (all pass; closure 46 tests) |
| `pnpm test:e2e e2e/org-units.spec.ts` | 0 (4 passed) |
| `pnpm test:e2e e2e/a11y/org-units.spec.ts` | 0 (1 passed) |
| `pnpm verify` (final, after all edits) | 0 (10,953 tests passed, 13 skipped) |
| `git diff --check`; grep for conflict markers | 0, clean. `git diff --cached --check` (against HEAD) reports trailing spaces only in 5 files that are byte-identical to main (archive patches of T07B/T12A, T10PS07.md, main's applied migration `0200_jobs_queue.sql`, a print snapshot); left as main has them (an applied migration must not change). |

`node tools/accept/run.mjs --floor --raise` was not run: the full browser suites were not run
here (they run on the pull request); the floors keep main's larger numbers (124, 17).

## KPI readings

| KPI | Reading | Target |
| --- | --- | --- |
| K1 | 0 leaks; 463 cases, 0 failed; tenant tables 17 of 17; tenant procedures 42 of 42; tenant jobs 1 of 1 | met |
| K2 | 100 %, 737 of 737 matrix cases | met |
| K4 | 0 failed of 5,101 requests (p50 310 ms, p95 1,898 ms); old session worked; jobs 0 lost, 0 twice | met |
| K6 | navigation p95 81.8 ms; shell 269.96 kB gzip | met; main's reading 269.09 kB + T12B's allowance 1 kB = 270.09 kB limit, so within it (+0.87 kB) |
