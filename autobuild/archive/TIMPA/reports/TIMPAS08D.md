STATUS: DONE

A money column whose header says thousands or millions is a question in the rules, and the merge refuses the
model's money field there with `bad_currency`, also when the model names the currency. Nothing is multiplied.

## Done when

- `pnpm verify` exits 0: run whole in the background, log `.tmp/timpas08d-verify.log`, 65,017 tests passed,
  48 skipped, `verify: ok in 1327.8 s`; no source, test or document changed after it began, only this report.

Verify: exit 0

- The new test files pass: `packages/intake/test/header-scale.test.ts` (24 tests) and
  `packages/server/test/intake/ai-map-header-scale.test.ts` (10 tests), all titled `header scale:`.
- `pnpm test packages/intake/ packages/server/test/intake/ packages/server/test/ai-eval tools/kpi/test/intake-map.test.ts`:
  exit 0, 49 files, 2,876 tests passed.
- `node tools/kpi/intake-map.mjs --print --gate`: exit 0; KIMP8 100 % (30 of 30); KIMP2 has no value (no model key),
  before and after alike.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.

## What was built

- `shapes.ts`: `saysScale`, not exported, with the marks and words in one place above it; `headerCurrency` gives `null`
  for such a header, so `currencyOf` of `propose.ts` leaves the column open before it looks at a currency column, a mark
  or the workspace. `propose.ts` needed no change.
- `ai-map-request.ts`: the same reader, word for word; `readHeader` has `hasScale`, `headerCurrency` gives `null`, and a
  new money field under such a header never counts as the rules' own.
- `ai-map-answer.ts`: `numberTransform` refuses money under such a header first of all, before rows, signs and currency.
- Number fields (rule 5): they read such a column as before. A new field of unmarked amounts is a number and its label
  (`Revenue kEUR`) still says the scale. Text fields likewise.
- Marks in the cells (rule 4): none of `100 tkr`, `1,5 mkr`, `12 kEUR`, `3 MSEK` gave an amount, and none does. In the
  rules a column of them has no signs of a number and is a question; `applyPlan` gives `invalid_money` and no value.
  Tested with 21 such cells and 8 transforms. A few of them among many plain amounts: the plain ones are read, these are
  left out with `invalid_money`. So only tests were added there.

Exports changed: none in `@erp/intake`. Inside the server, the object `readHeader` returns has one more member, `hasScale`.

Left out:
- From the brief's list, where they are ordinary words:
  - 11 marked codes that are words of English or Swedish (`kall kern kron mall mars mils tall tars tern tron tsar`)
    say no scale, unless the code is in the only capitals of the header (`Price MARS`). `Mars` is the month.
  - `MN` in capitals counts only beside a code or a sign (`SEK MN`); `Sales MN` may be Minnesota. `mn` counts anywhere.
  - What follows `per` is a unit: `Cost per thousand`, `Pris per tusen`, `Price per m EUR`. So is a `k`, `t`, `m` after a
    slash: `SEK/m`, `Pris/t SEK`.
  - `t` and `m` in `t.o.m.`, `t o m`, `m.m.`, `m m`; `000` of a number (`1 000 SEK`, `1'000 EUR`).
- Not in the list, not read, and therefore still read without a word as before: billions (`mdkr`, `miljarder`, `bn`),
  `1000s`, `x1000`, `1000 SEK`, `1000-tal kr`, `tusentals`, `miljontals`, a capital mark joined to the end of a code
  (`USDM`, `EURK`), small letters there (`eurm`), and a mark and code joined to digits (`TEUR2024`).
- Questions that cost a person a look though they may be ordinary: `Size M (EUR)`, `Sales MN ($)`, `Pris SEK m moms`; the
  brief's rule on `k`, `t`, `m` directly beside a code or sign says so.

Figures: before and after are the same, line by line (the logs of both runs were compared; only the duration differs).
- rules only: all tables type 81.9 %, right 76.4 % (282 of 369); held-out right 75.1 % (103 of 137); fresh right 45.2 %
  (57 of 126), type 61.9 %
- ceiling: all tables type 100 %, right 99.7 % (368 of 369); held-out right 99.2 % (136 of 137); fresh with the stand-in
  100 % (126 of 126)
- wrong 0 % everywhere; KIMP2a 100 % (606 of 606)

Test findings: none. The list of `ai-map-header-currency.test.ts` holds `Pris Tkr` and `kSEK`, but only asks that both
readers agree, which they do.

Deviations:
- Read as a scale beyond the brief's list, each a mark directly beside a code or a sign: `EURm`, `SEKm` (capitals, then a
  mark in small letters), `mnkr`, `USD MM`, `SEK MN`, `£000`, `EUR 000`, `MUS$`. Read without a word they would be
  1,000 or 1,000,000 times too small, the error this step repairs. It is in `docs/DECISIONS.md`.
- Rule 14: nothing was searched; this is a small word list tied to the package's own reader.

Skipped: none.

For the chain session:
- `open` has no member for a reason and got none: `column_unmatched` carries the header, and the header (`kEUR`) says it.
  A screen could say "these amounts are in thousands" from the header, or offer a factor, only if the plan gets a scale.
- Billions (`mdkr`, `miljarder`, `bn`) and the other forms under `Left out:` are still read as plain amounts. The first is
  the same fault, a thousand times larger; the brief names thousands and millions only.
- Currencies written as words (`Pris i kronor`, `Price in euro`) stay open, as the brief says.
- The model's system text does not mention scales; the merge refuses such an answer in any case.
