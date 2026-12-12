STATUS: DONE

Acceptance of track TPERF run on the code at HEAD 6f962166 (newest code commit 6fc8ca9b, TPERFS06a, 07:42 UTC). Every command ran after it. Nothing was repaired.

Done when:
- Suites `verify`, `test:e2e`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k4` are `pass` in `docs/acceptance/suites.json` (times 08:51 to 09:51 UTC, after 07:42). `node tools/accept/run.mjs --floor` printed `accept: floor ok`, exit 0.
- `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4 --has K3` printed `autobuild/kpi.json ok`, exit 0.
- `docs/acceptance/k3-vs-base.json`: step TPERFS06b, base bb4554b6 (plan commit), verdict `not worse`, ratio 0.997.
- `docs/acceptance/k3-scoped.json`: step TPERFS06b, unitFieldIndexReady true, both scopes, 10,000 ids measured, pass true.
- K4 series: `docs/acceptance/k4-vs-base.json` (step TPERFS06b, base 42269c6, 5 runs each, head = working tree), verdict `at level`.
- Suites `access-scopes`, `records:index-plan`, `test:legacy`, `test:split`, `records:slow`, `test:org-closure` are `pass`.
- Item 3 tests pass (10 files, 208 tests); prune ended `failed 0, left 0`.
- `git diff bb4554b6 HEAD` over e2e, templates, packages/blocks, blocks-staff, ui, runtime, apps/client/src, apps/admin/src, docs/contracts, test/contract and Playwright configs is empty.
- No server or worker left running; `git worktree list` shows this repository only.

| Command | Exit | Seconds | Reading |
| --- | --- | --- | --- |
| accept:run verify | 0 | 679.9 | pass |
| accept:run test:split | 0 | 587.9 | pass |
| accept:run test:legacy | 0 | 118.6 | pass |
| accept:run test:org-closure | 0 | 5.8 | pass |
| accept:run access-scopes | 0 | 8.3 | pass |
| accept:run kpi:k1 | 0 | 67.3 | pass |
| accept:run kpi:k2 | 0 | 38.4 | pass |
| accept:run kpi:k4 | 0 | 177.7 | pass |
| accept:run frozen:reviewed, e2e-gate:reviewed | 0 | 0.2, 0 | pass |
| accept:run records:index-plan | 0 | 37.6 | pass |
| accept:run records:slow | 0 | 14.1 | pass |
| accept:run test:e2e | 0 | 1946.6 | pass, 184 passed |
| accept --floor | 0 | under 1 | floor ok |
| k3-ready (before and after kpi:k3) | 0, 0 | 1 | ready, 3004 of 3004 |
| K3_STEP=TPERFS06b pnpm kpi:k3 | 0 | about 60 | list p95 31.1 ms, target met |
| k3-compare --base bb4554b6 --rounds 3 | 0 | about 300 | not worse, ratio 0.997 |
| kpi:k3 --scoped --gate | 0 | about 120 | worst p95 144.9 ms, met |
| item 3 tests | 0 | 55 | 208 passed |
| prune-test-tenants --all | 0 | 5 | deleted 0, failed 0, left 0 |
| k4-compare --base 42269c6 --rounds 5 --head-harness --gate | 0 | about 3,000 | at level |
| validate.mjs | 0 | 1 | ok |

Round trip: 10 test files, 208 tests passed (body-members, field-settings-patch, schema-editor field-settings, builder-field-round-trip, scope-index, prune-test-tenants).
Scoped read: `docs/acceptance/k3-scoped.json`, 2,000,000 records, 520,611 visible, plan walk2 210 (lookup, walk1, scan 0). orgUnits: 13 ids p95 49.9 ms, 201 ids 49.7, 2,000 ids 64.2, 10,000 ids 144.9 (policy build 5 ms). orgUnitsBelow: 13 ids 46.2, 201 ids 45.3, 2,000 ids 64.7, 10,000 ids 141.7 (policy build 5.3 ms). Worst 144.9 ms against 300 ms. T12CS11 before: 215, 685 and 2,395 ms.
K4 p95: from `docs/acceptance/k4-vs-base.json` (step TPERFS06b, a fresh series; TPERFS04b's did not stand because the newest code commit is TPERFS06a). Head median 85 ms (runs 80, 125, 85, 103, 50), base 42269c6 median 68 ms (runs 78, 68, 96, 59, 60). Limit 600 ms. Verdict `at level`. 0.6 s met (specTargetMet true). One series, no repeat needed.
K4: 0 failed of 5,112 requests (60/s over 85 s; latency p50 15 ms, p95 61 ms); old browser session kept working; jobs 1,534 events, 0 lost, 0 run twice.
K1: 0 leaks, 1,231 cases, 0 failed; tenant tables 47 of 47, tenant procedures 100 of 100, tenant jobs 20 of 20.
K2: 100 %, 12,007 of 12,007 matrix cases pass (frozen 737, preview 5,890, workflow principal 988, matrix folder 4,392).
K3: now list p95 31.1 ms, grouped total 449 ms (2,000,000 records, split layout, index 3 of 3 ready); comparison vs plan commit bb4554b6: branch median 447.7 ms, base 448.9 ms, ratio 0.997, verdict `not worse`.
Verify: 679.9 s (793 files passed, 15 skipped; 30,988 tests passed, 25 skipped).
E2E: 184 passed, 0 failed, 0 flaky, 0 skipped, 32.4 minutes.
Prune: `prune-test-tenants: deleted 0, failed 0, left 0 closed tenants past the cutoff`
Frozen: `frozen ok: 52 frozen files match the manifest and are reviewed`
Steps: TPERFS01 done/applied, TPERFS02a done/none, TPERFS02b done/none, TPERFS03 done/applied, TPERFS04a done/applied, TPERFS04b done/applied, TPERFS05 done/applied. `flaky_checks`: none in `autobuild/state.json`.
Reviews: `TPERFS03.review.md` exists, TPERFS03 review `applied`; TPERFS04b `Changed sensitive files: none`; no `[high open]` in TPERFS03.md, TPERFS03.review.md or TPERFS04b.review.md.
Not verified: nothing.

Deviations: none. The k3-vs-base base commit is the plan commit bb4554b6 as the brief says.
Skipped: none.
