# TIMPSS10b · The way from a file to the report, in one test

## Outcome

One test goes the way a person goes, only through the API and the real jobs: file, proposal, preview, confirmation, load, report. Everything of Q40.143 is proved but undo.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the lines Q40.143, KIMP7, KIMP17; reports/TIMPSS05.md, TIMPSS08.md, TIMPSS08.review.md ("Open", "S10b"), TIMPSS09b.md, TIMPSS09b.review.md
- packages/server/test/intake/{whole-path.test.ts,support.ts,mark-support.ts}; packages/intake-files/test/fixtures

## Owns

- packages/server/test/intake/load-path.test.ts, path-support.ts (new); small repairs at the seams between S03 and S09b, each on a line `Outside Owns:`

## Do not change

- whole-path.test.ts (TIMPS1's: the way before a load).

## Interfaces

- A fixture workbook with at least three tables, references, money in a foreign currency, an unused column, an empty cell of a field with a default, bad rows. A salesperson of a workspace on the CRM template; the model alone is a stand-in.
- **KIMP7**: the test counts each decision the person takes from the file to the finished preview; at most 3. What counts as a decision stands in a comment: a call that carries a choice, not a start.
- **Silence**: a published workflow and a webhook subscription on every record write; 0 runs and 0 deliveries from the import; both for one ordinary save beside it.
- **The person's choice**: a second, smaller load with `setsOff: ['workflows', 'webhooks']`: exactly one run and one delivery for each record. The option is changed back after the start; the run keeps its copy.
- **Both modes**: the second load brings new rows and changed ones of the same table; the test reads from `tenant.imports` that the new went as `create`, the changed as `upsert`.
- **The notice of an end the job does not see** (S08b's review): a load the sweep ends as `stalled`, or one found ended by a restore, sends `loadNotice` too, once, in the commit that ends the run. S08b's files had no place for it. The change goes into `jobs/intake-sweep.ts` (and only what it needs), on a line `Outside Owns:`, with a test in `load-path.test.ts` or beside the sweep's tests, for each of the two ends. If a restore ends the run by itself with no job of ours, say so and leave it.
- **Two open points of S08's review, repaired here** (each on a line `Outside Owns:`, with its test beside the tests of the file):
  - SPEC, "No hash, no lost default": in `intake/rows.ts`, for the preview and the hand-over alike. Test: a load written, ended as `stalled` and as `no_access`, then the same file again by preview and load: the default stays, nothing is in `clears`, the row is `unchanged` the time after. A cell emptied in the file while the link has a hash still clears.
  - A load whose import waits while `records.csv` is off: nothing wakes it and the project stays blocked for up to 7 days. The sweep ends it as `imports_off`, through `finishLoad` like every other end, with its rows settled. If it cannot be done safely in `intake-sweep.ts`, say why and leave it.
- What S11 needs to go the same way (the workbook, the people, the fingerprint of the workspace) stands in `path-support.ts`; S11 imports it and changes nothing there.

## Done when

- `pnpm test packages/server/test/intake/load-path.test.ts` passes, with exact records, counts, sums, report and decisions
- `pnpm test packages/server/test/intake packages/server/test/isolation/intake.test.ts` passes
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS10b` passes
- The report has `Seams:` (what did not fit, and the repair, or `none`) and `KIMP7:`
- The reviewer reads whether the test asserts records and not only answers, and plants one lost reference and one noisy write. A reviewer never runs the full verify

## Out of scope

- Undo and KIMP6 (S11). The full verify: S13's run covers this step.
