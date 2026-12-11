STATUS: BLOCKED

Eight of the ten suites in the strict run pass. Two do not: `verify` and `test:split`. Both causes are outside the track's restore code. Neither can be fixed under this step's "Owns" list, because the fix is either a test file or `tools/accept/suites.json`. Every other item holds.

## Commands

1. `pnpm accept:run --only verify,test:e2e,test:split,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,staff-roles --strict` exited 1 ("accept: not passed: verify,test:split").
   - pass: test:e2e 2079.8 s (184 passed, 0 failed, 0 flaky), check:selftest 15.9 s, staff-roles 21 s, kpi:k1 93.4 s, kpi:k2 45.4 s, kpi:k4 182.7 s, frozen:reviewed, e2e-gate:reviewed.
   - fail: verify (timed out at its 1000 s limit), test:split (timed out at its 600 s limit).
   - I ran `pnpm accept:run --only verify` a second time. It timed out again at 1000.1 s. `docs/acceptance/suites.json` holds these honest `fail` entries.
2. `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4` exited 0 ("validate: autobuild/kpi.json ok").
3. KR test files `pnpm test packages/server-admin/test/restore/other-tenants.test.ts packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts`: 3 files, 18 tests passed.
   The same files with `pnpm test:split`: 3 files, 19 tests passed.
4. `pnpm rehearse:tenant-restore --gate --log` exited 0 in 19.9 s (details under KR1, KR2, KR4).
5. `pnpm kpi:k3` exited 0 ("K3: list p95 36 ms, grouped total 910.9 ms ... target met").
   `node tools/kpi/k3-compare.mjs --base "<plan commit>~1" --rounds 3` exited 0: "K3 vs 12d8907f: branch median total 820.7 ms, base 814.5 ms (ratio 1.008); list p95 median 39.8 ms; not worse; absolute 1000 ms met". The record index was ready before and after the last run (3003 state rows over 1001 tenants).
6. `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate` and `pnpm kpi:k7 --gate` all exited 0.
7. `node tools/checks/frozen.mjs --reviewed` exited 0 ("52 frozen files match the manifest and are reviewed").
   `node tools/checks/e2e-gate.mjs --reviewed` exited 0 ("0 recorded exceptions are reviewed").
   `node tools/accept/run.mjs --floor` exited 0 ("floor ok").
8. No `erp_rstcap_`, `erp_rstrun_` or `erp_trst1_` database is left (`pg_database` query returned no rows). No server of mine is running, and the k3-compare worktree is removed.

## Readings

Suites: 8 of 10 pass, 2 fail (`verify`, `test:split`); the diagnosis is below.
KR1: 0 violations, 3915 rows compared, other tenants untouched (rehearsal on the test target). `other-tenants.test.ts` passed on both targets. Met.
KR2: 0 of 25 restore tables differ from the capture. Met.
KR3: `tenant-tables.test.ts` and `outside.test.ts` pass on both targets (18 and 19 tests). Met.
KR4: real run 6.1 s (limit 120 s), swap 388 ms (limit 10 s), 20,000 records, 60 files; the dry run took 2.5 s. Met.
K1: 0 leaks in 1127 cases; tenant tables covered 40 of 40, procedures 88 of 88, jobs 16 of 16. Met.
K2: 100 % (8217 of 8217 matrix cases). Met.
K3: list p95 36 ms and grouped total 910.9 ms at 2,000,000 records (with the read condition). Against the track's start: ratio 1.008 (820.7 ms against 814.5 ms), not worse. Met.
K4: 0 failed of 5106 requests, 0 jobs lost, 0 run twice. Met.
K5: signup 4.83 s end to end, provisioning 0.79 s; target met (`--gate`).
K6: navigation p95 55.2 ms, shell 294.89 kB gzip; target met (`--gate`).
K7: 100 % (68 of 68 fixture cases open); target met (`--gate`).
Browser: `test:e2e` passed 184 of 184 (0 flaky), which meets the floor of 184 and adds no browser test. It took 2079.8 s of its 2,100 s limit (99 %). That is close to the limit and worth the chain session's attention.
Frozen: `frozen.mjs --reviewed` ok and `e2e-gate.mjs --reviewed` ok.

## Diagnosis of the two failing suites

### 1. `pnpm verify` (suite `verify`)

- **What happened.** A direct `node tools/verify.mjs` run took 14 m 17 s (857 s). Typecheck, lint and check passed. `pnpm test` ended with `Test Files 1 failed | 677 passed | 15 skipped (693)` and `Tests 1 failed | 25477 passed`.
- **The one failure** is `packages/server/test/security/F-14-logo-only.test.ts:87`, "F-14: an attachment id of file_objects ... is 404 ...". It failed with `TestTimeoutError: Test timed out in 5000ms`. It builds two CRM workspaces inside the 5 s default.
- **When it fails.** It passed alone on the same machine in 7 s (3 of 3 tests). It failed in both full runs I made (the verify run and the split run).
- **Cause.** The test file and its code are unchanged since T03 (`4c742ad`). The cause is load in a full run on this 4-CPU machine, which is about 25 % slower than for earlier reports (TRST1S05a recorded `verify` in 11 m 15 s).
- **Time limit.** In the accept run `verify` also exceeded its 1000 s limit in `tools/accept/suites.json` (it timed out at 1000.1 s twice). That is the second reason the strict run cannot pass on this machine.
- **Proposed fix** (outside this step, so a rescue step could take it): give `F-14-logo-only.test.ts` `it(..., 30_000)`, or raise the suite limit for `verify`. Not done here because tests and `suites.json` are frozen for this step.
- **Note.** It is not in the restore code.

### 2. `pnpm test:split` (suite `test:split`)

- **What happened.** The full split run took 14 m 13 s against a limit of 600 s. The recorded pass (93.9 s, 200 files) is from long before the track. The suite has grown to 693 files, so the limit no longer fits.
- **The failures.** A direct split run gave `Test Files 2 failed | 677 passed | 14 skipped (693)`, `Tests 2 failed | 25553 passed`.
  - `packages/server/test/security/F-14-logo-only.test.ts`: the same load timeout as above.
  - `packages/server/test/isolation/client-functions.test.ts`, "CF-9 closed" (line 909): `select tenant_fn.purge_tenant('<b>'::uuid)` as `erp_client` returned SQLSTATE `3F000` where `42501` is expected. It fails every time, alone as well.
- **Cause of CF-9.** In the split target the platform connection is database `erp_test_platform`, which has no `tenant_fn` schema. `tenant_fn` exists only in `erp_test_tenant` and `erp_test_tenant_b`. In the default target it is one database, so the error is 42501. The test file is unchanged by the track (`git diff <plan>~1..HEAD` is empty for it). The track's migrations only add objects in the tenant schema (`3810_restore_stage.sql`) and the table `3800_tenant_restore_runs.sql`. So the failure comes from T01A's test and the split layout, not from restore.
- **Proposed fix** (outside the track): in `client-functions.test.ts`, take the `purge_tenant` line out of the platform-connection list, or accept `3F000` or `42501` there. Raise the `test:split` limit in `tools/accept/suites.json` to match the suite's size (about 900 s at least).
- **What passes on split.** All restore tests pass on split: the KR test files, `packages/db/test/restore`, `packages/server-admin/test/restore/*` and `packages/server/test/isolation/tenant-restore.test.ts`. The rehearsal ran against the test target.

This falls under `autobuild/CHAIN.md` rule 7 (a failure outside the track goes to the chain session). No security finding is involved.

Deviations: none beyond the BLOCKED result. I ran direct `node tools/verify.mjs` and `vitest` runs next to the accept run only to find the cause, never at the same time as another browser or rehearsal run.
Skipped: none. All commands ran; there is no live check.
Fixes: none (no file outside the tool outputs was changed). Files written by the tools: `docs/acceptance/suites.json`, `docs/acceptance/k3-vs-base.json`, `autobuild/kpi.json`, `docs/KPI_LOG.md`.
