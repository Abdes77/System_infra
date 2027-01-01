STATUS: DONE

# TIMPSS02: Attack cases and matrix first

16 tests for the cases 2, 4, 5, 6, 7, 13, 14, 16 (both halves), 17 and 18, and 108 matrix tests for each of the two parts stand before the code. They fail today because `intake.preview.start` answers 404, and only for that.

Matrix, per part: read (every, own, none) x create (yes, no) x update (every, own, none) x fields (none marked, one hidden, one read-only) x storage (`json`, `table`) = 3 x 2 x 3 x 3 x 2 = 108. Rows in each: a new one, and linked ones to a record of the person, of a colleague and a deleted one.

## Done when

**Typecheck.** `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok in 53.1 s`, exit 0. It does not read test files, so the seven files were also compiled with `tsc` and a throwaway tsconfig: no error in them (errors in older test files were left alone).

**Red.** `node autobuild/steps/timps-gate.mjs red`: `timps-gate red: ok`, exit 0.

**Without the switch.** `pnpm test packages/server/test/isolation/intake.test.ts packages/permissions/test/matrix/part-40-load.test.ts`: `Test Files 2 passed (2)`, `Tests 81 passed (81)`, exit 0. Neither `ready/` folder exists.

**The lines at which each case fails.** From a run of both files with `TIMPS_CASES=all`. Every message is `intake.preview.start: {… "code":"NOT_FOUND","status":404 …}: expected 404 to be 200`; the line is the one of the case that makes the call (`IC` = `packages/server/test/isolation/intake-cases`).

Red: case 7, link to an unreadable record told as a deleted one: `IC/preview.ts:89`
Red: case 13, nothing hidden since the run in `preview.get`: `IC/preview.ts:157`
Red: case 16, `preview.start` from a preview of the configuration: `IC/preview.ts:194`
Red: case 2, an event with the import of somebody else: `IC/load.ts:161`
Red: case 4, field hidden between two batches: `IC/load.ts:122`
Red: case 4, field read-only between two batches: `IC/load.ts:122`
Red: case 4, right to create lost between two batches: `IC/load.ts:122`
Red: case 5, person leaves between two batches: `IC/load.ts:253`
Red: case 5, person leaves while a batch waits for its import: `IC/load.ts:266`
Red: case 6, source id that is the id of a record: `IC/load.ts:299`
Red: case 16, `load.start` from every preview and in a support session: `IC/load.ts:347`
Red: case 17, two members import the same type at once: `IC/load.ts:409`
Red: case 18, restore to a batch written and not settled: `IC/load.ts:500`
Red: case 18, restore to a batch handed over and not begun: `IC/load.ts:500`
Red: case 18, restore to a first batch written and not settled: `IC/load.ts:500`
Red: case 14, file of skipped rows: `IC/report.ts:107`
Red: matrix preview, 108 tests: `packages/permissions/test/matrix/part-40-load.test.ts:239` (78) and `:233` (30, roles whose plan is refused)
Red: matrix load, 108 tests: the same file `:276` (82, previewed with every right first) and `:289` (26)

**Also run on the final files.** `node tools/verify.mjs --only lint` and `--only check`: exit 0. `node autobuild/steps/timps-gate.mjs owns TIMPSS02`: ok. The full `pnpm verify` was not run (out of scope; TIMPSS05 runs it).

## Checked beyond the first 404

A red test only shows its first line. So a simple preview, load and report was written into the product code for a while, the tests were run against it, and it was removed again; `git status` shows no product file. It is no part of this step and proves nothing about the code to come.

- With it all 19 tests of the three groups passed, and all 220 of the matrix file.
- With one fault planted at a time these turned red: ledger not settled before a preview (18, the two "written and not settled" tests), a source id taken as a record id (6), an event trusted by its topic (2), an event that moves any run (2, 17), rights not checked again (4, all three), only the right of the action not checked (4, right to create), support session let in (16, load), cells or headings not neutralised (14), totals of a hidden field or an old reason shown (13), an unreadable record told apart (7, 13; matrix). Matrix only: every batch as `upsert` (9 tests), another code for a refused line (6), `checkPlan` left out at the start (82), rights not judged by the preview (36); these four and "told apart" were run on `json` storage.
- No fault was planted for case 5, for the preview half of 16, or for the test of 18 "handed over and not begun". The reviewer may want to look at these first.
- A fault that ignores `changed_here` stays green: none of these cases is about it.

The matrix file also has two tests that always run and hold the oracle against `records.create` and `records.update` themselves, for every role and row, on both storages.

Deviations:
- `.env.example` got `TIMPS_CASES=` with a comment, and `docs/DECISIONS.md` two lines; neither is under "Owns". `pnpm check` (`env-example`) fails on a variable that is read and not declared there. **TIMPSS12a must remove it with the switch**; its list in the gate does not name the file, but the gate looks at code paths only.
- The preview may answer `update` or `forbidden` for one cell: a linked record the role may read but not own, where it may update its own records only. The dry check does not judge a condition on the record (C8, 5.3). The load must say `forbidden`. Recorded in `docs/DECISIONS.md`.
- "Both storage settings" are `storage: 'json'` and `storage: 'table'` (`rt_sample`) of the imported type. Recorded in `docs/DECISIONS.md`.
- The matrix stages its tables, project and links by SQL: a role may not save a plan that names a field hidden from it, but one may have been saved before.
- `intake-cases/preview.ts` also holds the workspace that load, report and matrix share (`openDesk`), since the list of files leaves no room for another helper.

For later steps: with everything switched on the matrix file took 122 s here against the simple stand-in, about 0.5 s a test. TIMPSS05 and TIMPSS09b add that to the full run.

Skipped: none; no live check belongs to this step.

Existing code (rule 14): nothing was searched and no dependency added. Tests of tenant isolation and permissions are specific to this platform; the helpers of the existing cases were used.
