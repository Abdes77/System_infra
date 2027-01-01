Changed outside autobuild/ and docs/: packages/server/src/sites/visits/outcome.ts, packages/server/src/sites/visits/steps.ts, packages/server/test/sites/visits/steps.test.ts.

## Found and changed

1. **Small: a step could take the place of an outcome that came before it.** When a step marked its visit while an older outcome of that visit still waited for its job (queue `bulk`), the visit got `signup` for good, although the lead came first. The step's own decision says "first" goes by time and not by whose job ran first, and for steps it did not hold. `markVisit` now takes the earliest recorded outcome of that visit up to the step's time, in the same statement, and the kind of the step only when there is none. A new case in steps.test.ts covers outcomes before, at and after the step, one outside the visit's 30 minutes, and one of another visitor. It fails when the limit to the visit's 30 minutes is taken out. One line was added at the end of docs/DECISIONS.md.

No frozen contract file was changed, by the step or by this review. None of the paths the builder may not change was touched. No file was copied from elsewhere.

## Tried to break, by reading the code and its tests

- **Wrong company**: every statement of steps.ts and outcome.ts carries the tenant of the change; a website of another company is refused before anything is written.
- **A stranger's visitor**: the visitor is looked for at the named site of this company, under the lock; without a site no visitor is kept. Later steps take no visitor from the caller.
- **Twice or lost**: one row for each kind and source, one signup for each subject (lock on the subject), `signup_missing` writes nothing, the job's work and its "done" are one change.
- **A trace after a no**: the step holds the visitor's row before it writes, a withdrawal waits for it and clears it, and a step that waited for a withdrawal finds nobody.
- **Order of the locks**: followed through recordSiteStep, countOutcome, fold, takeBack and recordSiteOutcome. No pair waits crosswise. `for update` in the job is needed (see below).
- **The three rulings from S09**: the fold's own statements never write `outcome`; the mark of a click id goes with advertising alone; `fbclid` alone is `link`.
- **Changed numbers in tests of S09** (10 statements, 22 refs): both follow from the new statement and the four ways of an outcome. Nothing was loosened.

## Worth knowing, not changed

- A signup told of before its page views are folded names an older visit or none, and later steps copy that. The builder says so at the function and in the report; TWS15 has to wait a few minutes.
- A `sourceId` used again for another subject is `repeated`, as the brief wants (once for each kind), so that second subject has no signup or payment. The caller must give the id of the event.
- After advertising alone is taken back, a visit keeps `platform` and the channel `ads`, which may have been read from a click id. They identify nobody, and the ruling names the mark only.

## Run

- On the final code: `pnpm test packages/server/test/sites packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/sites.test.ts packages/server/test/jobs`: exit 0, 61 files, 1,316 tests passed.
- On the final code: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The same tests and packages/server/test/background, started on the builder's code: 81 files, 1,482 tests passed. The change above was made while they ran, so background is not proven for either version alone.
- Broken on purpose and put back, each red in one case: `markVisitOutcome` writing over an outcome (the one the builder had not run against its new case), the job's lock shared instead of alone, and the 30 minutes missing in `markVisit`.

Not run: `pnpm verify` as a whole and the list under "After the review" (the orchestrator's), the other packages' tests the builder names, and the builder's other broken-on-purpose changes.

Verify: exit 0, code 8e9e013f8148e88c, 5930 s, 2027-01-01 19:12 UTC, 1 commands of the brief
