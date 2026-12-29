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

- **One batch has one header.** Rows with different `leftOut` go to different batches. Open ledger rows (C9) go first **with the command id they have**; a new row gets `newId()`. At most `BULK_BATCH_ROWS`.
- **A line is `{ commandId, cells }`** and nothing else. No `version`: `written_version` is never an expected version.
- `handOver` writes `tenant.imports` (`mode: 'upsert'`, `created_by` the project's owner), the chunks, the ledger rows (`handed`, import, line, pass) and the event of `records.import`, and answers the import's id for `batch_import_id`. All or nothing.
- **Nothing `importStart` would refuse gets through**, but for the row count (own limit): the type, `mayImport`, the header against the policy, checked with the person's rights read now. Use `prepareImport` where S01 found it fits; list in the report what stands beside it.
- The id column carries the intake's `record_id`, never a cell.
- `started_by_staff` stays null: a load is never started in a support session (`_common.md`, `load.start`).

## Done when

- `pnpm test packages/server/test/intake/hand-over.test.ts` passes, with **T06C's real job**, never a copy: created records hold every value and **the default of a field whose cell was empty** (also when the value was dropped for an issue); an update with an empty cell clears the field; two rows with different columns left out go to two batches;
  each cell handed over equals the one the preview computed, **cell for cell**, for all field types; a line back to `open` is written once under its old command id; a right taken away since the preview refuses before anything is written
- A throw after each of the four writes leaves none of them
- The history holds the ledger's command ids: `writtenBy` finds each written row
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS06` passes
- Reviewer's faults, each red: the empty column kept in the header of a create; two `leftOut` sets in one batch; a new command id for an open row; the ledger written in a transaction of its own; the policy taken from the preview's time. A reviewer never runs the full verify

## Out of scope

- The full verify: S05's run covers this step.
- Reading what became of a batch (S07); the turn and `batch_import_id` (S08).
