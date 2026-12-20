# Spec of track T02B: the split of the records table, and fast lists on very large tables

Work group S1 of `docs/plan/ROADMAP.md`, second half of part 2 of `docs/plan/BUILD_ORDER.md`.
The design is `docs/design/part-02.md` (sections 2.13 to 2.20, 3, 4, 5, 6, 9, 10; the parts
headed T02B). Where this spec names a table, a function or a file without its full shape, the
shape is in that design. Requirement ids are `Q2.30` to `Q2.47`; step ids `T02BS01` and so on;
migrations and online steps `0250` to `0299`.

## Where the track starts

- Tracks T00, T01B and T02A are merged into the branch. If the code of T01B or T02A differs
  from their designs in a detail, this track follows the code.
- From T01B (`docs/design/part-01.md`, 2.3, 3.2, 4.7): `tenant.record_index` (one row per record
  and flagged field, value columns `v_num`, `v_date`, `v_time`, `v_text`, `v_id`) and
  `tenant.record_index_fields` (`ready`, `fill_after`); `maintainIndex` in
  `packages/records/src/store/index-entries.ts`; `planList` (`lookup`, `walk`, `scan`) in
  `index-plan.ts`; `fillRecordIndex` in `packages/records/src/index-fill.ts`, called by the entry
  `record-index-fill` of the `jobs` list in `packages/server/src/cron.ts` and by online step
  `0101`; the flag acts on number, date, date-time, choice, relation and user fields;
  `RECORD_INDEX=off` forces `scan`; `pnpm perf:seed` writes entries and ready state rows;
  `pnpm kpi:k3` meets 300 ms.
- From T02A (design section 10): `defineJob`, `onEvent`, `defineSchedule`, queue `bulk`,
  `again`, `runJobsUntilIdle()`; a tenant transaction has a deadline of 5 seconds (30 in the
  worker); every job needs a K1 case.
- Records of json types live in `tenant.records` (`packages/db/migrations/tenant/0004_records.sql`),
  one table for all tenants, custom values in `data`. The record store names its tables only
  through `tableOf(type)` and `rowColumns(type)` (`packages/records/src/store/get.ts`). Other
  files that name `tenant.records`: `packages/records/src/testing.ts`, a few tests,
  `packages/server/test/isolation/world.ts`, `tools/perf/seed.ts`, `tools/kpi/k1-selftest.mjs`,
  `tools/rehearse/migrations/9999_rehearsal.sql`.
- Row-level security is forced and binds the migrator too: no statement sees two tenants. The
  frozen tests `rls-catalog`, `sql-isolation` and `client-role` examine every table of schema
  `tenant`; `storage-layout.test.ts` pins the columns and indexes of `tenant.records`.
- No table or column may be dropped or renamed (`autobuild/CHAIN.md`); the migration check
  (`tools/checks/migrations.mjs`) refuses it.
- No guard exists: a filter on any field of a type of any size runs until the statement timeout.
  A count is always exact.

## Requirements

- **Q2.30 Storage state.** Migration `0250_records_storage_state.sql` creates schema `storage`,
  `storage.defaults`, `tenant.storage_state` and `tenant.records_copy_dirty` as design section 3;
  the default row is `split` on a database whose `tenant.records` never held a row, else
  `legacy`. Every tenant transaction carries `tx.storage.records` (`legacy`, `copying` or
  `split`: the tenant's row, else the default), read without an extra round trip in a read
  transaction; `currentTenantStorage()` returns it inside the transaction and throws outside. A
  `read write` transaction of an app role holds the shared tenant lock before it reads the
  state. App roles cannot write the state.
- **Q2.31 The old tables defend themselves.** The triggers of `0250` on `tenant.records` and
  `tenant.record_index`: in `copying` every changed record id is noted in
  `records_copy_dirty`; in `split` a write by an app role is refused; in `legacy` nothing
  happens. A test writes with plain SQL (as an old build would) in each state.
- **Q2.32 The split records table.** Migration `0251_records_v2.sql`: `tenant.records_v2`,
  split by a hash of `tenant_id` into 32 parts in schema `tenant_part`, with `data_long` and the
  indexes of design section 3. Parent and parts are protected. App roles hold nothing on
  `tenant_part`. A test compares columns and indexes with `tenant.records`; a test reads
  `explain` and finds one part used for `list`, `get` and `totals`.
- **Q2.33 The split index table.** Migration `0252_record_index_v2.sql`: `tenant.record_index_v2`
  with the columns, key and indexes of `tenant.record_index`, split the same way; a test
  compares the two.
- **Q2.34 The record store works on both layouts.** `tableOf(type)`, `rowColumns(type)` and a
  new `indexTableOf()` choose by the state of the running transaction; their signatures do not
  change. Part 1's index code names its table through `indexTableOf()`. `insertRawRecord` writes
  to the table of the tenant's state. No SQL text that names a record table survives its
  transaction: a test uses two tenants in different layouts in turn in one process. A new check
  `record-tables` (`tools/checks/record-tables.mjs`, in `pnpm check`, with selftest fixtures)
  fails when a file outside the places design section 9 lists names one of the four tables.
- **Q2.35 Long text.** In the split layout a save writes long-text values to `data_long` and
  removes them from `data`; a read takes `data_long` first, then `data`. A list that shows no
  long-text field does not select `data_long`. Results are the same in both layouts.
- **Q2.36 The online step.** `packages/db/online/0250_records_split.ts` moves every tenant of
  the database, whatever its status, by the five stages of design section 3, then sets the
  default to `split` and treats tenants created meanwhile. It can be stopped at any point and
  run again; a second run on a finished database changes nothing. While it runs, saves, deletes
  and index fills of the tenant are not lost: after the step every live and deleted row of
  `tenant.records` has a row in `records_v2` with the same or a higher version and equal values
  where the versions are equal, and the index entries match. No request fails because of the
  step; the exclusive lock is held for at most 500 ms per attempt. `ctx.forEachTenant(fn, {
  all: true })` exists. Nothing is deleted from the old tables.
- **Q2.37 Status and the way back.** `pnpm db:storage status` prints the default and the number
  of tenants per state; `pnpm db:storage revert --tenant <id>` copies one tenant back and sets
  `legacy`; a test splits, writes, reverts and finds every write.
- **Q2.38 Both layouts stay tested.** With `RECORDS_TEST_LAYOUT=legacy`, `createTestTenant`
  (`@erp/db/testing`) writes the tenant's state row `legacy`. `pnpm test:legacy` runs the record
  store suites, the frozen record and permission contract suites, the isolation suite and the
  permission matrix with it and exits 0. Without the variable the same suites run in the split
  layout. `pnpm test:contract` and `pnpm test:contract:indexed` pass in both.
- **Q2.39 The switch is rehearsed under load.** `pnpm rehearse:split` (suite `rehearse:split`)
  does what design section 9 describes and passes only with 0 failed requests of at least 5,000,
  0 repaired rows, every tenant `split`, and the rows of `records_v2` equal to what the API
  answered.
- **Q2.40 K3 in the split layout.** `pnpm perf:seed` sets the default to `legacy` and clears the
  step's state; `pnpm kpi:k3` splits the seeded data with `pnpm db:online --target perf` and
  measures afterwards. The step's log line gives the time of the split and the longest
  exclusive lock (KS2); `tools/kpi/k3.mjs` records both in `docs/KPI_LOG.md`.
- **Q2.41 Record counts.** Migration `0253_record_counts.sql`; job `records.counts` (queue
  `bulk`, schedule every 600 seconds) writes the live count of every json type of the tenant;
  `countLiveByType(tx)` is exported by `@erp/records`. Staff procedure `recordStorage.tenant`
  (permission `tenants.read`) and the section "Record storage" on the tenant page of
  `apps/admin` show the state, the counts and the fields being filled.
- **Q2.42 The index serves ranges and text.** The lookup plan takes the ordering comparisons on
  a ready number, date or date-time field when the range holds at most 20,000 entries. Fields of
  type text, email, phone and URL can be flagged; their entry is the first 200 characters in
  `v_text`, used for `eq` and `in` only, never for a sort. `suggestIndex(view, query)` lists the
  fields whose ready index would end a `scan`. With `RECORD_INDEX=off` and on, every query of
  the comparison tests returns the same rows in the same order.
- **Q2.43 The guard.** Constants and rules of design 2.17 and section 4 (`guard.ts`). On a type
  with 25,000 or more live records (by `tenant.record_counts`; no row counts as 0), a guarded
  query is stopped after 2 seconds with `QueryLimitError` `QUERY_TOO_SLOW`, and a guarded list
  that finishes carries `notice`. From 50,000 a guarded list with a suggestion is refused before
  it runs, with `FILTER_NOT_INDEXED`, or `FILTER_INDEX_FILLING` when the field is flagged and
  not ready; the error names the field and no count. Below 25,000 nothing changes. The API
  answers 422 with the code and the field; the list, board, chart and figure blocks show the
  catalog texts of design section 4.
- **Q2.44 Capped count.** A `count` measure without `groupBy` reads at most 10,001 rows and
  returns 10,000 with `capped: true` beyond that; blocks show "10,000+" from the catalog.
  Grouped counts, sums and averages are unchanged.
- **Q2.45 The fill runs on the queue.** Job `records.index.fill` (queue `bulk`) calls
  `fillRecordIndex` with a 5-second budget and returns `again` until every flagged field of the
  tenant is ready; it is subscribed to `config.published` and has a schedule every 3,600
  seconds. The entry `record-index-fill` is gone from the `jobs` list of `cron.ts`. A fill of
  100,000 records finishes without a single run over 20 seconds, in the worker and in drain
  mode; a save during the fill is not lost from the index, in both layouts.
- **Q2.46 Isolation.** Every attack case of design section 5 (T02B) exists and passes, in both
  layouts where the layout matters. `packages/db/test/partitions.test.ts` covers schema
  `tenant_part`. Each new tenant table has its row factory, its extras line and its K1 case; the
  two jobs have their K1 cases.
- **Q2.47 Measured and written down.** `pnpm perf:writes` records the time of a save with 0, 3
  and 6 flagged fields in both layouts in `docs/KPI_LOG.md` (KS4). `docs/HUMAN_TODO.md` has the
  lines of design section 8 that concern T02B (run `pnpm db:online` after a deployment and
  confirm with `pnpm db:storage status`; measure K3 on the real host through the pooler).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0, in both layouts; every tenant table, procedure and job covered | `pnpm kpi:k1 --gate`, `pnpm test:legacy` |
| K2 permission matrix | 100 %, in both layouts | `pnpm kpi:k2 --gate`, `pnpm test:legacy` |
| K3 list and total at 2,000,000 records | list p95 at most 300 ms, total at most 1,000 ms, in the split layout | `pnpm kpi:k3 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 requests | `pnpm kpi:k4 --gate` |
| KS1 the switch under load | 0 failed of at least 5,000 requests, 0 repaired rows, tables equal | `pnpm rehearse:split` |
| KS2 the split of 2,000,000 records of one tenant | at most 20 minutes; longest exclusive lock at most 500 ms | `pnpm kpi:k3` (first run after `pnpm perf:seed`) |
| KS3 the guard | refusal within 100 ms; stop within 2.5 s | `pnpm test packages/records/test/guard` |
| KS4 cost of a save with flagged fields | recorded, no target | `pnpm perf:writes` |
| K5 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

## What changes for people using the app

The switch is not noticed: a save of one workspace may wait some milliseconds, once. On a type
with 25,000 or more records a list that no index can serve shows a note and is stopped after 2
seconds; from 50,000 it is refused with a message that names the field to index, or says that
the field's index is being prepared. A count above 10,000 shows as "10,000+". Text, email,
phone and URL fields can now be flagged. Staff see "Record storage" on a tenant's page.

## Frozen clauses changed

- `docs/contracts/records.md`: §1.1, §1.3, §1.4, §1.7 (the split table, its indexes,
  `data_long`, protected parts), §2.4 (text types; the flag decides from 50,000 records), §5
  (long text), §6.2 (`notice`), §6.7 (`capped`), new §6.13 (the guard), §7.2
  (`insertRawRecord`).
- `packages/records/test/contract/storage-layout.test.ts`: also pins `records_v2`.
- `docs/contracts/tenancy.md`: §1.4 (schema `storage`, `SELECT` on `storage.defaults`), §4.1
  (storage state on `tx`; the shared lock), §8 (`forEachTenant` option `all`), §9
  (`RECORDS_TEST_LAYOUT`).

Wording: design section 6. Each change has a record line in `docs/DECISIONS.md` and an
independent review. Where T01B or T03 changed the same file, the merged file gets a merge
record line (`autobuild/CHAIN.md`, rule 6).

## Out of scope

- Dropping, emptying or renaming `tenant.records` or `tenant.record_index`.
- Typed tables (`tenant.rt_*`), the search index, files: untouched.
- A held publish (F4 builds its own); the index for totals and reports (S9); slot columns;
  moving one very large type to its own table (S10); sizes per tenant (S10).
- Moving existing long-text values in bulk: a value moves when its record is next saved.
- Splitting the side tables of part 3.
- The measurement on the hosted database (a line in `docs/HUMAN_TODO.md`).

## Decisions taken by default

- The 32 parts live in schema `tenant_part`, not in `tenant`, so the frozen catalog tests keep
  examining one table per kind of data.
- The state is per tenant and read in every transaction; nothing about it is cached in a process.
- A fresh database starts in the split layout; only a database that held records starts in
  `legacy` and is moved by the online step.
- Tests run in the split layout by default and in `legacy` through `pnpm test:legacy`, until a
  later track removes the old layout.
- A field nobody can index is never refused, only stopped after 2 seconds.
- The count of a type is up to 10 minutes old; a type that grew past a threshold meanwhile is
  still bounded by the transaction deadline.
- The fill is started by `config.published`; the hourly schedule is only a safety net.
- `pnpm db:storage revert` blocks the tenant's saves while it runs; it is an emergency tool.

## Step outline

Tier and effort are suggestions. Fable is used only for the independent reviews of changes to
tenant isolation; those steps come first where their dependencies allow. No step is a design
step: the forks are decided in the design.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T02BS01 | Storage state, the lock and the triggers | build | `0250_records_storage_state.sql`, `packages/db/src/storage.ts`, the prologue and `currentTenantStorage()` in `tenant-db.ts`, `createTestTenant` with `RECORDS_TEST_LAYOUT`, extras and row factories, `packages/db/test/storage-state.test.ts`, `tenancy.md` §1.4, §4.1, §9 with record lines. Proven by `pnpm db:migrate`, the test, `pnpm test:contract` | opus, high | fable, high (isolation: the transaction prologue) | Q2.30, Q2.31 |
| T02BS02 | The split tables | build | `0251_records_v2.sql`, `0252_record_index_v2.sql`, extras and row factories, `packages/db/test/partitions.test.ts`, the twin tests, `storage-layout.test.ts` and `records.md` §1.1, §1.3, §1.7 with record lines. Proven by `pnpm db:migrate`, `pnpm check`, `pnpm test:contract` | opus, high | fable, high (isolation: new tables and a new schema for tenant data) | Q2.32, Q2.33 |
| T02BS03 | The record store on both layouts | build | `tableOf`, `rowColumns`, `indexTableOf`, `fieldSql` and saves for `data_long`, `insertRawRecord`, check `record-tables` with fixtures, `pnpm test:legacy`, the two-tenants test, the `explain` test, `records.md` §1.4, §5, §7.2 with record lines. Proven by `pnpm test:contract`, `pnpm test:contract:indexed`, `pnpm test:legacy`, `pnpm check:selftest` | opus, high | opus, high | Q2.34, Q2.35, Q2.38 |
| T02BS04 | The online step | build | `packages/db/src/records-split.ts`, `packages/db/online/0250_records_split.ts`, `forEachTenant` option `all`, `packages/db/test/records-split.test.ts` (stop and resume at every stage, writers and a fill during the copy, a tenant created meanwhile, a closed tenant), `tenancy.md` §8 with its record line. Proven by the test and `pnpm db:online` run twice | opus, high | fable, high (isolation: the migrator copies tenant data) | Q2.36 |
| T02BS05 | Status and revert | build | `tools/db/storage.mjs` (`pnpm db:storage`), the revert in `records-split.ts`, its test. Proven by the test | opus, medium | opus, high | Q2.37 |
| T02BS06 | The rehearsal of the switch | build | `tools/rehearse/upgrade.mjs --split`, `pnpm rehearse:split`, suite `rehearse:split` in `tools/accept/suites.json`, the comparison of tables with API answers. Proven by `pnpm rehearse:split`, `pnpm kpi:k4 --gate` | opus, medium | none | Q2.39 |
| T02BS07 | K3 through the split | build | `tools/perf/seed.ts` (default `legacy`, step state cleared), `tools/kpi/k3.mjs` (split time and longest lock in the log row; a longer timeout for the first run). Proven by `pnpm perf:seed`, `pnpm kpi:k3 --gate` | sonnet, high | none | Q2.40 |
| T02BS08 | Record counts | build | `0253_record_counts.sql`, `countLiveByType`, `packages/server/src/jobs/records-counts.ts` with its schedule and K1 case, `recordStorage.tenant` with its staff matrix rows, the section on the tenant page, catalog text. Proven by `pnpm test packages/server`, `pnpm test packages/server-admin`, `pnpm kpi:k2 --gate` | opus, medium | opus, high | Q2.41 |
| T02BS09 | The index serves ranges and text | build | `index-plan.ts`, `index-entries.ts`, `suggestIndex`, the comparison tests extended, `records.md` §2.4 (text types) with its record line. Proven by `pnpm test packages/records`, `pnpm test:contract:indexed`, `pnpm test:legacy` | opus, high | opus, high | Q2.42 |
| T02BS10 | The guard | build | `packages/records/src/store/guard.ts`, `QueryLimitError`, `notice`, the API mapping, block texts, `packages/records/test/guard/*`, `records.md` §2.4, §6.2, §6.13 with record lines. Proven by `pnpm test packages/records/test/guard`, `pnpm test packages/blocks`, `pnpm test:contract` | opus, high | opus, high | Q2.43 |
| T02BS11 | Capped count | build | `totals.ts`, the measure schema in `packages/api-contract`, blocks, catalog, `records.md` §6.7 with its record line. Proven by `pnpm test packages/records`, `pnpm test packages/blocks` | sonnet, high | opus, high | Q2.44 |
| T02BS12 | The fill on the queue | build | `packages/server/src/jobs/records-index-fill.ts` (event, schedule, K1 case), the entry out of `cron.ts`, tests in worker and drain mode and in both layouts. Proven by `pnpm test packages/server/test/background`, `pnpm test:legacy` | opus, medium | opus, high | Q2.45 |
| T02BS13 | Isolation hardening | harden | The attack cases of design section 5 in both layouts, `packages/server/test/isolation/world.ts` and `tools/kpi/k1-selftest.mjs` on the seam. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test:legacy`, `pnpm kpi:k1:selftest` | opus, high | opus, high | Q2.46 |
| T02BS14 | The cost of a save | build | `tools/perf/writes.ts` (`pnpm perf:writes`), the rows in `docs/KPI_LOG.md`. Proven by `pnpm perf:writes` | sonnet, medium | none | Q2.47 |
| T02BS15 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:legacy,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,rehearse:split --strict` (suite `test:legacy` added), then `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T02BS16 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (the two layouts, the state, the split, the guard, counts), `docs/RUNBOOK.md` (`pnpm db:online` after a deployment, `pnpm db:storage`, revert, reading the guard's errors), `docs/HOWTO.md` (a table that names records must use the seam), `docs/HUMAN_TODO.md` (design section 8), `docs/BUILD_REPORT.md` | sonnet, high | none | Q2.47 |

Order and dependencies: T02BS02 needs T02BS01; T02BS03 needs both; T02BS04 needs T02BS03;
T02BS05, T02BS06 and T02BS07 need T02BS04. T02BS08 needs only T02BS01 and may run beside the
split steps. T02BS09 needs T02BS03; T02BS10 needs T02BS08 and T02BS09; T02BS11 and T02BS12 need
T02BS03. T02BS13 and T02BS14 come after every build step.
