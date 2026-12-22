# TADFS03c review

## Found and changed

1. **Moderate, fixed: no fixture held a bid in a currency Meta counts in whole units.** The campaign's budget has one
   (`createCampaign/build-whole-unit`, TWD), the ad set's `bid_amount` had none, although Q41.710 covers bids too and the
   reference says the same of them ("the basic unit for currencies like JPY, KRW"). Every bid fixture is in USD, so code that
   sends the bid unchanged would pass them all and bid 100 times too much in TWD or CRC. Added
   `createAdGroup/build-whole-unit.json`: CRC, `maxClickMinor` 30000 goes out as `bid_amount` 300.
2. **Minor, fixed.** The note of `createAdGroup/build-calls.json` did not say that the guide on call ads calls `bid_amount`
   required while we send none; the note of `build-leads` says it for its own guide.
3. **Trivial, fixed.** `createAdGroup/build-leads.json` called interest 6003107902433 "Baseball"; Meta's page names it
   "Association football (Soccer)". Only the label in the input, which is not sent.

No expected value of the builder's was wrong.

Not confirmed (added by this review): `createAdGroup/build-whole-unit` (what `bid_amount` counts; `WEBSITE` with
`LINK_CLICKS` under traffic). With the 35 of the step report that makes 36 files with `confirmed: false`.

## Checked

- **All `build` files worked out again** from Q41.707, 710, 711, 716 to 720, 723, the common file and the research: goal,
  objective, optimisation, destination, promoted Page, bid strategy and amount, budget, categories and their country, both
  secrets, headers, key against repeats, `maxRequestBytes`. Start and end offsets, also across 14 and 28 March 2027.
- **`answer` and `error` files:** class, code, field and outcome against section 2 of the common file and "Error codes"; the
  texts of 368, 500, 389, 6001, 190, 100/1349016 and 100/3858079 against Meta's pages.
- **Creative switches:** all 7 `createAd` builds hold exactly the 25 and 19 names of groups 1 and 2, each `OPT_OUT`; nothing of
  group 3, no `asset_feed_spec`, no `creative.name`. Every name stands on a saved page of Meta.
- **Opened live today:** the campaign reference, special categories, the guide on creative switches and the reference of the
  switches (all of group 2 and `site_extensions` are there). Bid and budget fields, the shop switch, multi-advertiser ads,
  lead ads and call ads were read in the saved pages of the same day.
- The 35 names under `Not confirmed:` are exactly the files that had `confirmed: false`. `open.json`: the 5 names left
  `fixtures` and stay in `code`. Lines in `docs/DECISIONS.md` stand at the end. No copied file.

## Left as it is

- No operation is built, so no fixture has run against code; the runner only proves that each can be read.
- A phone together with a video has no fixture. `video_data` has no member for a second link, so the web address would be
  lost there, and Q41.719 lets nothing be dropped silently. Meta's guide shows only the image. TADFS07 has to decide it.

## Commands after the change

- `node autobuild/steps/tadf-checks.mjs fixtures ads`, `scope TADFS03c`: ok.
- `pnpm test packages/ads-wire-meta`: 6 files, 180 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. No full `pnpm verify`, as the brief and the
  common file say: only JSON of this package changed.

Fixture corrections: `createAdGroup/build-whole-unit.json` (new; bids in whole units,
https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign and
https://developers.facebook.com/documentation/ads-commerce/marketing-api/currencies), `createAdGroup/build-calls.json` (the note
only; https://developers.facebook.com/documentation/ads-commerce/marketing-api/call-ads), `createAdGroup/build-leads.json` (a label
in the input; https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/basic-targeting)

Shared ground changed: none

No frozen contract file was changed by the step or by this review.
