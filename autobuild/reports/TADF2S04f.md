STATUS: DONE

# TADF2S04f: spending by country

`metaAds.readSpendByCountry` reads what an account spent by day and country; `splitByCountry` says how much of it has no usable country. While `COUNTRY_IS_SERVED` is false every row is unknown and all spending is unassigned. Nothing calls either yet.

Attempt 3 changed no code, test or document. Attempt 2 failed only because its report had no answer under the label for the exported names, and that report was no longer in the working tree. This one is new. All commands below were run again in attempt 3, except the full verify (see there).

## Done when

- `by-country.test.ts` (wire) holds each case the brief lists: 1,000 seeded accounts, every rule of `splitByCountry`, a surplus below, at and above the rounding, the row of another account, odd countries, the constant as it is and the inner function told true, unreadable spending beside good rows, JPY, a wrong pair and an unknown currency, the cursor, 5,000 broken answers. `node autobuild/steps/tadf2-checks.mjs tests packages/ads-wire-meta/test/by-country.test.ts packages/server/test/advertising/platforms/meta/by-country.test.ts`: 2 files, 33 tests passed, `tests: ok`.
- Both lines of KAD14, from `conformance.test.ts`: `KAD14 meta: 31 of 31 operations complete (100 %)` and `KAD14 meta extras: 6 of 6 operations complete (100 %)`.
- `accountOf` of the request is `1001`: `account-of.test.ts` and `by-country.test.ts`. `entry.test.ts` knows the third member of `metaAds`, its note, `splitByCountry` and `COUNTRY_IS_SERVED`. Both pass in `W`.
- `W` (`pnpm test packages/ads-wire-meta`): exit 0, 32 files, 2163 tests passed.
- `T` (`pnpm test packages/server/test/advertising/platforms/meta`): exit 0, 12 files, 2962 tests passed.
- `tadf2-checks.mjs` `free`, `untouched`, `types`, `scope TADF2S04f`, `fullrun TADF2S04f`: each `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- TADF2-10 stands directly after TADF2-9 in `docs/HUMAN_TODO.md`; `diff` against the brief's text finds no difference.
- Full `pnpm verify`: made in attempt 2, not repeated in attempt 3. It started at 01:29 UTC on 25 December 2026, after the last change of code (00:59), and ended at 01:54 with `TADF2-EXIT 0`: 1590 test files passed, 26 skipped; 65396 tests passed, 48 skipped (`.tmp/tadf2-verify-TADF2S04f.log`).

Verify: exit 0

Rule 14: the list of country codes is generic. No installed package has it; on the npm registry i18n-iso-countries 7.14.0 (MIT) does. No dependency was added and no file copied: `src/vendor/countries.json` holds the bare codes. Compared again in attempt 3: the package has 250 codes, ours are the same without XK. Everything else is specific to Meta's interface.

Not confirmed: seven points. Pages read on 25 December 2026: `reference/ad-account/insights` and `insights/breakdowns`.
- That Meta's location fee follows the `country` of these rows. The breakdowns page says only that it is where the people reached "are located", from home town, present city and usual places. Hence `COUNTRY_IS_SERVED = false`, until TADF2-10.
- That the rows of a day add up to the account's spending. The page calls values by breakdown estimated.
- What stands in `country` when Meta does not know it.
- Whether the location fee is in `spend` (TADF2-9).
- What an answer with this breakdown looks like at the level account; the rows of `answer.json` and `answer-jpy.json` are invented (`confirmed: false`).
- The largest `limit`; 250 is ours.
- The HTTP status of the error in `error.json`; its code and subcode are on the page `insights/best-practices` (read on 22 December 2026, not again here).

Provides: from `packages/ads-wire-meta/src/index.ts`:
- `COUNTRY_IS_SERVED = false`
- `splitByCountry(rows: readonly MetaCountrySpend[], accountSpend: readonly { day: string; spendMinor: number }[]): MetaDaySpend[]`
- `metaAds.readSpendByCountry: WireOperation<{ from: string; to: string; cursor: string | null }, Paged<MetaCountrySpend>>`, effect `read`
- type `MetaCountrySpend { country: string | null; day: string; spendMinor: number; known: boolean }`
- type `MetaDaySpend { day: string; countries: { country: string; spendMinor: number }[]; unassignedMinor: number; differs: boolean }`
- `META_EXTRA_NOTES.readSpendByCountry`
- Inside the package only: `readDay`, `readSpend`, `checkPeriod` (`src/figures.ts`) and `markKnown` (`src/by-country.ts`)

Deviations:
- `markKnown(rows, served = COUNTRY_IS_SERVED)` is exported from its file so that the tests reach both values. The package's entry does not export it, and `package.json` opens only that entry (`docs/DECISIONS.md`).
- `countries.json` names Wikipedia's page of ISO 3166-1 alpha-2 as its page, because ISO's own list could not be reached (`docs/DECISIONS.md`). That page states 249 assigned codes.

Skipped: the live check that the fee follows the country (`country_served`): it needs a real bill of Meta and `tools/ads/live-meta.mjs`, which does not exist yet. Entry TADF2-10 in `docs/HUMAN_TODO.md`.
