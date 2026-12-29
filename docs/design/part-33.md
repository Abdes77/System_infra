# Design of part 33: a very large record type moves to its own table (S10)

Three tracks. **TS10A** builds the generated migrations: plans written as data, turned into SQL
by fixed templates, applied by the normal migration runner with the migration role. **TS10S**
builds the staff page where flagged types are watched and a move is confirmed with one click.
**TS10B** builds the rest of the move: detection, the copy that keeps itself caught up, the
check, the switch, and the record store reading a moved type from its own table. Specs:
`autobuild/archive/TS10A/SPEC.md`, `autobuild/archive/TS10S/SPEC.md`,
`autobuild/specs/TS10B/SPEC.md`. Requirement ids: `Q33.1` to `Q33.12` (TS10A), `Q33.20` to
`Q33.27` (TS10S), `Q33.40` to `Q33.63` (TS10B). Migrations: `3300` to `3302`. No online step.

Words used below. A **json type** is a record type with `storage: 'json'`: its records live in
the shared table (`tenant.records_v2` once track T02B is merged). A **typed table** is a table
with one real column per field (`docs/contracts/records.md` §1.5). A **generated table** is a
typed table made by this part for one type of one tenant. The **placement** of a type is where
its records physically live for one tenant: the shared table, or a generated table. A **plan**
is a JSON description of a generated table (which fields get which kind of column). A
**generated migration** is SQL made from a plan by fixed templates and applied by the migration
runner. A **shadow row** is the old copy of a moved record left in the shared table. The
**window** is the few seconds in which saves on the moving type are refused.

## 1. What this part delivers, and what stays out

When a json type of one tenant reaches 800,000 live records, the platform flags it, writes a
plan for its own table, and the next run of the migration runner (hourly, and at every deploy)
creates that table with the migration role. A background job then copies every record of the
type into it while people keep working, notes every record changed meanwhile and copies it
again, and checks the whole copy by checksums. Staff see the type on the page "Large record
types" of the admin app, with its progress, and click "Move now" (or let prepared moves switch
by themselves in quiet hours). The switch refuses saves on that one type for a few seconds,
copies the last changes, checks counts and the checksums of every changed record, and then the
record store reads and writes that type in its own table, with real indexes for its indexed
fields. A failed check leaves the type where it was. Fields added to the type later go into the
table's `extra` column at once and get a column of their own with the next generated migration.
After seven days the shadow rows are deleted. An operator command moves a type back in an
emergency.

Out: moving a type between databases (S6 moves whole tenants); composite indexes over several
fields (one index per indexed field, section 2.9); moving system types such as invoices (they
are typed from the start); dropping a generated table (never: `autobuild/CHAIN.md`); sharing one
generated table between tenants; a notice to tenant admins before the window (seconds, quiet
hours); moving a type of a tenant whose records are still in the `legacy` layout of T02B.

## 2. Design decisions

### 2.1 The configuration is not changed; the move is a placement beside it

**Fork.** Record the move by switching the type's `storage` to `table` in the configuration
(what the roadmap's wording "the type's storage setting switches" suggests), or keep the
configuration as it is and record the physical place per tenant and type in a table of its own.

**Choice:** a placement table, `tenant.record_type_placements`, with its columns in
`tenant.record_type_columns`. The record store lays the placement over the configured type
inside each transaction: a moved json type is handed to every SQL builder as a `table` type
whose `table` is the generated table and whose fields carry their `column`.

**Reason.** Configuration is layered and versioned: a type defined by a template is shared by
every tenant of the template, a tenant's change is a layer on top, and a rollback restores an
older version. A storage switch in configuration would be rolled back by a configuration
rollback (pointing the type at a table that is no longer kept up to date), would have to be
written into a tenant layer over a template object, and is refused today by `storage_changed`
(records.md §3.3, configuration.md §2.2, §4.4). Decision 007 already says "physical mapping is
not versioned with configuration" and planned a `field_storage` table; `docs/plan/DATA_MODEL.md`
§5.4 leaves to this group whether it is needed: it is, in this form. With the overlay,
`fieldSql`, `tableOf`, `rowColumns` and the write path of typed tables, all built and proven by
the frozen suites on `rt_sample`, serve a moved type unchanged. **Rejected:** the configuration
switch (above); a parameter on `tableOf` (part 2 keeps its signature, 2.15 of part 2).

Consequence for frozen clauses: configuration.md §2.2 and records.md §3.3 stay as they are
(the audit expected them to change); records.md §1.1, §1.5, §5, §6 and §7.2 gain the placement
(section 6).

### 2.2 Generated tables are created by generated migrations, run by the migration runner

The roadmap fixes "a generated, additive migration that runs through the normal migration path
with the migration role, never by the app's own database roles". **Fork:** where the SQL comes
from, and who runs it while nobody deploys.

**Choice.**

- The tenant side writes only a **plan**: JSON with the type id and a list of `{ fieldId, kind,
  indexed }`. It never writes SQL or a name.
- `pnpm db:migrate` gets a last phase, **generated migrations**: after the files of each tenant
  database it reads the pending requests, validates each plan against a strict schema, renders
  SQL from fixed templates (every identifier derived from ids, every type from a fixed map),
  applies it as the migrator, and records it in the ledger `meta.generated_migrations`.
  `pnpm db:migrate --generated` runs that phase alone.
- A scheduled GitHub workflow, `generated-migrations`, runs `pnpm db:migrate --generated` every
  hour with the migrator secret the `migrate` job already uses. A deploy runs it too, since it is
  part of `pnpm db:migrate`.

**Reason.** The SQL is the output of code in the repository, reviewed like any migration; the
only input from a tenant is ids and an enumerated kind, so no tenant text can reach DDL. The
migrator credential stays where it is today (the CI secret); nothing that serves a request or
runs tenant jobs holds it (decision 006). An hour of delay is nothing for a type flagged at
800,000 records. **Rejected:** a `SECURITY DEFINER` function that app roles call to create the
table (part 11 does this for date parts, but the roadmap rules out the app's roles here, and the
function would be DDL reachable from a request handler); a migrator process on the container
host (a second place holding the credential); writing migration files into the repository at run
time (a commit and a deploy per tenant).

### 2.3 Generated tables live in schema `tenant`, named `rt_m_<40 hex>`, and tests that make them use their own database

**Fork:** schema `tenant` or a schema of their own (`tenant_part`, `tenant_time` exist for parts
of partitioned tables).

**Choice:** schema `tenant`, name `rt_m_` plus the first 40 hex digits of
`sha256('<tenant id>:<type id>')` (45 characters). Every test that creates a generated table
runs on a new local target **`moved`** (`erp_moved_platform`, `erp_moved_tenant`), never on
`test`.

**Reason.** In schema `tenant` a generated table gets the default privileges of
`0001_schemas_and_protect.sql` (the same as every data table), is purged by
`tenant_fn.purge_tenant` (which reads schema `tenant` from the catalog), is exported by part
11's catalog walk, and is examined by part 11's hourly probe, with no change to any of them. A
schema of its own would need new grants on every table, a change to `purge_tenant` (a function
other parts replace too, so the last body written would depend on merge order), and new probes.
The frozen tests `client-role`, `rls-catalog` and `sql-isolation` read every table of schema
`tenant` on the `test` target; tables whose names exist only at run time would need factories
that cannot exist. Keeping generated tables out of the `test` database keeps those tests
unchanged and true. A test on the `test` target fails if any `rt_m_` table appears there, so a
misplaced test is caught at once. A type id alone is not unique across tenants: a type defined by
a template keeps its id in every tenant of the template, hence the tenant in the hash. The
`rt_` prefix keeps the name inside the typed-table family that part 30 (`tenant.rt_*`) and
records.md §1.5 already know.

### 2.4 Column names and kinds come from field ids and field types

A field gets the column `f_<32 hex digits of its id>` (34 characters); a money field also gets
`f_<hex>_currency`. The kind is `FIELD_TYPES[type].kind` (records.md §2.1): `text`, `numeric`,
`money` (`bigint` plus `text`), `date`, `timestamptz`, `boolean`, `jsonb`, `uuid`. A field type
without one of these kinds, and any field beyond the first 400 of the type (by field order), stays
in `extra`. A field's type never changes (records.md §3.3, `type_changed`), so a column never
changes kind. A field removed from the configuration keeps its column and values, as it keeps
its key in `data` today. **Rejected:** names from short keys (keys are tenant text, and a column
name must never come from text); short id prefixes (ids made by `newId()` share their first digits
when made in the same millisecond).

### 2.5 The generated table

Columns, in order:

1. Every column of the json records table except `data` and `data_long`, with the same type,
   nullability and default, read from the catalog at render time (`tenant.records_v2` when it
   exists, else `tenant.records`). So a system column that a later part adds to the records
   table is in every table generated after it.
2. The field columns of the plan, all nullable, without default. A text-class field (`text`,
   `longText`, `email`, `phone`, `url`) and a `choice` field get the database's default
   collation, as `rt_sample` has.
3. `extra jsonb not null default '{}'`.

Constraints: `primary key (tenant_id, id)`; `check (version >= 1)`; `check (jsonb_typeof(extra) =
'object')`; per money field `check ((f_x is null) = (f_x_currency is null))`. Then
`tenant_fn.protect` on the table and `comment on table` with `{ "tenantId", "typeId", "plan":
<sha256 of the plan> }`. Indexes (all `where deleted_at is null`, every one starting with
`tenant_id, type_id` and ending with `id`): `_type` `(tenant_id, type_id, id)`, `_owner`
`(…, owner_id, id)`, `_created` `(…, created_at, id)`, and per field flagged `indexed`:

| Kind of the field | Index (between `tenant_id, type_id` and `id`) |
| --- | --- |
| `numeric`, `date`, `timestamptz`, `uuid` | the column (note of 24 December 2026: under row security a `numeric` index gives the order, never the condition of a filter, as in the shared index; docs/DECISIONS.md, `TS10B plan`) |
| `money` | `f_x_currency collate "C", f_x` |
| `choice` | the column (note of 24 December 2026: built as the two indexes of a text) |
| text class | the column (serves `eq`, `in`), and a second one on `(f_x collate "und-x-icu")` (serves the sort of records.md §6.3) (note of 24 December 2026: since TS10BS13a the first is on `md5(f_x)`, the second on `f_x collate "C"` for values of at most 500 characters: no value makes a save fail, and both are conditions under row security; a sort by a text has no index) |
| `boolean`, `jsonb` | none (unselective, or needs an extension the migrator may not create) |

Index names: `<table>_<a-z suffix>` for the three base indexes, `<table>_i<n>` for field indexes
in plan order; the renderer checks every name is at most 63 characters.

**System-column parity.** At every run the phase compares each `rt_m_` table with the json
records table and adds, by a generated migration of kind `parity`, any column the records table
has and the generated table lacks (same type and default; the migration check already forbids a
new `not null` column without a default). So a release that adds a system column to the records
table finds it on every generated table before the new build serves, because the deploy waits for
`pnpm db:migrate` (part 1).

### 2.6 Kinds of generated migration and the ledger

| Kind | When | Content | In a transaction |
| --- | --- | --- | --- |
| `create` | a placement is `planned` | `create table`, constraints, `protect`, comment, the indexes of 2.5 | yes (the table is new, so the indexes need no `concurrently`) |
| `columns` | a column row is `requested` on a table that exists | `alter table … add column` for each, nullable | yes |
| `index` | an index is `requested` on a table that exists | one `create index concurrently if not exists` | no (`-- erp:no-transaction`, one statement) |
| `parity` | the records table has a column the generated table lacks | `alter table … add column` | yes |

After a `create`, the phase sets the column rows of the plan `live` (the copy fills them, and
the type is not read from the table before `moved`) and their index state `ready` where the
`create` built an index; after a `columns`, the new rows `added`; after an `index`, `ready`.
Name: `g_<table>_<kind>_<n>` with `n` counted per table. Ledger
`meta.generated_migrations (name text primary key, tenant_id uuid, type_id uuid, kind text not
null, sql text not null, checksum text not null, applied_at timestamptz not null default now())`,
created by `ensureMetaTables` like `meta.schema_migrations`. It is a separate ledger on purpose:
part 30's `pnpm db:versions` compares `meta.schema_migrations` with the build's files, and
generated migrations differ per database. An `index` build that ends invalid
(`pg_index.indisvalid` false) is dropped with `drop index concurrently` and retried at the next
run; after three failures the request is left `failed` with the error, shown to staff. The
renderer's output for a set of sample plans is run through the migration check
(`tools/checks/migrations.mjs` on a temporary root) by a test, so the templates obey the same
seven rules as the files.

### 2.7 Detection, and who drives the move

- **Detection** reads T02B's `tenant.record_counts` (refreshed every 10 minutes): job
  `recordTypeMoves.watch` runs on event `record_counts.refreshed` (and on a schedule every 3,600
  seconds as a safety net). A json type with at least `TYPE_MOVE_FLAG_AT` (800,000) live records
  is flagged and planned at once: preparation needs no staff, and 800,000 leaves time before
  the million the requirement names. Staff may ask for a type from 25,000 records
  (`TYPE_MOVE_STAFF_MIN`, the guard's first threshold) on the staff page (for a tenant on a
  dedicated database, or a rehearsal).
- **The copy, the check and the switch** are job `recordTypeMoves.run` on queue `bulk`, in the
  worker, as the app role, one tenant at a time, in slices that return `again`.

**Reason.** The copy reads the shared table and writes the generated table of the same tenant;
both are tenant tables the app role may use, and row-level security confines every statement to
the tenant by construction. On the queue the copy gets the worker's per-tenant fairness, retries,
the time limits of T02A and the failed-jobs screen; it needs no credential the worker lacks.
Writes go through `commitChange` (one audit row and one outbox row per batch of 2,000 records,
`CLAUDE.md`). **Rejected:** an online step (it walks every tenant once per release; a move is one
type at any time); a migrator command as in part 30 (that tool moves whole tenants at a chosen
hour and must bypass triggers; nothing here needs either); a copy inside the generated migration
(DML under forced row-level security sees no rows without a tenant).

The roadmap says the copy, catch-up and check "follow the same method as the tenant-move tool of
S6". The method is the same (bulk copy by keyset, catch-up of changed ids, checksums, a short
read-only window); the tools are not shared, because S6's catches up from the change feed of S3
(a need this part would otherwise not have) and runs as the migrator with triggers off.

### 2.8 Changed records are noted by a trigger, fenced by T02B's tenant lock

**Fork:** how the copy learns which records changed: the change feed of part 6 (not a need),
`updated_at` (no index; a scan of the type per round), or a trigger.

**Choice:** a row-level `after insert or update or delete` trigger on `tenant.records_v2`,
`records_type_moves_guard`, with `when (current_setting('erp.type_moves', true) is distinct
from '0')`, function `tenant_fn.records_type_moves_guard()`. The transaction prologue sets
`erp.type_moves` to `'0'` when the tenant has no placement in a state that matters (the usual
case), so the trigger does not even fire. Otherwise, per row, by the state of the row's type:

| Placement state | Trigger on `records_v2` |
| --- | --- |
| `copying`, `ready` | inserts `(tenant_id, type_id, id)` into `tenant.record_type_move_dirty` |
| `switching`, `reverting` | raises `RECORD_TYPE_MOVING` unless `current_user` is `erp_migrator` |
| `moved` | raises `records of this type moved to their own table` unless `current_user` is `erp_migrator`, or the statement is a `delete` with `erp.type_move_clean` set to that type id (the cleaning, 2.12) |
| anything else, or no placement | nothing |

A path that never set the setting (a forgotten code path, a tool) fires the trigger, which then
looks the placement up itself: safe by default. **Fence:** a placement enters `copying` and
`switching` (and the column states of 2.11 enter `filling`) only in a transaction that holds
T02B's tenant lock exclusively (`lock_timeout` 500 ms, retried). Every write transaction holds
the shared form from its prologue and reads the placements after taking it (part 2, 2.15), so
when the exclusive lock is granted every write that started earlier has ended, and every later
one sees the new state. Writers of the tenant wait at most those milliseconds; no request
fails. **Rejected:** a statement-level trigger with transition tables (every write statement
would pay to collect its rows, also with no move anywhere); noting ids in the record store (a
path that bypasses the store would be lost silently). If PostgreSQL 16 refuses `when` on a row
trigger of a partitioned table, the function returns at once on the setting instead, and KTM5
measures the cost.

### 2.9 The record store sees the placement through one function

`tx.storage` (T02B) gains `types: Readonly<Record<string, TypePlacement>>`, read in the same
statement of the prologue that reads the tenant's records state, after the shared lock: the rows
of `tenant.record_type_placements` of the tenant whose state is `copying`, `ready`, `switching`,
`moved` or `reverting`, each `{ state, rev }`. The same statement sets `erp.type_moves`. For a
placement in `moved` or `reverting`, `@erp/db` also needs the table and the column map; it keeps
them in a process cache keyed by `(tenant id, type id, rev)` and, on a miss, reads them with one
more query in the same transaction. `rev` is bumped by a trigger on every change of the
placement or of one of its column rows, and it is read in every transaction, so the cache can
never serve an old map; its key holds the tenant, so it cannot serve one tenant's map to another.

`placedType(type)` (`packages/records/src/store/placement.ts`) returns, inside a tenant
transaction, for a json type whose placement is `moved` or `reverting`:
`{ ...type, storage: 'table', table: '<rt_m_…>', fields: fields with column set for every
column row in state 'live' }`; for anything else, the type unchanged. Outside a tenant
transaction it returns the type unchanged (pure tests of `fieldSql` and `compileExpr`). It is
called at the top of `tableOf`, `rowColumns`, `fieldSql`, the write path's column mapping and
`insertRawRecord`, and is idempotent. With that, list, get, labels, totals, search re-checks,
permission conditions and every later part that goes through `fieldSql` and `tableOf` serve a
moved type. Proof: `pnpm test:moved` runs the record store suites, the frozen record and
permission contract suites, the isolation suite and the permission matrix with the sample json
type moved (2.15); every row of that type then exists only in its generated table, so a path
that missed the overlay finds nothing and fails.

**Writes in the window.** For a placement in `switching` or `reverting`, `create`, `update` and
`remove` of that type throw `RecordTypeMovingError` (`code: 'RECORD_TYPE_MOVING'`) before
anything is written; the API answers 503 with `Retry-After: 5`; reads go on. Other types of the
tenant are not touched. **Rejected:** making writers wait for the window (a request could hold its
transaction past the 5-second limit of T02A and fail worse).

**Lists on a moved type.** Part 1's `planList` returns a fourth plan, `native`, for a moved type:
the shared index table is not read, and the database uses the generated table's own indexes. The
guard of T02B (2.17 of part 2) treats a field as indexed on a moved type when its column is
`live` and its index state is `ready`; `suggestIndex` names flagged fields whose column index is
still being built as `FILTER_INDEX_FILLING`. `maintainIndex` writes no index entries for a moved
type. `countLiveByType(tx)` counts a moved type in its generated table and leaves its shadow rows
out. Composite indexes are not generated: PostgreSQL combines one index per field well enough for
the K3 query shape (KTM1 measures it), and the right combinations are not known in advance.

### 2.10 The copy, the check and the window

States of a placement (`tenant.record_type_placements.state`) and who changes them:

| From → to | Who | Fence |
| --- | --- | --- |
| none → `flagged` | watch: count at or above the threshold, or a staff request | none |
| `flagged` → `planned` | watch: writes the plan and the column rows (`requested`), `ddl_pending` | none |
| `planned` → `created` | the generated-migrations phase, after the `create` migration | none |
| `created` → `copying` | run: empties leftover rows of the type in the table first (a retry) | exclusive tenant lock |
| `copying` → `ready` | run: after copy, catch-up and the full check | none |
| `ready` → `switching` | run: confirmed by staff, or `auto_switch` and quiet hours | exclusive tenant lock |
| `switching` → `moved` | run: window passed | none |
| `switching` → `ready` | run: check failed; or watch: `switch_started_at` older than 120 s | none |
| `copying`, `ready` → `failed` | run: a value that does not fit its column, or a third failed window | none |
| `failed` → `created` | run, after a staff "Retry" | none |
| `planned`, `created`, `copying`, `ready`, `failed` → `cancelled` | run, after a staff "Cancel"; the table's rows of the type are deleted in batches | none |
| `cancelled`, `reverted` → `flagged` | watch, after a new staff request | none |
| `moved` → `reverting` → `reverted` | `pnpm db:typemoves revert` (migrator) | exclusive tenant lock |

The trigger `record_type_placements_transition` (3301) refuses any other transition, and a
change of `table_name` or of a column row to `added`, or of an index state to `ready`, by any role
but `erp_migrator`.

**Copy** (`copying`). Keyset batches of 2,000 rows of the type by `id`, each one `commitChange`:
read the source rows with the json type's `fieldSql` of each column (the inverse of what
`rowColumns` of the placed type builds), insert into the generated table with
`on conflict (tenant_id, id) do update set` every column; `extra` = `(data || data_long)` minus
the keys that have a column. Soft-deleted rows are copied too (their ids stay taken, records.md
§6.8). A value that does not cast to its column's kind stops the move as `failed` with
`last_error = { code: 'value_not_castable', recordId, fieldId }` (found by retrying the batch row
by row); no value is ever dropped or changed. Cursor and counts are saved in `progress` after
each batch.

**Catch-up.** Read dirty rows with `seq > copied_seq` (1,000 at a time), copy those ids again
(delete in the table when the source row is gone), advance `copied_seq`. Rounds go on until a
round finds fewer than 1,000 ids.

**Full check** (before `ready`). Walk the type by `id` in ranges of 1,000 ids; per range, on both
sides, the count of rows and `sum(('x' || left(md5(<row text>), 16))::bit(64)::bigint::numeric)`
(order does not matter, so no sort), where `<row text>` is the system columns as text plus the
full values as `jsonb::text`: `data || data_long` on the source, `rowColumns`' values of the placed
type (every column row, `extra` included) on the target. A range that differs is copied again and
checked again (at most three rounds); still different: `failed`. `verified_seq` = the largest
dirty `seq` when the check began.

**Keeping ready.** While `ready`, each watch run starts a run that catches up; when more than
5,000 ids are noted after `verified_seq`, those rows are compared one by one outside the window,
repaired, and `verified_seq` advances; dirty rows up to `verified_seq` are deleted. So the window
never checks more than 5,000 rows.

**Window** (`switching`), all in one run:

1. Exclusive tenant lock, state `switching`, `switch_started_at`; commit. From now on saves of
   the type are refused by the store and, as a backstop, by the trigger.
2. Final catch-up of every dirty id with `seq > copied_seq`.
3. Check: the row hashes of every dirty id with `seq > verified_seq` on both sides, and the counts
   of all rows and of live rows of the type on both sides. A difference is repaired and checked
   again, at most three rounds; then the window is abandoned (`ready`, `failed_windows + 1`;
   the third abandoned window makes the placement `failed`).
4. State `moved`, `moved_at`, `window_ms`; log line `typemove.moved` with the window and the
   longest lock wait.

Rows not noted after `verified_seq` did not change on the source (the trigger notes every change)
or on the target (only the mover writes it), so checking the noted rows and the counts covers the
whole type. Reads go on throughout, from the shared table until step 4, from the generated table
after. Target: the window at most 5 seconds at 2,000,000 records (KTM3).

### 2.11 Fields added after the move

The watch job compares a moved type's fields with its column rows. A field with a column kind and
no row gets a row `requested` (and an index request when it is flagged), and the placement gets
`ddl_pending`. The phase adds the column (`columns` migration) and sets the row `added`; it
builds the index (`index` migration) and sets `index_state = 'ready'`. Then the run job:

1. `added` → `filling` under the exclusive tenant lock. From then on every save of the type
   writes the field both to `extra` and to its column, in the same row and statement (so no race:
   one row, one update).
2. Backfill in batches of 2,000: `update … set f_x = <cast of extra->'id'> where id in (batch)
   and f_x is distinct from <cast>`. A concurrent save updates the same row, and the database
   applies the two in order, so the column always ends equal to `extra`.
3. `filling` → `live`: reads take the column; saves write the column only and remove the key
   from `extra`.
4. Strip: `update … set extra = extra - '<id>' where extra ? '<id>'` in batches.

Between 3 and 4 a row may hold the value in both places; the values are equal, and `rowColumns`
puts the column after `extra` (`extra || column`), so the column wins. Until step 3 the field is
read from `extra` and is not indexed for the guard. Indexes asked for a field that already has a
column go through the `index` migration alone.

### 2.12 After the move: shadow rows, revert

**Cleaning.** Seven days after `moved` (`TYPE_MOVE_CLEAN_AFTER_DAYS`), the run job deletes the
shadow rows of the type from `tenant.records_v2` in batches of 2,000 with `erp.type_move_clean`
set to the type id for the transaction, deletes the type's entries in the shared index table, and
deletes the type's dirty rows; then `cleaned_at`. Reason: shadow rows double the space, would
show twice in a tenant export, and would keep personal data that an erasure (part 12) reaches
only through the record store. Until the cleaning they are the fallback.

**Revert** (an emergency tool, operator only): `pnpm db:typemoves revert --tenant <id> --type
<id>` runs as the migrator: state `reverting` under the exclusive lock (saves of the type refused
for the minutes it takes; reads come from the generated table), every row of the type copied back
into `tenant.records_v2` (values as `data`, which part 2 reads before `data_long`), the type's
index entries deleted and its rows of `tenant.record_index_fields` set not ready (the fill job of
T02B refills them), state `reverted`. The generated table keeps its rows; a later move empties it
first. `pnpm db:typemoves status` lists generated tables, the ledger and placements per state.

### 2.13 Staff see, confirm and set the switching rule in the platform database

**Fork:** staff act on the tenant's placement row (a write into tenant data through `erp_admin`),
or on a platform row that the tenant's job reads.

**Choice:** `platform.record_type_moves`, one row per tenant and type, holding a mirror of the
state and progress (reported by the jobs through `platform_api.record_type_move_report`) and the
staff requests (`requested_at`, `confirmed_at`, `cancel_requested_at`, `retry_requested_at`, each
with the staff id). The jobs read the requests through `platform_api.record_type_moves_for` and
act on a request newer than the state it answers. `platform.record_type_move_settings` holds
`auto_switch` (default off), the quiet hours in UTC (default 2 to 5) and the cap on generated
tables per database (default 200).

**Reason.** The staff page lists flagged types across thousands of tenants from one table; the
staff API needs no reach into tenant data (part 12, T12H, takes that reach away), and nothing
staff do can write a tenant's placement directly. A confirmation reaches the move within 10
minutes (the next watch run), which the page says. **Rejected:** writing the tenant row from the
staff API (above); reading placements tenant by tenant for the page (thousands of queries).

`last_error` codes, shown on the staff page in plain words: `value_not_castable` (with record
and field id), `check_failed` (a full check or a third window that could not be repaired),
`index_failed` (an index build failed three times), `table_cap`, `too_small` (a staff request
below 25,000 records), `unknown_type` (a staff request for a type the tenant does not have).

The cap answers decision 007's "promotions become frequent on shared databases: … with a cap".
At the cap, a flagged type stays `flagged` with `last_error = { code: 'table_cap' }` and the
staff page says so; staff raise the cap.

### 2.14 Names

Work-group subject `recordTypeMoves` (`autobuild/CHAIN.md` rule 3): jobs
`recordTypeMoves.watch`, `recordTypeMoves.run`; staff procedures `recordTypeMoves.*`; staff
permissions `recordTypeMoves.read`, `recordTypeMoves.manage`; error `RECORD_TYPE_MOVING`;
command `pnpm db:typemoves`; KPI ids `KTM1` to `KTM6`. No new feature key: the jobs run under
`core` (platform plumbing that every tenant must have, as T02B's `records.counts`), and staff
procedures under `admin.core`. Nothing new is offered to a tenant.

### 2.15 Tests in the moved placement

`RECORDS_TEST_PLACEMENT=moved` makes `createTestTenant` (`@erp/db/testing`), running as the
migrator, write a `moved` placement for the sample json type (`sample_json`) pointing at one
generated table made once per run for that type's fourteen fields on the `moved` target; all test
tenants share it (row-level security keeps them apart). `pnpm test:moved` sets
`ERP_TEST_ENV=moved` and the variable and runs the suites of 2.9. It is in `pnpm verify` if it
adds less than 90 seconds, else an acceptance suite only; the step that adds it records which in
`docs/DECISIONS.md`. Tests that need one table per tenant (the two-tenants case of K1, the move
engine) make them on the `moved` target through the phase of 2.2.

## 3. Data

### 3.1 Platform migration `packages/db/migrations/platform/3300_record_type_moves.sql` (TS10A)

```sql
create table platform.record_type_moves (
  tenant_id uuid not null references platform.tenants (id) on delete cascade,
  type_id uuid not null,
  type_key text,                       -- the type's short key, for staff; never a label
  state text not null check (state in ('requested','flagged','planned','created','copying',
    'ready','switching','moved','failed','cancelled','reverting','reverted')),
  ddl_pending boolean not null default false,
  live_count bigint, counted_at timestamptz,
  copied bigint not null default 0, total bigint not null default 0,
  last_error jsonb,                    -- { code, recordId?, fieldId? }; ids only
  window_ms int, moved_at timestamptz, cleaned_at timestamptz,
  requested_at timestamptz, requested_by uuid,
  confirmed_at timestamptz, confirmed_by uuid,
  cancel_requested_at timestamptz, cancel_requested_by uuid,
  retry_requested_at timestamptz, retry_requested_by uuid,
  reported_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, type_id)
);
create index record_type_moves_state_idx on platform.record_type_moves (state, updated_at desc, tenant_id, type_id);
create index record_type_moves_ddl_idx on platform.record_type_moves (tenant_id) where ddl_pending;

create table platform.record_type_move_settings (
  id smallint primary key default 1 check (id = 1),
  auto_switch boolean not null default false,
  quiet_from smallint not null default 2 check (quiet_from between 0 and 23),
  quiet_to smallint not null default 5 check (quiet_to between 0 and 23),
  max_tables_per_database int not null default 200 check (max_tables_per_database between 1 and 1000),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into platform.record_type_move_settings default values;
```

Functions (`security definer`, `set search_path = pg_catalog, platform`, never overloaded,
`EXECUTE` to `erp_client` and `erp_admin`):

- `platform_api.record_type_move_report(p_tenant_id uuid, p_items jsonb) returns void`: at most
  50 items `{ typeId, typeKey, state, ddlPending, liveCount, countedAt, copied, total, lastError,
  windowMs, movedAt, cleanedAt }`, each checked for shape (`INVALID_BATCH` otherwise, as
  `usage_add`); upserts those columns and `reported_at`, `updated_at`; never touches a request
  or confirmation column.
- `platform_api.record_type_moves_for(p_tenant_id uuid) returns jsonb`: `{ settings: {
  autoSwitch, quietFrom, quietTo, maxTablesPerDatabase }, tablesInDatabase, items: [{ typeId,
  requestedAt, confirmedAt, cancelRequestedAt, retryRequestedAt }] }`, where `tablesInDatabase`
  counts the rows in states `created` to `reverting` of tenants with the same `database_id`.

`erp_admin` holds table privileges on `platform` by default (tenancy §1.7). No change for
existing tenants: the tables start empty but for the settings row.

### 3.2 Tenant migration `packages/db/migrations/tenant/3301_record_type_placements.sql` (TS10A)

```sql
create table tenant.record_type_placements (
  tenant_id uuid not null,
  type_id uuid not null,
  state text not null check (state in ('flagged','planned','created','copying','ready',
    'switching','moved','failed','cancelled','reverting','reverted')),
  table_name text check (table_name ~ '^rt_m_[0-9a-f]{40}$'),
  plan jsonb,                       -- the plan of 2.2 (TS10A's schema), written by the watch job
  rev bigint not null default 1,
  progress jsonb not null default '{}',  -- cursor, copied_seq, verified_seq, counts, timings
  failed_windows int not null default 0,
  last_error jsonb,
  flagged_at timestamptz, planned_at timestamptz, table_created_at timestamptz,
  copy_started_at timestamptz, ready_at timestamptz, switch_started_at timestamptz,
  moved_at timestamptz, cleaned_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, type_id)
);
create table tenant.record_type_columns (
  tenant_id uuid not null,
  type_id uuid not null,
  field_id uuid not null,
  kind text not null check (kind in ('text','numeric','money','date','timestamptz','boolean','jsonb','uuid')),
  text_class boolean not null default false,
  state text not null check (state in ('requested','added','filling','live')),
  index_state text not null default 'none' check (index_state in ('none','requested','ready','failed')),
  index_attempts int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, type_id, field_id)
);
create table tenant.record_type_move_dirty (
  tenant_id uuid not null,
  seq bigint generated always as identity,
  type_id uuid not null,
  id uuid not null,
  primary key (tenant_id, seq)
);
create index record_type_move_dirty_type_idx on tenant.record_type_move_dirty (tenant_id, type_id, seq);
```

(`text_class` marks a text-class column, which gets the second index of 2.5; it is the plan's
`text`.) Each
table: `select tenant_fn.protect(...)`; the default privileges of schema `tenant` give both app
roles `SELECT, INSERT, UPDATE, DELETE`, which is what the jobs need. Triggers:

- `record_type_placements_transition` (`before update`) and `record_type_columns_transition`
  (`before insert or update`), function `tenant_fn.record_type_placement_transition()`: the
  transition table of 2.10; `table_name`, `table_created_at`, a column row's `added` and an
  index's `ready` and `failed` only when `current_user` is `erp_migrator` (`erp_migrator` passes
  every check); `updated_at = now()`; on the placement `rev = old.rev + 1`.
- `record_type_columns_rev` (`after insert or update or delete`): bumps the parent placement's
  `rev`.

No change for existing tenants: the tables start empty; nothing is moved until a type is flagged.

### 3.3 Tenant migration `packages/db/migrations/tenant/3302_record_type_moves_guard.sql` (TS10B)

Function `tenant_fn.records_type_moves_guard()` (`security invoker`, `set search_path =
pg_catalog, pg_temp`) and the trigger of 2.8 on `tenant.records_v2`. It needs T02B's
`0251_records_v2.sql`: a lower number never depends on it, so the rule of `CHAIN.md` holds. No
online step: existing records are not touched.

### 3.4 Generated tables and the ledger

Created only by the phase of 2.2 on a live database, as section 2.5 and 2.6 say. Each is a
tenant table: `tenant_id` first in its key, protected, default privileges. Nothing is ever dropped.

### 3.5 Existing tenants

Nothing changes until a type of a tenant crosses 800,000 live records. Configuration is never
touched. A moved type keeps every record with the same ids, versions, timestamps and values;
side tables keyed by record id (search, history, links, unique keys of part 3) stay valid. The
shadow rows are deleted after seven days; until then they are the way back.

## 4. Server, API and client

### 4.1 TS10A: `packages/db`

- `packages/db/src/generated/plan.ts`: `TypeTablePlan` and its zod schema `typeTablePlanSchema`
  (`{ v: 1, typeId: uuid, columns: { fieldId: uuid, kind: ColumnKind, text: boolean, indexed:
  boolean }[] }`, at most 400 columns, field ids distinct); `COLUMN_KINDS`;
  `generatedTableName(tenantId, typeId)`, `fieldColumn(fieldId)`.
- `packages/db/src/generated/render.ts`: `renderCreate(plan, tenantId, baseColumns)`,
  `renderColumns`, `renderIndex`, `renderParity`; pure; each returns `{ name, kind, sql,
  noTransaction }` and throws `GeneratedPlanError` on anything outside the patterns. A final
  check refuses rendered SQL holding anything but `create table`, `alter table … add column`,
  `alter table … add constraint`, `create index`, `select tenant_fn.protect`, `comment on table`.
- `packages/db/src/generated/apply.ts`: `applyGeneratedMigrations({ env, target?, signal? }):
  Promise<{ applied: string[], failed: { name, error }[] }>`: platform rows with `ddl_pending`
  grouped by tenant database; per tenant (app.tenant_id set) the placement and column rows;
  render, apply, ledger row, rows updated, platform row updated; then parity for every `rt_m_`
  table of each tenant database. Under `withAdvisoryLock(sql, 'erp:migrate:<schema>')`, so it
  never runs beside a migration.
- `packages/db/src/generated/replay.ts`: `replayGeneratedMigrations({ tenantId, from: Env |
  string, to: Env | string })`: applies on the target, in name order, the ledger entries of one
  tenant that the target lacks (for part 30's moves, section 10).
- `packages/db/src/migrate.ts`: option `generated: 'also' | 'only' | 'skip'` (default `also`);
  CLI `--generated` (only). `pnpm db:migrate --generated`.
- `packages/db/src/env.ts`, `tools/db/lib.mjs`, `tools/db/setup.mjs`: target `moved`.
- `tools/db/typemoves.mjs` (`pnpm db:typemoves status`): generated tables, ledger, pending
  requests per database.
- `.github/workflows/generated-migrations.yml`: `schedule` (`23 * * * *`) and
  `workflow_dispatch`; one job that checks out `main`, installs, and runs `pnpm db:migrate
  --generated` with `MIGRATOR_PLATFORM_DATABASE_URL` and `MIGRATOR_TENANT_DATABASE_URL` from the
  secrets, skipped with a message when the secret is not set (as the `migrate` job).

### 4.2 TS10S: staff

`packages/api-contract-admin/src/roles.ts`: `recordTypeMoves.read` (roles `owner`, `support`),
`recordTypeMoves.manage` (`owner`). `packages/api-contract-admin/src/contract.ts`, router
`recordTypeMoves` (feature `admin.core`):

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `list` | `read` | `{ states?: State[], tenantId?: uuid, cursor?: string, limit?: 1..200 (50) }` | `{ items: [{ tenantId, tenantName, typeId, typeKey, state, liveCount, countedAt, copied, total, ddlPending, lastError: { code, recordId?, fieldId? } \| null, windowMs, movedAt, cleanedAt, requestedAt, confirmedAt, updatedAt }], next: string \| null }`, keyset on `(updated_at desc, tenant_id, type_id)` |
| `settings` | `read` | none | `{ autoSwitch, quietFrom, quietTo, maxTablesPerDatabase, updatedAt, updatedBy }` |
| `settingsSet` | `manage` | `{ autoSwitch: boolean, quietFrom: 0..23, quietTo: 0..23, maxTablesPerDatabase: 1..1000 }` | the settings |
| `prepare` | `manage` | `{ tenantId, typeId }` | the item; upserts state `requested` with `requested_at`, refused (`invalid_state`) when a row exists in a state other than `cancelled`, `reverted` |
| `confirm` | `manage` | `{ tenantId, typeId }` | the item; only in `ready` |
| `cancel` | `manage` | `{ tenantId, typeId }` | the item; in `requested` to `ready` and `failed` |
| `retry` | `manage` | `{ tenantId, typeId }` | the item; only in `failed` |

Each `manage` call writes one staff audit row (action `recordTypeMoves.<name>`, object the tenant
and type ids). A refused state is a `ValidationError` `{ path: 'state', code: 'invalid_state' }`.
`State` is the enum of 3.1.

`apps/admin`: route `/record-type-moves` (menu item "Large record types"), view
`apps/admin/src/views/record-type-moves/{list,settings}.tsx`: a table filtered by state, with
progress (`copied` of `total`), the last error in plain words (catalog by code), and the buttons
"Move now", "Cancel", "Retry"; a settings panel; on a tenant's page a "Prepare a move" form taking
a type id (and listing the tenant's rows). Text from the admin catalog; logical directions.

### 4.3 TS10B: tenant side

- `packages/db`: `TypePlacement = { state, rev, table?, columns? }` in `contract.ts`;
  `tx.storage.types`; `currentTypePlacement(typeId)`; the prologue sub-select and the setting;
  the cache; `lockTenantRecords(tx, 'exclusive')` in `storage.ts` (unless T02B exports a helper
  for its lock); `RECORDS_TEST_PLACEMENT` in `createTestTenant`.
- `packages/records/src/store/placement.ts`: `placedType`, `isMoving(type)`; calls in
  `get.ts` (`tableOf`, `rowColumns`), `sql/field-sql.ts`, `write.ts` (column mapping, the dual
  write of `filling` columns, `RecordTypeMovingError`), `testing.ts` (`insertRawRecord`),
  `index-plan.ts` (`native`), `guard.ts`, `index-entries.ts` (skip), `countLiveByType`.
  `RecordTypeMovingError` in `contract.ts`.
- `packages/records/src/move/`: `plan.ts` (`planForType(type)` from the configured type),
  `copy.ts`, `check.ts` (range sums, row hashes, counts), `window.ts`, `columns.ts`, `clean.ts`,
  `revert.ts`, `constants.ts` (`TYPE_MOVE_FLAG_AT = 800_000`, `TYPE_MOVE_STAFF_MIN = 25_000`,
  `TYPE_MOVE_BATCH = 2_000`, `TYPE_MOVE_CLEAN_AFTER_DAYS = 7`, `TYPE_MOVE_WINDOW_ROWS = 5_000`;
  the first two can be lowered by environment variables of the same names, for tests and
  rehearsals). All SQL that names `tenant.records_v2` stays in `packages/records/src` (T02B's
  check `record-tables`).
- Jobs in `packages/server/src/jobs/`: `record-type-moves-watch.ts` (queue `bulk`, feature
  `core`, `onEvent('record_counts.refreshed')`, schedule every 3,600 s): reads counts, the
  configuration (`loadConfigInput`, `effectiveConfig`, `toSchemaView`, as
  `packages/server/src/usage-sweep.ts`), the platform rows; flags, plans, requests columns,
  handles cancel and retry requests, resets a stale window, enqueues `recordTypeMoves.run` when
  there is work; reports. `record-type-moves-run.ts` (queue `bulk`, feature `core`): one slice
  of the next stage of each active placement, `again` while there is work; reports after each
  slice. Log lines `typemove.flagged`, `typemove.ready`, `typemove.moved`, `typemove.failed`,
  `typemove.window_abandoned`.
- `tools/db/typemoves.mjs` gains `revert` and placements in `status`.
- API: `packages/server` maps `RecordTypeMovingError` to 503 with `Retry-After: 5` and code
  `RECORD_TYPE_MOVING`; `packages/api-contract` lists the code where error codes are listed.
- Client: the form, list, board and inline-edit paths of `packages/blocks` show
  `blocks:records.typeMoving` ("Saving is paused for a few seconds while these records are moved.
  Try again in a moment.") and keep what the person typed.
- Staff: the "Record storage" section of T02B on the tenant page shows each type's placement
  state (from `platform.record_type_moves`) with a link to the page of TS10S; T02A's Operations
  page shows the number of types flagged, ready, failed and moved, linking to it.

## 5. Isolation, sign-in and permissions

Sign-in does not change.

### 5.1 TS10A

What changes: two platform tables and two `platform_api` functions callable by the app roles; three
tenant tables; DDL generated from data and run as the migrator.

K1 cases:

- The usual table case for `record_type_placements`, `record_type_columns`,
  `record_type_move_dirty` (row factories in `packages/db/test/tenant-rows.ts`, extras lines).
- `platform_api.record_type_move_report` never changes a request or confirmation column; refuses
  a malformed batch; `record_type_moves_for(A)` returns only rows of A. (Like `tenant_runtime`, the
  functions trust the tenant id the server passes; the client role is the server, not a user.)
- `erp_client` has no privilege on the two platform tables.
- An app role cannot set `table_name`, a column row `added` or an index `ready`, nor make a
  transition outside 2.10 (each refused by the trigger).
- The renderer refuses: a type or field id that is not a lower-case UUID, a kind outside the
  enum, more than 400 columns, duplicate fields, any extra member (property-based test with
  generated plans, and fixed cases with quotes, semicolons, upper case, 64-character names).
  Every identifier in rendered SQL matches `^(rt_m_[0-9a-f]{40}(_[a-z0-9]+)?|f_[0-9a-f]{32}(_currency)?)$`
  or is a fixed word of the templates.
- On the `moved` target, a generated table is protected and forced, has the one policy, has
  `tenant_id` first in its key, gives the app roles exactly the default privileges, and with
  tenant A set no row of tenant B is read, inserted or updated.
- The phase sets `app.tenant_id` to the request's tenant before it reads the placement, so a
  plan of tenant A can never produce a table named for tenant B (the name is derived from the
  tenant id of the transaction, and a test forges a platform row with another tenant's id).

The independent reviewer examines: 3300 and 3301 (grants, the two functions, the transition
trigger), `render.ts` (no path from data to SQL text but ids and the enum), `apply.ts` (which
connection, which tenant set, what a stop between DDL and ledger leaves behind), the workflow
(secret handling).

### 5.2 TS10S

K2: one row per new staff procedure and permission in the staff matrix: `support` may `list` and
`settings`, and gets `FORBIDDEN` on the five `manage` procedures; `owner` may all. A staff page
shows no tenant data but ids, the type's short key and counts. The reviewer examines the
permission names on each procedure, the audit rows, and that no procedure reaches a tenant
database.

### 5.3 TS10B

What changes: every tenant transaction reads placements and sets a setting; the record store
reads and writes a moved type in another table; a trigger on the shared records table; a job copies
tenant data between two tenant tables; the migrator writes tenant data on revert.

K1 cases:

- The whole isolation suite and the permission matrix pass with the sample json type moved
  (`pnpm test:moved`).
- Two tenants with the same type id (a template type), both moved to their own tables, used in
  turn by one process: each reads and writes only its own table (the cache key holds the tenant),
  and a forged placement of A naming B's table reads nothing and writes nothing (row-level
  security; and `table_name` cannot be set by the app role).
- The move of A's type leaves every row of B unchanged in the shared table, the generated tables
  and the dirty table; no row of A's table carries another tenant id.
- A write by plain SQL to `records_v2` for a type in `copying` is noted; in `switching`,
  `reverting` and `moved` it is refused for the app roles; the cleaning flag set to another type
  id does not allow a delete.
- `RecordTypeMovingError` says the same whether or not the caller may read the type.
- `tenant job recordTypeMoves.watch` and `tenant job recordTypeMoves.run` (T02A's rule).
- The fallback path: a transaction with the setting unset still notes and refuses.

K2: no tenant procedure changes. The matrix runs in the moved placement too.

The independent reviewer examines: 3302 and the trigger function; the prologue change, the
setting, the cache and its key (can a map outlive its revision, or reach another tenant); the
overlay in `fieldSql`, `tableOf`, `rowColumns` and the write path (every path covered); the copy
and the window (every statement carries the tenant; what a stop at each point leaves; that the
check covers every row); the revert as the migrator; the frozen-file changes.

## 6. Frozen contract clauses changed

Each changed file gets its record line in `docs/DECISIONS.md` (`pnpm contract:record`) and an
independent review. Where T02B, T03 or another track changed the same file, the merged file gets a
merge record line (`autobuild/CHAIN.md` rule 6).

**TS10A**

- `docs/contracts/records.md` §1.5, appended: "Typed tables are created by migration files, or by
  the generated migrations of tenancy.md §8.4 for one type of one tenant (named `rt_m_<40 hex>`,
  in schema `tenant`)." Why: S10 creates tables by generated migrations.
- `docs/contracts/tenancy.md` §3: the two functions of 3.1, `EXECUTE` for both app roles. New
  §8.4: "`pnpm db:migrate` ends with the generated migrations: after the files of each tenant
  database it renders, from the plans of pending requests, SQL by fixed templates and applies it
  as the migrator, recording each in `meta.generated_migrations`. A plan carries ids and an
  enumerated kind only; no text from a tenant enters SQL. `--generated` runs this phase alone."

**TS10B**

- `docs/contracts/records.md`:
  - §1.1 appended: "…unless the tenant's placement moved the type (§1.8)."
  - New §1.8, placement: "A tenant may hold a placement of a json type
    (`tenant.record_type_placements`, `tenant.record_type_columns`). Inside a tenant transaction,
    a type whose placement is `moved` or `reverting` is served as a `table` type: its table is the
    placement's, and each field with a `live` column row has the column `f_<hex of its id>`;
    every other field is stored in `extra`. A field with an `added` or `filling` column row is
    read from `extra` and, while `filling`, written to both. The configuration is never changed by
    a placement. In `switching` and `reverting`, `create`, `update` and `remove` of the type throw
    `RecordTypeMovingError` before anything is written."
  - §5: "`type` is the type as §1.8 places it in the running transaction."
  - §6.1: the errors gain `RecordTypeMovingError` (`code: 'RECORD_TYPE_MOVING'`).
  - §6.13 (T02B's guard), appended: "On a moved type a field counts as indexed when its column is
    `live` and its index `ready`."
  - §7.2: "`insertRawRecord` writes to the table of the type as §1.8 places it."
- `docs/contracts/tenancy.md` §4.1: "`tx.storage.types` holds the tenant's placements in states
  `copying`, `ready`, `switching`, `moved`, `reverting`, read after the shared lock; the
  transaction sets `erp.type_moves`." §9: "with `RECORDS_TEST_PLACEMENT=moved`,
  `createTestTenant` places the sample json type in the shared test table of the `moved` target."

No frozen test file is expected to change: `storage-layout.test.ts` pins the hand-written tables,
and the catalog tests never see a generated table (2.3). If one fails, the fix goes under the same
record line.

## 7. What people using the app notice

Nothing until one of their record types passes 800,000 records. Then, at the switch: for up to
about 5 seconds, saving a record of that one type answers "Saving is paused for a few seconds
while these records are moved. Try again in a moment.", and what was typed stays in the form.
Reading goes on; other types are not touched. Afterwards, lists of that type filtered or sorted by
indexed fields are faster. Kept small: the window happens at the staff click or in quiet hours
(02:00 to 05:00 UTC by default); it covers one type of one workspace; a failed check leaves
everything as it was. Staff get the page "Large record types". A field added to a moved type is
saved at once; it becomes fast to filter on after the next hourly run.

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

No outside account. Until GitHub runs jobs, the hourly workflow does not run: an operator runs
`pnpm db:migrate --generated` (the job worker's stand-in is T02A's drain mode). Lines:

- Section 10 (CI workflow), TS10A: "**Generated migrations.** The workflow `generated-migrations`
  runs `pnpm db:migrate --generated` every hour with the migrator secret. While GitHub runs no
  jobs, run it by hand when the page 'Large record types' shows a type waiting for its table.
  Confirm: `pnpm db:typemoves status` lists no pending request."
- Section 9 (live checks), TS10B: "Before the first real move, rehearse on a Neon branch of the
  production database: point the `rehearsal` target at it and run `pnpm rehearse:typemove`; write
  the window into `docs/KPI_LOG.md`." And: "Set a log alert on `typemove.failed` and
  `typemove.window_abandoned`."
- Section 11 (notes kept from the build), TS10B: "To move a type back in an emergency: `pnpm db:typemoves revert --tenant <id>
  --type <id>` with the migrator's direct URL; saves of that type are refused while it runs."

## 9. Tests and measurements

**TS10A.** `packages/db/test/generated/plan.test.ts` (schema, names), `render.test.ts` (fixed
cases, property-based plans, every identifier pattern), `render-check.test.ts` (rendered samples
pass `tools/checks/migrations.mjs` on a temporary root), `apply.test.ts` on the `moved` target
(create, columns, index, a failed concurrent index, parity after a column is added to a scratch
base table, a stop between DDL and ledger, a second run that changes nothing, two databases),
`replay.test.ts`, `placements.test.ts` (transitions and `rev`), `no-generated-in-test.test.ts`
(no `rt_m_` table on the `test` target), the K1 cases of 5.1, `pnpm kpi:k4 --gate` (two
migrations). Acceptance: `pnpm accept:run --only
verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`.

**TS10S.** `packages/server-admin/test/record-type-moves.test.ts` (each procedure, states,
audit), the staff matrix rows (`pnpm kpi:k2 --gate`), `e2e/admin/record-type-moves.spec.ts`
(list, confirm, settings) and its accessibility scan. Acceptance: `pnpm accept:run --only
verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k2 --strict`.

**TS10B.** `packages/db/test/type-placements.test.ts` (prologue, setting, cache, lock),
`packages/db/test/type-moves-guard.test.ts` (the trigger in every state, by plain SQL, with and
without the setting), `pnpm test:moved`, `packages/records/test/move/*` on the `moved` target
(copy with writers, stop and resume at every stage, a value that does not cast, the full check
finding and repairing a planted difference, the window under writers, an abandoned window,
fields added after the move through all four column states with writers, cancel, retry, clean,
revert), `packages/server/test/jobs/record-type-moves.test.ts` (watch and run in the worker and
in drain mode, with T02A's `runJobsUntilIdle`), the guard and plan tests for `native`, the client
text test, `e2e/record-type-moving.spec.ts` (a save refused in the window keeps the input).

KPIs (`tools/kpi/typemove.mjs`, `pnpm kpi:typemove [--gate]`, readings in `autobuild/kpi.json`
and a row in `docs/KPI_LOG.md`), on the `perf` target after `pnpm perf:seed` and `pnpm kpi:k3`:
the 2,000,000-record type of the K3 seed is flagged (thresholds lowered by environment), its
table generated, copied with a writer saving 20 records a second of that type, confirmed and
switched; then the K3 queries run on it; then it is reverted, so the perf data is as before.

| KPI | Target |
| --- | --- |
| KTM1 lists and totals on the moved type | list p95 at most 300 ms, grouped total at most 1,000 ms (the K3 query set) |
| KTM2 preparation of 2,000,000 records under writes | copy and full check at most 30 minutes; recorded |
| KTM3 the window | at most 5 s; longest wait for the exclusive lock at most 500 ms |
| KTM4 the switch under load (`pnpm rehearse:typemove`) | 0 failed requests of at least 5,000 except `RECORD_TYPE_MOVING` on saves of the moving type during the window (at most the window's length times the write rate, plus 5); after the switch, every record of the type equals what the API last answered (id, version, values) |
| KTM5 cost of a save with no move active | save p95 at most 5 % above T02B's KS4 reading (`pnpm perf:writes`) |
| KTM6 revert of 2,000,000 records | recorded, no target |

`pnpm rehearse:typemove` (`tools/rehearse/typemove.mjs`, suite `rehearse:typemove`): the
rehearsal target, a tenant with a type of 30,000 records (threshold 20,000 by environment), T02A's
load generator with saves on that type, the watch, the phase, the run and a confirmation, load
going on for at least 1,000 requests after the switch. K1, K2, K4 as usual; K3 not worse.
Acceptance: `pnpm accept:run --only
verify,test:e2e,test:moved,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:typemove,rehearse:typemove
--strict`.

## 10. Interfaces other parts rely on

No later part builds on S10. These are the names other parts meet:

- **Every part that reads records**: only through `tableOf`, `rowColumns`, `fieldSql` and the
  store, as part 2 already requires; then a moved type is served without knowing it. A part that
  writes SQL naming `tenant.records_v2` for a type (outside `packages/records/src`) must call
  `placedType(type)` first.
- **A part that adds a column to `tenant.records_v2`**: nothing to do; the next `pnpm db:migrate`
  adds it to every generated table (2.5). An online step that fills such a column must reach rows
  through `tableOf` of the placed type, or also fill generated tables.
- **Part 30 (TS6D, moving a tenant).** Generated tables are named `tenant.rt_m_<40 hex>` and need
  the policy `record` (record-id column `id`) in `MOVE_POLICIES`, by that prefix.
  `tenant.record_type_placements` and `tenant.record_type_columns` are `whole`;
  `tenant.record_type_move_dirty` is `whole` with sequence column `seq`. Before copying a tenant
  that has generated tables, the target needs them: `replayGeneratedMigrations({ tenantId, from,
  to })` from `@erp/db`. Whichever of TS10A and TS6D merges second wires this (a pattern entry and
  a call in TS6D's preflight, or a move hook) under rule 10 of `CHAIN.md`. A tenant move is
  refused while one of its placements is `switching` or `reverting`.
- **Part 32 (S9).** A move does not change the configuration, so a rollup's definition hash does
  not change and its rows stay right (ids, versions and values are the same). If S9 hashes the
  placed type, it rebuilds once; harmless.
- **Part 15 (T15D).** If its registry `TYPED_TABLES` is merged, `typedTable(name)` returns a plain
  user-row definition for names matching `^rt_m_[0-9a-f]{40}$` (added by whichever of TS10B and
  T15D merges second). Typed tables of documents are never moved: only json types are flagged.
- **Part 11 (T11D).** If its alert rules are merged: `record_type_move_failed` (a row in `failed`)
  and `record_type_move_capped` (`table_cap`), read from `platform.record_type_moves`.
- **Part 12 (T12A, T12H).** Staff permissions `recordTypeMoves.read` and `.manage` join the staff
  role data; no staff procedure of this part reaches a tenant database.

Assumed about tracks not merged when this was written: T02B as its design section 10 and spec
say (`tx.storage`, `currentTenantStorage()`, the shared and exclusive tenant lock with key
`hashtextextended('erp.records:' || tenant_id, 0)`, `tenant.records_v2` with `data_long`,
`tenant.record_counts`, `countLiveByType`, the event `record_counts.refreshed`, `QueryLimitError`,
`suggestIndex`, the "Record storage" section, the check `record-tables`); T01B's `planList`,
`maintainIndex`, `tenant.record_index_fields`; T02A's `defineJob`, `onEvent`, `defineSchedule`,
`again`, `runJobsUntilIdle`, queue `bulk`, the Operations page and the load generator of K4. If a
name differs, the step uses the merged name and keeps the behaviour described here.

## 11. Corrections

- **`autobuild/tracks.json`: replace TS10 (6 steps, needs T02B) by three tracks:**
  - `TS10A`, part 33, "Generated tables: plans, migrations and the runner", groups "S10",
    `needs: []`, 11 steps. It needs nothing unmerged: it can start today.
  - `TS10S`, part 33, "Staff page for large record types", groups "S10", `needs: ["TS10A"]`, 6
    steps.
  - `TS10B`, part 33, "Moving a very large record type", groups "S10", `needs: ["T02B",
    "TS10S"]` (T02B brings T02A and T01B; TS10S brings TS10A), 19 steps.
  36 steps in all, against 6: the part holds a DDL generator, a state machine with a copy, a check
  and a window, a placement in the record store proven by every frozen suite, and three
  measurements.
- **Shared files** where two of these tracks add lines: `packages/db/test/client-role.extras.json`
  and `packages/db/test/tenant-rows.ts` (TS10A only, in fact); `tools/db/typemoves.mjs` (TS10A
  creates, TS10B adds `revert`); `apps/admin/src/router.tsx` and the admin menu (TS10S, TS10B's
  link on Operations); `tools/accept/suites.json`, `package.json` scripts, the catalogs,
  `docs/contracts/records.md` and `tenancy.md` (TS10A, TS10B). Outside this part, TS10B edits
  `packages/records/src/store/{get,write,list,totals,guard,index-plan,index-entries}.ts` and
  `packages/db/src/tenant-db.ts`, which T03, T07D and T12C also edit; whichever merges later
  repeats a small merge.
- **Roadmap S10**, "the type's storage setting switches": the configuration does not change; a
  per-tenant placement does (2.1). "Flagged on the staff Operations page": on a page of its own,
  counted on the Operations page (4.2, 4.3).
- **`autobuild/audit/code-facts-and-contracts.md`, B3 and B1.6**: S10 does not change records §3.3
  or configuration §2.2; it changes records §1.1, §1.5, §1.8 (new), §5, §6.1, §6.13, §7.2 and
  tenancy §3, §4.1, §8.4 (new), §9. It does not create tables outside migrations: generated
  migrations are migrations, applied by the migration runner and recorded in a ledger.
- **`docs/plan/DATA_MODEL.md` §5.4**: S10 decides it needs a physical mapping table, built as
  `tenant.record_type_placements` with `tenant.record_type_columns`, not `field_storage`.
- **`docs/plan/BUILD_ORDER.md`**, "What interrupts people", S10: saves of the moving type are
  refused (not paused) for up to about 5 seconds, with a message; reads go on.
- **`docs/design/part-02.md` section 10** says S10 "reads `jobs.*` for its dashboards": it does
  not; its page reads `platform.record_type_moves`.
- **`docs/design/part-32.md` 2.7** assumes the move changes the type's `storage` and `table`, which
  changes the rollup hash: it does not, and nothing in S9 needs it to (section 10).
- **`docs/design/part-30.md` 2.18** lists typed tables as `tenant.rt_*`: generated tables fit that
  prefix but need the pattern entry and the replay of section 10 before a tenant with a moved
  type can move.
- **5.2 and 9 (TS10S), 22 December 2026**: K2 does not run the staff matrix, so the rows are
  `packages/permissions/test/matrix/part-33.test.ts`; and `support` gets `recordTypeMoves.read` through the
  additive platform migration `3310`, since staff roles are rows (`docs/HOWTO.md`, "Add a staff permission").

- **2.13, 3.1 and 4.2 (TS10S as built), 25 December 2026**: quiet hours are UTC, start included,
  end not, also across midnight; the same start and end mean "never switch"; a staff confirm does
  not wait for them. In a workspace whose `recordStorage.tenant` has `records` other than `split` a
  request stays `requested` without an error; it can be cancelled. `tablesInDatabase` counts
  reported rows (`created` to `reverted`), not tables: never shown to staff as a number of tables;
  `pnpm db:typemoves status` gives it, and TS10B's jobs hold the cap against the real tables. A
  cancel wins over a later confirm or retry (the job acts on it first; then wait for `cancelled`
  and `prepare` again); after the switch has begun it does nothing. `prepare` clears the old
  confirm, cancel and retry, `retry` the confirmation. All four requests answer `NOT_FOUND` for a
  workspace that is not active; an earlier request stays and is acted on if it is opened again.
  The item adds `cancelRequestedAt` (a cancel waits while it is set and the state allows one) and
  `retryRequestedAt` (only the last click; stays after a second failure). `confirm`, `cancel` or
  `retry` without a row is `invalid_state`.
