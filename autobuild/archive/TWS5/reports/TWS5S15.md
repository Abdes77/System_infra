STATUS: BLOCKED

One check of the step cannot pass as written: `accept:run --only check:selftest,kpi:k1,kpi:k2,kpi:k4 --strict`.

This report was written by the track session (chain E), not by a build agent: no agent was started, since the step would end here again after hours.

- 24 December 2026, about 21:20 UTC, idle machine (4 cores), fresh `erp_test`: `pnpm accept:run --only kpi:k1,kpi:k2 --strict` exits 1. `kpi:k1` was stopped at its limit (240 s), `kpi:k2` at its limit (100.1 s, limit 100 s). No reading was taken in that run.
- The first agent of this step (chain A, the same day) saw the same in two runs; run directly, K1 took 337 s with 0 leaks and K2 100 s with 100 % (`autobuild/wip/TWS5S15.md`, `autobuild/wip/TWS5S15.patch`).
- The track's two isolation files take 19 s of K1, so K1 is over its limit without them. The time of `kpi:k1` is the keeper's repair on main; this track raises no limit.
- `origin/main` dcf8366bc has the same two limits.

Everything else of the step is open and has to be measured again: nothing of the cut-off run was gated.

Proposed: replace the step. K1 and K2 are gated by direct measurement (`pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`: 0 leaks with full coverage, 100 %); the suites `kpi:k1` and `kpi:k2` are still run in the acceptance and recorded as they end, never called passed when they were stopped on time.
