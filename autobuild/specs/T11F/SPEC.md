# Spec of track T11F: deletion, export, archive, retention

Work group S5 of `docs/plan/ROADMAP.md` (second half: tenant deletion in small batches,
automatic deletion of closed accounts, export from a temporary copy, moving months older than
13 to file storage), part 11 of `docs/plan/BUILD_ORDER.md`. The design is
`docs/design/part-11.md`: sections 2.9 to 2.17, 2.21, 3.6, 4.6, 5 (T11F), 6 (T11F), 8, 9, 10.
Requirement ids `Q11.70` to `Q11.99`; step ids `T11FS01` and so on; platform migration `1130`,
tenant migrations `1135` and `1136`; no online step. Branch `claude/final-build-t11f`.

The owner decided (`docs/REQUIREMENTS.md` section 9, B4): a closed account is deleted 30 days
after closing; the audit log is kept 7 years; record history for the life of the record;
deleted data leaves the last backup after about four months; tenants can lengthen these, not
shorten them; non-payment never deletes data.

Words: an **operation** is a row of `platform.tenant_operations` (a deletion or an export) run
in slices by the **lifecycle tick** (started every minute by the admin cron route and every 30
seconds by the staff worker), its position kept in `cursor`, claimed with a **lease**.
**Retained data** is what the rules keep after a deletion, stored under `retained/<tenant id>/` in
the **ops store**.

## Where the track starts

Tracks T03, T11A and T11D are merged, and with them T02A, T11B and T11C.

- Deletion today: `tenants.delete` (`packages/server-admin/src/procedures/delete.ts`) checks the
  tenant is closed and the typed subdomain, then `deleteTenant(tenantId, beforeCommit)` runs
  `purgeTenantData` (one call of `tenant_fn.purge_tenant`, one transaction for the whole tenant),
  removes the platform and sign-in rows and writes the staff audit row. T03 makes it call
  `objectStore()?.removeTenant(tenantId)` first; T06B, if merged, makes it cancel Stripe
  subscriptions. The audit log is deleted with everything else.
- Export today: `exportTenant` (`export.ts`) streams one `.tar.gz` from one read transaction on
  the live database (`format: 1`); `createAdminApp` answers `tenants.export` with that stream.
  T03 adds the bytes of file objects. T02A's transaction limit (5 s in the admin API, 30 s in a
  worker) stops a long read.
- Nothing deletes a closed tenant by itself; `platform.tenants.closed_at` is set when a tenant is
  closed (staff, or T06B's billing states).
- From T11A: `tenant.audit_log_v2` (monthly parts in `tenant_time`), `AUDIT_LOG_SOURCE`,
  `lifecycle.dated_tables`, `tenant_fn.dated_parts_status()`, `datedPartsStatus(databaseId)`.
- From T03: `objectStore()` (`t/<tenant id>/<file id>`, `removeTenant`), `tenant.file_objects`,
  the S3 client and its package `@aws-sdk/client-s3`.
- From T11D: `defineAlertRule`, `raiseAlert`, the alerts page.
- From T02A: the admin cron route, the staff worker, the transaction limits.
- The planner first compares section 10 of `docs/design/part-02.md`, `part-03.md` and
  `part-11.md` with the code and follows the code.

## Requirements

- **Q11.70 Platform tables.** `1130_lifecycle_ops.sql` creates `platform.tenant_operations`,
  `platform.tenant_retention`, `platform.retained_archives`, `platform.deletion_certificates`
  and `platform.archive_runs` as design 3.6.
- **Q11.71 Batch purge.** `1135_purge_batch.sql` creates `tenant_fn.purge_order()` and
  `tenant_fn.purge_tenant_batch(uuid, text, int)` (design 2.10): only tables of schema `tenant`
  from the catalog (`P0001` `invalid_table` otherwise), names quoted, the tenant set and restored,
  at most `p_limit` rows, foreign-key order. `@erp/db` exports `purgeOrder(databaseId)` and
  `purgeTenantBatch(tenantId, table, limit)`. `purge_tenant` is unchanged.
- **Q11.72 Archive drop.** `1136_dated_part_drop.sql` creates `tenant_fn.dated_part_drop(p_part,
  p_expected)` (design 2.16): only a part of a parent registered with retention `archive` whose
  upper bound is more than 13 months ago; exact per-tenant count comparison; on any difference
  `unexpected_rows`, the part attached and forced. `@erp/db` exports `dropArchivedPart`.
- **Q11.73 Branch reads.** `@erp/db` exports `snapshotTenantDb(tenantId, url)` (read only, role
  `erp_admin`, the tenant set as `getTenantDb` does, its own pool of at most 2 connections) and
  `closeSnapshot(url)`. `packages/db/src/logs.ts` adds `auditPartRows(tx, { lowerId, upperId,
  afterId, limit })`, reading `tenant.audit_log_v2` only, for archive runs.
- **Q11.74 Ops store and writer.** `opsStore()` (design 2.15) with S3 and the local folder
  stand-in, keys checked against the two shapes, signed links valid 15 minutes, the local route
  `/api/ops/local/:token` of the admin API (HMAC with `OPS_SIGNING_SECRET`, mounted only with the
  local store, refused in production); the resumable writer of design 2.14 (gzip members,
  multipart parts of at least 5 MiB, pending remainder, `checkpoint`, `finish` with size and
  SHA-256). A file written in ten slices by ten writer instances reads back as one gzip stream
  equal to the input.
- **Q11.75 Lifecycle tick.** `runLifecycleTick({ budgetMs, now })` is called by the admin cron
  route after the drain and by the staff worker every 30 seconds; it claims one due operation
  with a lease and runs a slice, and once an hour does the housekeeping of design 4.6; it starts
  nothing with less than 2 seconds left. A slice cut off by the end of a process is resumed by the
  next claim after the lease ends, from the last checkpoint, without writing anything twice.
- **Q11.76 Deletion operation.** The phases of design 4.6: `check`, `retain`, `objects`,
  `purge`, `platform`. `retain` writes every audit row of the tenant still in the database (both
  tables, through `AUDIT_LOG_SOURCE`) to one file per month under
  `retained/<tenant>/audit/<YYYY-MM>-deletion-<operation id>.jsonl.gz`, registered with
  `expires_at` = end of month + `audit_keep_years`; tables of `RETAINED_ON_DELETION`
  (`packages/server-admin/src/lifecycle/retained.ts`) are retained the same way. `purge` empties
  each table of `purge_order` with `purge_tenant_batch(…, 1000)`. `platform` calls
  `deleteTenant` as it exists on the branch. The certificate row lists the rows per table, files
  removed and retained files. A stop at any phase and a restart finish the deletion.
- **Q11.77 Staff deletion.** `tenants.delete` keeps its checks and creates a `delete` operation
  due now; the answer is `{ deleted: false, operationId }`. An open operation for the same tenant
  and kind is `CONFLICT` `operation_open`.
- **Q11.78 Automatic deletion.** Hourly: a closed tenant whose `closed_at + closed_keep_days`
  is within 7 days and that has no open or finished `delete` operation gets one with `not_before`
  at that time, and the person responsible for payment gets the notice email once
  (`notice_sent_at`; catalog text; through `sendEmail` with `tenantId`). A tenant no longer
  closed when the operation starts ends it `cancelled` (`not_closed`). Non-closed tenants are
  never touched.
- **Q11.79 Retention settings.** `lifecycle.retention` and `lifecycle.setRetention` (design 4.6):
  `closedKeepDays` at least 30, `auditKeepYears` at least 7, `reason` required; a waiting deletion
  moves its `not_before`; a longer `auditKeepYears` moves `expires_at` of the tenant's retained
  files.
- **Q11.80 Export operation.** `tenants.export` creates an `export` operation and answers `{
  operationId }`; the stream path of `createAdminApp` goes. Phases of design 4.6; archive
  `format: 2` with entries of at most 10,000 rows and the manifest of design 4.6; written with the
  resumable writer to `exports/<tenant>/<operation id>.tar.gz`; `lifecycle.exportLink` gives a
  link once `done`; the file is deleted 7 days later.
- **Q11.81 Export from a branch.** With `NEON_API_KEY` and a project id, `branch.ts` creates a
  branch with a read-only endpoint named `erp-export-<operation id>`, waits for it, reads tenant
  tables through `snapshotTenantDb`, and deletes the branch at `finish`, on failure and on
  cancel; the hourly housekeeping deletes `erp-export-*` branches older than 24 hours. Without
  the key the live source reads pages of 1,000 rows, each its own read transaction, and the
  manifest says `snapshot: "live"`. `tools/neon-mock/server.mjs` (`NEON_API_URL`) answers the
  four calls and hands back the local database's URL, so the branch path runs in tests. The Neon
  calls are written from memory: the builder checks Neon's API documentation if it can be
  reached, otherwise keeps the stand-in and the line of design section 8.
- **Q11.82 Archive runs.** Hourly, for each database id and each part of `audit_log_v2` whose
  upper bound is more than 13 months ago, an `archive_runs` row; a run writes
  `retained/<tenant>/audit/<YYYY-MM>-archive.jsonl.gz` for every tenant of that database (any
  status) with rows in the part, registers each file, keeps `expected`, then calls
  `dropArchivedPart`; a refusal fails the run with `unexpected_rows`.
- **Q11.83 Retained expiry.** Hourly, retained files with `expires_at` in the past are deleted
  from the ops store and get `removed_at`.
- **Q11.84 Staff procedures.** The eleven procedures of design 4.6 with their inputs, outputs and
  permissions (existing permissions only); writes leave staff audit rows;
  `server-admin/test/overrides/no-record-data.test.ts` accepts the two link answers.
- **Q11.85 Pages.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: Section "Data lifecycle" on the tenant page (retention, pending deletion with its
  date, operations with progress, export button and link, certificate of a deleted tenant,
  archived months with links for holders of `tenants.write`); a section on `/operations` for
  operations and archive runs. Text from the catalog; logical directions; browser tests.
- **Q11.86 Alert rules.** `lifecycle_failed` (warning: an operation `failed`), `archive_refused`
  (critical: a run failed with `unexpected_rows`), `partitions_short` (warning: fewer than 2
  future parts of a dated table in a database), `default_rows` (warning: a default part's
  estimated rows above 0), `deletion_due` (info: an automatic deletion within 7 days), with
  catalog text.
- **Q11.87 Isolation.** The T11F cases of design section 5.
- **Q11.88 Frozen clauses.** tenancy §1.7 and §2.5 as design section 6 (T11F), with record lines
  and an independent review.
- **Q11.89 Measurements.** `pnpm kpi:lifecycle` (`tools/kpi/lifecycle.mjs`, suite
  `kpi:lifecycle`) measures KL3, KL4 and KL5; `pnpm rehearse:archive`
  (`tools/rehearse/upgrade.mjs --archive`) runs an archive and drop of one month for 1,000
  tenants under load, the month made old by seeding ids with an old time.
- **Q11.90 Documents.** `docs/ARCHITECTURE.md` (sections 13 and 15), `docs/RUNBOOK.md`
  (deletion, automatic deletion and how to hold it, export, archive runs, a refused drop,
  retained data), `docs/HOWTO.md` ("Keep a table after deletion"), `docs/HUMAN_TODO.md` (design
  section 8, T11F), `docs/BUILD_REPORT.md`; added lines only.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KL3 deletion beside work | deleting a tenant of 500,000 records: the K3 list on the 2,000,000-record tenant stays at p95 ≤ 300 ms meanwhile; no deletion transaction over 2 s; duration recorded | `pnpm kpi:lifecycle --gate` |
| KL4 export | the 2,000,000-record tenant exports in slices of at most 15 s; manifest counts equal the database's; peak memory of a slice at most 256 MB; duration recorded | `pnpm kpi:lifecycle --gate` |
| KL5 archive under load | 0 failed of at least 5,000 requests; longest wait of a save at most 500 ms | `pnpm kpi:lifecycle --gate` |
| K1 isolation leaks | 0 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5 to K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass | `pnpm test:e2e` |

`tools/perf/seed.ts` gains `--tenant <subdomain> --records <n>` so KL3 seeds a second tenant of
500,000 records beside the 2,000,000-record one.

## What changes for people using the app

The person responsible for payment of a closed workspace gets an email 7 days before its data is
deleted; the workspace is deleted 30 days after closing unless staff extended it; its audit log
is kept 7 years outside the database. Staff exports become a download link after some minutes
instead of a download that starts at once; a staff deletion runs in the background and shows its
progress. Other workspaces do not slow down while either runs.

## Frozen clauses changed

`docs/contracts/tenancy.md` §1.7 (`EXECUTE` on `purge_order`, `purge_tenant_batch`,
`dated_part_drop` for `erp_admin`) and §2.5 (the batch functions), with the wording of design
section 6. A frozen test that fails because of the new grants (`client-role.test.ts` must still
find nothing in `tenant_fn` for `erp_client`) is changed under its own record line. Each change
has a record line in `docs/DECISIONS.md` and an independent review.

## Out of scope

- Exports started by a tenant's admin; retention settings edited by tenants (design 2.17).
- Destroying an encryption key at deletion; erasure of one person (F12, part 12).
- Archiving `record_versions` (design 2.6).
- Restoring one tenant from an archive or a branch (S6).
- Moving tenants between databases (S6).

## Decisions taken by default

- One open operation per tenant and kind; a deletion waits for a running export to end.
- Retained files have no write-once lock; their expiry is enforced by the hourly housekeeping.
- The ops store may share the AWS account of T03's files, with its own bucket.
- An export of more than 7 days ago is gone; staff start a new one.
- The deletion notice goes to the person responsible for payment only.
- Archive runs include closed tenants; a tenant row missing from the platform with rows in the
  part makes the drop refuse, and staff investigate (the alert says so).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T11FS10 (part) | Admin: section "Data lifecycle" on the tenant page (retention, pending deletion with its date, operations with progress, export button and link, certificate of a deleted tenant, archived months with links for `tenants.write`); a section on `/operations` for operations and archive runs; components in `packages/blocks-staff`; `e2e/admin/lifecycle.spec.ts` | the eleven staff procedures of design 4.6 (part 11, T11FS09), among them `lifecycle.retention`, `lifecycle.setRetention`, `lifecycle.exportLink`, `tenants.export`, `tenants.delete` |

## Step outline

Fable is used only for the independent reviews of the isolation and permission changes. No
design step.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T11FS01 | Tables and owner functions | build | `1130`, `1135`, `1136`; `purgeOrder`, `purgeTenantBatch`, `dropArchivedPart`, `snapshotTenantDb`; tenancy §1.7, §2.5 with record lines; tests (refused names, other tenant untouched, wrong counts refused, forced after refusal). Proven by `pnpm db:migrate`, `pnpm test packages/db/test/lifecycle`, `pnpm test:contract` | opus, high | fable, high (isolation: owner functions that delete and drop) | Q11.70 to Q11.73, Q11.88 |
| T11FS02 | Ops store and resumable writer | build | `ops-store.ts`, the local route, `writer.ts`; tests (key shapes, link signing, ten-slice file, cut-off writer). Proven by `pnpm test packages/server-admin/test/lifecycle/store.test.ts` | opus, high | opus, high | Q11.74 |
| T11FS03 | Lifecycle tick | build | `tick.ts`, claim and lease, the calls in the admin cron route and the staff worker; tests (two processes, cut-off slice). Proven by `pnpm test packages/server-admin/test/lifecycle/tick.test.ts` | opus, medium | opus, medium | Q11.75 |
| T11FS04 | Deletion operation | build | `delete.ts`, `retained.ts`, `tenants.delete` changed, certificate; tests (stop at each phase, retained files survive `removeTenant`, audit rows in both tables). Proven by `pnpm test packages/server-admin/test/lifecycle/delete.test.ts` | opus, high | fable, high (isolation: deletion) | Q11.76, Q11.77 |
| T11FS05 | Automatic deletion and retention | build | The hourly creation, `notice.ts`, catalog text, `lifecycle.retention`, `lifecycle.setRetention`; tests (reopened tenant, extension, notice once, non-closed untouched). Proven by `pnpm test packages/server-admin/test/lifecycle/auto.test.ts` | opus, medium | opus, high | Q11.78, Q11.79 |
| T11FS06 | Export operation, live source | build | `export.ts` as an operation, `format: 2`, `tenants.export` changed, `lifecycle.exportLink`, expiry; tests (archive reads back, counts, marker of another tenant absent). Proven by `pnpm test packages/server-admin/test/lifecycle/export.test.ts` | opus, high | opus, high | Q11.80 |
| T11FS07 | Export from a branch | build | `branch.ts`, `tools/neon-mock/server.mjs`, housekeeping of old branches; tests through the mock (failure and cancel delete the branch). Proven by `pnpm test packages/server-admin/test/lifecycle/branch.test.ts` | opus, medium | fable, high (isolation: reads through a copy with the admin credential) | Q11.81 |
| T11FS08 | Archive runs and retained expiry | build | `archive.ts`, the hourly creation, `dropArchivedPart` call, expiry; tests (old month seeded, refusal on a planted orphan row, expiry). Proven by `pnpm test packages/server-admin/test/lifecycle/archive.test.ts` | opus, high | fable, high (isolation: archive and drop) | Q11.82, Q11.83 |
| T11FS09 | Staff procedures and permissions | build | The eleven procedures, `no-record-data.test.ts` change, K2 rows. Proven by `pnpm kpi:k2 --gate`, `pnpm test packages/server-admin` | opus, medium | fable, high (permissions) | Q11.84 |
| T11FS10 | Alert rules | build | The five rules with catalog text. Proven by `pnpm test packages/server-admin/test/lifecycle/alerts.test.ts` | sonnet, high | none | Q11.86 |
| T11FS11 | Isolation hardening | harden | The cases of design section 5 (T11F). Proven by `pnpm kpi:k1 --gate` | opus, high | opus, high | Q11.87 |
| T11FS12 | Measurements | build | `tools/kpi/lifecycle.mjs`, suite `kpi:lifecycle`, `pnpm rehearse:archive`, the second perf tenant. Proven by `pnpm kpi:lifecycle --gate` | opus, high | none | Q11.89, KL3 to KL5 |
| T11FS13 | Integration | build | The dev stack without a worker and with one: a staff export from the branch mock, a staff deletion, an automatic deletion with its notice in the fake inbox, an archive run of a seeded old month; nothing left in the database or the store that should be gone. Proven by `pnpm test packages/server-admin/test/lifecycle/stack.test.ts`, `pnpm test:e2e` | opus, high | none | Q11.75 to Q11.83 |
| T11FS14 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:lifecycle --strict`; `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T11FS15 | Documents | docs | Q11.90 | sonnet, high | none | Q11.90 |

Order: T11FS02 and T11FS03 need T11FS01 (T11FS02 may run beside T11FS01); T11FS04 needs
T11FS02 and T11FS03; T11FS05 needs T11FS04; T11FS06 needs T11FS02 and T11FS03; T11FS07 needs
T11FS06; T11FS08 needs T11FS02 and T11FS03; T11FS09 needs T11FS04 to T11FS08; T11FS10 needs
T11FS09; T11FS11 to T11FS13 come after every build step.

## Note from the inbox design (10 December 2026, chain session)

`platform.inbox_routes` rows (TINB) must be released when a tenant is deleted.

## Notes from TRST1 "Restore one tenant" (10 December 2026, chain session; docs/design/part-38.md)

`tenants.delete` refuses while a restore is open. Reuse TRST1's `snapshotTenantDb` (an override object) and its Neon restore source; add a guard for T11F's own open operations; keep skipping `tenant.restore_stage` in exports. Classify every new tenant table in TRST1's `TENANT_TABLES` manifest (its coverage tests fail otherwise).
