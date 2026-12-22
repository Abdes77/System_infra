# TADFS06: review

No changes needed.

Fixture corrections: none

Shared ground changed: none

Frozen contract files changed by the step: none

## What was checked

- **Starting, ending, reaching others.** The campaign's `PAUSED` is a constant and never comes from the input. An ad set always has an
  `end_time`; an end that is empty, impossible, past or before the start throws in both operations. No place throws. The radius always has
  its unit, `advantage_audience` is always 0, and an age limit always sends `user_age_unknown` false. The one widening is the dropped
  language limit, as the brief says.
- **Special categories**, compared with the research and with the text of Meta's page (`special-ad-category.txt`): a city, a zip, a radius
  under 25 km, an excluded place, an age or a gender throws in campaign and ad set, for each of the three categories, also beside an allowed
  place. `political` and unknown words throw. The 25 km of the US and Canada are used in Europe too (Meta: 15 km), which is stricter.
- **European places**: no `dsa_payor` or `dsa_beneficiary` is sent, as section 2.13 of the common file says.
- **Place ids**: one function takes them apart and the patterns are anchored; types our ids do not know are left out of a search.
- **Bid**: the strategy is always sent, the amount is not multiplied, a cap for a click throws for leads and calls.
- **Answers**: a 200 without an id is `unknown`, `unknown`; a bad `requestId` throws.
- **Scope**: `src/create.ts`, `test/create-inputs.ts` and the export of `checkMarker` are outside "Owns", but needed and named in the report.
  No fixture and nothing in `src/wire.ts` changed.
- **Tests**: 14 faults were put into the code one at a time (city allowed with a category, 24 km, no category check in the ad set, no check
  of the end, and the like). The tests failed on every one; the files were restored afterwards.

## Commands

- `pnpm test packages/ads-wire-meta`: 19 files, 1,206 tests passed
- `tadf-checks.mjs` `cases s06`, `open s06`, `fixtures all`, `scope TADFS06`, `drift TADFS06`, `package`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 (typecheck answered from its cache)
- The full `pnpm verify` was not run: the common file forbids it to reviewers who changed no code outside the package.

## Limits that stay, none a fault of this step

- With a category, a radius abroad goes out under the country of the account's time zone (Q41.717 wants it so). A point holds no country,
  so the wire cannot notice the difference; the caller should add the country or keep such points out.
- The ad set only checks the categories it is given. If the caller names one on the campaign and leaves it out on the ad set, only Meta
  can refuse it. TADC must pass the same list to both.
- That Meta takes a city without `radius` is not confirmed on a page (fixture `createAdGroup/build-places.json` says so): for the live check.
