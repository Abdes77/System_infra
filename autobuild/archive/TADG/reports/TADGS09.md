STATUS: DONE

# TADGS09 · Performance Max: asset group and links

## Done when

1. **The two folders of fixtures pass; each number has a case just inside and just outside.**
   `pnpm test packages/ads-wire-google` → `Test Files 22 passed (22)`, `Tests 2000 passed (2000)`. All 27 fixtures (`googleAds.createAssetGroup` 14,
   `googleAds.linkCampaignAssets` 13) run through `expectRequest` or `parse` with `toEqual`, each also through `unknownNames` and `accountOf`. The numbers are in
   `asset-group.test.ts`, "createAssetGroup, the number of parts": 2/3/15/16 headlines, 0/1/5/6 long headlines, 1/2/5/6 descriptions, a shortest description of
   60/61, 0/1/5/6 logos, 0/1/20/21 images of 1:1 and of 1.91:1, 20/21 of 4:5, 2/3 paths, a blank business name.
2. **The same text as headline and description gives one asset with two links.** Same command, "makes one asset with two links of a text that is headline
   and description"; also the fixture `build-same-text`.
3. **`createAdGroup` and `createAd` still refuse `performance_max` with `asset_group_needs_ad`.** Same command, "is the only way: ad group and ad alone are
   still refused", with the inputs of the asset group fixture. Their code was not changed.
4. **`pnpm verify` ran to its end.** One run; after it only this report was written.

Verify: exit 0 in 1654 s

- That run: `Test Files 1424 passed | 26 skipped (1450)`, `Tests 52741 passed | 46 skipped (52787)`. This step's tests skip nothing.
- The time is over the 1,000 to 1,400 s the brief calls normal (TADGS08 took 1661 s). No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before verify, passed (9 tests).

Further check: I broke the code on purpose in twelve places, one at a time: `partialFailure` on the group, a failure ignored, characters counted as UTF-16 units, repeats
counted twice, repeats linked twice, `ENABLED` when one status is active, 21 images, two campaigns, "there already" with more than one operation sent, a search campaign,
"there already" under a 5xx, "there already" beside another error. Each made at least one test fail; all were put back before verify.

## What was built

- `src/create/asset-group.ts` (`createAssetGroup`): one atomic `googleAds:mutate`, texts, then the group, then all links in one run. It is success only when every operation
  has a result and the group's resource name is one of this account; otherwise class `unknown`.
- `src/create/campaign-links.ts` (`linkCampaignAssets`), built from the `leadFormLink`, `callLinks` and `failureOf` of TADGS08.
- `src/create/links.ts`: one addition, `isOnlyLinkThere(error, json)`, for a form sent alone without `partialFailure`.
- `test/asset-group.test.ts`, and three lines in `docs/DECISIONS.md`.
- The operations are not exported from `src/index.ts` yet; TADGS15a owns that file and its exports.

Deviations:

- As the brief's "From earlier reviews" says: an image of 16:9 or 9:16 is `ad_not_complete`; `linkCampaignAssets` with a Demand Gen id is a refusal; the form alone has no
  `partialFailure`; `read` returns a `WireAnswer`.
- What stands twice in one role (the same headline, the same image in one ratio) is linked once and counted once. The brief is silent on it; Google has the error
  `assetGroupAssetError.DUPLICATE_RESOURCE` for a second link, and the whole request would fail.
- More than two paths are `ad_not_complete` (`ad.paths`), as in `createAd`.
- The two refusals for Demand Gen, the message of `ad_not_complete` and the small count helper repeat what is private in `ad.ts`, which is not in "Owns". A step that owns both
  files can join them.

Fixture corrections: none.

For `WIRE_NOTES`:

- `createAssetGroup`: `group.targeting`, `group.bid`, days, goal and categories are not sent and not checked, because they are the campaign's. Button, videos, primary texts
  and product ids are left out without a refusal; Google chooses the button. `ad.name` is checked but not sent, because an asset group has one name, the group's. The group runs
  only when both statuses are `active`. Text length is not checked, except that one description must have at most 60 characters. `requestId` is not sent.
- `linkCampaignAssets`: a repeated request makes the call asset again, so a campaign may get the same number twice. An error with outcome `unknown` can mean that one of the
  two links exists.

## Checked with Google's pages

The page "Asset requirements" (`developers.google.com/google-ads/api/performance-max/asset-requirements`, opened 2026-12-22) has the numbers used: 3 to 15, 1 to 5, 2 to 5,
1 to 20 images of 1.91:1 and of 1:1, at most 20 of 4:5, 1 business name, 1 to 5 logos. It does not name the short description. That rule is on the page "Common errors"
(`SHORT_DESCRIPTION_REQUIRED`, "60 characters or less"), read from this track's saved copy.

Not confirmed, because nothing was sent to Google: the JSON of a partial failure (OP14), the code of a link that is there already (OP1), the national form of the phone number,
a lead form on Performance Max through `campaignAssets`, and whether Google counts wide letters as two in the 60. In each case another form at Google gives an error, not a
success.

## Existing code

No package was searched for: the step is Google's request shapes on the package's own helpers. `libphonenumber-js` (installed) is used through `callAsset`. `google-ads-api` and
`@google-ads/datamanager` were not opened; the fixtures leave no shape open. No dependency added, no file copied.

Skipped: none. The live check of the unconfirmed shapes stays with the later step to which Q41.627 gives it.
