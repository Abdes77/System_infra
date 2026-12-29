# TAB4S03d · A kind's own past figures, so that the AI can start the first test

## Outcome

docs/REQUIREMENTS.md section 17 says that the AI proposes and starts tests by itself and that staff do not have to launch them. TAB2 knows what is normal only from revenue and from ended tests, so the first test of most kinds had no forecast and stayed `too_few`. Now a kind may say what it measured before any test. That stands in for the missing history in the forecast, and nowhere else. Every other gate of the AI's own start stays as it is.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/propose/{worth,runner,home}.ts and test/experiments/propose/worth.test.ts (TAB4S03c)
- packages/server/src/experiments/{kinds,baseline,start-forecast,tenant-baseline}.ts; packages/server-admin/src/experiments/{baseline,walk}.ts; docs/design/part-43.md, 5.4 and 5.5
- packages/server-admin/src/experiments/results.ts and procedures/experiment-proposals.ts

## Owns

- packages/server/src/experiments/propose/past.ts; one member in `Proposer` (packages/server/src/experiments/kinds.ts; TAB4S03a made that interface ours); its exports in packages/server/src/experiments/index.ts and in the exact list in packages/server/test/experiments/kinds.test.ts
- worth.ts and what it needs of home.ts; one line in results.ts; one optional member in the row of `experiments.proposals.list` (packages/api-contract-admin/src/contract.ts)
- packages/server/test/experiments/propose/past.test.ts; packages/server-admin/test/experiments/propose/{past.ts,first-test.test.ts}
- **No file of track TAB2 changes**: baseline.ts of both packages (the revenue branch and what it reads of `SIGNED_UP` and `deleted_signups` above all; `SIGNED_UP` itself is in packages/server-admin/src/revenue/deleted-signups.ts), start-forecast.ts, tenant-baseline.ts, tenant-store.ts, store.ts, reading.ts, report.ts, tenant-report.ts, packages/server-admin/src/revenue/, packages/server-admin/src/lifecycle/delete.ts and packages/experiment-rules stay as they are. Chain E agreed to this step on three conditions (order 569), marked (a), (b), (c) below; order 632 replaces what (a) said of `n` 0. A line that seems to be needed there is `STATUS: BLOCKED` with file, line and text.

## Interfaces

- In `Proposer`, optional, exactly so:
  `past?(read: Reader, subject: string, goal: Goal, window: PastWindow): Promise<PastFigures | null>`
  `PastWindow { from: Date; until: Date; rows: number }`: `from` is `baselineSince(now)` (180 days), `until` is `now` − `goal.afterHours`, because a younger unit has no result yet; `rows` is 5,000. The age of the figures counts from that end, never from now: with a goal known after 30 days, units of 31 days ago are the newest there can be, and they are fresh.
  `PastFigures { n: number; sum: number; squares: number; hits: number; from: string; until: string }`: the units that came from `from` up to `until` (UTC), each counted once and as a test of the kind would count it, with their results after `afterHours`; an amount cut at `goal.capMinor`. `hits`: results that are not 0. Null: the kind has none.
- **What the kind promises** (comment of the member): measured, never assumed or bought in; the subject's own figures; sums only, no person, company or text; at most `rows` rows read, the newest first, and `from` is then the oldest one read; a tenant's kind reads through `read.db` alone, a platform kind only platform tables, never a tenant's database; and the kind never puts these figures into its `goals`. The engine cannot check these; the test of each kind does.
- **What the engine does.** `pastFigures(answer, goal, window)` in past.ts, pure: `{ figures: BaselineFigures } | { none: PastCode }`, the figures by `figuresOfTotals` of TAB2 with `n` a day over the days from `from` to `until`. **(b)** So `n` is the true one and `littleHistory` comes from TAB2's own rule (under 50 values): the kind gives sums and cannot claim either. Our gate refuses `n` 0 and `littleHistory`. It never repairs a figure:

| The kind's answer | Code | What follows |
| --- | --- | --- |
| no function, or null | `absent` | the design's way: `too_few`, `no_forecast` |
| `until` more than 30 days before the window's end | `stale` | the same |
| `n` or `hits` 0, or all values equal | `zero` | the same |
| `littleHistory` (`n` under 50), or fewer than 7 days, unless `n` reached `window.rows` (the newest 5,000 of a busy subject cover less than a week, and it would teach fastest) | `few` | the same |
| `n` not larger than that of the ended tests | `fewer` | the same |
| a member missing, another member, not finite, below 0, `hits` over `n`, `n` or `hits` not whole, squares that cannot belong to the sum, a share whose `sum`, `squares` and `hits` differ, an amount over the cap, a time outside the window | `malformed` | the same, and reported |
| a throw; no answer in 5 seconds | `failed`, `slow` | the same, and reported |

  Reported: `throttledReport` with the kind's key and the code, never the message or a value. The 5 seconds are `answerOf` of ../walk.ts; the query behind it ends by the database's own limit.
- **When it is asked. (a)** `worthStarting` asks TAB2 first. `past` is asked only when that answer has `littleHistory` (the flag of TAB2, never a second 50; `n` 0 is in it), the goal is no `rate` and has a baseline above 0, **and**, on the platform, `!kind.measure || !isRevenueGoal(goal)`: the words of the branch of `baselineOf` that reads ended tests. A revenue goal that the platform measures is never asked for; its figures are the signups, also when nobody has paid. A tenant's goals all come from ended tests (`tenantBaselineOf`), so there the flag is enough.
- **One source, whole (order 632).** The forecast uses either TAB2's `BaselineFigures` or the kind's, never members of both: nothing missing in the kind's answer is filled from the ended tests, such an answer is dropped whole (`malformed`). The kind's are taken only when their `n` is larger than that of the ended tests; else the code is `fewer` and TAB2's stay. The `n` and `littleHistory` kept with the forecast are those of the chosen source, made by our code. A chosen source with `littleHistory` is refused, so ended tests under 50 values start nothing by themselves, nor does a measured revenue goal with fewer than 50 signups. A read of TAB2 that throws or does not answer stays `no_forecast`: a fault is not an absent history.
- **Never after the start. (c)** Only `worthStarting` calls `past`, outside any transaction, and only for a proposal that is not started yet; the forecast of the last call before the start is kept with the proposal and not written again. No tick, report or page asks for it.
- **The longer of two forecasts counts**: with the goal's own baseline, and with the mean of the past figures in its place. A kind whose goal expects 20 % where 2 % is normal would else look quick. One of them null: `no_forecast`. Both are made inside `forecastOfPast(goal, figures, shares, now): StoredForecast` in past.ts, which calls `forecastOf` twice, the second time with a copy of the goal, and answers days only: **the mean never leaves it as a baseline**. The band of `no_difference` is `tolerance` × `goal.baseline` (packages/experiment-rules/src/verdict.ts:71), so a mean that got into the stored goal would change verdicts. `createPlatformTest` and `createTenantTest` get the goals as `kind.goals(subject)` gives them.
- `worthStarting` answers beside `forecast` a `basis: 'tests' | 'past'`; the proposal stores it in its `forecast` (jsonb), the list hands it on.
- **For the forecast only.** The test's goals, their baselines, its totals and its report are what they would be without `past`; no verdict reads it; the model sees days, never a figure. `startTenantTest` stores a forecast of its own, which has no days for such a first test, or days made from fewer than 50 units (it is not null, so the start goes on). So results.ts takes the proposal's forecast for the sentence about the forecast when its `basis` is `past`.
- **Who may be fooled**: only the decision whether a test is worth starting. Visits by robots or a kind that counts visits instead of visitors make it look quicker than it is; then a test starts that ends `undecided`, seen by at most the share the staff allow. A winner still needs the test's own figures. A tenant's figures reach only that tenant's own tests.
- past.ts in the tests: `withPast(proposer, answer)` adds `past` to the proposer a home makes of a stand-in, with one answer for each row of the table. The stories and their stand-ins (TAB4S01) are not changed. platform-home.ts, tenant-home.ts (TAB4S04b, S05c) and KTB 11 use it.

## Done when

- past.test.ts: each row of the table at its border; 5,000 units in 5 days are taken, 4,999 in 5 days are `few`; a goal of 30 days (`afterHours` 720): figures whose newest unit came 31 days ago are taken, 30 days before the window's end still, a moment more is `stale`; the figures of 1,000 generated samples equal `figuresOfSample` for a share, and in `n`, `mean`, `spread`, `hitShare` for an amount
- first-test.test.ts, for both homes through the runner: a kind with a share goal and no ended test stays `written` with good past figures, `basis` `past`, and becomes `too_few` with `no_forecast` without the function and for each code. `past` is not called: when the ended tests have 50 units (no `littleHistory`); when TAB2's read throws; for a platform kind with `measure` and a revenue goal, with payers and without (`baselineOf` answers what it answers today); and, counted over the ticks of a test from its start to its end, never after the start
- ended tests with `n` 0, 49 and 50 against a kind with `n` 0, 40 and 500, all nine: only 0 and 49 against 500 start on the kind's figures, 50 always on the ended tests', the rest `too_few`; in each the kept figures are one source, member by member. One ended test that showed nothing, and a kind with 500: the kind's count
- a goal that expects ten times what is normal gives `too_few`, although the forecast with the goal's own baseline alone would let it start; past figures ten times what the goal expects do not shorten the forecast either
- **the verdict does not know `past`**: two tests with the same units and results, one started on past figures, the other without them, have the same stored goals, the same `verdictInputOf`, the same verdict and an equal report. The results lie where the past mean as `goal.baseline` would turn the verdict into `no_difference`; the test shows that it would, so it cannot pass by accident. A planted number of `past` is in no request to the model, no total, no row but the forecast's days, and a mark in its error in no log, report or row
- two tenants with the same kind and subject side by side, held by a barrier inside `past`: each gets the reader of its own tenant and its own answer; a slow one holds up neither the other nor the watch
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments packages/api-contract-admin` pass; `git diff` names no file of TAB2 listed above
- docs/DECISIONS.md, with the gate's words: "section 17 of the requirements wins over design 5.4" and "past figures of a kind count for the forecast only"; orders 564, 569 and 632 with the three conditions, the choice of one source and where each is kept; the borders 50 units, 7 and 30 days, 5 seconds, 5,000 rows, each with its reason; TAB5, TAB6 and TWS6 fill it in
- the three phases and one full `pnpm verify` exit 0; `For later steps:` has the signature for TAB5, TAB6 and TWS6, and `withPast` for TAB4S04b, S05c and S08a

## For the reviewer

An independent review: you did not see the work. Are the three conditions of order 569 and the choice of order 632 kept, each shown by a test? Can a past figure reach `goal.baseline`, a verdict, a winner, a total or another tenant? Can a kind get a start here that worth, limits, mode, confirmation, amount or rest would refuse? Which false answer of a kind passes the table, and what would it cost?

## Out of scope

- The figures of real kinds (TAB5, TAB6, TWS6); making and starting a test (TAB4S04b, TAB4S05c, which show the first start); a change of design or requirements.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2`
- `node autobuild/steps/tab4-checks.mjs tests --attacks '10,16' packages/server-admin/test/experiments packages/server/test/experiments packages/api-contract-admin`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'section 17 of the requirements wins over design 5.4' 'past figures of a kind count for the forecast only'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S03d`
- `node autobuild/steps/tab4-checks.mjs report TAB4S03d 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
