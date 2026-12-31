STATUS: DONE

# TBLK1S09: Acceptance, second run (31 December 2026)

All eleven suites of point 3 passed with `--strict` on the code of b74630ba3a (main 3156157e46 merged). The run was already going when this agent began (started 16:39 UTC); it ended `RUN-END exit 0 in 3406 s`, and `tblk1.sh ran accept` confirms the code is still the code it started on. No suite stopped on time, so no run in parts was needed. The one failure of the first run (`e2e/admin/tenants.spec.ts`) was repaired by TBLK1S08b; the browser suite is now 275 passed, 0 failed.

## Figures

"Main before" is autobuild/kpi.json as committed before this step, except where another source is named.

| Figure | Target | Reading | Main before | Verdict |
| --- | --- | --- | --- | --- |
| KB1 hand-coded screens | every screen of today has a line; the figure is printed | check exit 0; 89 to convert, 20 stay (expected screens included) | no check | met |
| Fixtures of `blocks-first` | every fixture found | 19 of 19 "fails as expected" | none | met |
| Fixtures of `module-catalogue` | every fixture found | 7 of 7 "fails as expected" | none | met |
| KB4 shell | at most 2 kB over the main it is merged with; at most 350 kB | 342.57 kB | 341.95 kB (ac70546eec, the brief's worktree build) | met, +0.62 kB |
| KB4 requests | no request more | the four cases below pass | the same page without `call` and `modules` | met |
| K1 isolation | 0 leaks | 0 | 0 | met, not worse |
| K2 permissions | 100 % | 100 % | 100 % | met, not worse |
| K3 list p95 / grouped total | <= 300 ms / <= 1000 ms | 24.4 ms / 425.1 ms | 25.7 ms / 488 ms | met, not worse |
| K4 upgrade under load | 0 failed of >= 5000; 0 jobs lost or run twice | 0 failed of 5111; 1534 job events, 0 lost, 0 twice | 0 failed of 5107; 1532 events, 0 lost, 0 twice | met, not worse (latency note below) |
| K6 navigation p95 / shell | <= 150 ms / <= 350 kB | 67.4 ms / 342.57 kB | 93.7 ms / 342.12 kB | met; navigation not worse; size judged in KB4 |
| K7 | as in autobuild/kpi.json | 100 | 100 | met, not worse |

The case of `packages/runtime/test/modules/cost.test.tsx` for "no request more" is `a page of today` > `<page> asks the same with `call` and `modules` as without`, for `company_list`, `company_detail`, `company_form` and `dashboard`: same text, same list of requests, `call` never called, no catalogue loaded.

K4 latency: p50 is 21 ms in both readings; p95 is 2191 ms here against 876 ms before (server A took 996 requests against 853, and drained 106 open requests in 1010 ms against 63 in 500 ms). The KPI counts failed requests and lost or doubled jobs, not latency, so the verdict stands; the difference was not investigated.

KB1: 89 hand-coded screens to convert (route 69, block 3, panel 0, table 17), 20 stay (route 16, block 4); every screen of today has a line.

KB4: shell 342.57 kB against 341.95 kB of main, +0.62 kB (allowed 2, limit 350); no request more.

Deploy: nothing

Checked: `git diff origin/main...HEAD` holds no migration, no `.sql`, no online step, no start-up check and no new environment variable of the app (the two `process.env` lines are in `tools/checks`, passing the environment on to git). The new feature key `blocks.general` starts off.

Not verified: a real screen reader and a real phone (this machine has neither; `test:a11y` and the browser suite run automated in Chromium); the deployed app (a build step deploys nothing, so no figure here comes from production).

## Done when

1. Database: `pg_ctlcluster 16 main start`; `node tools/db/ensure.mjs` printed `db ok`.
2. `node tools/checks/blocks-first.mjs --count --blocks`, exit 0:

```
route: 69 to convert (16 only expected, no such screen yet), 16 stay
block: 3 to convert (0 only expected, no such screen yet), 4 stay
panel: 0 to convert (0 only expected, no such screen yet), 0 stay
table: 17 to convert (4 only expected, no such screen yet), 0 stay
Hand-coded screens: 89 to convert, 20 stay
```

`node tools/checks/blocks-first.mjs`: `blocks-first ok: to convert: route 69 (53 today, 16 expected), block 3 (3 today, 0 expected), panel 0 (0 today, 0 expected), table 17 (13 today, 4 expected); 17 stay today, 3 more are expected to`.

3. `.tmp/tblk1/accept.log`:

```
pass       2235.8 s  test:e2e          (275 passed, 0 failed, 0 flaky, 0 skipped)
pass        477.5 s  test:a11y         (69 passed, 0 failed)
pass         27.2 s  check:selftest
pass        236.8 s  kpi:k1
pass           61 s  kpi:k2
pass         24.7 s  kpi:k3
pass          189 s  kpi:k4
pass        142.9 s  kpi:k6
pass          8.1 s  kpi:k7
pass          2.6 s  frozen:reviewed
pass            0 s  e2e-gate:reviewed
RUN-END exit 0 in 3406 s
```

(The counts in brackets are from docs/acceptance/suites.json.)

4. `bash autobuild/steps/tblk1.sh accepted`: exit 0; every line `ok`, ending `ok  K1 0`, `ok  K2 100`, `ok  K3 24.4`, `ok  K4 0`, `ok  K6 {"navP95Ms":67.4,"shellKb":342.57}`, `ok  K7 100`, `ok  shell 342.57 kB, at most 350`.

Fixtures: `pnpm check:selftest` ended `selftest ok: 338 fixtures of 51 checks`, with 19 `blocks-first/...` and 7 `module-catalogue/...` lines "fails as expected". The cases that must not be found, and the cost cases: `pnpm test packages/runtime/test/modules/cost.test.tsx tools/checks/test/blocks-first.test.ts`, 2 files and 67 tests passed.

No code changed: `git diff --name-only HEAD -- packages apps tools e2e templates` is empty. This step's changes are `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json` (all written by the commands) and this report.

`pnpm verify` was not run by this step, as the brief says.

Deleted files:

```
D	apps/client/src/views/settings/parts/controls.ts
D	apps/client/src/views/settings/parts/problem.ts
D	apps/client/src/views/settings/parts/return-focus.ts
```

Deviations:

- This agent did not start the run of point 3; it found it at its end and used it, since it ran whole on this code.
- `origin/main` has moved on to 833fdb67bb. It was not merged (out of scope); KB4 is compared with the main the brief names.
- The K4 command writes its row in docs/KPI_LOG.md under `S083`, not under this step's id; left as written.

Skipped: none.
