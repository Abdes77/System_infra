STATUS: DONE

Verify: exit 0

A money column whose header names a currency is now read in that currency, or left open when the table disagrees or nobody can be sure. `Price EUR` and `price_eur` in a workspace with SEK give `currency: { fixed: 'EUR' }`.

## Done when

1. **`pnpm verify` exits 0.** One full run after the last change to source and tests: `verify: ok in 1639.4 s`, `exit 0` (`.tmp/timpas08b-verify.log`).
2. **Both new test files pass:** 38 tests, 31 in `packages/intake/test/header-currency.test.ts` and 7 in `packages/server/test/intake/ai-map-header-currency.test.ts`.
3. **All of `packages/intake`, `packages/server/test/intake`, `packages/server/test/ai-eval`, and `tools/kpi/test/intake-map.test.ts` pass:** the plan's `pnpm test ...` command exits 0 in the final run. An earlier run failed once, see `Verify notes:`.
4. **`node tools/kpi/intake-map.mjs --print --gate`** exits 0.
5. **The other checks of the plan** (existing tests only added to, files changed in the package, the sentence in part-40-core, the DECISIONS lines, typecheck, lint, check) were run and pass. The checks that read this report run after it.

## What was built

- `packages/intake/src/shapes.ts`: `headerCurrency(header, usual)` gives a code, `null` (nobody can be sure) or `undefined` (names none).
- `packages/intake/src/propose.ts`: `currencyOf` uses it between the marks and the workspace's currency. `isHeaderDenied` compares it with every code of the currency columns, every mark in the whole column, and amounts without a code.
- `packages/server/src/intake/ai-map-request.ts`: the server's own reader, moved from `ai-map-answer.ts` and brought to the same rules, and `isRulesCurrency` for `isRulesTransform`.
- `packages/server/src/intake/ai-map-answer.ts`: uses that reader.
- The two readers are held together by a test over about 60 headers with 9 workspace currencies, and over all ISO codes in four spellings.

Exports changed: none of `@erp/intake`. Inside the server, `ai-map-request.ts` now exports `headerCurrency`, `readHeader`, `signMeans` and `canMean` for `ai-map-answer.ts` and the test.

Figures: the same before and after, no difference.

| | type | right | wrong |
|---|---|---|---|
| all tables, rules only | 81.9 % (50 of 61) | 76.4 % (282 of 369) | 0 |
| held-out, rules only | 80.9 % (17 of 21) | 75.1 % (103 of 137) | 0 |
| fresh, rules only | 61.9 % (13 of 21) | 45.2 % (57 of 126) | 0 |
| fresh, rules and stand-in | 100 % (21 of 21) | 100 % (126 of 126) | 0 |

KIMP2a is 100 % (606 of 606). In the ceiling test, all tables with the stand-in give 99.7 % (368 of 369) and held-out 99.2 % (136 of 137).

Test findings: none. No existing test was changed.

Verify notes: in my first run of the plan's test command one test of `packages/server/test/ai-eval/builder.test.ts` ("plays every step of every script...") ran into its limit of 5 s (5,014 ms). It passed twice alone, in the full verify and in the final run of the same command. This step does not touch it, and no limit was raised.

## Deviations:

- **A code that is a word, with one capital** (`Top price`, `Price All`), is a question too. The brief names only small letters and headers in capitals.
- **A sign the package does not know** (`₹`) is a question, and so are letters before a sign that do not begin the workspace's code (`US$` in a workspace with CAD). Before, both became the workspace's currency.
- **Currency columns nobody can use** (words, or two of them) are not overruled by the header, as they are not by the default (TIMPKS09).
- **`ai-map-answer.ts` changes a little more than its reader.** When the model names no currency, a column the rules left open for its header stays open. A mark that disagrees with the header gives `bad_currency`. A currency column with a blank code beside an amount is refused when the header names another currency than the workspace's. Without this the merge would have undone the rule in silence.
- **Loosened in one place:** when the model itself names a currency, a code that may be a word no longer refuses it (`PRICE ALL` answered with `SEK`). An existing test already asks this for small letters.
- **Rule 14:** nothing was searched. The code list is the installed `@erp/money`; the rest is this platform's own rule.

## Skipped:

None.

## For the chain session:

- **`top_price` is read as Tongan pa'anga.** The brief says a code set apart by `_` is a code, so `top_price` and `total_all_sites` with unmarked cells take `TOP` and `ALL`. The plan shows it, but in file headers written with `_` that sign is only a space. Safer: a question unless the code stands last or in brackets. Both readers would need it.
- **`Price ($)` with `100 USD` cells, or a currency column of `USD`, in a workspace with SEK is a question now;** before, it was USD. The same goes for `Pris (kr)` with `100 NOK`. That is point 2 of the rule word for word. The cells could settle the sign there without a guess, if you want that back.
- **Still read as the workspace's currency without a word:** currencies written as words (`Pris i kronor`, `Price in euro`), scales (`MEUR`, `Tkr`) and `EURprice`. Listed in `docs/DECISIONS.md` as left open.
- **A new column of unmarked amounts under `Price EUR` becomes a number field, not money** (TIMPKS02, unchanged). Its label still says EUR.
- **Nothing shows the plan's currency to a person yet.** The sentence in `docs/design/part-40-core.md` asks for it; the preview or the screen has to do it.
- **Held-out rule broken once, by me.** My runs of the KPI tests before the change printed the tests' own list of misses, with table ids and headers, into my session. I did not open the fixtures or use the list, and it is not in any file I leave in the repository; the logs are in `.tmp`. `kpi-mapping.test.ts` prints it on every run, so the next builder should filter its output.
