# Review of TS6DS02

Verify: exit 0
Verify time: 1996 s

One full `pnpm verify` after the last change: 1498 test files and 57589 tests passed, 26 files and 48 tests
skipped. Before it, `policies.test.ts` with `record-tables.test.ts` passed (21 tests), and `policies.test.ts`
passed under `pnpm test:split` (19 tests, databases `main` and `b`).

## Problems found and fixed

All are in `packages/db/src/copy/policies.ts`. None could lose data: the verification of TS6DS06 repairs what a
policy misses. Each would have cost time in the window.

1. **Low: `tenant.print_outputs` missed a change.** `print-outputs-cleanup.ts:259` sets `file_id = null` on a
   `failed` output and sets no time. The row is finished, so neither `since` nor `open` found it. `open` now also
   holds for a failed output that still has its file.
2. **Low: `tenant.file_objects` missed a change.** An attach that is undone (`print/outputs.ts:620`,
   `print-outputs-cleanup.ts:206`) sets `kind` back to the made file's kind and sets no time. `open` now also holds
   for an attachment no record has claimed and that is not deleted. The set stays small: the daily sweep sets
   `deleted_at` on such files after 24 hours.
3. **Low, for TS6DS05: the meaning of `open` was not complete.** Design 2.18 matches `open` on both sides. Several
   entries depend on it (a settled push, an expired upload, a used code): after the change only the target's older
   copy still matches. The comment on the type said only "rows that still change"; it now says "on either side"
   and why.
4. **Trivial: the comment of `tenant.config_object_revs` was not exact.** Online step 0400 (`config/convert.ts`)
   adds rows for older versions. The policy stays right, because the design refuses a move while an online step
   runs. The comment now names the step.

Test added in `packages/db/test/copy/policies.test.ts`: six cases that evaluate the `open` condition of
`print_outputs` and `file_objects` in the database, for rows that must be open and rows that must not.

## Checked, no change needed

- Each `append` entry against the statements in `packages/*/src` that insert into or update its table, and the
  `record` entries against their writers and keys. For `inbox_messages`, `inbox_threads`, `inbox_lead_state`,
  `schedule_holds`, `knowledge_items`, `workflow_runs`, `portal_users` and `exchange_rates`, a search found no
  update that leaves out `updated_at`.
- The entries that differ from the start list: the writers named in the builder's report say what it claims.
- The `bounded` reasons of the `whole` tables against their primary keys and columns in the migrated database.
- The catalog query: partitions, platform schemas, generated columns, key order, partial and expression indexes,
  identity and sequence columns.
- The tests assert what they claim, and the planted catalogs give one message each. The tests I found that create
  tables with a `tenant_id` column use a rolled-back transaction, a scratch database, or the schema
  `tenant_selftest`, which the live catalog case leaves out.
- `tools/checks/record-tables.mjs` allows exactly one more file, with near misses tested.
- The step changed no frozen contract file, no file the unmerged tracks change, and copied no file.

## Left as it is

- `comparePolicies` does not report an entry that declares a `sequence` on a column that no longer has one. The
  brief does not ask for it. TS6DS06 should not assume that a declared sequence exists.
- The changes the builder's report lists as shown by no column (deleted rows, a notification marked unread, a
  shortened session, a lead cleared on an identity, a repaired AI turn) stay with the verification, as the brief
  allows.
