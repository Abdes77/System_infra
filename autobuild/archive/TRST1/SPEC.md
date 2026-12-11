# Spec of track TRST1: restore one tenant

Part 38 (new, OWNER line of 10 December 2026 in `docs/DECISIONS.md`): take one tenant back to a
past moment without touching any other tenant. The design is `docs/design/part-38.md`; it holds
the exact names (tables, columns, functions, procedures, files) and the wording of the frozen
clauses, and this spec points at its sections. Step ids `TRST1S01` to `TRST1S13`. Migrations:
platform `3800`, tenant `3810`; no online step. Requirement ids `Q38.1` to `Q38.20`. Priority 2:
needed before the first paying customer. Branch `claude/final-build-trst1`.

Words: the **restore point** (`at`, UTC), the **snapshot** (the databases as they were at `at`: a
Neon branch in production, a second local database in the build), a **run** (a row of
`platform.tenant_restore_runs`), a **dry run** (counts only), a **real run** (replaces the
tenant's rows), the **stage** (`tenant.restore_stage`), the **swap** (one transaction that
replaces the tenant's rows from the stage). Design section 2 explains each.

## Where the track starts

Needs only merged tracks: T00 (the checks: frozen-contract guard, `--gate`, `accept:run`), T02A
(job worker, staff jobs on queue `staff`, `again`, `rebuildPointers`, transaction limits), T03
(`tenant.file_objects`, `objectStore()` with `stat` and `removeTenant`), T12A (staff roles as data,
`STAFF_PERMISSIONS`, `owner` holds every permission).

What is there today, read before planning:
- `packages/server-admin/src/procedures/delete.ts` (`deleteTenant`), `export.ts` (`exportTenant`,
  `DERIVED_TABLES`, `catalogTables`), `auth/tenant-data.ts` (`exportAuthRows`, `deleteAuthRows`):
  the patterns this track follows (catalog walk, owner function, sign-in rows only in the auth
  folder, staff audit in the same transaction).
- `packages/db/src/tenant-db.ts` (`getTenantDb`, `purgeTenantData`, `tenantPool`, transaction
  limits), `env.ts` (URLs per role and database id; `localDbEnv`), `testing.ts`
  (`unsafeDbEnv('superuser')`), `migrations/tenant/0003_purge_tenant.sql` (the owner-function
  pattern), `migrate.ts` (`meta.schema_migrations`, `meta.online_steps`).
- `packages/jobs/src/rebuild.ts` (`rebuildPointers`), `enqueue.ts` (`jobEvent`), `registry.ts`
  (`defineJob`, `JobResult` `again`); `packages/server-admin/src/jobs/index.ts`.
- `packages/server-admin/src/audit.ts` (`staffAudit`, `READ_ONLY_PROCEDURES`),
  `procedures/overrides.ts` (`readOverrides`: a tenant's features with their source).
- `tools/jobs/rebuild.ts` (a command that sets `TENANT_TX_LIMIT_MS=0` for itself),
  `tools/rehearse/restore.mjs` and `tools/backup/pg.mjs` (how a local database is copied with
  `pg_dump` and `pg_restore`), `tools/rehearse/upgrade.mjs` (the `rehearsal` target).
- Checks that bind this track: `db-access` (no URL or driver outside `packages/db`),
  `auth-imports` (auth tables only in the auth folders), `egress-only` (the Neon file needs an
  entry in `tools/checks/egress-allow.json`), `staff-jobs`, `feature-keys`.
- Tracks running at the same time add tenant tables (T02B, T07C, T08E, T10A, T12C, TINB): whichever
  merges second adds the entries the coverage tests of Q38.2 ask for.

## Requirements

- **Q38.1 Data.** `packages/db/migrations/platform/3800_tenant_restore_runs.sql` and
  `packages/db/migrations/tenant/3810_restore_stage.sql` exactly as design 3.1 and 3.2: the run
  table with its open-run index; `tenant.restore_stage` protected and without any privilege for
  `erp_client` or `erp_admin`; `tenant_fn.restore_stage_put`, `restore_stage_clear`,
  `restore_swap` (security definer, owner `erp_migrator`, `search_path = pg_catalog, pg_temp`,
  `EXECUTE` for `erp_admin` only). Row factory for `restore_stage` in
  `packages/db/test/tenant-rows.ts`. `pnpm db:migrate` twice; migration check passes.
- **Q38.2 Every table classified.** `packages/db/src/tenant-tables.ts` exports `TENANT_TABLES` and
  `RestoreKind` (`restore`, `keep`, `counter` with its columns, `guard`, `transient`) with the
  classification of design 2.4, and `TRANSIENT_TABLES`. `packages/db/test/tenant-tables.test.ts`
  fails, in every tenant database of the `test` and `split` targets, for a table of schema `tenant`
  (`relkind in ('r','p')`, not a partition) without an entry, and for an entry without a table.
  `packages/server-admin/src/restore/outside.ts` exports `RESTORE_OUTSIDE`;
  `packages/server-admin/test/restore/outside.test.ts` fails for a table outside schema `tenant`
  (both databases) with a column `tenant_id`, `organization_id` or `reference_id`, or
  `platform.tenants`, that is not listed, and for a listed table that does not exist.
- **Q38.3 The database refuses.** The three functions refuse (`P0001`): a table outside schema
  `tenant` or not in the catalog, a quoted trick name, the never-rewound tables of design 2.5
  (`invalid_table`); a row whose `tenant_id` is not the call's (`wrong_tenant`); a column the live
  table does not have (`invalid_column`). As `erp_client`: `42501`. A staged and swapped row of
  every column type in use (uuid, text, jsonb, arrays, bigint, numeric, timestamptz with
  microseconds, bytea, boolean, smallint, date) reads back equal (`md5(row::text)`).
- **Q38.4 Snapshot reads.** `@erp/db` exports `snapshotTenantDb(tenantId, override)`,
  `snapshotPlatformDb(override)`, `closeSnapshot(override)` (design 4.3): read only, admin role,
  the tenant set, at most 2 connections, the URL composed inside `packages/db` from the configured
  admin URL with `{ host?, database? }`; no URL leaves the package; a read of tenant A on the
  snapshot returns no row of tenant B.
- **Q38.5 Restore sources.** `RestoreSource` with `none`, `fake` and `neon` (design 2.3), chosen by
  `RESTORE_SOURCE`. The fake: captures by `pg_dump`/`pg_restore` as the local superuser in
  `tools/tenant-restore/capture.ts` (`captureFakeSnapshot`; tools, because `egress-only` refuses a
  process module in `packages/*/src`), `open` picks the latest capture at or before `at` per
  database and copies it with `create database … template`, `close` drops it, refused in
  production or for a URL not on `localhost`; that SQL work in `packages/db/src/snapshot-fake.ts`. The Neon adapter (`packages/server-admin/src/restore/
  neon.ts`, one egress-allow entry with its reason): create branch at `parent_timestamp` with a
  read-only endpoint, wait until ready, delete, `window()` from the project's history retention,
  `sweep` of `erp-restore-*` branches older than 24 hours; tested with recorded answers through an
  injected fetch; the live test `packages/server-admin/test/live/restore-neon.live.test.ts` is
  skipped without `NEON_API_KEY`. The Neon calls are written from memory: the builder checks Neon's
  API documentation if it can be reached, otherwise keeps the adapter and the go-live line of
  `docs/HUMAN_TODO.md` (12.TRST1-1). No hosted call in the build.
- **Q38.6 Run, lease, phases.** `requestRun` and `advanceRun` (design 4.2): one open run per
  tenant (`CONFLICT` `run_open`), a 60-second lease renewed per page, the phases in order, each
  resumable after a stop at any point (a test stops the engine at every phase and resumes it, and
  the result equals an uninterrupted run). A failure ends `failed` with a code, closes the
  snapshot, clears the stage.
- **Q38.7 Checks and guards.** `at` at least one minute in the past, not before the tenant's
  `created_at`, not before `window()`; the tenant exists in the snapshot (`tenant_absent_at`); no
  online step done live and not in the snapshot (`online_step_since:<id>`); `guard` tables
  unchanged (`changed_since:<table>`); `REPLAY_REQUIRED` satisfied (`replay_missing:<name>`); an
  owner left after the auth phase (`no_owner_after`). `registerRestoreGuard` lets later tracks add
  guards. Each refusal is tested.
- **Q38.8 Dry run.** A dry run fills the report of design 3.3 (counts per table by primary key,
  records per type, keep-live counts, events to set aside, access changes, object checks, schema
  differences) and changes nothing live: every table of both databases is unchanged except the run
  row, the tenant's audit entries of 4.4 and their events, and the staff audit rows.
- **Q38.9 Stage and swap.** The stage copies the snapshot's rows of every `restore`, `guard` and
  `counter` table in pages (500 rows; `pageRows` where the manifest says, `files` 20), never
  parsing rows in JavaScript; the swap is one `commitChange` in the tenant (admin role, the
  requesting staff member as actor, action `tenant.restore.applied`) that calls
  `tenant_fn.restore_swap`, merges `counter` columns to the greater value, sets aside the tenant's
  unprocessed events written after `at` except `job.staff.*` (design 2.6), runs the replay hooks,
  and writes the audit row and its event. A throw anywhere rolls all of it back. After the swap the
  tenant's `restore` tables equal the snapshot's (KR2).
- **Q38.10 Queue.** After the swap `rebuildPointers` runs for the tenant with the client and the
  admin role; the report holds the set-aside events by topic and up to 10,000 ids; a set-aside
  event is never delivered (a test with a pending mail event written after `at`); an event written
  before `at` and still pending is delivered.
- **Q38.11 Sign-in rows.** `packages/server-admin/src/auth/tenant-restore.ts` applies design 2.7 in
  one platform transaction: members added after `at` removed; roles lowered to the snapshot's;
  removed members and higher snapshot roles not restored unless `restoreRemovedAccess`; deleted
  accounts and excluded users never re-added; invitations created after `at` deleted; every session
  of the tenant deleted; organization, subscriptions, users, accounts and verification rows
  untouched. A user who also belongs to tenant B keeps that membership and those sessions.
- **Q38.12 Erasure rule.** `registerRestoreReplay`, `registerRestoreExcludedUsers`,
  `REPLAY_REQUIRED = { erasures: 'privacy.erasures' }` (design 2.10). Tests with a test-only
  registration prove: a replay hook runs inside the swap transaction and its throw leaves the
  tenant as it was; an excluded user is never re-added, also with `restoreRemovedAccess`; with a
  `REPLAY_REQUIRED` entry naming a table present live and no hook, the run is refused.
- **Q38.13 Files.** The counting phase checks every restored, not deleted `file_objects` row with
  `objectStore().stat` and reports missing objects; rows of files uploaded after `at` are listed as
  `newerKept`; no object is written or removed by a run.
- **Q38.14 Staff API and permission.** The five procedures of design 4.1 in
  `packages/api-contract-admin` and `packages/server-admin/src/procedures/tenant-restore.ts`, with
  their errors; `tenants.restore` added to `STAFF_PERMISSIONS` (held by `owner` only); `get` and
  `list` in `READ_ONLY_PROCEDURES`; feature key `tenant_restore` in `FEATURES` (starts off; no plan
  has it); every path (procedure, job, command) refuses a tenant on which it is off
  (`FORBIDDEN` `feature_off`); `start` takes `at` and `reason` from its dry run, refuses a dry run
  older than 24 hours, a wrong subdomain, and unconfirmed tenant role changes.
- **Q38.15 Job.** `staff.tenant_restore.run` (queue `staff`, feature `tenant_restore`, payload
  `{ runId }`) calls `advanceRun` with a 20-second budget and answers `again` until the run ends; a
  swap that hits the transaction limit is rolled back and leaves the run in `needs_command`; a
  payload naming a run of another tenant ends `failed` `wrong_tenant` without reading it.
- **Q38.16 Audit.** Every run, dry or real, finished, failed or cancelled, leaves the tenant audit
  entries and the staff audit rows of design 4.4; the tenant entries never carry the staff reason;
  no audit detail, report, log line or error carries a URL, a password or a record value.
- **Q38.17 Command.** `pnpm tenant:restore` with the sub-commands of design 4.5, run as the admin
  role with no transaction limit for its own process; it checks the staff member and permission
  and the feature, writes the staff audit request row with `via: command`, and runs the engine to
  the end in-process. Exit 0 on `done` (also for a dry run), 1 otherwise, last line
  `tenant:restore <run id>: <state> …`.
- **Q38.18 Existing code.** `tenants.delete` refuses `CONFLICT` `restore_open` while a run is open
  and deletes the tenant's run rows; `exportTenant` skips `TRANSIENT_TABLES`; `.env.example` gets
  `RESTORE_SOURCE`, `NEON_PROJECT_ID`, `NEON_API_URL` (and `NEON_API_KEY` if missing).
- **Q38.19 Other tenants untouched (KR1).** `packages/server-admin/test/restore/other-tenants.test.ts`
  on the `test` and `split` targets and `pnpm rehearse:tenant-restore --gate` prove: after a dry
  run and a real run for tenant A, every row that is not A's, in every schema of both databases
  (`tenant`, `jobs`, `meta`, the queue's schema, `platform`, `auth`, `staff`), has the same primary
  key, `xmin` and `md5(row::text)` as before; the only new rows not A's are the run rows and the
  staff audit rows of the run. Only the restore job is drained in these tests.
- **Q38.20 Documents.** Added sections or lines only: `docs/RUNBOOK.md` ("Restore one tenant to a
  past moment": preview, read the report, start, the command when the job cannot finish, undo by a
  second run to `undoAt`, what is and is not restored, the Neon window), `docs/ARCHITECTURE.md`
  (section 13: the restore; section 3: the two tables), `docs/HOWTO.md` ("Add a tenant table": its
  restore kind; "Add a table that names a tenant outside schema tenant": its `RESTORE_OUTSIDE`
  entry), `docs/THREAT_MODEL.md` (the restore's threats and their tests), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KR1 other tenants untouched | 0 rows of another tenant changed, added or removed, in every schema of both databases (`test` and `split` targets) | `pnpm test packages/server-admin/test/restore/other-tenants.test.ts`; `pnpm rehearse:tenant-restore --gate` |
| KR2 fidelity | 0 differences between the restored tenant's `restore` tables and the snapshot (`md5(row::text)` per primary key) | the same two commands |
| KR3 coverage | 100 % of tenant tables and of tables naming a tenant outside schema `tenant` classified | `pnpm test packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts` |
| KR4 time | rehearsal tenant of 20,000 records: real run at most 120 s locally, swap at most 10 s; recorded | `pnpm rehearse:tenant-restore --log` |
| K1 isolation leaks | 0; the new table, functions, job and procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 (a migration is added) | `pnpm kpi:k4 --gate` |
| K3, K5 to K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, no new browser test (`autobuild/CHAIN.md`, "Browser suite at its limit") | `pnpm test:e2e` |

## What changes for people using the app

Nothing until staff restore a tenant (the feature is off everywhere). Then that tenant's people
are signed out, and after signing in see their workspace as it was at the restore point; people
added since no longer have access; mails and webhooks already sent are not sent again and those
still waiting from after the restore point are not sent. Other tenants notice nothing.

## Frozen clauses changed

`docs/contracts/tenancy.md` §1.4 (no privilege on `restore_stage`), §1.7 (`EXECUTE` on the three
restore functions for `erp_admin`) and §2.5 (the three functions), with the wording of design
section 6. A frozen test that fails only because of these grants is changed under its own record
line. Each change has a record line in `docs/DECISIONS.md` and an independent review.

## Out of scope

- A staff screen (below) and any tenant-facing screen; a tenant starting a restore.
- Restoring object-store bytes; bucket versioning.
- Restoring platform rows (domains, billing, overrides, usage, signups, email domains): design 2.8.
- The AWS nightly copy as a source (`nightly`): the interface takes it later.
- Side-by-side copies and copy-back of chosen records (TS6E), moving tenants (TS6D).
- T12I's replay hook and excluded-users provider (T12I registers them; this track ships the
  registry and the guard that refuses without them).
- Any hosted call: no Neon branch is made in the build.

## Decisions taken by default

- Stage then one swap transaction (design 2.2); the swap runs in the job within the worker's limit,
  else the command (`needs_command`).
- Access is only narrowed unless `restoreRemovedAccess` (design 2.7); tenant role changes need
  `confirmAccessChanges`.
- Derived rows (`record_index`, `record_index_fields`, `search_index`) are copied from the snapshot,
  not rebuilt.
- `command_log`, `device_settings`, `email_senders`, `email_settings`, `integration_connections`,
  `push_subscriptions` are `keep` (replays, security settings, credentials, outside registrations).
- Files uploaded after `at` keep their bytes in the bucket (listed in the report), so the restore can
  be undone by a second run to `undoAt`.
- The feature `tenant_restore` is checked per target tenant; staff switch it on with
  `overrides.set`.
- A dry run is valid for 24 hours; the real run takes its `at` and reason.
- The fake source's captures are named `erp_rstcap_<epoch ms>_<database tag>`; run copies
  `erp_rstrun_<12 hex>_<database tag>`; both are dropped by `pnpm tenant:restore sweep` and by the
  rehearsal at its end.

## Screens for later

Owner rule of 9 December 2026 (builder rule 16 of `autobuild/RULES.md`): no new UI until the
owner's mockups. The step report of TRST1S13 writes this row for the trunk's
`autobuild/UI_DEFERRED.md`.

| Step | What the screen must do | API procedures |
| --- | --- | --- |
| TRST1S07 (screen part) | Admin, tenant page, section "Restore to a past moment" (staff with `tenants.restore`): pick a time (UTC shown with the staff member's local time), a reason; start a preview; show the preview's report (rows per table that go, come back and stay; records per type; events set aside; access changes with user names from the tenant page's member list; missing files; refusals in plain words); start the real run with the typed subdomain and the two options; progress by phase; cancel before the swap; the list of past runs with their undo point. Components in `packages/blocks-staff`, text from the catalog, logical directions | `tenantRestore.preview`, `tenantRestore.start`, `tenantRestore.cancel`, `tenantRestore.get`, `tenantRestore.list`, `overrides.get`, `overrides.set` |

## Step outline

No design step (no open fork). Fable is not used (owner, 9 December 2026): the independent reviews
run on Opus at `high` by an agent that did not see the work, and each gets a line in the track's
`autobuild/FABLE_OWED.md`. No step builds on a review.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRST1S01 | Tables and owner functions | build | `3800`, `3810`, the three functions, the row factory; `@erp/db` `restoreStagePut`, `restoreStageClear`, `RESTORE_SWAP_SQL`; tenancy §1.4, §1.7, §2.5 with record lines; `packages/db/test/restore/functions.test.ts`. Proven by `pnpm db:migrate` (twice), `pnpm test packages/db/test/restore`, `pnpm test:contract`, `node tools/checks/frozen.mjs` | opus, high | opus, high, independent (isolation: owner functions that delete and insert tenant rows; Fable owed) | Q38.1, Q38.3 |
| TRST1S02 | Table manifest and coverage | build | `tenant-tables.ts`, `outside.ts`, both coverage tests on `test` and `split`. Proven by `pnpm test packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts` | opus, medium | opus, medium | Q38.2 |
| TRST1S03 | Snapshot reads and the fake source | build | `snapshot.ts`, `snapshot-fake.ts`, `tools/tenant-restore/capture.ts`, `RestoreSource`, `fake.ts`, `none`; tests (B invisible on a snapshot of A; capture and open by time; refused in production). Proven by `pnpm test packages/db/test/snapshot packages/server-admin/test/restore/source.test.ts` | opus, high | opus, high | Q38.4, Q38.5 (fake) |
| TRST1S04 | Neon source | build | `neon.ts`, the egress-allow entry, recorded answers, the skipped live test, `sweep`. Proven by `pnpm test packages/server-admin/test/restore/neon.test.ts`, `pnpm check` | opus, medium | opus, high (outside calls with the platform's key; no URL or key in logs) | Q38.5 (neon) |
| TRST1S05 | Engine: run, lease, checks, dry run | build | `engine.ts`, `count.ts`, guards, `requestRun`, report, tenant and staff audit entries for dry runs; tests (each refusal, dry run changes nothing, resume after a stop at each phase). Proven by `pnpm test packages/server-admin/test/restore/dry-run.test.ts packages/server-admin/test/restore/guards.test.ts` | opus, high | opus, high | Q38.6, Q38.7, Q38.8, Q38.13, Q38.16 (dry) |
| TRST1S06 | Engine: stage, swap, queue, replay | build | `stage.ts`, `swap.ts`, `replay.ts`, outbox set-aside, counters, `rebuildPointers`, the applied/failed/cancelled entries; tests (KR2 per table, throw in a hook rolls back, set-aside event never sent, earlier pending event sent, counter merge, swap timeout leaves `needs_command` and nothing changed). Proven by `pnpm test packages/server-admin/test/restore/swap.test.ts` | opus, high | opus, high, independent (isolation: the swap; Fable owed) | Q38.9, Q38.10, Q38.12, Q38.16 |
| TRST1S07 | Sign-in rows | build | `auth/tenant-restore.ts`, the access part of the report, `no_owner_after`, excluded users; tests (each rule of design 2.7, a user in A and B keeps B). Proven by `pnpm test packages/server-admin/test/restore/auth.test.ts` | opus, high | opus, high, independent (sign-in: memberships and sessions; Fable owed) | Q38.11, Q38.12 |
| TRST1S08 | Staff API, permission, feature, job | build | contract and handlers of the five procedures, `tenants.restore`, `tenant_restore`, the job, `READ_ONLY_PROCEDURES`, K2 rows, `tenants.delete` and `exportTenant` changes. Proven by `pnpm test packages/server-admin/test/restore/procedures.test.ts`, `pnpm kpi:k2 --gate`, `pnpm check` | opus, medium | opus, high, independent (permissions; Fable owed) | Q38.14, Q38.15, Q38.18 |
| TRST1S09 | Command | build | `tools/tenant-restore/cli.ts`, `pnpm tenant:restore`, its tests (argument errors, staff without the permission refused, feature off refused, exit codes). Proven by `pnpm test tools/tenant-restore` | sonnet, high | opus, medium | Q38.17 |
| TRST1S10 | Isolation hardening | harden | The K1 cases of design section 5, the job's case `tenant job staff.tenant_restore.run`. Proven by `pnpm kpi:k1 --gate` | opus, high | opus, high | Q38.3, Q38.15 |
| TRST1S11 | Integration and rehearsal | build | `other-tenants.test.ts` on `test` and `split` (through the admin app in process, draining only the restore job, and through the command), `tools/rehearse/tenant-restore.ts`, `pnpm rehearse:tenant-restore [--log] [--gate]`. Proven by `pnpm test packages/server-admin/test/restore/other-tenants.test.ts`, `pnpm rehearse:tenant-restore --gate --log` | opus, high | none | Q38.19, KR1, KR2, KR4 |
| TRST1S12 | Independent review of the track, then acceptance | review, accept | An Opus-high agent that saw none of the work reviews the whole diff against design section 5 (no row of another tenant touched; staff permission and feature on every path; audit on every outcome; no URL, key or record value leaked) and writes `autobuild/reports/TRST1S12.review.md`; Fable owed. Then `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`, the KR commands, `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` compared with the start | opus, high | (is the review) | all |
| TRST1S13 | Documents | docs | Q38.20; the `UI_DEFERRED.md` row and the `FABLE_OWED.md` lines in the report | sonnet, high | none | Q38.20 |

Order: S02 and S03 need S01; S04 needs S03; S05 needs S02 and S03; S06 needs S05; S07 needs S05;
S08 needs S06 and S07; S09 needs S08; S10 and S11 need S08 and S09; S12 needs S10 and S11; S13
needs S12. S04 may run beside S05 to S07.
