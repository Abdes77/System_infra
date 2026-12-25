STATUS: DONE

# TIP9S03 · Identifiers and readings

Built `normaliseIdentifier` (`packages/units/src/identifiers.ts`), `checkDigit` (`src/check-digit.ts`) and the reading rules (`src/readings.ts`).
Tests: `test/identifiers.test.ts`, `test/check-digit.test.ts`, `test/readings.test.ts`, `test/reference-identifiers.ts`.
One row in `THIRD_PARTY.md`, four lines at the end of the section `## Track TIP9` in `docs/DECISIONS.md`.

Verify: exit 0

## Done when

1. Check digits, `test/check-digit.test.ts`: `1M8GDM9AXKP042788` (`X`), `11111111111111111` (`1`), `1HGBH41JXMN109186` (`X`); a changed character gives `wrong`; another region gives `none` with `expected`; `7F…` gives `wrong`, `7A…` gives `none`; 16 and 18 characters, each of `I`, `O`, `Q`, lower case with spaces and hyphens; `iso10087` with `NL-HXAB7A33G506`. Passes in the run of item 5.
2. `describe('TIP9-K1 identifiers: 30,000 generated values')` in `test/identifiers.test.ts`: 10 seeds of 2,000 values from known pieces, 10 seeds of 1,000 numbers against `test/reference-identifiers.ts` (imports nothing), 0 differences, last case `counted 30,000` reads a counter. All 21 cases passed, the slowest of them 13 ms (`vitest run ... --reporter=verbose`).
3. `'\u1100-\u1161'` gives `'\uac00'`; twice is once (every code point up to U+3FFFF, and 5,000 random strings with lone surrogates); 64 code points pass and 65 are refused; only letters and digits; no other error.
4. Readings, `test/readings.test.ts`: the fixed cases and every refused form the brief lists; one case reads `src/readings.ts` and finds none of `Number(`, `parseFloat`, `parseInt`, `toFixed`.
5. `node tools/db/ensure.mjs && pnpm vitest run packages/units`: `Test Files 9 passed (9)`, `Tests 262 passed (262)`. My three files alone: `3 passed`, `100 passed`, `Duration 508ms`. `grep -nw pending` on the three source files finds nothing (exit 1).
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. `pnpm check:licences`: `licences ok: 902 packages`.
7. Full `pnpm verify` on the final files: `Test Files 2375 passed | 34 skipped (2409)`, `Tests 97063 passed | 63 skipped (97126)`, `verify: ok in 2979.3 s`, exit 0.

## Existing code

As the brief directs, without a new search: table, weights and loop of `vin.js` from `vin-check-digit` 1.0.1 (MIT), fetched with `npm pack` into the scratch folder and not run; notice in the file, row in `THIRD_PARTY.md`. No dependency added.

Deviations: none in the code. Two things happened on the way:
- I ran `prettier` on `packages/units` by mistake (the repository uses Biome); it rewrote files of other steps, the frozen ones among them. I wrote those files back from HEAD (`git show HEAD:<file>`); `git status` lists only this step's files (and `autobuild/state.json`, which was modified before I started and I did not touch).
- The first full `pnpm verify` would not have ended within the 60-minute limit I gave its shell; I stopped my own run and started it again with two hours. The full suite takes about 50 minutes on this machine, not four.

Skipped: none.
