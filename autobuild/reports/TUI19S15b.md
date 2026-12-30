STATUS: BLOCKED

TUI19S15b, acceptance. Measured on 30 December 2026 (12:08 to 13:01 UTC) on `ae6177993c`, one command after the other. Two things do not hold:

1. **`test:pwa` is red:** stopped at its 60 s limit. Without the limit all 19 tests pass, in 82.9 s.
2. **The check `views` is red:** `apps/admin/src/routes/waves/wave/targets-view.tsx` imports the staff API (QU19.20). Our merge commit `e67ef38d19` added that import.

Also: the workspace spec read 22.4 s of its 22 s in its first run (19.7 and 19.7 s in two further runs).

Verify: not run, no code changed

The run that stands for this content is the one after the review of S15a, on `a0f1752ed7`: log `.tmp/TUI19S15a-review-verify.log`, last line `exit 0 in 4610 s`, 4610 s, 163,002 tests passed (89 skipped), and the review of S15a records it as `Verify: exit 0`. The diff of the code (without `autobuild`, `docs`, `*.md`, `tools/accept`) from `a0f1752ed7` and from `47fd2d1354` to `HEAD` is empty.

## The two red items

### test:pwa

`pnpm accept:run --only test:pwa --strict`: exit 1, `fail 60 s test:pwa`, `timed out after 60 s` while test 11 of 19 had just passed. This is the recorded entry. No assertion was red.

One more run for the spread, `time pnpm test:pwa` (load 0.32 at its start): `19 passed (1.0m)`, `real 1m22.894s`.

| Part of the 82.9 s | Seconds |
| --- | --- |
| before the first test: migrate (to 4.2), seeds (to 20.2), stack and client app ready (36.1) | 36.4 |
| `late-messages.spec.ts`, 6 tests (new on main) | 16.1 |
| `pwa.spec.ts`, 10 tests | 28.6 |
| `widget-script.spec.ts`, 3 tests (main, TUI18) | 1.8 |

| Same test of `pwa.spec.ts` | 9 December | S15, 30 December | now |
| --- | --- | --- | --- |
| 7, "sales never loads the builder chunk" | 5.9 s | 9.3 s | 8.9 s |
| 8, manifest of a host | 1.5 s | 1.4 s | 1.5 s |
| 9, the app host | 1.0 s | 0.77 s | 1.0 s |
| 10, "no file of the build is lost" | not there | 4.9 s | 6.9 s |
| the run: tests, seconds | 9, 29.8 | 10, 54.9 | 19, over 60 (82.9) |

- The tests that were there before take about as long as at S15, so the machine is not the main cause. The count went from 10 to 19 tests (about 18 s), and the start before the first test is long (36 s of 60).
- How long the start took at S15 is not recorded; 54.9 s with 10 tests means it was shorter than now.
- **Whose:** main's. `late-messages.spec.ts` came with `cf0c21c16a` and `widget-script.spec.ts` with TUI18 (`a061bd48c7`); `git diff origin/main HEAD -- e2e/pwa playwright.pwa.config.ts` is empty. Nothing of this track adds a test or a server to this suite. I did not run main alone to time it.
- The limit is not raised and nothing was repaired.
- The runner left the stack and Chromium running after its time limit (process groups 4217 and 4236, started by my command). I stopped them. The next run started on a quiet machine.

### views

`node autobuild/steps/tui19-checks.mjs views` on the seven folders: exit 1, `apps/admin/src/routes/waves/wave/targets-view.tsx (by apps/admin/src/routes/waves/control/control-view.tsx) imports the staff API`.

Line 7 is `import { errorCode } from '../../../api';`, used by `isOld` to treat `FORBIDDEN` differently. `b1e6959541` (S15) did not have it. The merge commit `e67ef38d19` (main `e7da8fba`, TUI08) added it, so it belongs to that merge (`autobuild/reports/TUI19merge-e7da8fba.md`), in the page of S05b. S15a ran `views` on `routes/alerts` only, so it was not seen. Run folder by folder, the other six pass (14 views) and only `routes/waves` is red. A likely repair: the page passes "refused" in by props, or `errorCode` moves to a module that is not the staff API.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| One whole green verify for this content | gate note | holds, see above |
| Our staff spec alone, fresh database | `pnpm test:e2e e2e/a11y/staff-care.spec.ts --reporter=list,json` | exit 0, `1 passed (57.7s)`; 43.4 s of 52 |
| Our workspace spec alone, fresh database | `pnpm test:e2e e2e/a11y/workspace.spec.ts --reporter=list,json` | exit 0, passed; **first run 22.4 s of 22: over**. Two more runs: 19.7 and 19.7 s |
| Existing specs the track can reach | `pnpm test:e2e e2e/admin e2e/device e2e/smoke.spec.ts e2e/signin.spec.ts e2e/support.spec.ts e2e/builder-page.spec.ts` | exit 0, `73 passed (17.6m)` |
| `test:a11y`, strict | `pnpm accept:run --only test:a11y --strict` | pass, 64 passed, 0 failed/flaky/skipped, 536.7 s of 566 (S15: 434.5 s, 48 passed) |
| `test:pwa`, strict | `pnpm accept:run --only test:pwa --strict` | **fail**, stopped at 60 s (S15: 54.9 s, 10 passed) |
| `check:selftest`, strict | `pnpm accept:run --only check:selftest --strict` | pass, `297 fixtures of 48 checks`, 35 s of 45 (S15: 30.1 s) |
| Floor | `node tools/accept/run.mjs --floor`, then `--floor --raise` | `floor ok`; `raised test:e2e: 260 -> 264`, `raised test:a11y: 61 -> 64` |
| K1 | `pnpm kpi:k1 --gate` | exit 0 (310 s) |
| K2 | `pnpm kpi:k2 --gate` | exit 0 (93 s) |
| K6 | `K6_STEP=TUI19S15b pnpm kpi:k6 --gate` | exit 0 (166 s), target met |
| Component tests | `pnpm test --project browser --project browser-isolated apps/admin/test packages/blocks-staff/test apps/client/test/app-entry.test.tsx apps/workspace/test` | exit 0, 55 files, 1628 passed (S15: 37, 877) |
| Markers | `pnpm check:markers` | `markers ok: 6 markers, 180 client files and 180 workspace files clean` |
| Deploy build | `pnpm check:deploy-build` | `deploy-build ok: 4 function(s) built, scanned and served` |
| Views | `tui19-checks.mjs views` | **exit 1**, see above |
| Scans | `tui19-checks.mjs scans` on the two records | `12 states scanned`, `2 states scanned` |
| Lazy | `tui19-checks.mjs lazy` (11 marks) | `11 marks outside the first load; first load of the console: 114 files, 610.19 kB gzip` |
| Catalog | `tui19-checks.mjs catalog` | printed, see below |
| Frozen contracts | `node tools/checks/frozen.mjs --reviewed` | `frozen ok: 54 frozen files match the manifest and are reviewed` |
| Browser gate | `node tools/checks/e2e-gate.mjs --reviewed` | `e2e-gate ok: 0 recorded exceptions are reviewed` |
| Pictures | `tui19-checks.mjs pictures 3000 ...` (16 names) | `32 pictures, 2321.14 kB` of 3000 |
| Limits | `git diff tools/accept/suites.json` | only the two `minPassed` numbers |
| `git status` | | `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`, `tools/accept/suites.json`, this report, and `autobuild/state.json` (the orchestrator's) |

## test:e2e

| Suite | Row |
| --- | --- |
| `test:e2e` | **not run whole locally** by this step. Run here: our two files (1 and 1 passed) and the existing specs (73 passed). The coordinator ran it whole with `pnpm accept:run --only test:e2e --strict` on `47fd2d1354`, the same code as `HEAD`: 264 passed, 0 failed/flaky/skipped, 2334.5 s of 2400 (30 December, 12:07 UTC; entry in `docs/acceptance/suites.json`). The rest is GitHub's `e2e` on the pull request. |

GitHub's `e2e` also needs `pnpm test:second-factor`, which is not part of `test:e2e`.

## Requirements

"Journey" is `e2e/a11y/staff-care.spec.ts`, "workspace" is `e2e/a11y/workspace.spec.ts`. The component tests named are among the 55 files run now.

| Requirement | What proves it | Result |
| --- | --- | --- |
| QU19.1 Alerts | `alerts.test.tsx`, `alerts-real-client.test.tsx`; journey | passed |
| QU19.2 Health tab | `tenant-health.test.tsx`; journey | passed |
| QU19.3 Customer list and figures | `tenants-health.test.tsx`; journey | passed |
| QU19.4 Waves: list, create, report | `waves.test.tsx`, `wave.test.tsx`; journey | passed |
| QU19.5 Waves: control, take back | `waves-control.test.tsx`; journey | passed |
| QU19.6 Change sets | `change-sets.test.tsx`; journey | passed |
| QU19.7 Restore: choose, preview, report | `tenant-restore.test.tsx`; journey | passed |
| QU19.8 Restore: start, progress, cancel | `tenant-restore-run.test.tsx`; journey | passed |
| QU19.9 Client app as entry, `staffws.note` | `apps/client/test/app-entry.test.tsx`, `packages/blocks-staff/test`; workspace | passed |
| QU19.10 App and what it may contain | `apps/workspace/test`; `check:markers`, `check:deploy-build`, `check:selftest` | passed |
| QU19.11 Progress by phase | `packages/blocks-staff/test`, `waves-control.test.tsx`, `tenant-restore-run.test.tsx` | passed |
| QU19.12 Workspace in the browser | workspace | passed; seconds see above |
| QU19.13 States | component tests in `apps/admin/test` | passed |
| QU19.14 Phone, keyboard, screen reader | scans of journey and workspace (12 and 2 states), `test:a11y` | passed; TUI19-14-1 (shared parts of TUI01 under 44 px) stays open in `autobuild/FINDINGS.md` |
| QU19.15 Texts, tokens, one place | `check:deploy-build`; `design-colors` and the catalog checks in `pnpm check` of the standing full run | passed |
| QU19.16 Safety | component tests (confirmations, permissions), `check:markers`, K1, `frozen.mjs --reviewed` | passed |
| QU19.17 Budgets | browser seconds, K6, `lazy` | passed but for the first workspace reading (22.4 of 22 s) |
| QU19.18 Pictures | `tui19-checks.mjs pictures` | 32 pictures |
| QU19.20 Ready to become blocks | `tui19-checks.mjs views` on the seven folders | **failed**: `targets-view.tsx` imports the staff API |
| QU19.21 Business catalogue | component tests of `apps/admin/test` for the catalogue; journey, scan `catalogue` | passed |
| QU19.22 Payment alerts, closing with a note | `billing-alert.test.tsx`, `alerts.test.tsx`, `alerts-real-client.test.tsx`; journey | passed |

## The screens

Pictures are in `docs/pictures/TUI19/`, each as `<name>-desktop.jpg` and `<name>-phone.jpg`.

| # | Screen | Address | Sees / does | Pictures (names) |
| --- | --- | --- | --- | --- |
| 1 | Alerts, closing with a note | `/alerts` | `fleet.read` / `alerts.manage` | `alerts`, `alerts-close` |
| 2 | Health of a customer | `/tenants/$tenantId?tab=health` | `fleet.read`, `jobs.read` | `health` |
| 3 | Customer list with health and figures | `/tenants` | `tenants.read`, `fleet.read` | `tenants` |
| 4 | Upgrades in waves: list, create | `/upgrades/waves` | `upgrades.run` | `waves`, `waves-new` |
| 5 | One upgrade in waves | `/upgrades/waves/$rolloutId` | `upgrades.run` | `wave`, `wave-take-back` |
| 6 | Change sets | `/upgrades/change-sets`, `/upgrades/change-sets/$changeSetId` | `templates.read` / `templates.write`, `upgrades.run` | `change-sets`, `change-set` |
| 7 | Restore: allow, choose, preview, report | `/tenants/$tenantId?tab=restore` | `tenants.read` / `tenants.restore`, `plans.write` | `restore` |
| 8 | Restore: start, progress, cancel, past runs | `/tenants/$tenantId?tab=restore&run=` | same | `restore-start`, `restore-run` |
| 9 | Staff workspace, sign-in page, `staffws.note` | `work.<domain>` | members of tenant one | `workspace-sign-in`, `workspace-note` |
| + | Business catalogue (QU19.21) | `/catalogue?part=` | `advertising.read` / `advertising.manage` | `catalogue` |

## KPIs

| KPI | Target | Measured | S15 | Command |
| --- | --- | --- | --- | --- |
| KU1 Browser time added | at most 74 s (52 and 22), `test:a11y` under 600 s | 43.4 and 22.4 s, 65.8 s together; `test:a11y` 536.7 s. Whole `test:e2e`: **not run whole locally** by this step | 36.2 and 19.1 s; 434.5 s | `tui19-checks.mjs seconds`; `accept:run --only test:a11y --strict` |
| KU2 Accessibility | 0 serious or critical findings in the named states | 0; 14 states scanned, `test:a11y` 64 passed | 0; 14 states | `tui19-checks.mjs scans`, `test:a11y` |
| KU3 Staff code outside | 0 and 0, 1 or more in the workspace app | `markers ok: 6 markers`, selftest ok | the same | `pnpm check:markers`, `pnpm check:selftest` |
| KU4 Honest progress | 12 restore states and 7 wave states from the answer alone | `waves-control.test.tsx` and `tenant-restore-run.test.tsx` passed in the component run | passed | component tests |
| K1 Isolation | 0 leaks | 0 leaks; 4849 cases, 159 of 159 tables, 360 of 360 procedures, 80 of 80 jobs | 0; 4643 cases | `pnpm kpi:k1 --gate` |
| K6 First load, navigation | under 350 kB, p95 at most 150 ms | 340.58 kB gzip, p95 112 ms (started right after K2, load 8). Catalog growth: 101.98 kB to 120.51 kB gzip, 18.53 kB more (every customer loads it) | 345.06 kB, 100.1 ms; 17.62 kB more | `K6_STEP=TUI19S15b pnpm kpi:k6 --gate`, `tui19-checks.mjs catalog` |

K2 (also run): 100 %, 26275 of 26275 matrix cases (S15: 24545).

**Worse than S15:**
- `test:pwa`: main's new tests and a long start, see above.
- `test:a11y`, 536.7 s (29 s under its limit): the suite has 64 tests against 48, mostly main's. Ours is not separated.
- Staff journey, 43.4 s: S15a added closing with a note (it read 42.6 to 46.0 s there). Under its 52.
- Workspace, 22.4 s once, 19.7 s twice: the first run came right after the journey. Every `test.step` of it was slower by a similar factor, including making a customer through the API (0.16 s at S14, 1.0 s here), which points at the machine; that is an inference, not a measurement.
- Existing specs, 73 in 17.6 min (S15: 70 in 16.5 min): more tests.
- `check:selftest`, 35 s: 297 fixtures against 275.
- K6 p95, 112 ms: likely the load left by K2.

## Closing block

Deviations:
- Run beyond the gate list, as "Done when" asks: the component tests, `check:markers`, `check:deploy-build`, `views`, `scans`, `lazy`, `--floor --raise`. Also two further runs of the workspace spec, for the spread; their records are `.tmp/TUI19S15b-workspace-browser-run2.json` and `-run3.json`, the first is kept as `-run1.json`.
- I stopped the processes that the timed-out `accept:run` of `test:pwa` left behind.

Plan changes needed:
- Before S16: a repair step for `apps/admin/src/routes/waves/wave/targets-view.tsx` (import of the staff API), with a full verify after it, since it changes code; then this acceptance again for `views`.
- `test:pwa` needs an owner: it cannot pass within 60 s on main's content (the keeper's list).

Browser seconds: staff journey 43.4 (at most 52), staff workspace 22.4 (at most 22; 19.7 and 19.7 in two further runs)

For the chain session:
- Browser suite: not run whole locally by this step; 2 tests of ours and 73 existing ones passed; run whole by the coordinator on 47fd2d1354, 264 passed; the rest is GitHub's e2e on the pull request
- Catalog growth: 101.98 kB to 120.51 kB gzip, 18.53 kB more (every customer loads it). K6 does not see it.
- `test:pwa` is red at its 60 s limit: 19 tests, 82.9 s without the limit, 36 s of it before the first test. Main's.
- `tools/accept/run.mjs` leaves the stack and Chromium running when it stops a suite at its limit.
- Close to their limits: `test:a11y` 536.7 of 566 s, `test:e2e` 2334.5 of 2400 s.
- The brief asks a reviewer to read `a0f1752ed7`; this step has no review, so that falls to the reviewer of S16.

Skipped: none

Note of the coordinator, 30 December 2026, 15:15 UTC: the step stays blocked for one reason, `test:pwa` (82.9 s of 60 s; main's new tests; the keeper has it). The view of point 2 was repaired by TUI19S15c, the browser files were measured again there and in TUI19S17 (47.8 s of 52, 15.7 s of 22), main 2f26226093 and 0a1f28e748 were merged after these readings, and the whole verify of the final content is owed and run by GitHub on what lands the track (order 1031).
