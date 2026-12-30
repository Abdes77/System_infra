# TIMPSS09, review

Two leaks of stored values repaired, one duplicate removed. No other fault found in the step.

## Repaired

1. **A stored sum outlived the right to some of its records (medium to low; the limit the builder named).** I decided it is a leak worth closing: the brief's rule is that a run says what the rights of now allow, and `written` holds stored values. Only the project's owner could see it, and it is a sum of amounts they could read when the load ended, so not high.
   - A sum read with a conditional right now keeps a hash of that right (`readBy` in `counts.totals`; `readKeyOf` in `intake/preview-read.ts`, kept by `verifySlice` and `reportOf`). `runsShown` answers `written` to a person who may read every record of the type, or who has that same right; else null. `source` stays. `readBy` is never answered.
   - The key is that of the first slice of a table, so a right that narrows between two slices is covered too.
   - A right that follows links (`via`) depends on the rules of other types: there any change of the person's rules makes the sum null.
   - Tests: "are told only while the person may read the records they were made of" and an addition to "go on from the cursor slice by slice …" (`report-parts.test.ts`).
2. **A currency only the records hold stayed named when its sum was withheld (low).** Such a line has `source` 0, so to a person who may only create it still told that a stored amount in that currency exists. It is left out now. Test: "is named only to a person who may read the sum", all four procedures (`run-hidden.test.ts`).
   - Side effect: a currency whose amounts in the file add up to exactly 0 is left out too in that case.
3. **Duplicate:** `PROBLEM_COLUMN` stood in `report.ts` and in `collect.ts`, which writes and reads the same file format. `report.ts` uses that of `collect.ts` now.

Files: `packages/server/src/intake/preview-read.ts`, `packages/server/src/intake/report.ts`, the two test files, one line in `docs/DECISIONS.md`. No protected path changed.

## Left as it is

- **A record handed to somebody else, with the person's rights unchanged, is still in the sum (low).** The sum is of the moment the load ended. Exact would be to read every written record again for each answer. No step needs to take this up unless the owner wants it.
- **`neutralise` knows no leading blank and no full-width sign.** I ran it: `=`, `+`, `-`, `@`, a tab, a carriage return, and a sign behind `;`, a tab or a line break get the quote; ` =1+1`, a no-break space before `=`, and `＝ ＋ － ＠` go out as they are. The file of skipped rows does what every CSV export here does. `procedures/csv-import.ts` is protected and shared (T06C), and `collect` relies on `restore` as its exact reverse, so a change belongs in a step that owns it, for all exports at once. Whether a given spreadsheet runs these I did not test.
- A person who can still read a type but no more import into it sees no totals of it: `targetsFor` lists import targets only, as in `preview.get`. Too little, never too much.

## Faults planted

One at a time against the two test files of the step, each removed.

| Fault | Red |
| --- | --- |
| `runs.get` answers the stored counts | 8 tests |
| The header not neutralised | "holds the cells and headers of the source …" |
| **The sums read with a system store, planted as named** (`createRecordStore` with `systemPolicy()` in `verifySlice`) | "are what the records hold now, or null …" |
| A row in no count | "keeps what has no home, and counts a row …" |
| The notice in a commit of its own | "is written with the end and only with it …" |
| The cancelled newer preview not seen | "are gone after a newer preview that was cancelled half way …" |

My own, red: the cells not neutralised, no `dedupeKey`, a cancelled load told, the cursor of a page lost, the right not compared, `readBy` not kept, the right of the last slice kept, the currency still named. One stayed green: `readBy` not taken off in `runsShown`; the contract's schema strips it as well, so nothing gets out.

All but the last two rounds ran before repair 2; "the right not compared" was run again after it.

## Checked by reading

- **Runs in answers:** the four procedures are the only ones that answer `counts` besides `preview.get`; `projects.list` answers none. Events and audit entries hold ids and numbers.
- **`rows_gone`:** the transaction is read committed, so the second question after the rows are read does see a run that began meanwhile. Marking staging stale (erasure) also gives `rows_gone`.
- **Counts:** `ENDED` gives every staged row exactly one end, and the page of skipped rows uses the same expression.
- **Notice:** one key per run whatever the kind, to the project's owner only; a cancel wins inside `moveRun`.

## What S08 must know

- Keep the whole `VerifyCursor`, now with `readBy`; hand `reportOf` the last one and write its counts **as they are**. Counts rebuilt without `readBy` answer `written` as null to everyone with a conditional right.
- `verifySlice` needs the rights read anew for each slice; `loadNotice` gets the run that `moveRun` answers, in the same commit.
- A row `prepareBatch` skips needs its `result` and reason, else it counts as `not_reached`.

## What S09b must know

- `report.get` must go through `runShown`, never `reportOf` or `runView`: the brief of S09b names `reportOf`, which only makes the counts and holds `readBy`. Its test of a field hidden after the load should also take away the right to some records.
- `report.skipped` is `skippedPage`, which asks `ownRun` itself. A page is one table, so two tables with skipped rows are at least two pages.

For S13a: the two test files have one new test each for `tools/test/count-baseline.json`.

## Checks, after the last change

- `pnpm test packages/server/test/intake packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/notifications packages/i18n`: 148 files, 8408 tests, all passed. This holds both test commands of "Done when".
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps-gate.mjs owns TIMPSS09`: ok.
- The full verify was not run (`_common.md`).

## Not checked

- The parts inside the real job and behind `report.*`: neither exists yet. The attack case `report:14` runs in S09b.
- How long the reading back takes at volume (S10).

Copied files: none, so no row in `THIRD_PARTY.md`. No frozen contract file changed.
