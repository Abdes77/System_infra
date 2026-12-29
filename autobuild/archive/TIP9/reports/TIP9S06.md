STATUS: DONE

TIP9S06, costs and margin: `totalsOf`, `expectedCosts`, `stands`, `reverseOf` (`src/costs.ts`) and `netOf`, `marginOf` (`src/margin.ts`) are written, and the eleven repairs of S02 to S04 are made.

Verify: exit 0

## Done when

- **Fixed cases for every rule by name.** `test/costs.test.ts` and `test/margin.test.ts` cover every case the brief lists. They pass in `node tools/db/ensure.mjs && pnpm vitest run packages/units`.
- **`netOf` over all 125 combinations.** In `test/margin.test.ts`, "answers every combination of the three readers, and calls none after the deciding one" compares answer and calls with a table made from two patterns over the three letters. It passes.
- **`TIP9-K1 costs: 20,000 generated lists of entries`.** In `test/costs-generated.test.ts`: ten seeds of 2,000 lists, 0 differences from `test/reference-costs.ts`, and the case `counted 20,000` passes. The reference was written before the source and has only `import type`.
- **`pnpm vitest run packages/units`.** `Test Files 16 passed (16), Tests 490 passed (490), Duration 2.56s`. My eight new or changed test files run alone in 1.18 s; the slowest case takes 168 ms.
- **No `pending` in the two source files.** `grep -nw pending packages/units/src/costs.ts packages/units/src/margin.ts` finds nothing.
- **Gates.** `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exit 0.
- **Full `pnpm verify`.** Run once in the background, after everything else, with nothing changed meanwhile. The log ends `verify: pnpm test ok in 2930.6 s`, `verify: ok in 2930.7 s`, `Verify: exit 0`.

## Repairs

The tests were written first and run against the old code: 68 failed, then all passed after the repairs.

- Repairs 1, 2, 3, 6, 7, 9 and 10 changed the code, and their tests failed before the change.
- Repairs 4, 5, 8 and 11 add cases for behaviour that was already right. Within 4, `'i\u0307'` and `'\u0390'` already gave the wanted letters.
- `test/reference-identifiers.ts` has a new `referenceSpelling`, compared over 5,000 generated values. `reference-states.ts` and `reference-holdings.ts` are changed on their own, without code from `src`.

## Rules 14 and 15

No search on npm or GitHub, as the brief says, and nothing copied.

Deviations:
- `src/costs.ts` also exports `exactAmount` and `exactMoney` for `margin.ts`. They are not in `index.ts`, so the public names are unchanged.
- `totalsOf` judges only `base`, since `amount` is never added. `reverseOf` negates both and refuses either with `amount_invalid` when it is no safe integer.
- `netOf` throws the `RangeError` for an unknown scheme synchronously, before it makes a promise.
- The generated cases are in their own file, `test/costs-generated.test.ts`.
- `autobuild/state.json` was already modified when the step began; I did not touch it.
- One of my shell waits for the verify run was stopped at its time limit. It was only a wait loop; the verify run itself finished with exit 0.

Skipped: none.
