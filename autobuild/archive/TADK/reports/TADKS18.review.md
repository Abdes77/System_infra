# Review of TADKS18

Verify: exit 0
Verify time: 1088 s (63,591 tests passed, 48 skipped, none failed), on the final tree, with a new test database

## Problems found

1. **Serious, fixed: a third way for a cut to pass as "raises nothing".** `itemAfter` could write a state that the
   kernel cannot read. Each time a value the campaign already has is sent again, `previousMaxMinor` grows 4 to 16 times;
   after 6 to 13 times it is over the 100,000,000,000 that Q41.116 reads. Then the whole account is "not computable":
   every raise of the tenant is refused (`unknown_budget`), the watchdog pauses the account, and a cut passes, because
   there is nothing to compare. Found with histories that are nearly all slow and full of cuts (seed 501, history 18488:
   38,004 spent, 38,000 counted, Google). Such an account came up in 18 of 20,000 of these histories.
   Changed: `readable` in `packages/ads/src/item.ts` (and the same in `test/reference/spend.ts`). The amount stops at the
   largest readable one, only where the rule of a day is the lower one with either amount, so no figure gets lower.
   Case: "the same value sent again and again at ..." in `test/hostile.test.ts`, six platforms, sums by hand.
2. **Serious, fixed: one of the referee's changes excused too much.** Since deviation (c), what `worstCase` said was
   dropped at every change, also at one the guard takes for no raise; and a cut that raises nothing could lift the limit
   the referee compares with. Neither was needed. Both are strict again. At the guard before TADKS18, seed 90210, the
   referee now reports 103 faults; as built it reported 54. At the mended guard it reports none.
3. **Medium, fixed: the referee passed over accounts without a worst case.** That hid problem 1. An account made by the
   proof's own server must now have one.
4. **Medium, fixed: the proof's server gave too low `days`.** It applied the changes in flight one after the other, as if
   each had worked. A cut that got lost before a start lowered days that ran with the old budget (seed 601, history 15675:
   29,000 spent, 28,400 said). This was the server's fault, not the guard's. Each day now has the highest budget possible.
5. **Medium, written down: the server of the proof asks the watchdog before it sends a raise.** The reason in
   docs/DECISIONS.md ("what others have spent") was too narrow. Without the question 7 of 20,000 histories pass a limit at a
   platform that keeps only the rule of a day, 5 of them the account's own. No guard can prevent that, so it is a fair duty
   of the caller, but no comment named it. The comment on `watchSpend` does now.
6. **Medium, open, for the track session: in doubt and over a limit, no cut is small enough.** The guard counts a cut as
   worked and as lost, and the state before is over the limit already. At Google every moved end day puts the campaign in
   doubt for the rest of the month. Example: 1,000 a day, end day moved on 2 January, limit lowered to 25,000 on the 12th:
   the cut to 300 is refused (`month_cap`), `largestBudget` is 0; before TADKS18 the cut passed. Q41.120 says a deeper cut
   is allowed, design 4.3 that a lowering is never refused for money. Only a pause helps. It is the stricter side and I
   could not narrow it safely: a prompt move and a late pair of start and move leave the same state. A cut would have to be
   judged by what it costs once it worked, which is a new rule. The comment on `guardChanges` says it; TADKS19 should too.
7. **Small, left: a cut in an account with broken data passes unjudged.** Q41.116 and the fixed case "Broken data: a
   lower budget and a nearer end day" ask for it. With problem 1 mended I found no way for the kernel to make such data.

## Second attempt: the time of the tests

**A fifth is not reached.** The whole package needs about 2 % less CPU time than before, measured in turn; that is less than the
machine drifts. `time 30` passes now with much room, but because the machine is faster this evening and not because of my work.

| in turn, before my changes / after | before | after |
| --- | --- | --- |
| CPU s of the whole run, 4 pairs | 90.3, 97.8, 96.8, 98.1 | 91.3, 92.1, 93.4, 95.8 |
| the seconds `time` counts, the same runs | 25.4, 27.5, 27.3, 27.7 | 25.6, 25.8, 26.3, 27.1 |
| CPU s, 3 pairs after the full verify | 69.6, 72.8, 75.0 | 68.3, 72.2, 74.9 |
| the seconds `time` counts, the same runs | 19.7, 20.5, 21.1 | 19.2, 20.3, 21.1 |
| CPU s of the three changed test files alone, 3 runs before and then 3 after, not in turn | 19.4, 15.9, 15.4 | 15.4, 13.0, 12.8 |

- `time 30` on the new tree: medians 27.6, 27.4, 24.1, and at the end 19.3 s (19.8, 19.3, 18.8).
- The tree from before my changes read between 19.7 and 30.9 s during this attempt, with the same tests. The machine decides
  about this check more than the tests do. In a phase as slow as that of the gate (31 to 33 s) I expect the new tree to fail still.

What was made cheaper, all with the same cases, seeds, numbers and assertions (4,306 tests, the same names):

1. `test/budget-inputs.ts`, `everyBudget`: one state was opened anew for each of its budgets. Now it is opened once, and `decide` is asked for
   each budget. `decide` is the body of the loop in `guardChanges`, moved into a function of its own in `src/guard.ts`; it counts
   nothing. Two budgets of each state are asked of `guardChanges` too, and a difference throws.
2. Run twice identically before, once now: the 240 states that both tests "in the last two hours of a day" draw; the end
   day after a budget where the looks after 0 and 60 minutes are equal; `referenceWorstCase(whole)` in `later.test.ts`.
3. `test/reference/spend.ts`, `referenceUntilEnd`: only the days up to the end days, for `budget.test.ts`, which uses nothing else of 36 answers a state.

Shown to be the same, against a copy of the tree from before: 4,000 new states with 655,335 budgets (2,000 of the states with an end day),
the reference for 5,739 accounts, and `guardChanges` for 15,000 inputs with 49,804 verdicts, 21,587 of them allowed: 0 differences. Five planted
faults fail the same number of tests in `budget-search.test.ts` before and after (27, 9, 3, 4 and 25 of 34); the last one makes `weigh` leave
something in the opened state, which is what the sharing could have hidden.

Tried and left out:
- The profiles of all 29 files are flat. The largest function has 4 %, collecting garbage 8 %, starting and loading all files 5 % together.
- Fewer `bigint` steps in `spend.ts`: from 6 % faster to 5 % slower in single measurements, within the drift. Not worth a change in the money kernel.
- Joining 13 more files into 2: 0.5 s. Other settings of the compiler and the memory of Node: at most 6 %, and not a matter of this package.
- **The one larger gain I found lies outside this step:** 23 of the 29 files could share their process, as the files of the `node` project do
  (`isolate: false` in a project of its own in `vitest.config.ts`, without the database set-up). All 4,306 tests passed that way. CPU 92.8, 95.6, 94.1
  against 86.3, 86.2, 88.4 s; counted seconds 25.9, 27.0, 26.3 against 24.5, 24.2, 24.7: 7 % less. That file belongs to all tracks, so I did not change it.

## The two questions of the prompt

- **The mended money rules.** Each condition of `isInDoubt` answers one way in which the count grows without a raise (on
  its way, confirmed late, rows that begin inside the week), and each has a test that fails without it. Nothing is milder
  than before: the new conditions only turn "raises nothing" into "judged", and `canCostNow` only adds `total_cap`. For a
  start I found no third way.
- **The referee's changes.** (a) a first end day that got lost: the referee's fault, fairly excused; a raise of a campaign
  without an end day is refused anyway. (b) rows dropped after 80 days: the server's fault. (c) excused too much, see 2.

## Checked by hand

- Google, 5,000 read, 600 on the 10th, cut to 200: 5,000 + 600 + 22 x 200 = 10,000, over 9,800: refused.
- Fixture "A budget under the lowest it may have now": 1,000 + 30 x 800 = 25,000 and 1,000 + 2,000 + 2,000 + 29 x 700 =
  25,300. The correction is right under the stricter rule.
- Fixture "the cut hidden by an end day in flight ... a minute earlier": 8,000 + 2,000 + 2 x 1,000 + 31 x 1,000 = 43,000, and
  alone 8,000 + 2,000 + 2,000 + 22 x 800 = 29,600. Right under the stricter rule.
- Meta and TikTok, changed on 15 January, open from the 14th: 4 x 1,750 + 2 x 7,250 = 21,500; 4 x 1,250 + 2 x 7,000 = 19,000.
- `largestBudget`, Google on the 12th, limit 40,000: 10,000 + 2,000 + 2 x 1,272 + 20 x 1,272 = 39,984; with 1,273 40,006. It says 1,272.
- Vendors' pages read again on 24 December 2026: Google 10487143 and 10486637, Microsoft, TikTok (dynamic daily budget),
  LinkedIn a422101 and Amazon (daily budgeting policy) say what `pages.ts` says. Not read again: Meta 190490051321426,
  TikTok's page on setting a daily budget, Amazon's FAQ.

Mended: packages/ads/src/item.ts, packages/ads/src/spend.ts: one value sent again and again made the account unreadable (problem 1)
Mended: packages/ads/src/watch.ts, packages/ads/src/guard.ts: comments only, two duties of a caller (problems 5 and 6)
Mended: packages/ads/src/guard.ts, packages/ads/test/budget-inputs.ts, packages/ads/test/budget.test.ts, packages/ads/test/later.test.ts: slower than needed (second attempt)
Reference faster: packages/ads/test/reference/spend.ts: `referenceUntilEnd` works out only the days up to the end days
Reference corrected: Q41.112: 1,000 sent again at Google on the 15th for the seventh time gives 150,367,491,035, which Q41.116 does not read; 31 x 1,000 is under 100,000,000,000, so that is written, and the open days cost 2,000 each with either amount

Frozen contract files changed: none. Copied files: none. No duplicate implementation found.

## Ran

Second attempt, on the final tree:

- `once independent 41`: exit 0, 0 violations in 20,000 histories, all six spoiled guards found (histories 261, 117, 180, 138, 1672 and 9), 168 s
- `once kad1 TADKS18 18`: exit 0, 0 violations in 100,000 histories, 619 s; `kad1 TADKS18 18`: pass; `once plants`: every planted fault found
- the test database made anew, then `pnpm verify`: exit 0, 1,088 s
- `time 30`: see above; the slowest single test took 0.7 s
- `speed 5` (0.51 ms), `types`, `exports all`, `hardlimit`, `proof-imports independent`, `run` and `kept spend item guard watch`,
  `signatures` (the 13 of the brief), `mended TADKS18`: pass
- `ERP_SLOW_TESTS=1 pnpm test packages/ads/test/calendar.slow.test.ts`: 36 passed
- the short test and `hostile.test.ts` together alone: 53 passed in 1.06 s by vitest's clock, under the 1.5 s of the brief; in the first attempt,
  on the slower machine, 1.53 and 1.54 s

First attempt, not run again. Since then the body of `guardChanges` moved into `decide`, and the test files named above changed:

- more seeds with the referee as it is now, 20,000 histories each: 6, 7, 8, 9, 42 and 1001, 0 violations; histories nearly all slow and
  full of cuts, seeds 601, 602 and 603, 0 violations. Seed 501 of that kind was run before problem 4 was mended: 0 violations
- `worstCase` and `watchSpend` against the code before TADKS18 in 12,000 generated states, 6,797 of them with days years ahead: all equal
- 21 planted faults, each taken out again (`git diff` the same before and after). 17 were seen by a kept test: the conditions of
  `isInDoubt` that I took out one by one, `canCostNow`, `readable` (off, and always on), the ten years of `itemAfter`, the NaN of `diff.ts`,
  the rule of 400 years and two other bounds of the walk in `spend.ts`. Four were not, and I wrote no test for them: two end `steadyAfter`
  a period early, and the loop after it gives the same sum; one moves the leap day of 2400 to 2401, which cancels out by 9999; one
  leaves out `named` in `isInDoubt`, which matters only for a listed campaign that has the id of its create, and no caller gives that

## Read

- `packages/ads/src`: guard.ts, spend.ts (from the malformed data on), item.ts, watch.ts, budget.ts (the second half), the change in diff.ts
- `packages/ads/test`: independent/**, hostile.test.ts, parts of raise.test.ts, reference/spend.ts, kad1/state.ts, kad1/pipeline.ts, kad1/watchdog.ts
- second attempt: budget-inputs.ts, budget-search.test.ts, raise.test.ts, story-*.ts, later.test.ts, hard-limit.test.ts, kad1/checks.ts, parts of the others; calendar.ts, funds.ts
- the brief, TADK-common.md, design 4, Q41.110 to Q41.125 and Q41.129, decisions 1 to 17 and 28 to 30, the report, the new lines of docs/DECISIONS.md
