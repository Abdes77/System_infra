# TS6DS03a · Copy transactions, replica mode, and the comparison of two databases

Group 1 (before the merge of `main`): this step needs nothing of tracks TS6A or T11F.

## Outcome

The rules every statement of a move obeys are in one file, `packages/db/src/copy/session.ts`, so the rest of the
engine cannot break them (Q30.52, design 2.19); and the engine can say why a pair of databases may not be used
for a move.

**Transactions.** The engine works on connections it is given, never opens one:

```ts
export interface CopySide { readonly databaseId: string; readonly lanes: readonly SqlRunner[] }
export function readTenant<T>(lane: SqlRunner, tenantId: string, fn: (tx: SqlRunner) => Promise<T>): Promise<T>;
export function writeTenant<T>(lane: SqlRunner, tenantId: string, fn: (tx: SqlRunner) => Promise<T>): Promise<T>;
```

A lane is one dedicated connection of `erp_migrator` (`SqlRunner` of `contract.ts`, as `withConn` gives one).
Both functions send `begin` (the reading one `begin read only`), then set, all local to the transaction,
`app.tenant_id` to the moving tenant and `TimeZone = 'UTC'`, `DateStyle = 'ISO'`, `IntervalStyle = 'postgres'`,
`extra_float_digits = 3`; commit, or roll back on any throw and rethrow the first error. Only `writeTenant` also
sets `session_replication_role = replica`. The tenant id must be a UUID (`TypeError` before anything is sent).
Two calls on one lane at once are refused. Row-level security stays on in replica mode, so a row of another
tenant is refused with `42501`: the test proves it. The connections are opened by TS6DS07a, from the registry of
TS6A.

**The grant.** `pnpm db:setup` (`tools/db/setup.mjs`) runs `grant set on parameter session_replication_role to
erp_migrator`; `tools/db/ensure.mjs` runs `db:setup` when the role lacks it (`has_parameter_privilege`), so an
existing local cluster and CI get it. The same two files grant `pg_read_all_stats` to `erp_migrator` and check
it (`pg_has_role`): without it `pg_stat_activity` hides what other roles do, and the throttle of TS6DS04 would
never see a busy neighbour. Put that test in `ensure.mjs`, not in `lib.mjs`.

**The comparison.** `packages/db/src/copy/preflight.ts`: `databaseRefusals(source, target, tenantId, { resuming
}): Promise<Refusal[]>` with `Refusal = { code, message, detail? }`, every refusal found, not the first.
Messages name tables, codes and database ids, never a value of a row:

| Code | When |
| --- | --- |
| `replica_refused` | either side refuses `set local session_replication_role = replica`; the message is the text of `docs/design/part-30.md` section 8, row "Replica mode for the migrator" |
| `stats_refused` | the engine's role is not a member of `pg_read_all_stats` on the source |
| `version_differs` | the PostgreSQL major versions differ |
| `migrations_differ` | the applied rows of kind `tenant` in `meta.schema_migrations` (name and checksum) differ |
| `policy_missing` | `comparePolicies` answers a message on either side |
| `columns_differ` | a copied table has a column on one side only, or with another type (order does not matter) |
| `whole_too_large` | a `whole` table holds more than `WHOLE_MAX_ROWS` rows of the tenant |
| `storage_copying` | the tenant's `tenant.storage_state` row `records` is `copying`, or `tenant.records_copy_dirty` or `tenant.restore_stage` holds a row of it |
| `storage_default_differs` | the tenant has no own `storage_state` row and `storage.defaults` differs: its record layout would change by the move |
| `logs_flag_differs` | `lifecycle.settings` `logs` differs |
| `target_not_empty` | the target holds a row of the tenant in a copied table and `resuming` is false |

The checks that need the registry (own database id, state, online steps, open operations) come with TS6DS07a,
which calls this function.

## Read

- `docs/design/part-30.md` 2.19, 5.4 cases 1 and 2, section 8 row "Replica mode for the migrator"
- `packages/db/src/copy/policies.ts` (TS6DS02)
- `packages/db/src/testing.ts`: `withConn`; `packages/db/src/migrate.ts`: `connect`, `quoteIdent`,
  `ensureMetaTables`
- `packages/db/test/dated/scratch.ts` (`scratchDatabases`, `createMigrated`), `packages/db/test/tenant-rows.ts`
  (top 40 lines)
- `packages/db/test/write-path/exports.test.ts`, the case "opens a transaction only in tenant-db.ts …"
- `tools/db/setup.mjs`, `tools/db/ensure.mjs`

## Owns

- `packages/db/src/copy/session.ts`, `packages/db/src/copy/preflight.ts`
- `packages/db/test/copy/kit.ts`: `copyPair()`: two scratch databases of one test file from the run's template
  (`scratchDatabases('erp_ts6d_…_')`, `createMigrated`), each as a `CopySide` with four lanes;
  `seedEveryTable(lane, tenantId)`: one or more rows per copied table from `tenantRows`
- `packages/db/test/copy/session.test.ts`, `packages/db/test/copy/preflight.test.ts`
- `tools/db/setup.mjs`, `tools/db/ensure.mjs`

## Interfaces

- Consumes `MOVE_POLICIES`, `catalogTables`, `comparePolicies` of TS6DS02.
- Provides `CopySide`, `readTenant`, `writeTenant`, `databaseRefusals`, `Refusal` and the test kit to TS6DS04 to
  TS6DS07a and TS6DS08a.

## Done when

- `pnpm db:setup` twice, then `node tools/db/ensure.mjs`, exit 0 and `erp_migrator` holds `SET` on the parameter
  and `pg_read_all_stats`; `erp_client`, `erp_admin` and `erp_dispatch` hold neither (a test)
- `pnpm test packages/db/test/copy` passes: the settings inside both kinds of transaction and none left after
  them; a write in `readTenant` refused; a trigger and a foreign key that do not fire in `writeTenant`; a forged
  row of tenant B in a write for A refused with `42501` and nothing written; each refusal code of the table with
  one planted cause and none without. Roles and grants belong to the whole cluster: no test revokes or changes
  one. `replica_refused` and `stats_refused` are planted with a lane opened as `erp_admin`, `version_differs`
  with a stand-in `SqlRunner`
- `packages/db/test/write-path/exports.test.ts` passes unchanged (these files open no connection)
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The lines of `docs/HUMAN_TODO.md` for the two grants on hosted databases (TS6DS16; put them in the report
  under `HUMAN_TODO:`).
- Opening connections, the registry, the platform database (TS6DS07a); copying (TS6DS04).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s
  (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests
  fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- **Files the unmerged tracks change** are not touched, by the builder or the reviewer (the gate compares them):
  `package.json`, `pnpm-lock.yaml`, `.env.example`,
  `packages/db/src/{index,contract,env,migrate,platform-api,tenant-db,testing,dated-parts,logs,storage}.ts`,
  `packages/db/package.json`, `packages/db/migrations/**`, `packages/db/test/write-path/exports.test.ts`,
  `packages/db/test/client-role.extras.json`, `tools/db/lib.mjs`, `tools/db/global-setup.mjs`,
  `tools/contract-frozen.json`, `docs/**`, `packages/i18n/locales/**`. Do not copy or imitate code of those
  tracks. A decision goes into your report as a line starting `DECISIONS:` (not into `docs/DECISIONS.md`,
  whatever the general rules say: TS6DS01a writes them there).
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.

## For the reviewer

This file is what keeps a move inside one tenant. Read every statement: the tenant is set before any other
statement, replica mode only in `writeTenant`, no value concatenated into SQL, and no path that leaves a lane
inside a transaction. The Fable reviews of TS6DS07b and TS6DS14 read it again.
