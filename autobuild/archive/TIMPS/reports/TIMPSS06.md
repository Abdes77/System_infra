STATUS: DONE

# TIMPSS06: The hand-over

`packages/server/src/intake/hand-over.ts` and `packages/server/test/intake/hand-over.test.ts` are new.

## Done when

**The tests.** `pnpm test packages/server/test/intake/hand-over.test.ts`: `Test Files 1 passed (1)`, `Tests 22 passed (22)`. A real database, the real record store and T06C's real job (`registerRecordsImportJob`, run by `runJobsUntilIdle`). The preview (S04) and `settleImport` (S07) do not exist yet: the test decides outcomes and record ids with the functions of `rows.ts`, settles with today's `settleRun`, and sets a ledger row back to `open` with SQL.

| Item | Test |
| --- | --- |
| Every value; each cell as the preview computed it | "hands over every kind of value cell for cell …": all 14 field types a transform can fill, and the chunk's lines hold `commandId` and `cells` only |
| The default for an empty and for a dropped cell | "gives a new record the default …" |
| An empty cell of an update clears the field | "empties the field of an update …" |
| Two batches for other columns, for a new row and an update, for the bytes | the two tests above, "has one action …", "holds no more bytes than an import …" |
| At most 1,000 rows | "holds at most 1,000 rows …" (2,300 rows: 1,000, 500, 800) |
| A role that may create but not read | "writes the new rows of a person who may create but not read …" |
| An `open` row written once under its old command id | "a row that comes back goes first …" |
| A batch written whole and handed over again, `create` and `upsert` | "a batch written whole and handed over again …" |
| Claims gone, and the id of a deleted record: `id_taken`, nothing changed | "is `id_taken` once the command log forgot the claims …" |
| A right taken away since the preview | "the rights of now", 5 tests: create lost while update stays, a field read-only, a field hidden, update lost, the person gone. The three of `it.each` count imports, chunks, ledger rows and events before and after |
| A throw after each of the four writes | "are one: a throw after any of them leaves none" |
| `writtenBy` finds each written row | "the history holds the command ids of the ledger" |

**Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. After them only a comment in `hand-over.ts` changed; `biome check` on both files, `tsc` of `packages/server` and the step's tests were run again and pass. `node autobuild/steps/timps-gate.mjs owns TIMPSS06`: `timps-gate owns: ok`. The full verify was not run (out of scope).

**Faults.** Planted one at a time and removed; each turned at least one test red. The brief's seven: the empty column kept in the header of a create; two `leftOut` sets in one batch; new rows as `upsert`; the bytes not counted; a new command id for an open row; the ledger in a transaction of its own; the rights from the shared caches, which still held the earlier role. Five more: `checkPlan` left out; the right to update not asked; `after` past a row that was left; `record_gone` not asked; a ledger row that is not `open` taken again.

## What stands beside `prepareImport`

It is called with the batch's mode and `{}` as limits. Beside it:
- the right to **update** for an `upsert` batch;
- the bytes (`bytesOfCells` against `IMPORT_MAX_BYTES`; the `id` cells do not count) and the 1,000 rows, while the batch is filled;
- `checkPlan` with the owner's rights read at that moment (see Deviations);
- the two inserts, `tenant.imports` and `tenant.import_chunks`, in the shape of `writeImport`.

Not asked here: whether `records.csv` is on, and the billing stage. S08 asks both.

## What S07 and S08 call

- `prepareBatch(ctx, run, object, pass)`: `ctx` is the job's context (`db`, `tenantId`, `idempotencyKey`), not a `RowContext`; it builds that itself. `run` is `{ projectId, runId, plan, options, after }`, with the run's copy of the plan and the options of `loadMark`.
- **`after` must be kept.** Begin with 0 for each table and pass, then save `batch.after` in the cursor, in the commit of the batch. In pass 2 a row without a reference is marked nowhere.
- **`null`**: nothing left for this table and pass. **`lines: []`**: only skipped rows, or only rows with nothing to write: do not call `handOver` (it throws), settle `skipped`, save `after`, and queue the topic again.
- `skipped`: up to 1,000 rows, each with a reason and issues; one with a `commandId` has an `open` ledger row that has to become `refused`. In pass 2 the record is there already, so `result` stays.
- `rows[].issues` are those of now. A reference may be lost only at the load, because its target was refused; `handOver` does not write them to staging.
- `HandOverRefused.code` is the code the run ends with: `no_access`, `plan_refused`, `outdated` (a row that was to be new has a link by now).
- The ledger's `line` counts from 0, so it is `errors[].row - 2`. `action` stays null until the row is settled. A row handed over again gets a new `seq`, line and import, and keeps its command id and record id.
- `handOver` takes only new command ids and rows that are `open`. Any other rolls the caller's commit back with an error. It does not lock the run or look at `batch_import_id`; the caller does.

Deviations:
- `prepareBatch` runs `checkPlan` itself. A field that became read-only would otherwise only drop out of the header, and its values would be lost silently; the rights a job gets from the shared caches can be 30 seconds old. S08 need not ask it a second time at the hand-over.
- `BatchRun.after`, `Batch.after` and `HandOverRefused` are not in the brief's interface.
- An update whose record is gone or unreadable by now is skipped as `record_gone`, as the reference model of S02 says, instead of being handed over.
- A record changed between preview and load is still written, as S07's `changed_during` expects.
- For a few rows of a batch to be filled, at most 5 pages of 1,000 staged rows are read. A table with many different sets of left-out columns therefore gives smaller batches.

Outside Owns: docs/DECISIONS.md, three lines at its end (rule 1).

Skipped: none; no live check belongs to this step.

Existing code (rule 14): nothing was searched and no dependency added; the step is specific to this platform. Reused: `prepareImport`, `prepareRow`, `loadRows`, `linkedOf`, `bytesOfCells`, `checkPlan`, `targetsFor`, `loadOrder`, `recipientAccess`, `projectOwner`, `enqueueJob`.
