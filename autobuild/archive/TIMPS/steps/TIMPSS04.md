# TIMPSS04 · The preview job

## Outcome

A run reads the staged tables, says for every row what an import would do and why, counts it, and writes nothing but staging and itself.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the lines Q40.133, Q40.137, Q40.145; the design 4.2, 4.5, 5.3, C8 to C12; reports/TIMPSS01.md, TIMPSS03.md, TIMPSS07.md
- packages/server/src/intake/rows.ts, settle.ts, known.ts, store.ts (`deleteRows`), plan.ts, jobs.ts; jobs/intake-run.ts, intake-propose.ts; procedures/csv-import.ts (`dryCheck`, `importEntities`, `resolveEntities`, `writeRow` with `dry`)
- packages/api-contract/src/contract/intake/projects.ts (`intakeCountsSchema`)

## Owns

- packages/server/src/intake/preview.ts, intake/unused.ts, jobs/intake-preview.ts (new); lines in intake/jobs.ts and intake/store.ts (`RUN_JOBS`, `RunCounts`); packages/api-contract/src/contract/intake/projects.ts (one optional member)
- packages/server/test/intake/preview.test.ts (new); lines in test/isolation-jobs/intake.ts and test/jobs/accounts.test.ts

## Do not change

- settle.ts, known.ts, rows.ts; jobs/intake-run.ts (S08b); T06C's files.

## Interfaces

- Job `intake.preview` on `bulk`, `account: 'drops'`, `dropped: noteDropped('preview')`, built on `workOnRun`. Slices under `SLICE_MS`, progress by `saveCursor`.
- **Before the phases** `settleEarlier`: `wait` is `again` with seconds, never a loop.
- **Phase `clear`**, in pages with its own place in the cursor (a transaction ends after 5 s, a project may hold 250,000 rows): `outcome`, `reason`, `issues`, `record_id`, `source_key` **and `result`** of an earlier run, then `intake_keys` with `deleteRows`. A leftover `result` would keep a row out of every load. Duplicates are marked in pages as well. The page size can be set by a test.
- **`checkPlan` runs at the start and in the last slice** with the person's rights of then. Errors end the run `failed` with `plan_refused`.
- **check** goes through `prepareRow` for **both passes**, T06C's `readRow`, and its dry check with `importEntities(db, type, columns, locked, true)` (without them a required `legalEntity` field, which no plan can fill, would read `required`).
  **A new row is judged as a create and never calls `store.get`**: `writeRow` with `dry` in mode `create`, an update in mode `upsert`. Pass 2 of a new row goes to `dryCheck` itself with `exists: true`: its record is not there yet, so `writeRow` would judge it as a create and miss `required` fields.
  Document tables: `DryRow.documents` gets a stand-in draft `{ values: {} }` for each document this import plans to create, else each of its lines reads `document_parent`. `skip_row` on a reference to the own table skips the row here. A new row gets its `record_id` here (C4), so that references to it resolve.
- `unchanged` compares the link's hash with `contentHash` of the row prepared as a create, also for a linked row; `clears` comes from the row prepared as the update it would be.
- **Counts** by `RunCounts`, plus the optional `clears: Record<fieldKey, rows>` per table: how many updates would empty which field. `identicalRows`, `issues`, `reasons`, at most 10 money fields a table with sums per currency; a foreign currency stands under its own code.
- **`noHome`** exactly as 5.3: tables, columns with a filled cell (`not_in_plan`, `needs_new`), options. A column used as `sourceId`, by a reference, a currency or a `join` counts as used.
- **`unused.ts`**: `unusedOf(tx, project)` → `{ columns: { object, column, filled }[], tables: { object, rows }[] }`: each column with a filled cell that no plan field reads, in a table the plan takes; each table with rows that **no** plan object takes. Left out is only what a person settled in `plan_settled`; there `column: null` settles the table with all its columns.
- The last commit sets `preview_run_id` only when plan version, options and staging are those of the start; else `failed` with `outdated`. A preview never writes a record, a link or a ledger row of its own.

## Done when

- `pnpm test packages/server/test/intake/preview.test.ts` passes: exact outcome, reason and counts for a workbook with references, duplicates, bad values, updates, a changed record (both options), a gone record; only the parent changed is `update`, a parent that came in a later file too; **after a load (`handOver`, T06C's real job, `settleImport`) the same file again, with an empty cell of a field with a default: `unchanged`, and the default stays; another cell of that row changed: `update`, the empty cell clears the default (C10) and is in `clears`; a value dropped for an issue that is valid now: `update`; one that is empty now: `update`, in `clears`**; `row_too_large`; **the plan or an option changed, the row is `update`, not `unchanged`**;
  the `noHome` case of Q40.145 (lead with company, status and source without a field; a table of products), and that table in `unusedOf` until it is settled; cleared fields counted; **a role that may create but not read: new rows `create`, a linked one `record_gone`**; a role without update and a table that refers to itself; lines of a document of the same import; a type with a required `legalEntity` field; a second preview after a load that left `result`; an earlier run with an import at work waits; `outdated` for each of plan, options and staging; cancel; a page size of 7 with a stop in the middle of `clear`; a stop between any two slices gives the same counts
- A count of all rows outside staging and the run is the same before and after
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/accounts.test.ts packages/api-contract` passes; typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS04` passes
- Reviewer's faults, each red: `result` not cleared; `settleEarlier` not asked; `checkPlan` left out at the end; pass 2 not judged, or judged as a create; a new row judged in mode `upsert`; the hash over the cells handed over; no stand-in for a planned document; an unmapped table missing in `unusedOf`; `preview_run_id` set when outdated. A reviewer never runs the full verify

## Out of scope

- The full verify: S05's run covers this step. Procedures (S05); speed at 100,000 rows (S10, but report the time of 5,000 rows).
