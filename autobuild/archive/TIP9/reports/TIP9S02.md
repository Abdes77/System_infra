STATUS: DONE

Step TIP9S02: states: which move a unit may make, and why not.

Verify: exit 0

## Done when

1. All 81 pairs for both askers: `test/states.test.ts`, `canMove: all 81 pairs for both askers`, over 5 holdings, arrived, hold,
   `saleOwned` and missing (6,480 cases per asker), against `test/reference-states.ts` (text rows and `if`s, no import, written
   before the code). 0 differences.
2. `TIP9-K1 states: 20,000 generated moves`: 20 blocks by seed of 1,000 moves each, 0 differences; `counted 20,000` proves the total
   from a counter and that `ok`, `ok` through `back`, and every refusal reason occurred.
3. `test/states-rules.test.ts`: with any pack the allowed moves are a subset of those without; frozen inputs are not written to;
   `UNIT_MOVES` is deeply frozen; fixed cases for `canMove`, `backState` (with and without a hold), `forSaleOf` and
   `saleOnMove` (all 27 pairs).
4. `node tools/db/ensure.mjs && pnpm vitest run packages/units`: `db ok`, `Test Files 6 passed (6)`, `Tests 162 passed (162)`,
   477 ms for the whole package. `grep -nw pending packages/units/src/states.ts`: no line (exit 1).
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
6. `pg_ctlcluster 16 main start`, then one full `pnpm verify` in the background to its end:
   `Test Files 2372 passed | 34 skipped (2406)`, `Tests 96963 passed | 63 skipped (97026)`, `verify: ok in 2852.2 s`, `exit 0`.

Deviations:

- The tests are in two files, `states.test.ts` (against the reference) and `states-rules.test.ts` (properties and fixed cases).
- "`back` is judged by rules 1 to 6 as they name it" is read literally: the holding and the changed holder refuse `back` from
  `sold` only, not from `reserved`; rules 7 and 9 and the pack do not apply to `back`.
- `backState` reads both the `from` and the `to` of each entry, so that a history that begins in the middle still has an answer.
- `autobuild/state.json` was changed in the working tree before I began; I did not touch it.

Decisions: eight lines at the end of `## Track TIP9` in `docs/DECISIONS.md`.

Existing code (rules 14 and 15): these rules are the product's own, so no search (the brief says so). Reused `mulberry32` of
`test/random.ts`. No new dependency.

Skipped: none.
