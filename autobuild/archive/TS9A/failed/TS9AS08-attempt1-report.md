STATUS: DONE

# TS9AS08: acceptance run of track TS9A

Run on 23 December 2026 at HEAD baf08e863. No code, test, check or configuration was changed.

Verify: exit 0 in 1053 s (1535 test files passed, 26 skipped; 59311 tests passed, 48 skipped). This is over the 1000 s limit of the suite; `pnpm verify` was run directly, to its end, on the final tree (after the KPI_LOG rows were written).

Time limits: `verify` measured 1053 s against 1000 s, run directly and not as a suite. `kpi:k1` was not run as a suite, as the brief says; `pnpm kpi:k1 --gate` took 146 s (suite limit 240 s). Every suite run through `accept:run` was inside its limit. No limit was raised.

Suites: (`pnpm accept:run --only test:e2e,test:replica,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k2 --strict`, exit 0, first run)
Suites: test:e2e pass, 2007.6 s of 2400 s
Suites: test:replica pass, 15.8 s of 120 s
Suites: check:selftest pass, 26.2 s of 60 s
Suites: frozen:reviewed pass, 0.7 s of 30 s
Suites: e2e-gate:reviewed pass, 0 s of 30 s
Suites: kpi:k2 pass, 45.9 s of 100 s

K1: 0 leaks (2518 cases, 0 failed; tenant tables 96 of 96, tenant procedures 225 of 225, tenant jobs 49 of 49), `pnpm kpi:k1 --gate`, exit 0. The `TS9A case` cases are included.
K2: 100 % (13003 of 13003 matrix cases pass, 0 fail).
KR1: passed (`pnpm test:replica` on the local hot standby).
KR2: passed the target: 50,000 rows, main p50 6165.2 ms, reporting p50 6305.1 ms, +2 % (at most 20 % slower).
K3: list p95 28.9 ms, grouped total 425.3 ms; start 25.2 ms and 458.2 ms (margins 36.5 ms and 622.8 ms). Target met, not worse.
K4: 0 failed of 5114 requests; 1534 job events, 0 lost, 0 run twice. Target met.
K5: signup 4.71 s; start 5.63 s. Target met, not worse.
K6: navigation p95 63.8 ms, shell 319.71 kB; start 54.5 ms and 319.71 kB (margins 73.1 ms and 320.21 kB). Target met, inside the margins.
K7: 100 % (69 of 69); start 100 % (69 of 69). Target met, not lower.
Browser suite: 190 passed, 0 failed, 0 flaky, 0 skipped, 0 not run; floor 190.
Frozen: `frozen:reviewed` pass and `e2e-gate:reviewed` pass.
Reviews: TS9AS01.review.md and TS9AS05.review.md exist and are not empty; so do TS9AS02, TS9AS03a, TS9AS04, TS9AS06, TS9AS07 and TS9AMERGE reviews. `findings.mjs --closed` exits 0 for TS9AS01 to TS9AS08; docs/security/findings.json has no finding whose step starts with TS9A.
For the chain session: none failing. `pnpm verify` is over its 1000 s limit (1053 s here; the brief and autobuild/COORDINATION.md record that main alone is over it). `docs/acceptance/suites.json` keeps the earlier entries of `verify` (result fail, 1001.1 s, 21 December) and `kpi:k1`, as the brief says, so a check that reads that file will still see the old `verify` fail.

## Done when

- Checks of step 2: `verify` exit 0 (above); the six suites all `pass`, `accept:run` exit 0; `pnpm kpi:k1 --gate` exit 0; `node tools/accept/run.mjs --floor` printed `accept: floor ok`; `node tools/kpi/validate.mjs --pass K1 --pass K2` printed `validate: autobuild/kpi.json ok`.
- Start readings: `autobuild/reports/TS9AS08.kpi-start.json` holds K3, K5, K6 and K7 of commit 4a3dfb7e, freshly measured in `.tmp/ts9a-start` (all four differ in detail from the committed entries except K7, which is the same result: 69 of 69).
- K3 to K7 and KR2: `pnpm kpi:k3` to `k7 --gate` and `pnpm perf:csv` each exit 0, readings above. No second pass was needed.
- `docs/KPI_LOG.md`: rows of step TS9AS08 for K3, KR2, K1, K2, KR1, K7 and Browser suite. The K4, K5 and K6 rows carry the step labels their scripts write (S083, S066, S081); I added "start ...; not worse" to the K5 and K6 notes and to the K3 note.
- Worktree and servers: `git worktree list` shows only the repository root; nothing listens on 3000, 3001, 3101 or 5434; `replica: not running`. Changed files: docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/suites.json, this report and the kpi-start file (autobuild/state.json was changed by the orchestrator, not by me).

Deviations: none beyond the brief's "Changed after the merge" section. Closed test tenants were pruned before the long commands and again after them.

Skipped: none.

Searched or used (rule 14): nothing to search; this step writes no code.
