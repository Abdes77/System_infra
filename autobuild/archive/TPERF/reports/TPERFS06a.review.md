# TPERFS06a review

## Problems found

1. **The lowered suites were recorded before the step's own commit (serious for the gate, no code defect).**
   The gate requires each changed limit to have a `pass` in `docs/acceptance/suites.json` recorded
   after the newest code commit. The build measured `kpi:k5` (06:25:17Z) and `check:selftest`
   (06:25:30Z) against the plan commit `63bd628d` (06:13:55Z). The build commit `6fc8ca9b`
   (07:42:59Z) touches `packages/` and `tools/`, so it became the newest code commit and both
   records were older than it. The first gate run of this review recorded `test:split` again
   (581.3 s, 08:16:17Z) but not the other two, so the check failed twice with "no pass recorded
   after the newest code commit".
   Fix: I measured both suites again on the unchanged tree:
   - `pnpm accept:run --only check:selftest --strict`: pass in 12.3 s at 08:17:10Z (3 × 12.3 = 36.9 ≤ 60).
   - `pnpm accept:run --only kpi:k5 --strict`: pass in 18.1 s at 08:17:29Z (3 × 18.1 = 54.3 ≤ 60).
   Limits are unchanged: `test:split` 960, `check:selftest` 60, `kpi:k5` 60.
   `test:split` was recorded at 581.3 s, and 1.5 × 581.3 = 871.95 ≤ 960.
   The gate's limit check now reads all three as fresh passes.
2. **Side effect of measuring again (minor).** The `kpi:k5` run appended a row to `docs/KPI_LOG.md`. The
   step does not own that shared document (documents are TPERFS07), and the build commit carries
   no such row, so I restored the file to HEAD. `autobuild/kpi.json` keeps the measurement's update,
   which the rules allow.

## Checked, no change needed

- **CF-9** (`packages/server/test/isolation/client-functions.test.ts`):
  - Every earlier statement keeps its `42501`. `purge_tenant` moved into its own probe.
  - On the platform connection, the probe reads `pg_namespace` and expects `42501` when the
    schema is held and `3F000` when it is not.
  - On each `tenantDatabases()` target, under `begin`/`rollback`, it asserts the schema is held
    and expects `42501`. An `expect.unreachable` failure inside `try` is not swallowed: the catch
    re-asserts `42501` against the assertion error, so the test fails.
  - Final assertion: `refused.length > 0`.
  - The layout is read from the database, not from `ERP_TEST_ENV`. No product, migration or
    `rolledBack` change.
  - The gate log shows 19/19 tests passing in both layouts.
  - psql shows `erp_client` refused with 42501 on `erp_test`, `erp_test_tenant` and `erp_test_tenant_b`.
- **Unchanged files:** `tools/accept/run.mjs`, `tools/accept/test`, `vitest.config.ts`,
  `package.json`, `.env.test` and `.env.test.split` match HEAD.
- **Suite list:** the list of suites and `kpiSteps` are unchanged. Only the three timeouts changed.
  No suite that TPERFS06b runs was lowered.
- **Tests and sums:** `pnpm test tools/accept` passes (35 tests). The sums fit the unchanged caps:
  core 11,480 s, extras total 16,100 s.
- **Decisions:** `docs/DECISIONS.md` has the `- TPERFS06a:` lines (a) to (c), added at its end only.
- **Verify:** `pnpm verify` exits 0 (`verify: ok`) after the changes in this review.
- **Frozen files:** no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed.
- **Third-party code:** none copied. `THIRD_PARTY.md` needs no row.

Changed in this review: `docs/acceptance/suites.json` (fresh `check:selftest` and `kpi:k5` records), `autobuild/kpi.json` (written by the K5 measurement).
