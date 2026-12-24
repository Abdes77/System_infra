STATUS: DONE

Built: `tools/kpi/automations-kernel.mjs` with `tools/kpi/automations-kernel/` (`histories`, `trials`, `days`, `faults`, `verdicts`, `jobs`, `worker`, `random`, `kernel`, `misses.json`), its test, and `packages/automations/test/histories.json`.

**Result.** KSI 1 meets its target: 0 of 100,000 histories (3,997,475 events) break a rule, and 8 of 8 planted faults are found. **KSI 2 misses its target: 105 of 484 judged cells.** The four figures miss nowhere (at most 2.1 %, target 5 %), so the 30 stays.

Changed in src: none

## The 105 misses

All are in `misses.json`, each with its number and one line of reason. None shows a fault of the code.

- **One count above 3.5 %: 75 cells, all in busy traffic** (worst 5.7 %). The split may err 1 in 1,000 at each event, and with 60,000 units each in stages 3 and 4 that adds up: 2.9 to 4.2 % for the count at 2 % of units, 4.2 to 5.7 % for those at 5 %. In quiet traffic no count misses. P15 measured 5.2 % when planning.
- **All causes above 15 %: 21 cells, every busy one** (16.4 to 19.7 %). It follows from the counts.
- **Halved result: 1 cell**, 5 % at -2 points in quiet traffic: found in 84.4 %, target 95 %. P25 expected about 85 %.
- **Breakdown not sent back within 15 minutes: 8 cells.** Seven have the peak hour (mean 1: all five numbers of tenants, 54 to 96 minutes; mean 5: 2 and 5 tenants, 40.5 and 21): the peak hour sets the threshold for the whole day. The eighth is mean 1 with 2 tenants in working hours, 30.5 minutes: the larger tenant is left out.

## Done when

1. **The three commands, twice each, alone on the machine; all exit 0:**

   | Command | Run 1 | Run 2 |
   | --- | --- | --- |
   | `--only KSI1 --gate` | 25.9 s | 26.4 s |
   | `--only KSI2 --gate-known` | 36.9 s | 30.3 s |
   | `--plant all --gate` | 14.7 s | 14.0 s |

   With the seconds taken out, `diff` finds no difference between the two runs of each. `--only KSI2 --gate` (strict) ends with 105 problems, as it should.
2. `pnpm exec vitest run packages/automations tools/kpi/test/automations-kernel.test.ts`: `Test Files 24 passed (24)`, `Tests 980 passed (980)`; 37 are the new ones. The slowest `it` takes 1.0 s (it starts workers), the next 0.36 s; only the two that start workers have the 20 s timeout.
3. `node autobuild/steps/tsi0-checks.mjs src-changes`: `tsi0 src-changes ok`.
4. `git diff --exit-code HEAD -- autobuild/kpi.json docs/KPI_LOG.md`: no change. I ran `--record --step TEST` once in full (67.8 s, exit 0, both readings and rows as the brief asks) and then put both files back from copies.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## Readings: equal versions sent back, in %

3,334 trials per cell; ± is 1.96 standard errors, the column "±" that of `most`; * misses its target (figures 5, each count 3.5, all 15).

| Rate | Offset | Traffic | Four figures | failures | most | quiet1 | quiet2 | ± | burst | All causes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 % | 0 | busy | 1.68 ± 0.44 | 4.23* | 4.53* | 4.98* | 4.89* | 0.71 | 0.00 | 18.75* ± 1.32 |
| 2 % | 0 | quiet | 0.69 ± 0.28 | 1.74 | 2.79 | 2.88 | 2.76 | 0.56 | 0.00 | 10.35 ± 1.03 |
| 2 % | +2 | busy | 1.02 ± 0.34 | 3.69* | 5.22* | 5.07* | 5.01* | 0.75 | 0.00 | 18.57* ± 1.32 |
| 2 % | +2 | quiet | 0.69 ± 0.28 | 1.77 | 2.37 | 3.42 | 2.46 | 0.52 | 0.00 | 10.35 ± 1.03 |
| 2 % | -2 | busy | 0.96 ± 0.33 | 3.15 | 4.62* | 5.61* | 4.83* | 0.71 | 0.00 | 18.00* ± 1.30 |
| 2 % | -2 | quiet | 0.60 ± 0.26 | 1.50 | 3.15 | 2.49 | 3.06 | 0.59 | 0.00 | 10.56 ± 1.04 |
| 5 % | 0 | busy | 1.71 ± 0.44 | 3.75* | 5.67* | 5.13* | 5.10* | 0.78 | 0.00 | 19.71* ± 1.35 |
| 5 % | 0 | quiet | 1.71 ± 0.44 | 1.29 | 2.85 | 2.70 | 2.19 | 0.56 | 0.00 | 10.23 ± 1.03 |
| 5 % | +2 | busy | 1.59 ± 0.42 | 3.15 | 4.35* | 4.86* | 4.38* | 0.69 | 0.00 | 17.16* ± 1.28 |
| 5 % | +2 | quiet | 1.38 ± 0.40 | 1.59 | 2.52 | 2.76 | 2.28 | 0.53 | 0.00 | 10.14 ± 1.02 |
| 5 % | -2 | busy | 1.89 ± 0.46 | 4.02* | 5.04* | 4.98* | 4.95* | 0.74 | 0.00 | 19.11* ± 1.33 |
| 5 % | -2 | quiet | 1.77 ± 0.45 | 1.68 | 3.03 | 3.21 | 2.37 | 0.58 | 0.00 | 11.49 ± 1.08 |
| 10 % | 0 | busy | 2.10 ± 0.49 | 4.08* | 4.44* | 4.41* | 4.53* | 0.70 | 0.00 | 18.27* ± 1.31 |
| 10 % | 0 | quiet | 1.35 ± 0.39 | 1.83 | 2.37 | 2.64 | 2.64 | 0.52 | 0.00 | 10.20 ± 1.03 |
| 10 % | +2 | busy | 1.62 ± 0.43 | 4.08* | 4.62* | 4.98* | 5.19* | 0.71 | 0.00 | 19.20* ± 1.34 |
| 10 % | +2 | quiet | 1.62 ± 0.43 | 1.71 | 2.64 | 2.82 | 3.36 | 0.54 | 0.00 | 11.40 ± 1.08 |
| 10 % | -2 | busy | 1.71 ± 0.44 | 3.45 | 5.13* | 5.16* | 4.74* | 0.75 | 0.00 | 18.72* ± 1.32 |
| 10 % | -2 | quiet | 1.50 ± 0.41 | 2.19 | 2.67 | 2.52 | 2.88 | 0.55 | 0.00 | 11.25 ± 1.07 |
| 20 % | 0 | busy | 1.56 ± 0.42 | 3.69* | 4.80* | 5.34* | 5.25* | 0.73 | 0.00 | 19.02* ± 1.33 |
| 20 % | 0 | quiet | 1.29 ± 0.38 | 1.68 | 1.95 | 2.64 | 2.19 | 0.47 | 0.00 | 9.21 ± 0.98 |
| 20 % | +2 | busy | 1.44 ± 0.40 | 3.57* | 4.26* | 4.50* | 4.80* | 0.69 | 0.00 | 17.16* ± 1.28 |
| 20 % | +2 | quiet | 1.68 ± 0.44 | 1.20 | 2.91 | 2.46 | 2.82 | 0.57 | 0.00 | 10.74 ± 1.05 |
| 20 % | -2 | busy | 1.89 ± 0.46 | 3.51* | 4.80* | 4.89* | 4.53* | 0.73 | 0.00 | 18.45* ± 1.32 |
| 20 % | -2 | quiet | 1.35 ± 0.39 | 1.35 | 2.70 | 2.25 | 2.88 | 0.55 | 0.00 | 10.29 ± 1.03 |
| 50 % | 0 | busy | 1.47 ± 0.41 | 3.39 | 4.53* | 4.38* | 4.68* | 0.71 | 0.00 | 17.04* ± 1.28 |
| 50 % | 0 | quiet | 1.23 ± 0.37 | 1.74 | 2.49 | 2.67 | 2.19 | 0.53 | 0.00 | 9.87 ± 1.01 |
| 50 % | +2 | busy | 1.32 ± 0.39 | 3.24 | 5.22* | 5.37* | 5.28* | 0.75 | 0.00 | 18.87* ± 1.33 |
| 50 % | +2 | quiet | 1.32 ± 0.39 | 1.32 | 2.73 | 2.58 | 2.49 | 0.55 | 0.00 | 10.17 ± 1.03 |
| 50 % | -2 | busy | 0.81 ± 0.30 | 3.15 | 4.59* | 4.77* | 4.41* | 0.71 | 0.03 | 16.38* ± 1.26 |
| 50 % | -2 | quiet | 1.20 ± 0.37 | 1.56 | 2.25 | 2.58 | 2.37 | 0.50 | 0.00 | 9.60 ± 1.00 |
| 80 % | 0 | busy | 0.84 ± 0.31 | 3.93* | 4.23* | 5.04* | 4.50* | 0.68 | 0.00 | 17.13* ± 1.28 |
| 80 % | 0 | quiet | 0.60 ± 0.26 | 1.47 | 2.82 | 2.13 | 3.06 | 0.56 | 0.00 | 9.57 ± 1.00 |
| 80 % | +2 | busy | 0.90 ± 0.32 | 3.00 | 4.89* | 4.98* | 4.80* | 0.73 | 0.00 | 17.13* ± 1.28 |
| 80 % | +2 | quiet | 0.69 ± 0.28 | 1.59 | 2.49 | 2.49 | 2.94 | 0.53 | 0.00 | 9.96 ± 1.02 |
| 80 % | -2 | busy | 1.23 ± 0.37 | 3.42 | 4.98* | 4.89* | 4.80* | 0.74 | 0.00 | 17.58* ± 1.29 |
| 80 % | -2 | quiet | 0.42 ± 0.22 | 1.41 | 2.73 | 2.37 | 2.82 | 0.55 | 0.00 | 9.36 ± 0.99 |
| 95 % | 0 | busy | 1.08 ± 0.35 | 3.78* | 4.77* | 4.80* | 4.77* | 0.72 | 0.00 | 17.79* ± 1.30 |
| 95 % | 0 | quiet | 0.63 ± 0.27 | 1.68 | 2.67 | 2.61 | 2.19 | 0.55 | 0.00 | 9.39 ± 0.99 |
| 95 % | +2 | busy | 0.96 ± 0.33 | 2.91 | 4.77* | 4.62* | 4.92* | 0.72 | 0.00 | 17.13* ± 1.28 |
| 95 % | +2 | quiet | 0.33 ± 0.19 | 1.80 | 2.61 | 2.94 | 2.73 | 0.54 | 0.00 | 9.96 ± 1.02 |
| 95 % | -2 | busy | 1.14 ± 0.36 | 3.75* | 4.59* | 4.56* | 4.50* | 0.71 | 0.00 | 17.37* ± 1.29 |
| 95 % | -2 | quiet | 0.60 ± 0.26 | 1.71 | 2.64 | 2.61 | 2.25 | 0.54 | 0.00 | 9.39 ± 0.99 |

## Readings: halved result found, in % (1,000 trials, target at least 95)

| Rate | Offset | Traffic | Found |
| --- | --- | --- | --- |
| 5 % | 0 | busy | 100.0 ± 0.00 |
| 5 % | 0 | quiet | 99.2 ± 0.55 |
| 5 % | +2 | busy | 100.0 ± 0.00 |
| 5 % | +2 | quiet | 100.0 ± 0.00 |
| 5 % | -2 | busy | 100.0 ± 0.00 |
| 5 % | -2 | quiet | 84.4* ± 2.25 |
| 20 % | 0 | busy | 100.0 ± 0.00 |
| 20 % | 0 | quiet | 100.0 ± 0.00 |
| 20 % | +2 | busy | 100.0 ± 0.00 |
| 20 % | +2 | quiet | 100.0 ± 0.00 |
| 20 % | -2 | busy | 100.0 ± 0.00 |
| 20 % | -2 | quiet | 100.0 ± 0.00 |
| 80 % | 0 | busy | 100.0 ± 0.00 |
| 80 % | 0 | quiet | 100.0 ± 0.00 |
| 80 % | +2 | busy | 100.0 ± 0.00 |
| 80 % | +2 | quiet | 100.0 ± 0.00 |
| 80 % | -2 | busy | 100.0 ± 0.00 |
| 80 % | -2 | quiet | 100.0 ± 0.00 |

## Readings: days (300 histories per cell)

Sent back by a burst in 14 days: 0 of 300 in all 40 cells (upper 95 % limit 1.0 %).

Failures 3, 5 and 10 times as many for good, a burst in a week of the third and fourth week: 0 of 600 weeks in all 120 cells (upper 95 % limit 0.5 %).

One tenant with 60 failing units in 10 minutes, sent back in % (target 2 from 5 tenants on; 1 and 2 tenants printed only):

| Pattern, mean | 1 tenant | 2 | 5 | 20 | 200 |
| --- | --- | --- | --- | --- | --- |
| working, 0.1 | 100.0 | 0.0 | 0.0 | 0.0 | 0.0 |
| working, 1 | 100.0 | 0.0 | 0.0 | 0.0 | 0.0 |
| working, 5 | 100.0 | 0.0 | 0.0 | 0.0 | 0.0 |
| working, 50 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |
| peak, 0.1 | 100.0 | 0.0 | 0.0 | 0.0 | 0.0 |
| peak, 1 | 100.0 | 0.7 | 0.3 | 0.0 | 0.3 |
| peak, 5 | 2.3 | 0.3 | 0.0 | 0.0 | 0.0 |
| peak, 50 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |

Breakdown from 2 % to 50 %, median minutes (target 15 from a mean of 1 on; 0.1 printed only):

| Pattern, mean | 1 tenant | 2 | 5 | 20 | 200 |
| --- | --- | --- | --- | --- | --- |
| working, 0.1 | endless | endless | endless | endless | endless |
| working, 1 | 7 | 30.5* | 10 | 9 | 8 |
| working, 5 | 4 | 5 | 5 | 4 | 4 |
| working, 50 | 2 | 3 | 3 | 2 | 2 |
| peak, 0.1 | endless | endless | endless | endless | endless |
| peak, 1 | 54* | 96* | 73.5* | 58* | 64* |
| peak, 5 | 10 | 40.5* | 21* | 12 | 15 |
| peak, 50 | 8 | 9 | 8 | 8 | 8 |

## Planted faults (5,000 histories each; the simulations 1,000 trials or 100 histories per cell)

- returned-picked: found by rule 1 broken in 101 of 5000 histories; rule 4 broken in 2123 of 5000 histories (2.1 s)
- first-limit-only: found by rule 2 broken in 3917 of 5000 histories (1.9 s)
- unread-content: found by rule 3 broken in 768 of 5000 histories (2.1 s)
- silent-watcher: found by rule 5 broken in 1318 of 5000 histories (2.2 s)
- tick-twice: found by rule 6 broken in 1792 of 5000 histories (1.9 s)
- burst-swings: found by rule 7 broken in 56 of 5000 histories (1.9 s)
- old-side-counted: found by rule 8 broken in 3912 of 5000 histories; 20 % +2 busy: figures 100.0 %, 2 of 2 cells missed (2.3 s)
- burst-against-mean: found by burst by chance, mean 5, 1 tenant, peak 100.0 %, 5 of 8 cells missed (0.3 s)

Beyond the brief, I put 18 other one-line faults into scratch copies of `src` (for example: no check of the limits' revision, 48 hours for 96, stage 4 never silent, `<=` for `<` in a limit, only one row asked whether a version is out). 17 broke the rule they belong to within 4,000 histories; the 18th (`returnedBases` ignored) stopped the run as "the draw is closed without a reason".

## For the reviewer

- **What the traffic decides.** With 20 times the units, stage 1 fills in its first hour, so its figures are looked at only once or a few times. A separate script with quiet traffic, one figure and no such rush gave 0.5 to 0.9 % looked at after every unit and 0.4 to 0.8 % once an hour; design 5.4 has 0.6 to 0.9 % for the same rates. The low figures here are therefore partly the hourly look.
- **Not in KSI 2:** the rule "3 tenants or 5 %" with its own switches. The review of S06 found it sends back sound versions of 10 to 80 tenants; the 0 of 300 above says nothing about that rule. In KSI 1 it only takes part as an event.
- **One quiet cell is close:** 2 % +2 quiet, a quiet ending, near 3.5 %. The counts do not depend on the rate, so this is chance around about 2.7 %.
- **The generator of KSI 1 never makes** more than two processes, three tenants, or a trial over tenants with fewer than 134.

Deviations:
- 3,334 trials per cell, not 10,000 (10,000 per rate and traffic, the least the brief allows): 10,000 would take more than the 60 s.
- The split is not walked with geometric draws. The next events that would all have to be new to cross are drawn as one binomial count; the crossing is exact and confirmed by `shouldReturn`, and a test compares it with a walk event by event.
- Days with many failing units: counts by the minute for all tenants but the largest; the largest and each single tenant are drawn only for the minutes in which they can matter. This is exact, unlike "the 12 largest and the rest as one sum"; a test shows it agrees with single units.
- At a look `shouldReturn` gets the figures with empty counts, at a crossing the counts of that one cause, at the end of each stage everything together. So each cause is measured by itself; a disagreement stops the tool.
- The weeks "from the third on" are the third and the fourth after the change, read together. Ten minutes do not slide over midnight.
- `histories.json` keeps the shortest history of each planted fault of KSI 1, because no history broke a rule of the package; for the same reason there is no `packages/automations/test/kept.test.ts`.
- My choices where the brief names nothing (tenant sizes, the mean of the peak pattern, pairs, the odd tenant) are in `docs/DECISIONS.md`.

Existing code (rule 14): the brief asks for a generator by hand (`mulberry32`, as in ads-signals). Of installed packages only `pure-rand` and `simple-statistics` came near; `d3-random` (ISC) on npm has binomial and Poisson draws, but would be a new dependency for about 100 lines. The samplers are my own writing of published methods (Hörmann 1993; Marsaglia and Tsang 2000); no file was copied.

Skipped: the full `pnpm verify`, as the brief says. No live check belongs to this step, and no screen was left out.
