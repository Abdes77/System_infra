# TS9AS05 · Isolation cases of the reporting copy (K1)

## Outcome

Every way the reporting copy could let one tenant reach another's rows, write, or keep a tenant on
a pooled connection has a K1 case that runs in `pnpm kpi:k1` and passes (`autobuild/SPEC.md` Q32.5;
design part 32, 5.1). Where a case finds a leak, the code is fixed (in the files of TS9AS01 to
TS9AS03) with the case as its proof; a case is never weakened to pass. The step's review is the
independent review of `docs/REQUIREMENTS.md` section 12, by an agent that did not see the work.

## The cases

One new file, `packages/server/test/isolation/reporting-copy.test.ts`, case titles starting
`TS9A case <n>:` (like `T02B attack <n>:` of `record-storage.test.ts`), because `pnpm kpi:k1` runs
only `packages/server/test/isolation` and the spec wants the new cases inside K1. The cases that
need only `@erp/db` live there too (they import `@erp/db` and `@erp/db/testing`, as
`record-storage.test.ts` does); write the DECISIONS line
`TS9AS05: the K1 cases of the reporting copy, those of @erp/db included, are in packages/server/test/isolation/reporting-copy.test.ts so that pnpm kpi:k1 runs them; packages/db/test/security gets none`,
and the owner's copy rule (CLAUDE.md, Data) as applied:
`TS9AS05: the reporting copy is a physical copy of the tenant database keyed by tenant, type and record id like the database itself; every read of record data on it goes through the record store, which re-checks ids and read conditions against a snapshot at most REPORTING_MAX_LAG_SECONDS (300 s) old and removes hidden fields, while the policy and the roles are loaded from the database itself`.

Connection budget: run `pnpm test:split` once while sampling `select count(*) from pg_stat_activity`
every second (a `psql` loop as `postgres`, stopped afterwards) and append
`TS9AS05: peak connections during pnpm test:split: <n> of max_connections <m>`. Never raise
`max_connections`; if the peak comes within 10 of it, reduce the track's pools (one name per file,
`endReportingPools`) instead.

A leak found: add a finding to `docs/security/findings.json` and its lock (step `TS9AS05`, `closedBy`
this test file, the finding's id in the case title), then `node tools/checks/findings.mjs --report
--write` (it updates the security line of `docs/BUILD_REPORT.md`).
Stand-in: `reportingStandInEnv(databaseId, applicationName, fromDatabaseId, fromRole)` of
`@erp/db/testing` with `vi.stubEnv`, undone; one application name for the whole file (each name is a
pool of up to ten connections), `endReportingPools()` in `afterAll`; probe: `setReportingProbeForTests`,
cleared after each case. `tenantDbFor` is on no entry point (`exports.test.ts` forbids it): import it
from `../../../db/src/tenant-db.ts` as `config-conversion.test.ts` does. Never name a
`*_DATABASE_URL` variable in this file (the `db-access` check). Rows of tenant B are present in every
case, written through `commitChange` or the API, so "only A's rows" is a real test.

1. A reporting read of tenant A (role `client`, the copy usable) returns only A's rows of
   `tenant.records` (through `tableOf`'s table, whatever the layout) and of one other tenant table,
   with B's rows present. No tenant left: record `pg_backend_pid()` inside the read, then probe that
   same backend (`poolProbe(..., { copy: 'reporting' })` until it lands on that pid, or every open
   connection of the pool): `current_setting('app.tenant_id', true)` is empty; again after a
   `TransactionTimeoutError`, after `fn` throws and after the recovery-conflict rerun of TS9AS02.
2. `commitChange` with an option handle (role `client`, and role `admin`) rejects with
   `TypeError('the reporting copy is read-only')`; no audit row, no outbox row and no `jobs.due` row
   with the change's request id exist afterwards, on the database or through the copy.
3. `getTenantDb(A, 'admin', { copy: 'reporting' })` and the migrator (`tenantDbFor(A, 'migrator',
   undefined, { copy: 'reporting' })`) read the database itself: their reads see the main
   connection's `application_name`, `tx.source` is `'main'`, and no connection with the stand-in's
   application name was opened.
4. A reporting variable for a database id no tenant of the run uses (`reportingStandInEnv('zz',
   <name>, 'main')`, and under
   `pnpm test:split` the other database's id) is never opened for tenant A: no connection with its
   application name appears in `pg_stat_activity`; a tenant whose database has no variable reads
   the database itself.
5. The fallback: with the probe saying `lag`, `error` and `not_configured`, a reporting read of A
   returns exactly the rows of the same read without the option, with the same tenant, and
   `tx.source` `'main'`.
6. `records.exportCsv` through the copy, for a member of A whose role hides a field and has a read
   condition, equals the same export with no reporting variable (`csv`, `rows`, `truncated`): the
   hidden field's column is absent, only readable rows are there, no row of B; and tenant A's call
   naming B's type is refused as without the copy. Use the API helpers of this folder (`world.ts`,
   `api.ts`) and of `packages/server/src/testing.ts`.
7. A copy URL that is not `erp_client` on the tenant's own database (a stand-in built with
   `fromRole: 'admin'`, and under `pnpm test:split` one built from the other database) is refused by
   `reportingState` (`reason: 'error'`, one `reporting.fallback` line) and A's read runs on the
   database itself with only A's rows.

`docs/THREAT_MODEL.md`: add one row to the boundary table that holds the TRST1 rows (columns
Boundary, Threat, Control, Proof): `Reporting copy (track TS9A)`, the threats of the cases above,
the controls (one prologue, role `client` only, per-database variable, read-only handle, the record
store with the caller's policy, the identity check of the copy's URL (role-safety check, user, database,
system identifier)); the threat also names that the store re-checks ids and conditions against a copy
up to 300 s old while policy and roles come from the database itself; proof `packages/server/test/isolation/reporting-copy.test.ts` and
`packages/db/test/reporting.test.ts`. `node tools/checks/findings.mjs --schema` checks the proof
paths exist.

## What main already has: reuse it (a duplicate of existing code is a MUST finding for the reviewer)

The isolation folder's helpers (`world.ts`, `api.ts`, `faults.ts`, `registry.ts`), `inTenant`,
`countOrCode` of `packages/db/test/contract/support.ts`, `superuserQuery` of
`packages/db/test/superuser.ts`, `createTestTenant`, `purgeTenant`, `tenantDatabases`,
`reportingStandInEnv`, `setReportingProbeForTests`. No new test helper unless none of these fits;
then put it in this file.

## Review

The independent review of section 12, opus at high, by an agent that did not see the work; it also
confirms that no read on the copy returns record data that skipped the record store. The Fable second
look is owed (`autobuild/FABLE_OWED.md`).

## Read

- `autobuild/SPEC.md` Q32.5; `docs/design/part-32.md` 5.1
- `packages/server/test/isolation/record-storage.test.ts` lines 1-110 (structure, helpers, mocks)
- `packages/server/test/isolation/world.ts`, `api.ts` (exports only)
- `packages/db/test/reporting.test.ts` (TS9AS01, TS9AS02), `packages/server/test/csv/csv-reporting.test.ts` (TS9AS03)
- `docs/THREAT_MODEL.md` lines 205-222 (the table and the TRST1 rows)

## Owns

- `packages/server/test/isolation/reporting-copy.test.ts` (new)
- `docs/THREAT_MODEL.md` (one added row), `docs/DECISIONS.md` (lines at its end)
- Only for a leak found: `docs/security/findings.json`, `docs/security/findings.lock.json`, the
  security line of `docs/BUILD_REPORT.md` (by `findings.mjs --report --write`)
- Fixes, only where a case shows a leak: `packages/db/src/{tenant-db,reporting,env,testing}.ts`,
  `packages/server/src/procedures/csv.ts`, each with the case that proves it

## Do not change

Frozen files; other isolation test files and `registry.ts`/`world.ts` (add nothing that changes
other files' cases); `tools/kpi`, `vitest.config.ts`, `tools/accept`, `e2e`. Never weaken a case or
skip one; never raise a limit.

## Done when

- `pnpm verify` exits 0 within 1000 s (if near the limit, first
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`).
- `pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts` passes: seven cases
  `TS9A case 1:` to `TS9A case 7:`.
- `ERP_TEST_ENV=split pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts`
  passes (two tenant databases).
- `pnpm kpi:k1 --gate` exits 0 (0 leaks, every tenant table, procedure and job covered) and
  `pnpm kpi:k2 --gate` exits 0 (100 %).
- `node tools/checks/findings.mjs --schema` exits 0 with the new row; `--closed TS9AS05` exits 0.
- The DECISIONS lines above (with the measured peak) are there; still one `.begin(` in
  `tenant-db.ts` and no new file setting `app.tenant_id` (the plan's checks).

## Out of scope

New features; documents other than THREAT_MODEL (TS9AS09); the standby suite (TS9AS04).
