# TWS9: hand-over of the closing (chain E, 25 December 2026, 05:40 UTC)

The run is closed (22 of 22 steps, `autobuild/archive/TWS9/`; the earlier hand-over is `HANDOFF.md` there). Branch `claude/final-build-tws9-e`. No pull request is open yet. Delete this folder in the last commit before the pull request.

## Done
- `main` f4948a84c is merged: 1a70614d9, then d3ff0e2d5 (report: `autobuild/reports/TWS9merge.md`).
- The full `pnpm verify` on d3ff0e2d5: exit 0, 2,877 s, 112,223 tests passed, none failed. It must run once more, because code changes after it.
- K1 283 s of 240 (missed on time, complete run passed, 0 leaks in 3,924 cases); K2 101 s of 100 (missed on time, complete run passed, 24,131 of 24,131); KWS20 passes.

## Open, in this order
1. The independent Fable review of the merge (points: both sides' entries, tenant deletion, fingerprint, JSON types, money, the door's address check, the contract record). It writes `autobuild/reports/TWS9merge.review.md`, which must name `docs/contracts/tenancy.md`; until then `node tools/checks/frozen.mjs --reviewed` is red. Its repairs lie uncommitted in the working tree while it runs. If that container is lost, start the review again on d3ff0e2d5.
2. Order 764: `kpi:payments` leaves `tools/accept/suites.json`, the 15 lowered limits go back to `main`'s values, the documents say "not in the acceptance run yet".
3. `pnpm verify`, `pnpm test:e2e`, K1, K2 and KWS20 on the final code; `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`.
4. The pull request, then "ready" to the chain session (CHAIN.md step 6 d and e). The newer `main` (8bd90d9157) is merged only "at the head".
