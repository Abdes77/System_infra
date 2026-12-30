# Part 38: restore one tenant to a past moment

Source: `docs/DECISIONS.md`, OWNER line of 10 December 2026 ("the owner wants to undo one customer
to a past moment without touching other customers. New track TRST1 …"). Part 38 is new: its
migration numbers are `3800` to `3899` (`autobuild/CHAIN.md`, rule 1), its requirement ids
`Q38.<n>`, its one track `TRST1` (priority 2, needed before the first paying customer).

Why a part of its own and not a section of part 30. Part 30's TS6E ("Restoring one tenant side by
side", decision 025) puts a restored copy of a tenant into a separate database and lets staff copy
chosen records back. It needs TS6B, TS6D and T11F, none of them merged. The owner's decision of
10 December asks for something else and sooner: the whole tenant goes back to the chosen moment,
in place, with only merged tracks underneath. TS6E stays as it is and later reuses the restore
source and the snapshot reads of this part (section 11).

Words used below. The **restore point** (`at`) is the moment, in UTC, the tenant goes back to. The
**snapshot** is a copy of the databases as they were at `at`: a Neon branch made at a timestamp in
production, a second local database in the build. A **run** is one row of
`platform.tenant_restore_runs`; a **dry run** (the "preview") counts and changes nothing; a
**real run** replaces the tenant's rows. **Live** means the databases the app uses now.

## 1. What this delivers, and what stays out

Staff (the `owner` staff role) can take one tenant back to a moment of the last days. The tenant's
rows in the live tenant database are replaced by its rows of the snapshot, table by table, in one
transaction; its memberships are narrowed to the moment; everyone of that tenant is signed out;
the job queue is pointed again at the events still to do. Rows of every other tenant are not
read, written or locked. Every run, dry or real, leaves rows in the tenant's audit log and in the
staff audit log. It is started by the staff API (`tenantRestore.preview`, then
`tenantRestore.start`, run by a staff job) or by the command `pnpm tenant:restore`, which runs
the same engine in one process with no transaction limit. A dry run with row counts per table must
come first. The feature key `tenant_restore` starts off for every tenant.

Out of scope: a screen (section 7 and the spec's "Screens for later"); a tenant starting a restore
itself; restoring files of the object store (they are not versioned; 2.9); restoring platform rows
(2.8); the AWS nightly copy as a source (only the interface is ready; 2.3); side-by-side copies and
copy-back of chosen records (TS6E); restores older than the host's history window.

## 2. Design decisions

**2.1 In place, against decision 025, within its four rules.** Decision 025 says a restore never
rewinds live data in place and names four things that are never rewound: gap-free number
counters, posted documents, the audit chain and the outbox. The owner's line of 10 December
decides the in-place restore of one tenant; OWNER lines rank above decision records
(`autobuild/CHAIN.md`). The four rules are kept as table kinds (2.4): counters are merged to the
larger value, posted documents block a run that would change them, the audit log and its chain
stay, the outbox stays and its events written after `at` are set aside, never sent again.
Rejected: a side-by-side copy only (that is TS6E, later, and not what the owner asked).

**2.2 Copy through a stage, swap in one transaction.** Fork: one long transaction that reads the
snapshot over the network while it deletes and inserts live rows, or a resumable copy into a
stage followed by one short swap. Choice: the stage. The **stage phase** copies the tenant's rows
from the snapshot into `tenant.restore_stage` (rows as JSON, pages of at most 500 rows, each page
its own short statement, the position kept in the run row), so it can stop at any page and resume
without changing anything people see. The **swap** is one `commitChange` in the tenant: one call of
the owner function `tenant_fn.restore_swap` deletes the tenant's rows of every `restore` table and
inserts the staged rows inside the database, then the counters are merged, the outbox events after
`at` are set aside, the replay hooks run, and the audit row and the event are written, all in that
transaction. The clear stop point is the swap: before it nothing live has changed and the run can
be cancelled; after its commit the tenant is restored and only the platform side (2.7) and the
pointers remain, both repeatable. Rejected: one network-bound transaction (minutes of a write
transaction per tenant, and no resume); table-by-table swaps (the tenant would be half restored
between them).

**2.3 A restore source behind an adapter.** `RestoreSource` (`packages/server-admin/src/restore/
source.ts`): `window()` gives the earliest moment the host can restore to; `open({ runId, at,
databaseIds })` makes the snapshot and answers a `ref` (host ids only, never a URL or a password)
and, per database, connection overrides `{ host?, database? }`; `reopen(ref)` gives the overrides
again for a resumed run; `close(ref)` removes the snapshot; `sweep(olderThan)` removes snapshots
left by runs that died. The URL itself is composed only in `@erp/db` from the configured admin URL
of that database with the overrides applied (the `db-access` check: no URL outside
`packages/db`). Three sources, chosen by `RESTORE_SOURCE`:
- `none` (default): every run is refused with `source_unavailable`.
- `fake`: a second local database. `pnpm tenant:restore capture --target <t>` (and the test helper
  `captureFakeSnapshot` of `tools/tenant-restore/capture.ts`, which tests import) copies each
  database of the target with `pg_dump` and `pg_restore` as the local superuser into
  `erp_rstcap_<epoch ms>_<p|t_<id>>`. The capture lives in `tools/`, because the `egress-only`
  check refuses a process module in `packages/*/src`. `open` picks, per database, the latest
  capture taken at or before `at` and makes the run's copy with `create database
  erp_rstrun_<12 hex of run id>_<…> template <capture>` (a capture has no connections, so the
  template copy is instant); `close` drops it with `force`. Refused when `APP_ENV` is production
  or a URL is not on `localhost`.
- `neon`: a branch of the Neon project at `parent_timestamp = at`, named `erp-restore-<run id>`,
  with one read-only endpoint, waited for until ready, deleted at the end of the run (done, failed
  or cancelled) and by `sweep` when older than 24 hours (and given Neon's branch expiry of 24 hours
  where the API offers it). The branch holds every database of the project, so the platform and
  the `main` tenant database come from one branch; roles and their passwords are those of the
  parent, so the admin role's URL with the endpoint's host connects. Project id: `NEON_PROJECT_ID`
  for `main` and the platform, `NEON_PROJECT_ID_<ID>` for another tenant database (as part 11);
  a tenant database without one is refused `source_unavailable`. Calls go to `NEON_API_URL`
  (default `https://console.neon.tech/api/v2`) with `NEON_API_KEY`, from one file with an
  entry in `tools/checks/egress-allow.json`. The calls are written from memory: the builder checks
  Neon's API documentation if it can be reached, otherwise keeps the adapter, tests it with
  recorded answers, and the live check waits for go-live (section 8).
- Later, `nightly` (the AWS copy of `pnpm backup:run`): restores the newest nightly copy taken at or
  before `at` into a scratch database at the exit-path host. Its points are one a day. Not built
  here; the interface takes it without change.

**2.4 Every table has a restore kind, and a test fails when one has none.** `packages/db/src/
tenant-tables.ts` exports `TENANT_TABLES: Record<string, TenantTableInfo>` with `restore:
RestoreKind` and, for the files table, `pageRows`. It is the manifest part 12 planned (design part
12, 2.31, T12I adds `person` to the same entries). The tables are read from the catalog at run
time: schema `tenant`, `relkind in ('r','p')`, `not relispartition` (T02B splits `records` into
parts; a part is never a table of its own here). `packages/db/test/tenant-tables.test.ts` fails, in
every tenant database of the `test` and `split` targets, for a table without an entry and for an
entry without a table. The kinds:

| Kind | What the run does | Tables today |
| --- | --- | --- |
| `restore` | the tenant's rows are replaced by the snapshot's | `records`, `rt_sample`, `record_versions`, `record_links`, `record_unique_fields`, `record_unique_keys`, `record_index`, `record_index_fields`, `search_index`, `config_versions`, `config_state`, `config_draft_entries`, `config_object_revs`, `files`, `file_objects`, `notifications`, `notification_defaults`, `notification_prefs`, `notification_users`, `org_units`, `org_unit_closure`, `user_org_units`, `user_groups`, `user_group_members`, `user_roles` |
| `keep` | never rewound: live rows stay as they are | `audit_log`, `outbox`, `jobs_done`, `command_log`, `staff_access`, `email_messages`, `email_suppressions`, `email_senders`, `email_settings`, `integration_connections`, `connector_calls`, `push_subscriptions`, `device_settings` |
| `counter` | rows of the snapshot loaded, then every column named merged to the larger of live and snapshot | `record_counters` (`next_value`) |
| `guard` | as `restore`, but the run is refused (`changed_since:<table>`) when the tenant's live rows differ from the snapshot's | none today; posted documents, journal entries and issued numbers of parts 15 to 18 |
| `transient` | not copied, not kept: the run's own working rows | `restore_stage` |

How a later track picks the kind (written into `docs/HOWTO.md`): the tenant's business data, its
configuration and what is derived from them: `restore` (derived rows are copied, not rebuilt: they
match the restored records at `at`, and a rebuild would take longer than the copy). Records of what
was done outside the database (sent mail, outside calls), evidence (audit, staff access),
idempotency keys, credentials, tokens, device and push registrations, and security settings (a
restore must never weaken them: `device_settings` is a privacy switch): `keep`. Legally fixed
documents: `guard`. Sequences of issued numbers: `counter`.

Rows outside schema `tenant` that name a tenant are classified too, in
`packages/server-admin/src/restore/outside.ts` (`RESTORE_OUTSIDE`): every table of the platform
database (`platform`, `auth`, `staff`) and of the tenant database outside `tenant` (`jobs`,
`meta`, the queue's schema) with a column `tenant_id`, `organization_id` or `reference_id`, or
`platform.tenants` itself, maps to `keep`, `auth_restore` (2.7), `sessions_end` (2.7) or
`pointers` (2.6), with a reason. `packages/server-admin/test/restore/outside.test.ts` fails for an
unlisted table. TINB's `platform.inbox_routes`, T11F's `platform.tenant_operations` and the like
are added by whichever track merges second.

**2.5 The database refuses what the code must never do.** The three owner functions (3.2) check,
whatever the caller passes: the table is a table of schema `tenant` from the catalog; it is not one
of the never-rewound tables, written into the functions (`audit_log`, any name starting with
`audit_`, `outbox`, any name starting with `outbox_`, `jobs_done`, `staff_access`,
`restore_stage`); every staged row's `tenant_id` equals the tenant of the call; the tenant is set
in `app.tenant_id` for the transaction, so the forced row-level policy also refuses any row of
another tenant. A bug in the engine can therefore at worst restore the wrong rows of the same
tenant, never touch another tenant or wipe the audit log.

**2.6 The outbox and the queue.** The outbox is `keep`: an event that was sent live after `at` (a
mail, a webhook) is marked done live and is not sent again. In the swap, events of the tenant that
are not processed and were written after `at` are set aside: `processed_at = now()`, except staff
jobs (`job.staff.*`: the restore's own job among them). They belong to the undone time: an
invoice mail for an invoice that no longer exists must not go. Their count by topic and up to
10,000 ids go into the run's report. Events written before `at` and still pending stay and run.
After the swap the engine calls `rebuildPointers({ tenantId, role: 'client' })` and `{ role:
'admin' }` of `@erp/jobs` (the code of `pnpm jobs:rebuild --tenant`): this is ROADMAP S2's
"rebuilding the queue from the outbox after a restore", for one tenant. Pointers already in
`jobs.due` and queue jobs already sent are left: a pointer is a hint and a job finds its event
processed (tenancy §5.5). `jobs.failures` rows stay (evidence).

**2.7 Sign-in rows: narrowed, never widened.** The owner asked for the tenant's sign-in rows to be
replaced. A plain replacement would give back access that was taken away after `at` (a dismissed
employee, a lowered role). Choice: membership follows the snapshot only where that narrows access.
In one platform transaction (`packages/server-admin/src/auth/tenant-restore.ts`, the only folder
that may name `auth` tables besides the existing ones):
- members added after `at` (live, not in the snapshot) are removed;
- a member whose role is lower in the snapshot gets the snapshot's role;
- members removed after `at`, and members whose live role is lower than in the snapshot, keep the
  live state, unless the run was started with `restoreRemovedAccess: true` (then the snapshot's
  membership is taken as it is);
- never re-added in any case: a user whose account no longer exists, and every user an excluded-
  users provider names (2.10: erased persons);
- invitations of the tenant created after `at` are deleted (their links stop working); older ones
  stay as they are live;
- every session of the tenant (`tenant_id` or `active_organization_id`) is deleted: everyone signs
  in again. A new session also has a new device key, so every device copy of the tenant is wiped at
  its next start (`docs/RUNBOOK.md`, "Device copies");
- kept live: `auth.organization` (its Stripe customer), `auth.subscription`, `auth.user`,
  `auth.account`, `auth.verification`.
The check phase refuses `no_owner_after` when the result would leave the tenant without a member
of role `owner`. The tenant's own role tables (`user_roles`, groups, units) are `restore` with the
data; the dry run lists the user ids whose rows there change (`access.tenantRolesChanged`) and
`tenantRestore.start` refuses `access_review_required` unless `confirmAccessChanges: true` when that
list is not empty. The restored configuration brings its role definitions back too, so the dry run
also lists the roles that come back otherwise than they are now (`access.roleDefinitionsChanged`,
with the API keys, portal users and webhook endpoints bound to each, which stay live), under the same confirmation. The tenant swap commits before this platform transaction (two databases, no
common transaction; tenancy forbids SQL across them); if it fails the run stays in phase `auth`
and is resumed, which is repeatable.

**2.8 Platform rows are not restored.** `platform.tenants` (name, subdomain, status, plan,
branding, database), `tenant_domains` (DNS and certificates are outside facts), `tenant_billing`,
`auth.subscription` and the organization's Stripe ids (Stripe is the truth for money),
`tenant_overrides` (staff decisions with their own audit), `usage_daily` (the meter bills; it only
moves forward), `signups`, `funnel_events`, `handoffs`, `email_domains`, `email_sends`,
`email_tenant_state`, `service_credits`, `staff_audit`: all stay live. Reason: they record the
outside world or the platform's own decisions, which a tenant's moment does not change; rewinding
them would make billing, domains and evidence lie. The tenant's look comes back anyway: the
published theme and the logo file are tenant rows (`config_*`, `files`, `file_objects`).

**2.9 Files in object storage.** `tenant.files` holds small files with their bytes (logos before
T03's move): restored with the rows. `tenant.file_objects` rows are restored; the bytes in the
bucket (`t/<tenant>/<file>`) are not versioned and are not touched. The counting phase checks
every restored row that is not deleted with `objectStore().stat`: a file removed after `at` whose
bytes the sweep already deleted is reported (`objects.missing`, count and up to 1,000 ids); the
record shows the file as missing. Files uploaded after `at` lose their row; their bytes stay under
the tenant's prefix (`objects.newerKept`, ids in the report), so a second restore to just before
the run can bring them back, and they go with the tenant's deletion (`removeTenant`). Rejected:
deleting them at once (the restore could not be undone); turning on bucket versioning (an
account setting of T03's bucket, later; noted in 11).

**2.10 An erased person never comes back.** Part 12 (T12I) erases a record's personal fields and a
member's rows, writes `tenant.erasures` and `tenant.erased_users`, and redacts history and audit.
A snapshot taken before the erasure still holds the values. The rule:
1. T12I's tables (`erasures`, `erased_users`, `audit_redactions`, `audit_chain`, `person_exports`)
   are `keep`.
2. Replay hooks (`registerRestoreReplay({ name, run(tx, ctx) })`, `packages/server-admin/src/
   restore/replay.ts`) run inside the swap transaction, after the rows are loaded, before the
   commit; a throw rolls the whole swap back. T12I registers `privacy.erasures`, which for every
   live erasure re-clears the erased fields of the record in `records`, `record_versions`,
   `search_index` and `record_index`, deletes the `person` rows of every erased member, and marks
   the file rows of erased attachments deleted.
3. `REPLAY_REQUIRED` maps a table to the hook it needs: `{ erasures: 'privacy.erasures' }`. The
   check phase refuses `replay_missing:privacy.erasures` when the live tenant database has the
   table and no hook of that name is registered. So the rule holds the day T12I merges, whatever
   the order.
4. Excluded-users providers (`registerRestoreExcludedUsers`) name users the auth phase never
   re-adds; T12I registers one that reads `erased_users`.
5. The snapshot itself is deleted at the end of the run (and within 24 hours by `sweep`); a branch
   is never kept as a copy (the same reason as part 30, 2.25).

**2.11 Schema changes between `at` and now.** Migrations are additive, so the snapshot's tables
have a subset of today's columns: the stage records the snapshot's column list and the swap inserts
those columns; newer columns take their defaults. A table created after `at` has no rows in the
snapshot: the tenant's live rows there are removed. An online step (`meta.online_steps`) that is
`done` live but not in the snapshot, in either database, refuses the run (`online_step_since:<id>`):
its conversion would be missing from the restored rows. The dry run lists both.

**2.12 Runs, guards, one at a time.** One open run per tenant (a partial unique index); a run is
claimed with a lease (60 seconds, renewed per page), so the staff job and the command never work
on the same run at once. Guards (`registerRestoreGuard(name, check)`) refuse a run at the check
phase; TRST1 ships `online_steps`, `no_owner_after`, `replay_missing` and `changed_since`; T11F adds
"an open deletion or export". The restore point must be in the past by at least one minute, not
before the tenant's `created_at`, and not before `window()`.

**2.13 The feature key and the permission.** Every staff procedure carries `admin.core` (the staff
contract's rule). The new tenant feature key `tenant_restore` starts off: no plan has it. The
procedures, the job and the command refuse a tenant on which it is not on (`FORBIDDEN`, code
`feature_off`); staff switch it on for that one tenant with the existing `overrides.set` (audited),
so a restore takes two deliberate steps. The new staff permission `tenants.restore` is held by the
`owner` role only (the owner holds every permission by definition; `support` does not get it).

**2.14 Where it runs.** The API procedures only write the run row, the tenant's audit entry and the
staff job (fast, within the admin API's 5 seconds). The job `staff.tenant_restore.run` (queue
`staff`, feature `tenant_restore`) works up to 20 seconds per call and answers `again` until the
run ends. The swap runs within the worker's 30-second transaction limit (5 seconds when the admin
cron route drains the queue). If the swap times out it is rolled back, the run waits in state
`needs_command`, and staff run `pnpm tenant:restore resume --run <id>`, which sets no transaction
limit for its own process (as `pnpm jobs:rebuild`). Rejected: a separate long-running service (not
merged; part 2's worker is the place).

## 3. Data

### 3.1 Platform migration `3800_tenant_restore_runs.sql`

```
create table platform.tenant_restore_runs (
  id uuid primary key,                                    -- newId()
  tenant_id uuid not null references platform.tenants (id),
  at timestamptz not null,                                -- the restore point, UTC
  dry_run boolean not null,
  preview_id uuid references platform.tenant_restore_runs (id),  -- a real run's dry run
  reason text not null,
  options jsonb not null default '{}',   -- { restoreRemovedAccess, confirmAccessChanges }
  requested_by uuid not null,            -- staff user id
  via text not null,
  state text not null default 'requested',
  phase_cursor jsonb not null default '{}',  -- { table, after: [pk values], seq }
  source_kind text,                          -- none | fake | neon
  source_ref jsonb not null default '{}',    -- host ids only: never a URL or a password
  report jsonb not null default '{}',        -- counts and ids only (3.3)
  error_code text,
  lease_owner uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  swapped_at timestamptz,
  finished_at timestamptz,
  constraint tenant_restore_runs_via_check check (via in ('api', 'command')),
  constraint tenant_restore_runs_state_check check (state in ('requested', 'snapshot', 'checking',
    'counting', 'staging', 'swapping', 'auth', 'finishing', 'needs_command', 'done', 'failed',
    'cancelled')),
  constraint tenant_restore_runs_reason_check check (length(reason) between 3 and 500),
  constraint tenant_restore_runs_preview_check check (dry_run or preview_id is not null)
);
create unique index tenant_restore_runs_open_idx on platform.tenant_restore_runs (tenant_id)
  where state not in ('done', 'failed', 'cancelled');
create index tenant_restore_runs_tenant_idx on platform.tenant_restore_runs (tenant_id, created_at desc);
grant select, insert, update on platform.tenant_restore_runs to erp_admin;
```

Nothing for `erp_client`. Rows are deleted only with their tenant (`deleteTenant`).

### 3.2 Tenant migration `3810_restore_stage.sql`

```
create table tenant.restore_stage (
  tenant_id uuid not null,
  run_id uuid not null,
  table_name text not null,
  seq integer not null,
  columns text[] not null,     -- the snapshot's columns of that table, in order
  rows jsonb not null,         -- a JSON array of at most 500 rows (to_jsonb of each row)
  created_at timestamptz not null default now(),
  primary key (tenant_id, run_id, table_name, seq)
);
select tenant_fn.protect('tenant.restore_stage');
revoke all on tenant.restore_stage from erp_client, erp_admin;
```

Three functions, each `security definer`, owner `erp_migrator`, `set search_path = pg_catalog,
pg_temp`, every name in the body qualified, `execute` for `erp_admin` only, the tenant set for the
transaction and the earlier value put back (as `purge_tenant`), errors `P0001` with the code as the
whole message:

- `tenant_fn.restore_stage_put(p_tenant_id uuid, p_run_id uuid, p_table text, p_seq integer,
  p_columns text[], p_rows jsonb) returns integer`: checks the table (2.5) and every row's
  `tenant_id` (`wrong_tenant`), refuses a column not in the live table (`invalid_column`), upserts
  the page (a repeated page replaces itself), returns the row count.
- `tenant_fn.restore_stage_clear(p_tenant_id uuid, p_run_id uuid) returns integer`: deletes the
  run's pages.
- `tenant_fn.restore_swap(p_tenant_id uuid, p_run_id uuid, p_replace text[], p_merge_max jsonb)
  returns jsonb`: for each table of `p_replace` (checked as 2.5): deletes the tenant's rows, then
  inserts the staged rows of that table with `insert into tenant.%I (<staged columns, minus
  generated columns>) select <same> from jsonb_populate_recordset(null::tenant.%I, <page>)`,
  refusing a row of another tenant; for each `{ table: [columns] }` of `p_merge_max`: inserts the
  staged rows and on a key conflict sets each named column to the greater value; then deletes the
  run's pages; returns `{ "<table>": { "deleted": n, "inserted": n } }`. No foreign keys join
  tenant tables today; the function still tries tables in repeated passes on
  `foreign_key_violation` as `purge_tenant` does, so a later key does not break it.

The rows travel as `jsonb` from `to_jsonb` on the snapshot to `jsonb_populate_recordset` live,
never parsed in JavaScript: big integers, numerics, times with microseconds, `bytea` (as `\x` hex)
and JSON columns keep their exact value. The test of 9 proves it with a row of every column type.

### 3.3 The run's report

Counts and ids only, never a value of a record (decision 006):
`tables: { <name>: { kind, live, snapshot, removed, added, kept, absentAtPoint? } }` (rows by
primary key: only live, only in the snapshot, in both), `records: { <type id>: { live, snapshot,
removed, added } }`, `keepLive: { <name>: live }`, `outbox: { setAside, byTopic, ids }`,
`access: { membersRemoved, membersNotRestored, membersGone, rolesLowered, rolesKeptLive, invitationsRemoved,
sessionsEnded, tenantRolesChanged }` (user ids) and `access.roleDefinitionsChanged:
[{ roleId, apiKeys, portalUsers, webhookEndpoints }]` (role ids and counts), `objects: { missing, missingIds, newerKept,
newerIds }`, `schema: { migrationsSince, onlineStepsSince }`, `swap: { ms, tables }`, `undoAt`
(the second before the swap: a second run to that moment undoes this one, while the host's window
lasts), `durations` per phase.

### 3.4 Existing data

Nothing is converted and no online step is needed. Existing tenants have no runs; the feature is
off for all.

## 4. Server and API

### 4.1 Staff API (`packages/api-contract-admin`, handlers in `packages/server-admin/src/procedures/tenant-restore.ts`)

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `tenantRestore.preview` | `tenants.restore` | `{ tenantId, at: string (ISO 8601 with Z or an offset), reason: string }` | `{ runId }` |
| `tenantRestore.start` | `tenants.restore` | `{ previewRunId, confirmSubdomain, restoreRemovedAccess?: boolean, confirmAccessChanges?: boolean }` | `{ runId }` |
| `tenantRestore.cancel` | `tenants.restore` | `{ runId }` | `{ state }` |
| `tenantRestore.get` | `tenants.read` | `{ runId }` | `{ id, tenantId, at, dryRun, previewId, state, reason, options, report, errorCode, requestedBy, via, createdAt, startedAt, swappedAt, finishedAt }` |
| `tenantRestore.list` | `tenants.read` | `{ tenantId?, cursor?, limit? (≤ 100) }` | `{ rows: [{ id, tenantId, at, dryRun, state, createdAt, finishedAt }], nextCursor }` |

Errors: `VALIDATION` with codes `invalid_id`, `invalid_time`, `at_in_future` (later than one minute
ago), `at_too_old` (before `window()` or before the tenant's `created_at`), `reason_length`,
`source_unavailable`, `preview_required` (not a finished dry run of that tenant),
`preview_expired` (finished more than 24 hours ago), `subdomain_mismatch`, `access_review_required`,
`not_cancellable` (phase `swapping` or later); `FORBIDDEN` `feature_off`; `CONFLICT` `run_open`,
`deletion_begun` (a deletion began to remove the tenant's data);
`NOT_FOUND`. `start` takes `at` and `reason` from its dry run, so the real run is exactly what was
previewed. `get` and `list` are added to `READ_ONLY_PROCEDURES`; the others are audited by the app
as every staff change. No procedure returns record data.

### 4.2 Engine (`packages/server-admin/src/restore/`)

`engine.ts`: `requestRun(input, actor)` (row, then the tenant change of 4.4, then, through the API,
the job event) and `advanceRun(runId, { budgetMs?, leaseOwner })`, which claims the lease and
moves through the phases: `snapshot` (`source.open`), `checking` (guards of 2.12, schema of 2.11,
tenant exists in the snapshot, else `tenant_absent_at`), `counting` (3.3, by a merge of the sorted
primary keys of live and snapshot, page by page; the object checks of 2.9), then for a dry run
`finishing`; for a real run `staging`, `swapping`, `auth`, `finishing` (pointers, `source.close`,
audit entries). `count.ts`, `stage.ts`, `swap.ts`, `source.ts`, `fake.ts`, `neon.ts`,
`outside.ts`, `replay.ts` (replay hooks, excluded-users providers, guards). A failure ends the run
`failed` with a code, closes the snapshot and clears the stage; a stage left by a dead run is
cleared by the next run of the tenant.

### 4.3 `@erp/db` additions

`packages/db/src/snapshot.ts`: `snapshotTenantDb(tenantId, override)` (read only, role `erp_admin`,
the tenant set as `getTenantDb` does, its own pool of at most 2 connections, the database of the
tenant's `database_id` with `{ host?, database? }` applied), `snapshotPlatformDb(override)` (read
only), `closeSnapshot(override)`. Part 11's planned `snapshotTenantDb(tenantId, url)` (Q11.73) takes
this shape instead (11). `packages/db/src/restore.ts`: `restoreStagePut`, `restoreStageClear` (a
single owner-function call on the tenant's pool, as `purgeTenantData`), and `RESTORE_SWAP_SQL` used
inside the swap's `commitChange`. `packages/db/src/tenant-tables.ts` (2.4). The fake source's
SQL work (`openFakeSnapshot`, `dropFakeSnapshot`, `listFakeCaptures`: `create database … template`,
`drop database … with (force)`, `pg_database` names, as the local superuser of `testing.ts`) in
`packages/db/src/snapshot-fake.ts`, refused outside local targets; the capture itself (`pg_dump`)
in `tools/tenant-restore/capture.ts`.

### 4.4 The tenant's audit log, the staff audit log, events

In the tenant, through `commitChange` with the admin role and the staff member as actor:
`tenant.restore.requested` at the request (detail `{ runId, at, dryRun }`; the reason stays in the
staff log), `tenant.restore.previewed` at the end of a dry run (totals), `tenant.restore.applied`
(the swap itself: per-table counts, set-aside events, undo point), `tenant.restore.failed` or
`tenant.restore.cancelled` (code). Each writes an event of the same topic; none has a handler, so
the queue settles them (tenancy §5.5 d). The request through the API also writes the job event
`job.staff.tenant_restore.run` (`{ runId }`). In the staff log: the procedure's row (app), and at
the end `tenantRestore.finished` (`staffAudit`, `staff_id` = the requester, detail state, dry run,
totals); the command writes the request row itself (`tenantRestore.preview` or `.start`, detail
`via: command`).

### 4.5 Command

`pnpm tenant:restore` (`tools/tenant-restore/cli.ts`): `preview --tenant <id> --at <ISO>
--reason <text> --staff <email>`, `start --preview <run id> --confirm <subdomain> [--restore-
removed-access] [--confirm-access-changes] --staff <email>`, `resume --run <id>`, `cancel --run
<id>`, `status --run <id>`, `list [--tenant <id>]`, `sweep`, `capture --target <t>` (fake only).
It runs as the admin role with `TENANT_TX_LIMIT_MS=0` for its own process, checks that the staff
member exists, is active and holds `tenants.restore`, and runs `advanceRun` to the end in-process
(no job), printing one line per phase and a last line `tenant:restore <run id>: <state> …`.

### 4.6 Changed existing code

`deleteTenant` (`delete.ts`): `tenants.delete` refuses `CONFLICT` `restore_open` while a run is
open; the platform transaction deletes the tenant's run rows. `exportTenant` (`export.ts`): the
catalog walk skips `TRANSIENT_TABLES` (`restore_stage`; the admin role cannot read it). The staff
role `owner` holds `tenants.restore` (roles.ts, `STAFF_PERMISSIONS`). `FEATURES` gets
`tenant_restore`. `.env.example`: `RESTORE_SOURCE`, `NEON_PROJECT_ID`, `NEON_API_URL` (and
`NEON_API_KEY` if part 11 has not added it).

## 5. Isolation, sign-in and permissions

What changes: three owner functions that write tenant tables and one platform table; a staff
procedure family that can replace a whole tenant and narrow its memberships; a staff job; reads of
a copy of every tenant's data (the snapshot) with the admin credential.

Cases for the isolation suite (K1):
- `restore_stage_put`, `restore_swap` called for tenant A with a row of tenant B: `wrong_tenant`,
  nothing written; with `audit_log`, `outbox`, `jobs_done`, `staff_access`, `restore_stage`, a name
  outside schema `tenant` or a quoted trick name: `invalid_table`; as `erp_client`: `42501`.
- `restore_swap` for A leaves every row of B unchanged (primary key, `xmin`, `md5(row::text)`).
- `snapshotTenantDb(A)` reads no row of B (the policy applies on the snapshot too).
- The job `staff.tenant_restore.run` (rule 4 of the chain: its case `tenant job
  staff.tenant_restore.run`): runs only the run of its own tenant; a payload naming a run of
  another tenant ends `failed` `wrong_tenant` without reading.
- The auth phase for A deletes no member, invitation or session of B, also for a user who belongs
  to both.
- The table `restore_stage`: covered as every tenant table (row factory, policy, no client grant).

Permission matrix (K2): `tenantRestore.preview`, `.start`, `.cancel` for `owner` only; `.get`,
`.list` for every role with `tenants.read`; a tenant session reaches none of them.

The independent reviewer (Opus at `high`, an agent that did not see the work; listed for the later
Fable pass) examines: that no statement of the engine can touch a row of another tenant (the
functions' checks, the tenant set, the policy, the auth phase's `where` clauses); that the
never-rewound tables cannot be emptied; that the snapshot credential and URL never reach a log,
the run row or an answer; that access is only narrowed unless the options say otherwise, and erased
users and deleted accounts never come back; the permission and feature checks on every path (API,
job, command); that every run leaves its tenant and staff audit rows, also when it fails.

## 6. Frozen contract clauses changed

`docs/contracts/tenancy.md`:
- §1.4, added to the list of narrower tables: "no privilege on `restore_stage`" (its rows are
  copies of record data with hidden fields; only the owner functions reach them).
- §1.7: "`EXECUTE` on every `platform_api` function and on `tenant_fn.purge_tenant`" becomes "…
  on `tenant_fn.purge_tenant`, `tenant_fn.restore_stage_put`, `tenant_fn.restore_stage_clear` and
  `tenant_fn.restore_swap`"; "`tenant` as `erp_client`" stays true (neither role holds anything on
  `restore_stage`).
- §2.5, added sentence: "`tenant_fn.restore_stage_put`, `restore_stage_clear` and `restore_swap`
  (part 38) stage and replace the rows of one tenant from a snapshot; they refuse a table outside
  schema `tenant`, the tables `audit_log`, `audit_*`, `outbox`, `outbox_*`, `jobs_done`,
  `staff_access` and `restore_stage`, and a row of another tenant; `EXECUTE` for `erp_admin` only."
A frozen test that fails only because of these grants (for example a list of `tenant_fn`
functions) is changed under its own record line. Each change: a record line in `docs/DECISIONS.md`
and the independent review (`node tools/checks/frozen.mjs --reviewed`).

## 7. What people notice

Nothing until staff restore a tenant. Then that tenant's people are signed out; after signing in
again they see the workspace as it was at the restore point: work done since is gone (the audit log
still shows it), people added since no longer have access, mails and webhooks already sent are not
sent again and those that were waiting are not sent. Other tenants notice nothing: no lock on their
rows, no pause; the swap is one transaction on the restored tenant's rows only. A staff screen
waits for the mockups (spec, "Screens for later").

## 8. Stand-ins and owner work

The build uses the fake source only. The Neon adapter is built and tested with recorded answers;
its live check (`packages/server-admin/test/live/restore-neon.live.test.ts`, run only with
`NEON_API_KEY`) is done at go-live by Claude with the stored key (`docs/ACCOUNTS.md`), not by the
owner: `docs/HUMAN_TODO.md` item 12.TRST1-1. The history window is the Neon plan's (item 2.2 already
asks the owner's yes for the Scale plan); on a short window a restore further back is refused
`at_too_old`.

## 9. Tests and measurements

- `packages/db/test/tenant-tables.test.ts` and `packages/server-admin/test/restore/outside.test.ts`:
  coverage (KR3).
- `packages/db/test/restore/functions.test.ts`: the owner functions' refusals and the exact
  round-trip of every column type.
- `packages/server-admin/test/restore/*.test.ts`: phases, resume after a stop at every phase, dry
  run changes nothing, outbox set-aside, counters, access narrowing, guards, replay hook inside the
  transaction, Neon adapter with recorded answers, procedures and permissions.
- `packages/server-admin/test/restore/other-tenants.test.ts`: two tenants on the `test` and the
  `split` targets; capture; changes to both; a real run for A; every row of every schema of both
  databases that is not A's is unchanged (primary key, `xmin`, `md5(row::text)`), the only new rows
  not A's are the staff audit rows and the run row (KR1); A's `restore` tables equal the snapshot
  (KR2).
- `pnpm rehearse:tenant-restore [--log] [--gate]` (`tools/rehearse/tenant-restore.ts`, target
  `rehearsal`, rebuilt each run like `rehearse:upgrade`; never at the same time): seeds `acme` with
  20,000 records, files, members and `globex`, captures, changes both, previews, runs, checks KR1
  and KR2, times the run and the swap (KR4); `--log` writes a row to `docs/KPI_LOG.md`.
- K1, K2, K4 (a migration is added), K3 and K5 to K7 not worse; the browser suite unchanged (no
  new browser test).

## 10. Interfaces other parts rely on

- `TENANT_TABLES` and `RestoreKind` (`@erp/db`): every new tenant table names its kind.
- `RESTORE_OUTSIDE` (`@erp/server-admin` restore folder): every new table naming a tenant outside
  schema `tenant` names its treatment.
- `registerRestoreReplay`, `registerRestoreExcludedUsers`, `registerRestoreGuard`,
  `REPLAY_REQUIRED`.
- `RestoreSource` with `none`, `fake`, `neon`; `snapshotTenantDb(tenantId, { host?, database? })`,
  `snapshotPlatformDb`, `closeSnapshot`.
- `platform.tenant_restore_runs` and its open-run index (a deletion and a move must check it).
- Assumed about parts not built: T11F, TS6D and TS6E keep these names; T12I's tables are those of
  its design 3.2.

## 11. Corrections

- `autobuild/tracks.json`: new track `TRST1`, part 38, priority 2, needs `T00`, `T02A`, `T03`,
  `T12A` (all merged), steps estimate 13.
- T11F (spec Q11.73, Q11.81): `snapshotTenantDb` exists after TRST1 with an override object, not a
  URL; `branch.ts` reuses `RestoreSource` (`neon`) with a branch at "now" instead of writing its
  own Neon calls; its deletion `check` phase refuses while a restore run is open and its `platform`
  phase deletes the run rows; it registers a restore guard for its open operations; its export
  keeps skipping `TRANSIENT_TABLES`. `tools/neon-mock/server.mjs` stays T11F's.
- T12I (Q12.104): `packages/db/src/tenant-tables.ts` exists; T12I adds `person` and classifies its
  five tables `keep`; it registers the replay `privacy.erasures` and an excluded-users provider
  (2.10). Without them its tables make the restore refuse, which is the intended guard.
- TS6E (part 30, 2.25): its source step uses `RestoreSource` and the snapshot reads of this part;
  its names (`restores.*`, `platform.tenant_restores`) do not clash with these.
- TS6D (moving a tenant): copies `restore_stage` never; refuses while a restore run is open.
- Parts 15 to 18: posted documents, journal entries and issued numbers are `guard`; numbering
  counters (T14N) are `counter`.
- T06A (change feed): `change_log` is `keep`; the swap's event `tenant.restore.applied` must make
  open pages reload everything (the "many changes" answer).
- TINB and every running track that adds tenant tables: whichever merges second adds the entries
  the two coverage tests ask for.
- T03's bucket: versioning would let a restore bring bytes back; a later decision, not needed now.
