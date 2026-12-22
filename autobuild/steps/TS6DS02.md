# TS6DS02 · Every tenant table has a move policy

Group 1 (before the merge of `main`): this step needs nothing of tracks TS6A or T11F.

## Outcome

A move copies one tenant from one tenant database to another. It must copy every table that holds the tenant's
rows, also tables that later tracks add. So the list of tables is code, `MOVE_POLICIES`
(`packages/db/src/copy/policies.ts`), one entry per table with a `tenant_id` column, and a test fails for a
table without an entry (Q30.51, design 2.18). Nothing uses the list in production yet: TS6DS03a to TS6DS06 build
the engine on it.

- `MOVE_POLICIES: Record<'<schema>.<table>', MovePolicy>`. The four policies:
  - `record`: the rows of a set of record ids are copied again when the change log names those ids. The entry
    names the record-id column or columns (`id`, `record_id`, for link tables both ends), where the index needs
    it a field column (`formula_links`: bound to the tenant's `field_id`s in `tenant.computed_fields`), and the
    type column where the table has one, because the change log gives `(type_id, record_id)` pairs and several
    primary keys start `(tenant_id, type_id, record_id, …)`.
  - `append`: rows are added all the time and may be many. The entry names `since`: one or more columns that say
    when a row was made or last changed, each either an id from `newId()` (UUID version 7) or a `timestamptz`
    every writer sets; optional `open`: a fixed SQL condition for rows that still change (`processed_at is
    null`). A table without such a column names `parent: { table, column }`: its rows whose parent row is in the
    parent's `since` or `open` set.
  - `whole`: small tables, copied in full every round. Refused at preflight above `WHOLE_MAX_ROWS = 50_000` rows
    of the tenant.
  - `skip`, with a `reason`.
  - options of any policy: `sequence: '<column>'` for a column with a sequence default or identity; `batchRows`
    for tables with big rows (`TENANT_TABLES` in `tenant-tables.ts` has `pageRows` for `files`,
    `workflow_definitions`, `workflow_runs`: take the same numbers).
- `catalogTables(sql: SqlRunner)`: every table and partitioned table (never a partition) with a `tenant_id`
  column in any schema but the platform's (`platform`, `platform_api`, `auth`, `staff`: locally they share the
  database) and the system's, with per table: columns in name order with type, generated columns marked, primary
  key columns, unique indexes besides the primary key, sequence and identity columns.
- `comparePolicies(catalog, policies = MOVE_POLICIES)`: one message per missing entry, stale entry, column that
  an entry names and the table lacks, undeclared sequence or identity column (also of a `skip` table), table
  without a primary key. Empty when all is well.

## The policies to start from

Check each against its writers (`grep` the table name in `packages/*/src`; the migration file) and change it
where the code says otherwise. The verification of TS6DS06 repairs what a policy misses, so a wrong policy costs
window time, not data; but a `whole` table that can pass 50,000 rows stops a move. The rule: keyed by a record
and written in the record's own transaction → `record`; can grow with use → `append`; else `whole`.

- `record`: `records`, `records_v2`, `rt_sample` by `id`; `record_versions`, `record_index`, `record_index_v2`,
  `search_index` by type and record id; `record_links` (`from_record_id`, `to_record_id`); `record_unique_keys`;
  `formula_links` (`source_record_id` with the field column: its only useful index starts `(tenant_id, field_id,
  source_record_id)`).
- `append`: `audit_log`, `audit_log_v2`, `activity`, `connector_calls`, `staff_access`, `inbox_ai_turns`,
  `portal_codes`, `portal_sessions` by `id`; `command_log`, `config_versions` by `created_at`; `jobs_done` by
  `done_at`; `outbox`, `outbox_v2` by `id` with `open: 'processed_at is null'`; `email_messages` (`id`,
  `status_at`); `notifications`, `comments`, `file_objects` by `id` and every time column that marks a change;
  `inbox_messages`, `inbox_threads`, `inbox_lead_state`, `schedule_holds`, `knowledge_items` by `updated_at`;
  `inbox_identities` (`id`, `last_seen_at`); `workflow_runs` (`id`, `updated_at`), `workflow_step_runs`,
  `script_invocations`, `print_outputs` by `id` with `open: 'finished_at is null'`; `workflow_hook_receipts` by
  `received_at`; `inbox_message_parts` (`message_id`, `sent_at`); `workflow_approvals` (`id`, `decided_at`) with
  `open: "state = 'open'"`; `portal_users` (`id`, `updated_at`); by `parent`: `workflow_approval_assignees`
  (`workflow_approvals`, `approval_id`) and `inbox_identity_keys` (`inbox_identities`, `identity_id`).
- `skip`: `tenant.change_log` and `feed.ticks` (the target's feed starts empty), `jobs.due` (rebuilt from the
  outbox), `jobs.failures` (evidence of the database it happened in), `tenant.restore_stage` and
  `tenant.records_copy_dirty` (working rows of other tools; the preflight refuses a tenant in the middle of
  either).
- `whole`: every other table, `change_feed_epoch` and `storage_state` included, each with `bounded: '<what keeps
  it small>'` (one row per tenant, per role, per setting, …). A table for which you cannot write that sentence
  is not `whole`: one that grows with use and is `whole` makes an ordinary tenant unmovable.

`hosting.tenants` (track TS6A) is not in this database yet: TS6DS01a adds its entry. Do not add it.

## Read

- `docs/design/part-30.md` 2.18 and 2.20
- `packages/db/src/tenant-tables.ts` (the pattern: a manifest and its comparison),
  `packages/db/test/tenant-tables.test.ts` (top 60 lines)
- `packages/db/src/contract.ts`: `SqlRunner`; `packages/db/src/testing.ts`: `withConn`, `tenantDatabases`
- `tools/checks/record-tables.mjs` lines 26 to 50 and `tools/checks/test/record-tables.test.ts`

## Owns

- `packages/db/src/copy/policies.ts`, `packages/db/test/copy/policies.test.ts`
- `tools/checks/record-tables.mjs`, `tools/checks/test/record-tables.test.ts`: one more allowed file, exactly
  `packages/db/src/copy/policies.ts` (the list names the record tables but builds no statement from them), with
  its reason, and its test case

## Interfaces

- Provides `MOVE_POLICIES`, `MovePolicy`, `WHOLE_MAX_ROWS`, `CatalogTable`, `catalogTables`, `comparePolicies`
  to TS6DS03a, TS6DS04, TS6DS05, TS6DS06, TS6DS08a, TS6DS07a. No export in `packages/db/src/index.ts` or
  `package.json` (TS6DS01a adds the subpath `@erp/db/copy`); tests import by relative path.

## Done when

- `pnpm test packages/db/test/copy/policies.test.ts` passes: the catalog of every tenant database of the run
  matches `MOVE_POLICIES`; a planted catalog with a new table, a removed table, an undeclared sequence column, a
  missing `since` column and a table without a primary key gives one message each
- a case lists every `whole` table and fails for one without its `bounded` reason
- every `append` and `record` entry has, in a comment of one line or less, the fact that makes it right where it
  is not plain from the column name
- `pnpm test tools/checks/test/record-tables.test.ts` passes
- the report lists each entry that differs from the start list above, with the writer that decided it
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Reading or copying rows (TS6DS04); the preflight (TS6DS03a, TS6DS07a).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s
  (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests
  fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- **Files the unmerged tracks change** are not touched, by the builder or the reviewer (the gate compares them):
  `package.json`, `pnpm-lock.yaml`, `.env.example`,
  `packages/db/src/{index,contract,env,migrate,platform-api,tenant-db,testing,dated-parts,logs,storage}.ts`,
  `packages/db/package.json`, `packages/db/migrations/**`, `packages/db/test/write-path/exports.test.ts`,
  `packages/db/test/client-role.extras.json`, `tools/db/lib.mjs`, `tools/db/global-setup.mjs`,
  `tools/contract-frozen.json`, `docs/**`, `packages/i18n/locales/**`. Do not copy or imitate code of those
  tracks. A decision goes into your report as a line starting `DECISIONS:` (not into `docs/DECISIONS.md`,
  whatever the general rules say: TS6DS01a writes them there).
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
