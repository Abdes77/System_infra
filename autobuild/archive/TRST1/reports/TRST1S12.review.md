# TRST1S12 review

No changes needed.

What I checked (diff 35ea1ab..2eaca53: commit 2eaca53 of the step, plus orchestrator commit fe43a11 which added the TRST1S10 row to `autobuild/FABLE_OWED.md`):

- Finding 1, `packages/server-admin/src/restore/engine.ts` `requestRun`. When the run is closed `failed` `internal`, the update now uses `returning ${COLUMNS}`, and the existing `tenantEntry` / `finishedRow` helpers write the `tenant.restore.failed` entry and the staff row `tenantRestore.finished`.
  - Both writes are best effort and the original error is still thrown.
  - The tenant detail is `{ runId, code }`, with no reason.
  - The staff row names the requester and targets the run's tenant.
  - This matches the other failure paths (`requesterOf`, the `AlreadyWritten` idempotence). Test: `packages/server-admin/test/restore/request-audit.test.ts`.
- Finding 2, `packages/server-admin/src/restore/count.ts` `checkAccessReviewed`. It runs only for real runs, at the end of counting and before staging.
  - It reads the dry run's list with `id = previewId and tenant_id = run tenant and dry_run`, so it stays inside the tenant.
  - It handles jsonb returned either as text or as an object, and compares ids in lower case.
  - The refusal goes through `RestoreRefusal`, and `failureCode` keeps its code. The test confirms that the run ends `failed` `access_review_required` with both audit rows, and that nothing is swapped.
  - This narrows what a run can do, so it cannot widen access. The existing request-time check in `requestRun` is unchanged.
  - A role change made after the access step but before the swap is not caught. That gap is inherent to any counted review and is not a regression.
  - Test: `packages/server-admin/test/restore/access-review.test.ts` (two cases).
- Finding 3, `tools/tenant-restore/cli.ts`.
  - `status` calls `assertRestoreFeature(run.tenantId)` after it loads the run.
  - `list --tenant` checks the feature.
  - `list` without a tenant filters with the same `platform_api.tenant_runtime(...) ? 'tenant_restore'` exists clause as `tenantRestore.list` in `packages/server-admin/src/procedures/tenant-restore.ts`. The query is parameterized, with no injection.
  - Test: `tools/tenant-restore/cli-read.test.ts`. It is inside the vitest `tools/**` include, and its placement is recorded in DECISIONS.
- Spot-checked the step's review claims against the source:
  - `auth/tenant-restore.ts` `applyTenantAccess`: every `where` clause names the organization.
  - `jobs/tenant-restore.ts`: reads the run by `id and tenant_id`, checks the feature, and fails the run on `feature_off`.
  - `restore/feature.ts` and `restore/errors.ts`: return codes only, never messages.
  - I agree with the step's conclusions.
- Tests are honest: none was weakened, and the step only added test files (TRST1S01 to TRST1S11a test files are untouched). The assertions check exact states, codes, audit rows, and that the reason is absent.
- Docs and plan: the four `docs/DECISIONS.md` lines are appended at the end. The Fable lines of TRST1S01, S03, S04, S06, S07, S08, S09 and S10 are present. The report has the seven headings and the `Fable owed:` line.
- Frozen files: this step changed no frozen contract file. `node tools/checks/frozen.mjs` reports `frozen ok: 52 frozen files match the manifest`. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- Commands I ran:
  - `pnpm verify`: exit 0 (`Test Files 678 passed | 15 skipped`, `verify: ok`).
  - The Done-when `pnpm test ...`: 19 files and 198 tests passed.
  - `pnpm test:split ...`: 3 files and 28 tests passed.
  - `check:auth-imports`, `check:db-access` and `frozen.mjs`: ok.
  - Leftover `erp_(rstcap|rstrun|trst1)_` databases: 0.
