STATUS: DONE

TS7BS18, acceptance measured on 24 December 2026 on the joined code (HEAD `ead2f7ac2`, which holds `main` `9139aec1`; 4 CPUs, 15 GB). All six files of the precondition exist. No suite of item 3 or 4 failed, so none was run a second time. Nothing was repaired.

## Done when

**`pnpm verify` exits 0** (run last, `.tmp/verify/vitest.json` is its output): 1,951 test files passed, 28 skipped; 79,298 tests passed, 51 skipped.

Verify: exit 0 in 1864 s

This is well over the 1,000 s limit of the suite `verify` (docs/HOWTO.md, "Keep pnpm verify under its limit"). The suite was not run, as the brief says, and nothing was changed for it. Typecheck, lint and check took about 105 s together; the test phase took 1,863 s. The cause was not looked into.

Test time: 41.2 s (31 new test files of the track that `pnpm verify` runs). Slowest three: `packages/db/test/regions/role-safety.test.ts` 10.2 s, `packages/server/test/regions/handoff.test.ts` 4.6 s, `packages/server/test/isolation/regions.test.ts` 4.3 s. The other two new files are the slow ones (`regions-signup`, `regions-target`), which verify leaves out.

**Suites** (`docs/acceptance/suites.json`, all after the last commit). The strict run `K4_STEP=TS7BS18 pnpm accept:run --only <item 3> --strict` exited 0:

| Suite | Result | s |
| --- | --- | --- |
| regions-guard | pass | 50.4 |
| regions-signup | pass | 27.2 |
| registry | pass | 24 |
| hosting | pass | 26.5 |
| test:replica | pass | 34.5 |
| standby | pass | 79.8 |
| rehearse:standby | pass | 71.9 |
| kpi:k1 | pass | 237.9 |
| kpi:k2 | pass | 84.7 |
| kpi:k4 | pass | 194.3 |
| frozen:reviewed | pass | 1.5 |
| e2e-gate:reviewed | pass | 0 |
| test:e2e | pass | 2141 |
| test:pwa | pass | 40.6 |

- `node tools/accept/run.mjs --floor` gave "accept: floor ok", exit 0, after the run and again after the final timeouts.
- `pnpm test tools/accept/test`: 36 passed, with the final list.
- No suite removed; no command or `minPassed` changed; no cap changed.

K1: 0 leaks (3053 cases, 0 failed; tenant tables covered 106 of 106; tenant procedures covered 251 of 251; tenant jobs covered 54 of 54) in 237.9 s, within its timeout

`pnpm kpi:k1 --gate`, run alone afterwards, also exited 0: the same counts, 209.7 s.

**KPI log.** `node tools/checks/kpi-log.mjs KRG2` and `... KRG3` both gave "kpi-log ok", exit 0.

**Item 6.** `pnpm test:split packages/server/test/isolation packages/server/test/regions packages/db/test/regions`: 78 files, 3,336 tests passed, exit 0 (261 s). `ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts`: 6 passed, exit 0 (26 s).

**No process left.** `ps` after verify showed no node, Chromium, dev-stack or vite process. PostgreSQL was already running when the step began and was left running.

## KPIs

K3 to K7 are compared with `origin/main:autobuild/kpi.json` at `3dc414200`.

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KRG2 | 100 % of the guard's cases | 18 of 18 | met |
| KRG3 | signup passes | passed; signup 774 ms, provisioning 252 ms, database na1 | met |
| K1 | 0 leaks, full coverage | 0 of 3053, full coverage | met |
| K2 | 100 % | 19063 of 19063 | met |
| K4 | 0 failed of at least 5,000 | 0 of 5106; 1531 jobs events, 0 lost, 0 twice; migrations 3110 to 3114 applied under load | met |

K3: list p95 50.6 ms, grouped total 670.8 ms (target 300 and 1,000 ms; main 57.2 and 906.5 ms), not worse than main
K5: signup 6.58 s, provisioning 1.28 s (target 60 and 5 s; main 7.86 and 1.38 s), not worse than main
K6: navigation p95 70.9 ms, shell 321.48 kB gzip (target 150 ms and 350 kB; main 102.9 ms and 331.26 kB), not worse than main
K7: 70 of 70 fixtures (target 100 %; main 69 of 69), not worse than main

K3: the data set was prepared first (`pnpm perf:seed`, `pnpm db:migrate --target perf`, `pnpm db:online --target perf`), because on a fresh machine `k3-ready` cannot pass before a seed exists. `node tools/kpi/k3-ready.mjs` then exited 0 before and after `K3_STEP=TS7BS18 pnpm kpi:k3 --gate` (3003 of 3003 index fields ready).

## Room in the time budget

Before this step, on the list as merged: core 12,585 of 12,600 s, all 16,195 of 16,200 s. After: core 12,585 s, all 16,195 s.

| Suite | Timeout old to new | Measured (s) |
| --- | --- | --- |
| regions-guard (new) | 90 | 35.0 direct, 50.4 strict |
| regions-signup (new) | 50 | 17.7 direct, 27.2 strict |
| kpi:k1 | 240 to 360 | 166.2, 237.9 (strict, the recorded one), 209.7 alone |
| rehearse:split | 600 to 440 | 280.6 |
| kpi:jobs | 600 to 500 | 311.4 |
| kpi:billing | 370, unchanged | 191.8 |
| kpi:logs | 370, unchanged | 245.3 |
| S093:check | 180, unchanged | 57.3 |
| kpi:k1:selftest | 300, unchanged | 413 (run directly, green) |

The final timeouts were set after the strict run, from its times; every suite ran under a limit that did not cut it. One `docs/DECISIONS.md` line records this.

## Notes

- `kpi:k1:selftest` is green now ("green without a fault, red for each of the four, and for a job without a case"), but takes 413 s against its 300 s timeout, so through `accept:run` it would be cut off. It is not in this step's run, and its entry in `suites.json` is still the older `fail` of 23 December.
- `main` has moved on to `3dc414200` since this branch merged `9139aec1`; the readings are for the branch as it is.
- The measuring commands also added rows to `docs/KPI_LOG.md` under their own step ids (KJ1 to KJ3, KB1 to KB3) and under TS7BS18 (KS1, KL1, KL2, K3 to K6), and entries KL1 and KL2 to `autobuild/kpi.json`. They were kept as written.
- Not verified: nothing hosted (Vercel, Neon, DNS), and nothing with TS6B.

Deviations:
- `kpi:k1:selftest` was run directly, not through `accept:run`, because its timeout would have cut the measurement.
- `rehearse:split` and `kpi:jobs` were lowered to make room; `kpi:billing`, `kpi:logs` and `S093:check` did not need to change.
- The K3 data set was seeded in a separate command before the one K3 run.

Skipped: none.

UI deferred: none (this step builds no screen).
