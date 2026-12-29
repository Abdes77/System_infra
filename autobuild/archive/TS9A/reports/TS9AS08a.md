STATUS: DONE

# TS9AS08a: acceptance run of track TS9A (replaces TS9AS08)

HEAD is c27689026. `git diff --stat baf08e863 -- packages apps tools templates e2e package.json pnpm-lock.yaml vitest.config.ts playwright.config.ts` prints nothing, so no code changed since TS9AS08 ran. No code, test, check, tool or configuration was changed. TS9AS08's records were put back with `git apply autobuild/failed/TS9AS08.patch`.

**Where the readings come from.** Nothing long ran in this step. `verify` is the full run of TS9AS08 attempt 2. The suites and KPI readings are from TS9AS08 attempt 1 (its builder, and its gate where said), on the same code. The KPI_LOG rows keep the step label TS9AS08. The gate of this step runs the long suites and KPI commands again.

## Readings

Verify: exit 0 in 1023 s (TS9AS08 attempt 2: 1535 test files passed, 26 skipped; 59311 tests passed, 48 skipped). This is over the limit of 1000 s; `pnpm verify` was run directly, to its end, not inside `accept:run`. Attempt 1 measured 1053 s with the same counts. The limit is not raised.

Time limits: `verify` was measured over its 1000 s limit (1023 s; 1053 s in attempt 1) and was not run as a suite, so it is not passed within its limit. `kpi:k1` was not run as a suite, as the brief says; `pnpm kpi:k1 --gate` took 146 s (suite limit 240 s; 227 to 254 s was measured at the merge). Every suite run through `accept:run` was inside its limit.

Suites: test:e2e pass, 2007.6 s of 2400 s (TS9AS08 attempt 1's builder; its gate: pass, 1979.3 s)
Suites: test:replica pass, 15.8 s of 120 s (builder; gate: pass, 22.1 s)
Suites: check:selftest pass, 26.2 s of 60 s (builder; gate: pass, 24.6 s)
Suites: frozen:reviewed pass, 0.7 s of 30 s (builder; gate: pass, 0.8 s)
Suites: e2e-gate:reviewed pass, 0 s of 30 s (builder; gate: pass, 0 s)
Suites: kpi:k2 pass, 45.9 s of 100 s (builder; gate: pass, 61 s)
`docs/acceptance/suites.json` holds the gate's later readings and keeps the earlier `verify` entry (fail, 1001.1 s, timed out, 21 December).

K1: 0 leaks (2518 cases, 0 failed; tenant tables 96 of 96, tenant procedures 225 of 225, tenant jobs 49 of 49), the `TS9A case` cases included (TS9AS08 attempt 1, `pnpm kpi:k1 --gate`).
K2: 100 % (13003 of 13003 matrix cases pass, 0 fail).
KR1: passed (`pnpm test:replica` on the local hot standby).
KR2: 50,000 rows, main p50 6165.2 ms, reporting p50 6305.1 ms, +2 % (at most 20 % slower: met).
K3: list p95 28.9 ms, grouped total 425.3 ms; start 25.2 ms and 458.2 ms (margins 36.5 ms and 622.8 ms). Target met, not worse.
K4: 0 failed of 5114 requests; 1534 job events, 0 lost, 0 run twice. Target met.
K5: signup 4.71 s; start 5.63 s. Target met, not worse.
K6: navigation p95 63.8 ms, shell 319.71 kB; start 54.5 ms and 319.71 kB (margins 73.1 ms and 320.21 kB). Target met, not worse within the margins.
K7: 100 % (69 of 69); start 100 % (69 of 69). Target met, not lower.
Browser suite: 190 passed, 0 failed, 0 flaky, 0 skipped, 0 not run; floor 190.
Frozen: `frozen:reviewed` pass and `e2e-gate:reviewed` pass (TS9AS08).
Reviews: TS9AS01.review.md and TS9AS05.review.md exist and are not empty, as do those of TS9AS02, TS9AS03a, TS9AS04, TS9AS06, TS9AS07 and TS9AMERGE (checked in this step).
For the chain session: `pnpm verify` is over its 1000 s limit (the brief and `autobuild/COORDINATION.md` record that main alone is over it). No test outside the track failed.

## Done when

Run in this step, each exit 0 (commands as in the plan's checks of TS9AS08a):

- Full-run reader of `.tmp/verify/vitest.json`, run first: `full run after the last code change: 59311 passed, 0 failed`. The file is still there afterwards.
- Review reports present.
- `node tools/db/ensure.mjs`: `db ok`. `pnpm typecheck`: 40 of 40 tasks successful (cached). `pnpm lint`: exit 0 (93 warnings, 38 infos, no error). `pnpm check`: exit 0.
- `node tools/accept/run.mjs --floor`: `accept: floor ok`.
- `node tools/kpi/validate.mjs --pass K1 --pass K2`: `validate: autobuild/kpi.json ok`.
- `findings.mjs --closed` for TS9AS01 to TS9AS08, TS9AS03a and TS9AS08a: exit 0. Open high findings: `no open high finding of TS9A`.
- K3 to K7 against the start: `K3 to K7 at target and not worse than at the track start`. `autobuild/reports/TS9AS08.kpi-start.json` holds commit 4a3dfb7e: `start readings are fresh`.
- `docs/KPI_LOG.md` has the TS9AS08 rows for K1 to K7, KR1, KR2 and Browser suite (check exit 0).
- No worktree `.tmp/ts9a-start` registered; `no server left running`; no change to code, tests or tools.
- The report-label check was run on this text before it was written here.

Not run in this step (left to the gate, as the brief says): `accept:run --strict`, `pnpm kpi:k1 --gate`, `kpi:k3` to `k7 --gate`, `pnpm perf:csv`. KR2 at most 20 % slower holds on TS9AS08's reading (+2 %).

Deviations: none from the brief. Changed files: `docs/KPI_LOG.md`, `autobuild/kpi.json`, `docs/acceptance/suites.json` (all from the patch) and this report. `autobuild/state.json` is the orchestrator's.

Skipped: none.

Searched or used (rule 14): nothing to search; this step writes no code.
