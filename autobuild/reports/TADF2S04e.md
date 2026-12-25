STATUS: DONE

# TADF2S04e: the wire's currencies

`digits` of `currencies.json` now holds the 176 codes of `@erp/money` (SLL gone), and `digitsOf` answers from it alone. `checkDigits` throws for an unknown currency and for a wrong pair, `fromMeta` is null for both, `readCap` reads null, `createAccount` throws, and results answer `bad_currency`. Schemes in capitals pass. `answer-next.json` for `listConversions` and TADF2-9 are added.

## Done when

- Seven operations with an unknown currency, BGN and wrong pairs: `W` (`pnpm test packages/ads-wire-meta`): 31 files, 2120 tests passed. The test "harden: an unknown currency and a wrong pair are never an amount, sent or read" runs `build` of all seven and `parse` of `readFigures` and `listObjects` (the other five read no amount): `invalid` `bad_currency`.
- `PT/currencies.test.ts`: `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/currencies.test.ts`: 178 passed, `tadf2-checks tests: ok`.
- `grep -rn "?? 2" packages/ads-wire-meta/src`: nothing found. `KAD14 meta: 31 of 31 operations complete (100 %)`, `KAD14 meta extras: 5 of 5 operations complete (100 %)`.
- Addresses in capitals: new cases in `ad.test.ts`, `media.test.ts`, `leads.test.ts` (both addresses), passing in `W`; `HTTP://EXAMPLE.com/` stays refused in a lead form.
- `W` passed as above; `T` (`pnpm test packages/server/test/advertising/platforms/meta`): 11 files, 2938 tests passed.
- `tadf2-checks.mjs` `free`, `untouched`, `types`, `scope TADF2S04e`: each `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (no lint finding in this track's files). Full `pnpm verify`: ended with `TADF2-EXIT 0` (`.tmp/tadf2-verify-TADF2S04e.log`).

Verify: exit 0
Rule 14: nothing generic in this step
Red before: the new case of `figures.test.ts` ran before any source change: 2 failed, 31 passed; both `figures-currency: an unknown currency with 2|0 digits is never an amount` failed with "AssertionError: expected function to throw an error, but it didn't" at `readFigures.build`. (It then expected `unreadable` from `parse`; it now expects `invalid` `bad_currency`.)
Tests changed: `tables.test.ts`: the two `digitsOf` cases (now all codes both ways; a listed currency we do not know gives null). `harden.test.ts`: `LISTED` holds only codes with digits; the six withdrawn codes have a test of their own; in "digits that are not those of the currency" the expected parse error is `invalid` `bad_currency` instead of `unreadable` (the new rule of "Done when"); one new test over the seven operations. `money.test.ts`: the seeded run takes codes with digits; BGN beside the unlisted ones; new `fromMeta` cases. `accounts.test.ts`: "spoils no list" has BGN and QQQ beside KWD. `manager.test.ts`: BGN throws. `results.test.ts`: GEL, KZT, MAD go out, BGN is refused. New cases: `figures`, `ad`, `media`, `leads` tests. `change.test.ts` and `objects.test.ts` did not need a change.
Not confirmed: whether Meta takes every one of the 176 codes as the currency of a value (funds codes, metals): the page of custom data (conversions-api/parameters/custom-data, read 25 December 2026) asks for "a valid ISO 4217 three-digit currency code" and lists none; the note of `sendResults` says this rule is confirmed. The adspixels reference page shows `paging` without `next`; `next` is shown by docs/graph-api/results, on which `confirmed: true` of `answer-next.json` rests.
Provides: `unlessWrongCurrency<T>(ctx: Pick<WireContext, 'currency' | 'currencyDigits'>, answer: WireAnswer<T>): WireAnswer<T>` (`src/money.ts`); changed: `digitsOf(code: string): number | null` is null for every code outside `@erp/money`; `checkDigits` throws for such a code.
Deviations:
- A wrong currency or pair in `parse` was `unknown` `unreadable`; "Done when" asks for `invalid`, so the four parses that read amounts now say `invalid` `bad_currency` (`docs/DECISIONS.md`).
- `getObject.build` and `findByMarker.build` throw too for a campaign or ad set, like `listObjects.build`: same fields asked, same rule. Ads pass.
Skipped: none
