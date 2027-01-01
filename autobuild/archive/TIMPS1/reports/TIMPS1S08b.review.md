# Review of TIMPS1S08b · What a person settled, the model leaves alone

The two repairs the brief asks for are made, and one missing check was added. I found no way for a turn to change something settled. No frozen contract file changed, none of the paths closed to the builder, no file copied from elsewhere.

## Repaired

1. **Asked for, medium: `settled_by_person` came also when the model only agreed** (`keepSettled` in `packages/server/src/intake/plan.ts`).
   - Something settled that the answer leaves exactly as it is now stands neither in `taken` nor in `dropped`.
   - A column nobody settled that the model agreed about stays in `taken` when its table goes back. Before, it was named `table_kept`, although the plan held just what the model wanted.
   - Tests, red before: one through the procedures, two of `keepSettled` by itself, and a new condition in the test with made-up plans.
2. **Asked for, medium: a corrected type settled its columns as left out** (`settledNow` and the new `freedByType` in `packages/server/src/intake/store.ts`).
   - In a save that gives a table another type, a column that had a field and has none afterwards is not settled. An earlier settlement of it goes, unless `checked` names it.
   - Two choices beyond the words of the brief. A column that only gave the currency of an amount is free too, for it loses its place the same way. A column that became the own id in that save is settled, for it was given a place.
   - Tests, red before: one through the procedures, in which the next turn maps such columns, and one of what the save settles.
3. **Low: a condition without a test.** `readerOf` without `isId` left all tests green. The case, a column with a field that also becomes the own id, is now in a test.

The comments of `dropped` and `save`, the row in `docs/ARCHITECTURE.md`, the lines of the step in `docs/DECISIONS.md` and the builder's report say the same as the code now. In that report I also changed `Verify:`, `Added to verify:` and the text for the chain session.

## What I ran

- `pnpm verify`, whole, after the last change of code, on a new test database: exit 0 in 3043 s, 95,219 passed, 63 skipped, none failed. The copy is refreshed. `timps1-gate.mjs verify`, `report` and `fences`: ok.
- `settled.test.ts`: 31 passed. With the five files of the brief and `export.test.ts`: 202 passed. This was before the last addition to `settled.test.ts`; the whole run came after it.
- `isolation/procedures.test.ts` and `packages/api-contract`: 631 passed. `timps1-gate.mjs cases 1 3 16`: ok.
- `--only typecheck`, `lint` and `check`: exit 0. `check` again after the builder's report was edited.
- `timps1-gate.mjs added` answers 0.0 s now, because the test file is committed. The 8.6 s are the time of `settled.test.ts` in the copy.

## What I tried

- **Both refusals taken out**, one at a time: without `keepSettled` in `keep` 11 tests fail, without the check in `savePlan` 1.
- **11 other conditions taken out**, each put back. Seven are in the two repairs, four in the builder's code: `match`, `isId`, what a reference leads to, and the emptying by `ends`. Only `isId` stayed green, see point 3.
- **40,000 made-up pairs of plans** instead of 300, and another seed: nothing settled changed, no plan had an error, every word in `dropped` was true. It took 40 s, so it is not kept as a test.
- **Speed:** comparing 100,000 columns with a plan of 480 kB takes 59 ms, inside the transaction of the save.

## What I only read

- Every caller of `savePlan` (the procedure `save`, `keep`, the job `intake-propose`) and every other place that writes the plan or its lists: none goes round the check. The version is compared under the lock before the settlements are.
- Each member of `planSchema` against `readerOf`: all are in the answer for a column or for the table. A repeated column name means one column everywhere.
- The migration, the restore hook's test, the export and the erasure. K1's fingerprint I did not look at; that sentence of the report is the builder's.

## Left as it is, for the chain session

- **Freed columns may not be asked about.** The model asks only about tables still in `stillToAsk`. With an empty list a freed column is not asked about, and `open` does not name it: only `issues` does, as `column_not_used`. A test shows it. The builder's report says what a screen has to do.
- **The same trap in two other saves**, which the brief does not name:
  - A person takes a table out and puts it in again with another type in a later save: its columns stay settled as left out.
  - A person corrects the type of `firms`, and the reference to it in `people` has to go because it no longer fits: that column counts as left out, because the type of `people` stayed.

  In both the person can still map the columns; only the model does not.
