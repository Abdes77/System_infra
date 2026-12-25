# Design of part 02: "Solid ground"

Two tracks. **T02A** is work group S2: a job worker and the outbox handlers. **T02B** is work
group S1: the split of the `records` table and what keeps lists fast on very large tables.
Specs: `autobuild/archive/T02A/SPEC.md` and `autobuild/archive/T02B/SPEC.md`. Requirement ids are
`Q2.1` to `Q2.19` (T02A) and `Q2.30` to `Q2.47` (T02B).

Words used below. A **job** is work done outside a web request. The **outbox** is the table
`tenant.outbox`: a change writes one row per event into it, in its own transaction. A **queue**
holds jobs that wait. The **worker** is a program that never stops and runs jobs. A **handler** is
the code of one job. A **pointer** is a small row that says "there is work for this tenant".

## 1. What the part delivers, and what stays out

T02A: every event a change writes reaches the handlers that asked for it, once, also after a
crash; work can be queued, delayed, retried, scheduled and watched; staff see failed jobs and can
retry them; a transaction that runs too long is ended. T02B: records live in a table split into
32 parts, existing data is moved tenant by tenant while people work, and the guards of decision
008 keep large lists fast (a stop on slow queries, a refusal that names the field to index,
capped counts), with the index of part 1 used for ranges and text and filled by a queued job.

Out: the container host itself (no account; section 8); automations, PDFs and webhooks that will
use the queue (later parts); moving the sign-in code email (2.8); a held publish (2.16); slot
columns (2.14); the index for totals (S9); moving one very large type to its own table (S10);
dropping the old tables.

## 2. Design decisions

### T02A (S2)

**2.1 The queue.** Decided by decision 016: a queue inside PostgreSQL, pg-boss, behind a small
interface. Pin: `pg-boss` 12.41.0 (MIT; needs Node 22.12 or newer). Today's code differs from
what the record assumed in three ways, and the design adapts:

- Forced row-level security binds every role, so no role can read `tenant.outbox` across tenants.
  The dispatcher (the part of the worker that feeds the queue) therefore never reads a tenant
  table. It reads **pointers** from a table outside schema `tenant` (2.2).
- The platform runs on functions that live 30 seconds, and no container host exists. pg-boss's
  own `work()` loop and its cron keeper assume a process that stays up. The worker uses `work()`;
  the stand-in (2.7) uses `fetch`, `complete` and `fail`; schedules use our own table (2.9).
- Only `packages/db` may use a database driver (`tools/checks/db-access.mjs`). pg-boss is
  constructed only in `packages/db/src/queue.ts` (entry `@erp/db/queue`); `pg-boss` and `pg` are
  added to that check's driver names.

Rejected: Vercel Queues (runner-up of `docs/plan/STACK.md`; a second system to restore and to
isolate); a queue table of our own (retry, back-off, expiry and group limits written again).

**2.2 How the queue learns about work.** Choice: the transaction that writes an outbox row also
writes one row into `jobs.due` (tenant id, outbox id, topic, time). App roles may only insert
there, and only for their own tenant. A fourth login role, `erp_dispatch`, reads and deletes
these rows and owns the queue's content. It holds nothing on any tenant, platform or sign-in
table. Rule: **a pointer is a hint; the durable row decides.** A pointer to a row that does not
exist, or that is already handled, does nothing. Rejected: a second policy on `tenant.outbox` for
the dispatcher (the frozen catalog test allows exactly one policy per tenant table, for good
reason); a loop over all tenants every second (1,000 transactions per second for nothing).

**2.3 What a queued job carries.** Identifiers only (decision 016): `{ v: 1, job, tenantId, ref,
n }`. `ref` is the outbox row id, or null for a scheduled job; `n` counts continuations (2.6).
The payload stays in the tenant's outbox row and is read by the handler's own role inside that
tenant. An explicit job is an outbox row with topic `job.<name>`, as `enqueueJob` writes today.

**2.4 Delivery and "once".** The dispatcher turns one pointer into one queue job per subscribed
job. A new tenant table, `tenant.jobs_done (tenant_id, outbox_id, job)`, records which job has
finished which event. The runner skips a job that is recorded there. A handler that changes data
calls `ctx.commit(change)`: `commitChange` plus the insert into `jobs_done` in one transaction, so
a database effect happens exactly once. An effect outside the database (an email) can repeat
after a crash; the handler passes `ctx.idempotencyKey` to the provider. `outbox.processed_at` is
set when every subscribed job is recorded. Rejected: a `handled text[]` column on `tenant.outbox`
(an update of a shared row by several jobs, and a risk to frozen tests that pin that table).

**2.5 Queues.** Decision 016 names queues by kind. Six pg-boss queues, all with policy
`exclusive` (one waiting or running job per key; the key is `<job>:<ref or tenant>#<n>`, so a
pointer delivered twice queues once):

| Queue | For | Running at once per worker | Per tenant at once | Attempts | First retry, doubling, at most |
| --- | --- | --- | --- | --- | --- |
| `interactive` | what a person waits for (email) | 8 | 2 | 5 | 5 s, 5 min |
| `automation` | reactions to record events | 4 | 1 | 5 | 30 s, 1 h |
| `bulk` | long work in slices (fills, imports) | 2 | 1 | 5 | 60 s, 1 h |
| `pdf` | document rendering | 2 | 1 | 3 | 30 s, 10 min |
| `staff` | jobs that need the admin role | 2 | 1 | 5 | 60 s, 1 h |
| `dead` | final failures, read by the worker itself | 1 | - | 1 | - |

"Per tenant" uses pg-boss groups (`group: { id: tenantId }`, `groupConcurrency`). It is a
fairness control, not an exact limit (decision 016). Every run has a time limit of 20 seconds
(`AbortSignal`; pg-boss `expireInSeconds` 30 as the backstop). After the last attempt the job
goes to `dead`, whose consumer writes a row of `jobs.failures`.

**2.6 Long work.** A handler that is not finished returns `{ again: { afterSeconds? } }`. The
runner queues a continuation (`n + 1`) and completes the run; it is not an attempt. The handler
keeps its own cursor in a durable row. So every run fits in 20 seconds, in the worker and in the
stand-in. Rejected: long time limits per queue (the stand-in could not run them).

**2.7 The worker and its stand-in.** A new app, `apps/worker`, runs the dispatcher (once a
second) and the handlers of `interactive`, `automation`, `bulk` and `pdf` as `erp_client`. Jobs
that need `erp_admin` are staff code, so their worker entry is `apps/admin/server/worker.ts`
(queue `staff`); it does not dispatch, because it does not know the client's handlers. A job
whose name starts with `staff.` goes to queue `staff`; no other job may. **Stand-in for the
missing host ("drain mode"):** the every-minute cron route runs one bounded pass (dispatch,
schedules, `fetch`, run, `complete` or `fail`, the `dead` queue) when no worker has shown a
heartbeat for 30 seconds. Both modes call the same `runJob`. The admin API gets the same cron
route for queue `staff`. Rejected: no stand-in (nothing would run in production until the owner
opens an account); pg-boss `schedule()` (its lease assumes a process that stays up).

**2.8 Handlers that exist, and first real work.** Other parts add entries to the map
`outboxHandlers` in `packages/server/src/cron.ts` (`Record<string, OutboxHandler>`; parts 1, 3
and 5 do). The map stays, with its shape. Every entry becomes a job named `on.<key>` on queue
`interactive`, called with `{ id, tenantId, topic, payload, attempts }` as `tenancy.md` §5.4
says. So a handler written before or after this track runs on the queue without a change.
`outboxJob()` leaves the `jobs` list of that file, so nothing is delivered twice; `processOutbox`
stays as a function, used by its tests only. The other entries of the list (usage sweep, domain
re-check, what part 1 adds) stay in the every-minute sweep as they are. This track's own first
job is the invitation email, `auth.invitation.email` on topic `invitation.create`. The sign-in
code email stays in the request: the code is stored hashed (`tenancy.md` §1.3) and would sit in
clear in an outbox row, and a sign-in on `app.<domain>` has no tenant to queue for.

**2.9 Schedules.** Our own table `jobs.schedules`, claimed with one `update … returning`. A
schedule names a job and an interval of at least 60 seconds, and runs once per active tenant
(`sweep_tenants`). Work that must see all tenants at once stays in the cron sweep.
Built (T07A): a tenant that lacks the job's feature gets no job from a schedule, since the run
would only be skipped; otherwise each hourly schedule filled the cron route's drain with one
skipped job per active tenant.

**2.10 Transaction limits.** The roadmap asks for 5 seconds in requests and 30 in the worker.
PostgreSQL 16 has no `transaction_timeout`. Choice: a deadline in `inTenantTransaction`
(`packages/db/src/tenant-db.ts`): when it passes, the running statement is cancelled and every
later statement of that transaction rejects with `TransactionTimeoutError`, so it rolls back.
Backstops in the database, set for the transaction only: `statement_timeout` (the smaller of
today's 10 s and the limit) and `idle_in_transaction_session_timeout` (the limit plus 2 s). The
migrator is exempt. `TENANT_TX_LIMIT_MS` overrides (0 switches it off, for tools). A transaction
that used more than half its limit is logged (`tx.slow`); a timeout is logged as `tx.timeout`.
A request flow that does not fit in 5 seconds is moved into a `bulk` job by the same step; the
limit is never raised for it.

**2.11 Failed jobs for staff.** Own table `jobs.failures`, so the screen does not depend on
pg-boss's tables and survives a rebuilt queue. The admin API reads it through a connection as
`erp_dispatch`. Rejected: granting `erp_admin` rights on the queue's tables.

**2.12 Rebuild.** The queue is disposable (decision 016). `pnpm jobs:rebuild` writes pointers
again, tenant by tenant as `erp_client`, for every outbox row with `processed_at is null and
attempts < 10`. A job that failed for good sets `attempts = 10` on its outbox row, so a rebuild
does not start it again; a staff retry sets it back to 0.

### T02B (S1)

**2.13 Where the split table lives.** Decisions 006 and 007: 32 parts by a hash of `tenant_id`.
"No table is dropped or renamed" (`autobuild/CHAIN.md`), so the split form is a **new** table,
`tenant.records_v2`, and `tenant.records` stays. The 32 parts are tables too. In schema `tenant`
they would break three frozen tests (each would need a row factory, and `erp_client` would hold
grants on 64 more tables). Choice: the parts live in a new schema, **`tenant_part`**, on which
the app roles hold nothing. Reads and writes go through the parent, whose policy and grants
apply. Each part is still protected with `tenant_fn.protect`, and a new catalog test covers the
schema. The index table of part 1 (`tenant.record_index`, track T01B) is split the same way
(`tenant.record_index_v2`). `tenant.record_index_fields` (one row per field) is not moved.

**2.14 Columns and indexes of `records_v2`.** The columns of `tenant.records`, plus `data_long
jsonb` for long text (decision 007). Indexes, all `where deleted_at is null`: by type and id, by
type, owner and id, by type, creation time and id, and every further index `tenant.records` has
when the track starts. Not built: an index by status (no such column exists), an index by
`updated_at` (every save would have to move an index entry), slot columns (decision 007 leaves
them to this group "only if measured too slow": the index table is the chosen way, and K3
decides).

**2.15 The switch.** Each tenant has a storage state for its records: `legacy` (old table),
`copying` (old table, changes noted), `split` (new table). Every tenant transaction learns the
state in the statement that already sets its time limit. The record store names its tables
through one seam, `tableOf(type)` and `rowColumns(type)` in `packages/records/src/store/get.ts`.
The seam keeps its signature, because parts 1 and 3 call it while this track is built: it reads
the state of the running tenant transaction (kept by `@erp/db` in an `AsyncLocalStorage`, Node's
way to carry a value along one chain of calls). A write transaction first takes a shared lock on
the tenant (an advisory lock: a named lock that PostgreSQL holds until the transaction ends).
The online step copies a tenant's rows, copies again what changed meanwhile (a trigger on the
old tables notes the changed ids), then takes the same lock exclusively for a few milliseconds,
copies the last changes and sets `split`. Writers of that tenant wait for those milliseconds; no
request fails. Rejected: renaming tables (forbidden); writing to both tables for a while (twice
the writes, and a lost update when two writers race at the flip); a state kept in the platform
database (cached per process, so two processes could disagree); a new parameter on `tableOf`
(every call site of three tracks would change at the merge).

**2.16 "Publishing waits for a job".** Decision 009 says a release that needs a data job goes
live only after the job finished. Part 1 already built the half that matters for an indexed
field: a state row per field, and the index is used only when its row is `ready`
(`docs/design/part-01.md`, 2.3 fork 3). The publish itself stays immediate (`configuration.md`
§7.14 is unchanged), and `indexed` never changes the rows of a result (`records.md` §2.4), so
nothing can go wrong in between. This track moves the fill from the every-minute route, where it
gets 20 seconds a minute, onto queue `bulk`, started by the event `config.published`. Rejected:
holding the whole publish until the fill ends (the administrator would wait minutes for no gain,
and every caller of publish would need a "pending" state). F4 (a field type change) does need a
held publish; it builds that itself on T02A's jobs (section 11).

**2.17 The guard.** Decision 008 fixes the numbers. Part 1's `planList` answers `lookup`, `walk`
or `scan`. A `scan` reads every record of the type. The guard acts on a `list` whose plan is
`scan` and that filters or sorts on any field other than `id`, `owner_id` and `created_at`, and
on every `totals` with a filter or a grouping. From 25,000 live records of the type the query is
stopped after 2 seconds, and a list carries a note that names the fields whose index would help.
From 50,000 a list is refused at once, naming one such field, when there is one. A query no
index can help (a filter on long text, a sort by `updated_at`, a total) is never refused, only
stopped after 2 seconds. Counts come from a table refreshed every 10 minutes by a scheduled job.

**2.18 More queries the index can serve.** Part 1 left two things to this group. (a) Ranges: the
lookup plan also takes the ordering comparisons on a ready number, date or date-time field, when
the range holds at most 20,000 entries. (b) Text: fields of type text, email, phone and URL can
be flagged; their entry is the first 200 characters in `v_text`, used for `eq` and `in` only.
Entries only supply candidate ids and the full filter runs on the rows, as in part 1, so a
shortened value cannot change a result. Text is never used for sorting: the store sorts text by
an ICU collation and the index by bytes. Without (a) and (b) the refusal of 2.17 would name
fields nobody can index.

**2.19 Capped counts.** A `count` without grouping stops at 10,000 and then says so (`capped`).
Grouped counts, sums and averages stay exact: a capped sum would be a wrong number.

**2.20 Long text.** In the split layout a save writes long-text values into `data_long` and
removes them from `data`. A read takes `coalesce(data_long -> id, data -> id)`. So the copy does
not need the configuration, and an existing value moves the next time its record is saved.
Rejected: moving all values during the copy (the step would have to read every tenant's
configuration; nothing is wrong while a value still sits in `data`).

## 3. Data

### T02A: migrations `packages/db/migrations/tenant/`

- **`0200_jobs_queue.sql`**: first line `-- erp:no-transaction`, then exactly the text of
  `getConstructionPlans('pgboss', { createSchema: true })` of pg-boss 12.41.0 (it carries its
  own `BEGIN` and `COMMIT`). A test compares the file with that call. The file is recorded in
  `THIRD_PARTY.md`. (Checked on 7 December 2026: `tools/checks/migrations.mjs` accepts it.)
- **`0201_jobs_tables.sql`**: stops with `role erp_dispatch is missing: run pnpm db:setup` when
  the role does not exist. Creates schema `jobs` and:
  - `jobs.due (seq bigint generated always as identity primary key, tenant_id uuid not null,
    outbox_id uuid not null, topic text not null, run_at timestamptz not null default now(),
    tries int not null default 0, created_at timestamptz not null default now())`, index
    `jobs_due_run_idx (run_at, seq)`. Row-level security enabled and forced. Policy
    `due_insert`: `for insert to erp_client, erp_admin with check (tenant_id =
    nullif(current_setting('app.tenant_id', true), '')::uuid)`. Policy `due_dispatch`: `for all
    to erp_dispatch using (true) with check (true)`.
  - `jobs.schedules (name text primary key, job text not null, every_seconds int not null check
    (every_seconds >= 60), next_run_at timestamptz not null default now(), last_run_at
    timestamptz, updated_at timestamptz not null default now())`.
  - `jobs.workers (id uuid primary key, kind text not null check (kind in ('worker', 'staff',
    'drain')), queues text[] not null, build text, started_at timestamptz not null, seen_at
    timestamptz not null)`.
  - `jobs.failures (id uuid primary key, queue text not null, job text not null, tenant_id uuid,
    outbox_id uuid, attempts int not null, code text not null, message text not null, failed_at
    timestamptz not null default now(), state text not null default 'open' check (state in
    ('open', 'retried', 'discarded')), resolved_at timestamptz, resolved_by uuid)`, index
    `jobs_failures_state_idx (state, failed_at desc)`. `id` is the queue job's id.
  - Grants. `usage on schema jobs` to `erp_client`, `erp_admin`, `erp_dispatch`. `insert on
    jobs.due` to `erp_client`, `erp_admin` (never `select`; the code inserts without
    `returning`). To `erp_dispatch`: `select, insert, update, delete` on the four `jobs` tables;
    `usage` on schema `pgboss`; `select, insert, update, delete` on all its tables, `usage` on
    its sequences, `execute` on its functions.
- **`0202_jobs_done.sql`**: `tenant.jobs_done (tenant_id uuid not null, outbox_id uuid not null,
  job text not null, done_at timestamptz not null default now(), primary key (tenant_id,
  outbox_id, job))`, `select tenant_fn.protect('tenant.jobs_done')`.

`pnpm db:setup` (`tools/db/setup.mjs`) creates `erp_dispatch` (local password
`erp_dispatch_local`): login, not superuser, no `BYPASSRLS`, member of no role, owns nothing.
`packages/db/test/client-role.extras.json` gains `"USAGE on schema jobs"`, `"INSERT on
jobs.due"` and `"SELECT, INSERT, UPDATE, DELETE on tenant.jobs_done"`;
`packages/db/test/tenant-rows.ts` gains a row factory for `jobs_done`. No online step: an outbox
row that is still unprocessed when the track is deployed is picked up by `pnpm jobs:rebuild`,
which the release notes of the track name. Nothing of a tenant changes. `tenant_fn.purge_tenant`
is not changed: it already clears `tenant.jobs_done`; a job of a tenant that is gone is dropped
by the runner, and rows of `jobs.due` and `jobs.failures` hold identifiers only (failures older
than 90 days are deleted by the worker's housekeeping).

### T02B: migrations `packages/db/migrations/tenant/`

- **`0250_records_storage_state.sql`**:
  - schema `storage`; `storage.defaults (key text primary key, value text not null, updated_at
    timestamptz not null default now())`; `usage` on the schema and `select` on the table to
    `erp_client`, `erp_admin`. One row: key `records`, value `'split'` when
    `pg_relation_size('tenant.records') = 0` (a database that never held a record), else
    `'legacy'`. (The migrator cannot count rows: forced row-level security hides them.)
  - `tenant.storage_state (tenant_id uuid not null, key text not null, value text not null,
    updated_at timestamptz not null default now(), primary key (tenant_id, key))`, protected;
    `insert, update, delete` revoked from the app roles. The state of a tenant is its row with
    key `records`, else the row of `storage.defaults`.
  - `tenant.records_copy_dirty (tenant_id uuid not null, seq bigint generated always as
    identity, id uuid not null, primary key (tenant_id, seq))`, protected; `select, update,
    delete` revoked from the app roles.
  - function `tenant_fn.records_legacy_guard()` and statement-level `after` triggers
    `records_legacy_guard_ins`, `_upd`, `_del` on `tenant.records` (transition tables), and the
    same three on `tenant.record_index` (they note `record_id`). The function reads the state of
    the transaction's tenant. `legacy`: nothing. `copying`: inserts the changed record ids into
    `records_copy_dirty`. `split`: raises `records of this tenant moved to the split table`
    unless `current_user` is `erp_migrator`. The triggers make an old build safe while a tenant
    is `copying` and make a forgotten code path loud instead of silently stale.
- **`0251_records_v2.sql`**: schema `tenant_part` (no grant to any app role);
  `tenant.records_v2` with the columns and the two check constraints of `tenant.records` in the
  same order, then `data_long jsonb not null default '{}'` with check `jsonb_typeof(data_long) =
  'object'`; `primary key (tenant_id, id)`; `partition by hash (tenant_id)`; parts
  `tenant_part.records_v2_p00` to `_p31` (`for values with (modulus 32, remainder n)`); indexes
  `records_v2_type_idx (tenant_id, type_id, id)`, `records_v2_owner_idx (tenant_id, type_id,
  owner_id, id)`, `records_v2_created_idx (tenant_id, type_id, created_at, id)`, each `where
  deleted_at is null`, plus a twin of every other index of `tenant.records`;
  `tenant_fn.protect` on the parent and on each part.
- **`0252_record_index_v2.sql`**: `tenant.record_index_v2` with the columns, the primary key
  `(tenant_id, type_id, record_id, field_id)` and the five partial indexes of
  `tenant.record_index` (migration `0111_launch_record_index.sql`) written out again,
  `partition by hash (tenant_id)`, parts `tenant_part.record_index_v2_p00` to `_p31`, protected
  like 0251. Grants as on `record_index`.
- **`0253_record_counts.sql`**: `tenant.record_counts (tenant_id uuid not null, type_id uuid not
  null, live_count bigint not null, counted_at timestamptz not null, primary key (tenant_id,
  type_id))`, protected.

Each new tenant table gets a row factory in `packages/db/test/tenant-rows.ts` and a line in
`client-role.extras.json` (`SELECT on tenant.storage_state`, `INSERT on
tenant.records_copy_dirty`, the four verbs on the others, `USAGE on schema storage`, `SELECT on
storage.defaults`). A test compares column by column (name, type, null, default) `records_v2`
with `records` and `record_index_v2` with `record_index`, and index by index.

### T02B: the online step `packages/db/online/0250_records_split.ts` (id `0250_records_split`)

The engine is `packages/db/src/records-split.ts`; the step and `pnpm db:storage` call it. It
works as the migrator, one tenant at a time (`tenantDbFor(tenantId, 'migrator', ctx.env)`), on
**every** tenant of the database whatever its status: `ctx.forEachTenant(fn, { all: true })`, a
new option that lists `platform.tenants` instead of `sweep_tenants`. Per tenant:

1. **Begin.** Under the exclusive tenant lock (`lock_timeout` 500 ms, retried): write state
   `copying`. A tenant already `split` is skipped.
2. **Copy.** Batches of 1,000 by `id` (keyset: each batch starts after the last id of the one
   before), one transaction each: `insert into tenant.records_v2 … select … from tenant.records
   … for share`, `on conflict (tenant_id, id) do update … where records_v2.version <
   excluded.version`; then the index rows of those records (delete in `record_index_v2`, insert
   from `record_index`, by tenant, type and record id). `data_long` starts empty (2.20). The
   last id is saved with `ctx.saveState` after each batch, so a stopped step continues there.
3. **Catch up.** While more than 200 ids are noted: take 1,000 rows out of `records_copy_dirty`
   and copy those ids again in the same transaction (an id with no row left is deleted in v2).
4. **Flip.** One transaction: exclusive tenant lock (`lock_timeout` 500 ms, retried with a
   pause), copy the remaining noted ids, write state `split`.
5. **Check.** In batches: every row of `tenant.records` of the tenant has a row in `records_v2`
   with the same or a higher version. A row that fails is copied (same `where` rule) and counted
   as `repaired` in the step's state and its log line.

When every tenant is `split`: set `storage.defaults` to `split`, then walk the tenants once more
and treat each one without a state row as in steps 1 to 5 (a tenant created while the step ran).
The lock key is `hashtextextended('erp.records:' || tenant_id, 0)`. The old tables keep their
rows; nothing is deleted. `pnpm db:storage status` prints the default and the tenants per state;
`pnpm db:storage revert --tenant <id>` copies a tenant back under the exclusive lock (its
writes wait or fail meanwhile; an emergency tool) and sets `legacy`.

**Existing tenants** keep every record, with the same ids, versions and timestamps. Search rows
(`tenant.search_index`) and the state rows of `record_index_fields` are keyed by ids and stay
valid. Configuration is not touched. **Order at a release:** migrate, deploy, let the old build
end its requests, then `pnpm db:online` (part 1 makes a release wait for its migration). An old
build never sees `records_v2`; started too early, the step's triggers refuse that build's writes
for tenants already `split` instead of losing them.

## 4. Server, API and client

### T02A

**`packages/db`.** `DbRole` gains `'dispatch'` (`loadDbEnv('dispatch')`, URL
`DISPATCH_TENANT_DATABASE_URL`, with `_<ID>` per tenant database like the other roles);
`getTenantDb(id, 'dispatch')` throws `TypeError`. `commitChange` inserts one `jobs.due` row per
outbox row (`run_at` = the row's `available_at`); an event may carry `availableAt`.
`markEventDone(db, outboxId, job, subscribers)` inserts into `jobs_done` and sets `processed_at`
when all `subscribers` are recorded; `failEvent(db, outboxId)` sets `attempts = 10`. Both are
small write transactions beside `commitChange`, like the one `processOutbox` has.
`packages/db/src/queue.ts`: `openQueue(env)` (pg-boss with `migrate: false, createSchema: false`,
`supervise` on in the worker only, its own `pg` pool of at most 4 connections), `ensureQueues`,
`claimDue`, `send`, `fetch`, `complete`, `fail`, `claimSchedules`, `beat`, `failures` (list,
resolve), `stats`. There is one queue per tenant database; a worker opens one per configured
database id.

**`packages/jobs` (`@erp/jobs`; imports `@erp/db` only).** Registry, runner, dispatcher, worker
loop, drain pass, rebuild; `@erp/jobs/testing` has `runJobsUntilIdle()` for tests. Shapes are in
section 10. `packages/server/src/jobs/index.ts` (`registerServerJobs()`: the jobs defined there
plus `registerOutboxHandlers(outboxHandlers)`) and `packages/server-admin/src/jobs/index.ts`
(`registerStaffJobs()`) hold the definitions. `packages/server/src/adapters/jobs.ts` re-exports
`enqueueJob` from `@erp/jobs`.

**One dispatch pass** (`dispatchOnce`): claim up to 500 due pointers by pushing their `run_at`
60 seconds ahead (`update … where seq in (select … for update skip locked) returning`); for each,
find the jobs (`job.<name>`: that job; else the jobs registered for the topic, exact first, then
`<prefix>.*`); send one queue job per job; delete the pointers. Pointers of topics nobody
registered become one `@settle` job per tenant (`interactive`), which sets `processed_at` for up
to 500 ids. A `job.<name>` this process does not know stays (another build may know it); after
10 tries it becomes a failure with code `unknown_job`.

**One run** (`runJob`): check the data; open `getTenantDb(tenantId)` in the process's role; a
tenant that is closed or gone ends the job quietly; a job whose `feature` the tenant lacks is
recorded as done without running; load the outbox row (none, `processed_at` set, or already in
`jobs_done`: end quietly); run the handler with the time limit; record done, or queue the
continuation, or throw a cleaned error (`{ code, message }`, the message through the injected
`scrubError`; never the raw error, which pg-boss would store). On the last attempt `failEvent`
runs first.

**Jobs.** `auth.invitation.email` (queue `interactive`, feature `core`, on `invitation.create`):
reads the invitation by the id in the payload, builds the link from the tenant's primary host
(not from a request), sends through `sendEmail` with `ctx.idempotencyKey`. One job `on.<key>`
per entry of `outboxHandlers`. No new event topic.

**Processes.** `apps/worker/src/main.ts` (`pnpm worker`): `setTransactionLimitMs(30000)`,
`registerServerJobs()`, `startWorker({ role: 'client', queues: ['interactive', 'automation',
'bulk', 'pdf'], dispatch: true })`. `apps/admin/server/worker.ts` (`pnpm worker:staff`):
`setDbRole('admin')`, `registerStaffJobs()`, `startWorker({ role: 'admin', queues: ['staff'],
dispatch: false })`. Each writes a heartbeat to `jobs.workers` every 10 seconds. On `SIGTERM` a
worker takes no new job, lets running jobs end for up to 25 seconds, then stops; a job cut off
returns to the queue when it expires. `tools/dev/stack.mjs` starts both. The cron route
(`packages/server/src/routes/cron.ts`) calls `drainOnce({ budgetMs: 12000 })` first, when
`DISPATCH_TENANT_DATABASE_URL` is set and no `worker` heartbeat is younger than 30 seconds, then
the sweep with what is left of its 20 seconds. In a drain pass a job starts only with 3 seconds
left and is cut off at the budget. The admin API gains the same route (`/api/internal/cron`,
`CRON_SECRET`, entry in `apps/admin/vercel.json`) for queue `staff`.

**Staff API** (`packages/api-contract-admin`, `packages/server-admin`; feature `admin.core`):

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `jobs.overview` | `jobs.read` | none | `{ workers: [{ id, kind, queues, build, seenAt }], queues: [{ name, queued, active, oldestQueuedSeconds }], due: { count, oldestSeconds }, openFailures }` |
| `jobs.failures` | `jobs.read` | `{ state?, tenantId?, cursor?, limit? }` | `{ rows: [{ id, queue, job, tenantId, outboxId, attempts, code, message, failedAt, state }], nextCursor }` |
| `jobs.retry` | `jobs.manage` | `{ id }` | `{ ok: true }` |
| `jobs.discard` | `jobs.manage` | `{ id }` | `{ ok: true }` |

`jobs.read` goes to roles `owner` and `support`, `jobs.manage` to `owner`
(`packages/api-contract-admin/src/roles.ts`). `jobs.retry`: as `erp_admin` in the tenant, set the
outbox row's `attempts` to 0; insert a pointer with topic `job.<job>`; state `retried`. A failure
without an outbox row (a scheduled job) is refused with code `scheduled`: its next run comes by
itself. `jobs.discard`: `markEventDone` for that job in the tenant; state `discarded`. Both write
a staff audit row. **Staff page** `/operations` in `apps/admin` (route folder
`apps/admin/src/routes/operations`, components in `packages/blocks-staff`): section "Background
jobs" with the overview, the list of failures and the two buttons. T02B adds a section to the
tenant page, not here.

### T02B

**`packages/db`.** `TenantReadTx` gains `storage: { records: 'legacy' | 'copying' | 'split' }`,
and `currentTenantStorage()` returns the same value for the running tenant transaction (it
throws outside one). `inTenantTransaction` reads the state in its second statement (the state
row and the default row as two sub-selects beside the `set_config` calls); a `read write`
transaction takes `pg_advisory_xact_lock_shared` in that statement and reads the state in a
third one, after the lock. `packages/db/src/storage.ts` holds the state helpers
(`setRecordStorage(tenantId, value)` for tests and tools, migrator only).

**Record store** (`packages/records/src/store`). `tableOf(type)` returns `tenant.records` for
`legacy` and `copying`, `tenant.records_v2` for `split`; a new `indexTableOf()` does the same
for the index table, and `index-entries.ts`, `index-plan.ts` and `index-fill.ts` of part 1 name
the table through it. `rowColumns(type)` adds `data_long` in the split layout; `fieldSql` reads
a long-text field as `coalesce(r.data_long -> id, r.data -> id)` there. No SQL text that names
a record table is kept from one transaction to the next.

`index-plan.ts` and `index-entries.ts` gain 2.18: ranges in the lookup plan; entries for text,
email, phone and URL. `suggestIndex(view, query)` lists the fields of a query whose ready index
would turn its plan from `scan` into `lookup` or `walk`.

New file `guard.ts`: `GUARD_SLOW_FROM = 25000`, `GUARD_REFUSE_FROM = 50000`,
`GUARD_TIME_LIMIT_MS = 2000`, `COUNT_CAP = 10000`. `list` and `totals` read
`tenant.record_counts` only when the guard can apply (2.17). The stop is a
`statement_timeout` of 2,000 ms set for the guarded statement. Errors: `QueryLimitError` in
`packages/records/src/contract.ts` with `typeId`, `field` (absent for `QUERY_TOO_SLOW` without a
suggestion) and `code`: `FILTER_NOT_INDEXED` (refused; an administrator can flag the field),
`FILTER_INDEX_FILLING` (refused; the field is flagged and its state row is not ready yet),
`QUERY_TOO_SLOW` (stopped after 2 s). The server maps it like `ConflictError`, with HTTP status
422. The result of `list` gains an optional `notice: { code: 'INDEX_SUGGESTED', fields: string[]
}`; a measure value of an ungrouped `count` gains optional `capped: true` with value 10,000. A
new export `countLiveByType(tx)` returns the live count per json type.

**Jobs** (in `packages/server/src/jobs/`). `records.counts`: queue `bulk`, feature `core`,
schedule `records.counts` every 600 seconds; writes `tenant.record_counts` through one
`commitChange` per run (audit action `record_counts.refresh`, event `record_counts.refreshed`).
`records.index.fill`: queue `bulk`, feature `core`; calls part 1's `fillRecordIndex(tenantDb,
view, budget)` with a budget of 5 seconds and returns `again` (after 60 seconds while part 1's
60-second rule makes it wait, else at once) until every flagged field is ready. It is subscribed
to `config.published` and has a schedule `records.index.fill` every 3,600 seconds as a safety
net. The entry `record-index-fill` leaves the `jobs` list of `packages/server/src/cron.ts`.

**Staff.** `recordStorage.tenant` (permission `tenants.read`, feature `admin.core`), input `{
tenantId }`, output `{ records: 'legacy' | 'copying' | 'split', types: [{ typeId, key, count,
countedAt }], filling: [{ typeId, fieldId, createdAt }] }`; shown as section "Record storage"
on the tenant page (`apps/admin/src/views/tenants`).

**Client.** No new block or hook. The list, board, chart and figure blocks show the three errors
and the note with catalog texts (`blocks:query.filterNotIndexed`, `blocks:query.indexFilling`,
`blocks:query.tooSlow`, `blocks:query.indexSuggested`, with `{field}` where a field is named),
and a capped count as `blocks:count.capped` ("{count}+"). No new feature key in either track.

## 5. Isolation, sign-in and permissions

### T02A

What changes: a fourth database role; two schemas outside `tenant`; the write path writes a
pointer; code runs in a tenant without a signed-in user; two staff permissions; the function that
sets the tenant for a transaction gains a deadline; the admin API gains a route that a secret
opens.

Attack cases for K1 (`packages/server/test/isolation`, `packages/db/test`):

- `erp_dispatch` cannot read or write any table of `tenant`, `tenant_part`, `platform`, `staff`,
  `auth`, and cannot run a function of `tenant_fn` or `platform_api`; it owns nothing.
- `erp_client` and `erp_admin` cannot select, update or delete `jobs.due`; cannot insert a
  pointer for another tenant or with no tenant set; cannot read `pgboss.*`, `jobs.failures`,
  `jobs.schedules`, `jobs.workers`.
- A forged queue job naming tenant B and an outbox id of tenant A does nothing: the runner looks
  for the row inside B only.
- Queue data that holds anything but `{ v, job, tenantId, ref, n }` (or `refs` for `@settle`) is
  refused at `send` and at the run.
- A failing handler that throws an error holding an email address and a field value leaves
  neither in `jobs.failures` nor in `pgboss.job`.
- One case per registered job, titled `tenant job <name>: …`: the job runs for tenant A while
  tenants B and C hold marked rows; nothing of B or C is read or changed. `tools/kpi/k1.mjs`
  requires such a case for every job in the registries (the `on.<key>` jobs included), as it
  does for tables and procedures.
- `tenant table jobs_done: …` (the usual table case).
- The cron route of the admin API answers 401 without the secret and never takes a session.

K2: rows in the staff matrix for the four `jobs.*` procedures (owner, support, no session).
Tenant permissions do not change: a handler acts as the system actor, not as the user who caused
the event; what it may do is fixed in its code.

The independent reviewer examines: the grants and policies of 0201 (can an app role read or move
another tenant's pointer; can the dispatcher reach tenant data by any path, including functions
and default privileges); that the runner sets the tenant only from the queue job and reads the
event inside that tenant; the cleaned error path; the deadline code in `inTenantTransaction`
(does every exit still end the transaction and return the connection without a tenant); the
invitation link built without a request; the staff permission checks and the admin cron route.

### T02B

What changes: tenant data moves to a new table and to parts in a new schema; the migrator copies
rows tenant by tenant; every tenant transaction reads storage state; write transactions take a
lock.

Attack cases for K1:

- The usual table case for `records_v2`, `record_index_v2`, `storage_state`,
  `records_copy_dirty`, `record_counts`.
- App roles get "permission denied" on every table of `tenant_part`; the migrator, reading a
  part directly with no tenant set, gets no row.
- App roles cannot write `storage_state` or `storage.defaults`, and cannot read or delete
  `records_copy_dirty`.
- The split of tenant A leaves every row of tenant B unchanged in all four record tables, and no
  row of `records_v2` carries a tenant id other than the one it was copied for.
- A write to `tenant.records` for a tenant in `split` is refused; in `copying` it is noted.
- Two tenants in different layouts, used in turn by one process, each see only their own table
  (no SQL text carried over).
- The refusal of the guard names a field and no number, and says the same whether or not the
  caller may read the records that make the type large.
- The whole isolation suite and the permission matrix pass in both layouts (`pnpm test:legacy`).

K2: no new tenant procedure; `recordStorage.tenant` gets its staff matrix rows. The matrix runs
in both layouts.

The independent reviewer examines: 0250 to 0252 (policies on parents and parts, grants, that no
app role holds anything on `tenant_part`, the trigger function); the transaction prologue, the
lock and the value carried in `AsyncLocalStorage` (can it outlive its transaction or reach
another tenant's); the copy engine (every statement carries the tenant; the `where version <`
rule; what a stop at each point leaves behind); the frozen-test changes.

## 6. Frozen contract clauses changed

Each changed file gets its record line in `docs/DECISIONS.md` (`pnpm contract:record`) and an
independent review.

**T02A, `docs/contracts/tenancy.md`:**

- §1, first sentence and a new §1.8: "Four login roles … `erp_dispatch` moves work into the job
  queue. It holds `USAGE` on schemas `jobs` and `pgboss`, table privileges there, and nothing
  else: no privilege on `tenant`, `tenant_part`, `platform`, `staff`, `auth`, `tenant_fn`,
  `platform_api`. It is not superuser, has no `BYPASSRLS`, owns nothing." §1.4 adds schema `jobs`
  to the `USAGE` list and "`INSERT` only on `jobs.due`". Why: the dispatcher of decision 016.
- §4.1 adds: "A transaction has a deadline (5 s; 30 s in the worker; none for the migrator). Past
  it the running statement is cancelled and later statements reject with
  `TransactionTimeoutError`." Why: the roadmap's limits.
- §5.1 adds: "…and, per outbox row, one row in `jobs.due`", and names `markEventDone` and
  `failEvent` beside the outbox-only transaction. §5.2 adds: "an event may carry `availableAt`".
- §5.4 adds: "The product no longer calls `processOutbox`; events are delivered by the job
  queue (§5.5). An entry of `outboxHandlers` is called by the queue with the same argument."
  New §5.5: delivery as in 2.2 to 2.6 of this design, in ten lines.

No frozen test is expected to change. If one fails because of the fourth role or the pointer
insert, it is changed under the same record line.

**T02B, `docs/contracts/records.md`** (as part 1 left it):

- §1.1: "`records_v2` holds every record of a json type of a tenant whose storage state is
  `split`; `records` holds them for a tenant in `legacy` or `copying`. `records_v2` has the same
  columns plus `data_long`, and is split into 32 parts by a hash of `tenant_id`; the parts are in
  schema `tenant_part`." §1.3: the three indexes of `records_v2`. §1.4: long text in `data_long`
  (2.20). §1.7: parts are protected too.
- §2.4: the flag also acts on text, email, phone and URL (for `eq` and `in`), and: "`indexed`
  never changes the rows of a result. From 50,000 live records of the type it decides whether a
  list that needs the field is allowed (§6.13)."
- §5: `D` is `r.data`, and for a long-text field in the split layout the `coalesce` of 2.20.
- §6.2: the optional `notice`. §6.7: an ungrouped `count` stops at 10,000 with `capped`. New
  §6.13: the guard (2.17). §7.2: `insertRawRecord` writes to the table of the tenant's state.
- `packages/records/test/contract/storage-layout.test.ts`: also pins `records_v2`.

**T02B, `docs/contracts/tenancy.md`:** §1.4 adds schema `storage` and `SELECT` on
`storage.defaults`; §4.1 adds the storage state on `tx` and the shared lock of write
transactions; §8 adds `ctx.forEachTenant(fn, { all: true })`; §9 adds: "with
`RECORDS_TEST_LAYOUT=legacy`, `createTestTenant` writes the tenant's state row `legacy`".

## 7. What people using the app notice

T02A: an invitation email arrives a second or two after the click instead of during it; with the
stand-in (no worker host yet) within about a minute. A request that holds a transaction longer
than 5 seconds now fails with a clear error; none is known today. Staff get the Operations page.

T02B: the switch itself is not noticed: a save of one workspace may wait some milliseconds once.
On a type with 25,000 or more records, a list that no index can serve shows a note and stops
after 2 seconds; from 50,000 it is refused with a message that names the field to index. A count
above 10,000 shows as "10,000+". A newly indexed field on a large type says "being prepared" for
the minutes its fill takes; with a worker the fill no longer waits for the next minute. Kept
small: nothing changes below 25,000 records; messages name the field and the cure; no page
reloads; the old tables stay as a way back.

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

Stand-in for the container host: drain mode (2.7). Stand-in for the measurement on the real
database host: the local run of `pnpm kpi:k3`. Lines to add:

- Section 2 (accounts), new item: "**A container host for the job worker** (Render, as
  `docs/plan/STACK.md` plans). Two background workers from this repository: `pnpm worker` and
  `pnpm worker:staff`. Variables: those of the client project for the first, those of the admin
  project for the second, plus `DISPATCH_TENANT_DATABASE_URL` (direct URL) on both. Until then
  jobs run once a minute inside the cron route. Confirm: the staff page Operations shows both
  workers seen less than 30 seconds ago."
- Item 3.1: "Create a fourth role, `erp_dispatch` (not a superuser, no `BYPASSRLS`, owns
  nothing), before the first migration: migration 0201 stops without it." Item 3.2: "Copy the
  pooled URL of `erp_dispatch` for the client and the admin project
  (`DISPATCH_TENANT_DATABASE_URL`), and its direct URL for the workers."
- Section 5 (variables): `DISPATCH_TENANT_DATABASE_URL` in both projects; `CRON_SECRET` and the
  cron entry in the admin project.
- Section 6 (first deployment): "After each deployment run `pnpm db:online` once the old build
  has stopped. Confirm: `pnpm db:storage status` prints `default split` and no tenant in
  `legacy` or `copying`."
- Section 9 (live checks): "Measure K3 on the real database host through the pooler: point the
  `perf` target at a Neon branch and run `pnpm kpi:k3`; write the reading into
  `docs/KPI_LOG.md` (decision 007 asks for this measurement of 32 parts, row-level security and
  the pooler together)." And: "Set a log alert on the lines `job.failed`, `tx.timeout` and
  `drain.run` (the last one means no worker is alive)."

## 9. Tests and measurements

T02A suites: `packages/db/test/jobs-roles.test.ts` (roles, grants, policies),
`packages/db/test/queue-schema.test.ts` (the migration file equals the construction plan),
`packages/db/test/queue.test.ts` (a whole cycle as `erp_dispatch`), `packages/db/test/tx-limit.test.ts`, `packages/jobs/test/*` (delivery, once,
retry, back-off, continuation, time limit, feature off, tenant gone, unknown job, settle,
`outboxHandlers` entries, schedules, drain pass, rebuild after `truncate` of the queue),
`packages/server/test/background/*` (invitation email, cron route),
`packages/server-admin/test/jobs.test.ts`, the isolation cases of section 5,
`e2e/admin/operations.spec.ts`, and the invitation flow of the browser suite with the worker of
the dev stack. KPIs: K1, K2 (new cases); K4 (the rehearsal runs a worker for build A and one for
build B and counts jobs lost or run twice); new **KJ1** delivery (2,000 events of 20 tenants, two
jobs each, the worker killed five times: 0 lost, 0 database effects twice), **KJ2** delay (p95
from commit to handler start at most 3 s with a worker), **KJ3** fairness (one tenant queues
2,000 `automation` jobs; another tenant's jobs wait at most 5 s at p95), all by `pnpm kpi:jobs`
(`tools/kpi/jobs.mjs`, readings in `autobuild/kpi.json`). Acceptance: `pnpm accept:run --only
verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:jobs --strict`.

T02B suites: `packages/db/test/partitions.test.ts` (every table of `tenant_part` is a part of a
`tenant` table, protected, and no app role holds anything), `packages/db/test/storage-state.test.ts`
(prologue, lock, triggers), `packages/db/test/records-split.test.ts` (stop and resume at every
stage, writers during the copy, nothing lost, a tenant created meanwhile, revert),
`packages/records/test/*` in both layouts (`pnpm test:contract`, `pnpm test:contract:indexed`,
and `pnpm test:legacy`, which runs the record store, isolation and permission suites with
`RECORDS_TEST_LAYOUT=legacy`), `packages/records/test/guard/*`, part 1's comparison tests
(`RECORD_INDEX=off` against on) extended to ranges and text, a test that reads `explain` and
finds 31 of 32 parts removed for list, get and totals, the fill job, the counts job. A new check
`record-tables` (`tools/checks/record-tables.mjs`, in `pnpm check`) fails when a file outside
`packages/records/src`, `packages/db/src/records-split.ts`, the migrations, `tools/perf`,
`tools/records` and tests names `tenant.records`, `tenant.records_v2` or the two index tables.

**K4 for the switch**: `pnpm rehearse:split` (`tools/rehearse/upgrade.mjs --split`). The
rehearsal database is built with `storage.defaults` set to `legacy` before the seed, so the seed
lands in the old tables. Then: load starts on build A; the rehearsal migration is applied; build
B takes over and A ends its requests; `pnpm db:online` splits every tenant while the load goes
on; the load stops after at least 5,000 requests and at least 1,000 after the last flip. Pass:
0 failed requests, 0 `repaired`, every tenant `split`, and for every tenant the live rows of
`records_v2` equal what the API answered for them (compared by id, version and values). This is
**KS1**. `pnpm kpi:k4` stays the standard run. **K3** (`pnpm kpi:k3`): `pnpm perf:seed` keeps
writing the old tables and now sets the default to `legacy` and clears the split step's state;
the run's `db:online` then splits 2,200,000 records with their index entries, and the readings
are taken in the split layout. Targets stay 300 ms list p95 and 1,000 ms total. **KS2**: the
split of the tenant with 2,000,000 records, from the step's log line: at most 20 minutes,
longest exclusive lock at most 500 ms. **KS3**: the refusal answers within 100 ms; the stop ends
within 2.5 s (`pnpm test packages/records/test/guard`). **KS4** (recorded, no target): time of a
save with 0, 3 and 6 indexed fields in both layouts (`pnpm perf:writes`). Acceptance: `pnpm
accept:run --only verify,test:e2e,test:legacy,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,rehearse:split
--strict`.

## 10. Interfaces other parts rely on

### From T02A (stable from the merge of T02A)

```ts
// @erp/jobs
type QueueName = 'interactive' | 'automation' | 'bulk' | 'pdf' | 'staff';
interface JobContext {
  job: string; tenantId: string; attempt: number; lastAttempt: boolean; signal: AbortSignal;
  db: TenantDb;                 // getTenantDb(tenantId) in the worker's role
  actor: Actor;                 // system actor; request id `job:<queue job id>`
  event?: { id: string; topic: string; payload: Json; createdAt: Date }; // none when scheduled
  idempotencyKey: string;       // `<job>:<event id>`, or `<job>:<tenant id>:<scheduled time>`
  commit<T>(change: Change<T>): Promise<T>; // commitChange and "done" in one transaction
}
type JobResult = void | { again: { afterSeconds?: number } };
defineJob(def: { name: string; queue: QueueName; feature: FeatureKey; handler(ctx: JobContext): Promise<JobResult> }): JobDef;
onEvent(topic: string, job: JobDef): void;            // exact topic or '<prefix>.*'; not for staff jobs
defineSchedule(def: { name: string; job: JobDef; everySeconds: number }): void; // once per active tenant
enqueueJob(tx: TenantWriteTx, job: JobDef | string, payload: Json, opts?: { runAt?: Date }): Promise<string>; // outbox id
jobEvent(job: JobDef | string, payload: Json, opts?: { runAt?: Date }): ChangeEvent; // for Change.events
cancelJob(tx: TenantWriteTx, outboxId: string): Promise<void>; // a waiting job will not run
registerOutboxHandlers(map: Record<string, OutboxHandler>): void; // each key becomes job `on.<key>`
```

Rules a later track can build on:

- **The simple way, unchanged**: add an entry to `outboxHandlers` in
  `packages/server/src/cron.ts`, keyed by a topic, by `<prefix>.*` or by `job.<name>`. It runs on
  queue `interactive` with the argument of `tenancy.md` §5.4, is retried when it throws, and
  may run twice. Use `defineJob` instead for another queue, a schedule, `ctx.commit` or `again`.
- **Queue a job**: `enqueueJob` inside `Change.apply`, or `jobEvent` in `Change.events`. Both
  write the outbox row and the pointer in the change's transaction. Nothing is queued outside a
  tenant write transaction. The payload is JSON kept in the tenant; the queue sees ids.
- **React to an event**: `onEvent('record.created', job)`. Several jobs may take one topic.
- **Delay**: `runAt` (kept in `outbox.available_at`). **Cancel**: `cancelJob`.
- **Retry**: throw. Attempts and delays are the queue's (2.5). A handler never retries itself.
- **Schedule**: `defineSchedule`, 60 seconds or more, per tenant. The `jobs` list of `cron.ts`
  (every minute, 20 seconds for all tenants) stays for what exists there.
- **Observe**: `jobs.failures`, `jobs.workers`, the staff procedures; log lines `job.failed`
  (`{ job, queue, tenantId, code, attempt }`), `drain.run`, `tx.slow`, `tx.timeout`.
- **Handler rules**: repeatable; one run aims at 5 seconds and is cut at 20; longer work returns
  `again` and keeps a cursor; database effects through `ctx.commit` or `commitChange`; no
  outside call inside a transaction; batches of at most 1,000 rows (decision 016); the name
  starts with the work group's subject; staff jobs are named `staff.<…>`, live in
  `packages/server-admin` and are queued with `enqueueJob` from staff code.
- **Where definitions go**: one file per job under `packages/server/src/jobs/`, listed in
  `registerServerJobs()`. Every job, `on.<key>` jobs included, needs its K1 case
  (`tenant job <name>: …`).
- **Tests**: `runJobsUntilIdle()` from `@erp/jobs/testing` runs dispatch and handlers in the
  test process until nothing is due.

Assumed about parts not built: F5 (automations) uses queue `automation`, `runAt` and
`cancelJob` for its waits; whoever renders PDFs uses `pdf`; S10 reads `jobs.*` for its
dashboards and may move the alert rules to its own tooling. Taken from the designs of parts 1,
3 and 5: they register handlers in `outboxHandlers` and daily work in the `jobs` list of
`cron.ts`; both keep working as described above.

### From T02B

- `tableOf(type)`, `rowColumns(type)` and `indexTableOf()` are the only way to name a record
  table, and work only inside a tenant transaction. Their signatures do not change. A track that
  adds a side table keyed by record id (part 3: links, unique keys, history) needs nothing else:
  ids are the same in both layouts.
- `tx.storage` and `currentTenantStorage()`; `tenant.storage_state` is a general per-tenant key
  and value table written by the migrator only, so another track may add a key of its own for a
  later switch of the same kind.
- `tenant.record_counts` (S10 reads it for usage); `countLiveByType(tx)`.
- `QueryLimitError` and its three codes; `notice`; `capped`; `suggestIndex`.

Taken from part 1 (`docs/design/part-01.md`, track T01B): `tenant.record_index` and
`tenant.record_index_fields` with the columns of its section 3.2; `maintainIndex`, `planList`,
`fillRecordIndex`; the perf seed that writes entries and ready state rows; `RECORD_INDEX=off`.
If T01B is built differently in a detail, T02B follows the code.

## 11. Corrections

- `autobuild/tracks.json`, sizes: T02A is 16 steps, not 6; T02B 16, not 5.
- `needs` of T02A (`[]`) and T02B (`["T02A", "T01B"]`) are right.
- T03 needs no change: the seam keeps its signature (2.15). T01B, T02B and T03 all edit
  `packages/records/src/store/write.ts`, `get.ts` and `records.md`; whichever merges later
  repeats a small merge and writes the merge record line.
- `docs/design/part-01.md`, section 10, says T02A moves the job `record-index-fill` to the
  worker. T02A does not need T01B, so **T02B moves it**. The four outbox handlers of part 1 need
  no move: `outboxHandlers` entries run on the queue as they are.
- K1 gains "every job has a case". A track that adds an `outboxHandlers` entry and merges after
  T02A must add the case `tenant job on.<key>: …`; if T02A merges after it, T02A's hardening
  step adds the cases for the entries it finds.
- Roadmap S1, "publishing waits for a job": part 1 delivered "the index is used only when
  filled"; T02B puts the fill on the queue (2.16). Nothing in S1 holds a publish. **F4 must
  build its own held publish** on T02A's jobs.
- Roadmap S1 does not list ranges and text for the index; part 1 leaves them to S1, and the
  guard needs them, so T02B builds them (2.18). The index for totals stays with S9.
- `docs/plan/BUILD_ORDER.md`, "What interrupts people", part 2: not "a write pause while the
  table is replaced" but "saves of one workspace wait some milliseconds, once; no request fails".
- Roadmap S2, "emails are sent by jobs": the invitation email moves; the sign-in code email stays
  in the request (2.8).
- Roadmap S1, "indexes by status, owner, creation date": owner and creation date are built;
  status has no column in the record table today.
- The owner task "a container host for the job worker in part 2" does not block the part: the
  stand-in runs jobs once a minute until the host exists.
- T02B could be two tracks (the split; the guards), but both change `list.ts` and `totals.ts`,
  so one track is kept.
