STATUS: DONE

# TADGS08 · Ad groups, ads, images

## Done when

1. **The three folders of fixtures pass; each limit has a case just inside and just outside.**
   `pnpm test packages/ads-wire-google` → `Test Files 21 passed (21)`, `Tests 1875 passed (1875)`. All 47 fixtures (`createAdGroup` 16, `createAd` 27,
   `uploadImage` 4) run through `expectRequest` or `parse` with `toEqual`, each also through `unknownNames` and `accountOf`. The limits are in
   `create-ad.test.ts`, "createAd, the number of parts" (search 2/3/15/16 headlines, 1/2/4/5 descriptions, 2/3 paths; Demand Gen 0/1/5/6 headlines,
   descriptions and logos, 0/1/20/21 images), and in `media.test.ts` (4,700,000 and 4,700,001 bytes).
2. **An image of exactly 4,700,000 bytes builds a request under 6,291,456 bytes in under one second.** Same command, `media.test.ts`, "builds the
   largest image in under a second, within the gate". It also decodes the base64 and compares it with the bytes.
3. **200 generated addresses keep every parameter through split and join.** Same command, `address.test.ts`, "200 generated addresses" (seeded). Each
   is compared as written, text for text, and as `URL` reads it.
4. **`pnpm verify` ran to its end.** One run; no code or test changed after it, only this report was written.

Verify: exit 0 in 1661 s

- That run: `Test Files 1403 passed | 26 skipped (1429)`, `Tests 52313 passed | 46 skipped (52359)`. This step's tests skip nothing.
- The time is over the 1,000 to 1,400 s the brief calls normal. No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before verify, passed (9 tests).

Further check: I broke the code on purpose in ten places, one at a time (optimized targeting on, "there already" taken from an operation that is no link, an
error without a place passed over, `not_applied` without an error for each operation, a phone without a country, a phone of impossible length, the marker outside the
suffix, an ad of another ad group, 16 headlines, the image limit one lower). Nine made tests fail. The impossible length did not; I added a case for it, and now it
does. All were put back.

## What was built

- `src/create/ad-group.ts` (`createAdGroup`), `ad.ts` (`createAd`), `links.ts`, `address.ts` (`splitAddress`; `joinAddress` now shares its cutting), `src/media.ts`
  (`uploadImage`, `IMAGE_LIMITS`), and `test/create-ad.test.ts`, `media.test.ts`, `address.test.ts`.
- For TADGS09, in `links.ts`: `leadFormLink(ctx, campaign, leadFormId)`, `callLinks(ctx, { kind, id }, phone)`, `callAsset(phone)` for the check, `isLinkThere(error)`,
  `failureOf(operations, json)` (the error of an answer with `partialFailure`, or null) and `madeIn(ctx, made, collection)` (the id of a made object of this account).
  The tests already compare the first four with the `googleAds.linkCampaignAssets` build fixtures and `failureOf` with its partial failures. In `ad-group.ts`:
  `newStatus`, `campaignOfKind`.
- As in TADGS07, the operations are not exported from `src/index.ts` yet; it is not in "Owns".

Deviations:

- From the brief, as its "From earlier reviews" says: an image or logo of a shape without a place is `ad_not_complete`; the phone goes out as national number
  beside its country; `read` returns a `WireAnswer`.
- `src/vendor/words.json` is outside "Owns". It got its first entry, `Contact Us`, which the track rules ask to stand there.
- `leadFormLink` makes a link for a campaign only, not for an ad group: Google takes a lead form at no other level.
- The brief's `interest` targets on Demand Gen are always refused, because OP6 is unconfirmed; there is no code that sends them. `audienceSetting` is not sent.
- Added refusals the brief does not name: only upright images, and a blank business name (both `ad_not_complete`); `kind_not_supported` for a kind Google
  does not have. Added `TypeError`s: an unknown status, button or image ratio, an id that is no number, an ad group id of an asset group.
- Two small near-copies, because the track rules keep me out of TADGS07's files: `madeIn` does for any object what the private `madeId` in `campaign.ts` does, and
  `ad.ts` writes the "opted out" list that the private `optedOut` in `settings.ts` writes. A step that owns those files can join them.

The choices are lines in `docs/DECISIONS.md`.

Fixture corrections: none.

For `WIRE_NOTES`:

- `createAdGroup`: places, languages and the bid, and on search also ages and gender, are on the campaign and not sent. A Demand Gen ad group runs on all of Google's
  channels for that kind, the Display Network included. A lowest age of 18 or only a highest age keeps people of unknown age in.
- `createAd`, search: name, business name, button, images, logos, videos, long headlines, primary texts and product ids are left out without a refusal.
- `createAd`, Demand Gen: paths, videos, long headlines, primary texts and product ids are left out without a refusal.
- `createAd`: text length is not checked; Google decides. With a lead form or phone, an error with outcome `unknown` can mean that the ad exists and only a link is
  missing: read back by the marker. A repeated request makes the call asset again, so an ad group may get the same number twice.
- `uploadImage`: takes bytes only, `url` and `uploadUrl` are not read. An image Google has already keeps its old name. A Demand Gen logo may have 150 KB; the wire
  does not check that, nor the side ratio.
- For all three: `requestId` is not sent; a repeat of an ad group or ad is found by the marker.

## Not confirmed by Google's pages

Nothing was sent to Google. Still open until a live check, as the fixtures with `confirmed: false` say: the JSON of a partial failure (OP14), the code of a link that is
there already (OP1), the national form of the phone number, and whether `optimizedTargetingEnabled: false` reads back as false (OP18). If Google writes a partial
failure in another form than the fixtures, the answer becomes an error with outcome `unknown`, not a success.

## Existing code

Used: `libphonenumber-js` (installed, MIT) for the phone and its country, `btoa` and `URL` of the language. The seeded generator in the test is mulberry32, as in our own
`packages/tax/test/calc-generate.ts`. I looked at the track's copy of Google's definition for `DemandGenMultiAssetAdInfo`, `ResponsiveSearchAdInfo` and `CallAsset`.
`google-ads-api` and `@google-ads/datamanager` were not opened; no page left a request shape open that they could settle. No dependency added, no file copied.

Skipped: none. The live check of the unconfirmed shapes stays with the later step to which Q41.627 gives it.
