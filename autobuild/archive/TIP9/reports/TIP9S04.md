STATUS: DONE

TIP9S04, holdings: whose a unit is, on which day, and what that decides. `src/days.ts` and `src/holdings.ts`
now hold the rules; no call of `pending` is left in them.

Verify: exit 0

## Done when

1. `describe` `TIP9-K1 holdings: 50,000 generated histories`: `packages/units/test/holdings.test.ts`, 50 blocks by
   seed (`mulberry32`) of 1,000 histories, last case `counted 50,000` from a counter. 0 differences for
   `applyHolding`, `holderAt`, `holdingsOn`, `lastOwnHolding`, `holdingFor`, `callOffOrder`, `undoSale`,
   `inStockSince`, `daysHeld` against `test/reference-holdings.ts` (imports types only; written before the code).
   The last case also demands that each refusal, a sale undone and an order called off with and without costs
   happened at least 100 times.
2. `arrivalOf` over all 1,350 combinations against a hand-written table, every combination matching exactly one
   row; `orderRefusal`, `stateAfterArrival`, `comingIn`, `stateAfterHolder` the same way:
   `test/holdings-arrival.test.ts`.
3. Fixed cases by name for the rules and decisions: `test/holdings-cases.test.ts`.
4. Inputs are frozen in the fixed cases; `isDay` refuses 30 February and 29 February of a common year:
   `test/days.test.ts`.
5. `node tools/db/ensure.mjs && pnpm vitest run packages/units`: `Test Files 13 passed (13), Tests 413 passed`.
   My four files: 151 tests, 2.4 s together, slowest case 108 ms.
   `grep -nw pending packages/units/src/days.ts packages/units/src/holdings.ts`: nothing (exit 1).
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
7. `pg_ctlcluster 16 main start`, `pnpm verify` in the background to its end:
   `Test Files 2379 passed | 34 skipped (2413)`, `Tests 97214 passed | 63 skipped`, `verify: ok in 2869.1 s`,
   `Verify: exit 0`.

The full verify took about 48 minutes here, not the "about four minutes" of the rules. A first run had the
tool's one-hour limit, would not have finished in it, and I stopped it (my own processes) and started again
with two hours.

Existing code: none searched, as the brief says (the rules are this product's own).

DECISIONS: nine lines at the end of `docs/DECISIONS.md`, the brief's "decided by default" and two of mine
(the day is judged before the holder in `applyHolding` and `callOffOrder` refuses a day before ours began; what
`holderOf` and `daysHeld` answer for an undone holding and for an open one that never came).

Deviations: none.

Skipped: none.
