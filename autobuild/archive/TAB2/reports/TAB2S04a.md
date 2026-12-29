STATUS: DONE

# TAB2S04a: From totals to a verdict, the pure part

New: `packages/server/src/experiments/reading.ts` (the interface of the brief) and `packages/server/test/experiments/reading.test.ts` (28 cases). Wired in `packages/server/src/experiments/index.ts`. Tree check before the work: `node autobuild/steps/tab2-checks.mjs tree TAB1S06 TAB7` printed `TAB1S06, TAB7 in the tree`. `TestRow` of row.ts matches the brief.

## Done when

1. `node autobuild/steps/tab2-checks.mjs named 'FS02|FS04|FS11..17|watching sees only stages after watch_from|watching filters all four places|a dropped version leaves the challengers and stays in the stages|both totals hold the same units' packages/server/test/experiments/reading.test.ts`
   printed `tab2-checks: 28 tests passed, every asked name among them`.
   The listed cases beside the stories are in the same file: goals with equal hours; null at 6 days 23 hours and at 7 days; -1, 0.5 for a share, 12.5 for an amount; a drop in the middle; rates over 6, 7 and 28 days; `complete` with and without waiting units; every value of `waitingFor`; `settledUntil`; sizes 199, 200, 850; an ended test on day 5, on day 20 and after its units are gone; keys of 72 and 73 characters and one with `:`.
2. `pnpm check:imports` printed `imports ok: 3928 files, 18879 imports`.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exited 0. The full run is below.

Extra check, not kept in the tree: a copy of the frozen memory home whose measuring, report, keep and split counts called the new functions passed all 17 figure stories (`Tests 17 passed (17)`). The copy and its test file were deleted afterwards.

Verify: exit 0 in 1295 s

A first full run failed at one test only: the list of public names of `@erp/server/experiments` in `packages/server/test/experiments/kinds.test.ts`. The new names were added to that list as single lines; nothing else in it changed. The run above came after that.

Deviations:
- `packages/server` got a second dependency, `@erp/ads-signals` (package.json, one line in `.dependency-cruiser.cjs`, pnpm-lock.yaml). `verdictOfRates` refuses `maxDays` below `compareRates.minDays`, and `@erp/experiment-rules` does not export that number; importing `DEFAULTS` avoids a second copy of it. `@erp/experiment-rules` was already there.
- `kinds.test.ts` (outside "Owns"): the export names, as above.

Skipped: none.

Rule 14: nothing generic. All that decides is `verdictOf`, `verdictOfRates` and the types of this repository; nothing was searched outside it.

Settled details:
- An ended test is not `watching` (F9 as written). So its live `leads` and its `figures_closed` are computed over all of the test, also when it was watched until its end. A test ended as `returned` can therefore show other leads, and another verdict, than the watching view just before the end. No story covers this case; the reviewer may want to look at it.
- Of an ended test, `closed.event = 'figures_closed'` always speaks (state, winner, drop, leadsDiffer, days, complete, settledUntil). `closed.event = 'verdict'` speaks only while there is no unit to work from (`own` is null, or `own.newest` is null).
- `tooManyMissing` is true whenever more than 2 % are missing, whatever the verdict says.
- `settle` with `goalsDone` past the last goal adds nothing and gives `dueAt` null. A value for a `rate` goal is taken when finite and at least 0.
- A rate test with `maxDays` below 7: `too_early` while `days < maxDays`, then `undecided`.
- `days` is never below 0; a draft has 0.
- Goal key length is counted in characters (code points).
- A guard goal of measure `rate` is left out of `guards`.

For later steps:
- `ReadingInput.own`: `waiting` counts all counted units with a `due_at`. `oldestWaiting` is the oldest `seen_at` of the counted units whose WINNER goal is not settled, which is not the same set. `newest` is over all counted units. Pass `own: null` for a test whose units the engine does not measure; `settledUntil` is then null.
- `closingDetail(input)` ignores `input.closed` and works from the figures. Call it with the ended `TestRow` while the units are still there.
- `drop[].goal = i + 1` counts in `guards` without any `rate` guard; no kind has one.
- `settle` gives `adds` without `stage` and `version`; the home takes them from the unit's row and uses source `OWN_SOURCE`.
- `verdictChanged(kept, next)` accepts the `detail` of a `verdict` event as it comes back from the database.
- `readingOf(...).verdict` is the whole `Verdict` with `leads`; the `verdict` event keeps `state`, `winner`, `drop`, `leadsDiffer` of it. F15's "only when something changed" and the five minutes are the tick's.
