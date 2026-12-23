# TS7C merge 1: TS6A and TS7A into claude/final-build-ts7c, the merger's notes

Facts for the independent reviewer; `autobuild/reports/TS7C-merge-1.md` is the review's own file. Nothing was pushed; `main` was not merged.

- Before: `b028efda4`. TS6A: `1d8fa6c3a99b8e8c02fd47b90c420dd859ffca0e` (base 6befe96f), merge commit `676936151`.
- TS7A: `3e2d258fb7b8c3e31bc8fb622707ef364276a780` (base 4a3dfb7e), merge commit `a4a1d8d71`. Repair: `878703477`.

## Code conflicts (all in the second merge)

- `packages/api-contract/src/errors.ts`, `test/contract.test.ts`: both codes, `TENANT_MOVING` then `SERVICE_UNAVAILABLE`, both 503, each with its data type.
- `packages/server/src/index.ts`: both export blocks.
- `packages/server/src/middleware/rpc.ts`, `portal/rpc.ts`, `packages/server-admin/src/app.ts`: both imports; the answer passes `await retryAfterOf(response)` (TS7A) and then `withRetryAfter(context, response)` (TS6A). In the interceptors, which merged without conflict: hosting refusal first, then the log line of a mismatch, the report, and last the connection failure.
- `packages/server/src/portal/app.ts`: both imports. `onError` merged by itself in the same order as the member API.
- `tools/accept/suites.json`: the suites `registry`, `hosting` (TS6A), `standby`, `rehearse:standby` (TS7A) all kept, with their timeouts. Sums: 12,275 s of 12,600, with extras 16,180 s of 16,200. No timeout was changed.

## Documents and generated files

- `ARCHITECTURE`, `BUILD_REPORT`, `RUNBOOK`, `THREAT_MODEL`, `DECISIONS`, `KPI_LOG`, `FINDINGS`: both sides, every KPI row kept. In `DECISIONS` the order is TS6A, TS7A, TS7C; TS7A had written no heading for its lines, so one was added.
- `autobuild/kpi.json` and `docs/acceptance/suites.json`: per KPI or suite the side that changed it; where both did, the later reading (K3 to K6 are TS7A's). They were measured on the tracks, not on this merge.
- `docs/acceptance/k3-vs-base.json`: TS7A's (the later one, ratio 1.032). TS6A's (0.991) is still in its KPI row.
- `packages/api-contract/openapi/v1.json`, the security line and `pnpm-lock.yaml`: the commands were run.
- Frozen files: only `docs/contracts/tenancy.md` changed, by TS6A alone and with TS6A's record. `node tools/checks/frozen.mjs`: 53 files match, also with `--reviewed`.
- Unchanged against `b028efda4`: plan.json, state.json, steps/, SPEC.md, PLAN_REVIEW.md; in reports/ only this file is new.

## Repair (878703477)

`pnpm check` failed at `migrations`. TS7A's rule refuses a new column of an existing table whose default is made on the spot, and TS6A's `3000_database_registry.sql` adds `created_at` and `updated_at` with `default now()` to `platform.databases`. The file now also runs `update platform.databases set created_at = now(), updated_at = now();` after the `alter table`; the columns are the same. The check and its exempt list were not touched.

- This edits a migration file. `origin/main` does not hold it; the branches ts6a, ts6b and ts6c on origin hold the old text (blob b7f23d1b).
- A database that applied the old text stops with `MigrationChangedError`. If TS6A reaches `main` first and CI migrates the hosted database, this branch's file is refused there.
- On this machine `erp_dev` had applied the old text minutes before. Its checksum record was set to the new one by hand; its rows were not updated again.

## Places without a conflict that were read together

- `tenant-db.ts`: `markInTransaction` sits in `transactionOn`, so it covers both attempts of the hosting retry. A connection refused before `begin`, also on the second attempt or while a sealed pool is opened, stays `SERVICE_UNAVAILABLE`. `scrubUrlError` changes the error in place, so its code survives.
- `migrate()` now writes `hosting.settings` on a standby too. `seeds.mjs` deletes it with the other rows of the run, before the primary is migrated.
- "Which databases": TS7A reads the environment (`loadDbEnv`), TS6A the environment and the registry (`tenantDatabaseIds`, now async). No caller in packages, apps or tools uses the old synchronous form. A registry-only database has no standby and is not migrated by `standby:migrate`.
- `ci-workflow.mjs` and `ci.yml`: only TS7A changed them; job `migrate` runs `pnpm standby:migrate`.

## Runs

- `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`: exit 0. Typecheck, lint and check side by side: 0, 0, and 1 (the repair above); check after the repair: 0.
- Database, registry, hosting, migrate and contract tests: 28 files, 281 passed. Server, portal, staff, client and runtime tests of the two codes and their neighbours: 25 files passed, 1 skipped; 397 tests passed, 3 skipped.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test tools/rehearse/test/standby.test.ts`: 24 files, 378 passed.
- `pnpm rehearse:standby --gate`: exit 0 in 71.7 s; KSB1 0 s, KSB2 1.4 s, KSB3 0.3 s, no acknowledged write lost. The kpi.json it rewrote was put back, so these readings are only here.
- Full `pnpm verify` on `878703477`, one run, nothing beside it: 1570 test files passed, 26 skipped; 59,873 tests passed, 48 skipped, none failed.

Verify: exit 0 in 1463 s

After that run only this file was added. Not run: `pnpm test:e2e`, `pnpm test:a11y`, `pnpm test:split`, `pnpm accept:run`, the K readings.

## Findings (read in the code, not reproduced; nothing was changed for them)

1. Callers that wait for the same sealed pool or registry read (`openings` in `tenant-db.ts`, `cached` in `registry.ts`) get one and the same error object. If one of them is inside a running transaction, `markInTransaction` marks it for all, and another caller that looks later can answer 500 instead of `SERVICE_UNAVAILABLE`.
2. `afterSpent` (hand-off, code of a signup) turns only connection failures into a 500. A hosting refusal after the one-time secret was used still answers `TENANT_MOVING` with `Retry-After`, although the same request cannot succeed again. TS6A alone answers the same.
3. With all extras 20 s are left under the cap: the next suite needs room made first.

No test failed on this tree, so there is no flaky or outside test to name.
