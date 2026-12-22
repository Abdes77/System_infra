TADTS05 · review: one minor problem found and repaired

## Found and changed

1. **Minor: a marker behind an escaped character of an address was not found.** `findByMarker` skips a match with a letter or digit directly before it. In `…?utm_content=%5B<marker>%5D` or `…utm_content%3D<marker>` that sign is the end of the escape, so an ad that exists would read as "not there" and be sent again. Our own addresses have `utm_content=<marker>` and were not affected; it could only happen when an address comes back escaped or sits inside another one. An escape before the marker now counts as a boundary. `%5B0<marker>` and `5B<marker>` still do not match. One test (five addresses) and one line in `docs/DECISIONS.md` were added.

Changed files: `packages/ads-wire-tiktok/src/find.ts`, `packages/ads-wire-tiktok/test/find.test.ts`, `docs/DECISIONS.md`. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed, by the step or by this review. No test was loosened. Nothing was copied from elsewhere.

## Noted, not changed

- The step report says that five names stand only in "Material secondary status". There are six: `AD_STATUS_CREATOR_AUTHORIZATION_REVOKED`, `AD_STATUS_CREATIVE_ANCHOR_UNAVAILABLE`, `AD_STATUS_CREATIVE_PRODUCT_ALL_REJECTED`, `AD_STATUS_SHOWCASE_AUTHORIZATION_LOST`, `ADVERTISER_REAUDIT`, `ADVERTISER_ACCOUNT_BALANCE_EXCEED`. The code does not read that field; each would give `unknown`.
- Doc 1757239620352002 names `CAMPAIGN_STATUS_TTS_ACCOUNT_BALANCE_INSUFFICIENT` (GMV Max), which the enumeration lacks. It gives `unknown`, like the other money statuses.
- An ad group made by hand that ends at exactly 00:00 local time gets that day as `endDay`, one day more than it runs. This follows the brief and errs to the side of more spending.
- A paused object whose secondary status does speak of a review (for example `…_AUDIT_DENY`) keeps that review. The brief can be read either way; the report names it as a deviation.
- The open points under "For the chain session:" are right, above all the first (a missing `budget_auto_adjust_strategy`) and the second (Promote and TopView spending is not in the list).

## Checked without another finding

- TikTok's pages, fetched again today: the eight of the brief, and 1737172488964097 (return codes), 1757239620352002, 1739381246298114 (budget), 1739381757818881 (campaign budget) and 1737586324313089 (zones). Doc 1854104036724929 was not opened; 1735735588640770 and 1854103649826817 confirm what the code takes from it.
- Fixtures, all 33, by script: every field of a body is on its page, at that place and of that type (null in a few text fields aside); every constant stands on the page or in the enumeration. The filters, page sizes and `STATUS_ALL` of the 12 build fixtures were compared with the pages by reading.
- Review table: every campaign, ad group and ad status of the enumeration is in it. The meanings of the campaign and ad statuses were read against the enumeration, those of the ad groups against doc 1757239620352002.
- Defaults, by the brief's question: an unknown status runs; an unknown mode, strategy or scheduled budget gives no known budget; an unknown schedule type or zone gives no end; an unknown automation type stays in the list; a page that cannot be read whole is an error. None makes the server believe that less is spent.
- `getObject` answers null only for a plain empty list. Cursors, both stages, ids of 19 digits and removed objects were followed through code and tests.
- Zones: the 147 names of the test are those of the page.

## Commands (after the changes)

- `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`: exit 0.
- `pnpm test packages/ads-wire-tiktok`: 24 files, 916 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Checks 1 to 4 of the plan (contract hash, package tests, fixtures, behaviour): exit 0.
- The full `pnpm verify` was not run, as the brief says. The builder's full run is older than these changes.
