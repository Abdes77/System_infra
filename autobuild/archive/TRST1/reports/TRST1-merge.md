# TRST1: merge of main

Branch `claude/final-build-trst1`. `origin/main` at `9a883512` (T02B, T07C, TK3, TDEP, T10A, T12C,
TNAV, TINB, TFX2 merged since the base `212218f2`) was merged with `git merge origin/main`.
Commits: `656537cf` (the merge), `0e67d58b`, `d1804565`, `39bf9850`, `3b99fc10`, and the commit
that adds this report. Nothing pushed.

## Conflicts (28 files) and how each was resolved

Shared documents: both sides kept, no text of others rewritten.

| File | Resolution |
| --- | --- |
| `autobuild/FABLE_OWED.md` | main's rows, then TRST1's rows |
| `autobuild/UI_DEFERRED.md` | TRST1's row stays in its table (the TINB table), then main's TDEP and TINB sections |
| `docs/HUMAN_TODO.md` | TRST1's sub-bullet stays under item 12.TRST1-1, then main's new items |
| `docs/HOWTO.md` | main's sections, then TRST1's "Add a tenant table" and "Add a table that names a tenant outside schema tenant" |
| `docs/RUNBOOK.md` | main's sections, then TRST1's "Restore one tenant to a past moment" |
| `docs/KPI_LOG.md` | main's rows, then TRST1's rows |
| `docs/DECISIONS.md` | main's lines, then TRST1's lines; the merge lines at the end |
| `docs/BUILD_REPORT.md` | main's sections, then TRST1's section; security line regenerated (`findings.mjs --report --write`: already matched) |
| `autobuild/kpi.json` | main's readings for K1, K3, K4, K5, K6, then both main's KDEP1 and TRST1's KR1, KR2, KR4; K1, K2, K4, KR1, KR2, KR4 measured again (below) |
| `docs/acceptance/suites.json`, `docs/acceptance/k3-vs-base.json` | main's entries taken; the track's suites run again (below) |
| `docs/contracts/tenancy.md` (frozen) | §1.4 holds both: main's `storage_state`, `records_copy_dirty`, schema `storage`, `storage.defaults` and TRST1's "no privilege on `restore_stage`" |
| `tools/contract-frozen.json` | rebuilt by `pnpm contract:record` |
| `packages/api-contract-admin/src/contract.ts`, `src/index.ts` | both groups (`recordStorage`, `tenantRestore`) and both schema exports |
| `packages/api-contract-admin/test/contract.test.ts` | group list names both; both describe blocks kept |
| `packages/api-contract/test/contract.test.ts` | feature list: main's keys, then `tenant_restore` |
| `packages/config/src/features.ts` | main's `print.*` and `inbox.*` keys, then `tenant_restore` |
| `packages/db/package.json` | exports `./storage` and `./snapshot-fake` |
| `packages/db/src/index.ts` | snapshot exports and `currentTenantStorage` |
| `packages/db/src/tenant-db.ts` | TRST1's `tenantAdminPool` and main's storage prologue |
| `packages/db/test/tenant-rows.ts` | both sides' row factories |
| `packages/db/test/write-path/exports.test.ts` | both entry points and both transaction-opening files |
| `packages/server-admin/src/procedures/delete.ts` | deletes both `inbox_routes` and `tenant_restore_runs` |
| `packages/server-admin/src/procedures/export.ts` | leaves out `DERIVED_TABLES`, `TRANSIENT_TABLES` and the record table the layout does not use |
| `packages/server-admin/test/export-delete/export-delete.test.ts` | main's per-layout check plus TRST1's `STAGE` left out |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | test plans leave out both sides' later keys (`records.comments`, `print.*`, `inbox.*`, `tenant_restore`) |
| `pnpm-lock.yaml` | `pnpm install` run, no change |

## Fixes after the merge

- `packages/db/src/snapshot.ts`: `snapshotTenantDb` now gives its transactions `storage` (main's
  `TenantReadTx.storage` is required). It reads the snapshot's `storage_state` row, else
  `storage.defaults`, else `legacy` for a snapshot from before migration 0250.
- Restore tests: `swap.test.ts` now expects the `guard` tables among the swapped ones.
  `guards.test.ts` expects `changed_since:storage_state` beside `tenant_absent_at` for a tenant
  made after the capture. The K1 case `snapshotTenantDb` accepts 42501 on `records_copy_dirty`,
  as it already did on `restore_stage`. These checks are exact lists, so none was weakened.
- `tools/rehearse/tenant-restore.ts`: the rehearsal now seeds and changes the record table of each
  tenant's layout. Main's 0253 makes a fresh rehearsal database `split`, and before this fix the
  seed check found 0 records. The KPI_LOG lines of that one failed run were removed.
- `packages/db/test/platform/fx-rates.test.ts` (TFX2, outside the track; it had to pass for
  `pnpm verify`): on 12 December 2026 the case "still compares with a day exactly 10 days earlier"
  picked `w[5]`, the day of another case that expects only its own rows. The pick now skips
  `w[5]`, and every expectation is unchanged. The chain session may want to review this repair.

## New TENANT_TABLES entries (`packages/db/src/tenant-tables.ts`)

| Table | Kind | Why (one DECISIONS line each group) |
| --- | --- | --- |
| `records_v2`, `record_index_v2` | restore | the split record and index tables hold the same data as `records`, `record_index`; all four go back together |
| `record_counts` | restore | derived from the records |
| `comments`, `activity` | restore | business data about records |
| `print_outputs` | restore | files made from records; `file_id` points at `file_objects`, which is restored |
| `inbox_settings` | restore | configuration (bindings) |
| `inbox_threads` | restore | state of conversation records, keyed by record id |
| `inbox_lead_state` | restore | derived per lead record |
| `inbox_channels` | keep | sealed secrets, provider cursor, mirrored by kept `platform.inbox_routes` |
| `inbox_identities`, `inbox_identity_keys` | keep | opt-out and block switches (never weakened), `lead_command_id` idempotency |
| `inbox_messages`, `inbox_message_parts` | keep | delivery state to and from outside, per-part send keys (a restored `queued` row would be sent again by `inbox.sweep`) |
| `storage_state` | guard | a run across a record layout change is refused `changed_since:storage_state` |
| `records_copy_dirty` | transient | the copy engine's working rows, no tenant content, not readable by the admin role |

`packages/db/test/tenant-tables.test.ts` now expects these counts exactly: 34 restore, 18 keep, one
counter, transient `restore_stage` and `records_copy_dirty`, and guard `storage_state`. It also
checks that the record and index tables of both layouts are `restore`.

## New RESTORE_OUTSIDE entry (`packages/server-admin/src/restore/outside.ts`)

- `platform.inbox_routes`: `keep`. It maps a provider account to the tenant's channel, and channels
  are kept. `storage.defaults` names no tenant and is not listed.

## Frozen record lines added to `docs/DECISIONS.md`

- `- CONTRACT 2026-12-11 | file: \`docs/contracts/tenancy.md\` | sha256: de6286904af0a3d2c9a7a6aacb56980403cb49717a746a26dc0523efc438e774 | merge of: aa72905f016414daf63518ad479b56e6e130635121084346a5a74d513ad1932f, df2e431760dff3177299f2e6dc9256635f7342ff8f0552a5f98e589d8702fcaa`
  (the merge line; `--reviewed` finds the merge commit `656537cf`)
- `- CONTRACT 2026-12-11 | file: \`docs/contracts/tenancy.md\` | sha256: cbe8c46a03301c883f602790558650917f5a3fab9feb64598643937b165d78f9 | clause: §1.7 (...) | reason: ... | review: autobuild/reports/TRST1merge.review.md`
  §1.7 now lists `USAGE` on schema `meta` and `SELECT` only on `meta.schema_migrations` and
  `meta.online_steps` for `erp_admin` (TRST1S05a, `ensureMetaTables`).

**Name of the review report:** the check accepts only `autobuild/reports/<letters and digits>.review.md`
(`REVIEW` in `tools/checks/frozen.mjs`), so `TRST1-merge.review.md` cannot be named. The line names
`TRST1merge.review.md`. The independent reviewer must write
`autobuild/archive/TRST1/reports/TRST1merge.review.md`, with no hyphen, and name
`docs/contracts/tenancy.md` in it.

## Command results

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0 (plain run after the merge fixes; again through `pnpm accept:run --only verify` after the last fix: pass, 947 s) |
| `pnpm test:e2e` | exit 0, 184 of 184 passed in 1991.7 s (through `pnpm accept:run --only test:e2e`); floor `--floor --raise`: ok, `minPassed` stays 184 (both sides had 184) |
| `pnpm kpi:k1 --gate` | exit 0; 0 leaks, 1398 cases, tenant tables 56 of 56, procedures 118 of 118, jobs 26 of 26 |
| `pnpm kpi:k2 --gate` | exit 0; 12134 of 12134 matrix cases |
| `pnpm kpi:k4 --gate` | exit 0; 0 failed of 5107 requests (accept run: 0 of 5115, p95 298 ms) |
| `pnpm test packages/server-admin/test/restore/other-tenants.test.ts packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts` | 3 files, 18 tests passed |
| `pnpm rehearse:tenant-restore --gate --log` | exit 0: KR1 0 rows of 4240 changed outside acme (25653 fingerprinted); KR2 0 of 34 restore tables differ; KR4 real run 5.5 s, swap 465 ms, 20000 records |
| `node tools/checks/frozen.mjs --reviewed` | fails only on `autobuild/reports/TRST1merge.review.md (docs/DECISIONS.md line 2383) does not exist`: the merge review report not written yet |
| `node tools/checks/e2e-gate.mjs --reviewed` | ok, 0 recorded exceptions |
| `pnpm accept:run --only ...` | verify pass, staff-roles pass, kpi:k1 pass, kpi:k2 pass, kpi:k4 pass, e2e-gate:reviewed pass, test:e2e pass, frozen:reviewed fail (the same missing report) |
| `node tools/checks/findings.mjs --report --write` | ok, no change |

No `erp_rst*` or `erp_trst1*` database is left, and no server is running.

## Not met, and notes for the chain session

- `frozen:reviewed` waits for the independent merge review, saved as
  `autobuild/archive/TRST1/reports/TRST1merge.review.md` (no hyphen, see above).
- Known effect of the inbox classification: a kept `inbox_identities` row can hold a `lead_id` of
  a lead record created after the moment, and the restore removes that record. This is the same
  class as `command_log`, which is kept with ids of removed records. TINB's lead resolution may
  want to handle a missing lead record.
- The counting phase's per-type `records` part of the report reads `tenant.records` only, so for
  a `split` tenant it stays empty. The per-table counts of `records_v2` are complete. Not changed
  here.
- A layout flip between the check phase and the swap is not re-checked inside the swap; the guard
  runs at the check phase only.
- The fx-rates test repair is outside the track (above).
