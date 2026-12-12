STATUS: DONE

# TRST1S08 · Staff API, permission tenants.restore, feature tenant_restore and the staff job

What was built:
- Contract: router `tenantRestore` (`preview`, `start`, `cancel` on `tenants.restore`; `get`, `list` on `tenants.read`; inputs/outputs of design 4.1, `list` limit 1..100 with a cursor) in `packages/api-contract-admin/src/contract.ts`; `tenants.restore` in `STAFF_PERMISSIONS` (owner by definition, not support); label and description in `en.json` and `ar-XB.json` (`pnpm i18n:test-language`).
- Handlers: `packages/server-admin/src/procedures/tenant-restore.ts`, listed in `procedures/index.ts`; `tenantRestore.get`/`.list` in `READ_ONLY_PROCEDURES`. `RestoreError` maps to `VALIDATION` `data.issues[{ path, code }]`, `CONFLICT` `data.reason`, `FORBIDDEN` `data.reason: 'feature_off'`, `NOT_FOUND`. preview/start/cancel record their staff audit row with target `tenant:<run's tenant>` and detail `{ runId }`.
- Feature `tenant_restore` in `FEATURES` (off, in no plan); `assertRestoreFeature(tenantId)` in `packages/server-admin/src/restore/feature.ts` (from `platformApi('admin').tenant_runtime`), called by preview, start (dry run's tenant), cancel/get (run's tenant), list with `tenantId`, and the job.
- preview/start call `requestRun` with `jobEvent('staff.tenant_restore.run', { runId })` in the same tenant change; cancel calls `cancelRun`.
- Job `staff.tenant_restore.run` in `packages/server-admin/src/jobs/tenant-restore.ts`, registered by `registerStaffJobs()`: reads the run only `where id = $1 and tenant_id = ctx.tenantId` (else fails `wrong_tenant`), feature off → `failRun(..., 'feature_off')`, otherwise `advanceRun` with 20 s budget and `ctx.signal`, `again` after 1 s until `done`/`failed`/`cancelled`/`needs_command`.
- Engine (`restore/engine.ts`): `AdvanceOptions.signal`, the lease claim factored into `claimRun`, and a new `failRun` (ends a run that changed nothing live `failed` with a code).
- `tenants.delete`: `CONFLICT` `restore_open` while a run is open; `deleteTenant` deletes the tenant's run rows (one statement) before `platform.tenants`.
- Isolation entry `packages/server/test/isolation-jobs/tenant-restore.ts`, optional `setup?(ids)` in `types.ts`, called in `jobs.test.ts` before B's and C's rows are read and before `events` (one line).

## Done when

1. `pnpm verify` exits 0
   - `pnpm verify` (full run, about 11 minutes, run in the background) → last lines `verify: ok`, exit 0 (`Test Files` all passed).
2. `pnpm test packages/server-admin/test/restore/procedures.test.ts packages/server-admin/test/staff-roles/matrix.test.ts packages/server-admin/test/coverage.test.ts packages/server-admin/test/export-delete packages/api-contract-admin`
   - `Test Files  6 passed (6)`, `Tests  236 passed (236)`. procedures.test.ts alone: 10 passed in about 11 s (well within 60 s): preview → job → done, start → job → done; every 4.1 code once (`invalid_id`, `invalid_time`, `at_in_future`, `at_too_old`, `reason_length`, `source_unavailable`, `preview_required`, `preview_expired`, `subdomain_mismatch`, `access_review_required`, `not_cancellable`, `feature_off`, `run_open`, `NOT_FOUND`); support may get/list, is refused preview/start/cancel with no audit row; audit rows for preview/start/cancel, none for get/list; a swap over the worker's limit (`TENANT_TX_LIMIT_MS=300`, slow replay hook) leaves `needs_command`; the job ends a run `failed` `feature_off`; the job with another tenant's run fails (`wrong_tenant` from the handler) and that run's row is unchanged; `tenants.delete` refuses `restore_open`, then deletes the run rows (a real run and its dry run).
3. `pnpm test packages/server/test/isolation/staff.test.ts packages/server/test/isolation/jobs.test.ts`
   - `Test Files  2 passed (2)`, `Tests  123 passed (123)`, with
     `✓ ... tenant jobs > tenant job staff.tenant_restore.run: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed`.
4. `pnpm check` → `check ok: layout, pins, licences, imports, db-access, auth-imports, migrations, markers, no-eval, staff-jobs, logical-css, literal-text, no-crm-code, claude-md, ci-workflow, deploy-config, runbook, env-example, feature-keys, contract, pending, frozen, e2e-gate, findings, notify-only, egress-only, selftest`.
5. No restore database left: `node -e "import('./tools/db/lib.mjs').then((m)=>console.log(m.psql(\"select count(*) from pg_database where datname like 'erp_rst%' or datname like 'erp_trst1%'\")))"` → `0` after the tests (procedures.test.ts sweeps its tag in `afterAll` and asserts `kit.leftovers()` is empty; the isolation entry sweeps its tag in `produced`).

Fable owed:
| TRST1 | TRST1S08 | second look at the independent permissions review of the tenantRestore procedures, tenants.restore, the feature tenant_restore and the job staff.tenant_restore.run (done on Opus at high) | git log --oneline --grep '^TRST1S08' |

Deviations:
- The owner row of `staff.roles` does not hold `tenants.restore`: `packages/db/migrations` is protected for this step and docs/HOWTO.md "Add a staff permission" says the owner holds a new name with no migration (the gate and `staffRoles.list` give `owner` every name). Three cases of `packages/db/test/platform/staff-roles.test.ts` and one of `tools/seed/platform.test.ts` compared the row with all of `STAFF_PERMISSIONS` (true only until a name was added after migration 1201); corrected to compare with `STAFF_PERMISSIONS` without the owner-only names added since (`OWNER_BY_DEFINITION = ['tenants.restore']`), still exact. Recorded in docs/DECISIONS.md. If the owner wants the informative row whole, a later step with migrations allowed adds a 38xx migration like 1201 and empties `OWNER_BY_DEFINITION`.
- Lists that must name every staff procedure or feature key were extended (their own comments ask for it): `coverage.test.ts` (refused permissions of support + `tenants.restore`), `gate/gate.test.ts` (procedures with a handler), `overrides/no-record-data.test.ts` (inputs of the five procedures, each refused before a run is written), `packages/api-contract/test/contract.test.ts` (feature keys), `packages/api-contract-admin/test/contract.test.ts` (groups, plus three cases for the new group).
- The test plans of `packages/server/src/testing.ts` (`TENANT_FEATURES`) and `packages/server/test/billing/support.ts` leave `tenant_restore` out, as every key added later (otherwise plan `standard` of the test database got the key and the seed tests failed).
- Engine change outside "Owns" (wiring): `failRun`, `claimRun`, `AdvanceOptions.signal` in `packages/server-admin/src/restore/engine.ts`; the job needs to end a run `failed` `feature_off` and to pass `ctx.signal`.
- A test seam `setRestoreRuntime({ source })` in `jobs/tenant-restore.ts` gives the procedures and the job the fake source of a test's tag (default `restoreSource()` from `RESTORE_SOURCE`).
- The job uses the outbox event id as its lease owner, so its continuation keeps the lease; it leaves a `needs_command` run to the command, and with the feature off a real run past its swap stays in its phase (only runs that changed nothing live end `failed`).
- The `tenants.delete` cases are in `procedures.test.ts` (as the brief's test list says), not added to `export-delete`.
- `list` without `tenantId`: only runs of tenants whose feature is on now (docs/DECISIONS.md).

Skipped: none (no live check in this step).

Search (rule 14): not applicable, platform-specific code only (staff procedures, permissions, job wiring); nothing copied.

UI deferred (rule 16): no screen built; the restore screen of the spec's "Screens for later" is written by TRST1S13 for `autobuild/UI_DEFERRED.md` (procedures it calls: `tenantRestore.preview`, `.start`, `.cancel`, `.get`, `.list`, `overrides.setFeature`).
