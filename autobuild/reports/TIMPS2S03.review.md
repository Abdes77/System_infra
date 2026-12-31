# Review of TIMPS2S03 · The undo job, and records the import created

No fault found in the source; `packages/server/src/**` is unchanged. Seven conditions of the code were held by no test. Each has one now, and each of those tests was seen to fail with its condition taken out.

## Found and changed

All in `packages/server/test/intake/undo-created.test.ts` (46 tests before, 52 now) and its `undo-support.ts` (a field for a unit, the role `placed`, `moveOwner`).

| # | Condition without a test | How serious if it were lost | Test |
| --- | --- | --- | --- |
| 1 | The link asked for a row must be a link of this very record (`writtenRows`) | High: a record a person changed would be deleted when the link of its source key names another record at the same version | "a link of the row that is another record's by now says nothing of this one" |
| 2 | 1,000 later writes or more are a change (`WRITES_SINCE_MAX`) | High, rare: a person's save after 1,000 writes of the system would be unseen and the record deleted | "more later writes than are asked for are a change, …" |
| 3 | The loop over a page ends when the runner cuts the slice off (`signal.aborted`) | Medium: the old slice would go on deleting beside the next one | "a slice that is cut off deletes nothing more, and records nothing" |
| 4 | Attributes (units) of the moment, not only roles (`createAttributeCache` in every slice) | Medium: rights up to 30 seconds old | "the unit of the owner is that of the moment too" |
| 5 | The final counts come from the ledger, not from the sum of the pages | Low: wrong numbers. The test there compared with `toMatchObject` and `kept: {}`, which any `kept` passes; it is `toEqual` now | "counts records, not rows, and no record twice in a page" |
| 6 | Runs of kind `files` count as the intake's own, as those of kind `people` do | Low: the record would be kept | "what a run of kind files added …" (the test runs for both kinds; it now sets the link back, so that the ledger alone decides) |
| 7 | `settleRun` gets the time left of the slice | Low: a slice of a large load could run past the limit | "settles no longer than a slice lasts" |

No test was loosened or removed.

## Tried

35 changes to `undo.ts` and `intake-undo.ts`, one at a time against `undo-created.test.ts`, the files put back after each and compared by hash at the end. 23 failed a test as the builder left it (one of them, the key of a page, only because it broke the statement as a whole, so it proves little). The seven above fail one now. Five passed:

- `carriedOut` asked at the start of a page, tried against the new tests too: as the builder's report says, the question at the end of the page gives the same answer for created records. S04 needs it and should bring its test.
- Four that I judge, from reading, to change nothing that can happen; tried against the builder's tests only. The state of the run in `unsettledRun` and in `loadBehind`: a unique index allows one active run a project, and that is the undo. `state = 'written'` in `record`: the project is locked and no other undo is active. The wait after a `settleRun` that did nothing: the wait of 300 s for an import comes first.

`linkVersion === now` left out fails only the case in which the owner used the undo's id themselves; for ordinary records it saves a question and changes no answer.

## Ran

- `timps2-gate.mjs beside` with the five files of "Done when": exit 0, 205 tests passed.
- `timps2-gate.mjs green mark`: ok. `red case matrix`: ok (18 and 54 expected red). `fences`: ok.
- The whole verify was started with `timps2-gate.mjs run TIMPS2S03` as the last command, since test files changed. I did not wait for it and do not know its result.

## Only read

- The brief, design 5.6, 4.5 and C19, `settle.ts`, `intake-sweep.ts`, `mark.ts`, `remove`, `withCommand`, `isPointedAt`, `liveAmong`, `versionOfCommand`, `writesSince`.
- Tenant boundary: every statement of `undo.ts` names the tenant, the load must be one of the same project, and links go in this project only. `undoesRunId` is not in `runView`.
- Audit entries and events hold ids, codes and numbers; `removed`, `restored` and `kept` are in `COUNTS_OF_ALL`.
- The daily sweep leaves the ledger of a load while an undo of it is active.
- The builder's deviations: each is in the report or in `docs/DECISIONS.md`, and I agree with them. The builder changed no protected path and no frozen contract file; neither did I.
- No copied file, so no row in `THIRD_PARTY.md`.

## For later steps

- A load whose record a later load changed under the same source key: the link is at the record's version, so the undo of the earlier load deletes the record. The brief says so, and only `newer_run` of S05 prevents it. S05 must have that refusal before anything can start the job.
- `counts.undo` of a cancelled undo stays the sum of its pages. With the `update` rows of S04 one record can stand in two pages, so S04 should look at that number.
