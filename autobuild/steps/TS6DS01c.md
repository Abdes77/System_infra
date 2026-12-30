# TS6DS01c · Generated tables move with their tenant

Group 2.

## Outcome

A very large record type can have a table of its own, `tenant.rt_m_<40 hex>` (track TS10A, design part 33). It
is made in one tenant's database by a generated migration, so it is not in the other database, and one such
table of any tenant makes the preflight of every other tenant fail (`policy_missing`). After this step (decided
in `docs/design/part-33.md` section 10 and `docs/BUILD_REPORT.md`, track TS10A): **a placed type is copied; a
type that is being copied or switched itself refuses the move.** Q30.51, Q30.52.

- **One policy by name.** `policyOf(name)` moves to `policies.ts` and replaces the copies in `bulk.ts`,
  `preflight.ts` and `plan.ts`. For a name of `GENERATED_TABLE_PATTERN` it answers `record` with
  `keys: [{ id: 'id', type: 'type_id' }]`. `comparePolicies` asks no entry for such a table, but a primary key and
  declared sequences as for every table.
- **Only the tenant's own.** A generated table belongs to one tenant: its name is `generatedTableName(tenant,
  type)`. The tenant's own are those of the type ids in its rows of `meta.generated_migrations`. The engine
  (`copiedTables`, `measureTenant`) and the preflight leave out every other generated table. If one of those
  holds a row of the tenant all the same, the preflight refuses (`policy_missing`): nothing is left behind in
  silence.
- **The target gets the tables first.** `packages/db/src/copy/generated.ts`: `replayGenerated({ from, to,
  tenantId, log })` with the migrator URLs of the two databases, around `replayGeneratedMigrations` of
  `packages/db/src/generated/replay.ts` (it takes `erp:migrate:meta` on both sides, checks the whole ledger, runs
  what is missing, and can be run again). No ledger row of the tenant in the source: nothing is opened. Its
  errors become one code, `generated_failed`, with the replay's own code as detail and never a URL. With
  `STANDBY_URLS` set and something to replay it refuses before anything runs: DDL must reach a standby first,
  which `tools/standby/migrate.mjs` does not do for generated migrations.
- **Preflight** (`databaseRefusals`): `type_move_running` when a placement of the tenant is `copying`,
  `switching` or `reverting`, or a column row is `filling`: the copy job writes rows no change-log row names. All
  other states are copied as they are. A table or column of the tenant only in the source is no refusal at the
  first run (the replay brings it), and `columns_differ` when resuming.
- **The hourly phase leaves a moving tenant alone.** `applyGeneratedMigrations` (items and parity) skips a tenant
  with a move from `copying` to `switching` (`movesInProgress` of `move-guard.ts`), read again under the
  database's `erp:migrate:<schema>` lock before each of its items: one line, `ddl_pending` stays, no failure. The
  runner sets `copying` before it replays, and the replay waits for that lock, so no table changes in between.

## Read

- `docs/design/part-33.md` section 10 "Part 30"; `packages/db/migrations/tenant/3301_record_type_placements.sql`
- `packages/db/src/generated/replay.ts`, `plan.ts` (`GENERATED_TABLE_PATTERN`, `generatedTableName`), `apply.ts`
  lines 1 to 40 and 1049 to 1349
- `packages/db/src/copy/{policies,preflight,plan}.ts`, `bulk.ts` lines 96 to 140; `packages/db/src/move-guard.ts`
- `packages/db/test/generated/support.ts` (generated tables are never made in the target `test`) and
  `replay.test.ts` (its two databases); `packages/db/test/copy/kit.ts`

## Owns

- `packages/db/src/copy/{generated,policies,preflight,plan,bulk,index}.ts`, `packages/db/src/generated/apply.ts`
  (the skip only); `packages/db/test/copy/generated.test.ts`, `kit.ts`; a case in
  `packages/db/test/generated/apply.test.ts` and `parity.test.ts`

## Interfaces

- Provides `policyOf`, `replayGenerated` and the refusals `type_move_running`, `generated_failed` to TS6DS07a and
  TS6DS07b.

## Done when

- `pnpm test packages/db/test/copy packages/db/test/generated` passes, with `generated.test.ts` on scratch
  databases of its own; no case over 5 s:
  - a tenant with a placed type (placement `moved`, rows, a column and an index added later): replay, bulk copy,
    a change through the change log, a round, `verifyAndRepair` with 0 differing; the source's table keeps its
    rows; running the replay again does nothing; a replay stopped after its first entry goes on
  - another tenant's generated table in the source, in the target, and in both: no refusal, not read, not
    written; a planted row of the moving tenant in one: refused
  - each running state refused with its code; `flagged`, `planned`, `created`, `ready`, `moved`, `failed`,
    `cancelled` and `reverted` pass and their rows, `rev` included, are equal on both sides
  - a forged ledger row and `STANDBY_URLS`: refused, nothing made in the target, no URL in the error
  - the hourly phase: a pending item and parity of a tenant in `copying` wait and run after the move is closed;
    another tenant's item in the same run is done
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Calling the replay from a move (TS6DS07a); moving a type (track TS10B); restores of generated tables.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (1,450 to 2,000 s), in the background with a timeout
  of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed,
  run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and
  below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there.
  If tests fail that this change cannot touch, run it once more and put both runs and the tests under
  `Findings:`; red twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
