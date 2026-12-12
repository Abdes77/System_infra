# TRST1S08 · Staff API, permission tenants.restore, feature tenant_restore and the staff job

## Outcome

Staff with the `owner` role can preview, start, cancel and follow a restore through the staff
API, and a staff job runs it in slices; nothing works for a tenant until staff switch its
feature `tenant_restore` on with `overrides.setFeature`, so a restore always takes two deliberate
steps (design 2.13, 2.14, 4.1, 4.6).

- Contract (`packages/api-contract-admin/src/contract.ts`): router `tenantRestore` with
  `preview`, `start`, `cancel` (`adminProcedure('tenants.restore')`), `get`, `list`
  (`adminProcedure('tenants.read')`), inputs and outputs exactly as design 4.1 (`at` an ISO 8601
  string with `Z` or an offset; `list` limit at most 100 with a cursor). `tenants.restore` added
  to `STAFF_PERMISSIONS` (`roles.ts`; `owner` holds it by definition, `support` does not), with
  its label and description in the catalog (`admin` namespace, `permissions`, every locale), as
  `docs/HOWTO.md` "Add a staff permission" says.
- Handlers in `packages/server-admin/src/procedures/tenant-restore.ts`, listed in
  `procedures/index.ts`; `tenantRestore.get` and `.list` added to `READ_ONLY_PROCEDURES`
  (`audit.ts`); the others audited by the app as every staff change. `RestoreError` maps to the
  existing shapes: `VALIDATION` with `data.issues[{ path, code }]` (as `tenantsDelete`),
  `CONFLICT` with `data.reason` (as `jobs.ts`), `FORBIDDEN` with `data.reason: 'feature_off'`,
  `NOT_FOUND`. No procedure returns record data or a URL; `get` returns the report (counts and ids).
- Feature: `{ key: 'tenant_restore', description }` in `FEATURES`
  (`packages/config/src/features.ts`; starts off, no plan gets it). One helper
  `assertRestoreFeature(tenantId)` in `packages/server-admin/src/restore/feature.ts` (the tenant's
  features from `platformApi('admin').tenant_runtime`, as `readOverrides` reads them) throws
  `FORBIDDEN feature_off`; `preview`, `start`, `cancel`, `get` (by the run's tenant) and `list`
  with a `tenantId` call it, and so do the job and (TRST1S09) the command. Write in
  `docs/DECISIONS.md` how `list` without a `tenantId` behaves.
- `preview` calls `requestRun` with the job event in the same tenant change
  (`jobEvent('staff.tenant_restore.run', { runId })` of `@erp/jobs`, as the admin role);
  `start` likewise for the real run (the subdomain, the two options); `cancel` calls `cancelRun`.
- The job `staff.tenant_restore.run` in `packages/server-admin/src/jobs/tenant-restore.ts`,
  listed in `registerStaffJobs()`: `defineJob({ name, queue: 'staff', feature: 'tenant_restore',
  handler })`, payload `{ runId }`. It reads the run only with `id = runId and tenant_id =
  ctx.tenantId`; a run of another tenant is never read or changed and the job fails with
  `wrong_tenant`; feature off: the run ends `failed` `feature_off`. Otherwise it calls
  `advanceRun` with a 20-second budget and `ctx.signal`, and answers `{ again: { afterSeconds: 1 } }`
  until the run is `done`, `failed`, `cancelled` or `needs_command`.
- The job's isolation entry, needed now or `packages/server/test/isolation/jobs.test.ts` (in
  `pnpm verify`) fails: `packages/server/test/isolation-jobs/tenant-restore.ts` (see its
  `README.md`). A run row and a capture must exist before the events are written, so add an
  optional `setup?(ids): Promise<void>` to `JobEntry` in
  `packages/server/test/isolation-jobs/types.ts`, called by `packages/server/test/isolation/jobs.test.ts`
  before `events` (nothing else in those two files changes). The entry: A's event naming A's run
  (a dry run on a capture) runs it; the same event naming B's and C's runs ends without touching
  them; `produced` returns the run rows of B and C (unchanged). TRST1S10 adds more.
- `tenants.delete` (`delete.ts`): refuses `CONFLICT` `restore_open` while the tenant has a run
  not `done`, `failed` or `cancelled`; `deleteTenant`'s platform transaction deletes the
  tenant's run rows before `platform.tenants`. (The export skip was made in TRST1S01/TRST1S02.)
- The staff permission matrix `packages/server-admin/test/staff-roles/matrix.test.ts`,
  `packages/server-admin/test/coverage.test.ts` and `packages/server/test/isolation/staff.test.ts`
  walk the contract and cover the five procedures by themselves (owner allowed, `support` refused
  `preview`/`start`/`cancel`, a tenant session refused all); make them pass, never edit their
  rules. (`pnpm kpi:k2` measures the record-store matrices only; the staff matrix is the
  `staff-roles` suite of the acceptance run.)

Tests in `packages/server-admin/test/restore/procedures.test.ts` (through `staffApp` /
`adminTestApp` of `src/testing.ts`, tenants and captures from `support.ts`; within 60 seconds): preview then the job run to `done` then start then the job
to `done`; every error code of design 4.1 once (`invalid_id`, `invalid_time`, `at_in_future`,
`at_too_old`, `reason_length`, `source_unavailable`, `preview_required`, `preview_expired`,
`subdomain_mismatch`, `access_review_required`, `not_cancellable`, `feature_off`, `run_open`,
`NOT_FOUND`); `support` may `get` and `list`, not the rest; the staff audit rows of preview,
start and cancel and none for `get`/`list`; a swap over the worker's limit leaves
`needs_command`; the job with a payload naming another tenant's run fails `wrong_tenant` and that
run is unchanged; `tenants.delete` refuses `restore_open` and deletes run rows of a closed tenant.

## Read

- `docs/design/part-38.md` sections 2.13, 2.14, 4.1, 4.4, 4.6, 5 (permission matrix)
- `packages/api-contract-admin/src/contract.ts` lines 100-140, `roles.ts`, `meta.ts`
- `packages/server-admin/src/procedures/delete.ts`, `export.ts` lines 95-160, `jobs.ts` lines 340-390,
  `overrides.ts` lines 30-130, `index.ts`; `packages/server-admin/src/audit.ts` lines 1-60;
  `packages/server-admin/src/jobs/index.ts`
- `docs/HOWTO.md` "Add a job" (steps 1, 2, 5), "Add a staff permission", "Add a feature key";
  `packages/server/test/isolation-jobs/README.md`, `staff-access.ts`
- `packages/server-admin/src/restore/engine.ts` (TRST1S05a), `packages/server-admin/test/restore/support.ts`

## Owns

- `packages/api-contract-admin/src/contract.ts`, `roles.ts`; `packages/i18n/locales/en.json` and
  `ar-XB.json` (the permission's label and description beside `credits.manage`; the test language
  as `pnpm i18n:test-language` makes it)
- `packages/server-admin/src/procedures/tenant-restore.ts`, `procedures/index.ts`, `audit.ts`,
  `delete.ts`, `export.ts`, `jobs/index.ts`, `jobs/tenant-restore.ts`, `restore/feature.ts`
- `packages/config/src/features.ts` (one entry)
- `packages/server-admin/test/restore/procedures.test.ts`,
  `packages/server/test/isolation-jobs/tenant-restore.ts`; `packages/server/test/isolation-jobs/types.ts`
  and `packages/server/test/isolation/jobs.test.ts` (the optional `setup` only); tests of
  `export-delete` (added cases)

## Do not change

- The test files of TRST1S01 to TRST1S07 (`support.ts` included); frozen files; migrations; `tools/kpi`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server-admin/test/restore/procedures.test.ts packages/server-admin/test/staff-roles/matrix.test.ts packages/server-admin/test/coverage.test.ts packages/server-admin/test/export-delete packages/api-contract-admin` passes
- `pnpm test packages/server/test/isolation/staff.test.ts packages/server/test/isolation/jobs.test.ts` passes, with a passing case `tenant job staff.tenant_restore.run: ...`
- `pnpm check` passes (`feature-keys`, `staff-jobs`, `literal-text` included)
- after the tests no `erp_rstcap_...` or `erp_rstrun_...` database is left; the report has the
  `Fable owed:` line below

## Review (independent) and the Fable line

This step changes staff permissions and adds a path that replaces a tenant
(`docs/REQUIREMENTS.md` section 12). Its review runs on opus at high by an agent that did not see
the work (Fable is not used, owner 9 December 2026); it checks the permission and feature check
on every procedure and on the job, and that the job never reads another tenant's run. After the
review the orchestrator adds to `autobuild/FABLE_OWED.md` the line
`| TRST1 | TRST1S08 | second look at the independent permissions review of the tenantRestore procedures, tenants.restore, the feature tenant_restore and the job staff.tenant_restore.run (done on Opus at high) | git log --oneline --grep '^TRST1S08' |`.
The builder copies that line into its report under `Fable owed:`.

## Out of scope

- Any screen (builder rule 16): the screen of the spec's "Screens for later" is written by
  TRST1S13 for `autobuild/UI_DEFERRED.md`; no browser test. The command (TRST1S09).
