# Review of the speed change (TADKS17 time)

The shortcut that worried us, `offsetAt`, is right for every zone and date the kernel accepts. One change in `src` was not the same function for a broken input (`itemAfter`); it is mended. Four kinds of fault were seen by no kept test; each has one now. Nothing of the review of TADKS17 was lost, and no case, seed, count or assertion of the old tests.

Checks: exit 0. `time 30` passes with a median of 26.6 s, twice, with my tests in it (the machine is quicker since its restart: HEAD took 39.4 s of wall time and this tree 30.1 s, run one after the other). No full verify was run, as TADK-common.md says for a change in `packages/ads` only.

## Found and changed

1. **Low, mended: `itemAfter` with a row whose day is no text** (`packages/ads/src/item.ts`). With `days` of `2063-09-01: 100` and a row without a day, the new search stopped at the broken row. It wrote a second row for the 1st and took 0 in place of 100 for `previousMaxMinor`. The guard calls such an item malformed before and after, so no raise could pass by it, but it was not "the same answer". Rows are now found by their day whatever stands beside them, and are sorted only when they are not in order. Test in `spend.test.ts`: "rows in no order: ...".
2. **Medium, tests: four faults no kept test saw.** The code was right in each.
   - `offsetAt` taking instants 8, 60 or 200 days apart for one steady stretch: `calendar.test.ts`, "takes an offset that comes back a week later ..." (Recife 2000, in both orders).
   - `localDayAt` keeping its last day from the day's first instant in place of `settled`: the St. John's test now also asks in the opposite order.
   - More than 8 items (`areUnique`, `isListed`): the paths with a `Set` were not tested. A double id among 9 items was not noticed, and figures of listed items counted twice. `worst-case.test.ts`: 9 items with a double id, and "the figures of %i listed items count once" (1, 8, 9, 20).
   - `withApplied` taking a pause in flight for a start: `guard.test.ts`, "only a start in flight counts so ...".
3. **Low, not changed. Found in an earlier step: `packages/ads/src/item.ts` and `budget.ts`: `guardChanges`, `largestBudget` and `fundedUntil` can throw**, against Q41.116 ("throw for no input of the declared types"). It needs a `since` on 9999-12-31 (at a platform that counts by weeks, with the budget the item has already), or a `now` whose local day is already in 9999. HEAD does exactly the same. It is no matter of speed and only in the year 9999, so I left it; it stands in docs/DECISIONS.md.

One line `- TADKS17 time review:` in docs/DECISIONS.md.

## The six questions

1. **The same function for every input?** Yes, after the mend. Each change in `src` was read.
   - **`offsetAt`.** I read the zone data out of the node binary itself (ICU 78.3, tz 2026e): 639 zones, 30,486 changes of the clock from 1844 to 2087. The two closest changes of any zone are **167 hours** apart (Recife, Noronha and Boa Vista in 2000; Gaza and Hebron at Ramadan in 2040, 2054 and 2072). In the system's own files (tz 2026f) it is 95 hours 40 minutes (Freetown 1939), which is where the "95 hours" in the comment comes from. The limit is 32 hours.
   - The formatter then agreed with that data in 110 million questions: each change to the second from both sides, every day from 1840 to 2095, and wider steps for the years 0001 to 1840 and up to 9999. The 206 zones with a yearly rule were asked hourly around the start of the rule and every 9 days up to 9999: 1.77 million changes, none nearer than 1,177 hours.
   - A whole day skipped (Apia 2011, Kiritimati 1994) is one change, not two. `isTimeZone` refuses only two of the names, `Factory` and `Etc/Unknown`. So there is no counterexample. `findStart` rested on the same fact before; a new ICU must keep it for both.
   - **`last` in `localDayAt`**: every instant from `from` to before `to` takes the same way through the loop, because `to` is the earliest start of the days passed over. **`numberAfter` and the table of texts** compare the exact number and the exact text.
   - **`openPart`**: two whole numbers below 2^52 have a sum below 2^53, so it is exact. A fraction or NaN cannot come, because every amount was checked to be whole.
   - **`areSameRows`** is only asked when no row differs, so for data that could be read it can only save time.
2. **Memories.** All are bounded: 4,096 texts, 4,000 months, one stretch and one day per zone (64 zones), 8 clocks, 4 instants, 1 instant in `world.ts`. The key is the whole input, and only texts are kept as keys, never an object. Nobody outside gets a held value: `itemAfter` gives rows of its own, and clocks and months stay inside. `positioned` changes rows in place, but only ones just read, and each is asked for once because the ids differ. No order of calls changed an answer (below). `Frame.months`, older than this change, has no limit of its own; it grows by one entry for each day asked, at most one a month, and goes with its frame (64).
3. **Shared with the simulator's truth?** No new dependence. The simulator took `dayStart`, `localDayAt` and the day arithmetic from `calendar.ts` at HEAD too. That one file now has more shortcuts, so a mistake in it would still make both wrong together. It has its own judge, `localDay` of `@erp/money`, which uses nothing of it, and the new calendar tests close the holes I found. `figures` and `instant` have shortcuts of their own, in no kernel file. The stand-in's rows (`test/day-rows.ts`) and `checks.ts` do not use `itemAfter` or each other. `proof-imports` passes.
4. **Old against new**, with my own harness, everything in one process so that memories stay full: **no difference** left after the mend.
   - 134,000 inputs of my own to `guardChanges`, `watchSpend`, `worstCase`, `accountCosts` and `fundsNeeded`, with every fourth also to the budget functions, and some 260,000 calls each of `itemAfter` (once and twice), `looksAfter`, `tooOld` and `readAccount`. In them: month ends, week ends, clock changes of 22 zones from Kiritimati to Niue, the years 1970 to 9998, 0 to 12 items, up to 10 accounts, rows in odd order, double and broken rows, frozen inputs, lists shared by items, and inputs changed after they were read. Errors had the same class and text.
   - The calendar: 3.85 million questions over all 639 names in jumping order, 82,381 of them errors. `checkPlan`: 6,000 plans, 4,000 of them broken. The simulated platform: 927,000 questions.
   - `worker.ts`: seeds 8773, 777001 and 20261224 (3,000 histories), and seed 31415 with the planted `no_next_month` and `utc_days`: the same bytes and exit codes. (Seed 20261224 ran before the mend of `itemAfter`, the others after it as well.)
5. **Tests.** HEAD has 4,182, this tree 4,245: +8 of the TADKS17 review, all still there; +48 because 24 seeds are three tests each; +7 of mine. The only names that went are those 24 and the 15 of the watchdog, which stand under "seeds [...]".
   - The 500 histories are the same in the same order (all 24 seeds compared). Every line of the joined files was compared with the old ones: only imports, comments and names of helpers changed. All `seed` and `numRuns` values are there.
   - `hard-limit.test.ts` is stricter than before: no look at the value at all.
   - No joined file leans on another: ten of them passed in shuffled order but for the two tallies "came past every reason", which count what the tests of their own group did, as at HEAD.
6. **Planted faults**: 38, below.

## Worked out by hand

1. Microsoft, 1,000 raised to 2,000, sent on the 12th and confirmed on the 14th, a row of 3,000 on the 14th: 3,000 + 2 days x 2,000 x 1 / 2 = 5,000 (Q41.112). The code says 5,000.
2. Recife: midnight at -3 is 03:00 UTC, at -2 it is 02:00 UTC. The 11th of October 2000 begins at 02:00, the 8th at 03:00 (midnight skipped), the 15th at 03:00 (midnight put back when it is reached).
3. Nine paused campaigns with 100 read on the 10th each, and one not listed: 9 x 100 + 100 = 1,000; counted twice it would be 1,900.
4. A paused campaign that never ran, raised to 2,000 with a limit of 1,000: it costs 0, so it is allowed; with its start in flight Google may take 30.4 x 2,000 = 60,800: `month_cap` and `next_month_cap`.
5. The dearest group of days: 31 x 2 x 100,000,000,000 x 1,000 = 6.2 x 10^15, over 2^52 (4.5 x 10^15) and below 2^53 (9.0 x 10^15): it takes the way over `BigInt` and is exact.
6. St. John's, 7 November 2010: 00:01 at -2:30 is 02:31 UTC; from there to 03:30 UTC it is the 6th again, also when the 7th was asked for first.

## Ran

On the final tree, one after the other, each exit 0:
- `pnpm test packages/ads/`: 27 files, 4,245 tests
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `node autobuild/steps/tadk-checks.mjs`: `time 30` (26.9, 26.0, 26.6 s; again 26.6, 26.7, 24.2 s), `play 60 10` (4,000 histories, 30.3 ms each), `proof-imports`, `kept spend item guard watch` (457 kept, 26 corrected), `exports all`, `run spend item guard watch` (640), `spot spend guard watch turns`, `mended TADKS17`, `once plants` (all 11 found; its first start stopped because the command line of my own script had the name of the verify in it)

Planted faults, all in a copy outside the repository, never in the tree; the copy's `src` equals the tree's again:
- calendar: a steady stretch over 200, 60 and 8 days (unseen, now seen); the last day without its end, from too early, and from the start in place of `settled` (the last one unseen, now seen); `numberAfter` without the text; a text of another day
- spend: the clock without `now`, `figuresReadAt`, zone or platform; amounts not cut with their days; double ids among few and among many items (many: unseen, now seen); listed ids of many items (unseen, now seen); a part of the sum lost; rows left out of order
- guard: an instant by its day only; `since` turned round, and left out; every look another; days not sorted; a pause taken for a start (unseen, now seen); the reasons `no_end_day` and `unknown_budget` mixed up; edits in flight not counted; `tooOld` with a later day; the minimum not looked at
- item: the search stopped too early; order lost at a new row; the caller's rows changed
- plan, simulator, watch: least length, unknown members, settled figures, an instant by its hour, days by the first only, never read figures
- `areSameRows` always true stays unseen, rightly: whatever differs was found before it is asked

## Read

- autobuild/steps/TADK-common.md; autobuild/reports/TADKS17-time.md, TADKS17.review.md; the TADKS17 lines of docs/DECISIONS.md; autobuild/SPEC.md Q41.116 and Q41.117
- packages/ads/src: calendar.ts, item.ts and spend.ts whole; the diffs of guard.ts, plan.ts, watch.ts, simulate/spender.ts and simulate/world.ts with the code around them; budget.ts and capabilities.ts in part; packages/money/src/fiscal.ts in part
- packages/ads/test: every diff, all joined files line by line against HEAD, calendar.test.ts, calendar-zones.ts, day-rows.ts, iso.ts, kad1/worker.ts; tadk-checks.mjs in part
