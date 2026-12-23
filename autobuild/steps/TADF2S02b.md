# TADF2S02b · [free] Wire extras: the hidden Instagram account of a Page

## Outcome

The wire package holds, built and tested, what we need if Meta should ask for an Instagram account in an ad. No code uses it: the live
check asks first (Q41.1550, 6).

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1544 Q41.1550`
- in `packages/ads-wire-meta`: `src/dsa.ts`, `src/extra-notes.ts`, `src/index.ts`, `src/ad.ts`, `src/create.ts`, `src/answers.ts`,
  `test/dsa.test.ts`, `test/conformance/run.ts` lines 1 to 70, `test/fixtures/createAd/build-image.json`, `answer.json`, `error-policy.json`
- `https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/pages-ig-account.md` ("Page-Backed Instagram
  Accounts") and `https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative-object-story-spec`

## Owns

- `packages/ads-wire-meta/src/instagram.ts`, `packages/ads-wire-meta/src/ad.ts`, `packages/ads-wire-meta/src/extra-notes.ts`,
  `packages/ads-wire-meta/src/index.ts`
- `packages/ads-wire-meta/test/instagram.test.ts`
- `packages/ads-wire-meta/test/fixtures/readPageInstagram/*.json`, `packages/ads-wire-meta/test/fixtures/createPageInstagram/*.json`,
  `packages/ads-wire-meta/test/fixtures/createAdOnInstagram/*.json`
- `packages/ads-wire-meta/test/entry.test.ts`, `packages/ads-wire-meta/test/account-of.test.ts`,
  `packages/ads-wire-meta/test/harden.test.ts`, `packages/ads-wire-meta/test/conformance/run.ts`

## Interfaces

```ts
export const metaInstagram: {
  readPageInstagram: WireOperation<{ pageId: string }, { id: string | null }>;  // null: the Page has none
  createPageInstagram: WireOperation<{ pageId: string }, { id: string }>;
  createAdOnInstagram: WireOperation<CreateAdInput & { instagramUserId: string }, { id: string }>;
};
```

**Settled**

- `createAdOnInstagram` is `createAd` with one more member. So `src/ad.ts` gets one internal function that builds both requests, with the
  Instagram id or without; `createAd` keeps its signature, and every `createAd` fixture and test passes **unchanged**. No second copy of
  the creative.
- `instagram_user_id` is digits (`digits`), directly beside `page_id`.
- `readPageInstagram`: the page shows an object, "an empty response" when there is none. Read both forms of an empty answer (`{}`, `{
  "data": [] }`) as null and a list with one entry or a bare object with `id` as the id; two entries are an error. All five are fixtures
  or cases; `confirmed: false`.
- All three are `confirmed: false`: no page names the kind of token. The note says so, that nothing calls them, and that the door has no
  entry for `page_backed_instagram_accounts`.

## Done when

- fixtures first: per extra a `build`, an `answer` and an `error`; for the ad one with a picture and one with a lead form
- `instagram.test.ts`: the body of `createAdOnInstagram` equals that of `createAd` for each `createAd` build fixture but for the one
  member; an Instagram id that is no digits throws; what `createAd` refuses is refused here too; `expectSturdy` over all three
- `accountOf`: the account for the ad, null for the two that name a Page
- the run prints `KAD14 meta: 31 of 31` and `KAD14 meta extras: 5 of 5 operations complete (100 %)`
- `node autobuild/steps/tadf2-checks.mjs tests packages/ads-wire-meta/test/instagram.test.ts packages/ads-wire-meta/test/ad.test.ts
  packages/ads-wire-meta/test/entry.test.ts packages/ads-wire-meta/test/conformance.test.ts` and `pnpm test packages/ads-wire-meta` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `scope TADF2S02b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Not confirmed:`, `Provides:`

## Out of scope

- Any use of these operations; the live point `instagram` (S16).
