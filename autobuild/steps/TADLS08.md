# TADLS08 · Ads and images

## Outcome

The wire creates an ad (a creative with its post, in the name of the customer's Page) and uploads its
picture. The upload sends the access token to an address that came from an answer, so that address is
accepted only when it is certainly LinkedIn's.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1019 and Q41.1020 (lines 276 to 295), Q41.1022 (310 to 314)
- docs/research/advertising-wire-linkedin.md: `createAd`, `startImageUpload`, `uploadImage`, `## Settled questions`
- packages/ads-wire-linkedin/src: the helpers, `create.ts` (the pattern); `wire.ts` lines 1 to 25, 195 to 232
  and the comments of `uploadImage` and `startImageUpload`

## Owns

- packages/ads-wire-linkedin/src/ads.ts, src/images.ts; additions to `adapter.ts`, `notes.ts`, `ids.ts`, `request.ts`
- packages/ads-wire-linkedin/test/fixtures/{createAd,startImageUpload,uploadImage}/, test/ads.test.ts, test/images.test.ts

## Do not change

- `src/wire.ts` (the contract; a mistake in it is a BLOCKED report), files of earlier steps beyond adding
  lines or a small additive change you name in the report, and everything outside contract section 2.
- `test/conformance.test.ts`, `test/fixtures.ts` and `test/operations.ts`: the harness that judges this step.

## Interfaces

Fixtures first for the three operations (contract, section 5): `createAd` with a landing page and with a
lead form.

Review: open the vendor page named in each fixture and compare method, address, field names, enum words and success
status; list the pages opened in the review report under `Pages opened:`.

This step is money or secret safety. Its review is by an agent that did not see the work, on `opus` at
`high` where a Fable review would stand (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").
Your report has the line `Fable owed: TADLS08: second look at the upload address check (the token leaves only to LinkedIn) and createAd`; the track session copies it to
`autobuild/FABLE_OWED.md`.

- `createAd`: `POST /rest/adAccounts/{a}/creatives?action=createInline`, body
  `{"creative":{"inlineContent":{"post":{…}}, "campaign":…,"intendedStatus":…,"name":…}}`. The post, as the page's
  sample: `adContext` (`dscAdAccount` the account, `dscStatus: 'ACTIVE'`), `author` the organization of
  `ctx.identityId` (null throws), `commentary`, `visibility: 'PUBLIC'`, `lifecycleState: 'PUBLISHED'`,
  `isReshareDisabledByAuthor: false`, `contentCallToActionLabel`, `contentLandingPage`, `content.media` with `title`
  and the image's URN; and always `distribution: { feedDistribution: 'NONE', thirdPartyDistributionChannels: [] }`
  (question 3: the post's schema requires it, the spec does not name it), never `MAIN_FEED` (an ad must not appear as
  a post on the customer's Page), held in `test/ads.test.ts`. No `X-RestLi-Method`. No sample of `createInline` shows
  `distribution` or `leadgenCallToAction`: `confirmed: false`. `intendedStatus` is `ACTIVE` or `PAUSED` from the
  input. Answer 201 with `x-restli-id`.
- Text: the first primary text is the commentary, with a backslash before each of `\ | { } @ [ ] ( ) < > # * _ ~`;
  the first headline is the media title, not escaped; the first image. No image, any video, no primary text or
  no headline (also only white space) throws; `campaignKind` other than `feed` throws. A commentary
  that holds `{{secret:` is harmless once escaped and must not throw (show it in a test); a headline or name
  with it throws by the rule of `restRequest`.
- `finalUrl` is `contentLandingPage`: `https` or `http`, at most 500 characters, else `TypeError`; it is sent
  unchanged, with the marker in it.
- Labels: `learn_more`, `contact_us`, `book_now`, `call_now` are `LEARN_MORE`; `get_quote` is `VIEW_QUOTE`; `shop_now`
  is `SHOP_NOW`; `sign_up` is `SIGN_UP`. With `leadFormId` the creative (not the post) also has
  `leadgenCallToAction: { destination: 'urn:li:adForm:<id>', label }`: `adForm` here, `leadGenForm` everywhere else
  (question 14).
- `startImageUpload`: `POST /rest/images?action=initializeUpload`, `initializeUploadRequest` with `owner` the
  organization and `mediaLibraryMetadata` (`associatedAccount` the account, `assetName` the input's name; both are
  required); 200 gives the image's id (without `urn:li:image:`) and the address. An answer whose address `uploadImage`
  would refuse is class `unknown`: it is never handed on.
- `uploadImage`: `PUT` to `uploadUrl` with only `Authorization` and `Content-Type` (the input's `mime`); the body is
  the bytes. Its fixture has `request.body` and `input.bytes` as `{ "$base64": "…" }`. One function checks the
  address, for both operations: the text starts exactly with `https://www.linkedin.com/dms-uploads/` **and** `new URL`
  agrees on host, empty port, user and password, no fragment and a path that still starts with `/dms-uploads/`; no
  `{{`, white space, backslash or control character. (`new URL` hides `:443`, `..` and tabs, so the raw text must be
  checked too.) Anything else throws. `WIRE_NOTES.uploadImage` has `confirmed: false`: no page shows `Content-Type`
  for an image, or promises that the path holds the image's id (question 12), so a caller should use the id
  `startImageUpload` gave.
- `uploadImage`'s errors, by status alone, whatever the body, because the page shows none: 400, 413, 415 and 422 are
  `invalid`, 401 `auth`, 403 `permission`, 404 `notFound`, 409 `conflict`, 429 `rate`, 500 and 503 `transient`. A
  table test holds each, with an empty body and with one that is not JSON.
- `parse` of `uploadImage` gives the path's segment after `/dms-uploads/` as id, from the input, only on 201;
  class `unknown` when it has no such form. An image's id is `^[A-Za-z0-9_-]{1,100}$`, not digits.
- Bytes null or empty throw; over 262,144 sets `maxRequestBytes` 6,291,456; over 6,291,456 throws.
  `url` is not used.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures createAd startImageUpload uploadImage` and
  `notes createAd startImageUpload uploadImage` pass
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts ads.test.ts images.test.ts` passes; a table of
  at least 25 hostile addresses throws (other host, `www.linkedin.com.evil.example`, user part, port, also `:443`,
  `http`, fragment, `..`, encoded slashes, upper-case tricks, line breaks, a placeholder)
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass; the report has `Fixtures first:` and `Fable owed:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS08` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Video, carousel, document and message ads; one ad per text is the kernel's work.
