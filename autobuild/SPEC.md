# Spec of track TS10B: moving a very large record type to its own table

Part 33 of `docs/plan/BUILD_ORDER.md`, third track of work group S11 of `docs/plan/ROADMAP.md`. The
design is `docs/design/part-33.md` (sections 2.1, 2.5 to 2.12, 2.15, 3.3, 4.3, 5.3, 6, 7, 9); it
holds the exact names, states and shapes, and this spec points at its sections. Requirement ids
`Q33.40` to `Q33.69`; the 44 steps are `autobuild/plan.json` (`TS10BS01` to
`TS10BS36`; `06a` and `07a` in place of `06` and `07`; `09a`, `12a`, `16b`, `28a`, `28b`, `32a` and `33a` between them). Migrations: tenant
`3302`, and `3811` to `3815` in the block of part 38; no platform migration, no online step.
Branch `claude/final-build-ts10b-e-a`.

Words: a *json type* has `storage: 'json'`; its records live in `tenant.records_v2`. A *placement*
(`tenant.record_type_placements` and `tenant.record_type_columns`) says, per tenant and type, where
the records physically live and in which state the move is. A *generated table* is
`tenant.rt_m_<40 hex>`. *Dirty ids* are the ids of records changed while a copy runs
(`tenant.record_type_move_dirty`). The *window* is the few seconds in which saves of the moving type
are refused. *Shadow rows* are the old copies left in `tenant.records_v2`.

## Where the track starts

- Tracks T02A, T01B, T02B and, since 23 December 2026, **TS10A** are in `main`; `main` with TS6A, TS7A, TS9A, T12G and
  T14K is merged into this branch (`c74b6ade9`). The steps to TS10BS33 write a staff request into
  `platform.record_type_moves` as staff code writes it. **TS10S** is in `main` too since 25 December 2026, and both are in this branch
  since the fourth merge (`bb55015c0`, 29 December); TS10BS33a is the first step that calls its procedures.
- **Standbys and copies.** A standby (TS7A) takes no transaction of the application, and with one configured the generated
  phase is not run at all; the four open points of the finding "bundle of TS7A and TS10A" are track TS7C's. A reporting
  copy (TS9A) serves reads with `copy: 'reporting'` and may be behind: a transaction there uses the copy's own
  placements. `hosting.enter` (TS6A) runs first in every transaction of an app role and may refuse a workspace that moves.
- **The workspace's audit log** is read by its members (`audit.list`, T12G): the rows of a move name the type and hold counts
  only where the reader's rights cut them.
- If merged code differs from a design in a detail, this track follows the code and keeps the behaviour
  described.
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
- From TS10S (after the second hold): the staff page `/record-type-moves`, the procedures `recordTypeMoves.*` that set
  `confirmed_at`, `cancel_requested_at`, `retry_requested_at`, `requested_at`.
- Typed tables already work end to end for `rt_sample`: `fieldSql` reads columns and `extra`,
  `rowColumns` builds the values, `write.ts` writes columns and `extra`, and the frozen suites pass
  on both storage settings.

## Requirements

- **Q33.40 The guard trigger.** Migration `3302_record_type_moves_guard.sql`: function
  `tenant_fn.records_type_moves_guard()` and the row trigger on `tenant.records_v2` with the `when`
  of design 2.8. In `copying` and `ready` a changed row's id is noted; in `switching`, `reverting`
  and `moved` a write by an app role is refused (a delete in `moved` only with `erp.type_move_clean`
  set to that type id). The migrator takes the tenant's shared lock before it notes, is refused in
  `switching`, passes in `reverting`, and in `moved` may delete, or write with `erp.type_move_restore`
  set (the restore swap). With the setting unset the trigger fires and looks the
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
  type moved, and exit 0. `test:moved` stands outside the
  acceptance list, which is full for good (board order 764, 3), and leaves a proof of each run that the gate of TS10BS35
  asks for; the reason why it does not join `pnpm verify` (its running time, design 2.15) is written in
  `docs/DECISIONS.md`.
- **Q33.44 Saves refused in the window.** In `switching` and `reverting`, `create`, `update` and
  `remove` of that type throw `RecordTypeMovingError` (`RECORD_TYPE_MOVING`) before anything is
  written; other types and reads are untouched. The API answers 503 with `Retry-After: 5`. An import that was
  stopped half way (`records.importCsv`) names the rows it did not write, so sending them again makes no duplicate; an AI reply
  asks before the model call (TS10BS16b). (The form, list, board and inline-edit blocks showing `blocks:records.typeMoving` and keeping the input are deferred to UI_DEFERRED.md, owner 9 December 2026.)
- **Q33.45 Lists on a moved type.** `planList` returns `native` for a moved type and never reads
  the shared index table; a text or a choice is indexed by its whole value up to 500 characters and by the md5 of any value (TS10BS13a), so a flagged `url` keeps its index and a value many records share is counted from the index alone, as today; only one of more than 500 characters shared by more than 20,000 records is slower; a sort by a text stays a scan; the guard counts a field as indexed when its column is `live` and its
  index `ready`; a formula field saved with its record gets a column like any other field; `suggestIndex` and `FILTER_INDEX_FILLING` follow; `maintainIndex` writes nothing
  for a moved type; `countLiveByType` counts a moved type in its table and not its shadow rows. A test reads `explain` under row security and finds the value in the index condition for every kind the shared index serves but numbers, and a number read from its index alone, as from the shared index (as fast as before, not faster).
- **Q33.46 Detection and plans.** The watch (queue `bulk`, feature `core`) runs at the end of
  `records.counts` every ten minutes for a workspace with a placement or a type of at least
  `TYPE_MOVE_STAFF_MIN` records, so that a click acts within ten minutes, and as job
  `recordTypeMoves.watch` every 3,600 s for all others: a json type with at least `TYPE_MOVE_FLAG_AT`
  live records, or a staff request for a type with at least `TYPE_MOVE_STAFF_MIN`, is flagged and
  planned (plan from `columnsOf`, validated by `typeTablePlanSchema`; column rows `requested`;
  platform row `ddl_pending`), unless the tenant's records are not `split` (it waits) or the
  database is at the cap (`table_cap`). A staff request for an unknown or too small type is answered
  with `unknown_type` or `too_small`; one that staff took back before it was looked at is never
  planned. It answers cancel and retry requests, resets a window older than 25 s to `ready` (saves work
  again within 120 s of a kill: KTM8), requests columns and indexes for a moved type's new or newly indexed
  fields, however long ago it moved, enqueues `recordTypeMoves.run` when a placement has work, and reports every open
  placement through `record_type_move_report` at each run, so a lost report is repaired.
  A type that was cancelled or moved back keeps the time of that in `progress.withdrawn`, so its size alone never plans it again.
- **Q33.47 The copy.** Job `recordTypeMoves.run` (queue `bulk`, feature `core`), state `created`:
  empties leftover rows of the type in the table, enters `copying` under the fence, copies in keyset
  batches of 2,000 (one `commitChange` each, audited, event
  `recordTypeMoves.copied`) as design 2.10, soft-deleted rows included, `extra` = `data || data_long`
  minus the keys of the columns that are `live`; a tenant that is not `split` is refused. A value that does not cast stops the move as `failed` with
  `value_not_castable`, the record and the field (found row by row), and changes no value. Each run
  slice aims at 5 s and returns `again`; a stop at any point resumes from `progress`. A type with more than 50
  filled columns is copied, checked and moved back in smaller batches (400 columns stay under the statement limit).
- **Q33.48 Catch-up and the full check.** Catch-up rounds as design 2.10. The full check compares
  every range of 1,000 ids by count and the order-free sum of 64-bit row hashes over system columns
  and full values; a differing range is copied again and checked again, three rounds at most, else
  `failed` (`check_failed`). A planted difference (a changed value, a missing row, an extra row, a
  changed owner) is found and repaired. Then `ready` with `verified_seq`, but only on a
  table that the generated phase (or autovacuum) has vacuumed and analyzed, measured in the catalog: without it number
  lists are five to ten times slower. Until then the type stays `copying`; after three hours an alert says
  `vacuum_waiting`.
- **Q33.49 Keeping ready.** While `ready`, each run catches up; past 5,000 ids noted after
  `verified_seq` they are compared row by row, repaired, `verified_seq` advances and the dirty rows up
  to it are deleted. When a window is wanted, the rows of both sides are counted range by range,
  outside the window.
- **Q33.50 The window.** When confirmed by staff after `ready_at`, or `auto_switch` and the current
  UTC hour inside the quiet hours: the steps of design 2.10 in one run, with one change: the counts are
  taken before the window (Q33.49) and the window compares the noted ids only, so its length does not
  grow with the type. It also opens in the 12 s of the minute route (drain mode), through which production
  runs its jobs today. More than 5,000 noted ids, or a fence not granted within 2 s (or later, when the transaction's
  own start waits for the lock), only delay it. A
  window that finds no room for an hour raises `window_waiting`. A difference repaired in
  at most three rounds; else the window is abandoned (`ready`, `failed_windows + 1`; the third makes
  the placement `failed` with `check_failed`). Log line `typemove.moved` with the window and the
  longest lock wait. Under writers in a test, no save is lost: after `moved` every record equals the
  last successful answer of the store.
- **Q33.51 Fields added after the move.** The four column states of design 2.11 with the fence at
  `filling`, the dual write, the backfill, `live` and the strip pass. Saves during each stage are not
  lost and results of `list`, `get` and `totals` are the same at every stage. A value cleared at
  any stage stays cleared, also after a revert. A value that does not fit leaves the field in `extra`, says so, and is tried again once a day.
- **Q33.52 Cancel, retry, clean.** A staff cancel before `switching` ends in `cancelled` with the
  table's rows of the type deleted in batches; a retry from `failed` starts again at `created`. Seven
  days after `moved` the shadow rows, the type's index entries and its dirty rows are deleted in
  batches with the cleaning setting; `cleaned_at` is set.
- **Q33.53 Revert.** `pnpm db:typemoves revert --tenant <id> --type <id>` as design 2.12, as the
  migrator; a test moves, writes, reverts and finds every write in `tenant.records_v2`, the index
  refilled by T02B's fill job; `status` shows placements per state. It works with the migrator's URLs
  alone. T02B's own way back, `pnpm db:storage revert`, refuses while a type of the tenant is `created`
  to `reverting`, `moved` included: saves made afterwards would be lost.
- **Q33.54 Reports reach the platform.** After each slice and each watch run the platform row holds
  the state, counts, progress, `last_error`, the window's length, `moved_at`, `cleaned_at`;
  `ddl_pending` is set exactly while a plan, column or index request waits. An error of the generated
  phase stays visible until it is solved. Two alert rules: a move in trouble in any state but `cancelled` and `reverted`, whatever its error code, and a type
  that waits at the table cap.
- **Q33.55 End to end.** A test on the `moved` target with a type of 30,000 records and
  `TYPE_MOVE_FLAG_AT=20000`: watch, `applyGeneratedMigrations`, run until `ready`, a staff confirmation, run
  until `moved`: in TS10BS29 with the confirmation written by SQL, in TS10BS33a through `recordTypeMoves.confirm`
  and the other staff procedures. (`e2e/record-type-moving.spec.ts`, the message in the window and the input kept, is deferred to UI_DEFERRED.md, owner 9 December 2026.)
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
  exclusive lock at most 500 ms. The revert time (KTM6) is recorded once, with `--revert`; other
  runs put the data set back as it was.
- **Q33.61 The switch under load (KTM4).** `pnpm rehearse:typemove` as
  design 9 passes; outside the acceptance list, with a proof like that of `test:moved`.
- **Q33.62 The cost of a save (KTM5).** `pnpm perf:save-cost`: save p95 (`pnpm perf:writes`, `split`,
  0, 3 and 6 indexed fields) with no move active at most 5 % above the code before this track
  (`git merge-base HEAD origin/main` when TS10A is in it, else the finished TS10A this branch merged), medians of alternating runs on one machine, each side on a fresh
  database of its own; with a move in `copying`, recorded. (T02B's KS4 rows were taken on another day: two of them
  differ by more than 5 % from each other.)
- **Q33.63 Contracts and documents.** The frozen clauses below with their record lines; the
  documents of the last step; `docs/HUMAN_TODO.md` gets the TS10B lines of design section 8.
- **Q33.64 The kind of a made column is fixed** (finding of TS10AS03). An app role cannot change `kind` or
  `text_class` of a column row that has left `requested` (migration 3302), and the generated phase runs no
  DDL from a plan that disagrees with a made column (`plan_mismatch`).
- **Q33.65 The platform row never keeps an old state** (finding of TS10AS06). The generated phase and
  every report of a tenant read and mirror a placement under one lock, so `ddl_pending` is not lost when
  they overlap.
- **Q33.66 Export and restore.** The archive of a tenant holds each record of a moved type once. A
  restore (built in TS10BS28 and TS10BS28b, before the first job that moves a type) brings the records of a moved type back, or refuses with a clear code; a moment before the last
  change of the placement of a moved type is refused; a type that is only being prepared, or waits in
  `ready`, is no obstacle: its live placement stays and the move goes on. Every restored record of a moved type gets a
  version above any its table ever gave, so a save with a version read before the restore is refused; copy, compare and
  move back keep every version as it is.
- **Q33.67 The restore functions leave placements alone** (finding TS10A-F3). A staged row could set a
  placement or a column row to a state only the migrator may set, and an empty page could delete one.
  Migration 3812 gives `record_type_placements`, `record_type_columns` and `record_type_move_dirty` the
  treatment `leave` of Q33.69, and the old tables `records` and `record_index` too for a tenant in the layout `split` (by its own state row, or by the database's default without one):
  there the guard trigger lets the functions pass, which run as the migrator. Closed in TS10BS09a, with tests that
  fail first and an independent review, before any step lets a placement choose a table (TS10BS10, TS10BS14a).
- **Q33.68 One tenant never stalls the phase** (finding of the review of TS10A, repaired there in step
  TS10AS17). What this track adds to the generated phase waits at most the item's `lock_timeout`; the item
  stays pending and the next tenant's follows. Its other side: a tenant of which one item met a lock still gets the
  system columns of its other tables in the same run (point T1 of TS10A's review, TS10BS13).
- **Q33.69 The restore functions write only what a restore needs** (asked by chain A, 23 December 2026).
  `tenant_fn.restore_stage_put` and `restore_swap` (3810) run as the migrator and may be called by
  `erp_admin`. Migration 3811 gives them one rule, `tenant_fn.rule_of_restore`: a table on which
  `erp_admin` has no `INSERT` or no `DELETE` right is refused with `invalid_table`, unless a restore must
  replace it (ten tables of kind `restore`). `storage_state` is left as it is, and a swap whose staged
  `storage_state` is not the live one is refused with `changed_since:storage_state`. A test walks the whole
  manifest. Built early (TS10BS07, finished in TS10BS07a), with failing tests first and an independent review. 3813 adds `country_pack_entities`,
  which came with `main`, to the tables a restore must replace.
  Migration 3814 (TS10BS12a, board order 240) refuses by name `sites`, `site_versions`, `site_approvals` and `site_flags` of
  track TWS1: a trigger, not a revoke, keeps `erp_admin` from planting a yes there, and it lets the functions pass. The test of the
  manifest asks the same of every later table of kind `keep` or `transient` that has a trigger.
  Migration 3815 (the fourth merge) compares `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` and `document_renders` and never writes them.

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
| KTM5 cost of a save with no move | at most 5 % above the code before this track (Q33.62) | `pnpm perf:save-cost --gate` |
| KTM6 revert of 2,000,000 records | recorded, no target | `pnpm kpi:typemove --gate --revert`, once |
| KTM7 an idle watch run for one of 5,000 workspaces | one read and one platform call, p95 at most 50 ms | `record-type-moves-idle.slow.test.ts` with `ERP_SLOW_TESTS=1` |
| KTM8 a worker killed in the window | saves work again within 120 s | `record-type-moves-run.test.ts`, "killed in the window, saves work again within 120 seconds" |
| K5 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

`pnpm kpi:typemove`, `pnpm test:moved`, `pnpm rehearse:typemove` and `pnpm perf:save-cost` are not in
`tools/accept/suites.json` (the list is full for good, board order 764, 3; no track adds a suite). TS10BS35 runs them
itself, its gate asks for the readings and proofs, and the closing report names them as "not in the acceptance run yet".
Reason: `autobuild/PLAN_REVIEW.md`.

## What changes for people using the app

Nothing until a record type of a workspace passes 800,000 records. Then, at the switch (a staff
click, or the quiet hours when staff allow it), saving a record of that one type is refused for up to
about 5 seconds with "Saving is paused for a few seconds while these records are moved. Try again in
a moment."; what was typed stays. Reading goes on; other types are untouched. Afterwards lists of that
type filtered or sorted by indexed fields are faster; a field added later is saved at once and becomes
fast to filter on after the next hourly run. Staff see the state of each type on the tenant page and
the Operations page.

## Frozen clauses changed

- `docs/contracts/records.md`: §1.1 (unless moved), new §1.10 (placement; §1.8 of the design is taken), §5 (`type` as placed),
  §6.1 (`RecordTypeMovingError`), §6.13 (indexed on a moved type), §7.2 (`insertRawRecord`).
- `docs/contracts/tenancy.md`: §2.5 (`restore_swap` and the placements), §4.1 (`tx.storage.types`, the setting), §8.4 (a type prepared again, the
  cap in the phase), §9
  (`RECORDS_TEST_PLACEMENT`).

Wording: design section 6. Each change has a record line in `docs/DECISIONS.md` and an independent
review. Where T02B, T03 or another track changed the same file, the merged file gets a merge record
line (`autobuild/CHAIN.md` rule 6). No frozen test file is expected to change but the
helper `packages/records/test/contract/support.ts`, where it names the table of the json type itself.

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
- The full check before `ready`; the counts before the window and the check of changed rows in it (2.10,
  changed: Q33.49, Q33.50).
- `auto_switch` is off by default; quiet hours 02:00 to 05:00 UTC.
- Shadow rows are deleted seven days after the move; revert is an operator tool (2.12).
- On rule 10 of `autobuild/CHAIN.md`: if T15D is merged, `typedTable(name)` answers for `rt_m_`
  names; if TS6D is merged, the generated tables get their `MOVE_POLICIES` entry by prefix and its
  preflight calls `replayGeneratedMigrations`; if T11D is merged, the two alert rules of design
  section 10. None of these is a need.

## Screens for later

The rule that took these screens out (9 December 2026, no new UI before the mock-ups) ended on 23 December; what it had put off is part 59. The
screens below are built by its tracks TUI20 (staff) and TUI24 (the notice in the app), which need this track, as pages made of blocks (builder
rule 17 of `autobuild/RULES.md`), and are listed in `autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old TS10BS04 (part) | Form, list, board and inline-edit blocks show `blocks:records.typeMoving` on `RECORD_TYPE_MOVING` and keep the input | records create, update, remove (503 `RECORD_TYPE_MOVING`) |
| old TS10BS13 (part) | `e2e/record-type-moving.spec.ts` (message in the window, input kept); admin: the placement column in the tenant page's "Record storage" section with a link to `/record-type-moves`, and the counts of flagged, ready, failed and moved types on the Operations page | admin `recordTypeMoves.list` and the staff status procedures |

## Steps

The steps, their order, models, reviews and checks are `autobuild/plan.json`; what each one builds is
`autobuild/steps/<id>.md`. M1 (TS10BS01 to 07a) needs neither TS10A nor TS10S; M2 (08) checks the merge of TS10A;
M3 (09 to 19, with 09a and 16b) teaches database, store and suites a moved type; M4 (20 to 29, with 28a and 28b; 28 and 28b are built before
26 and 27) is the move itself; M5 (30 to 33) is isolation cases, measurements, the suites at their time limit (32a) and the review of the engine; M6 (33a to 36) is the staff
procedures with the jobs, the last review, acceptance and documents. Fable is used only for two of the three
independent reviews, TS10BS19 and TS10BS34; TS10BS33 runs on Opus (`autobuild/PLAN_REVIEW.md`, "Fable").

Shared files with other tracks: `packages/records/src/store/{get,write,list,totals,guard,index-plan,index-entries}.ts`,
`packages/records/src/sql/field-sql.ts`, `packages/db/src/tenant-db.ts`, `docs/contracts/records.md`
and `tenancy.md` (also edited by T03, T07D, T12C and others): whichever merges later repeats a small
merge and writes the merge record line.
