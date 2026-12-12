STATUS: DONE

TPERFS06a: `pnpm test:split` passes again. CF-9 now probes `purge_tenant` on the databases that hold `tenant_fn`, and the suite's time limit is set from a new measurement (attempt 2: the work from attempt 1 was kept, checked again and measured again).

## Done when

- `pnpm verify` exits 0. I ran it in the background and waited for it: the log ends `verify: ok`, exit 0 (Test Files 793 passed | 15 skipped (808); Tests 30988 passed | 25 skipped).
- `pnpm test packages/server/test/isolation/client-functions.test.ts`: Test Files 1 passed (1), Tests 19 passed (19), none skipped.
  `pnpm test:split packages/server/test/isolation/client-functions.test.ts`: Test Files 1 passed (1), Tests 19 passed (19), none skipped.
- CF-9 keeps all of its other 12 statements with `42501` in the same `rolledBack` loop, plus both session-token assertions. The `purge_tenant` statement now runs in its own probe on each database:
  - **Platform connection** (`rolledBack`): `42501` when `pg_catalog.pg_namespace` holds `tenant_fn` (the default layout). Otherwise `3F000` (split).
  - **Each tenant database of the run**, from `tenantDatabases()` (`tenant`, plus `tenant:b` under split): an `erp_client` connection inside `begin`/`rollback`. The test asserts that the schema is present, then expects `42501`.
  - **Final assertion**: `refused.length > 0`. The default layout gives platform and tenant, which are the same database. Split gives tenant and tenant:b.
  - The answer is read from the database, never from `ERP_TEST_ENV`. Both layouts pass, as shown above.
- `pnpm accept:run --only test:split --strict` with the final limit of 960 s: `pass 575.5 s test:split`, exit 0. It is recorded in `docs/acceptance/suites.json` at 2026-12-12T07:22:06Z (794 files passed, 14 skipped (808); 31082 tests passed, 18 skipped (31100)). 575.5 × 1.5 = 863.3, which is at most 960.
  Both lowered suites are recorded `pass` after the newest commit (63bd628d, 06:13:55Z):
  - `kpi:k5`: 18.3 s at 06:25:17Z. 3 × 18.3 = 54.9, which is at most 60.
  - `check:selftest`: 12.9 s at 06:25:30Z. 3 × 12.9 = 38.7, which is at most 60.
- `pnpm test tools/accept`: Test Files 1 passed, Tests 35 passed. This covers the sums against the caps. `git status` shows no change to `tools/accept/run.mjs`, `tools/accept/test`, `vitest.config.ts`, `package.json`, `.env.test` or `.env.test.split`.
- `docs/DECISIONS.md` has three new lines at its end, `- TPERFS06a: (a)`, `(b)` and `(c)`.

Deviations:
- `test:split` is 960 s rather than the minimum of 1.5 × 586.4 = 880 s, which would round to 880. 960 leaves room for run-to-run spread, it fits the caps, and the brief asks for "at least" 1.5 times.
- The temporary 1,200 s measurement run recorded `fail` only because the strict check of the extras sum tripped on the temporary limit. The suite itself completed: 31,100 tests in 586.4 s.
- Lowering `kpi:k5` and `check:selftest` freed enough, so `rehearse:restore` and `test:pwa` kept their limits.

Skipped: none.

Cause CF-9: Only the tenant migrations create schema `tenant_fn`, so `erp_test_platform` has no such schema under split. The old probe ran on the platform connection there and got `3F000` (measured at `bb4554b6` and at HEAD `63bd628d`). `erp_client` gets `42501` on `erp_test`, `erp_test_tenant` and `erp_test_tenant_b`. The test was probing the wrong database; the privilege was closed all along. No product change was made.

Cause time limit: the 200 s limit was based on the 93.9 s reading from P00S08 (7 December: 200 files, 3,892 tests). That reading was carried without an `at` through T02B, T12CS14b and the T12C merge. Today the suite runs 808 files and 31,100 tests in about 575 to 586 s. The scope is unchanged: it still runs every test, as S010 decided.

Limits:
- `test:split`: 200 s → 960 s. Measured 586.4 s (temporary 1,200 s limit) and 575.5 s (final run).
- `kpi:k5`: 600 s → 60 s. Measured 18.3 s.
- `check:selftest`: 300 s → 60 s. Measured 12.9 s.
- Sums: core 11,480 s (cap 12,600); with extras 16,100 s (cap 16,200). The caps are unchanged.

Changed sensitive files: `packages/server/test/isolation/client-functions.test.ts` (CF-9 and one header sentence only).

Existing code (rule 14): not applicable. This step is a test repair and a limit change, nothing generic.

For autobuild/FINDINGS.md: `tools/accept/run.mjs` keeps a reading without an `at` in `docs/acceptance/suites.json` through merges. A stale 93.9 s reading from 7 December therefore looked current, and limits set from it went unchecked until an acceptance run ran the suite again.
