STATUS: DONE

Every command of the step ran and passed; no file outside the tool outputs and the one DECISIONS line was changed.

## Commands

1. `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,staff-roles --strict` exit 0. verify pass 680.4 s, test:e2e pass 1986.6 s, check:selftest 12.1 s, staff-roles 16.2 s, kpi:k1 64.6 s, kpi:k2 38.5 s, kpi:k4 180.4 s, frozen:reviewed 0.2 s, e2e-gate:reviewed 0 s. `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4` exit 0 ("validate: autobuild/kpi.json ok").
2. `pnpm test <3 KR files>`: 3 files, 18 tests passed. `pnpm test:split <same>`: 3 files, 19 tests passed.
3. `pnpm rehearse:tenant-restore --gate --log` exit 0 (17.2 s total).
4. `pnpm kpi:k3` exit 0. `k3-compare --base "<plan commit>~1" --rounds 3` exit 0: "K3 vs 12d8907f: branch median total 806.4 ms, base 800 ms (ratio 1.008); list p95 median 30.8 ms; not worse; absolute 1000 ms met". Record index ready after the last run (3003 state rows over 1001 tenants).
5. `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate`, `pnpm kpi:k7 --gate`: all exit 0.
6. `frozen.mjs --reviewed` exit 0 (52 frozen files match and are reviewed); `e2e-gate.mjs --reviewed` exit 0 (0 recorded exceptions); `accept/run.mjs --floor` exit 0 ("floor ok").
7. `pnpm test:split --reporter=default --reporter=json ...` ran once (information only), see Split.
8. `- TRST1S12ab:` line appended to `docs/DECISIONS.md`.
9. No `erp_rstcap_`, `erp_rstrun_` or `erp_trst1_` database is left (pg_database query empty); no server of mine runs; the k3-compare worktree is gone (`git worktree list` shows only the main tree).

## Readings

Suites: 9 of 9 strict suites pass (verify, test:e2e, check:selftest, frozen:reviewed, e2e-gate:reviewed, kpi:k1, kpi:k2, kpi:k4, staff-roles). Verify now takes 680 s of its 1000 s limit (TRST1S12aa's fix holds).
KR1: 0 violations, 3915 rows compared, other tenants untouched; `other-tenants.test.ts` passes on both targets. Met.
KR2: 0 of 25 restore tables differ from the capture. Met.
KR3: `tenant-tables.test.ts` and `outside.test.ts` pass on test (18 tests) and split (19 tests). Met.
KR4: real run 5.1 s (limit 120 s), swap 424 ms (limit 10 s), 20,000 records, 60 files; dry run 2.1 s; logged. Met.
K1: pass (accept run, `kpi:k1 --gate`, validated by `validate.mjs`). Met.
K2: pass (`kpi:k2 --gate`, validated). Met.
K3: list p95 30.6 ms, grouped total 812 ms at 2,000,000 records, with the read condition (index ready). Against the track's start: 806.4 ms against 800 ms (ratio 1.008), not worse. Met.
K4: pass (`kpi:k4 --gate`, validated: 0 failed of at least 5,000). Met.
K5: signup 3.72 s end to end, provisioning 0.72 s; target met (not worse).
K6: navigation p95 46.6 ms, shell 294.89 kB gzip; target met (not worse).
K7: 100 % (68 of 68 fixture cases open); target met (not worse).
Browser: `test:e2e` passed in 1986.6 s of its 2,100 s limit (95 %), full count, floor ok, no new browser test.
Frozen: `frozen.mjs --reviewed` ok, `e2e-gate.mjs --reviewed` ok.
Split: exit 1, 626.7 s (test run; 628 s wall) against the 600 s limit that suites.json gives it. Test Files 1 failed | 678 passed | 14 skipped (693); Tests 1 failed | 25554 passed | 18 skipped. The one failure: `packages/server/test/isolation/client-functions.test.ts`, "CF-9 closed" (`select tenant_fn.purge_tenant(...)` as `erp_client` got `3F000`, expected `42501`). `F-14-logo-only.test.ts` passed this time (it had timed out under load in the earlier run). Not a pass condition.
Split TRST1: yes, all 19 TRST1 test files (restore folders, snapshot tests, tenant-tables, tools/tenant-restore, isolation/tenant-restore) pass on split; none fails.
Reset: yes. Dropped `erp_test`, `erp_test_platform`, `erp_test_tenant`, `erp_test_tenant_b` before the accept run (`erp_test` was 147 MB), then ran `pnpm db:setup`, `pnpm db:migrate --target test` and `--target split`. Environment action only.

For the chain session:
- CF-9 of `packages/server/test/isolation/client-functions.test.ts` fails on split every time: the split platform database `erp_test_platform` has no `tenant_fn` schema (it is only in `erp_test_tenant`/`erp_test_tenant_b`), so the call gives `3F000` where the test expects `42501` (T01A's test, unchanged by TRST1). Proposed fix: take the `purge_tenant` line out of the platform-connection list on split, or accept `3F000` or `42501` there.
- `test:split` takes about 10.5 to 14 minutes (693 files) against the 600 s limit in `tools/accept/suites.json` (recorded pass of 93.9 s is from 200 files). Proposed fix: raise that limit (about 900 s at least) or drop the suite from the strict list for tracks.
- `packages/server/test/security/F-14-logo-only.test.ts:87` times out at 5 s in some full runs under load (it passed in this run on split and in verify). Proposed fix: give the case a 30 s timeout.
- `test:e2e` runs at 95 to 99 % of its 2,100 s limit (CHAIN.md "Browser suite at its limit").

Fixes: none.
Deviations: strict list is the plan's list without `test:split` (as the brief says).
Skipped: none (the live suites `live:email`, `live:stripe`, `S096:test:live-ai` were already recorded as skipped and are not part of this run).
Files written by the tools: `docs/acceptance/suites.json`, `docs/acceptance/k3-vs-base.json`, `autobuild/kpi.json`, `docs/KPI_LOG.md`.
