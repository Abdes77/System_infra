STATUS: DONE

# TS9AS01: the reporting option of getTenantDb in @erp/db

## Done when

- `pnpm verify` exits 0 within 1000 s. I ran `time pnpm verify` and got `EXIT 0` in `real 14m35.971s` (876 s). The run had `Test Files 941 passed | 17 skipped (958)` and `Tests 33795 passed | 30 skipped (33825)`. Because 876 s is close to the limit, I then ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, which printed `deleted 46, failed 0, left 0 closed tenants past the cutoff`. The next run should be faster.
- `pnpm test packages/db/test/reporting.test.ts` gave `Test Files 1 passed (1)` and `Tests 12 passed (12)`. The same file under `pnpm test:split` also gave 12 passed. The cases:
  - client reads are routed to the stand-in and show `application_name` = `erp_reporting_ts9as01`;
  - without the option nothing changes: no `source` or `asOf`, and the handle keys are `read` and `tenantId`;
  - `admin` and `migrator` with the option read the database itself; the probe is called 0 times and `pg_stat_activity` shows no connection under the file's name;
  - `source` and `asOf` are set on every read made with the option;
  - not configured;
  - the probe results usable, lag, error, a throwing probe, and a probe slower than 2 s each pick the right pool;
  - a stand-in built from the `admin` URL, and one naming another database, are refused with `reason: 'error'` and the read falls back to the database itself;
  - `statement_timeout` on the copy is `30s` by default, `1234ms` from the variable, and capped at `7s` by the deadline;
  - a short `TENANT_TX_LIMIT_MS` ends a copy read with `TransactionTimeoutError`;
  - `tx.storage` is read on the copy;
  - no tenant is left on the copy's backend (found by its pid among every open connection of the pool) after a normal read, after a timeout, and after `fn` throws;
  - `reportingStandInEnv('zz', name, main)` opens no connection;
  - `commitChange` (as client and as admin, and for a tenant with no platform row) and `markEventDone` reject with `TypeError('the reporting copy is read-only')`, and audit and outbox counts are 0.
- `pnpm test:contract packages/db/test/contract` gave `Test Files 7 passed (7)` and `Tests 1501 passed (1501)`. `pnpm test packages/db` gave `Test Files 74 passed (74)` and `Tests 2432 passed (2432)`.
- `grep -n "\.begin(" packages/db/src/tenant-db.ts` finds one line (329). No new file sets `app.tenant_id`: reporting.ts sets no tenant, and a reporting read runs the same `inTenantTransaction`. The only existing test changed is `exports.test.ts`, where `reportingState` was added to `ENTRY_FUNCTIONS` with a TS9AS01 comment as the brief asks. The opener list there is unchanged: reporting.ts runs its statements through `reportingStatement` in tenant-db.ts. `tenant-context.test.ts` was not changed.
- tenancy.md §4.1 has the design sentence from section 6, row TS9A, word for word. §9 has the four rows (From: TS9AS01). `pnpm contract:record` produced the record line, which I appended to `docs/DECISIONS.md` with clause `§4.1 (one sentence added); §9 (rows added)` and review `autobuild/reports/TS9AS01.review.md`. `node tools/checks/frozen.mjs` prints `frozen ok: 52 frozen files match the manifest`. The four required DECISIONS lines are there, plus two lines on my own choices.
- Other checks: `env-example ok` and `db-access ok`. `.env.example` has `REPORTING_TENANT_DATABASE_URL=`, `REPORTING_MAX_LAG_SECONDS=`, `REPORTING_STATEMENT_TIMEOUT_MS=` and a comment line for `REPORTING_TENANT_DATABASE_URL_<ID>`. Each comment starts with "client and the workers".

## For the independent reviewer (opus, high)

Please list each changed frozen file by its full path in `autobuild/reports/TS9AS01.review.md`. One frozen file changed: `/home/user/System_infra/docs/contracts/tenancy.md` (§4.1 and §9), with its manifest `tools/contract-frozen.json`.

Things to look at:
- The pool choice in `routeOf` in `packages/db/src/tenant-db.ts`. Only the variable of the tenant's own database id is read. A role other than `client` never calls `reportingRoute`.
- A reporting read is the same `inTenantTransaction` with a `TxRoute` (pool, statement limit, source and asOf) passed in.
- `runWriteTransaction` refuses before the `contexts` lookup has any effect: no platform lookup and no statement.
- The identity proof in `packages/db/src/reporting.ts`: `unsafeReason(url, 'client')`, `current_user` and `current_database()` equal to the primary's `erp_client` pool, and `system_identifier` compared when readable. The probe seam cannot skip this proof.

The spec's Fable look is still owed (FABLE_OWED.md).

## Deviations

- The test probe replaces only the lag measurement. The copy's identity is still proven first, so a forced "usable" result cannot send a read to an unproven URL (DECISIONS line). With no variable, the result is `not_configured` and the probe is not consulted.
- reporting.ts runs its probe statements through a new internal `reportingStatement` in tenant-db.ts, and the test seam uses `reportingPool`. Both are internal and not exported from any entry point. This keeps the pool calls in tenant-db.ts so the opener list of `exports.test.ts` stays unchanged. reporting.ts and tenant-db.ts import each other; that is safe because neither uses the other at load time.
- `statementTimeoutMs` is generalised through a shared parser, `positiveIntegerOr` in env.ts. It is also used for `REPORTING_STATEMENT_TIMEOUT_MS` and `REPORTING_MAX_LAG_SECONDS`.
- The identity check is kept for the process once it gives an answer, yes or no. A check that fails with an error or a timeout is not kept, so a copy that was down is tried again.
- `endReportingPools` removes the pools from the shared pool map and ends them. A later read opens a new pool.
- In the "another database" test case, the other database is a further tenant database of the run when there is one (split). Otherwise it is the stand-in URL with its path changed to `/postgres` at run time. That URL is never committed, and either connection fails the identity check.
- The "zz" case keeps the file's single application name: it first ends the reporting pools, waits until `pg_stat_activity` shows no connection under that name, and then checks that the read opened none.

## Skipped

None. The real-standby check belongs to S04.

## Searched / reused (rules 14, 15)

No search was needed: this step is platform-specific (tenant isolation, pools), not a generic standard. I reused the existing `inTenantTransaction`, `poolOfUrl`, `databaseIdOf`, `tenantPool`, `urlsNamed`, `poolProbe` and `unsafeReason` (now exported internally only). Nothing was copied, so there are no THIRD_PARTY rows.

## UI deferred

None: this step has no screen.
