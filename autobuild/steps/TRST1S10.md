# TRST1S10 · Isolation hardening: the K1 cases of design section 5

## Outcome

The isolation suite (K1, `packages/server/test/isolation`) attacks every new way the restore
could reach another tenant, so a later change that opens one fails `pnpm kpi:k1 --gate`. Think
as an attacker: for each case, first try to make it leak, then pin the refusal.

- `packages/server/test/isolation/tenant-restore.test.ts`, cases titled `tenant restore: ...`,
  each with tenants A and B (and C where useful) holding marked rows, in every tenant database
  (`tenantDatabases()`):
  - `restore_stage_put` and `restore_swap` called for A with a row of B: `wrong_tenant`, nothing
    written anywhere; with `audit_log`, `outbox`, `jobs_done`, `staff_access`, `restore_stage`,
    a name outside schema `tenant` (`platform.tenants`, `jobs.due`, `pg_catalog.pg_class`) and
    quoted or composed trick names (`"records"`, `tenant.records`, `records;--`, `records x`):
    `invalid_table`; as `erp_client`: `42501`; `restore_stage_clear` for A never removes B's pages.
  - `restore_swap` for A leaves every row of B in every tenant table unchanged (primary key,
    `xmin`, `md5(row::text)`), also when A's stage was filled with rows that claim B's ids.
  - `snapshotTenantDb(A)` reads no row of B (the policy holds on the snapshot too), and its
    connection refuses writes.
  - the auth phase for A deletes no member, invitation or session of B, also for a user who
    belongs to both.
  - `restore_stage` is covered as every tenant table (the generated cases of `tables.test.ts`
    from its row factory; check they run and pass).
- The job `staff.tenant_restore.run` (rule of K1: its case `tenant job staff.tenant_restore.run:
  ...`): extend its entry in `packages/server/test/isolation-jobs/tenant-restore.ts` (TRST1S08)
  so the case proves the job runs only its own tenant's run: a payload naming a run of B or C
  fails `wrong_tenant` without reading it (B's and C's run rows keep their `xmin`), and nothing
  of B or C changes.
- Where an attack succeeds, fix the code (never the test) and say so in the report.

## Read

- `docs/design/part-38.md` section 5
- `packages/server/test/isolation/tables.test.ts` lines 1-60, `world.ts`, `faults.ts` (how the
  suite builds tenants and marks rows), `definer-temp-types.test.ts` (head)
- `packages/server/test/isolation-jobs/README.md`, `tenant-restore.ts`
- `packages/db/src/restore.ts`, `packages/db/src/snapshot.ts`,
  `packages/server-admin/src/auth/tenant-restore.ts`, `packages/server-admin/src/jobs/tenant-restore.ts`
- `tools/kpi/k1.mjs` lines 40-140 (what K1 counts)

## Owns

- `packages/server/test/isolation/tenant-restore.test.ts`,
  `packages/server/test/isolation-jobs/tenant-restore.ts`
- fixes in `packages/server-admin/src/restore/**`, `packages/server-admin/src/auth/tenant-restore.ts`,
  `packages/server-admin/src/jobs/tenant-restore.ts`, `packages/db/src/restore.ts`,
  `packages/db/src/snapshot.ts` (only where a case found a leak; a fix to an owner function needs
  a new migration of block 3810-3899 and is said in the report)

## Do not change

- `packages/db/test/restore/**`, `packages/db/test/tenant-tables.test.ts`,
  `packages/server-admin/test/restore/outside.test.ts`; frozen files; existing migrations;
  `tools/kpi` (the K1 rules).

## Interfaces

- Consumes: everything of TRST1S01 to TRST1S09.
- Provides: K1 cases that every later track runs.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/isolation/tenant-restore.test.ts packages/server/test/isolation/jobs.test.ts` passes
- `pnpm kpi:k1 --gate` exits 0, its detail says every tenant table (with `restore_stage`), every
  tenant procedure and every tenant job (with `staff.tenant_restore.run`) is covered
- `node tools/kpi/validate.mjs --pass K1` exits 0
- after the tests no `erp_rstcap_...` or `erp_rstrun_...` database is left

## Out of scope

- The whole-database comparison of KR1 and the rehearsal (TRST1S11).
