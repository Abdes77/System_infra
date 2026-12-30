STATUS: DONE

TAB4S03d, a kind's own past figures, so that the AI can start the first test. `P` is packages/server-admin/src/experiments/propose, `T` is packages/server-admin/test/experiments/propose. New: packages/server/src/experiments/propose/past.ts, its test, T/past.ts, T/first-test.test.ts.

Verify: exit 0 in 4336 s

## Done when

The gate's own command, `node autobuild/steps/tab4-checks.mjs tests --attacks '10,16' packages/server-admin/test/experiments packages/server/test/experiments packages/api-contract-admin` -> `tab4-checks: 1659 tests passed, with every story, attack and count asked for` (exit 0). During that run one loop variable in past.test.ts was renamed (`of`, which the import check cannot parse); the file was run again afterwards: green.

- Each row of the table at its border; 5,000 and 4,999 units in 5 days; the goal of 30 days with 31 and 60 days and a millisecond more; 1,000 generated samples against `figuresOfSample`: packages/server/test/experiments/propose/past.test.ts. `fewer` is not an answer of `pastFigures`, which does not know the ended tests: its case is in first-test.test.ts.
- Both homes through `runProposalTick` (T/first-test.test.ts): `written` with `basis` `past` in the row, in the list and with the days in the request; `too_few` with `no_forecast` without the function and for each of the eight codes; a report for `malformed`, `failed` and `slow` only. `past` is not called: 50 ended units; TAB2's read throws; measured revenue with payers and without (49 signups, so the flag alone would have asked, and `baselineOf` is read beside it); from the start of a test over three rounds of tick and pass.
- Nine pairs of 0, 49, 50 against 0, 40, 500: "uses one source, whole", both homes: `basis`, `n`, `littleHistory` and both days are those of that source worked out alone. "uses the kind's after a test that showed nothing".
- Ten times what is normal, and a tenth: "takes the longer time when its goal expects another mean than is normal", with the forecast of the goal's own baseline beside it.
- The verdict does not know `past`: "has the goals, the verdict and the report it has without them, and asks for none": goals, stored forecast of the start, totals, `verdictInputOf`, verdict and report are equal, and the same input with the past mean as baseline is `no_difference`. Planted figures and a mark in message, name, code and stack of the kind's error: "is in no request, total, report or row", "in its error is in no log, report or row"; for a tenant the audit and outbox rows are read too.
- Two tenants side by side: "each get the reader and the answer of their own" (barrier inside `past`, the tenant asked of the reader's own database), "wait for no other, and neither does the watch, when one gives no answer".
- Do the cases bite: eleven single changes of the source, each tried and put back (revenue asked for, no refusal of a little history, no `fewer`, the goal handed over itself, `n` of the other source, always asked, a throw not caught, one of the two forecasts only (two), results without the proposal's days, written again each pass): each turns at least one case red.
- `git diff --name-only` names no file of TAB2 the brief lists.
- docs/DECISIONS.md: `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'section 17 of the requirements wins over design 5.4' 'past figures of a kind count for the forecast only'` -> `docs/DECISIONS.md has 2 texts`.
- `node autobuild/steps/tab4-checks.mjs needs TAB2` -> `TAB2 merged`. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> `verify: ok` each. Also packages/server-admin/test/tenant-access, packages/server-admin/test/gate and packages/server/test/ai/model-callers.test.ts: green.
- The full `pnpm verify` was not run by me (TAB4-common.md: the track session runs it), so `verified` and `report` of the gate were not run either.

Rule 14: nothing searched outside the repository, nothing copied, nothing added: the step is specific to this product. Reused: `figuresOfTotals`, `forecastOf`, `draftForecast`, `baselineSince` of TAB2, `answerOf`, `throttledReport`, and zod for the shape of the answer.

Deviations:
- P/runner.ts changed, which "Owns" does not name: `afterWritten` keeps the forecast with its `basis`, for `too_few` and for a row that stays `written`, because nothing else stores it before the start. It is written again only when the days or the basis changed.
- results.ts changed in more than one line: the proposal's forecast has to be read with the reason and handed to the sentence (about 15 lines).
- P/home.ts did not have to change.
- The start of the AI does not exist yet (TAB4S04b, S05c), so the cases on started tests make the draft and the start themselves, with the goals the kind gives, and move the proposal to `started`.
- Existing tests changed. T/worth.test.ts, three expectations: `worthStarting` answers `basis`, `n` and `littleHistory` too, and a `written` row now holds its forecast where the test expected null. T/isolation.test.ts: `barrier` moved unchanged to T/tenant-support.ts, so that there is no second copy. T/ended-tests.ts: its proposer has a name, `wordsProposer`. The exact list in kinds.test.ts grew by `forecastOfPast`, `pastFigures`, `pastWindow`.

Skipped: none.

Settled details:
- `n` and `littleHistory` of the chosen source stand in the answer of `worthStarting` and are not stored: the brief also says that no row holds a past figure but the days.
- 1 to 49 ended units, or as many signups, now start nothing (order 632), and the model then reads "Not known." instead of days made from them.
- `past` has 5 seconds of its own after those of TAB2's read, so a silent database and a silent kind together cost 10 s for each of the question and the answer.
- The kind gets copies of the goal and the window. A goal known only after 180 days or more is never asked for: its window is empty.
- `fewer` cannot come up while TAB2's border and ours are both 50: with a little history the ended tests have at most 49. The comparison stands all the same, as order 632 says; its case plants such figures.
- `few` before `fewer`, `malformed` before the others. A part of a day counts as a day. Results that are all but equal are `zero`. `undefined` is `malformed`, not `absent`.
- An amount's sums are checked against each other: no sum without hits, squares from sum²/hits up to cap × sum, with a rounding of 1e-9.

For later steps:
- TAB5, TAB6, TWS6: `past?(read: Reader, subject: string, goal: Goal, window: PastWindow): Promise<PastFigures | null>` in `Proposer`; `PastWindow { from: Date; until: Date; rows: number }`, `PastFigures { n, sum, squares, hits: number; from, until: string }`, both exported from `@erp/server/experiments`. Times are ISO with `Z` (`toISOString()`), an amount is cut at `goal.capMinor`, an unknown member drops the whole answer. The comment of the member holds what the kind promises; the test of each kind has to show it, because the engine cannot. `pastFigures(answer, goal, pastWindow(goal, now))` says in a test whether an answer is taken.
- TAB4S04b, S05c, S08a: `withPast(proposer, answer?)` in T/past.ts; `answer` is `good` (the default: 4,000 units in 20 days who did what the goal expects), a code of the table, or a function; `pastOf(goal, window, { n, mean })` makes figures. `wordsProposer(subjects)` is in T/ended-tests.ts, `barrier(n)` in T/tenant-support.ts.
- TAB4S04b, S05c: `worthStarting` answers `{ go, codes?, forecast, basis, n, littleHistory }`, or `forecast: null` alone when TAB2's read failed. `afterWritten` may raise the row's `rev` when it keeps the forecast: read the row again before the next `move`. Hand `forecast` on to the start without `basis`; do not write the proposal's forecast again after the start.
- TAB4S07c: a row of `experiments.proposals.list` has `basis` (`tests`, `past`) beside `forecast`; it is absent where there is no forecast.
- What a false answer that passes the table costs: visits counted as visitors, robots, or more units than `rows` (the engine does not refuse `n` above it) make a test look quicker than it is. It then runs to its longest time and ends `undecided`.

Findings: none
