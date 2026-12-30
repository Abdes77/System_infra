# Review of TAB4S03d: a kind's own past figures, so that the AI can start the first test

No wrong behaviour found. Two rules had no test that would notice their loss, and one comment left a kind free to hide the age of its figures; all three repaired. No frozen contract file changed, no path of point 5 changed (by the step or by this review), nothing copied, no duplicate implementation found.

`W` is packages/server-admin/src/experiments/propose/worth.ts, `P` packages/server/src/experiments/propose/past.ts, `F` packages/server-admin/test/experiments/propose/first-test.test.ts.

## Found and changed

1. **Low, missing test: condition (a) for a tenant.** `takesPast` (W:61) lets a tenant's kind that measures by itself be asked for a revenue goal, because its figures come from ended tests only. With that clause removed all 62 cases of F and worth.test.ts stayed green. Added to "is never asked for: its figures are the signups" (F:425): the same goal for a tenant's kind with `measure` is asked for. Red without the clause.
2. **Low, missing test: the age of the figures in the engine.** past.test.ts shows it for `pastFigures` with a window the test makes. With `now` as the end of the window in W all 62 cases stayed green too. New case for both homes (F:368): with a goal known after 30 days, newest units of 60 days ago are taken, a moment more is refused, and units of yesterday, which have no result yet, are refused. Red with that change.
3. **Low, comment: `PastFigures.until`** (P:45) did not say that it is the time of the newest unit. A kind that always gives the end of the window would pass `stale` with figures of any age. The comment says it now; TAB5, TAB6 and TWS6 read it there.

## The questions of the brief

- **Order 569 (a)**: W:138 asks only with the flag of TAB2; W:61 leaves out a rate, a baseline of 0 and revenue the platform measures. Cases F:333, F:343, F:352, F:425.
- **(b)**: `n` and `littleHistory` come from `figuresOfTotals` of TAB2; an answer with a `littleHistory` of its own is `malformed` (past.test.ts).
- **(c)**: `past` has one caller, `askPast` (W:67), and `worthStarting` runs in no transaction. `afterWritten` leaves a row that is not `written` (runner.ts:164) and moves by its `rev`. F:552 counts no call from the start to the end.
- **Order 632**: the source is replaced whole, never by member; W:129 needs more units than the ended tests, W:148 refuses a little history of either. F:258 has the nine pairs.
- **Can a past figure reach `goal.baseline`, a verdict, a winner, a total or another tenant?** No. The mean is only in the copy of the goal inside `forecastOfPast` (P:123), which gives days, codes and a time. The kind gets copies of goal and window. results.ts:160 changes the forecast handed to the sentences and nothing the report is made from. A tenant's kind gets the reader of its own home; its proposal is found with its `tenant_id`. F:552, F:657, F:703, F:721.
- **Can a kind get a start here that worth, limits, mode, confirmation, amount or rest would refuse?** No. Only the answer of `worthStarting` changes. The other gates are not touched; the start itself does not exist before TAB4S04b and S05c.
- **Which false answer passes the table, and what would it cost?** Visits or robots counted as visitors; another subject's figures or assumed ones with sums that fit; more units than `rows` (the table's exception for a short time holds from `rows` up); an `until` later than the newest unit. Each can only make a test look quicker than it is: it starts, is seen by at most the share staff allow, and ends `undecided` after its longest time. A false answer in the other direction keeps a first test from starting.

## Read and found right

- `answerOf` gives TAB2's read and the kind 5 seconds each; a late answer is dropped, a late error is caught. Reports hold the key of the kind and the code.
- The changed expectations of worth.test.ts follow from the brief (a `written` row keeps its forecast, the answer names its source); no assertion got weaker. `barrier` moved unchanged.
- `n` is in the answer of `worthStarting` and not in the row. The brief asks both that it is kept with the forecast and that no row holds a past figure; the second is the stricter, and docs/DECISIONS.md says so.

## Left as it is

- Until TAB4S04b a row that may start stays `written` and is entered again in every pass, so a platform kind with `past` is asked each time. No real kind has the function yet.

## Run after the change

- `tab4-checks.mjs needs TAB2` and `names docs/DECISIONS.md ...`: exit 0
- `tab4-checks.mjs tests --attacks '10,16' ...`: 1661 tests passed, exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run, as TAB4-common.md says for reviewers. `verified` and `report` were not run: the first compares with the full run made before this review, the second reads the builder's report, which did not change.
