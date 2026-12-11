# TRST1S08 review

No changes needed.

## What was checked

Diff `e6c008b..4ebbf41`, read against the brief, design part 38 sections 2.13, 2.14, 4.1, 4.4, 4.6 and 5, and the surrounding code (`app.ts` audit flow, `audit.ts` audit scope, `staff-roles.ts` owner rule, `engine.ts` `requestRun`/`advanceRun`/`failRun`, `platform_api.tenant_runtime`).

- **Permissions.** `preview`, `start` and `cancel` are `adminProcedure('tenants.restore')`. `get` and `list` are `tenants.read`. `tenants.restore` is in `STAFF_PERMISSIONS` and `STAFF_ROLES.owner`, and not in `support`. The gate gives `owner` every name whatever its row holds (`staff-roles.ts` `knownPermissions`). So the owner row lacking `tenants.restore` follows docs/HOWTO.md "Add a staff permission" step 1 ("no migration"). The adjusted `staff-roles.test.ts` and `tools/seed/platform.test.ts` still compare exactly; only the one owner-by-definition name is left out, and that is recorded in DECISIONS. The staff matrix, coverage and `isolation/staff.test.ts` pass without edits to their rules.
- **Feature check on every path:**
  - `preview` checks the input tenant before `requestRun`.
  - `start` checks the dry run's tenant. A run id that names no run falls through to `preview_required`, which reveals nothing.
  - `cancel` and `get` check the run's tenant through `runOf`.
  - `list` checks the given tenant. Without a tenant it filters with `tenant_runtime(...).features ? 'tenant_restore'`; `features` is `jsonb`, so the `?` operator is valid.
  - The job checks the feature on every call.
  - Tests cover `feature_off` for all five procedures and for the job (the run ends `failed` `feature_off` with the tenant's `tenant.restore.failed` entry).
- **The job never reads another tenant's run.** It reads only `where id = $1 and tenant_id = ctx.tenantId`, and does so before any feature check, lease or engine call. A miss throws `wrong_tenant`. `advanceRun` and `failRun` are reached only after that match. `procedures.test.ts` and the isolation case `tenant job staff.tenant_restore.run` (both pass) show the other tenant's run row unchanged column by column. The payload `tenantId` is ignored.
- **Lease and slicing.** The lease owner is the event id, so an `again` continuation keeps its lease. It runs a 20 s budget plus `ctx.signal` (`outOfTime`). It stops on `done`, `failed`, `cancelled` and `needs_command`.
- **`failRun` (engine change outside "Owns", declared as wiring).** It ends only runs that changed nothing live: a dry run, a run before its swap, or one in `needs_command` after its rollback. A run past its swap is released, not failed. That is a sound reading of "feature off: failed", and DECISIONS records it.
- **Error mapping.** `VALIDATION` carries `issues[{path, code}]`, `CONFLICT` and `FORBIDDEN` carry `data.reason`, and `NOT_FOUND` has no data. Every code of design 4.1 is exercised once in the tests with its expected path.
- **Audit.** `preview`, `start` and `cancel` record one row through `context.audit.record`, with target `tenant:<id>` and detail `{ runId }`; the app's second write is a no-op (same id). `get` and `list` are in `READ_ONLY_PROCEDURES`, and tests assert they write no row. Support's refused calls write no row.
- **No record data or URL in answers.** `get` returns the counts-and-ids report; the test asserts no `postgres://`. `no-record-data.test.ts` lists the five procedures.
- **`list` details.** The cursor is strictly validated (base64url round trip, timestamp shape, UUID) and the limit is 1 to 100 by the contract. Ordering by `(created_at, id)` with a microsecond key is correct.
- **`tenants.delete`.**
  - It refuses `restore_open` while a run is not `done`, `failed` or `cancelled`.
  - `deleteTenant` deletes the run rows in its platform transaction before `platform.tenants`. Tests show both, and that another tenant's runs stay.
  - Note, low and not changed: the open-run check runs before `deleteTenant` and is not locked against a concurrent `preview` of the same closed tenant. `deleteTenant` still deletes every run row of the tenant, so nothing dangles. Closing that window would mean moving the check after the purge or adding a lock, which is beyond this step.
- **Isolation entry and harness.** The optional `setup` is the only change to `types.ts` and `jobs.test.ts` (one line each), as the brief allows.
- **Stubs and copied code.** No stubs or TODOs. Nothing was copied (rule 14 does not apply). No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed.

## Commands run

- `pnpm test packages/server-admin/test/restore/procedures.test.ts packages/server-admin/test/staff-roles/matrix.test.ts packages/server-admin/test/coverage.test.ts packages/server-admin/test/export-delete packages/api-contract-admin`: 6 files, 236 tests passed.
- `pnpm test packages/server/test/isolation/staff.test.ts packages/server/test/isolation/jobs.test.ts`: 2 files, 123 tests passed, including `tenant job staff.tenant_restore.run: runs for A while B and C hold marked rows; ...`.
- `pnpm check`: `check ok` (including `feature-keys`, `staff-jobs`, `literal-text`).
- `pnpm verify`: first run failed with three 5 s timeouts in TRST1S03/S05 test files (`source.test.ts`, `dry-run.test.ts`, which make template copies). A second `pnpm test` failed with one unrelated 5 s timeout (files F-14). Both are the known growth of the local `erp_test` database (222 MB; see TRST1S04's report and its docs/DECISIONS.md line). I reset it the same way TRST1S04 did: dropped `erp_test`, then `pnpm db:setup` and `pnpm db:migrate --target test`. This touched local test data only. After that, `pnpm verify` gave `verify: ok` (671 files passed, 15 skipped), exit 0.
- No `erp_rst...` database left (count 0).

## Fable owed

| TRST1 | TRST1S08 | second look at the independent permissions review of the tenantRestore procedures, tenants.restore, the feature tenant_restore and the job staff.tenant_restore.run (done on Opus at high) | git log --oneline --grep '^TRST1S08' |
