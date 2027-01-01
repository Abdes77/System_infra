# TIMPSS06 · The hand-over

## Outcome

Up to 1,000 prepared rows become one import of T06C with their ledger rows, in one transaction, and T06C's real job writes them as the person.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the line Q40.134; the design C2 to C4, C9, C10, section 3 (`intake_writes`), 5.4 steps 3 and 4; reports/{TIMPSS01,TIMPSS03}.md
- packages/server/src/imports/start.ts; jobs/records-import.ts; procedures/csv-import.ts; intake/{rows,store,targets,plan,mark}.ts

## Owns

- packages/server/src/intake/hand-over.ts, packages/server/test/intake/hand-over.test.ts (new). Nothing else

## Do not change

- T06C's files, `imports/start.ts` too; intake/rows.ts is S03's: a fault there is `Needs a run first`.

## Interfaces

```ts
prepareBatch(ctx, run, object, pass): { header; lines: { commandId; cells }[]; rows: BatchRow[]; skipped: SkippedRow[] } | null
handOver(tx, run, batch): Promise<{ importId: string }>   // inside the caller's commit
```

- **One batch has one action and one header.** `mode: 'create'` for new rows, `'upsert'` for updates (`_common.md`, C4); rows with different `leftOut` go to different batches too. Open ledger rows (C9) go first **with the command id they have**; a new row gets `newId()`. At most `BULK_BATCH_ROWS` rows and `IMPORT_MAX_BYTES` of cells.
- **The same rows handed over twice** (`create` or `upsert`, same command ids) are written once: T06C skips a command id in the command log without an error, and the store claims it in the write's own transaction.
- **A `create` whose id exists** is refused by the store as `id_taken` (field `id`), also for a deleted record and for one the person cannot see; nothing is changed. It means that this command did not find its own claim: S07 asks the history first. Never answer it with `upsert`, a new command id or a new record id.
- **A line is `{ commandId, cells }`** and nothing else. No `version`: `written_version` is never an expected version.
- `handOver` writes `tenant.imports` (the batch's mode, `created_by` the project's owner), the chunks, the ledger rows (`handed`, import, line, pass) and the event of `records.import`, and answers the import's id for `batch_import_id`. All or nothing.
- **Nothing `importStart` would refuse gets through**, but for the row count (own limit): the type, `mayImport`, the header against the policy, checked with the person's rights read now. Use `prepareImport` with the batch's mode and `{}` as limits (a workspace's own `import.rows` may be under 1,000). It does not judge the bytes, and for `upsert` it lets a role through that may only create: ask the right to the batch's own action beside it. `writeImport` cannot be used: it makes the command ids itself. The two inserts are yours; list in the report what stands beside `prepareImport`.
- The id column carries the intake's `record_id`, never a cell.
- `started_by_staff` stays null: a load is never started in a support session (`_common.md`, `load.start`).

## Done when

- `pnpm test packages/server/test/intake/hand-over.test.ts` passes, with **T06C's real job**, never a copy: created records hold every value and **the default of a field whose cell was empty** (also when the value was dropped for an issue); an update with an empty cell clears the field; two rows with different columns left out go to two batches, a new row and an update too, and so does what passes the bytes;
  **a role that may create but not read: every new row a record under the id given**;
  each cell handed over equals the one the preview computed, **cell for cell**, for all field types; a line back to `open` is written once under its old command id; **a `create` batch written whole and handed over again: no error, one history row a record**; the same with its claims gone from the command log, and an id that a deleted record has: `id_taken`, nothing changed; a right taken away since the preview refuses before anything is written
- A throw after each of the four writes leaves none of them
- The history holds the ledger's command ids: `writtenBy` finds each written row
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS06` passes
- Reviewer's faults, each red: the empty column kept in the header of a create; two `leftOut` sets in one batch; new rows handed over as `upsert`; the bytes not counted; a new command id for an open row; the ledger written in a transaction of its own; the policy taken from the preview's time. A reviewer never runs the full verify

## Out of scope

- The full verify: S05's run covers this step.
- Reading what became of a batch (S07); the turn and `batch_import_id` (S08).
