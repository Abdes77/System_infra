# Review of TIMPAS08E

The rule holds for every form the brief names but one (a sign, `bn` and digits). Seven kinds of header that say a scale
were still read as plain amounts. All are repaired in both readers, which still hold the same block of code.

## Problems found and repaired

1. **Serious (named by the brief):** a sign with a scale word and digits, `€bn24`, `$bn24`, `€mdr24`, was plain, while
   `$m24` was a question. Now a question.
2. **Serious:** a scale word joined to a word for an amount, `beloppmiljoner`, `belopptusen`, `salesthousands`, was
   plain. Now a question; `Miljonvinst SEK` and `Tusenlappar` stay plain.
3. **Serious:** `USD bil`, `($ Bil)`, `$bil`, `USDbil` were plain (the step's report named this as left). `bil` is now a
   billion at a currency, but never in a header that names SEK or kronor, where it is a car (`Bil SEK`, `SEK/bil`).
4. **Medium:** a letter between `capex`, `opex`, `ebit`, `arr`, `mrr`, `rev`, `amt` or `cash` and a code was not always
   seen (`opexmEUR`, `revmUSD`, `arrkUSD`). These words joined `AMOUNT_WORDS`.
5. **Medium:** plurals and short forms at a currency, `($Ks)`, `($Ms)`, `USD mlns`, `USD (thsd)`. Now questions; without
   a currency beside them they say nothing (`Ms name`).
6. **Medium:** `10E3 USD`, `USD 1E+06`. Now read as powers of ten, as `1e3` was.
7. **Minor:** `$1M`. Now a question; `Item 1M USD` stays plain.

Changed: `packages/intake/src/shapes.ts`, `packages/server/src/intake/ai-map-request.ts`, the step's two new test files
(three tests added, others extended, no line of an older test touched), one `(review)` line in `docs/DECISIONS.md`.
No export, contract file, fixture or copied file changed.

## Seen and left

- Still plain: `Netto/1000 kr` and `SEK/1000` (the brief: what follows a slash is a unit), `Revenue in USD 1m`,
  `5M SEK`, `k24 USD`, `bn24 USD`, `RMB m` (RMB is no ISO code), German `Tsd.`.
- Ordinary headers that are questions: `Bredd (mm) pris SEK`, `Length (m) price USD`, `Vitamin B EUR`, `totaltkr`,
  `Sladd 1 m SEK`, and now `Bil EUR`. Each costs a look and no money.
- `Still read:` in `autobuild/reports/TIMPAS08E.md` still names `USD bil`; the DECISIONS line says it is replaced.

Ran:
- About 600 headers of my own, Swedish and English, half with a scale and half ordinary, through the reader of the
  server before TIMPAS08E, as the step left it, and as repaired.
- 1,111,320 generated headers: none that the step made a question became plain. Against the source before the step four
  did, all a unit after `per` or a slash (`per 1 k SEK`), as the brief wants.
- Headers of 10,000 signs built to be slow: at most 89 ms.
- The step's two test files: with the source before the step 26 of 43 fail, with the step's own source 9 fail, now 43 pass.
- The step's 15 checks before this report was written: each exit 0; the package, intake and ai-eval suites 51 files,
  2,923 tests passed. The check on this report's own lines had nothing to read yet.
- KPI figures as in the step's report: right 76.4 %, held-out 75.1 %, fresh 45.2 %, ceiling 99.7 %, wrong 0 %.
- Not run: the full `pnpm verify`, as the brief says for the reviewer.

Read:
- The brief, the step's report, the whole diff, both new test files, the added document lines.
- Every caller of the changed functions: `currencyOf` and `isHeaderDenied` in `propose.ts`; `headerCurrency`,
  `readHeader` and `isRulesCurrency` in `ai-map-request.ts`; `numberTransform`, `currencyOf` and `headerDenies` in
  `ai-map-answer.ts`. A scale is refused before any currency is chosen in each, and none needed a change.
