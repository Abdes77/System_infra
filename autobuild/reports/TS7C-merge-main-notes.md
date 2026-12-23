# TS7C: main merged into claude/final-build-ts7c, the merger's notes

Facts for the independent reviewer. Nothing was pushed.

- Before: `f6cc10ec4`. Merged: `b97228fce343d13c4b9d3e81216a06c1855e0467`, merge commit `75e652770`. Git found two merge bases: `97c0c027d` (TS6A) and `3e2d258fb` (TS7A).
- Cherry-pick of `43b7ef9c6` (kpi.test.ts): `b9abdcc2c`, message as its author wrote it. Repair: `59d4124ca`. Readings: `1ec8c246a`.

## Code conflicts

- `packages/api-contract/src/errors.ts`, `test/contract.test.ts`: main adds `NETWORK_NOT_ALLOWED`; both sides kept.
- `packages/db/src/connection-failure.ts` and its test: main has the `WeakSet` mark of our TS7CS02a and nothing else; ours adds `ownError`, `failedToConnect`, `connectionLost`, `refusedConnect`, `poolEnded` (TS7CS09a). The result is our file on both.
- `packages/server/src/middleware/rpc.ts`: main's code (`authorizeProcedure`, `checked.ctx`, `endOfTenantRequest`); `retryAfterOf` then `withRetryAfter` as on both sides. Only a comment differs from main.
- `packages/server/test/request-path/service-unavailable-signin.test.ts`: main's (a real staff member in the hand-off, T12GS01); our cases are in it.
- `tools/accept/suites.json`: main's; it holds our four suites.
- `tools/contract-frozen.json`: `pnpm contract:record`; one merged file, `docs/contracts/tenancy.md` (§1.7 of TS7CS03 beside main's §3, §4.1, §8.4), with its merge line. `frozen.mjs --reviewed`: 53 files match.

## Documents and generated files

- Both sides kept; what both held stands once. The doubled "TS7C merge 1" line stands once (under TS6A, where main has it). For TS7C-F2 and TS7C-F7 our text ("repaired in TS7CS09a") stayed, main's older copy went.
- Main had made the merge line of 56d8b220 (TS6A) a change record; git kept the old line as well, it was removed.
- `docs/acceptance/k3-vs-base.json` is main's. `autobuild/kpi.json` and `docs/acceptance/suites.json` are main's plus this track's own readings: main's files held no KSB1 to KSB3 and no entry for `standby`, `rehearse:standby`, `registry`, `hosting`. All four pass; KSB1 0 s, KSB2 1.7 s, KSB3 0.3 s.
- Unchanged against `f6cc10ec4`: plan.json, state.json, steps/, SPEC.md, PLAN_REVIEW.md. Main moved 21 review reports of other tracks from reports/ to the archive.

## Files read together where git reported no conflict

- `packages/db/src/tenant-db.ts`: the result differs from main only by TS7CS09a (and the repair below). A read on the copy goes through `transactionOn` directly, never through `poolAfterFailure`: a refused or lost copy is answered by TS9A's rerun, and that rerun goes through `onDatabase` with the credential read again. A failure on the copy marks its own error object only.
- `packages/db/src/registry.ts`: differs from main only by TS7CS09a. TS9A does not use the registry for the copy's URL.
- `packages/db/src/migrate.ts`, `tools/checks/ci-workflow.mjs`, `tools/standby/migrate.mjs`: identical to main; this track changed none of them itself.
- `tools/standby/*`: main changed only `migrate.mjs` and its test (TS10A's phase is left out while a standby is configured).

## Repair (59d4124ca), a change of tenant isolation code

Pools are kept by URL. A pool that the reporting copy opened at the very URL of a sealed credential was not known as sealed, so `28P01` or a fence was passed on for as long as the credential was cached (5 minutes). `usePool` now notes it when the credential serves it. New case in `packages/db/test/registry/pools.test.ts`; it fails with `28P01` on the merged file without the repair.

## Runs

- `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`: exit 0 (17 files, no generated ones). `ts7c-checks.mjs ready early`: ok.
- `vacuumdb --full --analyze -d erp_test`: 488 MB to 140 MB, 5.5 s.
- Typecheck, lint, check on the merge: 0, 0, 0.
- Registry, hosting, reporting, migrate, platform, write path, contracts, request path, kpi, ci-workflow, standby tests: 116 files, 3,135 passed.
- `ERP_SLOW_TESTS=1`: fenced.slow, dated-parts.slow, tools/standby/test, rehearse standby: 31 files, 507 passed. `pnpm test:replica`: 6 passed.
- Full `pnpm verify` on `1ec8c246a`, one run, nothing beside it: 1790 test files passed, 27 skipped; 72,371 tests passed, 50 skipped, none failed.

Verify: exit 0 in 2047 s

After it only this file was added. Not run: `pnpm test:e2e`, `pnpm test:a11y`, `pnpm test:split`, the K readings.

## Findings

1. No test failed on this tree, so there is no flaky test to name.
2. The full verify took 2,047 s, after the vacuum; merge 1 took 1,463 s with 59,873 tests.
3. Open for this track, already in `autobuild/FINDINGS.md` from main ("second bundle, finding F3"): `standby:switch` does not know `REPORTING_TENANT_DATABASE_URL` and `_<ID>`; `docs/RUNBOOK.md` has the steps by hand. Nothing was changed for it.
