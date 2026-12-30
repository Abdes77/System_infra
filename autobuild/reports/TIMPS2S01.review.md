# Review of TIMPS2S01

Two sittings. The first changed four test files and left no report; what it did is read here from the working tree. The second (this one) looked into the red gate, checked those changes and changed no file but this report.

## Why the gate was red, and what made it green

`timps2-gate.mjs verify TIMPS2S01` said "test lost" 226 times. The whole run itself was green: exit 0, 154,094 passed, 89 skipped, tree 351029603863, which holds the first sitting's changes. The baseline `tools/test/count-baseline.json` was older than main's own tests.

The repair is not mine: commit 39921ba261 (08:46 UTC, after the red gate) wrote the baseline anew from that run. The gate passes since. A new baseline can hide a lost test, so I compared the old one with the run again:

- 226 titles missing, in 18 files. The branch changes none of the 18 against its merge base with main (b7b7de539b).
- 179 of them are the same titles, now in the other of `isolation/procedures.test.ts` and `procedures-2.test.ts`.
- 47 have another title. In each of those 16 files I read the list of added titles: every one has successors there, and no file has fewer tests than before (`page-data-chunks` 9 to 89, `overview-refusals` 17 to 35, `signup-code` 7 to 16). I compared titles, not the assertions of those tests.
- No baseline file is missing and no test is newly skipped.

For the next merge: main has changed its own `count-baseline.json` since. Neither side's file is right for the merged tests; it has to be written anew from a green whole run.

## Found and changed (first sitting; checked in the second)

| Where | Problem | Weight | Change |
| --- | --- | --- | --- |
| `test/intake/loaded-run.ts` | A row of a later pass got a `row_no` counted within its pass, not the place in staging of the row it adds to, which `settle.ts` documents | medium: later steps build on it | The place comes from object and key; `loaded-run.test.ts` asserts object, row, line and import of each ledger row |
| `test/intake/loaded-run.test.ts` | Nothing held that the link stays when a row wrote another record | medium | A new test, for the settled and the `settleRun` way |
| `permissions/test/matrix/part-40-undo.test.ts` | A restored reference only had to differ from the imported one: an emptied field would have passed | medium | It must be the old target |
| `intake-cases/undo.ts`, case 5 (two slices) | Jobs defined under the mocked clock stayed registered for the tests after it | medium | Registered again in `finally` |
| `intake-cases/undo.ts`, case 12 (ledger) | A refused row could have been marked undone or kept unseen | low | The state of both rows is asserted |
| `intake-cases/undo.ts`, case 13 (no value, no key) | Only `intake.*`, `job.intake.*` and `notif*` entries were searched: a leak under another name passed | medium | Every audit entry and event of the workspace is searched. The entries of record writes hold values as ever, so there only the source keys are refused |

No title changed. No product code, frozen contract file, dependency or copied file.

## Run in the second sitting

- `red case matrix mark`: ok (18, 54 and 4 fail for the expected reason). `fences`: ok.
- `beside` with the three files of "Done when": ok, 191 tests, with typecheck, lint and check.
- `run TIMPS2S01`: "this tree passed a whole run already", so not run again. `verify TIMPS2S01`: exit 0. It wrote the new `Verify:` line into the builder's report.

## Tried in the second sitting, each put back and compared byte for byte

- `loaded-run.ts` broken in four ways, each red in `loaded-run.test.ts`: the row number counted per ledger row; the link of another record moved; the link version moved by any step; one import for both passes.
- Case 13 with the two calls of the undo left out: the search of the log passes on the real entries of a load, and finds the values in the record entries, so it is not empty.

## Only read

- The rest of `undo.ts`, `undo-mark.ts`, the oracle, the matrix and the mount, against the brief, design 5.6 and `settle.ts`. Nothing further found.

## Not proven

- What the 72 `case` and `matrix` tests assert after the owner's `intake.undo.start` has not run against an undo, since none exists; that includes the changes above in cases 5 and 12 and in the matrix. S05 is the first to run it.
- The builder's report still speaks of 6 tests in `loaded-run.test.ts`, 190 in `beside` and tree 88fcd939d6d8. Now it is 7, 191 and 351029603863.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/SPEC.md`
