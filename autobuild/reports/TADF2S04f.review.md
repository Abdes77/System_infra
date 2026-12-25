# Review of TADF2S04f: spending by country

No error in behaviour found. Two comments in `packages/ads-wire-meta/src/by-country.ts` were inexact and are corrected; no code, test or fixture changed.

## Found

1. **Minor, changed.** The comment of `COUNTRY_IS_SERVED` said "The fee goes by where an ad was shown" and named only two pages that say nothing of the fee. Meta's page on the fee (https://www.facebook.com/business/help/1238737454289085, read in this review) says: "Meta determines location fees by where your audience is located and your ads are delivered (ad impressions)". The comment now quotes this and names the page.
2. **Minor, changed.** The comment of `differs` said only that the rows are more than the account's figure. Up to one minor unit a row `differs` is false, so the comment now says "by more than rounding explains".

## For the planner, not changed

- That sentence of Meta's is nearer to the `country` of the rows ("where the people you've reached are located") than the brief assumes. It still does not say that both are the same value, so `COUNTRY_IS_SERVED = false` and TADF2-10 stay right, on the dear side.
- `readDay` takes a row without `date_stop` as a row of its `date_start`, in `readFigures` too. The brief has "equal to `date_stop`" and also tells the step to use the helper as it is; the request asks for single days. Left.
- `splitByCountry` trusts `known` of its rows, as the interface has it. Only `markKnown` sets it, and the package does not export that.
- Rows without a country that stand on two overlapping pages cannot be told apart; they would be counted twice, on the dear side.

## Checked

- **Can spending vanish?** Pages: a `next` without a cursor and a page that names itself are errors, and the comment asks for the rows of all pages. Unknown, missing or odd countries are null and counted. A positive difference is unassigned; a negative one takes nothing off. Unreadable spending, another account's row and a country twice make the answer an error.
- **Can a code without a rate stand as known?** Not today (every row is false), nor with the value true: only the 249 codes count, compared both ways with `cases/countries.json`; UK, EU, AN, XK and ZZ stay unassigned.
- **Does a text claim that the ad was shown there?** No: not the note, the comments or the fixtures.
- Both pages of Meta named in the brief were read: `country`, `breakdowns`, `time_increment`, `account_id` and "Insights breakdown values are estimated" are as the note and the fixtures say.
- **Honest tests:** 11 deliberate faults were put into `by-country.ts` one at a time (account check, difference, rounding limit both ways, both checks for duplicates, day twice, list of codes, form of the country, currency, period). `by-country.test.ts` failed for each. The file was restored after it.
- The lists that count the extras were only added to; no existing entry of `attacks.json`, `raising.json` or `fields.json` changed. TADF2-10 is the brief's text word for word. No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row; the origin of the codes stands in `countries.json`.

## Commands, after the change

- `pnpm test packages/ads-wire-meta`: 2163 passed. `pnpm test packages/server/test/advertising/platforms/meta`: 2962 passed.
- `tadf2-checks.mjs` `tests` (the four files of the plan), `free`, `untouched`, `types`, `scope TADF2S04f`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again: the shared rules of the track ask it of a reviewer only for code outside the wire package and the Meta folders. The builder's log ends with `TADF2-EXIT 0`; it is older than the two changed comments.
