STATUS: BLOCKED

One command fails: `pnpm accept:run --only test:split --strict` (suite `test:split`, recorded `fail` in `docs/acceptance/suites.json`). Every other item holds. I repaired nothing, as the step says.

## test:split (the blocker)

Run twice, alone the second time: both end `fail 200 s test:split` / `accept: not passed: test:split`. Two causes, both outside this step's reach:
1. The suite's cap in `tools/accept/suites.json` is 200 s (it was 300 s at T12CS14b, where the suite passed in 93.9 s with 3,892 tests). `pnpm test:split` is `ERP_TEST_ENV=split vitest run`, and it now runs about 31,100 tests in 575 s, so the cap cuts it off. `tools/` is protected for this step.
2. Run to the end by hand, `pnpm test:split` has 1 failed of 31,100 tests: `packages/server/test/isolation/client-functions.test.ts` > "CF-9 closed: no table of auth, platform or staff, no staff-only function, no other role, no session token": `select tenant_fn.purge_tenant(...)` returned SQLSTATE `3F000` where `42501` is expected. Alone, with `ERP_TEST_ENV=split`, it fails the same way twice. In the default layout the same file passes (19 of 19). This needs a rescue.

## Commands

| Command | Exit | Seconds | Reading |
| --- | --- | --- | --- |
| accept:run (verify, frozen:reviewed, e2e-gate:reviewed, kpi:k1, kpi:k2, kpi:k4, access-scopes, records:index-plan, test:legacy, test:split, records:slow, test:org-closure) | 1 | 1286 | all pass except test:split |
| accept:run --only test:split (second run, alone) | 1 | 200 | fail, cap 200 s |
| pnpm test:split by hand | 1 | 576 | 1 failed (CF-9), 31,081 passed |
| accept:run --only test:e2e | 0 | 1937 | 184 passed |
| accept --floor | 0 | 1 | floor ok |
| k3-ready (before, after) | 0, 0 | 1 | 3004 of 3004 index fields ready |
| K3_STEP=TPERFS06 pnpm kpi:k3 | 1, then 0 | 300, 90 | first run: `tx.timeout` 5028 ms on the cold read, no reading recorded; run again alone: list p95 28.1 ms |
| k3-compare --base bb4554b6 --rounds 3 | 0 | 83 | not worse, ratio 0.985 |
| pnpm kpi:k3 --scoped --gate | 0 | ~90 | pass, worst 141.7 ms |
| item 3 tests (10 files) | 0 | 53 | 208 passed |
| prune-test-tenants.mjs --all | 0 | 1 | failed 0, left 0 |
| validate.mjs --pass K1 --pass K2 --pass K4 --has K3 | 0 | 1 | ok |
| K4 series | not run | 0 | TPERFS04b's series stands (item 4) |

Suites recorded `pass` after the newest code commit (`e8fbec6a`, 2026-12-12T02:59Z): verify 624.8 s, test:e2e 1937.4 s, frozen:reviewed, e2e-gate:reviewed, kpi:k1 65 s, kpi:k2 39.6 s, kpi:k4 176.1 s, access-scopes 7.8 s, records:index-plan 37.6 s, test:legacy 114.3 s, records:slow 15.3 s, test:org-closure 5.8 s. `test:split` is not among them.

Round trip: `body-members`, `field-settings-patch`, `schema-editor/field-settings`, `builder-field-round-trip`, `records/test/scope-index` and `prune-test-tenants` tests: 10 files, 208 tests passed, 0 failed.

Scoped read: `docs/acceptance/k3-scoped.json` (step TPERFS06, unitFieldIndexReady true, 2,000,000 records, 520,611 visible, pass true). orgUnits, p95 at 13 / 201 / 2,000 / 10,000 ids: 45.6 / 46.5 / 64.5 / 135.4 ms, plan walk2 210, lookup 0, walk1 0, scan 0. orgUnitsBelow: 41 / 45.3 / 65.4 / 141.7 ms, same plan counts. Before (T12CS11): 215, 685 and 2,395 ms. Limit 300 ms.

K4 p95: `autobuild/reports/TPERFS04b-k4.json` (step TPERFS04b, `at` 2026-12-12T03:43Z, later than the newest code commit 02:59Z; no new series taken). Base 42269c6 median p95 69 ms (runs 56, 93, 64, 87, 69), head median p95 63 ms (runs 63, 84, 56, 67, 38; 5 runs each, 0 failed, head is the working tree). Limit 600 ms, verdict `at level`, 0.6 s met.

K4: 0 failed of 5,103 requests (60/s over 85 s; p50 15 ms, p95 67 ms); 1,531 job events, 0 lost, 0 run twice; suite `kpi:k4` pass.

K1: 0 leaks; 1,231 cases, 0 failed; tenant tables covered 47 of 47, tenant procedures 100 of 100, tenant jobs 20 of 20.

K2: 100 %; 12,007 of 12,007 matrix cases pass (frozen 737, preview 5,890, workflow principal 988, matrix folder 4,392).

K3: now list p95 28.1 ms, grouped total 436.7 ms (2,000,000 records, split layout, index ready 3 of 3 fields). Comparison against plan commit bb4554b6: verdict `not worse`, branch median total 426.9 ms, base 433.4 ms, ratio 0.985; `docs/acceptance/k3-vs-base.json` step TPERFS06.

Verify: 624.8 s, pass (793 files passed, 30,988 tests passed).

E2E: 184 passed, 0 failed, 0 flaky, 0 skipped, 32.2 minutes; floor ok.

Prune: `prune-test-tenants: deleted 0, failed 0, left 0 closed tenants past the cutoff`

Frozen: `frozen ok: 52 frozen files match the manifest and are reviewed`

Steps: TPERFS01 done/applied, TPERFS02a done/none, TPERFS02b done/none, TPERFS03 done/applied, TPERFS04a done/applied, TPERFS04b done/applied, TPERFS05 done/applied. No `flaky_checks` entries in `autobuild/state.json`.

Reviews: TPERFS03.review.md exists and TPERFS03 review is `applied`; its `Findings:` is one `[low open]`, no `[high open]`. TPERFS04b's `Changed sensitive files:` is `none`, so no Item 1 to 6 answers are needed; its review says `Findings: none`. TPERFS03 sensitive files: `none`.

Deviations: the K4 series was not retaken, because item 4's condition holds (TPERFS04b's file, verdict `at level`, `at` later than the newest code commit). K3 was run twice because the first reading was refused (tenant transaction 5028 ms against a 5000 ms limit on a cold cache); the second run alone passed. `git worktree list` shows this repository only; no server or worker is left running.

Skipped: nothing live.

Not verified: `test:split` (above): it cannot pass inside its 200 s cap, and with no cap it has 1 real failure (CF-9, `purge_tenant` 3F000 against 42501 under the split layout). Rescue: raise the cap in `tools/accept/suites.json` and repair or explain CF-9 under `ERP_TEST_ENV=split`; then `pnpm accept:run --only test:split --strict`. Everything else was measured.
