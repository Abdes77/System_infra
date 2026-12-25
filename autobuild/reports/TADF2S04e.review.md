# Review of TADF2S04e

Paths are below `packages/ads-wire-meta`. No amount was found that is sent or read with a currency or digits outside the table. Two small faults in
`src/objects.ts`, both repaired.

## Found and changed

1. **Low: an unreadable answer about ads was blamed on the currency.** Ads hold no amount, and `build` lets them pass in any currency, but when the
   answer could not be read, `parse` of `listObjects`, `getObject` and `findByMarker` gave `invalid` `bad_currency` with `not_applied` instead of
   `unknown` `unreadable`. The wrong reason would hide the true one. For ads the currency is no longer looked at. Test: "objects-currency: an ad holds
   no amount: it is read, and a broken one is not the currency".
2. **Low: an empty list of campaigns or ad sets in a wrong currency was a good answer.** "Done when" asks for an `invalid` error from `parse`, and
   `readFigures` gave one for an empty answer already. `listObjects` and `findByMarker` now check before they read. Test: "objects-currency: a list of
   campaigns or ad sets is refused, an empty one too".

Both tests failed on the code before the change. One line in `docs/DECISIONS.md` records the choice.

No frozen contract file was changed by the step or by this review. No file was copied from elsewhere.

## Left as it is

- A budget in a currency we know and Meta does not list (KWD with 3 digits) still reads as null, "none we can tell", without an error. It was so before
  the step, the brief settles null for `fromMeta`, and Meta lists no such currency for an ad account.
- `getObject` of a campaign that is gone stays "absent" in a wrong currency: that answer holds no amount.

## Checked

- Every caller of `fromDecimalText`: `readFigures` (checks the pair first) and `fromMeta` (null for a wrong pair). Every caller of `toPlainDecimal`:
  `moneyOf` in `results.ts`, with the digits of the table. `toMeta` and `toDecimalText` (budget, bid, campaign, cap) all pass `inMetaUnit`.
- The table: 176 codes, equal to `CURRENCY_CODES` with their digits; `whole` and `hundredths` unchanged; without digits are only the six withdrawn codes.
- `webLink` with the flags `iu`: a long s (`httpſ:`) fits the pattern but is refused by `URL.canParse`. `HTTP://` stays refused in a lead form.
- Changed tests: only those the brief names, none weakened. TADF2-9 stands after TADF2-8.
- Meta's pages, read on 25 December 2026: custom data of server events asks for a valid ISO 4217 code; the Graph API page on paginated results shows
  `paging` with `next`. So both notes and `confirmed: true` of `answer-next.json` hold.
- After the repairs: `W` 31 files, 2122 tests passed; `T` 11 files, 2938 tests passed; `tadf2-checks.mjs` `tests` (currencies), `free`, `untouched`,
  `types`, `scope TADF2S04e` ok; `grep "?? 2"` finds nothing; `node tools/verify.mjs --only typecheck`, `lint`, `check` exit 0.
- The full `pnpm verify` was not run again: `TADF2-common.md` asks a reviewer for it only when code outside the wire package and the track's folders
  changed. The builder's run ended with exit 0 before these repairs.
