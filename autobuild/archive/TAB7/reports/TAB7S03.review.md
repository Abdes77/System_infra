# Review of TAB7S03

One small gap in the tests found and closed. No fault found in `src`, which is unchanged.

## Found and changed

1. **Low: nothing proved that the variance is held at 0** (rules section 2: "not below 0"). With `Math.max(0, …)` taken out of `leadAt` in `packages/experiment-rules/src/lead.ts`, every test and frozen case still passed, although `low` and `high` become NaN for equal values whose `squares` are short by rounding. A version could then neither win nor be dropped.
   Changed: the test "nothing in squares that are short by rounding only" in `packages/experiment-rules/test/lead.test.ts` also asserts `low: 0` and `high: 0`. It fails without the guard and passes with it.

## Wrong cases

There is no `disputed.json`, so there was nothing to decide or delete. I corrected no frozen case. I read the name and rules line of all 188 cases of the four groups, not every figure in them; that the code agrees with all of them is shown by the runner.

## Checked

- **Formulas** of `lead.ts`, `split.ts` and `forecast.ts`, and of R in `test/reference.ts`, against rules sections 2, 5 and 6, line by line. R stands once in `src` (`boundOf`) and is used by lead and forecast.
- **`verdictOf` against a second version of rules section 3** that I wrote for this review, with the leads from `test/reference.ts`: 12,000 random inputs (one to three stages and challengers, dropped challengers, missing shares and totals, up to two guard goals of either measure, `uncut` with other units, `watching`, `complete`). No difference in state, winner, `drop`, `leads` or `leadsDiffer`; every state but `broken` occurred, which it left out. The script is not in the repository.
- **Tests that bite:** 26 changes made to `src` one at a time, all undone. 23 were caught. Of the other three, one is the gap above; two do not change the answer (`versions < 2` in `split.ts`, where x is 0 anyway, and a change that added 0).
- **The choice the builder pointed at:** a contradictory total of a guard goal is refused only when that guard is looked at. Accepted: the challenger is dropped by the winner goal then, and the guard's lead has no part in the answer.
- **Scope and rule 14:** only the two extra files the builder's report names (`src/check.ts`, `test/generate.ts`); `src` imports `@erp/ads-signals` only in `rates.ts`; the frozen files of S02a and S02b are not in the diff; no dependency added, no sign of copied code, no change needed in `THIRD_PARTY.md`.

## Time of one million calls of `verdictOf`

My own measurement, five rounds each, three stages and three entries of `drawnCounts`, no guard goal:

| Input | Fastest | Slowest |
| --- | --- | --- |
| two versions | 0.49 s | 0.79 s |
| four versions | 1.07 s | 1.21 s |
| two versions with `uncut` | 0.65 s | 0.76 s |
| four versions with `uncut` | 1.50 s | 1.60 s |

All within the 2 s allowed; four versions miss the 1 s aimed at. The builder saw up to 2.55 s for four versions with `uncut` on the same shared machine, so S06a should still count with about 2 µs for such a call.

## Commands, run after the change

- `node packages/experiment-rules/test/run-cases.mjs lead verdict split forecast`: exit 0; 73, 69, 22 and 24, all agreed
- `pnpm test packages/experiment-rules`: 9 files, 180 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- No full `pnpm verify`: section 12 of the rules file excludes it for this step and its review.

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or by this review.
