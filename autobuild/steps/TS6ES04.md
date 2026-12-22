# TS6ES04 · Rows of restored copies (platform `3040`), the staff permission and the four procedures

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

Staff with the right permission ask for a restored copy, read its report and ask for records to be copied back. The
procedures only write rows; the operator's command does the work (TS6ES07 to TS6ES10), because it needs credentials the
staff API does not hold (Q30.80, Q30.86; design 3.6, 4.5).

- **Migration** `packages/db/migrations/platform/3040_restored_copies.sql`, additive. `platform.restored_copies`: the columns
  and checks of `platform.tenant_restores` in design 3.6 (the name changed, `autobuild/SPEC.md` "Corrections"), and
  `platform.restored_copy_backs`: those of `tenant_restore_copybacks`, `restore_id` named `restored_copy_id`, plus `cursor
  jsonb not null default '{}'` and `error text`. `restore_database_id` keeps its foreign key: a run saves it when the
  registry row exists (TS6ES07). Constraint names follow the tables. Indexes: unique on `(tenant_id) where
  state in ('requested', 'branching', 'copying', 'reporting')` (one copy of a tenant is made at a time), `(tenant_id,
  created_at desc)`, `(restored_copy_id, created_at)`, and `(state)` on the second table. `erp_client` gets nothing.
- **Everything that lists platform tables**: `RESTORE_OUTSIDE` (treatment `keep`), `deleteTenant` (deletes the rows of both
  tables with the other platform rows; the waiting is TS6ES09), packages/db/src/schema/platform.ts.
- **The copy's database id**: `copyDatabaseId(copyId)` in `packages/db/src/copy-id.ts`, exported from `@erp/db`: `copy_` and the
  last 12 hex digits of the id. It is always derived, so a database that was registered but not yet saved in the row is
  still found.
- **One rule for "is something of this copy still there"**, `hasLivingCopy(tenantId, runner)` and `livingParts(copyId, runner)` in
  `packages/server-admin/src/restored-copies/rows.ts`, used by the run, the expiry and the deletion, whatever the state:
  the *database* lives while `platform.databases` has a row with the derived id and the copy has no `cursor.databaseRemoved`;
  the *past* lives while `cursor.source` exists without `closed`. A copy that is only `requested` has neither. The header of
  that file lists every key of `cursor` and who writes it: `source { kind, ref?, closed? }`, `copy`, `compare`, `report`,
  `databaseRemoved`.
- **Requests**, `packages/server-admin/src/restored-copies/requests.ts`, used by the procedures and by the command:
  `requestCopy(runner, { tenantId, at, reason, staffId })` and `requestCopyBack(runner, { copyId, typeId, selection, staffId })`,
  each inside the caller's platform transaction, holding the tenant's `platform.tenants` row `for update` (as the deletion
  and the move do, so of a copy and a deletion asked at once one wins). Refusals, each a code:

| Function | Codes |
| --- | --- |
| `requestCopy` | `invalid_time`, `at_in_future` (less than a minute ago), `at_too_old` (before the tenant's `created_at`; older than `provider_ref.historyDays` of its database, 30 without it), `reason_length` (3 to 500), `not_found`, `tenant_not_active`, `tenant_deleting` (an open `delete` in `platform.tenant_operations`), `copy_open` (one is being made), `too_many_copies` (3 that are neither `expired` nor `failed`), `replay_missing` |
| `requestCopyBack` | `not_found`, `not_ready` (state is not `ready`, or `expires_at` has passed), `tenant_not_active`, `tenant_deleting`, `restore_open` (`hasOpenRestoreRun`: an in-place restore would replace what is copied back), `one_selection` (exactly one of ids, deleted, changed), `invalid_id`, `too_many_ids` (over 1,000), `replay_missing` |

  `replay_missing`: the tenant's live database has a table of `REPLAY_REQUIRED` (restore/replay.ts). Its rows say which
  people were erased, and track TS6E cannot redo an erasure inside a copy: a copy made then would bring an erased
  person back. The track that adds the table adds the redoing (part 38, 2.10, the same guard).
  `source_database_id` is the tenant's current database here; TS6ES05 replaces that line by the database of the moment.
- **Permission** `databases.restored_copies` in `STAFF_PERMISSIONS`, held by `owner` only (no migration), label "Make and use
  restored copies", with a description that names the difference to "Restore tenants" (`tenants.restore`: replaces the live
  data). `databases.read` exists since TS6B.
- **Procedures**, router `restoredCopies`, `packages/server-admin/src/procedures/restored-copies.ts`, feature `admin.core`:

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `restoredCopies.list` | `databases.read` | `{ tenantId?, cursor?, limit? }` (1 to 100) | `{ rows: [{ id, tenantId, at, state, expiresAt, reason, error, createdAt }], nextCursor }` |
| `restoredCopies.get` | `databases.read` | `{ id }` | the row with `report`, `sourceDatabaseId`, and `copyBacks: [{ id, typeId, selection, state, result, error, createdAt }]` |
| `restoredCopies.request` | `databases.restored_copies` | `{ tenantId, at, reason }` | `{ id }` |
| `restoredCopies.copyBack` | `databases.restored_copies` | `{ copyId, typeId, ids?, deleted?: true, changed?: true }` | `{ id }` |

  A refusal is `NOT_FOUND`, `CONFLICT` with `reason` (`copy_open`, `too_many_copies`, `not_ready`, `tenant_not_active`,
  `tenant_deleting`, `replay_missing`) or `VALIDATION` with `issues[{ path, code }]`, as `tenantRestore.*` answers.
  The two changes write one staff audit row in the same transaction (target `tenant:<id>`, detail copy id, time, type id and
  the **number** of ids); a refused call writes none. `get` answers up to 100,000 record ids of a tenant, so it is audited
  too (copy id and tenant only): it is not in `READ_ONLY_PROCEDURES`. `list` is, as every list of main. `cursor` of a row is never answered.

## Read

- docs/design/part-30.md 3.6, 4.5; docs/HOWTO.md "Add a migration", "Add a staff permission", "Add a table that names a
  tenant outside schema tenant"
- packages/server-admin/src/procedures/tenant-restore.ts (the pattern: refusals, `encodeCursor`, `decodeCursor`, audit)
- packages/server-admin/src/lifecycle/delete.ts (`deleteTenant`), restore/outside.ts, restore/replay.ts
- packages/api-contract-admin/src/roles.ts, and contract.ts at `const tenantRestore`; the newest procedure file of tracks
  TS6B (databases.ts) and TS6D (moves.ts) and their tests

## Owns

- the migration; packages/db/src/copy-id.ts and its export; packages/server-admin/src/restored-copies/{requests,rows}.ts; packages/server-admin/src/procedures/
  {restored-copies,index}.ts; packages/server-admin/src/audit.ts; the lists named above
- packages/api-contract-admin/src/{roles,contract,index}.ts and its test's name lists; packages/i18n/locales/en.json and
  `pnpm i18n:test-language`; packages/server-admin/test/restored-copies/{requests,procedures}.test.ts (new)

## Done when

- `pnpm db:migrate` twice exits 0 and `node tools/checks/migrations.mjs` passes
- `pnpm test packages/server-admin/test/restored-copies packages/server-admin/test/restore/outside.test.ts
  packages/server-admin/test/lifecycle/delete.test.ts packages/server-admin/test/staff-roles
  packages/server-admin/test/coverage.test.ts packages/api-contract-admin` passes (at least 21 cases in requests.test.ts, 14
  in procedures.test.ts): `hasLivingCopy` for each combination,
  with a registry row nobody saved in the copy and with a source opened without a ref; each code with nothing written; two requests, and a request and a deletion, at once; paging; one audit row
  each, `get` included; `support` and a role with `databases.read` alone get `FORBIDDEN` on both changes; no answer holds
  `postgres://` or `v1.`; `erp_client` gets `42501` on both tables
- `pnpm kpi:k2 --gate` and `pnpm kpi:k4 --gate` exit 0
- the report has the line `UI_DEFERRED:` that replaces the one of TS6E in `autobuild/UI_DEFERRED.md`: page
  `/databases/restored-copies`, what it must do, the four procedures by their new names
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Doing any of it (TS6ES06a to TS6ES10); the page. Rule 14: no search.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.
