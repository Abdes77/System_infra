# Design of part 32: pre-computed totals and a reporting copy (S9)

Work group S9 of `docs/plan/ROADMAP.md`, one of the groups that wait for a trigger
(`docs/plan/BUILD_ORDER.md`, "Groups that wait for a trigger"; trigger: the first dashboard over a
record type with 50,000 or more records). Written 8 December 2026 for the unattended build.
Migration numbers `3200` to `3299` (`autobuild/CHAIN.md`, rule 1); requirement ids `Q32.<n>`.

The part is four tracks. Each has its own spec under `autobuild/specs/<id>/SPEC.md`.

| Track | What | Needs | Steps | Migrations | Requirements |
| --- | --- | --- | ---: | --- | --- |
| TS9A | The reporting copy: a read-only handle on a replica of the tenant database, with lag check and fallback; the CSV export reads from it; a local standby for tests | nothing unmerged | 9 | none | Q32.1 to Q32.9 |
| TS9M | The totals matcher and planner: pure code that decides exactly when stored totals may answer a query for a caller, and which stored totals to keep | nothing unmerged | 7 | none | Q32.10 to Q32.17 |
| TS9B | Stored totals in the record store: tables, building and upkeep from the change log, answers, the builder's note, staff section | TS9M, T02B, T06A | 18 | tenant `3200` | Q32.20 to Q32.41 |
| TS9C | Report pages on stored totals, and report exports from the reporting copy | TS9A, TS9B, T10B | 8 | none | Q32.50 to Q32.57 |

No online step: nothing existing is converted. Stored totals are built by a background loop that
keeps its own position and can stop and resume at any point (2.9); the feature key starts off.

Words used below:

- **Stored totals** (the roadmap's "pre-computed totals", decision 022's "rollup"): small rows
  that hold, for one record type, a count and the sums of some fields per time bucket and per
  combination of up to four field values.
- A **rollup** is one definition of stored totals: a type, a date field and its **grain** (the
  bucket: a day for a date field, an hour for a date-time field, or none), up to four
  **dimensions** (fields whose values are kept), and up to ten **measured fields**.
- A **member** is one record's contribution to a rollup: its bucket, its dimension values, its
  measured values and its version. Members let an update subtract what the record gave before.
- The **change log** is `tenant.change_log` of part 6 (track T06A): one row per record write with
  the writing transaction's number (`txid`). The **horizon** is the lowest transaction number
  that may still be running; every transaction below it has ended (part 6, 2.2).
- The **reporting copy** is a read-only replica of a tenant database, continuously updated by the
  database host (Neon "read replica"), used only for reading.
- **Constraints**: the reduced form of a condition: per field, a set of allowed values or a range.

## 1. What this part delivers, and what stays out

A dashboard over a record type with hundreds of thousands of records answers in milliseconds:
the record store answers a total from stored totals whenever the result is provably the same as
the one it would compute over the records the caller may read, and otherwise computes it over
the records as today. Which stored totals exist is decided by the platform from the published
pages (every figure, chart and report block over a large type) and the roles that read the
type; a background loop builds them from the existing records and keeps them up to date from
the change log, within seconds. A figure answered from stored totals says how recent it is. An
author previewing a page sees, on each block that is still computed on the records of a large
type, why (for example "a role's read rule cannot use stored totals"). Staff see the stored
totals of a tenant, and can create, rebuild or switch them off. Heavy reads (report exports and
the CSV export) run on the reporting copy, so they do not slow down people at work, and say up to
when their data reaches; without a reporting copy, or when it lags, they read the database as
today.

Stays out: a separate analytics database (decision 022, "Triggers for adding more"); totals over
other records inside a formula (T07D's stored computed fields); approximate answers of any kind
(decision 012, side door 6: never "approximately right"); stored totals for interactive lists
(only `totals`); a tenant-facing screen to define stored totals (staff and the planner decide,
the builder only explains); running interactive totals or lists on the reporting copy; the
Canadian or North American replicas (they follow S6/S7: one variable per database id).

## 2. Design decisions

### 2.1 Tracks

**Fork.** One track (as `autobuild/tracks.json` has it, needing T02B and T10B) or several.
**Choice:** four. The reporting copy touches `@erp/db` and the CSV export, which exist on `main`
today: TS9A starts now. The matcher and planner are pure functions over expressions, roles and
block settings that exist on `main`: TS9M starts now, and its property tests prove the part that
carries the permission risk before any table exists. TS9B needs the record counts, the guard and
the table seam of T02B and the change log of T06A. Only the report-specific work needs T10B
(TS9C). **Rejected:** one track (about 40 steps behind T10B, which itself waits for six tracks);
putting the report exports into TS9A (they do not exist before T10B).

### 2.2 Where stored totals live: tables in the tenant schema, not a configuration kind

Decision 022 decides "rollup tables maintained by a background job". Choice of where the
**definitions** live: rows of `tenant.totals_rollups`, written by the planner and by staff,
not a configuration object kind. **Reason:** a definition is derived from the pages and roles,
not authored; a new configuration kind changes `configuration.md` §1.2 (unknown kinds refused),
needs drafts, publish and rollback for something no tenant edits, and the builder would have to
show it. **Rejected:** a configuration kind `totalsRollup`; definitions kept in memory (lost at
every restart, and the worker and the API must agree).

### 2.3 Which stored totals exist: planned from the published pages and the roles

**Fork.** (a) From the published pages, by reading the settings of the blocks that ask for
totals; (b) from the queries actually asked (a log of "demand"); (c) only by hand.
**Choice:** (a), with (c) for staff. A pure function `planRollups` (TS9M) takes the **shapes**
of the published blocks over large types and the read rules of the roles, and returns the
rollups to keep. A shape is what a block will ask: type, date field, dimension fields, measured
fields. Each block type that asks for totals registers a small extractor
(`defineTotalsShapes(blockType, extract)` in `packages/server/src/totals/shapes.ts`): `figure`
and `chart` in TS9M, the five report blocks of T10B in TS9C. **Reason:** stored totals are ready
before the first person opens the page; the plan is the same on every run for the same
configuration, so it can be tested; nothing is written while a person reads. **Rejected:** (b)
needs a write during a read request (a read-only transaction; an unpaid tenant in read-only mode;
an audit row per query) or a store outside the tenant; (c) alone leaves tier-1 tenants, whose
dashboards come from the template, without stored totals.

Planning runs on event `config.published` and once a day per tenant (2.9), only for types with
at least `TOTALS_PLAN_FROM = 40,000` live records in `tenant.record_counts` (T02B), so totals are
ready before the guard of T02B starts at 50,000.

### 2.4 Exactness: a stored answer only when it equals the live one

Decision 012 (side door 6) and decision 022: a stored total is used "only when the user's row
scope maps exactly onto the rollup's dimensions and the measured field is visible". Choice of how
"exactly" is proven: the caller's read condition (`policy.types[type].read.when`, the union of
their roles, permissions.md §2.2) and the query's filter are each reduced by `toConstraints`
(TS9M) after every variable is replaced by its value. The reduction accepts only:

| Node | Becomes |
| --- | --- |
| `and` (any depth) | the intersection of its children; `and` of none: no constraint |
| `eq` field, value (either order) | the set `{value}` on that field |
| `in` field, values | the set of the values (null entries dropped, as records.md §4.5) |
| `or` whose children all reduce to sets on one and the same field | the union |
| `gte`, `gt`, `lt`, `lte` field, value on a `date`, `dateTime` or `number` field | a range on that field |

Anything else makes the whole condition **not reducible**: `not`, `ne`, `contains`,
`startsWith`, `empty`, `hasAny`, `hasAll`, a field compared with a field, an `or` over two
fields, `or` of none, a money field, and every variable whose value is missing or does not fit
the field's class by records.md §4.3 (live, it would count as null; the reduction does not try to
reproduce that, it gives up). A literal or variable value is checked with the same "fits the
class" rule as a literal of records.md §4.3. A node kind, operator or query member the code does
not know is not reducible (so a later expression version, or T12C's new variables, falls back to
the live path until someone extends the reduction and its tests).

A rollup answers a query for a caller only when, for the intersection of the two reductions:

1. every field with a set is a dimension of the rollup;
2. every range is on the rollup's date field and falls on bucket boundaries: for a `date` field
   any range (bounds are whole days; `gt D` starts at the next day, `lte D` ends after `D`); for a
   `dateTime` field `gte` and `lt` at whole UTC hours only (`gt`, `lte` and other instants are
   not aligned); an `eq` or `in` on the date field of grain `day` is a set of days; on grain
   `hour` it is not aligned;
3. every group key (`groupBy`, and `thenBy` once T10B exists) is a dimension without a period,
   or the date field with a period (grain `day` or `hour`; a `date` field without a period also
   when the grain is `day`);
4. every measured field of the query is a measured field of the rollup (a `count` needs none);
5. the rollup is `live`, its definition hash matches the current schema (2.7), and it is fresh
   (2.10).

Because each accepted node means exactly "the stored value of the field is one of these" or "lies
in this range", and the stored dimension and bucket values are computed with the same `fieldSql`
expression the live query uses, the rows counted are the rows the live query would count. The
caller's own field rules are applied before any of this: a hidden field in a measure, a group or
the filter is refused by `readAccess` exactly as today (permissions.md §3.5), so a refusal never
depends on whether stored totals exist. The read condition may use a hidden field, and so may a
rollup's dimension; that changes nothing, because the answer equals the live answer, which also
applies the condition over hidden fields (permissions.md §1.5). **Rejected:** answering for a
superset scope and subtracting (approximate under concurrency); mapping only a fixed list of
scope shapes (decision 012's list) by name (the reduction covers "owner is the user", "unit in
the user's units" once such a variable is a value list, "entity is one of", and comparisons with
constants, and refuses the rest by construction).

The proof is by tests, not by argument alone: TS9M checks `toConstraints` against `evaluate`
(records.md §4.7) on generated expressions and records (Q32.11); TS9B runs every totals case of
the frozen `store-cases.json` and a permission matrix through stored totals and compares with the
live answer (Q32.33, Q32.34).

### 2.5 Buckets: a day for a date field, an hour for a date-time field

**Fork.** Days only (decision 022 says "per day") or finer buckets for date-time fields. Report
blocks send a date-time range as instants at midnight in the person's time zone (part 10, 2.23),
which is not a UTC day boundary in Europe; grouping by period of a date-time field is computed in
UTC (records.md §6.7). **Choice:** grain `day` for a `date` field, `hour` (UTC) for a `dateTime`
field (custom, `createdAt`, `updatedAt`), `none` for a rollup without date field. **Reason:**
whole-hour time zones (all of the EU and North America) then get exact answers for local-midnight
ranges, and UTC periods are sums of UTC hours. **Rejected:** UTC days for date-time fields (no EU
report would ever match); a bucket in the tenant's time zone (UTC periods could not be answered);
15-minute buckets (four times the rows for the few half-hour zones). A rollup that saves too
little (more than one row per four members once it has 10,000 members) is switched off with
reason `no_saving` (2.9), so a fine grain cannot cost more than it saves.

### 2.6 Values stored: counts and per-currency sums with their counts

A row holds `n` (records) and `v jsonb` = `{ "<field>": { "<currency>": [sum, count] } }`, the
currency key `""` for a number field. `count` is the number of records with a value, needed for
`avg` and for the "no value" rules of records.md §6.7 (a sum of 0 when no value, an average null;
money lists only currencies with a value). Sums are PostgreSQL `numeric`, added by a pure SQL
function `tenant_fn.totals_add(a jsonb, b jsonb, sign int)` and the aggregate
`tenant_fn.totals_sum(jsonb)`, so no number passes through JavaScript and sums are exact in any
order. An ungrouped `count` answered from stored totals is exact and never `capped` (T02B caps a
live count at 10,000 because counting is costly; here it is free).

### 2.7 Validity: a definition hash

`def_hash` = SHA-256 of the canonical JSON of `{ typeId, storage, table, grain, dateField:
[id, fieldType], dims: [[id, fieldType]…], measures: [[id, fieldType]…] }` from the current
schema. A publish that removes a field, changes its type or moves the type to its own table (S10)
changes the hash: the store stops using the rollup at once (rule 5 of 2.4), and the planner
rebuilds it under a new id. A change of choice options needs nothing: the order of groups is
computed from the current configuration at answer time.

### 2.8 Upkeep from the change log, not from outbox events

The roadmap says "kept up to date from the outbox". **Fork.** One queue job per record event
(T02A's `onEvent('record.*')`), or reading the change log of T06A by position. **Choice:** the
change log. **Reason:** it is ordered by transaction number with a horizon, so a reader that
keeps a position misses nothing and reads nothing twice (part 6, 2.2); one pass reads up to
1,000 changes in one statement on index `(tenant_id, txid)`; and it gives an exact freshness test
at answer time (2.10). Events would add a queue job to every record write of every tenant,
including the ones without stored totals, and give no position to test freshness against.
**Rejected:** events; a trigger on the record tables (it would repeat `fieldSql` in PL/pgSQL and
slow every save); updating stored totals inside the save (every save of a type would wait on the
same "today" row).

**What the change log does not show:** writes by the migrator (the split of T02B, S10's move, S6's
copy). Those keep ids, versions and values, so members stay right; a move between databases bumps
the tenant's feed epoch (part 6, 2.2), which makes every rollup of the tenant rebuild (2.9). The
daily check (2.11) catches anything else.

### 2.9 The loop that builds and keeps stored totals

One job, `totals.sync` (queue `bulk`, feature `totals.rollups`), runs per tenant that has
rollups, again and again: each run does at most 5 seconds of work and returns
`again: { afterSeconds: 0 }` while work is left, else `again: { afterSeconds: 20 }`
(`TOTALS_SYNC_SECONDS`). It stops when the tenant has no rollup in `building` or `live` and no
data of a switched-off rollup left to delete.

**Only one loop per tenant**, without a heartbeat write: `tenant.totals_sync.generation` is a
number; the loop's payload carries the generation it was started with; a run whose number is not
the current one returns without `again`. Starting the loop means: raise the generation, then
queue `totals.sync` with the new number, in the same change. The planner starts it on every run
(so a loop that died is replaced at the latest the next day, and at once on a publish), and so do
the staff actions. **Rejected:** a schedule every minute for every tenant (thousands of empty
jobs a minute at scale); a heartbeat row written every pass (an audit row every 20 seconds per
tenant).

**A pass**, under the transaction-level advisory lock `hashtextextended('erp.totals:' ||
tenant_id, 0)`, which every write to the totals tables of the tenant takes, in this order:

1. **Checks.** For each rollup in `building` or `live`: the tenant's feed epoch differs from the
   rollup's `epoch`, or `synced_at` is older than 12 days (the change log keeps 14), or the
   definition hash differs from the current schema: **rebuild** (below).
2. **Upkeep.** For each such rollup, read the horizon `H` once, then the change-log rows of the
   rollup's type with `cursor_txid <= txid < H`, ordered by `(txid, id)`, 1,000 at a time, and
   apply their record ids (below). After each batch `cursor_txid` = the `txid` of the batch's last
   row (every smaller number is done); at the end `cursor_txid = H` and `synced_at` = the time `H`
   was read. A pass that found nothing writes only when `synced_at` is older than 10 minutes, so
   an idle tenant writes about six small changes an hour and the freshness test stays cheap.
3. **Building.** For each rollup in `building`: records of the type in order of id after
   `backfill_after`, 1,000 per batch (live rows only), applied the same way. At the end: state
   `live`; if `member_count >= 10,000` and `row_count * 4 > member_count`: state `disabled`,
   reason `no_saving`.
4. **Deleting.** For each rollup in `disabled` or `failed` that still has members or rows: delete
   up to 5,000 of each per batch.

**Applying a set of record ids** to rollup `R` (`applyRecords`, one transaction): read the live
rows of those ids from `tableOf(type)` with, per row, `version`, the bucket, the dimension values
(`to_jsonb(<fieldSql>)`, JSON `null` when empty) and `v`; read their members. A record changes
the rollup when it has a row and no member, a member and no row, or a row with a higher version
than its member. For those: add `+row` and `-member` to the stored rows of their keys
(`insert … on conflict do update`, `n = n + Δn`, `v = totals_add(v, Δv, 1)`), delete stored rows
whose `n` reaches 0, write or delete the members, adjust `row_count` and `member_count`. Because
of the version rule and the lock, applying the same ids twice, or by the loop and the building
batch in either order, gives the same result. The bucket is `coalesce(<date>::timestamp at time
zone 'UTC', '-infinity')` for grain `day`, `coalesce(date_trunc('hour', <dateTime> at time zone
'UTC') at time zone 'UTC', '-infinity')` for `hour`, `'-infinity'` for `none`. A record without a
date value lies in bucket `-infinity`: no range includes it and a period groups it under `null`,
as live.

**Rebuild** = in one change: the old rollup becomes `disabled` with a reason (`epoch`, `horizon`,
`config`, `mismatch`, `staff`) and a new row with the same definition, a new id, state
`building`, `cursor_txid` = the current horizon and the current epoch is inserted. The new rollup
is upkept from its cursor while it is built; the old one's data is deleted by step 4. A rollup is
never answered from while `building`.

All writes of the loop go through `commitChange` (`ctx.commit`): action `totals.sync`, object
`{ kind: 'totals_rollup', id }`, audit detail with counts only (`{ applied, built, deleted,
cursor }`), one event `totals.synced` (no subscriber). Each batch is one change.

### 2.10 Freshness at answer time

In the same read transaction as the answer, the store asks whether the change log holds a row of
the type with `txid >= cursor_txid` (`exists`, on index `(tenant_id, txid)`). None: the stored
totals hold every committed change: `computedAt` is the transaction's time. Some, and `synced_at`
is at most `TOTALS_MAX_AGE_SECONDS = 120` seconds old: `computedAt = synced_at` (every change
committed before it is in). Older: the query is answered live (advice `behind`). So a stored
answer is never older than two minutes and normally under 30 seconds (KT3), which is in line
with decision 022's "a figure on screen can be up to a minute old; the block shows when it was
computed". A `fresh: true` request (T06A) skips only T06A's memory, not stored totals: the
person's own last save may be missing for up to the loop's period, and the figure says so by its
time.

### 2.11 The daily check

Job `totals.check` (queue `bulk`, schedule every 86,400 seconds, feature `totals.rollups`), per
live rollup, within the 5-second budget with `again`: (1) the stored rows equal the sum of the
members, compared in slices of buckets; (2) the members of the next 2,000 records after
`check_after` (keyset by record id, wrapping) equal the contribution computed from the records
(`TOTALS_CHECK_RECORDS`). A difference: rebuild with reason `mismatch` and the log line
`totals.mismatch` (`{ tenantId, rollupId, kind }`, ids only). It writes only `checked_at` and
`check_after` (one change per rollup per day) or the rebuild.

### 2.12 Advice to the author, not to everyone

The record store gains the option `explainTotals`. With it, a totals result computed live on a
type that has a rollup or at least 40,000 live records carries `advice: { reason }`, one of
`preparing` (a matching rollup is building), `behind` (2.10), `scope` (the caller's read rule is
not reducible, or needs a field that is not a dimension), `filter` (the filter is not reducible,
names a field that is not a dimension, or a range not on bucket boundaries), `group`, `measure`,
`none` (no rollup of the type). The server sets the option only for a preview request
(`x-erp-preview`, `customize` grant, as `packages/server/src/context.ts` already decides). The
blocks show it as a short note under the figure, chart or report block, from the catalog, so the
author sees it while designing (decision 022: "the builder says so when the page is designed, not
when a user opens it"). The advice is the reason only: no value, no count, no field. **Rejected:** advice for every user (a
person who cannot change the page learns nothing useful); a separate builder procedure (the
preview already asks the same query as the role it previews).

### 2.13 The reporting copy: an option of `getTenantDb`, configured per database id

**Fork.** A new export (`getReportingDb`) or an option of `getTenantDb`. **Choice:**
`getTenantDb(tenantId, role?, opts?: { copy?: 'reporting' })`. **Reason:** `CLAUDE.md` says
tenant data only through `getTenantDb(tenantId)`; an option keeps that literally true and keeps
one place that sets up a tenant transaction (tenant, time limit, and whatever T02A, T02B and TS6A
add to the prologue). **Rejected:** a second export (a second entrance to tenant data to review
forever); the reporting copy as a role (`erp_report`): a Neon read replica serves the same roles
as its primary, so a role adds nothing but grants.

Configuration: `REPORTING_TENANT_DATABASE_URL` for database `main` and
`REPORTING_TENANT_DATABASE_URL_<ID>` for others, the URL of `erp_client` on the replica.
Honoured only for role `client` (the worker and the client API); any other role reads the
database itself. Without a variable the handle reads the database itself: decision 022's "until
then they run on the main database inside the same limits". When TS6A's registry is merged the
variables still work (an environment variable wins there too, part 30, 2.2); storing replica URLs
in the registry is left to a later track (section 11).

**Lag and fallback.** `reportingState(databaseId)`, cached 10 seconds per process: on the
database itself `select pg_current_wal_lsn()` (no tenant set), then on the replica `select
pg_is_in_recovery(), pg_last_wal_replay_lsn(), pg_last_xact_replay_timestamp()`. Caught up (replay
position at or past the primary's): lag 0, `asOf` = the time of the check. Else lag = now minus
the replay timestamp. Not in recovery (the stand-in, 2.15): lag 0. A lag above
`REPORTING_MAX_LAG_SECONDS` (default 300), an error, or a connection failure: the read runs on the
database itself and the log line `reporting.fallback` (`{ databaseId, reason }`) is written. A
read cancelled on the replica by a recovery conflict (SQLSTATE `40001` with "conflict with
recovery") is run once more on the database itself. Statement time limit on the replica:
`REPORTING_STATEMENT_TIMEOUT_MS` (default 30,000), the longer limit of decision 005; T02A's
transaction deadline still applies.

**What the transaction says.** `TenantReadTx` gains optional `source: 'reporting' | 'main'` and
`asOf: Date` (set on every handle made with the option; `main` and the transaction's time when it
fell back). A file made from it says "Data as of <asOf>".

**Read-only by construction.** A handle made with the option has no write path: `commitChange`
rejects it with `TypeError` (`runWriteTransaction` finds `copy` in the handle's context), before
any SQL. Its transactions are `READ ONLY` like every read (tenancy §4.1).

### 2.14 What reads from the reporting copy

- `records.exportCsv` (up to 50,000 rows in a request today): its store is built on the reporting
  handle with the caller's own schema, policy and actor; the result gains `asOf` (TS9A).
- The report exports of T10B (`reports.export.pdf`, `reports.export.xlsx`): a store of the person's
  export access (`exportAccess`, T12D: what they may read and export, not all they may read) is
  built on the reporting handle; output rows are still written on the database itself; the file
  carries "Data as of" (TS9C).
- Nothing interactive: lists, totals, search and print of one record read the database itself,
  because a person expects to see their own save. Stored-totals upkeep reads the database itself,
  because its position in the change log must match the records it reads.

### 2.15 A local stand-in, and a real standby for one test

Tests point `REPORTING_TENANT_DATABASE_URL` at the local test database with
`application_name=erp_reporting`, so a test can see which pool ran a read
(`current_setting('application_name')`) and inject the state probe for the fallback cases
(`setReportingProbeForTests`). One suite runs against a real hot standby: `pnpm db:replica
start|stop|status` (`tools/db/replica.mjs`) makes one from the local cluster with
`pg_basebackup -R -X stream` on port 5434 in `tmp/replica` (as the `postgres` system user, which
the local cluster's `pg_hba.conf` lets replicate over the local socket), and `pnpm test:replica`
starts it, runs `packages/db/test/reporting.replica.test.ts`, and stops it. That file is not in
the default `vitest` run (it is excluded in `vitest.config.ts`), so `pnpm test` never skips a
test. If the sandbox refuses the base backup, the step records it in `docs/HUMAN_TODO.md` and the
check runs on the hosted database (section 8).

### 2.16 Feature key, names, limits

- Feature `totals.rollups` (new, off): the planner, the loop and the check run, and the store
  answers from stored totals, only for a tenant that has it. Off: stored totals of the tenant are
  ignored and the loop deletes nothing (switching the key back on resumes). The reporting copy
  has no feature key: it is infrastructure, switched by the environment.
- Names start with `totals` (`CHAIN.md`, rule 3): tables `tenant.totals_*`, jobs `totals.plan`,
  `totals.sync`, `totals.check`, staff procedures `totalsRollups.*`, staff permission
  `totals.manage`, log lines `totals.*`, `reporting.*`, KPI ids `KT1` to `KT4`, `KR1`, `KR2`.
- Constants in `packages/records/src/rollup/constants.ts` (TS9M): `TOTALS_PLAN_FROM = 40000`,
  `TOTALS_MAX_DIMS = 4`, `TOTALS_MAX_MEASURES = 10`, `TOTALS_ROLLUPS_PER_TYPE = 8`,
  `TOTALS_ROLLUPS_PER_TENANT = 24`, `TOTALS_MAX_AGE_SECONDS = 120`, `TOTALS_SYNC_SECONDS = 20`,
  `TOTALS_BATCH = 1000`, `TOTALS_MIN_SAVING = 4`, `TOTALS_UNUSED_DAYS = 7`,
  `TOTALS_REBUILD_AFTER_DAYS = 12`, `TOTALS_CHECK_RECORDS = 2000`.

### 2.17 The plan, step by step (`planRollups`, TS9M)

Input: the shapes of the published blocks on large types; per type, the read rules of every
role (`RoleDef.rules[typeId].read`); the existing rollups. Output: the definitions to keep.

1. **Shapes.** A shape is `{ typeId, dateField: string | null, dims: string[], measures: string[]
   }` (measured fields; `count` needs none) or `unplannable` with a reason. An extractor finds
   dims in group keys without a period and in the reducible atoms of the block's own filter
   (2.4; variables are left as "some value"), the date field in group keys with a period, in
   range atoms and in a report block's `range` or `dateFieldId`. Two different date fields, or a
   filter that is not reducible: `unplannable`.
2. **Scope fields per role.** `scopeFieldsOf(read)`: `allow` without `when`: none; `when`
   reducible (with placeholder values for `user.id`, `now`, `today`): its fields; otherwise the
   role is `unmappable` (its people get the live path; advice `scope`).
3. **Groups.** Shapes of one type and one date field are merged in order of their number of dims
   (then their JSON, for a stable order): a shape joins the first group whose union of dims stays
   at most 4 and of measured fields at most 10; otherwise it starts a new group.
4. **Scope dims.** Each group adds the scope fields of the roles that read the type, the field
   needed by most roles first (then by field id), as long as the dims stay at most 4. A field
   needed by every role but dropped for lack of room makes the advice `scope` for those roles.
5. **Limits.** At most 8 rollups per type and 24 per tenant, the groups with more shapes first.
6. **Grain** from the date field's type (2.5).
7. **Diff.** A definition equal to an existing `building` or `live` rollup (same `def_hash`) is
   kept; a new one is inserted (`building`, cursor at the horizon); a `plan` rollup no longer in
   the plan gets `unneeded_since` and is switched off (reason `unused`) after 7 days unneeded;
   rollups of `source = 'staff'` are never switched off by the plan.

## 3. Data

### 3.1 Tenant migration `3200_totals_rollups.sql` (TS9B)

```sql
create table tenant.totals_rollups (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  date_field text,
  grain text not null,
  dims text[] not null default '{}',
  measures text[] not null default '{}',
  def_hash text not null,
  source text not null,
  state text not null default 'building',
  reason text,
  epoch int not null default 1,
  cursor_txid bigint not null,
  synced_at timestamptz,
  backfill_after uuid,
  row_count bigint not null default 0,
  member_count bigint not null default 0,
  unneeded_since timestamptz,
  checked_at timestamptz,
  check_after uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint totals_rollups_grain_check check (grain in ('day', 'hour', 'none')),
  constraint totals_rollups_date_check check ((grain = 'none') = (date_field is null)),
  constraint totals_rollups_dims_check check (cardinality(dims) <= 4),
  constraint totals_rollups_measures_check check (cardinality(measures) <= 10),
  constraint totals_rollups_source_check check (source in ('plan', 'staff')),
  constraint totals_rollups_state_check
    check (state in ('building', 'live', 'disabled', 'failed'))
);
create unique index totals_rollups_active_idx on tenant.totals_rollups
  (tenant_id, type_id, def_hash) where state in ('building', 'live');
select tenant_fn.protect('tenant.totals_rollups');

create table tenant.totals_rollup_rows (
  tenant_id uuid not null,
  rollup_id uuid not null,
  bucket timestamptz not null,
  k1 jsonb not null default 'null', k2 jsonb not null default 'null',
  k3 jsonb not null default 'null', k4 jsonb not null default 'null',
  n bigint not null,
  v jsonb not null default '{}',
  primary key (tenant_id, rollup_id, bucket, k1, k2, k3, k4)
);
select tenant_fn.protect('tenant.totals_rollup_rows');

create table tenant.totals_rollup_members (
  tenant_id uuid not null,
  rollup_id uuid not null,
  record_id uuid not null,
  version int not null,
  bucket timestamptz not null,
  k1 jsonb not null default 'null', k2 jsonb not null default 'null',
  k3 jsonb not null default 'null', k4 jsonb not null default 'null',
  v jsonb not null default '{}',
  primary key (tenant_id, rollup_id, record_id)
);
select tenant_fn.protect('tenant.totals_rollup_members');

create table tenant.totals_sync (
  tenant_id uuid primary key,
  generation int not null default 0,
  started_at timestamptz not null default now()
);
select tenant_fn.protect('tenant.totals_sync');
```

Then `tenant_fn.totals_add(a jsonb, b jsonb, sign int) returns jsonb` (`language sql` or
`plpgsql`, `immutable`, `parallel safe`, `security invoker`, `set search_path = pg_catalog`, reads
no table): for every field and currency of `a` and `b`, `[a.s + sign*b.s, a.c + sign*b.c]`,
leaving out entries whose count is 0 and fields left empty; and `create aggregate
tenant_fn.totals_sum(jsonb) (sfunc = tenant_fn.totals_add_1, stype = jsonb, initcond = '{}')`
with `totals_add_1(a, b) = totals_add(a, b, 1)`. `grant execute` on the three to `erp_client`,
`erp_admin`. The app roles keep the default privileges of schema `tenant` on the four tables (the
worker writes as `erp_client`).

`packages/db/test/client-role.extras.json` gains the four table lines (`SELECT, INSERT, UPDATE,
DELETE on tenant.totals_rollups` and the three others) and the three `EXECUTE on
tenant_fn.totals_*` lines; `packages/db/test/tenant-rows.ts` gains a row factory for each table;
`MOVE_POLICIES` of TS6D gains the four tables if TS6D is merged (`copy` for all four; the
destination rebuilds anyway after the epoch bump, so `skip` for rows and members is also correct;
choose `copy`, the simpler rule). `tenant_fn.purge_tenant` reads the table list and clears them.

**Existing tenants:** nothing changes until the feature is on; then the first planner run inserts
rollups in `building` and the loop builds them from the records. No record and no configuration
is touched. Turning the feature off leaves the rows in place, unused.

### 3.2 TS9A, TS9M, TS9C

No migration. TS9A adds environment variables only (`REPORTING_TENANT_DATABASE_URL`,
`REPORTING_TENANT_DATABASE_URL_<ID>`, `REPORTING_MAX_LAG_SECONDS`, `REPORTING_STATEMENT_TIMEOUT_MS`;
`.env.example` gains them commented, the `env-example` check sees them).

## 4. Server, API and client

### 4.1 TS9A: the reporting copy

**`packages/db`**
- `contract.ts`: `interface TenantDbOptions { copy?: 'reporting' }`; `TenantReadTx` gains
  `source?: 'reporting' | 'main'` and `asOf?: Date`.
- `env.ts`: `loadReportingUrls(env): Record<string, string>` (database id to URL, from the two
  variable forms; empty values count as unset).
- New `reporting.ts`: `reportingState(databaseId, env?): Promise<{ usable: boolean; lagSeconds:
  number | null; asOf: Date; reason?: 'not_configured' | 'lag' | 'error' }>` (cache 10 s),
  `setReportingProbeForTests(fn | null)`, constants `REPORTING_MAX_LAG_SECONDS_DEFAULT = 300`,
  `REPORTING_STATEMENT_TIMEOUT_MS_DEFAULT = 30000`.
- `tenant-db.ts`: `getTenantDb(tenantId, role?, opts?)`, `tenantDbFor(tenantId, role, env?,
  opts?)`; the context carries `copy`; `read` with `copy` and role `client` picks the reporting
  pool when `reportingState` is usable, runs the same prologue, sets the reporting statement time
  limit, sets `tx.source` and `tx.asOf`, and on a recovery conflict runs `fn` once more on the
  database itself; `runWriteTransaction` throws `TypeError('the reporting copy is read-only')` for
  such a handle.
- `index.ts` exports `TenantDbOptions` and `reportingState`.

**`packages/server`**: `procedures/csv.ts`: `exportCsv` builds its store with `getTenantDb(tenant
id, undefined, { copy: 'reporting' })` and the request's schema, policy and actor (a second
`createRecordStore` in the handler; the request context's store is not changed). The output gains
`asOf: string` (ISO) in `packages/api-contract/src/contract/records.ts` (optional member).
`records.importCsv` is unchanged (it writes).

**Tools**: `tools/db/reporting.mjs` (`pnpm db:reporting status`: per configured database id,
`configured`, `usable`, `lag`, `asOf`); `tools/db/replica.mjs` (`pnpm db:replica
start|stop|status`, 2.15); `pnpm test:replica`.

### 4.2 TS9M: matcher and planner (pure)

New folder `packages/records/src/rollup/`, entry `@erp/records/rollup-plan` (browser-safe, no
`@erp/db` import; `packages/records/package.json` `exports`):

```ts
type SetValue = string | number | boolean;               // a stored value of the field's class
type FieldConstraint =
  | { kind: 'set'; values: SetValue[] }                   // sorted, unique
  | { kind: 'range'; lo?: { v: string | number; incl: boolean }; hi?: { v: string | number; incl: boolean } };
type Constraints = Record<string /* field ref */, FieldConstraint>;
toConstraints(expr: Expr, scope: Scope, typeOfField: (ref: string) => FieldTypeKey | undefined): Constraints | null;
intersect(a: Constraints, b: Constraints): Constraints | 'empty';
holds(c: Constraints, row: RecordRow, type: RecordTypeDef): boolean;  // for tests

interface RollupDef { id: string; typeId: string; dateField: string | null; grain: 'day' | 'hour' | 'none';
  dims: string[]; measures: string[]; defHash: string; state: 'building' | 'live' | 'disabled' | 'failed';
  rowCount: number; memberCount: number }
interface GroupKey { field: string; period?: Period }
type Advice = 'preparing' | 'behind' | 'scope' | 'filter' | 'group' | 'measure' | 'none';
interface RollupPlan {                                    // what answer.ts turns into SQL
  rollup: RollupDef;
  buckets?: { from?: string; to?: string; days?: string[] }; // ISO instants, `to` exclusive; `days` for a set on grain day
  dimSets: { dim: 1 | 2 | 3 | 4; values: SetValue[] }[];
  groups: ({ dim: 1 | 2 | 3 | 4 } | { bucket: Period | 'day-key' })[]; // 0 to 2 keys, in query order
  measures: { fn: 'count' | 'sum' | 'avg'; field?: string }[];
}
matchRollup(input: { type: RecordTypeDef; filter: Constraints | null; read: Constraints | null;
  groupKeys: GroupKey[]; measures: Measure[]; rollups: RollupDef[]; unknownMembers: boolean }):
  { plan: RollupPlan } | { advice: Advice };
defHash(def: Omit<RollupDef, 'id' | 'defHash' | 'state' | 'rowCount' | 'memberCount'>, type: RecordTypeDef): string;
scopeFieldsOf(read: AccessRule | undefined, type: RecordTypeDef): string[] | 'unmappable';
planRollups(input: { types: RecordTypeDef[]; shapes: TotalsShape[]; roles: RoleDef[];
  existing: RollupDef[] }): { keep: string[]; create: PlannedRollup[]; unneeded: string[] };
```

`read: null` means the caller's read rule has no condition; `filter: null` no filter. A read rule
that is not reducible is passed as the marker `'unmappable'` (advice `scope`), a filter likewise
(advice `filter`). `unknownMembers` is true when the query has a member the matcher does not know
(for example `thenBy` before TS9C wires it): advice `group`, never a plan.

`packages/server/src/totals/shapes.ts`: `defineTotalsShapes(blockType: string, extract:
(settings: unknown, type: RecordTypeDef) => TotalsShape[])`, `totalsShapesOf(node: { type:
string; settings: unknown }, schema): TotalsShape[]` (unknown block type: none), and the
extractors of `figure` (filter, measure) and `chart` (filter, `groupBy`, measure). An extractor
reads settings defensively (a missing or odd member gives `unplannable`), never throws.

### 4.3 TS9B: stored totals

**`packages/records`**
- `src/rollup/maintain.ts`, entry `@erp/records/rollup-maintenance` (server only): `applyRecords(tx,
  rollup, type, ids)`, `syncRollup(tx, rollup, type, { horizon, budget })`, `buildBatch(tx, rollup,
  type)`, `purgeBatch(tx, rollupId)`, `checkSlice(tx, rollup, type)`, `readHorizon(tx)`,
  `tenantEpoch(tx)`. They read records with `tableOf(type)` and `fieldSql` and return counts only,
  never record values. Importers are limited by the new check `rollup-importers`
  (`tools/checks/rollup-importers.mjs`, allow list `tools/checks/rollup-importers.json`:
  `packages/server/src/jobs/totals-*.ts`, `packages/server/src/totals/*.ts`,
  `packages/server-admin/src/totals/*.ts`, `tools/kpi/totals.mjs`, `tools/perf/**`; tests are not
  scanned), entry `rollup-importers` in `tools/checks/index.json`, with selftest fixtures.
- `src/rollup/answer.ts`: `answerFromRollup(tx, plan, type, keyOrder)`: one statement over
  `tenant.totals_rollup_rows` filtered by `rollup_id`, bucket range or days, dimension sets
  (`k<i> = any($n::jsonb[])`), grouped by the plan's keys; a dimension key is cast from its JSON to
  the field's SQL type and ordered by the same `Key` rules as `totals.ts` (choice positions, ICU
  collation for text, nulls last); a period key is `case when bucket = '-infinity' then null else
  date_trunc(<period>, bucket at time zone 'UTC')::date end`; measures from `n` and `v` (money per
  currency through `jsonb_each`); the same 1,000-group limit and `truncated`.
- `src/rollup/directory.ts`: `rollupsOf(tx, typeId)` (the `building` and `live` rows of the type;
  read in the answer's transaction, never cached).
- `src/store/totals.ts`: after the query is validated exactly as today, when the store was created
  with `rollups: true`: reduce the filter (query scope) and the read rule (policy scope), call
  `matchRollup`, test freshness (2.10), and answer from `answerFromRollup` with `computedAt`;
  otherwise the live path as today, with `advice` when `explainTotals` and 2.12 apply. Both in
  one read transaction. `createRecordStore` options gain `rollups?: boolean` and
  `explainTotals?: boolean`.
- `src/contract.ts`: `TotalsResult.computedAt?: string`, `TotalsResult.advice?: { reason:
  Advice }`.

**`packages/server`**
- `context.ts`: `rollups: features.includes('totals.rollups')`, `explainTotals: preview`.
- `totals/plan-tenant.ts`: `planTenant(ctx: JobContext)`: feature, `tenant.record_counts` (types
  at or above 40,000), the published configuration (pages and roles, through the same loader the
  request context uses), the block walk with `totalsShapesOf`, `planRollups`, then one change
  that inserts, keeps and marks rollups, raises `totals_sync.generation` and queues
  `totals.sync` with it (`jobEvent`). Audit `totals.plan` `{ created, kept, unneeded, disabled }`.
- Jobs (one file each, listed in `registerServerJobs()`): `totals.plan` (queue `bulk`, feature
  `totals.rollups`, `onEvent('config.published')`, `defineSchedule({ name: 'totals.plan',
  everySeconds: 86400 })`); `totals.sync` (2.9); `totals.check` (2.11; schedule every 86,400
  seconds).
- `packages/api-contract/src/schemas/records.ts`: `totalsResultSchema` gains `computedAt:
  z.string().optional()` and `advice: z.object({ reason: z.enum([...]) }).optional()`.
- `packages/config/src/features.ts`: `{ key: 'totals.rollups', description: 'Totals of large
  record types answered from stored totals kept up to date in the background' }`.

**Client.** `packages/blocks/src/hooks.ts`: `TotalsState.computedAt?: string`, `advice?: { reason
}`; `packages/runtime/src/data/RuntimeDataProvider.tsx` passes them. New shared component
`packages/blocks/src/blocks/shared/TotalsNote.tsx`: "As of {time}" (`blocks:totals.asOf`, the
person's time zone, hours and minutes; shown only when `computedAt` is more than 60 seconds old,
so a current figure looks as today) and, when `advice` is present, `blocks:totals.advice.<reason>`
in a muted line with `role="note"`. Used by `figure` and `chart`. Texts:

| Key | English |
| --- | --- |
| `blocks:totals.asOf` | As of {time} |
| `blocks:totals.advice.preparing` | Stored totals for this block are being prepared; it is computed on the records meanwhile. |
| `blocks:totals.advice.behind` | Stored totals are catching up; this figure is computed on the records. |
| `blocks:totals.advice.scope` | A read rule of this role cannot use stored totals, so the figure is computed on every visible record. |
| `blocks:totals.advice.filter` | This filter cannot use stored totals. Use "is" or "is one of" on fields, and whole days or hours for dates. |
| `blocks:totals.advice.group` | This grouping cannot use stored totals. |
| `blocks:totals.advice.measure` | This measure is not in the stored totals yet; they are planned at the next publish. |
| `blocks:totals.advice.none` | This record type is large and has no stored totals yet; they are planned at the next publish. |

**Staff** (`packages/api-contract-admin`, `packages/server-admin/src/totals/`, feature
`admin.core`):

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `totalsRollups.tenant` | `tenants.read` | `{ tenantId }` | `{ feature: boolean, generation: number, rollups: [{ id, typeId, typeKey, dateField, grain, dims, measures, source, state, reason, rowCount, memberCount, syncedAt, checkedAt, createdAt }] }` |
| `totalsRollups.create` | `totals.manage` | `{ tenantId, typeId, dateField: string \| null, dims: string[] (0 to 4), measures: string[] (0 to 10) }` | `{ id }` |
| `totalsRollups.rebuild` | `totals.manage` | `{ tenantId, rollupId }` | `{ id }` (the new rollup) |
| `totalsRollups.setEnabled` | `totals.manage` | `{ tenantId, rollupId, enabled: boolean }` | `{ ok: true }` |

`create` checks fields against the published schema (groupable dims, number or money measures, a
date or date-time date field; else `{ path, code: 'invalid' }`) and inserts `source: 'staff'`;
enabling a `disabled` rollup is a rebuild; every write raises the generation and queues the loop,
through the tenant's write path as the admin role, with a staff audit row. Permission
`totals.manage` is new and held by role `owner` (`packages/api-contract-admin/src/roles.ts`).
Section "Pre-computed totals" on the tenant page (`apps/admin/src/views/tenants/`, components in
`packages/blocks-staff`), beside T02B's "Record storage": the table above, the three actions, and
a form to create one.

### 4.4 TS9C: report pages and exports

- `packages/server/src/totals/shapes.ts`: extractors for `report.table` (`filter`, `range`,
  `groupBy`, `thenBy`, `measures`), `report.pivot` (`rows`, `columns`, `measure`, `filter`,
  `range`), `report.chart` (`groupBy`, `seriesBy`, `measure`, `filter`, `range`), `report.compare`
  (`dateFieldId`, `measure`, `filter`). `report.list` and `report.params` ask for no totals.
- `packages/records/src/store/totals.ts` passes `thenBy` as the second group key to `matchRollup`
  and `answerFromRollup` (the `unknownMembers` refusal for `thenBy` goes); tests for every
  `thenBy` case of T10B's suite through stored totals.
- Report blocks in `packages/blocks/src/blocks/report/` use `TotalsNote`. In print and spreadsheet
  output, a block answered from stored totals adds "Figures as of {time}" in its caption
  (`reports:asOf`).
- `packages/server/src/reports/export.ts`: the person's store is created on `getTenantDb(tenantId,
  undefined, { copy: 'reporting' })`; the output row, the file and the notification are written as
  today on the database itself; the parameters part of the file (PDF `keyValues`, sheet
  "Parameters") gains "Data as of" from `tx.asOf` (`reports:dataAsOf`).
- Staff: `reporting.status` (permission `jobs.read`, feature `admin.core`), output `{ databases:
  [{ id, configured, usable, lagSeconds, asOf, reason }] }`, shown as a section "Reporting copy"
  on the staff Operations page of T02A.

## 5. Isolation, sign-in and permissions

Sign-in does not change. Every K1 case goes to `packages/server/test/isolation/` (or
`packages/db/test/security/` for `@erp/db`); every new table has its row factory and the table
cases; every job its case `tenant job <name>: …` (`CHAIN.md`, rule 10).

### 5.1 TS9A

**What changes:** a second connection pool reaches tenant data; the tenant context gains an
option; a handle that cannot write. **K1 cases:**
1. A reporting read of tenant A returns only A's rows, with B's rows present (same row-level
   security on the replica); `app.tenant_id` is unset on the pooled reporting connection after the
   read (`current_setting('app.tenant_id', true)` on a fresh checkout is empty).
2. `commitChange` with a reporting handle rejects with `TypeError` and writes nothing (no audit
   row, no outbox row).
3. `getTenantDb(A, 'admin', { copy: 'reporting' })` and the migrator read the database itself.
4. A `REPORTING_TENANT_DATABASE_URL_<ID>` for a database id that no tenant uses is never opened
   for tenant A; a tenant whose database has no variable reads the database itself.
5. The fallback (probe says lag, error, not configured) reads the database itself with the same
   tenant and the same result.
6. `records.exportCsv` through the reporting copy returns exactly the rows and columns of the
   caller's own policy (hidden field absent, read condition applied), compared with the export
   on the database itself.

**K2:** no new procedure; the CSV export's rows in the matrix stay as they are (the export goes
through the store). **The reviewer examines:** the pool choice (the variable is read per database
id; role other than `client` never uses it); that the prologue on the replica is the same
function as on the database; the retry on a recovery conflict (it reruns a read only); the
read-only rule (`runWriteTransaction` refuses before any statement); the tenancy §4.1 wording.

### 5.2 TS9M

No data path yet; it decides who may get a stored answer. **Tests that carry the permission
argument:** `toConstraints` against `evaluate` (Q32.11). **The reviewer examines:** every
accepted node of 2.4 and its null and type rules against records.md §4.3 to §4.5; that unknown
nodes, operators, variables and members are refused; the range alignment rules of 2.4 rule 2;
that `planRollups` and `scopeFieldsOf` cannot widen a scope (they only choose what is stored; the
answer decision is `matchRollup`).

### 5.3 TS9B

**What changes:** a copy of record data (members and stored rows) in four new tenant tables;
totals answered from it; maintenance code that reads every record of a type without a policy;
three jobs that run without a person; four staff procedures. **K1 cases:**
1. Table cases for `totals_rollups`, `totals_rollup_rows`, `totals_rollup_members`,
   `totals_sync`.
2. `tenant job totals.plan`, `tenant job totals.sync`, `tenant job totals.check`: a run for A
   while B and C hold rollups, members and change-log rows of the same type ids reads and writes
   nothing of B or C (marked rows unchanged; counts of A only).
3. Two tenants provisioned from one template (same type ids, same definitions, same `def_hash`):
   A's answers equal A's live totals and never include B's records; the loop of A never applies
   a change-log row of B.
4. `totalsRollups.*` with a rollup id of tenant B and tenant id A: `NOT_FOUND`; `create` with
   field ids of another type: refused.
5. `tenant_fn.totals_add` and `totals_sum` read no table (their definition names none; a test
   reads `pg_proc` and `pg_depend`).
6. The check `rollup-importers` refuses an importer of `@erp/records/rollup-maintenance` outside
   its allow list (selftest fixture).
7. `advice` is absent without the preview header, and present only for a member with
   `customize`; it never holds a value or a count.

**K2** (`packages/permissions/test/matrix/part-32.test.ts`, at least 300 cases, in both storage
layouts of T02B): role sets of the frozen matrix (no role; reads all and hides a field; own
records with a read-only field; a condition on a choice field with a hidden field; everything;
the pairs) × queries (count; sum of a visible number; sum of a hidden field; average of money;
group by a dimension; group by month of a date field and of `createdAt`; filter `eq` and `in` on a
dimension; a whole-day and a whole-hour range; a range not on an hour) × source (live; stored).
Expected: from a reference model over the rows each role may read; a stored answer equal to it,
a hidden field `unknown_field` from both, and `computedAt` present exactly where 2.4 says the
query is answerable. Extra cases: a role whose rule is on a hidden field that is a dimension
(served; grouping by that field refused); two users with "own records" get different totals; a
pair of roles whose rules are on two different fields gets the live path.

**The reviewer examines:** `answer.ts` against `totals.ts` (same keys, order, null and money
rules); `totals.ts` (validation before matching; both paths in one read transaction; the
freshness test); `maintain.ts` (every statement carries the tenant through row-level security;
the version rule; the lock; what a stop at each point leaves); the epoch, horizon and definition
checks; the planner's use of roles; the staff procedures' tenant checks; the permissions.md §5.2
and records.md §6.7 wording.

### 5.4 TS9C

**What changes:** report blocks answered from stored totals with two keys; report exports read
through the reporting handle. **K1 cases:** `reports.export` of A with the reporting copy
configured gives the same file content (rows, totals) as without, and never data of B; a person
whose roles changed after asking gets the export with the roles at run time, as T10B decided.
**K2:** the part-10b matrix (T10B) runs a second time with `totals.rollups` on and rollups built
for each report block (`part-32-reports.test.ts`, at least 100 cases): equal results. **Review:**
opus at high (no new path into tenant data: the handle of TS9A and the matcher of TS9M are
reviewed in their tracks).

## 6. Frozen contract clauses changed

Standing consent applies (`docs/DECISIONS.md`, D11). Each changed file gets its record line
(`pnpm contract:record`, `docs/HOWTO.md` "How to change a frozen contract") and its independent
review; where another track changed the same file, the merged file gets a merge line
(`CHAIN.md`, rule 6).

| Track | File | Clause | New wording (added) |
| --- | --- | --- | --- |
| TS9A | `docs/contracts/tenancy.md` | §4.1 | "`getTenantDb(tenantId, role?, opts?)`. With `opts.copy = 'reporting'` and role `client`, `read` runs on the reporting copy of the tenant's database when `REPORTING_TENANT_DATABASE_URL` (database `main`) or `REPORTING_TENANT_DATABASE_URL_<ID>` names one and it is at most `REPORTING_MAX_LAG_SECONDS` behind; otherwise on the database itself. The transaction is set up exactly as above. `tx.source` (`reporting` or `main`) and `tx.asOf` say where it ran and up to when its data reaches. Such a handle cannot write: `commitChange` rejects it with `TypeError` before any statement." |
| TS9B | `docs/contracts/permissions.md` | §5.2 | After the copy rule: "Stored totals (`tenant.totals_rollup_rows`, built from `tenant.totals_rollup_members`, one member per tenant, rollup and record id) are such a copy. `totals` answers from them only when the caller's read condition and the query's filter, each with its variables replaced by their values, reduce to sets of values on fields the stored totals keep and a range on their time buckets, every grouped and measured field is visible to the caller (§3.5), and the stored totals include every change committed up to `computedAt`; the answer is then the one `totals` computes over the rows the caller may read at that moment. Otherwise `totals` computes over the records." |
| TS9B | `docs/contracts/records.md` | §6.7 | "A result may carry `computedAt` (an ISO instant) when it was answered from stored totals (permissions.md §5.2); a count in it is exact and never `capped`. A store created with `explainTotals` adds `advice: { reason }` to a result computed on the records of a type that has stored totals or at least 40,000 live records; the reason is one of `preparing`, `behind`, `scope`, `filter`, `group`, `measure`, `none` and holds no value." |

No frozen test is expected to change: `store-totals.test.ts` and `store-cases.json` use stores
without `rollups`, and the client-role test reads the non-frozen extras for the new grants. If one
fails because of the new tables or functions, the step changes it under the same record line.
TS9M and TS9C change no frozen file (TS9C's `thenBy` wiring is behind the clause of TS9B).

## 7. What people using the app notice

- **TS9A:** nothing while no reporting copy is configured. With one, a large CSV export no longer
  slows colleagues down; its result says up to when its data reaches.
- **TS9B** (only for a workspace with `totals.rollups`): dashboards on large record types answer
  in a fraction of a second instead of seconds, or instead of "stopped after 2 seconds". A figure
  from stored totals that is more than a minute old shows "As of 14:32". An author previewing a
  page sees a short note under a figure or chart that is still computed on the records of a large
  type, saying why. Staff see "Pre-computed totals" on the tenant page. Nothing changes below
  40,000 records of a type. Kept small: answers are equal to the live ones, never estimates; a
  figure is at most two minutes behind, and says so; no page reload; turning the key off returns
  to today's behaviour at once.
- **TS9C:** the same for report pages; report files say "Data as of".

No write pause, no sign-out, no refresh prompt.

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

Stand-in for the read replica: the local database under a second pool (2.15) and, for one suite,
a local hot standby. Vendor details written from memory (Neon read replicas share storage with
the primary and serve the same roles; replication functions answer on them): the TS9A builder
checks `https://neon.com/docs/introduction/read-replicas` if it can be reached, and otherwise keeps
the stand-in and adds the line below as written.

Lines to add (TS9A, TS9B and TS9C each add their own):

- Section 2 (accounts), TS9A: "**A read replica for reports** (Neon, no new account): in each
  tenant database's Neon project, add a read replica (Branches, Add read replica). Put its pooled
  URL for `erp_client` into `REPORTING_TENANT_DATABASE_URL` (or `REPORTING_TENANT_DATABASE_URL_<ID>`)
  in the client project and on the worker host. Confirm with `pnpm db:reporting status`
  (`usable yes`, lag a few seconds). Check in Neon's documentation that `pg_last_wal_replay_lsn()`
  answers on a replica; if not, the status says `lag unknown` and exports still work, from the
  database itself."
- Section 5 (variables), TS9A: `REPORTING_TENANT_DATABASE_URL[_<ID>]`, `REPORTING_MAX_LAG_SECONDS`
  (300), `REPORTING_STATEMENT_TIMEOUT_MS` (30000).
- Section 9 (live checks), TS9A: "On the hosted database: export 50,000 rows as CSV with the
  replica configured and confirm in Neon's monitoring that the reads ran on the replica's compute."
  (When `pnpm test:replica` could not run in the build, also: "run `pnpm test:replica` on a
  machine with a local PostgreSQL 16 cluster".)
- Section 11 (notes), TS9B: "**When the first dashboard over a record type with 50,000 or more
  records appears** (the trigger of S9): add `totals.rollups` to that workspace (`overrides.setFeature`)
  or to its plan; within a day, or at its next publish, the tenant page shows its pre-computed
  totals `live`." And section 9: "Measure KT1 on the hosted database: `pnpm kpi:totals --target
  <staging>`, write the reading into `docs/KPI_LOG.md`."

## 9. Tests and measurements

**TS9A.** `packages/db/test/reporting.test.ts` (routing by `application_name`, roles, fallback
cases with the injected probe, recovery-conflict retry with an injected error, `asOf`,
`source`, `commitChange` refusal, no tenant left on the connection),
`packages/db/test/reporting.replica.test.ts` (only by `pnpm test:replica`: a read runs where
`pg_is_in_recovery()` is true; a write through the replica's URL is refused by PostgreSQL; a row
written on the primary is read on the replica after the lag check says caught up),
`packages/server/test/csv-reporting.test.ts`, the K1 cases. **KR1:** `pnpm test:replica` passes
(suite `test:replica`). **KR2** (recorded): the CSV export of 50,000 rows through the reporting
handle on the stand-in, its time against the export on the database itself (`pnpm perf:csv`, no
target; a guard that it is not slower by more than 20 %). Acceptance: `pnpm accept:run --only
verify,test:e2e,test:replica,check:selftest,frozen:reviewed,kpi:k1,kpi:k2 --strict`.

**TS9M.** `packages/records/test/rollup/constraints.test.ts`: a generator (fixed seed) of
expressions over the sample schema of the frozen record tests (`sampleSchema()`), mixing
reducible and not reducible nodes, variables with fitting, unfitting and missing values, and of
records with every field type and missing values; for at least 20,000 pairs where
`toConstraints` is not null, `holds` equals `evaluate`; for every node kind outside 2.4 the result
is null. Plus the `expr-cases.json` cases (frozen data, read only) wherever reducible.
`match.test.ts` (each rule of 2.4 with a passing and a failing case; alignment of every operator
on `date` and `dateTime`), `plan.test.ts` (merge order, limits, scope dims, grain, diff,
determinism: the same input in any order gives the same plan), `def-hash.test.ts`,
`packages/server/test/totals/shapes.test.ts`. **KM1:** 0 differences in the generated comparison
(`pnpm test packages/records/test/rollup`). Acceptance: `pnpm accept:run --only
verify,check:selftest,frozen:reviewed --strict` and `pnpm test packages/records/test/rollup
packages/server/test/totals`.

**TS9B.** `packages/db/test/totals-tables.test.ts` (migration, grants, `totals_add` arithmetic
including negative deltas and money), `packages/records/test/rollup/maintain.test.ts` (apply
twice, version rule, deletes, restores, building and upkeep interleaved, a stop at every step,
epoch and horizon rebuilds, purge), `answer.test.ts`, `store-rollups.test.ts` (every totals case
of the frozen `store-cases.json` run through stored totals built for it, equal to the expected
result, with the capped-count rule of 2.6), `oracle.test.ts` (generated datasets, roles and
queries: stored equals live, at least 5,000 comparisons), `packages/server/test/background/
totals-{plan,sync,check}.test.ts` (with `runJobsUntilIdle()`, the generation rule, the loop
ending, drain mode), `packages/server-admin/test/totals.test.ts`, the K1 and K2 cases, and the
browser test `e2e/totals/stored-totals.spec.ts` (a workspace with the key and a seeded type whose
rollup the dev stack's worker builds (the test waits until the staff tenant page shows it `live`):
preview as a role with a rule that is
not reducible shows the `scope` note; as a role with own records the figure equals the list's
count of the same filter; the note is absent outside preview). Suite `test:rollups`
runs the three store suites in both storage layouts (`RECORDS_TEST_LAYOUT=legacy` as T02B).

KPIs (`tools/kpi/totals.mjs`, `pnpm kpi:totals`, readings in `autobuild/kpi.json`, on the `perf`
target of `pnpm perf:seed`: 2,000,000 records in one tenant among 1,000):

| KPI | Target | How |
| --- | --- | --- |
| KT1 answer time | p95 at most 150 ms for four dashboard shapes (count by month of `createdAt` for 12 months; sum by a choice field; own-records sum for one user; a two-key grouping once TS9C is merged) through the API | the k3 request harness, 200 requests each |
| KT2 exactness | 0 differences | `pnpm test:rollups` |
| KT3 lag | p95 at most 30 s from a commit to its inclusion, with `pnpm worker` running | 300 saves at 5 a second, polling `computedAt` |
| KT4 building | 2,000,000 records built in at most 20 minutes; rows per member recorded | the loop's audit counts and the clock |

K3 is measured with the key off (the live path must not get slower) and stays at target. K4 runs
because of migration `3200`. Acceptance: `pnpm accept:run --only
verify,test:e2e,test:rollups,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:totals
--strict`.

**TS9C.** Shapes of the report blocks; `thenBy` through stored totals with every `thenBy` case of
T10B's tests; `part-32-reports.test.ts`; `packages/server/test/reports/export-reporting.test.ts`
(the file of an export on the stand-in copy equals the one on the database itself, plus "Data as
of"; the fallback); `packages/server-admin/test/reporting-status.test.ts`; browser test
`e2e/totals/report-stored.spec.ts`. KT1's fourth shape. Acceptance: `pnpm accept:run --only
verify,test:e2e,test:rollups,frozen:reviewed,kpi:k1,kpi:k2,kpi:totals --strict`.

## 10. Interfaces other parts rely on, and assumptions

No later part builds on S9. These names are stable for anyone who reads the code later:
`getTenantDb(tenantId, role?, { copy: 'reporting' })`, `tx.source`, `tx.asOf`,
`reportingState`; `TotalsResult.computedAt` and `.advice`; `defineTotalsShapes(blockType,
extract)` (a future block type that asks for totals registers its extractor, or it simply gets
no stored totals); feature `totals.rollups`; `@erp/records/rollup-plan`.

**Assumed about tracks not merged when this was written** (if a name differs when a step starts,
the code on `main` is right and the step maps the name; it does not rebuild another track's
interface):

- T02A (`docs/design/part-02.md` section 10): `defineJob`, `onEvent`, `defineSchedule`,
  `jobEvent`, `JobContext.commit`, `again: { afterSeconds }` queuing the same job with the same
  payload, queue `bulk`, `runJobsUntilIdle()`, the K1 rule for jobs; the job runner records a job
  of a tenant without the job's feature as done.
- T02B: `tableOf(type)` and `fieldSql` choose the layout inside the transaction;
  `tenant.record_counts (tenant_id, type_id, live_count, counted_at)`; the guard and `capped` in
  `totals.ts`; `RECORDS_TEST_LAYOUT=legacy`; the tenant page section "Record storage".
- T06A (`docs/design/part-06.md` 3.1, 4.1, 10.4): `tenant.change_log (tenant_id, slot, id, txid,
  type_id, record_id, kind, version, at)` with index `(tenant_id, txid)`, a row for every record
  write through the record store, `erp_client` may select; `tenant.change_feed_epoch (tenant_id,
  epoch)` (no row means 1); the horizon as `readChanges` computes it (if no helper is exported,
  `pg_snapshot_xmin(pg_current_snapshot())::text::bigint`); the 14-day ring; T06A's totals memory
  in `totals.ts` keyed by the compiled read rule (a stored answer is cached like a live one).
- T10B (`docs/design/part-10.md` 4.3, 10.2): `TotalsQuery.thenBy?`, `TotalsGroup.key2?`; report
  block settings as in its 4.3 table; `exportReport(db, { outputId })` builds through the person's
  store; the date-range shape of its 10.2.
- T04: the published configuration's pages are walkable as nodes with `type` and `settings`
  (whatever walker `loadConfigInput`/`resolveConfig` offers on `main`; T10B's `hasReportBlocks`
  walks the same nodes).
- T12C, T14F: new scope variables (units, entities) are values or value lists; until
  `toConstraints` is extended for them with tests, their rules give advice `scope` and the live
  path, which is correct.
- TS6A/TS6D: if merged first, `MOVE_POLICIES` needs the four tables (3.1) and `hosting.enter` runs
  in the reporting prologue like any read; replica URLs stay environment variables.
- T12H (staff lose direct reach into tenant data): if merged first, the staff procedures of 4.3
  follow whatever path T02B's `recordStorage.tenant` uses at that time.

**Shared files** where two of these tracks add lines: `packages/records/src/store/totals.ts`
(TS9B, TS9C; also T02B, T06A, T10B), `packages/records/src/rollup/match.ts` (TS9M creates; TS9C
adds `thenBy` tests only), `packages/server/src/totals/shapes.ts` (TS9M creates, TS9C adds),
`packages/records/src/contract.ts` and `package.json` exports (TS9M, TS9B),
`packages/blocks/src/hooks.ts` (TS9B; also T10B), `packages/blocks/src/blocks/shared/TotalsNote.tsx`
(TS9B creates, TS9C uses), `packages/i18n/locales/*.json` (TS9B `blocks:totals.*`, TS9C
`reports:asOf`, `reports:dataAsOf`), `packages/db/src/tenant-db.ts` (TS9A; also T02A, T02B,
TS6A), `registerServerJobs()` (TS9B), `tools/checks/index.json` (TS9B), `package.json` scripts
(TS9A `db:replica`, `db:reporting`, `test:replica`; TS9B `kpi:totals`, `test:rollups`),
`tools/accept/suites.json` (TS9A `test:replica`; TS9B `test:rollups`, `kpi:totals`),
`.env.example` (TS9A), `vitest.config.ts` (TS9A: exclude `*.replica.test.ts`), the shared
documents (added lines only).

## 11. Corrections

- **`autobuild/tracks.json`.** Replace `TS9` (6 steps, needs T02B and T10B) by:
  - `TS9A`, part 32, "Reporting copy for heavy reads", groups "S9: reporting copy", `needs: []`,
    9 steps. Starts today.
  - `TS9M`, part 32, "Totals matcher and planner", groups "S9: exact matching and planning
    (pure)", `needs: []`, 7 steps. Starts today.
  - `TS9B`, part 32, "Stored totals in the record store", groups "S9: pre-computed totals",
    `needs: ["TS9M", "T02B", "T06A"]`, 18 steps.
  - `TS9C`, part 32, "Report pages on stored totals, exports from the reporting copy", groups
    "S9: reports", `needs: ["TS9A", "TS9B", "T10B"]`, 8 steps.
  - 42 steps in place of 6. TS9A, TS9M and TS9B share no file with each other except
    `package.json` scripts, `tools/accept/suites.json` and the shared documents; TS9B and TS9C
    share the files of section 10.
- **Needs.** S9 needs S3 (T06A) for the change log, which the roadmap and the build order do not
  name ("Needs first: S1, S2"); the report part needs F7 (T10B). T02A comes in through T02B.
  `docs/design/part-10.md` 11 asks that TS9 need T10B "from its first step"; with the cut, only
  TS9C needs it, and the matcher handles a second group key generically from TS9M on.
- **Roadmap S9 and decision 022.** "Totals per day … kept up to date from the outbox": built per
  day for date fields and per UTC hour for date-time fields (2.5), kept up to date from the change
  log of S3 (2.8). "A warning in the builder": built as a note in the preview of the page, from
  the answer itself (2.12). "Heavy reports and exports … delivered as files": report exports are
  files since T10B; this part moves their reads and the CSV export's to the reporting copy (2.14).
- **`docs/plan/DATA_MODEL.md`**, `kpi_rollup`: built as `tenant.totals_rollups`,
  `tenant.totals_rollup_rows` and `tenant.totals_rollup_members` (3.1). The documents step of
  TS9B says so in `docs/ARCHITECTURE.md`; `DATA_MODEL.md` is a plan document and stays.
- **`docs/plan/BUILD_ORDER.md`**, S9 row: size about 5 / 4 thousand lines and 42 steps, not 2.5 /
  1.8 and 6.
- **Later (not this part):** replica URLs as registry credentials when there are many databases
  (a small track after TS6A, if ever needed); the reduction of 2.4 for T12C's unit and T14F's
  entity variables, with tests, by whichever of those tracks merges after TS9M.
