No changes needed.

## What was checked

**Read against the brief and D21, D22:** `costs.ts`, `margin.ts` and the repairs in `states.ts`, `identifiers.ts`, `readings.ts` and `holdings.ts`, with their tests, the references and the new lines in `docs/DECISIONS.md`.

- Costs: only `base` is added, in `BigInt`; the refusals, `null` while no expected entry stands, pairs without a rate, the outlook per kind and `reverseOf` with extra members are as the brief says.
- `netOf`: order, a reader that throws (at once or by its promise), a missing earlier scheme, the posted invoice, the `RangeError`. The table of the 125 cases is worked out by patterns, not by the code's own loop.
- `marginOf`: `incomplete` before `tax_open`, no margin and no expected margin while incomplete, `net` `null` only for a price in another currency.
- Repairs 1 to 11: each is there, with a case that holds it.

**Run by the reviewer:**

- `node tools/db/ensure.mjs && pnpm vitest run packages/units`: 490 passed, 0 failed; slowest case 169 ms.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (typecheck answered in 0.4 s, so probably from its cache).
- `grep -nw pending` on `costs.ts` and `margin.ts`: nothing. `company`, `contact`, `deal` as whole words in `packages/units/src`: nothing.
- 17 deliberate faults, one at a time, in a scratch copy of the package (in `holdings.ts`, `states.ts`, `costs.ts`, `margin.ts`, `identifiers.ts`, `readings.ts`): the tests failed for every one. In that copy 427 of the 490 tests ran, all passing without a fault; I did not look into which were missing.
- `normaliseIdentifier` for every code point in seven surroundings: twice is always once; for every code point alone, its upper and lower case give the same spelling. The longest run of marks that is let through takes under 1 ms.

**Not run:** the full `pnpm verify`, as the brief tells the reviewer. The builder's report has `Verify: exit 0`; that is the builder's result, not repeated here. That the new tests failed before the repairs was not replayed on the old code; for repairs 2, 3, 7, 9 and 10 the faults above show it in part.

**Paths and licences:** the step changed no frozen contract file and none of the four paths that were not to be changed. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. `autobuild/state.json` is the orchestrator's change and was left alone.
