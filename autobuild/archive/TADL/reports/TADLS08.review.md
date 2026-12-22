# TADLS08 · Ads and images: review

Two small problems found and repaired. No way was found to make the token leave LinkedIn's host through the address check, and the two creates are right as built.

Changed after the full run:

- `packages/ads-wire-linkedin/src/images.ts` (the address limits)
- `packages/ads-wire-linkedin/src/request.ts` (`MAX_ADDRESS` and `MAX_QUERY` are exported)
- `packages/ads-wire-linkedin/src/ads.ts` (one pattern)
- `packages/ads-wire-linkedin/test/images.test.ts` (four rows added)
- `packages/ads-wire-linkedin/test/ads.test.ts` (two rows added)
- `docs/DECISIONS.md` (one line added)

The full `pnpm verify` was not run again (contract, section 1). No fixture changed. No frozen contract file changed in the step, and no file was copied from elsewhere.

Fable owed: TADLS08: second look at the upload address check (the token leaves only to LinkedIn) and createAd

Pages opened: (22 December 2026, all with `?view=li-lms-2026-11`)

- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/vector-asset-api?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/post-api-schema?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/image-ads-integrations?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/advertising-targeting/version/event-ads-integrations?view=li-lms-2026-11

## Found and repaired

1. **Low: the upload address had no greatest length.** Q41.1007 ("Rules for every request") limits a request address to 8,000 bytes and its query to 4,000, and a
   longer one throws. `restRequest` holds that, but `uploadImage` does not go through it, so an address from an answer was handed on and sent at any length up to the
   size of the answer. The one address check now holds both limits, so `uploadImage` throws and `startImageUpload` is class `unknown`. Tests: both limits exactly
   (taken) and one byte more (refused), in both operations.
2. **Low: a landing page with three slashes was accepted.** `https:///example.com/r` passed, because `URL` repairs it to `https://example.com/r`; but the text is sent
   unchanged, so what was checked was not what was sent. This is the same fault the step already refuses for white space and backslashes. It throws now; two rows
   in the table of refused pages.

## What was checked

- **The address check.** Exact text prefix, visible ASCII only, no `#`, backslash or `{{`; `URL` must agree on origin, port, user, password and an unchanged path; no `%`
  in the path. Both operations call the same function. The hostile table has every kind the brief names, and the test that inserts signs at every place asserts on
  accepted addresses too.
- **Redirects.** `packages/egress` follows none by default (`maxRedirects` 0). A caller must not raise it for `uploadImage`; the note says so. This corrects the
  builder's "was not checked here". The code that will call this wire does not exist yet.
- **The gate's body limit.** `packages/egress` still has a fixed limit of 262,144 bytes and does not know `maxRequestBytes`, so a larger picture cannot be sent until the
  gate learns it. The contract names the field and the gate is outside this track, so nothing was changed.
- **Fixtures against the pages.** Method, address, field names, label words and success status agree: `createInline` with 201 and `x-restli-id`;
  `initializeUpload` with 200; the `PUT` with only `Authorization` shown and 201. `distribution` with `NONE` is the sample of the image ads page; `urn:li:adForm:` is the sample of the
  event ads page; the 500 characters and `http` or `https` are the text of `INVALID_HREF`; the escaped signs are the fifteen of the little text grammar. What no page shows is
  `confirmed: false`.
- **createAd.** Always `feedDistribution: 'NONE'`, whatever the input; the author is the page of the context; the ad group, not the campaign, is in `campaign`; an unknown status, label or
  kind throws. A create without a readable id is class `unknown` with `outcome: 'unknown'`, so it is not repeated blindly.
- **accountOf** reads the account of `createAd` (path and `dscAdAccount`) and `startImageUpload` (`associatedAccount`); ad texts are values and cannot change it. `uploadImage` names none: null.
- **Upload errors** are read by status alone; the table has all eleven statuses, each with an empty body, two that are not JSON and one with misleading words.
- **Scope and tests.** No test of an earlier step changed; the small additions to `create.ts`, `ids.ts` and `request.ts` are named in the step report.

## Commands run after the changes

- `tadl-checks.mjs fixtures createAd startImageUpload uploadImage`, `notes createAd startImageUpload uploadImage`, `scope`, `contract`: each ok
- `tadl-checks.mjs tests conformance.test.ts ads.test.ts images.test.ts`: `935 tests passed`, `tadl tests ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0
