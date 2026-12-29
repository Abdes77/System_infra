STATUS: DONE

`packages/experiment-rules` now answers how far a version is ahead (`leadOf`), what that means (`verdictOf`, `verdictOfRates`), whether the giving out was sound (`splitIsBroken`) and how long a test needs (`forecast`).

## Done when

1. `node packages/experiment-rules/test/run-cases.mjs lead verdict split forecast` exits 0:
   `lead: 73 of 73`, `verdict: 69 of 69`, `split: 22 of 22`, `forecast: 24 of 24`.
2. `pnpm test packages/experiment-rules`: `Test Files 9 passed (9)`, `Tests 180 passed (180)`, with the five new files `lead`, `verdict`, `rates`, `split` and `forecast`.
3. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0 each (`verify: ok`). As section 12 of the track's rules says, the full `pnpm verify` was not run.
4. Times and wrong cases: the next two parts.

## Time of one million calls of `verdictOf`

Three stages and three entries of `drawnCounts` per call, no guard goal, one figure changed between calls; Node 22, one core. Two processes of eight rounds each per row; the machine is shared and its speed varied by about two.

| Input | Fastest | Slowest |
| --- | --- | --- |
| two versions | 0.47 s | 0.91 s |
| four versions | 1.05 s | 1.82 s |
| two versions with `uncut` | 0.68 s | 1.20 s |
| four versions with `uncut` (not asked for) | 1.31 s | 2.55 s |

The three kinds the brief names stay below 2 s in every round. Only two versions stay below the 1 s aimed at in every round. Four versions **and** `uncut` together went above 2 s in 9 of 16 rounds; S06a should count with about 2 µs for such a call. The script for these times is not in the repository.

Wrong cases: none. There is no `disputed.json`.

## What the tests hold beside the cases

- With `fast-check` and a fixed seed: every property the brief lists. The test of the winner also counts that enough winners and drops occurred, so it cannot pass for want of them.
- `split.test.ts`: the nine printed values of rules section 5 against the distribution function within 0.5 %, the table of `simple-statistics` (which ends at 0.005), and the reference.
- `forecast.test.ts` compares with the reference, which counts up one unit at a time.
- Nine lines of `src` were broken on purpose, one at a time. Six were caught at once; the other three (leads that are no number, the 15 in `split.ts`, the rounding in `forecast.ts`) got a test each and are caught now.

## Rule 14

- Chi-square is own code from the formula in `src/split.ts`, because `src` may import only `@erp/ads-signals` (design 7.2). Nothing was copied and no other library was searched for, since none could be used.
- The two-share comparison is `compareRates` of `@erp/ads-signals`. Tests use the installed `simple-statistics` and `fast-check`.

## Deviations:

- Two files the brief does not name: `src/check.ts` (refusals and reading a version's member, shared by the five files; S04 and S05 can use it) and `test/generate.ts` (random stages for the tests).
- x of the chi-square is computed as Σ count² / expected − units, the same figure in one pass. The chance is worked out only for x above 15, since below it is always above 0.0001.
- `forecast` doubles the units until the lead is proven and then bisects over whole units.
- Refusals beyond the list in rules section 2, and the other choices, are the seven `TAB7S03` lines in `docs/DECISIONS.md`. The one to look at: a contradictory total of a guard goal is refused only when that guard is looked at, which it is not once the winner goal shows the challenger worse.

## Skipped:

None.
