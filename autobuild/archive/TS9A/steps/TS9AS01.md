# TS9AS01 · The reporting option of `getTenantDb` in `@erp/db`

## Outcome

`getTenantDb(tenantId, role?, { copy: 'reporting' })` gives a handle whose reads run on a read-only copy of
the tenant's database when one is configured, usable and proven to be that database seen as `erp_client`,
else on the database itself; each read says where it ran (`tx.source`) and up to when its data reaches
(`tx.asOf`); the handle never writes. Without the option nothing changes for any caller (every existing test
passes unchanged). This changes the way into tenant data (design part 32, 2.13, 5.1): its reviewer is an
independent agent (opus, high) that did not see the work; the spec's Fable look is owed (FABLE_OWED.md).

## Read

`autobuild/SPEC.md` Q32.1, Q32.2, Q32.4; `docs/design/part-32.md` 2.13, 2.15, 4.1, 5.1, 6 (row TS9A);
`packages/db/src/{tenant-db,env,index,role-safety,testing}.ts`, `contract.ts` lines 1-50; `exports.test.ts` (entry
and opener lists); `vi.stubEnv` in `packages/db/test/security/F-10-statement-timeout.test.ts`; tenancy.md §4.1,
§9; `docs/HOWTO.md` "How to change a frozen contract"; head of `tools/checks/{env-example,db-access}.mjs`.

## What main already has: reuse it (a duplicate of existing code is a MUST finding for the reviewer)

- `inTenantTransaction`, the one prologue (tenant, statement timeout, T02A deadline and backstop, T02B storage
  state; TS6A's additions too if merged when you start, not today): a reporting read runs this very function
  with another pool and statement limit passed in; never a second copy, never a second `.begin(`.
- `poolOfUrl` (the copy's pool is `poolOfUrl(<copy url>)`), `databaseIdOf`, `statementTimeoutMs()` (generalise
  it), `urlsNamed` of `env.ts`, `poolProbe` of `testing.ts` (extended, below). `snapshot.ts` has its own
  `erp_admin` prologue without the deadline: do not reuse or change it.
- `unsafeReason` of `role-safety.ts` (superuser, BYPASSRLS, owner of a tenant table, platform privilege): export
  it internally (not from `index.ts`) and call it for the copy's URL as `client`; no second copy of its query.

Append at the end of `docs/DECISIONS.md`:
`TS9AS01: reuse existing inTenantTransaction and poolOfUrl instead of port (snapshotTenantDb not reused: its prologue is not the tenant prologue)`;
`TS9AS01: reuse existing urlsNamed of env.ts and poolProbe of testing.ts instead of port`;
`TS9AS01: reuse existing role-safety check instead of port`;
`TS9AS01: checked main for reporting, replica and standby code: none exists; the TS9M matcher, the TSET settings registry, jobs and the queue, the records split and the restore tooling are not used, because the copy adds no table, job, setting or feature key (design 2.16)`.

## Contract

```ts
// contract.ts (added members only)
export interface TenantDbOptions { copy?: 'reporting' }
// TenantReadTx gains: readonly source?: 'reporting' | 'main'; readonly asOf?: Date;
// env.ts
export function loadReportingUrls(env?: Env): Record<string, string>; // id (lower case) -> URL; 'main' from REPORTING_TENANT_DATABASE_URL
// reporting.ts (new)
export const REPORTING_MAX_LAG_SECONDS_DEFAULT = 300;
export const REPORTING_STATEMENT_TIMEOUT_MS_DEFAULT = 30_000;
export interface ReportingState { usable: boolean; lagSeconds: number | null; asOf: Date; reason?: 'not_configured' | 'lag' | 'error' }
export function reportingState(databaseId: string, env?: Env): Promise<ReportingState>; // never rejects
export type ReportingProbe = (databaseId: string) => ReportingState | Promise<ReportingState>;
export function setReportingProbeForTests(probe: ReportingProbe | null): void;
// tenant-db.ts
export function getTenantDb(tenantId: string, role?: DbRole, opts?: TenantDbOptions): TenantDb;
export function tenantDbFor(tenantId: string, role: DbRole, env?: Env, opts?: TenantDbOptions): TenantDb;
// testing.ts (@erp/db/testing)
export function poolProbe(databaseId: string, text: string, role?: DbRole, opts?: TenantDbOptions): Promise<Row[]>;
export function reportingStandInEnv(databaseId = 'main', applicationName = 'erp_reporting', fromDatabaseId = databaseId, fromRole: 'client' | 'admin' = 'client'): Record<string, string>;
export function endReportingPools(): Promise<void>; // ends every pool opened for a reporting URL
```

`index.ts` exports `reportingState`; `@erp/db/testing` also re-exports `setReportingProbeForTests`.
`reportingStandInEnv` sets the reporting variable of `databaseId` to the process's `fromRole` URL of database
`fromDatabaseId` plus `application_name`, built at run time (tests outside `packages/db` may not name
`*_DATABASE_URL`: `db-access` check; no test commits a URL). `poolProbe` with `{ copy: 'reporting' }` runs on the
reporting pool of that database. A test file uses one application name for the whole file (never one per case:
each name is a pool of up to ten connections) and calls `endReportingPools()` in `afterAll`.

## Behaviour

1. No option: handle, keys (`read`, `tenantId`), transactions as today; `tx` has no `source`/`asOf`.
2. Option and role `client`: each `read` asks `reportingState(<the tenant's database id>)`. Usable: the read runs
   in `inTenantTransaction` on the copy's pool with `statement_timeout` = `REPORTING_STATEMENT_TIMEOUT_MS`
   (positive integer at call time, else 30000; still capped by the deadline), `tx.source = 'reporting'`,
   `tx.asOf = state.asOf`. Else: the database itself, the normal statement timeout, `tx.source = 'main'`,
   `tx.asOf` = the time the transaction began.
3. Option and any other role (`admin`, `migrator`, any later one): the database itself, `source` `'main'`, `asOf`
   set; `reportingState` is not called and no reporting pool is opened.
4. `reportingState` (design 2.13): no variable for the id: `{ usable: false, lagSeconds: null, reason:
   'not_configured' }`. Else, first the identity of the copy, cached per URL for the process: `unsafeReason(url,
   'client')` is null, `current_user` equals the user of that database's `erp_client` URL, `current_database()`
   equals the primary's, and `system_identifier` of `pg_control_system()` equals the primary's where both are
   readable (skip it when not readable); anything else is `reason: 'error'`. Then on the database itself
   `select pg_current_wal_lsn()` (no tenant set) and on the copy `pg_is_in_recovery()`, `pg_last_wal_replay_lsn()`,
   `pg_last_xact_replay_timestamp()`: not in recovery: lag 0, `asOf` now; replay at or past the primary's
   position: lag 0, `asOf` = time of the check; else lag = now minus the replay timestamp, `asOf` = that
   timestamp (none: `usable: false, reason: 'lag'`). Lag above `REPORTING_MAX_LAG_SECONDS` (positive integer,
   else 300): `reason: 'lag'`. Any error, refused connection or a probe slower than 2 s: `reason: 'error'`,
   never a rejection. Cached 10 s per process per database id and URL; the probe sets no tenant; results,
   errors and logs never contain the URL. Setting or clearing the test probe empties the cache.
5. `runWriteTransaction` throws `TypeError('the reporting copy is read-only')` for an option handle, whatever its
   role, before anything else (the platform lookup included): no statement anywhere, no audit or outbox row.
6. A variable for a database id that the tenant does not use is never read into a pool.

## Tests: `packages/db/test/reporting.test.ts` (new)

One stand-in name for the file (`vi.stubEnv`, undone; `endReportingPools()` in `afterAll`); a read sees its pool
in `current_setting('application_name')`. Cases: routing for `client`; `admin` and `migrator` with the option
read the database itself; `source`/`asOf` on every option read, absent without it; not configured; each probe
result (usable, lag, error) picks the right pool; a stand-in built from the `admin` URL (`fromRole: 'admin'`)
and one naming another database is refused (`reason: 'error'`) and the read runs on the database itself;
`statement_timeout` on the copy; a short `TENANT_TX_LIMIT_MS` still ends a copy read with
`TransactionTimeoutError`; `tx.storage` read on the copy; no tenant left: record `pg_backend_pid()` inside the
reporting read, then probe that same backend (`poolProbe(..., { copy: 'reporting' })` until it lands on that pid,
or every open connection of the pool) for `current_setting('app.tenant_id', true)` empty, after a normal read,
after `TransactionTimeoutError` and after `fn` throws; `reportingStandInEnv('zz', <name>, 'main')` opens no
connection (`pg_stat_activity`); `commitChange` with an option handle rejects with that `TypeError` and leaves no
audit or outbox row.

## Frozen contract

Add the sentence of design section 6, row TS9A, word for word to tenancy.md §4.1, and to §9 one row each for
`reportingStandInEnv`, `setReportingProbeForTests`, `endReportingPools` and the `opts` of `poolProbe` (From:
TS9AS01). Run `pnpm contract:record`; fill `clause` (`§4.1 (one sentence added); §9 (rows added)`), `reason`,
`review` (`autobuild/reports/TS9AS01.review.md`); append the line to `docs/DECISIONS.md`. Only if
`tenant-context.test.ts` fails because of the new parameter, change it under the same record line. Ask the
reviewer (in your report) to list each changed frozen file by its full path. `exports.test.ts`: add
`reportingState` to `ENTRY_FUNCTIONS` with a comment naming TS9AS01; keep pool calls in `tenant-db.ts` and
`role-safety.ts` so the opener list stays (else add the file with a comment). `.env.example`:
`REPORTING_TENANT_DATABASE_URL=`, `REPORTING_MAX_LAG_SECONDS=`, `REPORTING_STATEMENT_TIMEOUT_MS=` (empty) and a
comment line for `REPORTING_TENANT_DATABASE_URL_<ID>`, each with a comment starting with the hosting project
needing it ("client and the workers"), like `TENANT_STATEMENT_TIMEOUT_MS`.

## Owns
`packages/db/src/{contract,env,tenant-db,index,testing,reporting,role-safety}.ts` (role-safety: the internal export
only), `packages/db/test/reporting.test.ts`, `exports.test.ts` (added entries), `tenant-context.test.ts` (only as
above), tenancy.md §4.1 and §9, `tools/contract-frozen.json` (by `pnpm contract:record`), `.env.example`,
`docs/DECISIONS.md` (lines at its end).

## Do not change
The plan's `protect` list. Never weaken or skip a test; never raise a limit (`max_connections` included).

## Done when
- `pnpm verify` exits 0 within 1000 s (near it: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` first).
- `pnpm test packages/db/test/reporting.test.ts` (every case above) and `pnpm test:contract packages/db/test/contract` pass.
- One `.begin(` in `tenant-db.ts`, no new file setting `app.tenant_id`, no other existing test changed (plan checks).
- tenancy.md §4.1 holds the sentence and §9 the rows, with their record line; the four DECISIONS lines are there.

## Out of scope
Log line, reruns, `db:reporting` (S02); CSV (S03); standby (S04); K1 (S05); docs (S09). No UI or migration.
