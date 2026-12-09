# Spec of track TS10B: moving a very large record type to its own table

Part 33 of `docs/plan/BUILD_ORDER.md`, third track of work group S10 of `docs/plan/ROADMAP.md`. The
design is `docs/design/part-33.md` (sections 2.1, 2.5 to 2.12, 2.15, 3.3, 4.3, 5.3, 6, 7, 9); it
holds the exact names, states and shapes, and this spec points at its sections. Requirement ids
`Q33.40` to `Q33.63`; step ids `TS10BS01` to `TS10BS19`. Migration: tenant `3302`; no online step.
Branch `claude/final-build-ts10b`.

Words: a *json type* has `storage: 'json'`; its records live in `tenant.records_v2`. A *placement*
(`tenant.record_type_placements` and `tenant.record_type_columns`) says, per tenant and type, where
the records physically live and in which state the move is. A *generated table* is
`tenant.rt_m_<40 hex>`. *Dirty ids* are the ids of records changed while a copy runs
(`tenant.record_type_move_dirty`). The *window* is the few seconds in which saves of the moving type
are refused. *Shadow rows* are the old copies left in `tenant.records_v2`.

## Where the track starts

- Tracks T02B (with T02A and T01B before it), TS10A and TS10S are merged. If merged code differs
  from a design in a detail, this track follows the code and keeps the behaviour described.
- From T02B (`docs/design/part-02.md` section 10 and its spec): `tenant.records_v2` (32 parts, with
  `data_long`); `tx.storage.records` read in the transaction prologue after a shared tenant
  advisory lock (key `hashtextextended('erp.records:' || tenant_id, 0)`) that every write
  transaction takes; `currentTenantStorage()`; `tableOf(type)`, `rowColumns(type)`,
  `indexTableOf()` as the only way to name a record table; `tenant.record_counts` refreshed every
  600 seconds by job `records.counts` with the event `record_counts.refreshed`;
  `countLiveByType(tx)`; the guard (`guard.ts`, `QueryLimitError`, `notice`, `suggestIndex`);
  `pnpm test:legacy`; `pnpm perf:writes` (KS4); `pnpm rehearse:split`; the "Record storage"
  section on the tenant page; the check `record-tables`.
- From T01B: `tenant.record_index_v2` (through `indexTableOf()`), `tenant.record_index_fields`
  (`ready`), `maintainIndex`, `planList` (`lookup`, `walk`, `scan`), `fillRecordIndex` and job
  `records.index.fill`; `pnpm perf:seed` and `pnpm kpi:k3` with the 2,000,000-record type.
- From T02A: `defineJob`, `onEvent`, `defineSchedule`, queue `bulk`, `again`, `ctx.commit`,
  `runJobsUntilIdle()`, a 30-second transaction limit in the worker, drain mode; every job needs its
  K1 case `tenant job <name>`; the Operations page in `apps/admin`; the load generator of K4
  (`tools/rehearse/upgrade.mjs`, `load.mjs`).
- From TS10A: `platform.record_type_moves`, `platform.record_type_move_settings`, the two
  `platform_api` functions, the three tenant tables with their transition trigger and `rev`
  (design 3.2), `typeTablePlanSchema`, `generatedTableName`, `fieldColumn`,
  `applyGeneratedMigrations` (`pnpm db:migrate --generated`), `meta.generated_migrations`, the
  `moved` target, `pnpm db:typemoves status`.
- From TS10S: the staff page `/record-type-moves`, the procedures `recordTypeMoves.*` that set
  `confirmed_at`, `cancel_requested_at`, `retry_requested_at`, `requested_at`.
- Typed tables already work end to end for `rt_sample`: `fieldSql` reads columns and `extra`,
  `rowColumns` builds the values, `write.ts` writes columns and `extra`, and the frozen suites pass
  on both storage settings.

## Requirements

- **Q33.40 The guard trigger.** Migration `3302_record_type_moves_guard.sql`: function
  `tenant_fn.records_type_moves_guard()` and the row trigger on `tenant.records_v2` with the `when`
  of design 2.8. In `copying` and `ready` a changed row's id is noted; in `switching`, `reverting`
  and `moved` a write by an app role is refused (a delete in `moved` only with `erp.type_move_clean`
  set to that type id); the migrator passes. With the setting unset the trigger fires and looks the
  placement up itself. A test writes by plain SQL in every state, with and without the setting.
- **Q33.41 Placements in every transaction.** `tx.storage.types` and
  `currentTypePlacement(typeId)` as design 2.9: read in the prologue statement after the shared lock,
  states `copying`, `ready`, `switching`, `moved`, `reverting` only, with `rev`; the setting
  `erp.type_moves` is `'0'` exactly when there is none. For `moved` and `reverting` the table and the
  column map come from a process cache keyed by tenant, type and `rev`, filled by one query in the
  same transaction on a miss. No extra round trip when the tenant has no such placement (a test
  counts statements).
- **Q33.42 The exclusive fence.** `lockTenantRecords(tx, 'exclusive')` (or T02B's helper): the
  exclusive form of T02B's lock with `lock_timeout` 500 ms, retried with a pause. A test proves a
  writer that began before the fence is finished when it is granted and a writer that began after
  sees the new state.
- **Q33.43 The record store serves a moved type.** `placedType(type)` (design 2.9) is applied by
  `tableOf`, `rowColumns`, `fieldSql`, the write path and `insertRawRecord`; the result of every
  method is the same as before the move. `RECORDS_TEST_PLACEMENT=moved` and `pnpm test:moved`
  (design 2.15) run the record store suites, the frozen record and permission contract suites (also
  with `SAMPLE_FORCE_INDEXED=1`), the isolation suite and the permission matrix with the sample json
  type moved, and exit 0. Whether `test:moved` joins `pnpm verify` is decided by its running time
  (design 2.15) and written in `docs/DECISIONS.md`.
- **Q33.44 Saves refused in the window.** In `switching` and `reverting`, `create`, `update` and
  `remove` of that type throw `RecordTypeMovingError` (`RECORD_TYPE_MOVING`) before anything is
  written; other types and reads are untouched. The API answers 503 with `Retry-After: 5`. (The form, list, board and inline-edit blocks showing `blocks:records.typeMoving` and keeping the input are deferred to UI_DEFERRED.md, owner 9 December 2026.)
- **Q33.45 Lists on a moved type.** `planList` returns `native` for a moved type and never reads
  the shared index table; the guard counts a field as indexed when its column is `live` and its
  index `ready`; `suggestIndex` and `FILTER_INDEX_FILLING` follow; `maintainIndex` writes nothing
  for a moved type; `countLiveByType` counts a moved type in its table and not its shadow rows. A
  test reads `explain` and finds the generated table's index used for a filter and for a sort on an
  indexed field of each kind of design 2.5.
- **Q33.46 Detection and plans.** Job `recordTypeMoves.watch` (queue `bulk`, feature `core`, on
  `record_counts.refreshed`, schedule every 3,600 s): a json type with at least `TYPE_MOVE_FLAG_AT`
  live records, or a staff request for a type with at least `TYPE_MOVE_STAFF_MIN`, is flagged and
  planned (plan from `planForType`, validated by `typeTablePlanSchema`; column rows `requested`;
  platform row `ddl_pending`), unless the tenant's records are not `split` (it waits) or the
  database is at the cap (`table_cap`). A staff request for an unknown or too small type is answered
  with `unknown_type` or `too_small`. It answers cancel and retry requests, resets a window older
  than 120 s to `ready`, requests columns and indexes for a moved type's new or newly indexed
  fields, enqueues `recordTypeMoves.run` when a placement has work, and reports every placement
  through `record_type_move_report`.
- **Q33.47 The copy.** Job `recordTypeMoves.run` (queue `bulk`, feature `core`), state `created`:
  empties leftover rows of the type in the table, enters `copying` under the fence, copies in keyset
  batches of 2,000 (one `commitChange` each, audit action `recordTypeMoves.copy`, event
  `recordTypeMoves.copied`) as design 2.10, soft-deleted rows included, `extra` = `data || data_long`
  minus the mapped keys. A value that does not cast stops the move as `failed` with
  `value_not_castable`, the record and the field (found row by row), and changes no value. Each run
  slice aims at 5 s and returns `again`; a stop at any point resumes from `progress`.
- **Q33.48 Catch-up and the full check.** Catch-up rounds as design 2.10. The full check compares
  every range of 1,000 ids by count and the order-free sum of 64-bit row hashes over system columns
  and full values; a differing range is copied again and checked again, three rounds at most, else
  `failed` (`check_failed`). A planted difference (a changed value, a missing row, an extra row, a
  changed owner) is found and repaired. Then `ready` with `verified_seq`.
- **Q33.49 Keeping ready.** While `ready`, each run catches up; past 5,000 ids noted after
  `verified_seq` they are compared row by row, repaired, `verified_seq` advances and the dirty rows up
  to it are deleted.
- **Q33.50 The window.** When confirmed by staff after `ready_at`, or `auto_switch` and the current
  UTC hour inside the quiet hours: the four steps of design 2.10 in one run. A difference repaired in
  at most three rounds; else the window is abandoned (`ready`, `failed_windows + 1`; the third makes
  the placement `failed` with `check_failed`). Log line `typemove.moved` with the window and the
  longest lock wait. Under writers in a test, no save is lost: after `moved` every record equals the
  last successful answer of the store.
- **Q33.51 Fields added after the move.** The four column states of design 2.11 with the fence at
  `filling`, the dual write, the backfill, `live` and the strip pass. Saves during each stage are not
  lost and results of `list`, `get` and `totals` are the same at every stage.
- **Q33.52 Cancel, retry, clean.** A staff cancel before `switching` ends in `cancelled` with the
  table's rows of the type deleted in batches; a retry from `failed` starts again at `created`. Seven
  days after `moved` the shadow rows, the type's index entries and its dirty rows are deleted in
  batches with the cleaning setting; `cleaned_at` is set.
- **Q33.53 Revert.** `pnpm db:typemoves revert --tenant <id> --type <id>` as design 2.12, as the
  migrator; a test moves, writes, reverts and finds every write in `tenant.records_v2`, the index
  refilled by T02B's fill job; `status` shows placements per state.
- **Q33.54 Reports reach the platform.** After each slice and each watch run the platform row holds
  the state, counts, progress, `last_error`, the window's length, `moved_at`, `cleaned_at`;
  `ddl_pending` is set exactly while a plan, column or index request waits.
- **Q33.55 End to end.** A test on the `moved` target with a type of 30,000 records and
  `TYPE_MOVE_FLAG_AT=20000`: watch, `applyGeneratedMigrations`, run until `ready`, a confirmation
  through `recordTypeMoves.confirm`, run until `moved`. (`e2e/record-type-moving.spec.ts`, the message in the window and the input kept, is deferred to UI_DEFERRED.md, owner 9 December 2026.)
- **Q33.56 Staff see the placement.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept
  for the screens built later: The "Record storage" section of the tenant page shows each type's
  move state with a link to `/record-type-moves`; the Operations page shows the counts of
  flagged, ready, failed and moved types with a link.
- **Q33.57 Isolation.** Every K1 case of design 5.3 exists and passes, the two jobs included;
  `pnpm test:moved` runs the isolation suite and the permission matrix.
- **Q33.58 Lists and totals at 2,000,000 records (KTM1).** `pnpm kpi:typemove` moves the K3 type
  on the `perf` target and runs the K3 query set on it: list p95 at most 300 ms, grouped total at
  most 1,000 ms.
- **Q33.59 Preparation under writes (KTM2).** The same run times the copy and full check of the
  2,000,000 records while a writer saves 20 records a second of that type: at most 30 minutes.
- **Q33.60 The window (KTM3).** The same run's window at most 5 s; the longest wait for the
  exclusive lock at most 500 ms. Then it reverts the type and records the revert time (KTM6).
- **Q33.61 The switch under load (KTM4).** `pnpm rehearse:typemove` (suite `rehearse:typemove`) as
  design 9 passes.
- **Q33.62 The cost of a save (KTM5).** `pnpm perf:writes` with the trigger present and no move
  active: save p95 at most 5 % above T02B's KS4 reading; with a move in `copying`, recorded.
- **Q33.63 Contracts and documents.** The frozen clauses below with their record lines; the
  documents of the last step; `docs/HUMAN_TODO.md` gets the TS10B lines of design section 8.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0, also in the moved placement; every new table, case and job covered | `pnpm kpi:k1 --gate`, `pnpm test:moved` |
| K2 permission matrix | 100 %, also in the moved placement | `pnpm kpi:k2 --gate`, `pnpm test:moved` |
| K3 list and total at 2,000,000 records | not worse than at the start | `pnpm kpi:k3 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 requests | `pnpm kpi:k4 --gate` |
| KTM1 lists on the moved type | list p95 at most 300 ms, grouped total at most 1,000 ms | `pnpm kpi:typemove --gate` |
| KTM2 preparation of 2,000,000 records under writes | at most 30 minutes | `pnpm kpi:typemove --gate` |
| KTM3 the window at 2,000,000 records | at most 5 s; longest lock wait at most 500 ms | `pnpm kpi:typemove --gate` |
| KTM4 the switch under load | 0 failed requests but the allowed `RECORD_TYPE_MOVING` refusals; 0 lost writes | `pnpm rehearse:typemove` |
| KTM5 cost of a save with no move | at most 5 % above KS4 | `pnpm perf:writes` |
| KTM6 revert of 2,000,000 records | recorded | `pnpm kpi:typemove` |
| K5 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

## What changes for people using the app

Nothing until a record type of a workspace passes 800,000 records. Then, at the switch (a staff
click, or the quiet hours when staff allow it), saving a record of that one type is refused for up to
about 5 seconds with "Saving is paused for a few seconds while these records are moved. Try again in
a moment."; what was typed stays. Reading goes on; other types are untouched. Afterwards lists of that
type filtered or sorted by indexed fields are faster; a field added later is saved at once and becomes
fast to filter on after the next hourly run. Staff see the state of each type on the tenant page and
the Operations page.

## Frozen clauses changed

- `docs/contracts/records.md`: §1.1 (unless moved), new §1.8 (placement), §5 (`type` as placed),
  §6.1 (`RecordTypeMovingError`), §6.13 (indexed on a moved type), §7.2 (`insertRawRecord`).
- `docs/contracts/tenancy.md`: §4.1 (`tx.storage.types`, the setting), §9
  (`RECORDS_TEST_PLACEMENT`).

Wording: design section 6. Each change has a record line in `docs/DECISIONS.md` and an independent
review. Where T02B, T03 or another track changed the same file, the merged file gets a merge record
line (`autobuild/CHAIN.md` rule 6). No frozen test file is expected to change.

## Out of scope

- Changing a type's `storage` in configuration (never: design 2.1).
- Moving typed document tables, or a type of a tenant still in the `legacy` layout.
- Composite indexes; dropping any table; sharing a generated table between tenants in production.
- Moving tenants between databases (S6): this track only keeps the interface of design section 10.
- A notice to tenant admins before the window.
- The measurement on the hosted database (a line in `docs/HUMAN_TODO.md`).

## Decisions taken by default

- Flag and plan at 800,000 live records; staff may ask from 25,000 (design 2.7).
- The copy runs in the worker as the app role, in `commitChange` batches of 2,000 (2.7).
- Changed records are noted by a row trigger fenced by T02B's tenant lock (2.8).
- Saves in the window are refused with a retryable error, not held (2.9).
- The full check before `ready`, the check of changed rows and the counts in the window (2.10).
- `auto_switch` is off by default; quiet hours 02:00 to 05:00 UTC.
- Shadow rows are deleted seven days after the move; revert is an operator tool (2.12).
- On rule 10 of `autobuild/CHAIN.md`: if T15D is merged, `typedTable(name)` answers for `rt_m_`
  names; if TS6D is merged, the generated tables get their `MOVE_POLICIES` entry by prefix and its
  preflight calls `replayGeneratedMigrations`; if T11D is merged, the two alert rules of design
  section 10. None of these is a need.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old TS10BS04 (part) | Form, list, board and inline-edit blocks show `blocks:records.typeMoving` on `RECORD_TYPE_MOVING` and keep the input | records create, update, remove (503 `RECORD_TYPE_MOVING`) |
| old TS10BS13 (part) | `e2e/record-type-moving.spec.ts` (message in the window, input kept); admin: the placement column in the tenant page's "Record storage" section with a link to `/record-type-moves`, and the counts of flagged, ready, failed and moved types on the Operations page | admin `recordTypeMoves.list` and the staff status procedures |

## Step outline

Tier and effort are suggestions. Fable is used only for the independent reviews of changes to tenant
isolation; no step is a design step.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS10BS01 | Placements in the prologue and the fence | build | `TypePlacement` in `packages/db/src/contract.ts`; the prologue sub-select, the setting, the cache in `tenant-db.ts`; `currentTypePlacement`; `lockTenantRecords` in `storage.ts`; `packages/db/test/type-placements.test.ts`; tenancy.md §4.1 with its record line. Proven by the test, `pnpm test:contract`, `pnpm test:legacy` | opus, high | fable, high (isolation: the transaction prologue and a per-process cache) | Q33.41, Q33.42 |
| TS10BS02 | The guard trigger | build | `3302_record_type_moves_guard.sql`, `packages/db/test/type-moves-guard.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm perf:writes` once (KTM5 reading noted in the step report) | opus, high | fable, high (isolation: a trigger on the shared records table) | Q33.40 |
| TS10BS03 | The store serves a placed type | build | `packages/records/src/store/placement.ts`; calls in `get.ts`, `sql/field-sql.ts`, `write.ts`, `testing.ts`; `RECORDS_TEST_PLACEMENT` in `createTestTenant`; `pnpm test:moved` with the shared test table on the `moved` target; records.md §1.1, §1.8, §5, §7.2 and tenancy.md §9 with record lines. Proven by `pnpm test:moved`, `pnpm test:contract`, `pnpm test:contract:indexed`, `pnpm test:legacy` | opus, high | fable, high (isolation: where every read and write of a type goes) | Q33.43 |
| TS10BS04 | Saves refused in the window | build | `RecordTypeMovingError` in `contract.ts`, the check in `write.ts`, the API mapping (503, `Retry-After`), the code in `packages/api-contract`, records.md §6.1 with its record line. Proven by `pnpm test packages/records`, `pnpm test packages/server` | sonnet, high | opus, high | Q33.44 |
| TS10BS05 | Lists, guard and counts on a moved type | build | `native` in `index-plan.ts`, `guard.ts`, `suggestIndex`, `index-entries.ts` (skip), `countLiveByType`; `explain` tests per kind on `moved`; records.md §6.13 with its record line. Proven by `pnpm test packages/records`, `pnpm test:moved` | opus, high | opus, high | Q33.45 |
| TS10BS06 | Plans from a type | build | `packages/records/src/move/{constants,plan}.ts` (`planForType`), its tests against `typeTablePlanSchema` for every field type. Proven by `pnpm test packages/records/test/move` | sonnet, high | opus, medium | Q33.46 |
| TS10BS07 | Copy and catch-up | build | `move/copy.ts` (empty, enter `copying` under the fence, batches, cast failures, catch-up), tests with writers and stops at every point on `moved`. Proven by `pnpm test packages/records/test/move` | opus, high | fable, high (isolation: tenant data copied between tables) | Q33.47 |
| TS10BS08 | The checks | build | `move/check.ts` (range sums, row hashes, counts, repair rounds, keeping ready), planted-difference tests. Proven by `pnpm test packages/records/test/move` | opus, high | opus, high | Q33.48, Q33.49 |
| TS10BS09 | The window | build | `move/window.ts`, the abandoned window, the third failure, the stale reset; tests with writers in the window. Proven by `pnpm test packages/records/test/move`, `pnpm test:moved` | opus, high | fable, high (isolation: the state switch that changes where a tenant's data is read) | Q33.50 |
| TS10BS10 | Fields added after the move | build | `move/columns.ts`; the dual write of `filling` in `write.ts`; tests through the four states with writers. Proven by `pnpm test packages/records/test/move`, `pnpm test:moved` | opus, high | opus, high | Q33.51 |
| TS10BS11 | The two jobs | build | `packages/server/src/jobs/record-type-moves-watch.ts`, `record-type-moves-run.ts`, registration, reports to the platform, cancel, retry, cleaning (`move/clean.ts`), tests in the worker and in drain mode; K1 cases `tenant job recordTypeMoves.watch` and `…run`. Proven by `pnpm test packages/server/test/jobs`, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q33.46, Q33.52, Q33.54 |
| TS10BS12 | Revert and status | build | `move/revert.ts`, `pnpm db:typemoves revert`, placements in `status`, the revert test. Proven by the test, `pnpm db:typemoves status --target moved` | opus, medium | opus, high | Q33.53 |
| TS10BS13 | End to end | build | The end-to-end test of Q33.55 on `moved`. Proven by `pnpm test packages/server/test/jobs` | sonnet, high | opus, medium | Q33.55 |
| TS10BS14 | Isolation hardening | harden | Every case of design 5.3 in `packages/server/test/isolation/` (two tenants with one template type id, forged placement, the fallback path, the cleaning setting for another type), K1 registry entries, `pnpm test:moved` in K1 and K2. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test:moved`, `pnpm kpi:k1:selftest` | opus, high | opus, high | Q33.57 |
| TS10BS15 | Measurements at 2,000,000 records | build | `tools/kpi/typemove.mjs` (`pnpm kpi:typemove`, suite `kpi:typemove` in `tools/accept/suites.json`): KTM1, KTM2, KTM3, KTM6 on `perf`, readings in `autobuild/kpi.json` and `docs/KPI_LOG.md`, the type reverted at the end. Proven by `pnpm kpi:typemove --gate` | opus, medium | opus, medium | Q33.58, Q33.59, Q33.60 |
| TS10BS16 | The switch rehearsed under load | build | `tools/rehearse/typemove.mjs` (`pnpm rehearse:typemove`, suite `rehearse:typemove`), the comparison with the API's answers; KTM5 from `pnpm perf:writes`. Proven by `pnpm rehearse:typemove`, `pnpm perf:writes`, `pnpm kpi:k4 --gate` | opus, medium | none | Q33.61, Q33.62 |
| TS10BS17 | Frozen-file check | docs | Every record line and merge record line in `docs/DECISIONS.md` for this track's frozen files; the `test:moved` decision line. Proven by `node tools/checks/frozen.mjs` | sonnet, medium | opus, medium | Q33.63 |
| TS10BS18 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:moved,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:typemove,rehearse:typemove --strict` (suite `test:moved` added); `pnpm kpi:k5` to `pnpm kpi:k7` compared with the start; `node tools/checks/findings.mjs --closed TS10BS18` | sonnet, medium | none | all |
| TS10BS19 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (placements, the move, the window, generated tables in the store), `docs/RUNBOOK.md` (reading a move, a failed move, revert, the cleaning), `docs/HOWTO.md` (SQL naming a record table calls `placedType`; a system column added to `records_v2` reaches generated tables by itself), `docs/HUMAN_TODO.md` (design section 8, TS10B), `docs/BUILD_REPORT.md` | sonnet, high | none | Q33.63 |

Order and dependencies: TS10BS01 first. TS10BS02 needs TS10BS01. TS10BS03 needs TS10BS01.
TS10BS04 and TS10BS05 need TS10BS03 (both edit `write.ts` or `guard.ts`: one after the other).
TS10BS06 needs nothing but TS10BS03's types and may run beside TS10BS04. TS10BS07 needs TS10BS02,
TS10BS03 and TS10BS06; TS10BS08 needs TS10BS07; TS10BS09 needs TS10BS04 and TS10BS08; TS10BS10 needs
TS10BS09; TS10BS11 needs TS10BS10; TS10BS12 needs TS10BS09; TS10BS13 needs TS10BS11. TS10BS14 to
TS10BS16 come after every build step (TS10BS15 and TS10BS16 may run side by side); then TS10BS17,
TS10BS18, TS10BS19.

Shared files with other tracks: `packages/records/src/store/{get,write,list,totals,guard,index-plan,index-entries}.ts`,
`packages/records/src/sql/field-sql.ts`, `packages/db/src/tenant-db.ts`, `docs/contracts/records.md`
and `tenancy.md` (also edited by T03, T07D, T12C and others): whichever merges later repeats a small
merge and writes the merge record line.
