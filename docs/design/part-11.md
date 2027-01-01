# Design of part 11: "Running hundreds of tenants"

Work groups S5 (data lifecycle) and S8 (fleet management) of `docs/plan/ROADMAP.md`. Six tracks,
`T11A` to `T11F`, replace the one track `T11` of `autobuild/tracks.json`. Specs:
`autobuild/archive/T11A/SPEC.md` … `autobuild/specs/T11F/SPEC.md`. Requirement ids `Q11.1` to
`Q11.99`, split by track (section 9). Migrations and online steps use the block 1100 to 1199.

Words used below.

- A **dated table** is a table split into parts by time. Here the time is read from the row's
  id: every id comes from `newId()`, a UUID version 7, whose first 48 bits are the milliseconds
  of its creation, so ids sort by time and a time range is an id range.
- A **part** (partition) is one physical table of a dated table, holding one day or one month.
  The **default part** catches a row whose id falls in no part.
- **Archive**: rows copied out of the database into a file in object storage, then removed from
  the database.
- **Retained data**: what the owner's rules keep after a tenant is deleted (the audit log, seven
  years; `docs/REQUIREMENTS.md` section 9, B4). It lives in object storage under its own prefix.
- A **tick** is one bounded pass of platform-level work, started every minute by the admin cron
  route of T02A and every 30 seconds by the staff worker when one runs.
- A **lease** is a time stamp on a work row ("mine until"), so two processes never run the same
  row at once.
- A **rollout** moves many tenants to a new template version in **waves**: small groups, each
  watched for a while before the next starts.
- A **change set** is a list of configuration operations applied to several templates at once.

## 1. What this part delivers, and what stays out

**S5.** The audit log and the outbox become dated tables (`tenant.audit_log_v2` monthly,
`tenant.outbox_v2` daily); writes switch without a write pause, and existing audit rows are
copied by a resumable online step. Old outbox days are dropped after 14 days; delivered-event
markers are swept. Audit months older than 13 are archived to object storage and dropped from
the database, kept 7 years. Deleting a tenant runs in small batches in the background, keeps its
audit log as retained data and ends with a deletion certificate. A closed account is deleted by
itself 30 days after closing (staff can extend), with an email to the person responsible for
payment 7 days before; since chain-f-lifecycle-1 only where staff have switched it on (2.12). A tenant export is read from a temporary copy of the database (a Neon
branch) and written as a file to download.

**S8.** A staff tenant list built for thousands (keyset paging, search, filters). Two more usage
meters (server errors and emails sent; storage comes from T03). A health snapshot per tenant,
health and usage pages, alerts written in plain language with email to staff. An hourly
isolation check of every tenant database in production. Template upgrades in waves that pause
by themselves when tenants fail, with a preview report over every candidate tenant. One change
applied across several templates (change sets). Service credits worked out each month from the
measured uptime, capped at the month's fee, and applied to the next invoice.

**Out:** partitions for `tenant.record_versions` and its archive (2.6); per-tenant retention
settings edited by tenants themselves (2.17); exports started by a tenant's admin; the outside
uptime checks, status page and phone alerts (checklist item 12.12, part 1); a deletion that also
destroys an encryption key (F12, part 12); moving tenants between databases (S6); change sets
applied to tenants' own layers (2.24); a reporting store for fleet figures.

## 2. Design decisions

### S5, dated tables (track T11A)

**2.1 Parts by id, not by a time column.** Fork: partition `audit_log` by `at` and `outbox` by
`created_at`, or by `id`. Choice: by `id`, with range bounds computed from time
(`tenant_fn.uuid7_floor(t)`). Reasons: a partitioned table's primary key must contain the
partition key, so partitioning by `at` would change the frozen key `(tenant_id, id)` of tenancy
§2.3; by `id` the key stays `(tenant_id, id)`. A lookup by id (the job runner loads an outbox row
by id) touches one part only. Rows with an id that is no UUID version 7 land in the default part
and are never lost. Rejected: by `at` (key change, every lookup by id visits every part);
`pg_partman` (an extension the database host may not offer, and not on the licence list).

**2.2 New tables beside the old ones.** "No table is dropped or renamed" (`autobuild/CHAIN.md`),
and a table cannot be turned into a partitioned table in place. So `tenant.audit_log_v2` and
`tenant.outbox_v2` are new, with exactly the columns, defaults and key of the old ones; the old
tables stay. Their parts live in a new schema **`tenant_time`** on which the app roles hold
nothing, as T02B does with `tenant_part` (a part in schema `tenant` would break three frozen
tests). Reads and writes go through the parent.

**2.3 The switch needs no write pause.** `docs/plan/BUILD_ORDER.md` expected a write pause
"while the audit log and the outbox are replaced". It is not needed:

- **Readers read both tables.** Audit readers read `audit_log_v2` plus the rows of `audit_log`
  that have no twin in v2 (`AUDIT_LOG_SOURCE`, 4.1). The outbox is read by id: first v2, then the
  old table. Every update of an outbox row (done, failed, settled, cancelled, retried) runs on
  both tables.
- **Writers follow a flag.** `lifecycle.settings` row `logs` is `legacy` or `v2`, per tenant
  database. `commitChange` writes the audit row and the outbox rows to the tables the flag names.
  The flag is read inside the write transaction and kept 30 seconds per process and database.
- **Order at a release:** migrate (flag stays `legacy` on a database that holds audit rows),
  deploy, let the old build (API and workers) end, then `pnpm db:online`, whose step
  `1150_logs_switch` sets the flag to `v2`, waits 60 seconds, and copies. An old build never
  meets a row in v2, because the flag changes only after it has stopped; a new-build process
  that still writes the old tables for up to 30 seconds is harmless, because new readers read
  both. A database that holds no audit row at migration time (a fresh install, a new tenant
  database of S6) starts with `v2`.

Rejected: a per-tenant state with a lock like T02B's (needed there because records are updated
in place; logs are append-only or read by id); a trigger copying old-table inserts into v2 (two
writes per save during the whole overlap).

**2.4 What happens to the old rows.** The audit rows of every active tenant are copied into v2
in batches and compared column by column; then the copied rows are deleted from `audit_log` in
batches, each deleted row having an identical twin in v2. Reason: months archived later must
leave the database completely, and a copy left in the old table would make them reappear in
readers. The table itself stays (empty). Closed tenants are not walked (`forEachTenant` walks
active tenants); their rows stay in the old table, are read through the union, and leave with the
tenant's deletion. The old outbox is not copied: its open rows are delivered by the new readers,
and the daily sweep (2.8) deletes its rows once they are 14 days old and delivered or failed.

**2.5 Parts are created and dropped by one owner function.** App roles cannot run DDL (tenancy
§1.5, §1.6). Choice: `tenant_fn.dated_parts_maintain(p_from timestamptz default null)`,
`SECURITY DEFINER`, owned by `erp_migrator`, executable by `erp_admin` and `erp_migrator`. It
takes no table name: what it acts on comes from the registry table `lifecycle.dated_tables`,
which only the migrator writes. It creates parts ahead, repairs overflow in the default part, and
drops outbox days that are over 14 days old and hold no row still to deliver. It is called on
migration, hourly by the admin cron route per tenant database, and by `pnpm db:parts`.

- **Creating** a part without blocking writers: `create table <part> (like <parent> including
  defaults including constraints)`, `tenant_fn.protect`, a check constraint with the bounds,
  `alter table <parent> attach partition <part> for values from (lo) to (hi)` (a share update
  exclusive lock on the parent: writes go on), then the check constraint is dropped.
- **Dropping** a day of the outbox: in a sub-block, the part is checked with its forced
  row-level security switched off for that transaction only (`alter table … no force row level
  security`, the owner then sees every row); if any row has `processed_at is null and attempts <
  10` the sub-block raises and rolls back (the part stays, forced), else `drop table`. Dropping a
  part takes an exclusive lock on the parent for milliseconds; `lock_timeout` is 500 ms, a
  refused lock is retried at the next call. At most two drops per call.
- **Overflow:** rows in the default part whose ids belong to a part being created are moved into
  that part inside the same transaction, with the default part's forced security switched off
  for that transaction only. A test proves every part and the default part are forced after
  every call, also after an error.

Dropping a part is not the "drop a table" that `autobuild/CHAIN.md` forbids: a part is a time
slice of a table that stays, and dropping old slices is the clean-up S5 asks for. The step that
builds it writes one line in `docs/DECISIONS.md` saying so. Rejected: a migration file per month
(the build cannot add files over time); creating parts from the app roles (DDL rights for the
client role); `DETACH PARTITION CONCURRENTLY` (cannot run inside a function).

**2.6 `record_versions` (T03) stays one table.** `docs/design/part-03.md` left "month partitions
of `record_versions`" to S5. Not done: history is kept for the life of the record (B4), so no
month is ever dropped or archived, and a swap of a table written by every save buys nothing. Its
growth is the trigger to revisit (section 11). `command_log` (T03) keeps T03's daily sweep.
`platform.usage_daily` stays one table (5,000 tenants × 10 metrics × 365 days is 18 million rows
a year, served by its primary key); revisit at 50 million rows.

**2.7 Registry for later dated tables.** `lifecycle.dated_tables (parent text primary key, unit
text check in ('day','month'), ahead int, retention text check in ('outbox','archive','drop'),
keep_days int)`. `outbox` = drop after `keep_days` unless a row is pending; `archive` = dropped
only by `tenant_fn.dated_part_drop` after an archive (T11F); `drop` = drop after `keep_days`
unconditionally (for later logs such as webhook deliveries). A later part registers its table
with one `insert` in its own migration, provided the table's key is `(tenant_id, id)` with ids
from `newId()`.

**2.8 Daily sweep.** A T02A job `lifecycle.sweep` (queue `bulk`, feature `core`, schedule every
86,400 seconds, once per active tenant) deletes, in batches of 1,000 within 5 seconds per run:
rows of the old `tenant.outbox` older than 14 days that are processed or failed
(`attempts >= 10`); rows of `tenant.jobs_done` older than 15 days whose outbox row exists in
neither table. Each batch is one `commitChange` (audit action `lifecycle.sweep`, event
`lifecycle.swept` with the counts). It returns `again` while rows remain.

### S5, operations on one tenant (track T11F)

**2.9 Platform work runs in ticks, not in T02A jobs.** T02A's runner ends a job quietly when the
tenant is closed or gone, and a staff job cannot be scheduled. Deleting and exporting a closed
tenant, and archiving a month across all tenants, need neither restriction. Choice: a work row in
a platform table, claimed with a lease (`update … set lease_until = now() + interval '60
seconds' where … and (lease_until is null or lease_until < now()) returning`), run in slices that
fit the tick's budget, its position kept in a `cursor` column. The admin cron route runs the
ticks after its drain; the staff worker runs them every 30 seconds. Each track adds its own call
(no shared registry, so no track waits for another). Rejected: T02A staff jobs (skipped for closed
tenants); a long-running command started by hand (the owner runs nothing).

**2.10 Deletion in batches.** Today `tenant_fn.purge_tenant` deletes a whole tenant in one
transaction. New owner functions, executable by `erp_admin`:
`tenant_fn.purge_order() returns setof text` (the tables of schema `tenant`, a table that holds a
foreign key before the table it points to) and `tenant_fn.purge_tenant_batch(p_tenant_id uuid,
p_table text, p_limit int) returns int` (deletes at most `p_limit` rows of that tenant from that
table, by primary key, and returns how many). The function accepts only a table of schema
`tenant` found in the catalog (`relkind` in `r`, `p`), quotes every name with `format('%I')`, and
sets and restores `app.tenant_id` as `purge_tenant` does. `purge_tenant` stays (frozen §2.5) and
runs last as a safety net, now on empty tables.
Past its line (`beginRemoval`, before the tail of the audit log is written) a deletion sets the
tenant's row of `hosting.tenants` to `read_only` with `tenant_fn.close_tenant_writes(p_tenant_id
uuid) returns boolean` (`erp_admin` only): no write enters through `hosting.enter` any more. The row
stays, whether the deletion ends or fails. A move between databases uses the same state (part 30,
2.21): it refuses a tenant for which `removalBegun` holds and never sets `active` over a `read_only`
that it did not set.

**2.11 What a deletion keeps (B4).** The owner decided the audit log is kept 7 years after an
account closes; today's `tenants.delete` deletes it. A deletion therefore writes every audit row
still in the database (both tables) to retained storage, one file per month
(`retained/<tenant id>/audit/<YYYY-MM>-deletion-<operation id>.jsonl.gz`), registers each file in
`platform.retained_archives` with `expires_at = end of month + audit_keep_years`, and only then
purges. Later parts that must keep other data after deletion add their table to
`RETAINED_ON_DELETION` in `packages/server-admin/src/lifecycle/retained.ts`; posted financial
documents are kept by the registry of the typed tables, without an entry (T15D, step S5a).
Record history leaves with the records (it is kept for the life of the record).

**2.12 Automatic deletion.** A closed tenant is deleted `closed_keep_days` (default 30, at least
30) after `platform.tenants.closed_at`. Seven days before, the lifecycle tick creates a `delete`
operation with `not_before` = the deletion time and emails the person responsible for payment
(`tenant_billing.billing_user_id`) once. Staff extend with `lifecycle.setRetention` (the waiting
operation's `not_before` moves) or cancel the operation. A tenant that is no longer `closed`
when the operation starts ends it as `cancelled`. Only status `closed` starts this: non-payment
never deletes data (`docs/REQUIREMENTS.md` section 9), and T06B's `restricted` and `shut` states
are not `closed`.

Changed by chain-f-lifecycle-1 (`docs/DECISIONS.md`):

- **A switch.** Nothing of this runs for a tenant without the key `lifecycle.auto_delete`, off
  everywhere. It is given to no tenant until the question about posted financial documents is
  connected (after T15D), then to single tenants staff have checked, never to a plan: a customer's
  invoice is a record of its own type, which 2.11 cannot name, and it goes with the tenant.
- **Off** pauses a waiting deletion; **on again** replaces it by a new one with a new notice and 7
  full days, also when both came within an hour.
- **Nobody told, nothing deleted.** Without a person responsible for payment who has a usable address
  no automatic deletion is made; staff get an alert once the day has passed.
- **The clock.** Days are judged on the database's clock. A server clock more than 5 minutes away makes,
  mails and dates nothing.
- **The line.** Right before the first removal the deletion locks the tenant's row, asks everything
  once more and writes a mark in the same transaction. A reopening, a longer retention or the switch
  counts before that mark and not after it. A deletion belongs to the closing it was asked for.

**2.13 Export from a branch.** Fork: read the live database or a copy. Choice: a Neon branch
(a copy of the database made in seconds by the host, `docs/plan/STACK.md`) with a read-only
endpoint, created by the operation and deleted at its end; tenant rows are read from it as
`erp_admin` with the tenant set, through a new `@erp/db` export `snapshotTenantDb(tenantId,
url)`. Platform and sign-in rows are read live (small). Without `NEON_API_KEY` the stand-in reads
the live database in pages of 1,000 rows, each page its own read transaction; the manifest then
says `"snapshot": "live"`. Rejected: one long read transaction (T02A's 5 s and 30 s limits end
it, and it holds back vacuum on the live database).

**2.14 The archive file is written across ticks.** A tick lives at most 20 seconds, an export or
a month of a large tenant takes longer. Choice: each slice appends a **gzip member** (gzip files
may be concatenated; `gunzip` and Node's zlib read them as one stream) holding the next complete
tar entries or JSON lines, uploaded as S3 multipart parts of at least 5 MiB; a remainder under
5 MiB is kept as a pending object and joined at the next slice; the last slice completes the
upload. The cursor holds `uploadId`, the part list and the pending key. The local stand-in
appends to a file. A table's rows go into tar entries of at most 10,000 rows
(`tenant/<table>/<00001>.jsonl`), so an entry is complete inside one slice. The export format
becomes `format: 2` (section 4.6).

**2.15 Where the files go.** A new staff-only adapter `opsStore()` in
`packages/server-admin/src/lifecycle/ops-store.ts`: bucket `OPS_S3_BUCKET` (S3 in Frankfurt,
`@aws-sdk/client-s3` as T03 uses it), keys only of the shapes `retained/<tenant
id>/<kind>/<name>.jsonl.gz` and `exports/<tenant id>/<operation id>.tar.gz` (checked by a pattern;
the tenant id is a UUID). The local stand-in is the folder `OPS_DIR` (default `.tmp/ops`),
refused in production (`opsStore()` returns null and the operation fails with `no_store`).
T03's `objectStore().removeTenant` removes `t/<tenant id>/` only, so retained data survives a
deletion. Downloads are signed links valid 15 minutes (S3 presigned `GET`; locally an HMAC token
with `OPS_SIGNING_SECRET` on the admin route `/api/ops/local/:token`). Exports expire after 7
days (`docs/plan/DATA_MODEL.md` section 8).

**2.16 Archive of old audit months.** Choice: per tenant database, when a month part of
`audit_log_v2` ended more than 13 months ago, an `archive_runs` row is created; the run reads
every tenant of that database (`platform.tenants` with that `database_id`, any status) month by
month as `erp_admin`, writes `retained/<tenant>/audit/<YYYY-MM>-archive.jsonl.gz`, registers it,
and records the expected rows per tenant. Then `tenant_fn.dated_part_drop(p_part text, p_expected
jsonb)` (owner function, executable by `erp_admin`) detaches the part, switches its forced
security off inside the transaction, compares the real row count per tenant with `p_expected`
exactly, and drops it; any difference raises (`unexpected_rows`), the part stays attached and
forced, and the run fails with an alert. Staff read archived months as download links
(`lifecycle.archives`). Rejected: reading archived months through the audit screen (a file scan
per page; staff need it rarely).

**2.17 Retention settings.** `platform.tenant_retention (closed_keep_days >= 30,
audit_keep_years >= 7)`, set by staff on a tenant's request. B4 says tenants "can lengthen these":
they ask staff. Reason: no tenant has asked; a tenant screen needs a platform function and a
permission for little gain. Lengthening `audit_keep_years` also moves `expires_at` of the
tenant's existing retained files.

### S8, fleet (tracks T11B to T11E)

**2.18 The tenant list.** Keyset paging on `(created_at desc, id desc)` or `(lower(name), id)`;
filters on status, plan, region, database; search by name, subdomain, hostname or exact id with
`ilike`. A trigram index was rejected: `pg_trgm` needs an extension the migrator may not create
on the host, and 5,000 to 50,000 short rows scan in milliseconds. `total` stays (a count over the
filter) because the staff contract is checked for 30 days and an output field cannot go.

**2.19 Two more meters.** `api_errors`: one per request of a tenant answered with status 500 or
higher (the usage stage of the client API). `emails_sent`: one per message the `sendEmail`
adapter sent for a tenant (an optional `tenantId` on the message; callers that know the tenant
pass it). Storage (`storage_bytes`) is T03's; AI requests and tokens exist. Part 9 (F15) keeps
`emails_sent` when it replaces the sending.

**2.20 Health is a snapshot.** Fork: compute health on each page view, or keep a snapshot.
Choice: `platform.tenant_health`, one row per tenant, refreshed every 15 minutes by the fleet
tick in pages of 100 tenants (usage from `platform.usage_daily` in one query per page; open job
failures from `jobs.failures` per database through T02A's `erp_dispatch` connection; published
pins through `getPublished`). The state is `ok`, `watch` or `bad` with reasons as codes, each
with plain-language text in the catalog. Rules (constants in
`packages/server-admin/src/fleet/rules.ts`): `errors_high` (bad: at least 50 server errors in 7
days and at least 2 % of calls; watch: at least 10 and 0.5 %); `jobs_failing` (watch from 1 open
failure, bad from 10); `near_limit` (watch: a metric at 90 % or more of the tenant's limit of the
same key); `inactive` (watch: no API call for 14 days). Reasons: the list stays fast at 5,000
tenants and an alert rule reads one table.

**2.21 Alerts reconcile.** `defineAlertRule({ code, everySeconds, evaluate })`: a rule returns
the conditions that are true now, each with a key; the engine inserts new ones, updates
`last_seen_at`, and resolves the rule's open alerts whose key was not returned. Critical and
warning alerts are emailed once to `ALERT_EMAILS` (comma-separated); without it they are only
shown. Alert text comes from the catalog by code with parameters, never from data. Rules of
T11D: `tenant_bad`, `worker_down` (a worker heartbeat was seen in the last 24 hours and none for 5
minutes), `jobs_failing` (20 or more open failures across the platform), `isolation_defect`,
`credits_pending`. Later tracks add their rules (T11E: `rollout_paused`; T11F:
`lifecycle_failed`, `archive_refused`, `partitions_short`, `default_rows`, `deletion_due`;
chain-f-lifecycle-1: `deletion_untold`).

**2.22 The hourly isolation check.** `probeIsolation()` (T11B, in `@erp/db`) reads the catalog of
every tenant database and probes with live reads: every relation of `tenant`, `tenant_part`,
`tenant_time` (and any later `tenant_*` schema except `tenant_fn`) is a table with security on
and forced, one policy with the exact expression, `tenant_id` first in its key; no app role is
superuser, has `BYPASSRLS`, `CREATEROLE`, `CREATEDB`, `REPLICATION` or owns anything; `erp_client`
holds none of the privileges tenancy §1.5 forbids (`has_table_privilege` and
`has_function_privilege` read this for another role); and with no tenant set, and with a random
tenant set, `select exists (select 1 from <table>)` is false for every table the probing role can
read. T11D runs it hourly as `erp_admin` and stores the result. Rejected: a probe as `erp_client`
in production (the admin process holds no client credential; the client process cannot write a
result without a new platform function that anyone could call); `pnpm isolation:probe --role
client` covers it on demand.

**2.23 Rollouts.** Decision 009 deferred waves and change sets to S8; it decides that tenant one
goes first, that each tenant keeps its previous release, and that nothing is applied before a
preview. Choices:

- **Planning is part of the rollout.** Creating a rollout plans every candidate in the
  background (`planUpgrade` per tenant, written nowhere), so the preview report covers thousands
  of tenants; a target with issues is `blocked` and never applied. Candidates are pre-filtered
  by `platform.tenant_health.pins` and confirmed by reading the tenant's published configuration.
- **Waves.** Wave 0 is every planned tenant with the feature `staff` (tenant number one);
  then `wave_sizes` (default `{10,50,250}`), then the rest, in id order. Each target is applied
  with `applyUpgrade([tenantId], …)` (configuration §10.7, unchanged), four at a time within the
  tick's budget; applying re-plans, so a tenant changed since planning is safe.
- **Gate.** After the last target of a wave, wait `observe_minutes` (default 30), then go on only
  when: failed targets of the wave ≤ `max_failures` (default 0); no target of the wave has a new
  open job failure since it was applied; no target's `api_errors` of the day rose by
  `error_threshold` (default 5) or more since it was applied. Otherwise the rollout pauses with a
  reason and raises `rollout_paused`.
- **Stop and undo.** Staff pause, resume or cancel at any time; `rollouts.rollback` undoes
  applied targets whose newest configuration version is still the upgrade (as
  `upgrades.rollback` does today).
- `upgrades.*` stay for one-off upgrades of up to 100 tenants.

**2.24 Change sets.** A change set is a named list of draft operations (the tenant builder's
`draftOpSchema`), applied to chosen templates: per template, the ops are applied to its draft and
the draft is published as a new template version; a template with an open draft is skipped
(`draft_open`), so staff work in progress is never mixed in. The preview applies the ops to a
copy of the published document and reports issues and counts. Tenants get the change through a
rollout of each new version. Rejected: applying ops to tenants' own layers (it would bypass the
tenant's own publish and the upgrade's change list).

**2.25 Service credits.** The credit schedule is data, `platform.credit_schedule (below_pct,
credit_pct)`, default 99.9 → 10 %, 99.0 → 25 %, 95.0 → 50 %; the terms of service (checklist
item 12.3, not yet drafted) must state the same bands. A month's credit for a tenant is
`floor(fee × pct / 100)`, never more than the fee; the fee is the sum, excluding tax, of the
tenant's Stripe invoices of that month that are `paid`. Availability comes from Better Stack's
monitors listed in `BETTERSTACK_MONITOR_IDS` (the lowest of them), from a file
(`UPTIME_SOURCE=file:<path>`), or typed by staff. Credits are computed on the 2nd of the month
and applied on the 5th as a negative Stripe customer balance (Stripe takes it off the next
invoice), unless staff hold the month; staff can apply at once or waive one tenant. Applying uses
the idempotency key `credit:<tenant id>:<YYYY-MM>`, so a repeat never credits twice. T11C does
the work on request and by `pnpm credits:run`; T11D's fleet tick calls it on those days.

## 3. Data

All migrations are additive. Platform migrations in `packages/db/migrations/platform/`, tenant
migrations in `packages/db/migrations/tenant/`. A platform table that names a tenant and must go
when the tenant is deleted references `platform.tenants (id) on delete cascade`; a table that
must outlive the tenant has no foreign key.

### 3.1 T11A (tenant databases)

- **`1120_lifecycle_schema.sql`**
  - schema `lifecycle`; `grant usage on schema lifecycle to erp_client, erp_admin`.
  - `lifecycle.settings (key text primary key, value text not null, updated_at timestamptz not
    null default now())`; `select` to `erp_client`, `erp_admin`; nothing else. Row `('logs',
    case when pg_relation_size('tenant.audit_log') = 0 then 'v2' else 'legacy' end)`.
  - `lifecycle.dated_tables (parent text primary key, unit text not null check (unit in
    ('day','month')), ahead int not null check (ahead between 1 and 60), retention text not null
    check (retention in ('outbox','archive','drop')), keep_days int check (keep_days >= 1))`;
    `select` to `erp_admin`. Rows: `('tenant.audit_log_v2','month',3,'archive',null)`,
    `('tenant.outbox_v2','day',7,'outbox',14)`.
  - schema `tenant_time` (no grant to any app role).
  - `tenant_fn.uuid7_floor(t timestamptz) returns uuid` (immutable; the milliseconds of `t` in
    the first 48 bits, zeros after) and `tenant_fn.uuid7_time(id uuid) returns timestamptz`;
    `execute` to `erp_admin` only (tenancy §1.5 gives `erp_client` nothing in `tenant_fn`; the
    client needs neither).
- **`1121_audit_log_v2.sql`**: `tenant.audit_log_v2`, the columns of `tenant.audit_log` in the
  same order and with the same types and defaults; `primary key (tenant_id, id)`; `partition by
  range (id)`; index `audit_log_v2_at_idx (tenant_id, at, id)`; default part
  `tenant_time.audit_log_v2_default`; `tenant_fn.protect` on the parent and the default part;
  grants as `audit_log`: `revoke all … from erp_client, erp_admin; grant insert … to erp_client;
  grant select, insert … to erp_admin`.
- **`1122_outbox_v2.sql`**: `tenant.outbox_v2` as `tenant.outbox`, `primary key (tenant_id, id)`,
  `partition by range (id)`, index `outbox_v2_pending_idx (tenant_id, available_at) where
  processed_at is null`, default part `tenant_time.outbox_v2_default`, protected; default grants
  (the four verbs) for both app roles.
- **`1123_dated_parts.sql`**: `tenant_fn.dated_parts_maintain(p_from timestamptz default null)
  returns table (action text, part text, detail text)` (2.5; `security definer`, `set
  search_path = pg_catalog, pg_temp`, `set lock_timeout = '500ms'`), and
  `tenant_fn.dated_parts_status() returns table (parent text, part text, lower_id uuid, upper_id
  uuid, lower_at timestamptz, upper_at timestamptz, est_rows bigint)` (`pg_class.reltuples`,
  which row-level security does not hide). `execute` on both to `erp_admin`. The file ends with
  `select tenant_fn.dated_parts_maintain()`. Part names: `tenant_time.audit_log_v2_y2026m12`,
  `tenant_time.outbox_v2_d20261208`; months and days in UTC.

`packages/db/test/tenant-rows.ts` gains factories for `audit_log_v2` and `outbox_v2` (ids from
`newId()`); `packages/db/test/client-role.extras.json` gains `"INSERT on
tenant.audit_log_v2"`, `"SELECT, INSERT, UPDATE, DELETE on tenant.outbox_v2"`, `"USAGE on schema
lifecycle"`, `"SELECT on lifecycle.settings"`. `tenant_fn.purge_tenant`
needs no change: it deletes through every `r` and `p` relation of schema `tenant`, v2 parents
included.

**Online step `packages/db/online/1150_logs_switch.ts`** (id `1150_logs_switch`), engine
`packages/db/src/logs-switch.ts`, also run by `pnpm db:logs switch|status`:

1. Set `logs` = `v2` (as the migrator) unless set; save `{ flippedAt }`; wait until 60 seconds
   after `flippedAt`.
2. `ctx.forEachTenant`, per tenant with `tenantDbFor(tenantId, 'migrator', ctx.env)`:
   `tenant_fn.dated_parts_maintain(p_from => uuid7_time(min(id)))` so that months back to the
   oldest row exist; copy `audit_log` → `audit_log_v2` in batches of 1,000 by id (`on conflict
   (tenant_id, id) do nothing`), the last id saved with `ctx.saveState`; then delete from
   `audit_log` in batches of 1,000 the rows whose twin in v2 is equal in every column (`row(...)
   is not distinct from row(...)`). A row without an equal twin stays and is counted as
   `mismatched` in the state and the log line `logs.switch` (target 0).
3. `status` prints the flag per database and, per tenant walked, `copied`, `deleted`,
   `mismatched`.

Existing tenants keep every audit row (same ids, values and times) and every outbox row.
Configuration is untouched.

### 3.2 T11B (platform database)

- **`1100_fleet_tenants_created_idx.sql`** (`-- erp:no-transaction`): `create index concurrently
  tenants_created_idx on platform.tenants (created_at desc, id desc)`.
- **`1101_fleet_tenants_name_idx.sql`** (`-- erp:no-transaction`): `create index concurrently
  tenants_name_idx on platform.tenants (lower(name), id)`.

### 3.3 T11C (platform database), `1105_service_credits.sql`

- `platform.uptime_months (month date primary key check (extract(day from month) = 1),
  availability_pct numeric(7,4) not null check (availability_pct between 0 and 100),
  downtime_seconds int, source text not null check (source in ('betterstack','file','manual')),
  note text, held boolean not null default false, fetched_at timestamptz not null default now(),
  computed_at timestamptz, applied_at timestamptz)`.
- `platform.credit_schedule (below_pct numeric(7,4) primary key check (below_pct > 0 and below_pct
  <= 100), credit_pct int not null check (credit_pct between 1 and 100))`; rows `(99.9,10)`,
  `(99.0,25)`, `(95.0,50)`.
- `platform.service_credits (tenant_id uuid not null, month date not null, availability_pct
  numeric(7,4) not null, fee_minor bigint not null check (fee_minor >= 0), currency text not
  null, credit_pct int not null, credit_minor bigint not null check (credit_minor between 0 and
  fee_minor), state text not null check (state in ('none','computed','applied','waived')),
  stripe_customer_id text, stripe_txn_id text, reason text, computed_at timestamptz not null
  default now(), applied_at timestamptz, applied_by uuid, primary key (tenant_id, month))`; no
  foreign key (the owner's financial record outlives a deleted tenant).

### 3.4 T11D (platform database), `1110_fleet_health.sql`

- `platform.tenant_health (tenant_id uuid primary key references platform.tenants (id) on delete
  cascade, refreshed_at timestamptz not null, state text not null check (state in
  ('ok','watch','bad')), reasons jsonb not null default '[]' check (jsonb_typeof(reasons) =
  'array'), last_active_day date, api_calls_7d bigint not null default 0, api_errors_7d bigint
  not null default 0, emails_30d bigint not null default 0, ai_tokens_30d bigint not null default
  0, records bigint, seats int, storage_bytes bigint, open_job_failures int not null default 0,
  config_version int, pins jsonb not null default '[]')`; index `(state, tenant_id)`.
- `platform.alerts (id uuid primary key, key text not null, rule text not null, severity text not
  null check (severity in ('info','warning','critical')), code text not null, subject_kind text
  not null check (subject_kind in ('platform','database','tenant','rollout','operation')),
  subject_id text, params jsonb not null default '{}', first_seen_at timestamptz not null default
  now(), last_seen_at timestamptz not null default now(), resolved_at timestamptz,
  acknowledged_at timestamptz, acknowledged_by uuid, notified_at timestamptz)`; unique index
  `alerts_open_key_idx (key) where resolved_at is null`; index `(resolved_at, last_seen_at desc)`.
- `platform.isolation_checks (id uuid primary key, checked_at timestamptz not null default now(),
  ok boolean not null, duration_ms int not null, databases jsonb not null)`; rows older than 90
  days are deleted by the fleet tick.

### 3.5 T11E (platform database), `1115_rollouts.sql`

- `platform.rollouts (id uuid primary key, template_id uuid not null references
  platform.templates (id), target_version int not null, state text not null check (state in
  ('planning','ready','empty','running','paused','done','cancelled')), selector jsonb not null
  default '{}', wave_sizes int[] not null default '{10,50,250}', observe_minutes int not null
  default 30 check (observe_minutes between 0 and 1440), max_failures int not null default 0
  check (max_failures >= 0), error_threshold int not null default 5 check (error_threshold >= 1),
  current_wave int, wave_done_at timestamptz, pause_reason text, note text, cursor jsonb not null
  default '{}', created_by uuid not null, created_at timestamptz not null default now(),
  planned_at timestamptz, started_at timestamptz, finished_at timestamptz, lease_until
  timestamptz)`; foreign key `(template_id, target_version)` to `platform.template_versions`.
- `platform.rollout_targets (rollout_id uuid not null references platform.rollouts (id),
  tenant_id uuid not null, wave int, state text not null check (state in
  ('pending','planned','blocked','skipped','applying','applied','failed','rolled_back')),
  from_version int, summary jsonb, issues jsonb, error_code text, error_message text,
  config_version int, errors_at_apply bigint, planned_at timestamptz, applied_at timestamptz,
  primary key (rollout_id, tenant_id))`; index `(rollout_id, wave, state)`. No foreign key to
  tenants (a deleted tenant's row stays as history).
- `platform.change_sets (id uuid primary key, name text not null, ops jsonb not null check
  (jsonb_typeof(ops) = 'array'), created_by uuid not null, created_at timestamptz not null
  default now())`.
- `platform.change_set_runs (change_set_id uuid not null references platform.change_sets (id),
  template_id uuid not null references platform.templates (id), state text not null check
  (state in ('applied','failed','skipped')), version int, code text, issues jsonb, applied_by
  uuid not null, applied_at timestamptz not null default now(), primary key (change_set_id,
  template_id))`.

### 3.6 T11F

Platform, **`1130_lifecycle_ops.sql`**:

- `platform.tenant_operations (id uuid primary key, tenant_id uuid not null, kind text not null
  check (kind in ('delete','export')), state text not null check (state in
  ('queued','running','done','failed','cancelled')), requested_by uuid, reason text, not_before
  timestamptz not null default now(), cursor jsonb not null default '{}', progress jsonb not null
  default '{}', result jsonb, error_code text, attempts int not null default 0, lease_until
  timestamptz, notice_sent_at timestamptz, created_at timestamptz not null default now(),
  started_at timestamptz, finished_at timestamptz)`; unique index `tenant_operations_open_idx
  (tenant_id, kind) where state in ('queued','running')`; index `(state, not_before)`. No foreign
  key: the history outlives the tenant.
- `platform.tenant_retention (tenant_id uuid primary key references platform.tenants (id) on
  delete cascade, closed_keep_days int not null default 30 check (closed_keep_days >= 30),
  audit_keep_years int not null default 7 check (audit_keep_years >= 7), reason text not null,
  updated_by uuid not null, updated_at timestamptz not null default now())`.
- `platform.retained_archives (id uuid primary key, tenant_id uuid not null, kind text not null
  check (kind in ('audit')), source text not null check (source in ('archive','deletion')),
  object_key text not null unique, period_from timestamptz not null, period_to timestamptz not
  null, rows bigint not null, bytes bigint not null, sha256 text not null, expires_at timestamptz
  not null, created_at timestamptz not null default now(), removed_at timestamptz)`; index
  `(tenant_id, period_from)`, index `(expires_at) where removed_at is null`. Later parts widen the
  `kind` check by a new constraint.
- `platform.deletion_certificates (tenant_id uuid primary key, operation_id uuid not null, name
  text not null, subdomain text not null, closed_at timestamptz, deleted_at timestamptz not null,
  rows jsonb not null, files_removed bigint not null, retained jsonb not null, stripe jsonb not
  null default '{}')`.
- `platform.archive_runs (database_id text not null, part text not null, period_from timestamptz
  not null, period_to timestamptz not null, state text not null check (state in
  ('queued','running','done','failed')), expected jsonb not null default '{}', cursor jsonb not
  null default '{}', error_code text, lease_until timestamptz, created_at timestamptz not null
  default now(), finished_at timestamptz, primary key (database_id, part))`.

Tenant databases:

- **`1135_purge_batch.sql`**: `tenant_fn.purge_order()` and `tenant_fn.purge_tenant_batch(uuid,
  text, int)` (2.10); `execute` to `erp_admin`.
- **`1136_dated_part_drop.sql`**: `tenant_fn.dated_part_drop(p_part text, p_expected jsonb)
  returns bigint` (2.16; accepts only a part of a parent registered with retention `archive`,
  whose upper bound is more than 13 months ago); `execute` to `erp_admin`.

No online step. `deleteTenant` gains the new platform tables with tenant rows that must go
(`tenant_retention`, `tenant_health` go by cascade).

## 4. Server, API and client

All staff procedures are in `packages/api-contract-admin/src/contract.ts` with handlers in
`packages/server-admin/src/procedures/`, feature `admin.core` (staff features are not switched per
tenant), one staff permission each, and a `platform.staff_audit` row for every one not in
`READ_ONLY_PROCEDURES`. No tenant procedure, block, hook or feature key is added by this part.
Text comes from the admin app's catalog; layout uses logical directions. Pages live in
`apps/admin/src/routes/<name>` or `apps/admin/src/views/tenants`, their components in
`packages/blocks-staff`.

New staff permissions in `packages/api-contract-admin/src/roles.ts`: `credits.read` (owner,
support), `credits.manage` (owner) in T11C; `fleet.read` (owner, support), `alerts.manage`
(owner, support) in T11D.

### 4.1 T11A

- `packages/db/src/logs.ts` (exported from `@erp/db`): `logTables(tx)` → `{ audit:
  'tenant.audit_log' | 'tenant.audit_log_v2', outbox: … }` from the flag (cached 30 s per process
  and database; `resetLogFlagCache()` for tests); `AUDIT_LOG_SOURCE` (the SQL text of the union
  of 2.3, with the columns of `audit_log`, for `from ${AUDIT_LOG_SOURCE} a`); `outboxRow(tx,
  id)`, `updateOutboxRow(tx, id, set: { processedAt?: 'now'; attempts?: number })` and
  `settleOutboxRows(tx, ids)`, each on v2 then the old table. `maintainDatedParts(databaseId,
  opts?: { from?: Date })` and `datedPartsStatus(databaseId)` run the two functions as
  `erp_admin` on that tenant database outside any tenant transaction.
- `packages/db/src/write-path.ts`: `INSERT_AUDIT` and `INSERT_OUTBOX` use `logTables(tx)`;
  `markEventDone`, `failEvent`, `settleEvents` use the helpers. `packages/db/src/outbox.ts`
  (`processOutbox`, tests only) claims from v2 first, then the old table.
- `packages/jobs/src/run.ts`, `enqueue.ts` (`cancelJob`), the rebuild and `@settle`: no table
  name left; they call the helpers. T02A's `jobs.retry` answers `VALIDATION` with issue
  `event_gone` when the outbox row exists in neither table (its day was dropped).
- `packages/server-admin/src/procedures/audit.ts`: `from ${AUDIT_LOG_SOURCE} a`; with `from` or
  `to` filters it adds `a.id >= uuid7_floor(from - interval '1 day')` (and the like for `to`) so
  that only the months concerned are read.
- Job `lifecycle.sweep` in `packages/server/src/jobs/lifecycle-sweep.ts`, listed in
  `registerServerJobs()`, with its schedule (2.8).
- Admin cron route (T02A): after the drain, once per hour per database id of
  `platform.databases` (job cursor `lifecycle.parts:<database id>` holding the hour),
  `maintainDatedParts`; log line `lifecycle.parts` with the actions.
- Commands: `pnpm db:parts [--target …] [--from YYYY-MM-DD]` (`tools/db/parts.mjs`, as the
  migrator) and `pnpm db:logs status|switch`.
- Check `log-tables` (`tools/checks/log-tables.mjs`, in `tools/checks/index.json`): fails when a
  file outside `packages/db/src`, `packages/db/migrations`, `packages/db/online`, `tools/perf`,
  `tools/rehearse` and test folders names `tenant.audit_log`, `tenant.outbox`,
  `tenant.audit_log_v2` or `tenant.outbox_v2`; fixtures for `pnpm check:selftest`.

### 4.2 T11B

- `tenants.list` (`tenants.read`): input adds optional `cursor`, `status` (`active` |
  `closed`), `planKey`, `region`, `databaseId`, `sort` (`created_desc` default, `name_asc`);
  `offset` is kept and ignored when `cursor` is given. Output adds `nextCursor: string | null`;
  each summary adds optional `createdAt`, `region`, `databaseId`, `lastActiveDay` (the latest day
  with `api_calls`, a lateral lookup on `usage_daily`'s key). The cursor is base64url of
  `<sort>|<created_at ISO or lower name>|<id>`; a cursor of another sort is `VALIDATION`
  `invalid_cursor`.
- `usage.daily` (`usage.read`): each day adds optional `metrics: Record<string, number>` (every
  metric of that day).
- Meters (2.19): `packages/server/src/middleware/usage.ts` adds `api_errors` when the answer's
  status is 500 or more (also when the handler threw); `packages/server/src/adapters/email.ts`:
  `EmailMessage.tenantId?: string`; after a successful send with a tenant,
  `platformApi().usage_add([{ tenantId, day, metric: 'emails_sent', value: 1 }])`, a failure of
  that call logged (`usage.write_failed`) and swallowed. Callers that pass it: the sign-in code
  email on a tenant host, the invitation email (T02A's job), the staff-access email (T01C) when
  merged.
- `packages/db/src/isolation-probe.ts`, exported from `@erp/db`:
  `probeIsolation(opts?: { role?: 'admin' | 'client' | 'migrator'; databaseIds?: string[];
  schemas?: string[] }): Promise<IsolationReport>` with `IsolationReport = { ok: boolean;
  checkedAt: string; durationMs: number; databases: { id: string; relations: number; defects: {
  code: 'not_table' | 'rls_off' | 'rls_not_forced' | 'policy_count' | 'policy_text' |
  'first_key' | 'role_attribute' | 'role_owns' | 'client_privilege' | 'rows_visible'; relation?:
  string; role?: string; detail: string }[] }[] }`. CLI `pnpm isolation:probe [--role …]
  [--target …] [--json]` (`tools/isolation/probe.mjs`), exit 1 on a defect.
- Page: the tenant list (`apps/admin/src/views/tenants/list.tsx`) with search, filters, sort,
  "next page" by cursor, the filter state in the address; the usage tab shows every metric.

### 4.3 T11C

`packages/server-admin/src/credits/`: `uptime.ts` (`uptimeSource()`: `betterstack`, `file`, or
null), `compute.ts` (`computeCredits(month)`: availability from the source unless typed, fee per
tenant from Stripe, rows `none` or `computed`; a row already `applied` or `waived` is never
changed), `apply.ts` (`applyCredits(month, actor)`), `run.ts` (`runMonthlyCredits(now)`: on day
2 or later compute last month if not computed; on day 5 or later apply it unless `held`;
idempotent). Stripe through `@erp/server`'s `stripeClient()` and `customerOfTenant`;
`tools/stripe-mock` answers `GET /v1/invoices` (filter `customer`, `created[gte]`,
`created[lt]`, `status`) and `POST /v1/customers/:id/balance_transactions` (keeps the
idempotency key). CLI `pnpm credits:run [--month YYYY-MM] [--apply]` (`tools/credits/run.mjs`).

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `credits.months` | `credits.read` | `{ cursor?, limit? }` | `{ items: [{ month, availabilityPct, source, held, computedAt, appliedAt, tenants, totals: [{ currency, creditMinor }] }], nextCursor }` |
| `credits.month` | `credits.read` | `{ month, cursor?, limit? }` | `{ month, availabilityPct, items: [{ tenantId, name, feeMinor, currency, creditPct, creditMinor, state, appliedAt, reason }], nextCursor }` |
| `credits.schedule` | `credits.read` | none | `{ bands: [{ belowPct, creditPct }] }` |
| `credits.setSchedule` | `credits.manage` | `{ bands }` (1 to 10, distinct, ascending credit as availability falls) | `{ bands }` |
| `credits.setUptime` | `credits.manage` | `{ month, availabilityPct, note }` | the month |
| `credits.compute` | `credits.manage` | `{ month }` | the month |
| `credits.apply` | `credits.manage` | `{ month }` | `{ applied, failed: [{ tenantId, code }] }` |
| `credits.hold` | `credits.manage` | `{ month, held }` | the month |
| `credits.waive` | `credits.manage` | `{ tenantId, month, reason }` | the row |

Page `apps/admin/src/routes/credits`: months, a month's tenants, the schedule, the buttons.

### 4.4 T11D

`packages/server-admin/src/fleet/`: `tick.ts` (`runFleetTick({ budgetMs, now })`: health pages
every 15 minutes (cursor `fleet.health`), alert rules by their interval, the isolation check
hourly (cursor `fleet.isolation` holding the hour), `runMonthlyCredits(now)` once a day (cursor
`fleet.credits` holding the day)), `health.ts`, `rules.ts`, `alerts.ts` (`defineAlertRule`,
`raiseAlert`, `resolveAlert`, `evaluateRules`, the email), `isolation.ts`. The admin cron route
and the staff worker call `runFleetTick`.

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `fleet.overview` | `fleet.read` | none | `{ states: { ok, watch, bad, unknown }, oldestRefresh: string \| null, openAlerts: { critical, warning, info }, lastIsolationCheck: { checkedAt, ok } \| null }` |
| `fleet.health` | `fleet.read` | `{ tenantId, days?: 30 \| 90 }` | `{ snapshot: TenantHealth \| null, series: [{ day, metrics: Record<string, number> }] }` |
| `alerts.list` | `fleet.read` | `{ state?: 'open' \| 'resolved' \| 'all', severity?, tenantId?, cursor?, limit? }` | `{ items: Alert[], nextCursor }` |
| `alerts.acknowledge` | `alerts.manage` | `{ id }` | `Alert` |
| `isolation.checks` | `fleet.read` | `{ cursor?, limit? }` | `{ items: [{ id, checkedAt, ok, durationMs, databases }], nextCursor }` |
| `isolation.run` | `alerts.manage` | none | the new check |

`tenants.list` adds input `health?: 'ok' | 'watch' | 'bad'` and summary field `health?: { state,
reasons: { code, value?, limit? }[] } | null`. `TenantHealth` is the row of 3.4 in camelCase;
`Alert` is the row of 3.4 in camelCase with `title` and `body` resolved from the catalog on the
server. Pages: `apps/admin/src/routes/alerts` (open alerts first, acknowledge), a "Health" tab on
the tenant page, the fleet figures on the start page of the admin app, a health column and filter
in the tenant list.

### 4.5 T11E

`packages/server-admin/src/fleet/rollouts/`: `plan.ts`, `waves.ts`, `gate.ts`, `tick.ts`
(`runRolloutTick({ budgetMs, now })`, called by the admin cron route and the staff worker);
`packages/server-admin/src/config/change-sets.ts`.

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `rollouts.create` | `upgrades.run` | `{ templateId, version, selector?: { planKeys?, regions?, tenantIds?, excludeTenantIds? }, waveSizes?: int[1..10], observeMinutes?, maxFailures?, errorThreshold?, note? }` | `Rollout` |
| `rollouts.list` | `upgrades.run` | `{ state?, cursor?, limit? }` | `{ items: Rollout[], nextCursor }` |
| `rollouts.get` | `upgrades.run` | `{ rolloutId }` | `Rollout & { counts: Record<TargetState, number>, waves: [{ wave, size, applied, failed, doneAt, gate: { ok, reasons } \| null }] }` |
| `rollouts.targets` | `upgrades.run` | `{ rolloutId, state?, wave?, cursor?, limit? }` | `{ items: [{ tenantId, name, subdomain, wave, state, fromVersion, summary, issues, errorCode, errorMessage, appliedAt }], nextCursor }` |
| `rollouts.start` | `upgrades.run` | `{ rolloutId }` | `Rollout` (`ready` → `running`; else `CONFLICT` `not_ready`) |
| `rollouts.pause` | `upgrades.run` | `{ rolloutId, reason? }` | `Rollout` |
| `rollouts.resume` | `upgrades.run` | `{ rolloutId }` | `Rollout` |
| `rollouts.cancel` | `upgrades.run` | `{ rolloutId }` | `Rollout` |
| `rollouts.rollback` | `upgrades.run` | `{ rolloutId, wave?, tenantIds? }` | `{ rolledBack: int, refused: [{ tenantId, code }] }` |
| `changeSets.create` | `templates.write` | `{ name, ops: DraftOp[1..200] }` | `ChangeSet` |
| `changeSets.list` | `templates.read` | `{ cursor?, limit? }` | `{ items: ChangeSet[], nextCursor }` |
| `changeSets.get` | `templates.read` | `{ changeSetId }` | `ChangeSet & { runs }` |
| `changeSets.preview` | `templates.read` | `{ changeSetId, templateIds: string[1..50] }` | `{ results: [{ templateId, ok, draftOpen, issues, counts: { added, changed, removed } }] }` |
| `changeSets.apply` | `templates.write` | `{ changeSetId, templateIds: string[1..50] }` | `{ results: [{ templateId, state, version?, code?, issues? }] }` |

`Rollout` is the row of 3.5 in camelCase without `cursor` and `lease_until`. One open rollout per
template (`CONFLICT` `rollout_open`). Pages: `apps/admin/src/routes/rollouts` (list, create from a
template version, the preview report with filters, start, pause, resume, cancel, rollback) and
`apps/admin/src/routes/change-sets`. The page `upgrades` links to rollouts.

### 4.6 T11F

`packages/server-admin/src/lifecycle/`: `ops-store.ts` (2.15), `writer.ts` (the resumable
gzip-member multipart writer of 2.14: `openWriter(store, key, cursor?)`, `writer.append(bytes)`,
`writer.checkpoint(): cursor`, `writer.finish(): { bytes, sha256 }`), `tick.ts`
(`runLifecycleTick({ budgetMs, now })`), `delete.ts`, `export.ts`, `branch.ts` (Neon),
`archive.ts`, `retained.ts`, `notice.ts`. `@erp/db` adds `snapshotTenantDb(tenantId: string,
url: string): TenantDb` (read only, role `erp_admin`, its own small pool closed by
`closeSnapshot(url)`) and `purgeTenantBatch(tenantId, table, limit)`, `purgeOrder(databaseId)`,
`dropArchivedPart(databaseId, part, expected)`, and in `logs.ts` `auditPartRows(tx, { lowerId,
upperId, afterId, limit })`, which reads `audit_log_v2` only (an archive must hold exactly the
part's rows, or the drop's count check refuses; the `log-tables` check keeps table names inside
`packages/db`).

**Deletion phases** (`cursor.phase`): `check` (status `closed`, else `cancelled` with
`not_closed`) → `retain` (2.11) → `objects` (first the last look and its mark, 2.12, "The line"; then
`objectStore()?.removeTenant`, the tenant's `exports/` keys) → `purge` (each table of `purge_order`, `purge_tenant_batch(…, 1000)` until 0;
rows counted per table) → `platform` (`deleteTenant(tenantId, beforeCommit)` of today, which T06B
makes cancel Stripe subscriptions; `beforeCommit` writes the certificate and the staff audit
row). **Export phases:** `source` (branch or live) → `tables` (catalog order, keyset pages,
entries of at most 10,000 rows) → `files` (`tenant.files` bytes and T03's file objects) →
`platform` and `auth` rows → `manifest` → `finish` (branch deleted). Manifest `{ format: 2,
tenantId, exportedAt, snapshot: 'branch' | 'live', counts, entries }`. An export of a deleted or
unknown tenant fails with `tenant_gone`.

**Lifecycle tick**, in this order within its budget: claim one due operation and run a slice;
once an hour, create due automatic deletions and their notices (2.12), create due archive runs,
run a slice of an archive run, delete expired exports and expired retained files (`removed_at`),
delete Neon branches named `erp-export-*` older than 24 hours.

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `tenants.export` (changed) | `tenants.write` | `{ tenantId }` | `{ operationId }` (the old answer was an opaque object; the stream path of `createAdminApp` goes) |
| `tenants.delete` (changed) | `tenants.write` | `{ tenantId, confirmSubdomain }` | `{ deleted: false, operationId }` (the checks of today stay; the deletion runs in the background) |
| `lifecycle.operations` | `tenants.read` | `{ tenantId?, kind?, state?, cursor?, limit? }` | `{ items: Operation[], nextCursor }` |
| `lifecycle.cancel` | `tenants.write` | `{ operationId, reason }` | `Operation` (only `queued`, or an export while `running`) |
| `lifecycle.exportLink` | `tenants.write` | `{ operationId }` | `{ url, expiresAt, bytes, fileName }` |
| `lifecycle.retention` | `tenants.read` | `{ tenantId }` | `{ closedKeepDays, auditKeepYears, deleteAt: string \| null, pending: Operation \| null }` |
| `lifecycle.setRetention` | `tenants.write` | `{ tenantId, closedKeepDays?, auditKeepYears?, reason }` | as `lifecycle.retention` |
| `lifecycle.certificate` | `tenants.read` | `{ tenantId }` | the certificate row in camelCase |
| `lifecycle.archives` | `audit.read` | `{ tenantId, cursor?, limit? }` | `{ items: [{ id, kind, source, periodFrom, periodTo, rows, bytes, expiresAt }], nextCursor }` |
| `lifecycle.archiveLink` | `tenants.write` | `{ archiveId }` | `{ url, expiresAt }` |
| `lifecycle.archiveRuns` | `tenants.read` | `{ cursor?, limit? }` | `{ items: [{ databaseId, part, periodFrom, periodTo, state, errorCode, finishedAt }], nextCursor }` |

`Operation` = `{ id, tenantId, kind, state, requestedBy, reason, notBefore, progress, result,
errorCode, createdAt, startedAt, finishedAt }`. The archive link needs `tenants.write` because
the file holds record values, like an export. `no-record-data.test.ts` accepts the two link
answers (a link carries no data). Pages: section "Data lifecycle" on the tenant page
(retention, pending deletion, operations, export button and link, certificate of a deleted
tenant, archived months); a section on `/operations` for operations and archive runs. Alert
rules of 2.21. The notice email: `packages/server-admin/src/lifecycle/notice.ts`, catalog text,
sent through `sendEmail` with `tenantId`.

## 5. Isolation, sign-in and permissions

Sign-in does not change in any track.

**T11A.** What changes: the write path writes new tables; parts in a new schema; an owner
function that runs DDL and switches forced security off inside its own transaction; a flag read
by app roles; the migrator copies and deletes audit rows. K1 cases
(`packages/server/test/isolation/`, `packages/db/test/`): the table cases for `audit_log_v2` and
`outbox_v2`; app roles get "permission denied" on every table of `tenant_time`; the migrator
reading a part directly with no tenant set gets no row; `erp_client` cannot select, update or
delete `audit_log_v2`, cannot write `lifecycle.settings` or read `lifecycle.dated_tables`, cannot
execute `dated_parts_maintain` or `dated_parts_status`; after a call that kept an outbox day
(planted pending row), after one that moved overflow, and after one that failed, every part and
default part is forced with its one policy; the switch of tenant A leaves every row of tenant B
unchanged in all four tables and never writes a row with another tenant id; `tenant job
lifecycle.sweep: …` (A's sweep leaves B's outbox and `jobs_done`); the audit screen of A shows no
row of B in either table. K2: no change. The reviewer examines: 1120 to 1123 (grants, the two
functions: `format('%I')`, `search_path`, the security switch confined to one transaction, what
an error leaves), `logs.ts` and every changed reader of T02A, the online step (every statement
carries the tenant; what a stop leaves; the deletion's equality test), the frozen-test change.

**T11B.** No isolation or permission change: the list reads platform tables as today; the meters
add counters; the probe only reads. K1: the probe's own tests plant each defect kind in a scratch
schema `tenant_selftest` and see it reported. K2: `tenants.list` and `usage.daily` keep their
rows. No independent review is required; the step that writes the probe gets an ordinary
review.

**T11C.** Two staff permissions. K2: rows for the nine `credits.*` procedures (owner, support,
no session). Reviewer: the permission rows, that `support` cannot write, the idempotency of the
balance transaction, that no tenant data reaches Stripe beyond ids and amounts.

**T11D.** Two staff permissions; the admin process reads `jobs.failures` and every tenant's
published configuration; staff get emails. K1: the health tick of tenant A reads no record and
writes nothing into any tenant table; an alert's text never contains a value from tenant data
(parameters are numbers, codes and ids). K2: rows for the six new procedures and for the new
`tenants.list` input. Reviewer: the permission rows, the catalog-only alert text, the
isolation-check code path (it must not change the probing role's settings or leave a tenant
set on a pooled connection).

**T11E.** Staff write tenant configuration in bulk through `applyUpgrade` (unchanged reach) and
template versions through the template store. K1: a rollout for template X never touches a tenant
not pinned to X; a target of tenant A records nothing of B. K2: rows for the fourteen
procedures. Reviewer: the permissions, that planning writes nothing, that rollback refuses when a
later version exists, change-set ops validated by `draftOpSchema` before storage.

**T11F.** What changes: two owner functions that delete or drop tenant data, executable by
`erp_admin`; a read path from a database branch; files with tenant data in a new store with
signed links. K1: `purge_tenant_batch` for A leaves B's rows in every table; it refuses a table
name outside schema `tenant` (`platform.tenants`, `pg_class`, a name with quotes or a dot) with
`P0001` `invalid_table`; `erp_client` cannot execute either new function nor `dated_part_drop`;
`dated_part_drop` with one wrong count refuses and leaves the part attached and forced; the
export of A (live and branch stand-in) contains no marker of B; an ops-store key for A cannot be
signed for B's prefix, and a token for one key does not open another; a retained file of a
deleted tenant survives `removeTenant`. K2: rows for the eleven procedures. Reviewer: the two
migrations, the branch credentials (the `erp_admin` password reused for the branch, never
logged), the deletion order and what a stop at each phase leaves, the signing of links, the
frozen-clause changes.

## 6. Frozen contract clauses changed

Each changed file gets its record line in `docs/DECISIONS.md` (`pnpm contract:record`) and an
independent review.

**T11A, `docs/contracts/tenancy.md`:**

- §1.4 adds: "`INSERT` only on `audit_log_v2`; schema `USAGE` on `lifecycle` and `SELECT` on
  `lifecycle.settings`."
- §1.5 adds: "more than `INSERT` on `tenant.audit_log_v2`; anything in schema `tenant_time`;
  anything but `SELECT` on `lifecycle.settings`."
- §1.7 adds: "`SELECT, INSERT` on `audit_log_v2`; `EXECUTE` on `tenant_fn.dated_parts_maintain`,
  `tenant_fn.dated_parts_status`, `tenant_fn.uuid7_floor` and `tenant_fn.uuid7_time`. No
  `UPDATE`, `DELETE` or `TRUNCATE` on `tenant.audit_log_v2`."
- §2.3 adds: "From part 11 on, `audit_log_v2` and `outbox_v2` have the columns and keys of
  `audit_log` and `outbox`, are partitioned by range of `id` into parts in schema `tenant_time`
  (protected like their parent), and receive the writes of §5 when `lifecycle.settings` `logs` is
  `v2`. `audit_log` and `outbox` stay; readers read both."
- §5.1 and §5.2: "the audit row and the outbox rows are inserted into the tables that
  `logTables` names for the database"; §5.3 applies to `audit_log_v2` as to `audit_log`; §5.4:
  "`processOutbox` claims from `outbox_v2`, then `outbox`."
- `packages/db/test/contract/write-path.test.ts`: the two queries on lines 17 and 20 read
  `tenant.audit_log_v2` union `tenant.audit_log` (and the outbox likewise), so the test holds in
  both flag states; nothing else in the file changes.

**T11F, `docs/contracts/tenancy.md`:** §1.7 adds `EXECUTE` on `tenant_fn.purge_order`,
`tenant_fn.purge_tenant_batch` and `tenant_fn.dated_part_drop`; §2.5 adds: "`purge_tenant_batch`
deletes at most `p_limit` rows of one tenant from one table of schema `tenant` and returns the
count; `purge_order` lists the tables in an order in which they can be emptied; `purge_tenant`
remains the whole deletion in one call."

T11B to T11E change no frozen file. If a frozen test fails because of a new staff permission,
it is changed under its own record line in that step.

## 7. What people using the app notice

- **T11A:** nothing. Saves are not paused; the switch happens while people work. Staff see the
  audit list as before.
- **T11B to T11E:** staff only: a faster tenant list, health pages, alerts by email, rollouts.
  Tenant users get template changes as before, now in waves. Tenant number one goes first.
- **T11C:** a customer whose month fell below 99.9 % sees "Service credit <month>" taken off its
  next invoice.
- **T11F:** the person responsible for payment of a closed workspace gets an email 7 days before
  its data is deleted, and the workspace is deleted 30 days after closing unless staff extended
  it. Since chain-f-lifecycle-1 both happen only for a workspace staff switched it on for; for now that is none (2.12). Staff exports and deletions run in the background: an export becomes a download link after
  minutes. Kept small: deletion and archiving work in batches of 1,000 rows, so other workspaces
  do not slow down (KL3).

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

| Track | Missing account | Stand-in | Line to add |
| --- | --- | --- | --- |
| T11A | none | none | Section 10 (after a release): "After the release of part 11's dated logs, once the old build has stopped, run `pnpm db:online` on the hosted database (it flips the logs, waits a minute and copies the audit log). Confirm: `pnpm db:logs status` prints `v2` for every database and `mismatched 0`." |
| T11C | Better Stack API token (account of item 12.12) | `UPTIME_SOURCE=file:<path>` or availability typed by staff | Section 5: "`BETTERSTACK_API_TOKEN` and `BETTERSTACK_MONITOR_IDS` (the ids of the customer-facing monitors of `tools/uptime/monitors.json`) in the admin project. Check the SLA endpoint and its field names in Better Stack's API documentation against `packages/server-admin/src/credits/uptime.ts`." Item 12.3: "The terms of service state the credit bands of `platform.credit_schedule` (99.9 % → 10 %, 99.0 % → 25 %, 95.0 % → 50 %, capped at the month's fee); change the table if the terms say otherwise." Section 9: "`pnpm test:live stripe` gains a balance transaction in test mode." |
| T11D | none | alerts shown in the admin app only | Section 5: "`ALERT_EMAILS` (comma-separated staff addresses) in the admin project." |
| T11F | Neon API key; an S3 bucket for retained data and exports | live reads in pages; folder `.tmp/ops` | Section 2: "**A bucket for retained data and exports** (S3, Frankfurt, private, no public access; the AWS account of part 3's file storage may hold it). Variables `OPS_S3_BUCKET`, `OPS_S3_REGION`, `OPS_SIGNING_SECRET` in the admin project; permissions `s3:PutObject`, `GetObject`, `DeleteObject`, `AbortMultipartUpload`, `ListMultipartUploadParts`." Section 2: "**A Neon API key** for exports from a branch: `NEON_API_KEY` and `NEON_PROJECT_ID` (or `NEON_PROJECT_ID_<DATABASE ID>`) in the admin project. Check the branch, endpoint, operation and delete calls of `packages/server-admin/src/lifecycle/branch.ts` against Neon's API documentation. Confirm: a staff export of tenant number one shows `snapshot: branch` in its manifest and no `erp-export-*` branch is left." |

Every vendor call in this part is written from memory. Each step that writes one tells its
builder to check the vendor's documentation if it can be reached, and otherwise to keep the
stand-in and the line above.

## 9. Tests and measurements

Requirement ids: T11A `Q11.1` to `Q11.19`; T11B `Q11.20` to `Q11.29`; T11C `Q11.30` to `Q11.39`;
T11D `Q11.40` to `Q11.54`; T11E `Q11.55` to `Q11.69`; T11F `Q11.70` to `Q11.99`.

| KPI | Target | Command | Track |
| --- | --- | --- | --- |
| KL1 logs switch under load | 0 failed of at least 5,000 requests; 0 audit rows lost or doubled; 0 events lost; `mismatched` 0 | `pnpm kpi:logs --gate` (runs `pnpm rehearse:logs`) | T11A |
| KL2 save time | p95 of a record save with `v2` at most 10 % above `legacy` (200 saves each) | `pnpm kpi:logs --gate` | T11A |
| KL3 deletion beside work | deleting a tenant of 500,000 records: the K3 list on the 2,000,000-record tenant stays at p95 ≤ 300 ms meanwhile; no deletion transaction over 2 s; duration recorded | `pnpm kpi:lifecycle --gate` | T11F |
| KL4 export | the 2,000,000-record tenant exports in slices of at most 15 s; manifest counts equal the database's; peak memory of a slice at most 256 MB; duration recorded | `pnpm kpi:lifecycle --gate` | T11F |
| KL5 archive under load | archive and drop of one month for 1,000 tenants under load: 0 failed of at least 5,000 requests; longest wait of a save at most 500 ms | `pnpm kpi:lifecycle --gate` (runs `pnpm rehearse:archive`) | T11F |
| KF1 tenant list | p95 at most 200 ms at 5,000 tenants for the first page, a search and a filtered next page (50,000 recorded, no target) | `pnpm kpi:fleet --gate` | T11B |
| KF2 health pass | every one of 5,000 tenants refreshed within 10 minutes of ticks at the stand-in's pace; no tick over its budget | `pnpm kpi:fleet --gate` | T11D |
| KF3 rollout | 1,000 tenants: 0 targets lost, 0 applied twice; a planted failure in wave 2 pauses the rollout before wave 3; duration recorded | `pnpm kpi:rollout --gate` | T11E |

K1 and K2 are run by every track (none may lose a case); K4 by every track that adds a migration
or an online step (all six); K3, K5 to K7 not worse than at the track's start. Acceptance of each
track: `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,<its own suites> --strict`
(the suites are named in each spec).

## 10. Interfaces other parts rely on

### For TS6 (several databases and dedicated databases)

- **Everything is per tenant database already.** `lifecycle.settings`, `lifecycle.dated_tables`,
  the parts, `tenant_fn.dated_parts_maintain`, `dated_parts_status`, `purge_order`,
  `purge_tenant_batch` and `dated_part_drop` exist in every tenant database by migration. A new
  database migrated from empty starts with `logs = v2` and its parts.
- **Loops over databases** read `platform.databases` (ids) and connect through the `_<ID>`
  variables of `loadDbEnv`: `maintainDatedParts(databaseId)` (hourly, T11A), the health tick's
  `jobs.failures` read (T11D), archive runs keyed `(database_id, part)` (T11F),
  `probeIsolation({ databaseIds })` (T11B). TS6 replaces the variable lookup with its registry
  behind `tenantPool(databaseId, role)` and these keep working.
- **Moving a tenant:** copy through the parents `tenant.audit_log_v2` and `tenant.outbox_v2`
  (never the parts); the old `tenant.audit_log` and `tenant.outbox` may still hold rows of a
  closed tenant and of undelivered events, so copy them too. Remove the tenant from the old
  database with `emptyTenant` of `@erp/db/copy` (part 30, 2.21), which calls the owner functions
  `tenant_fn.purge_order` and `tenant_fn.purge_tenant_batch` (T11F) in the database it is given;
  never with `purgeTenantBatch` of `@erp/db`, which acts in the tenant's current database, after the
  switch the one with the live rows, and never with `purge_tenant` in one call. Retained files and
  exports are keyed by tenant id in the ops
  store, not by database, and need no move.
- **Exports from a branch:** `branch.ts` reads `NEON_PROJECT_ID_<DATABASE ID>`, falling back to
  `NEON_PROJECT_ID`; a database at another host (Canada) has no such variable and its exports use
  the live stand-in until TS6 gives `exportSourceFor(databaseId): 'branch' | 'live'` a registry
  entry.
- **Fleet list:** `tenants.list` filters by `databaseId`; `tenant_health` is per tenant, whatever
  its database.
- Assumed of TS6: tenant databases keep the same schema and the same three app roles (plus
  `erp_dispatch`); `platform.databases.id` stays the key used above.

### For part 19 (staff workspace, F18)

- Every staff procedure of section 4 (names, inputs, outputs, permissions) is stable; a console
  block built on them calls them with the staff session and is refused by the same permission
  check. Permissions added: `credits.read`, `credits.manage`, `fleet.read`, `alerts.manage`.
- `platform.alerts` and its codes (2.21), resolved to text by the catalog keys
  `admin:alerts.<code>.title` and `.body` with `params`; `defineAlertRule` and `raiseAlert` /
  `resolveAlert` in `packages/server-admin/src/fleet/alerts.ts` for staff scripts' own alerts.
- `platform.tenant_health` (3.4) and `fleet.health` for a health block; `platform.rollouts`,
  `rollout_targets`, `change_sets` for rollout blocks; `platform.tenant_operations`,
  `retained_archives`, `deletion_certificates` for lifecycle blocks.
- The ticks (`runFleetTick`, `runRolloutTick`, `runLifecycleTick`) are plain functions with a
  budget; a third app (F18's staff app) may call them from its own scheduler instead of the
  admin cron route.
- Assumed of part 19: the staff console stays served by the admin API, and staff roles become
  data (F10, part 12) without renaming the permissions above.

### For other parts

- A later dated log (workflow runs, webhook deliveries, email messages) registers a row in
  `lifecycle.dated_tables` (2.7) and creates its parent like 1121; key `(tenant_id, id)` with ids
  from `newId()`.
- Data that must outlive a deletion (part 15's posted documents) adds an entry to
  `RETAINED_ON_DELETION` (2.11).
- Meters: `api_errors`, `emails_sent` in `platform.usage_daily`.
- `snapshotTenantDb(tenantId, url)` for any later read from a branch.

Taken from parts 2 and 3 (`docs/design/part-02.md` and `part-03.md`, section 10): `defineJob`,
`defineSchedule`, `runJobsUntilIdle`, `jobs.failures`, `jobs.workers`, the admin cron route and
the staff worker of T02A; `objectStore()` with `removeTenant`, `tenant.file_objects`,
`storage_bytes` of T03. If they are built differently in a detail, the tracks follow the code.

## 11. Corrections

- **`autobuild/tracks.json`:** track `T11` is replaced by six tracks:

  | Track | Name | Groups | Needs | Steps |
  | --- | --- | --- | --- | ---: |
  | T11A | Dated audit log and outbox | S5 | T02A | 10 |
  | T11B | Tenant list, meters, isolation probe | S8 | none (starts today) | 6 |
  | T11C | Service credits | S8 | none (starts today) | 6 |
  | T11D | Health, alerts, hourly isolation check | S8 | T02A, T11B, T11C | 9 |
  | T11E | Rollouts in waves and change sets | S8 | T11D | 9 |
  | T11F | Deletion, export, archive, retention | S5 | T03, T11A, T11D | 15 |

  55 steps against the estimate of 10. Shared files where two of these tracks add lines:
  `packages/api-contract-admin/src/contract.ts` and `roles.ts` (all S8 tracks and T11F); the
  admin cron route of T02A (T11A, T11D, T11E, T11F each add one call) and
  `apps/admin/server/worker.ts` (T11D, T11E, T11F); `packages/server-admin/src/procedures/tenants.ts` and
  `apps/admin/src/views/tenants/list.tsx` (T11B, then T11D); `apps/admin/src/views/tenants/detail.tsx`
  (T11D, T11F); `packages/server-admin/src/procedures/index.ts` (all). Outside this part:
  `packages/db/src/write-path.ts` (T06A also adds a row there), `delete.ts` and `export.ts`
  (T03 and T06B edit them before T11F), `tools/stripe-mock/server.mjs` (T06B and T11C).
- **Later tracks:** TS6 should need T11A and T11F (its move tool copies the dated parents and
  empties the old database with the owner function `tenant_fn.purge_tenant_batch`, called there by
  `emptyTenant`, never with `purgeTenantBatch` of `@erp/db`). T19 should need T11C, T11D, T11E and
  T11F,
  so that every staff screen exists when F18 rebuilds the console from blocks.
- **`docs/plan/BUILD_ORDER.md`, "What interrupts people", part 11:** there is no write pause
  (2.3). The row should read "Nothing: the audit log and the outbox move to their dated form while
  people work". The last write pause that touches everyone is then part 2's, which part 2's
  design already reduces to milliseconds.
- **Part 11 row, "Needs first":** S2 and F2 are right (T02A, T03); T11A and the S8 tracks need
  only S2.
- **`docs/plan/DATA_MODEL.md`:** `record_version` is not split by month and not archived (2.6);
  `outbox` parts are daily by id and the old table is swept, not dropped; `usage_daily` stays one
  table; the MVP's deletion removed the audit log, which B4 keeps 7 years (2.11).
- **`docs/design/part-03.md`, section 10:** "S5 takes `record_versions` into month partitions"
  is not done (2.6).
- **`docs/design/part-02.md`:** platform-level work of later parts cannot be a T02A job when it
  concerns closed tenants (2.9); parts 11 and later use ticks on the admin cron route.
- **Roadmap S8, "an hourly isolation check in production":** built as the admin role's probe;
  the client role's probe runs on demand only (2.22).
- **Decision 009, "change sets … many tenant layers at once":** change sets apply to templates
  only; tenants receive them through rollouts (2.24).
