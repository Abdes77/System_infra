STATUS: DONE

`node tools/kpi/experiment-rules.mjs --only KTB5 --gate` measures with real chance (seed 4307) how often `verdictOf` is wrong, over 114 rows. The reading: every figure is inside its limit, in 165.5 s. Nothing in `packages/experiment-rules` had to be repaired.

## Done when

1. `KTB_STEP=TAB7S06a node tools/kpi/experiment-rules.mjs --only KTB5 --gate`: exit 0, `KTB5: target met`, 165.5 s with 4 worker threads on 4 CPUs (target under 300 s). Every row is under "The reading of every row".
2. `node tools/kpi/experiment-rules.mjs --only KTB5 --fault half-bound --gate`: exit 1, `target missed: wrong winner 36.6 % (1,098 of 3,000), limit 3.5 %, in "share of 20 %, 50/50"`, about 1 s. It writes neither file.
3. `pnpm test packages/experiment-rules tools/kpi/test/experiment-rules.test.ts`: `Test Files 14 passed (14)`, `Tests 267 passed (267)`. The tool's own test (34 tests) takes about 1 s. It holds the arguments, the rows and their numbers of runs, each limit on both sides (time included), what is written, the generator, and small runs.
4. `autobuild/kpi.json` has `KTB5` (value 14.49, `pass` true); `docs/KPI_LOG.md` has its one row, step TAB7S06a.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The repository's typecheck does not cover `tools/kpi`, so the new test and tool are not type-checked by it.
6. Also run: `run-cases.mjs lead verdict split forecast limits guard move`: 73, 69, 22, 24, 86, 79 and 97, all agreed.

As section 12 of the track's rules says, the full `pnpm verify` was not run.

Wrong cases: none. There is no `disputed.json`.

## The closest rows

- Closest to its limit: a share of 5 % at 80/20 with a doubled baseline, wrongly worse 3.32 % (398 of 12,000; limit 3.5 %). The plan expected 2.9 %, and the difference is about 2.5 standard errors. I checked this row outside the reading with other random numbers: 60,000 runs with this generator gave 2.95 % and 60,000 runs with the operating system's random numbers 2.94 % (each ± 0.07). So the reading is high by chance and the generator is not the cause. Nothing was changed after the reading. The same check for a share of 2 % gave 2.91 and 2.96 % (reading 3.02 %).
- `value` in kpi.json, 14.49, is the winner share of the row "largest tenth pays 40 % less" at sigma 1 (limit 16.0 %). That row is the limit of the method, not a pass of it. Among equal versions the largest is the 3.32 % above.

## The reading of every row

```
KTB5: seed 4307
Equal versions:
  share of 2 %, 50/50: wrong winner 0.8 % (24 of 3,000), limit 3.5 %; wrongly worse 1 % (30 of 3,000), limit 3.5 %
  share of 2 %, 80/20: wrong winner 0.13 % (4 of 3,000), limit 3.5 %; wrongly worse 1.63 % (49 of 3,000), limit 3.5 %
  share of 2 %, growing: wrong winner 0.2 % (6 of 3,000), limit 3.5 %; wrongly worse 0.83 % (25 of 3,000), limit 3.5 %
  share of 2 %, four versions: wrong winner 0.77 % (23 of 3,000), limit 3.5 %; wrongly worse 0.6 % (18 of 3,000), limit 3.5 %
  share of 2 %, watching 10/90: wrong winner 1.07 % (32 of 3,000), limit 3.5 %; wrongly worse 0 % (0 of 3,000), limit 3.5 %
  share of 5 %, 50/50: wrong winner 1.47 % (44 of 3,000), limit 3.5 %; wrongly worse 1.13 % (34 of 3,000), limit 3.5 %
  share of 5 %, 80/20: wrong winner 0.23 % (7 of 3,000), limit 3.5 %; wrongly worse 2.37 % (71 of 3,000), limit 3.5 %
  share of 5 %, growing: wrong winner 0.27 % (8 of 3,000), limit 3.5 %; wrongly worse 2.57 % (77 of 3,000), limit 3.5 %
  share of 5 %, four versions: wrong winner 1.23 % (37 of 3,000), limit 3.5 %; wrongly worse 0.77 % (23 of 3,000), limit 3.5 %
  share of 5 %, watching 10/90: wrong winner 1.3 % (39 of 3,000), limit 3.5 %; wrongly worse 0.07 % (2 of 3,000), limit 3.5 %
  share of 20 %, 50/50: wrong winner 1.63 % (49 of 3,000), limit 3.5 %; wrongly worse 1.8 % (54 of 3,000), limit 3.5 %
  share of 20 %, 80/20: wrong winner 0.8 % (24 of 3,000), limit 3.5 %; wrongly worse 2.6 % (78 of 3,000), limit 3.5 %
  share of 20 %, growing: wrong winner 0.93 % (28 of 3,000), limit 3.5 %; wrongly worse 2.47 % (74 of 3,000), limit 3.5 %
  share of 20 %, four versions: wrong winner 1.53 % (46 of 3,000), limit 3.5 %; wrongly worse 1.2 % (36 of 3,000), limit 3.5 %
  share of 20 %, watching 10/90: wrong winner 1.6 % (48 of 3,000), limit 3.5 %; wrongly worse 0.27 % (8 of 3,000), limit 3.5 %
  share of 50 %, 50/50: wrong winner 1.73 % (52 of 3,000), limit 3.5 %; wrongly worse 1.67 % (50 of 3,000), limit 3.5 %
  share of 50 %, 80/20: wrong winner 1.77 % (53 of 3,000), limit 3.5 %; wrongly worse 1.23 % (37 of 3,000), limit 3.5 %
  share of 50 %, growing: wrong winner 1.37 % (41 of 3,000), limit 3.5 %; wrongly worse 1.33 % (40 of 3,000), limit 3.5 %
  share of 50 %, four versions: wrong winner 1.67 % (50 of 3,000), limit 3.5 %; wrongly worse 1.67 % (50 of 3,000), limit 3.5 %
  share of 50 %, watching 10/90: wrong winner 0.4 % (12 of 3,000), limit 3.5 %; wrongly worse 0.53 % (16 of 3,000), limit 3.5 %
  share of 80 %, 50/50: wrong winner 1.23 % (37 of 3,000), limit 3.5 %; wrongly worse 1.13 % (34 of 3,000), limit 3.5 %
  share of 80 %, 80/20: wrong winner 2.4 % (72 of 3,000), limit 3.5 %; wrongly worse 0.77 % (23 of 3,000), limit 3.5 %
  share of 80 %, growing: wrong winner 1.87 % (56 of 3,000), limit 3.5 %; wrongly worse 0.97 % (29 of 3,000), limit 3.5 %
  share of 80 %, four versions: wrong winner 1.43 % (43 of 3,000), limit 3.5 %; wrongly worse 1.53 % (46 of 3,000), limit 3.5 %
  share of 80 %, watching 10/90: wrong winner 0.13 % (4 of 3,000), limit 3.5 %; wrongly worse 1.33 % (40 of 3,000), limit 3.5 %
  amounts sigma 1, 10 % not zero, 50/50: wrong winner 0.53 % (16 of 3,000), limit 3.5 %; wrongly worse 1.07 % (32 of 3,000), limit 3.5 %
  amounts sigma 1, 10 % not zero, 80/20: wrong winner 0.17 % (5 of 3,000), limit 3.5 %; wrongly worse 1 % (30 of 3,000), limit 3.5 %
  amounts sigma 1, 10 % not zero, growing: wrong winner 0.3 % (9 of 3,000), limit 3.5 %; wrongly worse 0.5 % (15 of 3,000), limit 3.5 %
  amounts sigma 1, 10 % not zero, four versions: wrong winner 0.43 % (13 of 3,000), limit 3.5 %; wrongly worse 0.37 % (11 of 3,000), limit 3.5 %
  amounts sigma 1, 10 % not zero, watching 10/90: wrong winner 0.4 % (12 of 3,000), limit 3.5 %; wrongly worse 0.1 % (3 of 3,000), limit 3.5 %
  amounts sigma 1, 30 % not zero, 50/50: wrong winner 1.07 % (32 of 3,000), limit 3.5 %; wrongly worse 1.2 % (36 of 3,000), limit 3.5 %
  amounts sigma 1, 30 % not zero, 80/20: wrong winner 0.53 % (16 of 3,000), limit 3.5 %; wrongly worse 1.23 % (37 of 3,000), limit 3.5 %
  amounts sigma 1, 30 % not zero, growing: wrong winner 0.57 % (17 of 3,000), limit 3.5 %; wrongly worse 1 % (30 of 3,000), limit 3.5 %
  amounts sigma 1, 30 % not zero, four versions: wrong winner 1 % (30 of 3,000), limit 3.5 %; wrongly worse 0.93 % (28 of 3,000), limit 3.5 %
  amounts sigma 1, 30 % not zero, watching 10/90: wrong winner 0.57 % (17 of 3,000), limit 3.5 %; wrongly worse 0.03 % (1 of 3,000), limit 3.5 %
  amounts sigma 2, 10 % not zero, 50/50: wrong winner 0.37 % (11 of 3,000), limit 3.5 %; wrongly worse 0.73 % (22 of 3,000), limit 3.5 %
  amounts sigma 2, 10 % not zero, 80/20: wrong winner 0.13 % (4 of 3,000), limit 3.5 %; wrongly worse 1.17 % (35 of 3,000), limit 3.5 %
  amounts sigma 2, 10 % not zero, growing: wrong winner 0.3 % (9 of 3,000), limit 3.5 %; wrongly worse 0.53 % (16 of 3,000), limit 3.5 %
  amounts sigma 2, 10 % not zero, four versions: wrong winner 0.4 % (12 of 3,000), limit 3.5 %; wrongly worse 0.4 % (12 of 3,000), limit 3.5 %
  amounts sigma 2, 10 % not zero, watching 10/90: wrong winner 0.6 % (18 of 3,000), limit 3.5 %; wrongly worse 0.07 % (2 of 3,000), limit 3.5 %
  amounts sigma 2, 30 % not zero, 50/50: wrong winner 1.23 % (37 of 3,000), limit 3.5 %; wrongly worse 1.1 % (33 of 3,000), limit 3.5 %
  amounts sigma 2, 30 % not zero, 80/20: wrong winner 0.3 % (9 of 3,000), limit 3.5 %; wrongly worse 1.7 % (51 of 3,000), limit 3.5 %
  amounts sigma 2, 30 % not zero, growing: wrong winner 0.53 % (16 of 3,000), limit 3.5 %; wrongly worse 1.43 % (43 of 3,000), limit 3.5 %
  amounts sigma 2, 30 % not zero, four versions: wrong winner 1.2 % (36 of 3,000), limit 3.5 %; wrongly worse 0.9 % (27 of 3,000), limit 3.5 %
  amounts sigma 2, 30 % not zero, watching 10/90: wrong winner 0.93 % (28 of 3,000), limit 3.5 %; wrongly worse 0 % (0 of 3,000), limit 3.5 %
Equal versions, baseline half or double the truth:
  share of 2 %, 50/50, baseline half: wrong winner 0.63 % (19 of 3,000), limit 3.5 %; wrongly worse 0.73 % (22 of 3,000), limit 3.5 %
  share of 2 %, 50/50, baseline double: wrong winner 0.93 % (28 of 3,000), limit 3.5 %; wrongly worse 1.13 % (34 of 3,000), limit 3.5 %
  share of 2 %, 80/20, baseline half: wrong winner 0.1 % (3 of 3,000), limit 3.5 %; wrongly worse 0.87 % (26 of 3,000), limit 3.5 %
  share of 2 %, 80/20, baseline double: wrong winner 0.14 % (17 of 12,000), limit 3.5 %; wrongly worse 3.02 % (362 of 12,000), limit 3.5 %
  share of 5 %, 50/50, baseline half: wrong winner 1.07 % (32 of 3,000), limit 3.5 %; wrongly worse 0.83 % (25 of 3,000), limit 3.5 %
  share of 5 %, 50/50, baseline double: wrong winner 1.6 % (48 of 3,000), limit 3.5 %; wrongly worse 1.47 % (44 of 3,000), limit 3.5 %
  share of 5 %, 80/20, baseline half: wrong winner 0.23 % (7 of 3,000), limit 3.5 %; wrongly worse 1.67 % (50 of 3,000), limit 3.5 %
  share of 5 %, 80/20, baseline double: wrong winner 0.33 % (40 of 12,000), limit 3.5 %; wrongly worse 3.32 % (398 of 12,000), limit 3.5 %
  share of 20 %, 50/50, baseline half: wrong winner 1.4 % (42 of 3,000), limit 3.5 %; wrongly worse 1.6 % (48 of 3,000), limit 3.5 %
  share of 20 %, 50/50, baseline double: wrong winner 1.6 % (48 of 3,000), limit 3.5 %; wrongly worse 2 % (60 of 3,000), limit 3.5 %
  share of 20 %, 80/20, baseline half: wrong winner 0.6 % (18 of 3,000), limit 3.5 %; wrongly worse 2.23 % (67 of 3,000), limit 3.5 %
  share of 20 %, 80/20, baseline double: wrong winner 1.2 % (36 of 3,000), limit 3.5 %; wrongly worse 1.57 % (47 of 3,000), limit 3.5 %
  share of 50 %, 50/50, baseline half: wrong winner 1.6 % (48 of 3,000), limit 3.5 %; wrongly worse 1.43 % (43 of 3,000), limit 3.5 %
  share of 50 %, 80/20, baseline half: wrong winner 0.97 % (29 of 3,000), limit 3.5 %; wrongly worse 1.97 % (59 of 3,000), limit 3.5 %
  share of 80 %, 50/50, baseline half: wrong winner 1.5 % (45 of 3,000), limit 3.5 %; wrongly worse 1.6 % (48 of 3,000), limit 3.5 %
  share of 80 %, 80/20, baseline half: wrong winner 1.1 % (33 of 3,000), limit 3.5 %; wrongly worse 2.2 % (66 of 3,000), limit 3.5 %
  amounts sigma 1, 10 % not zero, 50/50, baseline half: wrong winner 0.43 % (13 of 3,000), limit 3.5 %; wrongly worse 1.13 % (34 of 3,000), limit 3.5 %
  amounts sigma 1, 10 % not zero, 50/50, baseline double: wrong winner 0.67 % (20 of 3,000), limit 3.5 %; wrongly worse 0.9 % (27 of 3,000), limit 3.5 %
  amounts sigma 1, 10 % not zero, 80/20, baseline half: wrong winner 0.2 % (6 of 3,000), limit 3.5 %; wrongly worse 1 % (30 of 3,000), limit 3.5 %
  amounts sigma 1, 10 % not zero, 80/20, baseline double: wrong winner 0.13 % (4 of 3,000), limit 3.5 %; wrongly worse 0.9 % (27 of 3,000), limit 3.5 %
  amounts sigma 1, 30 % not zero, 50/50, baseline half: wrong winner 0.9 % (27 of 3,000), limit 3.5 %; wrongly worse 1.03 % (31 of 3,000), limit 3.5 %
  amounts sigma 1, 30 % not zero, 50/50, baseline double: wrong winner 0.97 % (29 of 3,000), limit 3.5 %; wrongly worse 1 % (30 of 3,000), limit 3.5 %
  amounts sigma 1, 30 % not zero, 80/20, baseline half: wrong winner 0.33 % (10 of 3,000), limit 3.5 %; wrongly worse 1.33 % (40 of 3,000), limit 3.5 %
  amounts sigma 1, 30 % not zero, 80/20, baseline double: wrong winner 0.73 % (22 of 3,000), limit 3.5 %; wrongly worse 0.8 % (24 of 3,000), limit 3.5 %
  amounts sigma 2, 10 % not zero, 50/50, baseline half: wrong winner 0.3 % (9 of 3,000), limit 3.5 %; wrongly worse 0.73 % (22 of 3,000), limit 3.5 %
  amounts sigma 2, 10 % not zero, 50/50, baseline double: wrong winner 0.47 % (14 of 3,000), limit 3.5 %; wrongly worse 0.73 % (22 of 3,000), limit 3.5 %
  amounts sigma 2, 10 % not zero, 80/20, baseline half: wrong winner 0.1 % (3 of 3,000), limit 3.5 %; wrongly worse 1 % (30 of 3,000), limit 3.5 %
  amounts sigma 2, 10 % not zero, 80/20, baseline double: wrong winner 0.1 % (3 of 3,000), limit 3.5 %; wrongly worse 0.9 % (27 of 3,000), limit 3.5 %
  amounts sigma 2, 30 % not zero, 50/50, baseline half: wrong winner 1.33 % (40 of 3,000), limit 3.5 %; wrongly worse 0.87 % (26 of 3,000), limit 3.5 %
  amounts sigma 2, 30 % not zero, 50/50, baseline double: wrong winner 1.07 % (32 of 3,000), limit 3.5 %; wrongly worse 1.1 % (33 of 3,000), limit 3.5 %
  amounts sigma 2, 30 % not zero, 80/20, baseline half: wrong winner 0.37 % (11 of 3,000), limit 3.5 %; wrongly worse 1.87 % (56 of 3,000), limit 3.5 %
  amounts sigma 2, 30 % not zero, 80/20, baseline double: wrong winner 0.43 % (13 of 3,000), limit 3.5 %; wrongly worse 1.03 % (31 of 3,000), limit 3.5 %
Equal versions with three guard goals:
  share of 5 %, 50/50: dropped by any goal 1.9 % (57 of 3,000), limit 3.75 %
  share of 5 %, 80/20: dropped by any goal 2.85 % (342 of 12,000), limit 3.75 %
  share of 20 %, 50/50: dropped by any goal 1.47 % (44 of 3,000), limit 3.75 %
  share of 20 %, 80/20: dropped by any goal 3.15 % (378 of 12,000), limit 3.75 %
Equal versions with three guard goals of which more is better (no limit, shown only):
  share of 5 %, 80/20: dropped by any goal 3.7 % (111 of 3,000), no limit
  share of 20 %, 80/20: dropped by any goal 3.97 % (119 of 3,000), no limit
Half again as good:
  share of 5 %, 50/50: found 100 % (1,000 of 1,000), at least 95 %
  share of 5 %, 80/20: found 100 % (1,000 of 1,000), at least 95 %
  share of 20 %, 50/50: found 100 % (1,000 of 1,000), at least 95 %
  share of 20 %, 80/20: found 100 % (1,000 of 1,000), at least 95 %
  amounts sigma 1, 10 % not zero, 50/50: found 100 % (1,000 of 1,000), at least 95 %
  amounts sigma 1, 10 % not zero, 80/20: found 100 % (1,000 of 1,000), at least 95 %
  amounts sigma 1, 30 % not zero, 50/50: found 100 % (1,000 of 1,000), at least 95 %
  amounts sigma 1, 30 % not zero, 80/20: found 100 % (1,000 of 1,000), at least 95 %
  amounts sigma 2, 10 % not zero, 50/50: found 100 % (1,000 of 1,000), at least 95 %
  amounts sigma 2, 10 % not zero, 80/20: found 100 % (1,000 of 1,000), at least 95 %
  amounts sigma 2, 30 % not zero, 50/50: found 100 % (1,000 of 1,000), at least 95 %
  amounts sigma 2, 30 % not zero, 80/20: found 100 % (1,000 of 1,000), at least 95 %
A sound split:
  units, 50/50: called broken 0.1 % (3 of 3,000), limit 0.5 %
  units, 80/20: called broken 0.13 % (4 of 3,000), limit 0.5 %
  units, 95/5: called broken 0.13 % (4 of 3,000), limit 0.5 %
  units, four versions: called broken 0.13 % (4 of 3,000), limit 0.5 %
The lead shown, true lead +50 %:
  share of 5 %, 50/50: lead shown +0.17 % off the true lead, limit 2 %
  share of 5 %, 80/20: lead shown -0.44 % off the true lead, limit 2 %
  share of 5 %, 95/5: lead shown -0.51 % off the true lead, limit 2 %
  share of 20 %, 50/50: lead shown +0.06 % off the true lead, limit 2 %
  share of 20 %, 80/20: lead shown +0.03 % off the true lead, limit 2 %
  share of 20 %, 95/5: lead shown -0.29 % off the true lead, limit 2 %
  amounts sigma 1, 10 % not zero, 50/50: lead shown +0.09 % off the true lead, limit 2 %
  amounts sigma 1, 10 % not zero, 80/20: lead shown -0.23 % off the true lead, limit 2 %
  amounts sigma 1, 10 % not zero, 95/5: lead shown -0.02 % off the true lead, limit 2 %
  amounts sigma 2, 10 % not zero, 50/50: lead shown -0.03 % off the true lead, limit 2 %
  amounts sigma 2, 10 % not zero, 80/20: lead shown -0.18 % off the true lead, limit 2 %
  amounts sigma 2, 10 % not zero, 95/5: lead shown -0.05 % off the true lead, limit 2 %
Largest tenth pays 40 % less, 10 % more payers: limit of the method, not a pass of it:
  amounts sigma 1, 10 % not zero, 50/50: winner 14.49 % (1,739 of 12,000), limit 16 %; apply 7.72 % (926 of 12,000), limit 8.9 %
  amounts sigma 1.5, 10 % not zero, 50/50: winner 5.94 % (713 of 12,000), limit 8.3 %; apply 0.92 % (110 of 12,000), limit 2.8 %
  amounts sigma 2, 10 % not zero, 50/50: winner 4.64 % (557 of 12,000), limit 6.2 %; apply 0.83 % (99 of 12,000), limit 2.6 %
```

For the chain session:
- Design 5.6 says at most 3.75 % for up to four goals together. That held with guard goals of which one is "more is better" (up to 3.15 %). At 80/20 with three guard goals that are all "more is better", equal versions were dropped in 3.70 % (winner goal a share of 5 %) and 3.97 % (20 %) of 3,000 runs; the plan expected 3.9 to 4.3 %. This row has no limit; the figure is in `detail` and in the log. The sentence in the design needs that exception.
- The largest tenth paying 40 % less: a worse version was still named the winner in 14.49, 5.94 and 4.64 % and would be applied without staff in 7.72, 0.92 and 0.83 % (sigma 1, 1.5, 2). Without the 2 points for chance, sigma 1 (14.0 and 6.9 %) and sigma 2 (4.2 and 0.6 %) would miss.

## Rule 14

- Searched once for a seeded generator in the repository: found mulberry32 in `packages/ads-signals/test/random.ts` (and copies of it). Not used: it repeats after 2^32 numbers and all its seeds lie on one circle, too short for some 12 billion units in independent runs. `random.mjs` has sfc32 instead, a few lines written from its published definition (public domain), and Box-Muller. No file was copied, no dependency added.

Deviations:
- The random generator, as above.
- `drawnCounts` is given only in the rows of the sound split, so a run called broken by chance cannot hide a wrong winner.
- What the brief left open (dropped versions in rows of four, `uncutBaseline` in the baseline rows, the meaning of `value`) is in the five `TAB7S06a` lines of `docs/DECISIONS.md`.

Skipped: none.
