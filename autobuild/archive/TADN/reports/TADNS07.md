STATUS: DONE

# TADNS07: Determinism

The generated inputs, the golden file with its runner, the five ways to repeat, the comparison with the reference
and the surface test are built. Nothing under `src`, `test/cases/**`, `cases-run.ts`, `reference.ts` or `package.json` was changed.
The first full `pnpm verify` failed on two timeouts outside this package; the second one exits 0 (see `Verify:`).

## Done when

- `node autobuild/steps/tadn-checks.mjs golden`: `tadn-checks golden: ok, 90 digests, blocks 0 and 9 repeated`, exit 0.
- `node autobuild/steps/tadn-checks.mjs exports DEFAULTS totals rates smoothedRate pacing waste anomaly fatigue compareRates splitBudget`:
  `tadn-checks exports: ok, 10 runtime exports`, exit 0.
- `node autobuild/steps/tadn-checks.mjs tests determinism.test.ts:20 golden.test.ts:10 golden.node.test.ts:30 reference.test.ts:9 surface.test.ts:4 source.test.ts:13`:
  `tadn-checks tests: ok, 3478 tests of packages/ads-signals`, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The package's `tsconfig.json` covers only `src`,
  so the test files were also typechecked with a temporary config: no error.
- `docs/DECISIONS.md`: five `- TADNS07:` lines.
- The lines `Differences:`, `Branches:`, `Compared:`, `Slowest test:`, `Finds:`, `Corrected:` and `Rule 14:` are below.
- Full `pnpm verify`, then `proof TADNS07`: `tadn-checks proof: ok, 53916 tests in 1433 files, autobuild/reports/TADNS07.verify.json written`.

Verify: exit 0 in 1304 s
53916 tests passed, 46 skipped, 0 failed; 1433 test files, of which 26 skipped. No test of this package is skipped.
This was the second run. The first failed after 1550 s with 2 failed and 53914 passed tests, both by timeout, both outside this package:
- `packages/server/test/isolation/print.test.ts`, "T10A case 8: tenant job print.render: a run for A reads and writes nothing of B, and B's output id in A's payload finds nothing" (5 s limit)
- `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)" (120 s limit)

As contract section 6 says, `erp_test` was dropped and set up and migrated again, and the whole verify was run again; both tests passed.
Neither test was changed. Why they were slow was not looked into; that the added load of this package had a part in it is not ruled out.

Differences: seed 4106, 10,000 cases of nine functions; called twice 0 of 90,000 calls, rows or items shuffled 0 of 40,000, members in another order 0 of 80,000, other functions in between 0 of 90,000, deeply frozen input 0 of 90,000; results that JSON would change: 0. The golden file is the same in all four runs (happy-dom, node, two child processes).

Branches: every count is above 0, in 10,000 cases per function; 2,500 have parameters of their own where the function takes any.
- `totals`: no row at all 551, no row in the range 969, rows left out 5681, every row added 2799, from equal to to 2569, a row on from 6673, a row on to 6721, parts of leads 4798, parts of customers 2985, sums above 10^12 285
- `rates`, a number / `null`: clickRate 8440 / 1560, leadRate 8392 / 1608, customerRate 8313 / 1687, costPerClick 8392 / 1608, costPerLead 8301 / 1699, costPerCustomer 7518 / 2482, returnOnSpend 8457 / 1543; all `null` 426, a rate above 1 908, a quotient past the finite numbers 159
- `smoothedRate`: tries and weight 0 327, tries 0 1118, weight 0 2125, hits 0 1516, prior rate 0 3336, tries, weight and prior rate above 0 4254
- `pacing`: under 3375, on_course 3942, over 1701, ratio equal to under 623, equal to over 528, limit 0 and nothing spent 493, limit 0 and spent 489, last day 1361, nothing left to spend 1606, a rest left out of the daily amount 4166
- `waste`: wasteful 3254, too little spent 451, probable enough 3775; expected 0 591, below 0.1 1117, 0.1 to 10 2975, 10 to 1,000 2997, 1,000 to 99,000 2221, 99,000 to 100,000 99 (at least 2 in every block, none above); leads below the expected 4576, at or above 5424, parts of leads 2954, probability between 0 and 1 6204
- `anomaly`: normal 2793, high 2364, low 883, insufficient_data 3960; judged by spend 1377, clicks 1422, leads 1399, costPerClick 778, clickRate 1064; no row of the day 523, no value that day 970, too few points 2467, exactly enough 970, a day without a row 3620, without a value 477, even number of points 3727, odd 2313, rows before the window 8426, later rows 6719; MAD 0 with score 0 1894, high 1640, low 410; MAD above 0 2087
- `fatigue`: tired 1812, recentRate null 1569, beforeRate null 594, too few recent impressions 4378, too few before 3582, no drop 1768, a drop that may be chance 303, tired exactly at the drop 108, clicks above impressions recent 178, before 585, a row of today 4782, rows before both windows 4778
- `compareRates`: a_better 917, b_better 910, no_difference 1125, inconclusive 314, insufficient_data by tries of a 2134, tries of b 2158, hits 1762, minDays 907, maxDays 1450, also after maxDays 1861; days equal to maxDays 1263, hits above tries 1212, common share 0 54, common share 1 958, parts of hits 2386
- `splitBudget`: locked 4137, not enough money 2849, item dropped to 0 1413, floor applied 1634, nothing to learn from 1584, held at hi 2219, held at lo 1569, units left over 1308, proportion compared by the reference 451, no items 1365, only locked items 1924, an item without figures beside one with 1374, no item with figures 785, figures without a click 134, a daily amount of 0 1326, part of the total left over 1235

Compared: block 0, seed 4106, 0 disagreements; totals 1000, rates 1000, smoothedRate 1000, pacing 1000, waste 1000, anomaly 1000, fatigue 1000, compareRates 1000, splitBudget 1000 of 1000. By hand, with a script outside the repository, all ten blocks of the nine functions as well: 0 disagreements, none left out.

Slowest test: 0.67 s alone (`golden.node.test.ts`, block 4 in a child process on the engine's slow path); in the first full verify, with four workers, 1.11 s.

Finds: none. No generated input showed a wrong answer of `src`.

Corrected: none

Rule 14: no search, as the brief says. `fast-check` was weighed and left out in the spec, because the golden file needs inputs that no library version changes. No package added, no file copied.

Does the golden file notice a change? In a copy outside the repository `0.6745` in `anomaly.ts` was made `0.6746`: the digest of `anomaly` in block 0 changed, the other eight did not. `determinism.test.ts` also holds functions that break each of the five promises, and each is found.

Deviations:
- The tests of the package took about 44 s of test time added up in the first full verify, not the "about 30 s" of contract section 5; the four files of this step take about 23 s of it alone. The 20 child processes make up most of that. Each test stays near 1 s; fewer cases were not an option.
- "Shuffled" is counted only for the four functions that take rows or items, "members in another order" only for the eight that take an object; for the others the repeat could change nothing.
- Three names were given an `export` outside the list under "Owns": `withPart` in `test/split-generate.ts`, `BRANCHES` and `branchesOf` in `test/split-run.ts`, so that there is no second copy.
- In `test/source.test.ts`, besides the added block, `sourceViolations` got a third argument with the allowed `Math` members. The rules for `src` are the same as before; the generators may use only `floor`, `imul`, `min` and `max`, as contract section 5 says.
- That the golden file also matches on GitHub's machine (Q41.210) shows only when its `verify` runs.

Skipped: none
