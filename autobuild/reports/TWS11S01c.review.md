One problem found and fixed, one header line completed.

## Found and changed
1. **Medium (a personal number gets through), fixed.** `jsvat` takes `CZ` with 8 to 10 digits and three digits more as a right number. `personalVatNumber` knew only 9 or 10 digits, so `CZ` + a birth number + three digits passed `checkVAT` and was answered `false`: TWS11S01 would have shown it. It is now `true` for 12 and 13 digits too; 11 digits (a legal entity's eight and three) stay `false`. Three cases added to `personal-number.test.ts`, one line in `docs/DECISIONS.md`, because the brief says "9 or 10 digits".
2. **Low, header only.** The header of `personal-number.ts` now also names the Dutch VAT numbers from before 2020: a sole trader's holds the citizen service number (BSN), and its form does not tell. The answer stays `false`, as the brief has it. From my own knowledge, not looked up here.

## For the chain session
- Because of 2, an old Dutch VAT number of a sole trader, still found on websites, would be shown by TWS11S01. Whether to leave out all Dutch numbers is a choice for the plan; nothing was changed for it.

## Checked
- The rules of the four countries against the brief: date ranges, weights, century signs, check characters. The builder's deviations (31 February in Sweden, 29 February of year 00 in Denmark and Norway) are on the careful side.
- `personalVatNumber` against random numbers that `jsvat` takes as right, for Sweden, Spain (every first character), Czechia (8 to 13 digits), Bulgaria, Latvia, Portugal and Ireland: only the Czech gap above.
- Lock file: only the entries of `stdnum` and `jsvat` differ; version, licence and integrity of `jsvat` match the npm registry; no dependencies, no postinstall script.
- `stdnum` is left in `packages/` only as the refused case of `imports.test.ts`. No sign in the code of anything taken from it; its sources were not opened for a comparison.
- No frozen contract file changed. No file was copied, so no `THIRD_PARTY.md` row is needed.

## Commands run after the changes
- `pnpm test packages/knowledge`: 9 files, 224 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- `pnpm install --frozen-lockfile --offline`: done without a change.
- The full `pnpm verify` was not run: `autobuild/steps/TWS11-common.md` leaves it to TWS11S04z.
