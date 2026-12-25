STATUS: DONE

# TS6AS12 · Acceptance: run and record (attempt 2, on the merged, reviewed code)

Measured on 22 and 23 December 2026, newest code commit 5dab225a. No product code, test or tool was changed.

**Read before merging:** K3, K5 and K6 read slower than main's recorded readings (table below). All three are within their absolute targets. I did not measure main on this machine, so I cannot say whether the difference comes from the track or the machine.

Verify: exit 0

`pnpm verify`: one full run to its end, 1,687 s, 1,520 test files passed and 26 skipped, 57,804 tests passed, 48 skipped, 0 failed.

## Done when

| Command | Result |
| --- | --- |
| `node autobuild/steps/ts6a-checks.mjs suites` | `ts6a-checks suites: ok`, exit 0 |
| `node autobuild/steps/ts6a-checks.mjs fullrun TS6AS12` | `ts6a-checks fullrun: ok`, exit 0 |
| `node autobuild/steps/ts6a-checks.mjs cases` | cases 1 to 10 each have a passed test, `ok`, exit 0 |
| `node autobuild/steps/ts6a-checks.mjs testtime` | `total 26.3 s of 90 s`, `ok`, exit 0 |
| `node autobuild/steps/ts6a-checks.mjs split` | `ts6a-checks split: ok`, exit 0 |
| `node autobuild/steps/ts6a-checks.mjs accepted` | `ts6a-checks accepted: ok`, exit 0 |
| `node tools/checks/kpi-log.mjs KDB1`, `KDB2`, `KDB10` | `kpi-log ok: row for ...`, exit 0 each |
| `node tools/accept/run.mjs --floor` | `accept: floor ok`, exit 0 |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | exit 0 each (3 s, 9 s, 107 s) |

`node tools/verify.mjs --only ...` empties `.tmp/verify/`. I had copied the full run's report to `.tmp/ts6as12-verify-vitest.json` and put that same file back afterwards; `fullrun`, `cases` and `testtime` were run again on it, all `ok`. If the checks are run a second time, copy it back to `.tmp/verify/vitest.json` first.

## Runs

- **Split** (`pnpm test:split --reporter=default --reporter=json --outputFile.json=.tmp/split.json`, exit 1 both times):
  - Run 1, 1,831 s: 57,963 passed, 10 failed. Nine are main's known ones; the tenth was `packages/runtime/test/feed.test.ts` "backs off 30, 60, 120 and 120 seconds" (see Deviations).
  - Run 2, 1,943 s: 57,964 passed, 9 failed, 41 skipped. Exactly `sql-isolation` 4, `ready-route` 3, `1415_money_default_entity` 1, `default-entities` 1.
- **`pnpm accept:run --only hosting,registry,kpi:k1,kpi:k2,kpi:k4,frozen:reviewed,e2e-gate:reviewed,test:e2e --strict`**: all passed except `test:e2e` (188 passed, 2 failed).
- **`pnpm accept:run --only test:e2e --strict`** (the one further run): pass, 190 passed, 0 failed, flaky or skipped.
- **`node tools/accept/run.mjs --floor`**: ok.
- **`pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`**: all pass. `node tools/kpi/k3-ready.mjs` before and after: `ready (3003 of 3003 index fields ready)`, exit 0.

## KPIs of the spec

| KPI | Reading | Target | Verdict |
| --- | --- | --- | --- |
| K1 isolation leaks | 0; 2,526 cases; tables 96/96, procedures 225/225, jobs 49/49; the ten cases passed | 0, all covered | met |
| K2 permission matrix | 100 % (13,003 of 13,003) | 100 % | met |
| K3 list page | list p95 58.5 ms, grouped total 781.3 ms | not worse than at the start | **slower than the start** (47.7 / 553.3); within 300 / 1,000 ms |
| K4 requests failed during an upgrade | 0 of 5,102; 0 jobs lost or run twice; p50 27 ms, p95 1,558 ms | 0 of at least 5,000 | met |
| K5 signup, provisioning | 7.75 s, 1.57 s | not worse than at the start | **slower than the start** (6.11 / 1.3); within 60 / 5 s |
| K6 navigation, shell | p95 89.7 ms, 319.73 kB | not worse than at the start | navigation better than at the start (98.9 ms), shell 0.02 kB larger (319.71); within 150 ms / 350 kB |
| K7 fixtures | 100 % (69 of 69) | not worse than at the start | met |
| KDB1 statements per tenant transaction | read 2, write 3 | 0 more than at the start | met (5 of 5 tests) |
| KDB2 hosting matrix | 24 of 24 states x roles x read/write | 100 % | met (hosting folder 70 of 70) |
| KDB10 credentials in output | 0, over 52 `pnpm db:databases` runs and 26 function calls (counted from the test's source) | 0 | met (14 of 14 tests) |
| Split run | only main's nine failures | passes | the command **does not pass** (exit 1, as on main); probe `split` ok |

"At the start" means `autobuild/kpi.json` at main 6befe96f.

## K1 to K7 against main (`git show origin/main:autobuild/kpi.json`, origin/main 4a3dfb7e)

| KPI | This branch | main | |
| --- | --- | --- | --- |
| K1 | 0 (2,526 cases) | 0 (2,510 cases) | not worse |
| K2 | 100 % | 100 % | same |
| K3 | 58.5 / 781.3 ms | 47.7 / 553.3 ms | **worse** |
| K4 | 0 failed of 5,102, p95 1,558 ms | 0 failed of 5,111, p95 5,800 ms | not worse |
| K5 | 7.75 / 1.57 s | 6.11 / 1.3 s | **worse** |
| K6 | 89.7 ms, 319.73 kB | 80.3 ms, 319.71 kB | **worse** (slightly) |
| K7 | 100 % | 100 % | same |

For scale, rows of 21 to 23 December in `docs/KPI_LOG.md` from before this run range over: K3 list 34 to 65 ms and total 495 to 759 ms (this run's total is just above the range); K5 signup 6.1 to 8.0 s; K6 navigation 57 to 100 ms.

`autobuild/kpi.json` differs from origin/main only in K1, K3, K4, K5 and K6, all measured here, so nothing needed copying back.

## Times and limits

| Suite | Measured | Limit |
| --- | --- | --- |
| `test:e2e` | 2,153.8 s, then 2,139.5 s | 2,400 s |
| `kpi:k1` | 233.6 s | 240 s (**97 %**, main's limit, not raised) |
| `kpi:k2` | 59.1 s | 100 s |
| `kpi:k3` | 256.6 s | 600 s |
| `kpi:k4` | 195.7 s | 340 s |
| `kpi:k5` | 37.9 s | 60 s |
| `kpi:k6` | 152.7 s | 220 s |
| `kpi:k7` | 34.6 s | 60 s |
| `hosting` | 24.9 s | 60 s |
| `registry` | 20.3 s | 60 s |

No limit, cap or `minPassed` was changed, and `tools/accept/suites.json` was not edited. `test:split` and `verify` in `docs/acceptance/suites.json` stay as main recorded them.

## Deviations

- **Second split run.** Item 3 names one run. The extra failure in run 1 is in code the track does not touch: the poller's back-off is random (±10 %), and when the waits come out very short a sixth poll falls inside the test's window (6 calls instead of 5). The file passed alone (21 of 21). I applied item 4's rule of one reported further run. Finding for main's keeper.
- **Second browser run.** `e2e/device/wipe.spec.ts` "T13A 9" got no sign-in code, and `e2e/email-settings.spec.ts` then saw `device.copy` drop out. This is the race already recorded in `autobuild/FINDINGS.md` (18 December, item 7), in code the track does not touch. The second run passed 190 of 190.
- **Container restart.** It cut off a first start of the second browser run after about 6 minutes, with no result. I started PostgreSQL again and restarted that run.
- **The failure quoted for this attempt** (`test:split` through `pnpm accept:run`) is from the log of 18 December, before the merge. The current step file says not to run `test:split` that way, and I did not.

## Skipped

None of this step's checks. The push live check prints "skipped: no keys" in the test runs, as before.

## UI

None; this step adds no screen.
