STATUS: BLOCKED

**The limit of the gate holds, the aim of 28 s does not.** On the final tree `time 30` passes with medians of 29.2 s and
29.6 s. The machine is slower now than when the task was written: the old tests read 37.1 to 37.6 s then and 40.2 to
41.1 s now. No test takes over 1.3 s (the slowest took 1.02 s in one full run and 0.98 s in another). Everything else asked for holds. Nothing was loosened.
Whoever accepts 30 s can go on to the gate, but the margin is 0.4 to 0.8 s and three more steps add tests.

## Readings

Old and new measured in turn, because the machine drifts. "Old" is the tree at the start of this task.

| when | old, wall | new, `time 30` | old, wall | new / old |
| --- | --- | --- | --- | --- |
| before the last round of src | 37.1 s | 27.4, 27.4, 27.7: median 27.4 | 38.7 s | 0.72 |
| before the last round of src | 38.5 s | 30.3, 30.8, 31.9: median 30.8, **over the limit** | 42.8 s | 0.76 |
| last round of src, nearly final | 40.5 s | 29.6, 29.3, 28.9: median 29.3 | 41.2 s | 0.72 |
| final tree | 40.2 s | 29.6, 29.8, 29.4: median 29.6 | 41.1 s | 0.73 |

Also without an old run beside them: median 29.1 (before the last round) and 29.2 (final tree: 29.6, 29.2, 28.1).
So the package is about 27 % cheaper. At the speed of the machine when the task was written (37 s) that is about 27 s, but
that is arithmetic and not a reading of the final tree. In a slow moment the gate can still fail, as the second row shows
for the tree before the last round.

Seconds per file (sum of its tests; one full run each, the old one just before the new one):

| new file | s | old files | s |
| --- | --- | --- | --- |
| kad1/kad1 | 17.69 | kad1-1, -2, -3, -4 | 7.10 + 6.06 + 7.29 + 6.92 = 27.37 |
| raise | 11.13 | raise, late, resent | 4.68 + 5.54 + 3.62 = 13.84 |
| budget-search | 9.84 | budget-search, late-budgets | 9.87 + 5.72 = 15.59 |
| guard | 6.63 | guard, guard-limits, watch | 2.20 + 3.39 + 2.79 = 8.38 |
| months | 5.53 | months, months-stories | 3.20 + 3.24 = 6.44 |
| diff-create | 4.04 | diff-create, diff-apply, diff-apply-2 | 1.51 + 1.53 + 2.48 = 5.52 |
| budget | 4.01 | budget, funded-until | 2.65 + 2.29 = 4.94 |
| later | 3.00 | later | 3.47 |
| kad1/watchdog | 2.99 | watchdog-1, -2, -3 | 1.53 + 1.70 + 1.90 = 5.13 |
| hard-limit | 2.85 | hard-limit | 6.03 |
| worst-case | 2.83 | worst-case | 2.85 |
| kad1/pipeline | 2.25 | kad1/pipeline, kad1/history | 1.85 + 1.34 = 3.19 |
| kad1/watchdog-faults | 1.88 | watchdog-4 | 2.25 |
| plan-shape | 1.61 | plan-shape | 1.94 |
| spend | 1.38 | spend, item | 1.27 + 0.28 = 1.55 |
| calendar | 1.07 | calendar | 1.32 |
| plan-rules | 0.93 | plan-rules | 0.95 |
| simulate/platform | 0.32 | simulate/platform, simulate/rules | 0.29 + 0.06 = 0.35 |
| the nine others together | 1.2 | the same nine | 1.0 |
| **all** | **81.1** | | **112.2** |

Slowest tests: old 1,760 and 1,711 ms; new 979, 909, 905, 886 ms.

## Changes and their proof

**Tests**
1. 44 test files run are now 27 (the joins are in the table). Each file is a process that pays its own start and warm-up.
2. `kad1/generated.ts`: the 21 or 20 histories of a seed are three tests (`path` "0", "7", "14"). Proof: for all 24 seeds the
   same histories in the same order.
3. `hard-limit.test.ts`: the kernel is loaded once, with a table that counts every look at `hardLimit`; there may be none
   at load or in a run. Each of the 12 values still runs every answer. Proof: a look planted in guard.ts in a function fails
   12 tests, one planted at load fails all 14. Both removed.
4. The same input is worked out once: the stories of a seed in `raise.test.ts` (deep-frozen), the 600 histories in
   `kad1/pipeline.test.ts`, `largestBudget` in `budget-search.test.ts`, the rates in `kad1/state.ts`.
5. New helpers `test/iso.ts` and `test/day-rows.ts`. `iso` was compared with `toISOString` on 2,000,014 instants; the one
   difference, after the year 275760, was mended.
6. `kad1/pipeline.ts`: at a crash `fromStore` copies the store by hand instead of through JSON. It throws for a value JSON
   would lose, so it is stricter.

**src, speed alone** (calendar, guard, item, plan, spend, watch, simulate/spender, simulate/world)
- Rows already in order are neither sorted nor put into a Map; lists of up to 8 are searched without a Set; sums stay
  numbers below the exact limit and BigInt above it; the last clocks, instants, day texts and months are kept, bounded.
- One new rule needs a reviewer's eye, `offsetAt` in calendar.ts: two instants at most 32 hours apart with one offset have it
  between them too. It rests on the fact `findStart` already uses, at most one clock change in that time.
- Last round, after a first full pass of the checks: `numberAfter` in calendar.ts, `msOf`, `targetOf`, `isOverEditRate`,
  `isBelowMinimum` and `raisingReasons` in guard.ts. All comparisons below were run again after it.

Old version = `git show HEAD:` (checked file by file), in a copy outside the repository. Every comparison had 0 differences:
- guardChanges 8,100 inputs; watchSpend 9,348; worstCase 9,348; openLedger with weigh and count 8,100 (without the look's
  internal fields `text` and `isWritten`); tooOld 15,356; readAccount 15,356; looksAfter 44,269; itemAfter 44,309;
  fundedUntil 2,019; largestBudget 7,848; checkPlan 2,500 and 10,000 broken; largestDaily 7,500; largestMovableDaily 7,500.
  All fixed cases of guard, watch, spend and item are among them; errors have the same class and text.
- Calendar over 424 zones: dayStart 1,290,650, localDayAt 678,445, the others about 240,000. Simulated platform: 200,593.
  `numberAfter` against the old `numberOf`: 1,000,000.
- worker.ts, seed 41, 2,300 histories: the output is byte-identical (sha256 6949d2ea... for both).

## No case lost

Counted per test in copies outside the repository; no test file changed after the count.
Tests 4,190 -> 4,238. `expect` calls 34,213 -> 34,285. All seeds, `numRuns` and the 16 kept case files are as they were.
39 names went and 87 came:
- 24 names "generated histories > nothing is spent past a limit, seed N" are 72, "... seed N from 0 on", "from 7 on",
  "from 14 on" (+48 tests, +48 expects: each part counts its histories).
- 15 names of "the watchdog alone" (seeds 1 to 12, and "was asked in stories of every kind" three times) stand under
  "the watchdog alone, seeds [1,2,3,4]", "[5,6,7,8]", "[9,10,11,12]".
Every other name is there with the same number of expects, except the 12 values in hard-limit: 4 instead of 2 (+24).

## Tried and left out

Joining plan-shape with plan-rules and diff-change with diff-create gained 0.3 s (four runs of each in turn, averages 29.1
and 29.4 s), less than the spread of the runs. A checkpoint in the spender and a parser by character codes gained nothing.
The profile of kad1 inside vitest is flat: the largest function has 3.5 %, collecting garbage 6 %. I see no further large
saving in the code under the rules given; what is left would come in steps of about 1 %.

Mended: packages/ads/test/**, packages/ads/src/calendar.ts, guard.ts, item.ts, plan.ts, spend.ts, watch.ts, simulate/spender.ts, simulate/world.ts: slower than needed; see the lines "TADKS17 time" in docs/DECISIONS.md.

Deviations:
- The aim of 28 s is missed on the machine as it is now (above).
- `kad1/kad1.test.ts` takes 14 to 18 s, against the advice of 3 s a file, and TADKS17.md names the files kad1-1 to kad1-4,
  which are now this one.
- calendar.ts exports one more function, `numberAfter`, inside the package. The exports of the package are the same.
- One DECISIONS line begins `- TADKS17: Mended:`, because the check `mended` does not read lines that begin `TADKS17 time`.

Skipped: none.

Ran: on the final code, one after another, all with exit 0
- `pnpm test packages/ads/`: 27 files, 4,238 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (check once more after the last edit of DECISIONS.md)
- `node autobuild/steps/tadk-checks.mjs`:
  - `time 30`: median 29.2; in the paired run 29.6
  - `play 60 10`: 4,000 histories, 33.0 ms each
  - `proof-imports`: ok
  - `kept spend item guard watch`: 457 cases kept, 26 corrected with a reason
  - `exports all`: 17 values and every type
  - `run spend item guard watch`: 640 cases answered as expected
  - `spot spend guard watch turns`: ok
  - `once plants`: all 11 faults found
  - `mended TADKS17`: 8 mended files named
- Not run: the full `pnpm verify` (not on the list of this task).

Read: autobuild/steps/TADK-common.md, autobuild/steps/TADKS17.md (its files), autobuild/steps/tadk-checks.mjs, docs/DECISIONS.md (the TADKS17 lines), packages/ads/src and packages/ads/test.
