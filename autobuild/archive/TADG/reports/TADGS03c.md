STATUS: DONE

# TADGS03c · The fixtures of creating and changing

## Done when

1. The twelve folders each have `build`, `answer` and `error` fixtures with page and date, and the cases of the brief. Counted with a script; `fixtures.test.ts` checks page and date of every file. 212 files:

   | Folder | build | answer | error |
   | --- | --- | --- | --- |
   | `createCampaign` | 35 | 3 | 22 |
   | `createAdGroup` | 8 | 2 | 6 |
   | `createAd` | 12 | 5 | 10 |
   | `googleAds.createAssetGroup` | 7 | 1 | 6 |
   | `googleAds.linkCampaignAssets` | 5 | 3 | 5 |
   | `uploadImage` | 2 | 1 | 1 |
   | `createKeywords` | 4 | 4 | 2 |
   | `addNegativeKeywords` | 5 | 4 | 2 |
   | `setStatus` | 18 | 7 | 2 |
   | `setBudget` | 4 | 1 | 2 |
   | `setEndDay` | 1 | 1 | 1 |
   | `setBid` | 14 | 1 | 5 |

   One case of the brief cannot exist: a refusal `gender_not_supported`. Google takes the gender exclusion on all three kinds (OP9, OP18), so no input leads to it.
2. `pnpm test packages/ads-wire-google`: `Test Files 18 passed (18)`, `Tests 1288 passed (1288)`, no unknown name.
3. Shapes with `confirmed: false`: listed below.
4. `pnpm verify` ran once, to its end. Only this report was written after it.

Verify: exit 0 in 1428 s

`packages/server/test/limits/import-start.test.ts`, run alone before verify, passed (9 tests).

## Further check

A throwaway script (in `.tmp/`, not part of the work) read the files back and found no mistake:
- it worked out `amountMicros` and the bid amounts again from the inputs for 0, 2 and 3 decimals, in `createCampaign`, `setBudget` and `setBid`;
- each campaign is `PAUSED`, has start and end, `explicitlyShared: false`, the political declaration, `PRESENCE` twice, no `paymentMode`, `upgradedTargeting: false` on Demand Gen, and as many places and excluded words as the input;
- each temporary id is made once and before it is used; `accountOf` names `1234567890` for every request;
- the errors of the `error` files (not the refusals) and of the partly failed keyword answers equal what `src/errors.ts` reads from the bodies; the outcome of a partial failure follows from its empty entries.

The same person wrote script and fixtures, so this finds slips, not misreadings. All 34 page addresses answered 200 today; I did not open each one again.

## `confirmed: false`, and why

- `createCampaign`, all Performance Max and Demand Gen builds (6): `PRESENCE` on these kinds is in Google Ads Help only (OP5); for Performance Max also that `AUTOMATED_VIDEO_CRAWL` and `GENERATE_IMAGE_EXTRACTION` may be sent as opted out at creation (OP4).
- `createCampaign/build-age`, `build-age-to`, `build-gender`: no page shows the exclusion on a search campaign (OP9).
- `createCampaign`, build and error of `radius_not_supported` and `radius_not_supported-demand_gen` (OP2, C10) and `keyword_not_supported`; the last also in `addNegativeKeywords` (OP19).
- `createAdGroup/build-demand_gen`, `build-demand_gen-age-gender`: the default of `optimizedTargetingEnabled` is not named (OP18). Build and error of `target_not_supported`: interests in a Demand Gen ad group (OP6).
- `createAd/build-phone`, `build-lead_form-phone`, `googleAds.linkCampaignAssets/build`, `build-phone`: whether another form than the national phone number is taken. `googleAds.linkCampaignAssets/build`, `build-lead_form`: a lead form on Performance Max is in Help only.
- `setBudget`, all builds: the budget the campaign already has (OP3).
- `setBid/build-max_clicks` and `build-demand_gen-max_conversions`: Google shows a mask without a value for `maximizeConversions` only, and does not say that Demand Gen takes it.
- Every error with a `GoogleAdsFailure` (the `error.json` of each folder except `googleAds.linkCampaignAssets`, and `createCampaign/{error-budget-minimum,error-internal,error-presence}`, `createAdGroup/error-exclusion`, `googleAds.createAssetGroup/error-ratio`, `googleAds.linkCampaignAssets/{error-lead_form,answer-lead_form-there}`, `setStatus/error-last-asset_group`, `setBudget/error-second`): the REST envelope is on no page, and the HTTP status is a guess.
- Every partial failure (`createAd/{answer-link-there,error-link-failed,error-phone-failed,error-ad-failed,error-all-failed}`, `googleAds.linkCampaignAssets/{answer-link-there,error,error-phone-failed}`, `createKeywords` and `addNegativeKeywords/{answer-second-failed,answer-not-sent}`): the JSON is on no page (OP14); the code for a link that is there already is read from the definition (OP1).

## Deviations

The shapes in the brief were written before Google's pages were read (TADGS01a). Where they differ I followed the research document; the lines are in `docs/DECISIONS.md`.

- Phone: `callAsset.phoneNumber` is the national number (`2025550123` beside `US`), not E.164. Google's definition and samples show only that form.
- 9:16 in an asset group is refused (`ad_not_complete`), not linked as `TALL_PORTRAIT_MARKETING_IMAGE`: the field type exists, but Google's list for asset groups does not have it (C11).
- `googleAds.linkCampaignAssets` with the form alone has no `partialFailure`: it is one operation (as the brief of TADGS09 says; the research has it always).

No fixture tool (`fixtures.ts`, `fields.ts`, `fixtures.test.ts`, `extract-fields.mjs`, `v26-fields.json`) was changed.

## For the next steps

Where a later brief and a fixture differ, the fixture is meant:

- TADGS07: a gender limit also excludes `UNDETERMINED` (C7); its brief says people of unknown gender stay in.
- TADGS07 accepts interests on a Demand Gen campaign, but TADGS08 refuses them on the ad group (OP6). Such a plan would leave a paused campaign without ad groups. No fixture covers it; refusing them on the campaign already would be cleaner. For the chain session to decide.
- TADGS08, TADGS09: an image of 16:9 is `ad_not_complete`, not `not_supported` (C11).
- TADGS09: `linkCampaignAssets` with a campaign id of kind D is a refusal (`lead_form_not_supported`, `phone_not_supported`, C1), not a `TypeError`.
- Messages and `field` of the refusals are fixed by the fixtures: one message per code, except `not_supported`.
- Left to unit tests: `image_too_large` (a fixture would be over 6 MB), an answer that lacks a resource name (its text is the code's own), and two languages with the same base (`en-US`, `en-GB`), which should give one criterion.

## Existing code

No package was searched for: the fixtures are specific to this package. Names come from Google's definition and pages, mostly the copies this track downloaded today; read anew today were the asset requirements page, the call asset sample and, only to see the form of the phone number, `examples/assets/add_call.py` of `googleads/google-ads-python` (Apache-2.0). `google-ads-api` and `@google-ads/datamanager` were not opened. Nothing was copied, no dependency added.

## Skipped

None. The live check of the unconfirmed shapes is `TADG-1`, which Q41.627 gives to a later step.
