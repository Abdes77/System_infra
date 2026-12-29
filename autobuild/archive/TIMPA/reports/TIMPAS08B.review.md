# Review of TIMPAS08B

Three problems found and fixed. No frozen contract file changed. Nothing was copied from elsewhere.

## Fixed

1. **Medium: `Price (US $)`, `Price $US` and `Price US ($)` in a workspace with CAD were read as CAD without a word.** Only letters joined to the sign (`US$`) counted. Now `US`, `CA`, `AU`, `NZ`, `HK` and `SG` beside a `$`, with a space or brackets between, count too. Other letters stay words (`PRICE IN $`, `Total AR ($)`). Changed in both readers (`packages/intake/src/shapes.ts`, `packages/server/src/intake/ai-map-request.ts`), with a new test in the package and new headers in the shared list.
2. **Low: `Pris omr 2` (område) was read as Omani rial, and `Bob price` as bolivianos.** `OMR` and `BOB` are now in the list of codes that are words, in both readers. The list has 20 codes.
3. **Low: the merge of the model's answer undid the rules when no workspace currency is known.** Under `Price EUR`, with a currency column that has a blank code beside an amount, the rules leave the column open but the merge mapped it. No wrong currency came of it, the row only got an issue. It is refused now (`packages/server/src/intake/ai-map-answer.ts`), with a test.

`docs/DECISIONS.md` has three `(review)` lines at its end for these.

## Checked, no change

- The order of O3, the header's veto over marks and currency columns, blank codes, new fields, `isRulesTransform`, and that no export of `@erp/intake` changed.
- About 80 headers outside the tests, in Swedish and English, such as `Pris inkl moms SEK`, `Summa (EUR, exkl. moms)`, `Lön kr/mån`, `Pris/st EUR`, `PRIS_EUR_EXKL`, `Price $CAD`, `amountUsdTotal`. Apart from the problems above and the points below, they read as the brief says.
- 20,000 random headers with three workspace currencies through both readers: no difference. This was a temporary test, now removed.

## Left as it is, for the chain session

- **`top_price` and `total_all_sites` are read as Tongan pa'anga and Albanian lek.** The brief says so word for word (a code set apart by `_`), but in `_` headers that sign is only a space, so it is a silent wrong currency. I agree with the builder: better a question unless the code stands last or in brackets.
- **`Price Mex$` or `Price Can$` in a workspace with USD is read as USD.** Three letters before a sign cannot be told from a word (`Sum$`).
- **`Price R$` in a workspace with BRL is a question now;** before, it was BRL. The package's `$` does not include BRL.
- **`Saldo ISK` is read as Icelandic krona.** In Swedish files ISK is often investeringssparkonto.
- **`kEUR` is read as EUR without its thousands.** The decisions name only `MEUR` and `Tkr` as open.

## Checks run after the changes

- Both files of this step: 39 tests pass.
- `pnpm test packages/intake/ packages/server/test/intake/ packages/server/test/ai-eval tools/kpi/test/intake-map.test.ts`: 45 files, 2,812 tests pass.
- `node tools/kpi/intake-map.mjs --print --gate`: exit 0. The rules-only figures for all tables and held-out, and KIMP2a, are those of the builder's report.
- typecheck, lint, check and the other checks of the plan for this step: exit 0.
- The full `pnpm verify` was not run again, as the brief says for the reviewer.
