# TADF2S04f · [free] Wire extra: spending by country

## Outcome

`@erp/ads-wire-meta` can read what an account spent by day and country, and says plainly how much of it Meta assigned to no country. Meta adds a location fee by the country in which an ad was shown, outside budget and limit;
the core needs these rows to reckon it (board orders 517 and 529). It is the third read of `metaAds`: nothing calls it yet, and nothing of it is proven against Meta. All five platforms give the core the same shape; the names are those of TikTok's track (`tiktokAds.readSpendByCountry`, `splitByCountry`).

## Read

- `autobuild/steps/TADF2-common.md`; `node autobuild/steps/tadf2-checks.mjs fixtures readFigures readDsaDefaults`
- `packages/ads-wire-meta/src/{figures,dsa,extra-notes,index,answers,money}.ts`; `packages/ads-wire-meta/test/{dsa,conformance}.test.ts`, `packages/ads-wire-meta/test/conformance/run.ts` lines 40 to 60
- the places that count the extras: `grep -n "EXTRA\|36\|OF_ADS\|five" packages/ads-wire-meta/test/*.ts packages/server/test/advertising/platforms/meta/*.ts packages/server/test/advertising/platforms/meta/cases/*.ts`
- Meta, with `.md` at the end: `https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/insights` and `https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/breakdowns` (search `country`)

## Owns

- `packages/ads-wire-meta/src/{by-country,dsa,figures,extra-notes,index}.ts`, `packages/ads-wire-meta/test/by-country.test.ts`
- `packages/ads-wire-meta/src/vendor/countries.json`, `packages/ads-wire-meta/test/fixtures/readSpendByCountry/*.json`
- `packages/ads-wire-meta/test/{entry,account-of,harden,conformance}.test.ts`, `packages/ads-wire-meta/test/conformance/run.ts`
- `PT/fixtures.ts` (its comment), `PT/fields.json`, `PT/fields.test.ts`, `PT/speaker.test.ts`, `PT/by-country.test.ts`
- `PT/cases/fields.test.ts`, `PT/cases/raising.json`, `PT/cases/judgments.test.ts`, `PT/cases/attacks.json`, `PT/cases/attacks.test.ts`, `PT/cases/attacks.ts` (its comment)
- `docs/HUMAN_TODO.md`

## Interfaces

```ts
// src/by-country.ts; the types and splitByCountry are exported from src/index.ts
export interface MetaCountrySpend {
  /** Two capital letters as Meta sent them; null when its value has another form. */
  country: string | null;
  day: string;
  spendMinor: number;
  /** Whether a rate may be taken by `country`. False in every row while COUNTRY_IS_SERVED is false. */
  known: boolean;
}
/** Not shown by any page: that Meta charges its location fee by the country that stands in these rows. */
export const COUNTRY_IS_SERVED = false;
export interface MetaDaySpend {
  day: string;
  /** Of the rows that are known. */
  countries: { country: string; spendMinor: number }[];
  /** Never below 0. Whoever sets a price counts it at the dearest rate. */
  unassignedMinor: number;
  /** The rows together are more than the account's figure. */
  differs: boolean;
}
/** Pure. `accountSpend`: the account's own figure of each day, from readFigures at the level account. */
export function splitByCountry(
  rows: readonly MetaCountrySpend[], accountSpend: readonly { day: string; spendMinor: number }[],
): MetaDaySpend[];
// src/dsa.ts: metaAds gets a third member
readSpendByCountry: WireOperation<{ from: string; to: string; cursor: string | null }, Paged<MetaCountrySpend>>; // 'read'
```

## Settled

- **Request:** `GET /act_<id>/insights` with `level=account`, `time_range`, `time_increment=1`, `breakdowns=country`, `fields=account_id,spend`, `limit=250` and the cursor as `readFigures` has it; nothing else, no filter and no windows. `account_id` is asked for beside `spend` because the row must prove whose money it is.
- **Row:** `spend` as in `readFigures` (rounded up, a value that cannot be read makes the whole answer an error), `date_start` equal to `date_stop`, `account_id` equal to `ctx.accountId`, else the whole answer is an error. What `readFigures` has for days and decimals is exported there and used, not written again.
- **The country never makes an answer an error:** the money counts, whatever stands there. Two capital letters are `country`; all else, a missing member too, is null, and the text itself is neither returned nor put into an error.
- **`known` is false in every row today.** Meta's location fee goes by where an ad was shown; these rows say where the people reached "are located". No page says that both are the same, and `known: true` would say so. One constant decides it, `COUNTRY_IS_SERVED = false`, as at TikTok, with both pages and TADF2-10 in its comment. So all spending is unassigned today and counts at the dearest rate.
  - For the day it is true: `known` is then true for the 249 codes of ISO 3166-1 alone, from `src/vendor/countries.json` (page, day and note as the other tables have them), **not for any two letters**: UK, EU, AN, XK and ZZ are in no table of rates and would seem to cost nothing. `PT/by-country.test.ts` compares the list both ways with `PT/cases/countries.json`, which has the same codes and XK.
  - The tests cover **both** values: `parse` gives its rows to one inner function that takes the value as an argument with the constant as default. Nothing exported lets a caller choose it.
  - A test of the server says that the constant is false while `live.json` does not have the point `country_served` as `confirmed`. TADF2S08 writes it: `live.json` does not exist here. In this step a test says that it is false.
- Two rows of one country and day in one answer make it an error, as at TikTok, whether known or not; several rows without a country stay.
- Currency and digits by `checkDigits`, in `build` and `parse` (TADF2S04e). `from` after `to`, or a day that is none, throws.
- **`splitByCountry`, and where the account's figure comes from.** It is an **input**, not a second request: the core reads the figures of the account anyway, and an operation of the wire is one request. The comment tells the caller to hand over the rows of **all** pages, and the account's figures read **after** them: what was spent in between is then unassigned, on the dear side.
  - `unassignedMinor` of a day = every row that is not `known`, plus what the account's figure has more than all rows of that day together. A day with a figure and no row is unassigned as a whole.
  - **A negative difference** (the rows together are more) comes from rounding up each row, from Meta's estimates or from two readings at different times. Nothing is taken off: every country keeps its amount, `unassignedMinor` is then the rows that are not known alone, and `differs` is true when the surplus is larger than one minor unit for each row of that day; up to that it is rounding. A day with rows and no figure counts as a figure of 0. What was **spent** stays the account's figure;
    `differs` tells the core to read these days again.
  - It throws for a country and day that stand there twice, known or not (pages that overlap: read again), for a day twice in `accountSpend`, and for an amount that is no safe whole number of 0 or more. One entry for each day that stands in either list, in the order of days; countries in the order of their codes.
- **Notes, `confirmed: false`:** `country` is, in Meta's words, where the people reached "are located", from home town, present city and usual places. No page says that the ad was **shown** there or that the location fee follows this value, so neither the note nor a comment says it; values by breakdown are estimates; no page says that the rows add up to the account's spending, what stands there for an unknown country, or whether the location fee is in `spend`. A day without a row is no proof of 0.
- **Fixtures:** `build.json`, `build-cursor.json`, `answer.json` (several countries and days, one without a country, a next page), `answer-jpy.json`, `error.json`; `page`, `read` and `confirmed` as the runner wants them. The error is one `readFigures` has a page for.
- **TADF2-10** goes into `docs/HUMAN_TODO.md` directly after TADF2-9, word for word:

  > - **TADF2-10** **On the same bill of Meta (TADF2-9): does the location fee follow the country our figures name?** The bill lists the fee by country. Compare it with the spending by country of the same month, which `node tools/ads/live-meta.mjs --only country_served` prints. When every country with a fee on the bill has the spending our figures give it, at the rate of Meta's page, record it with `--record country_served=confirmed`, else with `=differs`. Until then we count all spending at the dearest rate. Usual time: 20 min.
- **Counts:** 6 extras and 37 operations in all; the line `KAD14 meta extras: 6 of 6 operations complete (100 %)`; the line `31 of 31` stays. In `harden.test.ts` the extras stay last, so that the seeds of the others do not change.
- **The frozen files:** `fields.json` `"readSpendByCountry": "account_id,spend"`; `raising.json` `"read"`; `attacks.json` six cases, `account_in_input`, `account_in_request` and `account_in_answer`, each under `one_manager` and `one_sign_in`, in the words of those of `readFigures`. No existing entry changes.
- `PT/fields.test.ts` lists `by-country.ts` among the files that write `fields`. `PT/speaker.test.ts`: `OPEN` gets the name (ten now); the speaker refuses the unknown member `breakdowns`, so nothing else changes there. TADF2S04b teaches it.

## Done when

- `by-country.test.ts`: 1,000 generated accounts (seeded): the known countries and `unassignedMinor` of a day are together never less than the account's figure; each rule of `splitByCountry`, the negative difference at, below and above the rounding; the row of another account; a missing, empty, small and long country; **with the constant as it is, every row unknown and all spending unassigned; with the inner function told true, US and AT known, UK, EU, AN, XK and ZZ not**; spending that cannot be read beside good rows; JPY; a wrong pair and an unknown currency; the cursor; 5,000 broken answers without a throw (as in `figures.test.ts`)
- both lines of KAD14; `accountOf` of the request is `1001`; `entry.test.ts` knows the third member of `metaAds`, its note and the exports `splitByCountry` and `COUNTRY_IS_SERVED`
- `W`, `T`, and `node autobuild/steps/tadf2-checks.mjs tests packages/ads-wire-meta/test/by-country.test.ts packages/server/test/advertising/platforms/meta/by-country.test.ts` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04f` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Not confirmed:`, `Provides:`

## Out of scope

- The table of rates, the price of what is unassigned, a schedule for reading and any call (TADS's). TikTok's files: nothing is copied from them. The door: TADF2S05a looks whether its rule takes `breakdowns`.

## Review

By an agent that did not see the work: can spending vanish (a page, an unknown country, a difference), or stand as known, today or with the constant true, for a code no table of rates has? Does any text claim that this is where the ad was shown? Read both pages of Meta yourself.
