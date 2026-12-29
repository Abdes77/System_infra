No changes needed.

Reviewed: `git diff 90f5b69b8 1ecb57476`, against `autobuild/steps/TIP9S03.md`. Nothing in the working tree was changed besides this file.

## What was checked

- **`normaliseIdentifier`**: the order of the brief (NFKC, upper case, NFKC, filter, NFKC), the limit counted in code points and refused, not cut. An extra run outside the repository over every code point and about 7.4 million random sequences of letters and marks: twice is always once, and only letters and digits stay.
- **`checkDigit`**: table, weights, place 9 and the regions where the digit is compulsory match the brief. The reference calculation imports nothing and works another way. `iso10087` always answers `none`. A value that is too long is `none`, not an error.
- **Readings**: form, limits, needless zeros, and which reading is kept as the last. An extra run of 300,000 random pairs against `BigInt`: 0 differences. Texts of a million characters are refused within milliseconds.
- **Copied code**: `vin-check-digit` 1.0.1 was fetched and read, not run. Licence MIT, copyright line and `gitHead` are the ones in `THIRD_PARTY.md`; the notice stands in the source file.
- **Tests**: every item of "Done when" has a case that asserts it; the 30,000 is proved from a counter, and the generated numbers are shown to reach all three answers.
- **Scope**: the frozen paths of the step are untouched, no frozen contract file changed, no `pending` is left in the three files, no dependency was added.

## Commands run

- `node tools/db/ensure.mjs && pnpm vitest run packages/units`: 9 files, 262 tests passed. The step's three files alone: 100 passed in 586 ms, slowest case 147 ms.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm check:licences`: ok, 902 packages.
- The full `pnpm verify` was not repeated, as the brief directs: the builder's report has `Verify: exit 0`, and no code changed since. That line was not confirmed by a run of my own.

## Noted, not a fault

- The time of a reading is judged by its form only, as the brief says (no `Date` in this package): `2026-13-45T99:99:99.999Z` passes. The server's `addUnitReading` takes a `Date`, so its text is always a real time.
