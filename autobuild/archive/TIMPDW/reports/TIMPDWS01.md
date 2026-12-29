STATUS: DONE

Step TIMPDWS01, "What exists, and its tests first". Two new test files, 29 cases, no product code changed.

T09F: 82fc9a38be17e9e88218fce5cc7657a5e52c074e, not in main; it changes only `parseCsv` in `csv-import.ts` (an optional `maxRows`: signature, comment, `endRow`, the `while` condition) and nothing in `records-import.ts`. It touches none of the lines named for S02 below.

Unmerged: looked at on 22 December 2026 against `origin/main` (691aa9ae): all 132 `origin/claude/final-build*` branches (this track's own among them) with the brief's loop, and the files of the 5 open pull requests (50, 90, 98, 105, 107). With a change of the three files: t09f (`csv-import.ts`), and t02b, t07c and tfx2 (`connections.ts`), which the brief records as merged and from before the history was cut. No branch the loop could compare changes `records-import.ts`, and none of the 5 pull requests changes any of the three files. 31 branches have no merge base with main, so the loop could not compare them; the brief records them as older than the cut, which I did not check further.

## Done when

**Every `IV` and `II` case fails by an assertion of its own, every `IVC` and `IIC` case passes, none is skipped.** `node autobuild/steps/timpdw-checks.mjs version red` answered `timpdw version red: ok` (exit 0): 29 cases, 19 failed, 10 passed.

**One line per failing id.** What each saw instead (the order of the assertions decides which one is reported first):

- IV-01 fails: the stored name is "Same 1 by the file" instead of "Same 1 by the person"; the person's edit is overwritten
- IV-02 fails: a deleted record answers `id_taken` at field `id` instead of `not_found`; an id that is gone from the database is created as a new record at version 1
- IV-03 fails: `id_taken` at field `id` instead of `not_found`
- IV-04 fails: all nine lines are written (`updated` 9, no error) instead of nine `invalid_row`
- IV-05 fails: one record is created in both cases (empty id cell, no `id` column) instead of `invalid_row`
- IV-06 fails: two records are created instead of two `invalid_row`
- IV-07 fails: both lines are written (`updated` 2) instead of two `conflict`
- IV-08 fails: both lines are written (`updated` 2) instead of `conflict` for the one 51 versions behind and a merge for the one 50 behind
- IV-09 fails: the history row's `base_version` is null instead of 1 (both values do stand today)
- IV-10 fails: `KLOST: 500 cases, seed 20261222, 160 edits lost, 0 records created`; 160 lost instead of 0
- IV-11 fails: the line is written (`updated` 1) instead of `out_of_range` at `expectedVersion`
- IV-12 fails: `promise resolved "'created'" instead of rejecting`, with `dry` and without
- IV-13 fails: the blank lines are skipped without an error instead of `invalid_row`
- II-01 fails: a record with B's record id is created in A at version 1 (B itself is unchanged)
- II-02 fails: the person's edit is overwritten (version 3, "k1v by the file"); the deleted record answers `id_taken` instead of `not_found`

**The lines of the two files S02 will touch** (numbers of this tree; both files are the same on `origin/main`). T09F at 82fc9a38 touches none of them; it changes lines 59 to 76 of `csv-import.ts`.

- `packages/server/src/jobs/records-import.ts`
  - 89 to 94, `Line`: the optional `version`, and the comment above it
  - 123 to 132, `lineOf`: reads `version`; a present one that is no safe integer of 1 or more makes the line unreadable, `commandId` kept (`commandIdsOf`, line 184, counts with it)
  - before 368 (`isBlankRow`): a version on a blank line or in mode `create` is `invalid_row`
  - between 371 (`readRow`) and 372 (`parsed.errors`): a version without an id is `invalid_row`, otherwise it goes onto `parsed`
  - 378, the call of `writeCommandRow`, needs no change; the header comment (lines 1 to 27) must stay true
- `packages/server/src/procedures/csv-import.ts`
  - 208 to 213, `ParsedRow`: the optional `version`
  - 323, the `row` parameter of `writeRow`; 355, the `row` parameter of `writeCommandRow`
  - after 328 (`existing`), before 329 (`options.dry`): a version and no readable record throws `NotFoundError`
  - 333, `expectedVersion: existing.version`
  - 312 to 318 and 343 to 350, the comments of the two functions
  - `rowErrors` (293 to 304) needs no change: it already gives `not_found`, `conflict` and `out_of_range` at `expectedVersion`

**Typecheck, lint and check exit 0.** `node tools/verify.mjs --only typecheck`: `verify: ok in 55.3 s`; `--only lint`: `verify: ok in 7.6 s`; `--only check`: `check ok: layout, pins, …, selftest`, `verify: ok in 83.2 s`. `packages/server/tsconfig.json` includes only `src`, so this typecheck does not read test files; I ran `tsc` once on the two new files with the base configuration and it reported no error in either.

**The report.** `node autobuild/steps/timpdw-checks.mjs report TIMPDWS01` answered `timpdw report TIMPDWS01: ok` on the draft; `untouched` answered ok too.

**No full verify.** A full `pnpm verify` cannot exit 0 after this step, because the 19 new cases fail on purpose. It was not run and is not claimed.

## Notes

- IV-10 took 12.1 s in the gate's run (10.6 to 12.1 s over four runs), under the 20 s aim: 500 lines in 5 imports of 100, one job run each. 100 lines, because an import keeps only its first 100 row errors and the test reads the outcome of every line.
- To see that the cases can be met, I put a change of S02's shape into a scratch copy of the tree outside the repository and ran the two files there: 29 of 29 passed, `KLOST: 500 cases, seed 20261222, 0 edits lost, 0 records created`. The copy is deleted. S02 still has to do its own work and proof.
- Code search (builder rule 14): not needed, the step holds only tests of the platform's own import.

Deviations:

- Three cases ask a little more than their line in the brief, each within the spec: IV-02 also has a record that is gone from the database altogether (today the line creates it); IV-08 also has a line 50 versions behind, which must still merge; IV-13 also has a blank line with `version: null` (Q40.600: anything else in its place makes the line invalid).
- `csv/import-version.test.ts` calls the job's handler directly, as `limits/import-job.test.ts` does for single runs; the isolation file runs the job through the queue. `closeJobsHarness` closes both files as asked.

Skipped: none.
