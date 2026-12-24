# Review of TIMPAS08D

The step does what its brief says. Four headers that say a scale were still read as plain amounts; all are repaired,
in both readers alike (`packages/intake/src/shapes.ts`, `packages/server/src/intake/ai-map-request.ts`), with tests.

## Found and changed

1. **Serious (amounts 1,000 or 1,000,000 times too small).** A mark before a dollar with letters: `kA$` in a workspace
   with AUD, `kCA$` with CAD, `kMX$` with MXN, `k US $` with USD. Only `US$` was known. Now the letters of the dollar
   (`US CA AU NZ HK SG MX NT`, with or without a blank, and `A C S`) are left out before the mark is looked for.
2. **Serious.** `milj` and `milj.`, the usual Swedish short form (`Belopp (milj. kr)`), were read as plain and not named
   under `Left out:`. Now a scale beside a code, a sign or `kr`; elsewhere not, for `Milj.avgift` is an ordinary header.
3. **Medium.** `´000` and `′000`: the accent or prime typed for the apostrophe. The normalising tore the accent apart, so
   `SEK ´000` was read as plain SEK. Now the same as `'000`.
4. **Medium.** `Revenue/k EUR` was plain EUR, because every mark after a `/` was taken for a unit. No unit is called `k`,
   and here it stands directly before a code, so it is a scale. `Pris/m SEK`, `Pris SEK/t` and `EUR/k` stay as they were.
5. **Small (document).** `docs/design/part-40.md` said that whatever follows a `/` is a unit, but `Cost/thousand` is a
   question. This step's sentence now says `t` or `m` after a `/`.

Tests added: 3 titles and 3 more headers in `packages/intake/test/header-scale.test.ts`; 1 title and 12 more headers in
the list for both readers in `packages/server/test/intake/ai-map-header-scale.test.ts`. No existing line was removed.
Two lines `- TIMPAS08D: (review)` at the end of `docs/DECISIONS.md`.

## Left as it is

- `USD (in M)`, `EUR in k`: read as plain. The brief says that a bare `k`, `t` or `m` not directly beside a code says
  nothing. It is still a silent scale, so it belongs with the billions (`mdkr`) in the next order on this subject.
- `pricekEUR`, `BeloppkSEK` (a small mark joined to the word before it), `SEKM`, `BELOPP MN`, `1 000 SEK`: read as before.
  The first two are not in the step report; the rest is named there.
- `Avgift kr t ex`, `Summa kr m fl`, `SEK T-shirt`, `Size M (EUR)`: questions, by the brief's rule on a mark directly
  beside a code. They cost a person a look and never a wrong amount; excepting `ex` would hide `SEK m ex VAT`.

## Checked

- About 110 headers outside the tests, Swedish and English, through both readers in workspaces with SEK, EUR and USD: no
  difference between the readers. Ordinary ones stay as they were: `Pris/kg`, `Milersättning kr`, `Milkostnad SEK`,
  `Material kr`, `Tull kr`, `T-shirt SEK`, `Price K12 EUR`, `Tusenlappar`, `Hyra kr (t o m juni)`, `Price MNT`, `KMF`.
- Every code of the list keeps its reading. Eight hostile headers of about 10,000 signs take at most 12 ms each.
- The merge refuses money before it looks at rows, signs or currency, for fields and new fields, also with a currency
  named. The rules leave the column open before the currency column, the mark and the workspace are looked at.
- No export, type or member of `OpenItem` changed in `packages/intake`; only `shapes.ts` and the new test file changed
  there. No frozen contract file changed, no file was copied from elsewhere, no secret, no stub.
- All 13 checks of the step that are in the plan exit 0 after the changes: 49 files, 2,880 tests passed; typecheck, lint
  and check ok. The figures are those of the step report (rules only right 282 of 369, held-out 103 of 137, fresh 57 of
  126; wrong 0 %; KIMP2a 606 of 606; KIMP8 30 of 30).
- `pnpm verify` was not run whole, as the brief tells the reviewer.
