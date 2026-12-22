STATUS: DONE

# TADFS03c: Fixtures: campaign, ad set, ad, media

50 fixtures for the 5 operations are in `packages/ads-wire-meta/test/fixtures/`. The 5 names left `fixtures` in
`test/conformance/open.json` and stay in `code`. No operation is built, so no fixture has run against code yet: the runner
only proves that each file can be read. The values were typed by hand from the research document, the spec, the common file
and the saved pages; a throwaway script wrote the files.

## Done when

- `node autobuild/steps/tadf-checks.mjs fixtures ads` -> `tadf-checks fixtures ads: ok`
- `pnpm test packages/ads-wire-meta` -> `Test Files 6 passed (6)`, `Tests 180 passed (180)`
- `node tools/verify.mjs --only lint` -> `verify: pnpm lint ok in 4.3 s`, `verify: ok`
- The line `Not confirmed:` is below.
- Also run: `node tools/verify.mjs --only check` -> `verify: ok`; the 44 switches of every `createAd` build compared by
  script with groups 1 (25) and 2 (19) of the research -> the same; the six instants compared with `Intl`. No full
  `pnpm verify`, as the brief says.

Not confirmed: 35 files have `confirmed: false`; the `note` of each says what no page shows.
- createCampaign: `build-leads`, `build-calls`, `build-sales`, `build-visits`, `build-category`, `build-category-radius`,
  `build-bid-cap`, `build-target-cost`, `build-whole-unit` (a budget on the campaign together with
  `is_adset_budget_sharing_enabled` 0), `error-no-id` (made up)
- createAdGroup: `build-sales`, `build-visits`, `build-europe` (`WEBSITE` with `LINK_CLICKS` under traffic), `build-bid-cap`
  (the same, and what `bid_amount` counts), `build-target-cost` (what `bid_amount` counts), `build-places` (a city without a
  radius), `error-rate-transient` (17 together with `is_transient`), `error-no-id` (made up)
- createAd: `build-image`, `build-image-no-description`, `build-video`, `build-video-no-description`, `build-lead-form`,
  `build-lead-form-video`, `build-phone` (`destination_spec` inside `POST /ads`, the 44 names as `OPT_OUT`; without a
  description also the one space), `error-no-id` (made up)
- uploadImage: `build`, `build-png` (`name`, JSON as body), `answer`, `answer-other-key` (no example, the key of the inner map),
  `error-no-hash` (made up)
- uploadVideo: `build`, `answer`, `answer-video-id` (listed members only, no example), `error-no-id` (made up)

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files: none

Deviations: none from the brief. Choices where the documents are silent (the first five are in `docs/DECISIONS.md`):
- No category is `["NONE"]`, not an empty list.
- Times look like `2027-01-31T23:59:59-0500`, as in Meta's own requests for creating.
- Several interests go into one group of `flexible_spec`: either is enough.
- An image name without an ending gets `.jpg` or `.png` by its kind (`build-png`). Q41.720 only says "with ending".
- All builds of createCampaign and createAd are `confirmed` false.
- An answer without its id or hash has the error TADFS03b settled: code `unreadable`, `Meta's answer cannot be read: id is
  missing` (`hash` for an image; `id` for a video that has neither `id` nor `video_id`).
- More fixtures than the brief names: other bids, a currency without decimals, a category by radius, each kind of place, a
  start of today, a language without a number, no description, a lead form with a video, and real errors of each operation.
- No page names the HTTP status of an error; the fixtures use 400. The `type` of most errors is invented and is not read.

For the build steps:
- `createAd/error-banned-text` has code 500 in the body and HTTP status 400: class `policy`, outcome `not_applied`. The code
  must not be taken for a status of 500.
- `createAdGroup/error-payor` has `error_data` as text that holds JSON, as the page shows it.

Skipped: none
