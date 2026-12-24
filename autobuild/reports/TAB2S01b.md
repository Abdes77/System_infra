STATUS: DONE

The 17 stories are in `packages/server-admin/test/experiments/figure-stories/` (`units.ts` FS01 to FS07, `totals.ts` FS08 to FS10, `verdicts.ts` FS11 to FS17), told through `home.ts` by `tell.ts`. The reference home is `figures-memory.ts`, the test `figure-stories.test.ts`, the stand-in kinds `packages/server/test/experiments/measured-kinds.ts`. No product code was changed.

`node autobuild/steps/tab2-checks.mjs tree TAB1S04b TAB7` → `TAB1S04b, TAB7 in the tree`

## Done when

1. The stories and the faulty homes:
   - `node autobuild/steps/tab2-checks.mjs named 'memory FS01..17: |a faulty home' packages/server-admin/test/experiments/figure-stories.test.ts` → `tab2-checks: 33 tests passed, every asked name among them`
   - `pnpm install --frozen-lockfile` → exit 0
   - `pnpm check:imports` → exit 0, `imports ok: 3923 files, 18849 imports`. It asked for no line in `.dependency-cruiser.cjs`, so none was added.
   - Titles are `<home> FS<nn>: …`.
2. The three phases:
   - `node tools/verify.mjs --only typecheck` → exit 0
   - `node tools/verify.mjs --only lint` → exit 0 (`biome check` on the files of this step printed nothing)
   - `node tools/verify.mjs --only check` → exit 0, `verify: ok in 60.1 s`
3. The lines `Rule 14:`, `Settled details:`, `For later steps:` and `Rules unclear:` are below.

No full `pnpm verify` was run, as the brief says. The tests beside the new files (`kinds`, `gates` and TAB1's `stories`) were run too: 88 passed.

How the numbers were made: the figures were chosen so that they can be worked out from the formula of design 5.2, and were calculated with a scratch script that is my own transcription of that formula. It imports nothing from `@erp/experiment-rules` and is not in the repository. The working is in the comments. The memory home, which does use the package, then agreed with every number the first time it was run.

What each faulty copy of the home is found by (12 copies; the test demands exactly these stories and no other):

| Fault | Found by |
| --- | --- |
| a unit counted twice | FS05 |
| the second total cut like the first | FS02, FS12, FS14 |
| missing units in the totals | FS04, FS13 |
| a lower `seq` wins | FS08 |
| stages before `watch_from`: in the leads, the second total, the guard goals, the split counts (four copies) | FS14 each |
| a dropped version still judged | FS17 |
| no new verdict after a drop | FS17 |
| split counts of the moment of the tick | FS14, FS15 |
| an ended test goes on counting days | FS16 |

Which story tells which rule: F1 FS08, FS11 (two sources); F2 FS02, FS04, FS09; F3 FS01; F4 FS01, FS05, FS07; F5 FS03, FS04; F6 FS06; F7 FS02, FS05, FS12; F8 FS06 (`waits`), FS14 (`watching`), FS16 (ended); F9 FS11, FS12, FS17; F10 FS14; F11 FS14, FS15; F12 FS13; F13 FS11; F14 FS13; F15 FS17.

Not told by any story:
- F2, the length of a goal key and the `:` in it. A home that opens tests through the real start could not store such a test once TAB2S06b refuses it.
- F5, the report of a value that cannot be one, and F14, the alert `experiment_figures_missing`. `FiguresHome` cannot see reports or alerts, so TAB2S04a and TAB2S04c need tests of their own for them.
- F8, that no due units are asked for when the kind has no `measure`. Every test of `FiguresHome` is of the measured kind.
- F15, the test's `rev` as a reason for a new verdict.

Rule 14: nothing generic. The way to tell the stories follows TAB1's `stories/`; the measured kinds are built from `standIns()`; the verdicts of the memory home come from `@erp/experiment-rules`.

Settled details:
- `PlannedUnit`, `HandedRow` and `TestReportLike` were named in the brief but not defined. They are in `home.ts`. `PlannedUnit.version` is the version of the row, so nothing says which one was given for a refusal.
- `open` stores a test exactly as given, past the moves and their checks. Its versions are `a` up to the last one named. FS14 needs this: b has no share in stage 2 and is not dropped.
- `measureOnce` counts units that moved on to the next goal, with a value or as missing. One that is only asked again after 6 hours is not counted.
- `measureTwice`: both slices have read the units and asked the kind before one of them writes. FS05 has two goals at the same hour, so a home that looks at `due_at` alone is found.
- A refusal of `put` is an error with a `code` in lower-case words. FS09 does not ask for a certain code.
- Day 0 lies 28 days before today, with a line in `docs/DECISIONS.md`.
- Shared helpers stand in `home.ts`, because the brief lists the files of the folder.
- FS11 also tells a rate (F13), which no title of the brief covers. FS12 also tells a second lead below zero, FS13 the exact limit of 2 %, FS14 a drop by a guard goal and a broken split since `watch_from`.
- In FS14 the stage since `watch_from` has shares 1 : 1, not the 9 : 1 of TAB3, so the figures are easy to check.

For later steps:
- `FiguresHome` has two optional members more than the brief, both for TAB2S04c: `keptVerdicts(testId)`, the events `verdict` with the oldest first, and `forget(testId)`, which deletes the units of an ended test as the tick does 30 days after the end.
- The verdict group needs `put`, `report`, `keep`, `kept`, `keptVerdicts`, `drop`, `end` and `forget`, so it can be told only when all are there.
- `keep` must follow F15 as a tick does: FS17 calls it two minutes after the last verdict and expects no new one. On an ended test it keeps `figures_closed`.
- `end` ends the test with the outcome `stopped`.
- `measured-kinds.ts` exports `useMeasuredKinds()` (answers the undo), `measuredKinds()` and `answerMeasured(units, answer)`. `measure` is not told the test, so the answers are kept by unit; the home passes the units it opened a test with.
- `tellFigureStories(home, name, groups)` is in `tell.ts`, with the groups `units`, `handed` and `verdict`.
- `settledUntil` is a day, `YYYY-MM-DD`.

Rules unclear:
- The report of an ended test before its first tick: F15 and "The report" can be read as "from the newest `verdict` event, `settledUntil` null", or as worked out with `now = ended_at` while the units are there. The memory home does the second. FS16 leaves `settledUntil` of that moment open, so both readings pass.
- `days` of an ended test without `figures_closed`: the event `verdict` holds none. Taken: `ended_at` minus the start.
- `settledUntil`, "null before the first": the first unit or the first result. The memory home takes the first result; no story tells it.
- F14 while the test is watched: whether the missing units of older stages count. The memory home counts all of them; no story tells it.
- F14, `leadsDiffer` of a winner that became `too_early` or `undecided`. The memory home says false, as the rules do for every verdict without a winner; no story tells it.
- `<goal>:missing` handed in by a caller. Taken from F2 ("only for the source `units`"): refused, FS09. The same for `<goal>:uncut` of a goal that is no amount.

Deviations:
- The two members `keptVerdicts` and `forget`, see above. With the interface of the brief FS17 could not tell whether a drop kept a new verdict, because the report of an open test is worked out at that moment, and nothing could take the units away in FS16. Line in `docs/DECISIONS.md`.
- To know the formula and `TestReport`, sections 3, 4, 5.2, 5.3 and 7.4 of `docs/design/part-43.md` were read; the brief quotes 5.2 and the rules file 7.4.

Skipped: none.
