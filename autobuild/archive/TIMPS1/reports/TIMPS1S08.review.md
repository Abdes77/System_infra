# Review of TIMPS1S08 · The model settles what the rules left open

One fault repaired and one missing test added. No frozen contract file changed, none of the paths closed to the builder, no file copied from elsewhere.

## Found and repaired

1. **SHOULD, medium: the limit of bytes of a turn was no limit** (`tablesToAsk` in `packages/server/src/intake/store.ts`, called in `packages/server/src/procedures/intake/plan.ts`).
   - The brief asks for "a limit of bytes in all", and the documents say 8 MB. The number of rows was worked out from the average row of a table, so a file whose first rows are the long ones was read far over it, inside a request.
   - Measured with 2 tables of 100,000 rows, the first 1,000 of 19 kB each: 38.5 MB were read. Now it is 8.4 million characters, within the limit of 8,388,608 bytes.
   - The bytes are now counted on the rows themselves. What is too much is taken off the tables with the most bytes, so a small table stays whole.
   - Cost: 70 to 85 ms instead of 59 to 68 ms for 20 tables of 10,000 rows, and about 170 instead of 130 ms in the case above.
   - A new test covers the limit, which table is cut, and that the turn hands the limit on.
2. **SHOULD, low: a rule without a test.** `saveToAsk` refuses when another turn was faster, so that the list of a failed turn does not take the place of a newer one. With that line taken out all 42 tests stayed green. The case is now in the test of the second call.

Also changed: one line at the end of `docs/DECISIONS.md`. In the builder's report, the lines `Verify:` and `Added to verify:` and the sentence that says whose run they are of.

## What I ran

- `pnpm verify`, whole, after the last change of code: exit 0 in 3065.8 s, 91,847 passed, 63 skipped, none failed. The copy is refreshed; `timps1-gate.mjs verify`, `report`, `cases 1 3 16` and `fences`: ok.
- `propose.test.ts` (43 tests), `isolation/procedures.test.ts` and `packages/api-contract`: 11 files, 673 tests passed. Before the whole run also `plan.test.ts` and `propose-job.test.ts`: passed.
- `--only typecheck`, `lint`, `check`: exit 0, after the reports were edited, apart from this file.
- `timps1-gate.mjs added` answers 0.0 s now, because the test file is committed. 15.7 s is the time of `propose.test.ts` in the copy.

## What I tried

- 17 changes to the builder's code, one at a time, each put back. 16 made a test fail; the 17th is point 2. They covered:
  - who may be asked: the feature, `useAi`, the preview, `nothing_staged`, `no_plan` in two ways;
  - the judging of the plan before and after the turn, and the list compared in both saves;
  - what is open afterwards, `checked` in two ways, the filter of the marks;
  - the usage counters, and "nobody could be asked".
- 3 changes to my own repair, and the line of point 2 again: a test fails for each. One of the 3 was not caught at first, so I turned the order of the tables in the test round.
- My first form of the repaired query ran into the 10 s limit of a transaction at 200,000 rows. The measurement showed it, no test would have. The form in the tree is the one measured above; there is no test of its speed.

## Only read

- `ai-map.ts`, `ai-map-open.ts` and the merging half of `ai-map-answer.ts`, the contract file, `startCollect`, `startPropose`, the restore hook, and the inputs of the isolation tests.
- The change of `timps1-gate.mjs` in the diff is not the builder's: it came with commit 7f2c2e8ec, before the step's own.

## Left as it is

- A person agrees to an order of day and month between two turns: a later turn may still ask the model about it and turn it round. It is then in `taken`. The brief keeps the list opaque and lets nothing else go with it, and point 4 of the contract in `ai-map.ts` allows for it. A screen should show such an entry.
- When little of the 20 s is left after reading, the turn is still made with that little, and its tables count as asked. The reading took under 0.2 s in every measurement here, so I did not add a lower limit.
- When a whole call throws, `dropped` names every table of the project, also those settled in earlier calls, because the list may not be looked into.
