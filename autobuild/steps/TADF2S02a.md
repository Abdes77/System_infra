# TADF2S02a · [free] Wire extras: payor and beneficiary, and the hidden Instagram account

## Outcome

`@erp/ads-wire-meta` can read and set the two names Meta shows on ads in Europe, as defaults of the account, and holds, built and tested, what we need if Meta should ask for an Instagram account in an ad (nothing uses that: the live check asks first, Q41.1550, 6). Its fixture run knows
operations that stand outside the contract. The owner's early task stands in `docs/HUMAN_TODO.md`.

## Read

- `autobuild/steps/TADF2-common.md`; `node autobuild/steps/tadf2-checks.mjs req Q41.1544 Q41.1550.6`
- `node autobuild/steps/tadf2-checks.mjs fixtures setAccountCap getAccount createAd` (the form of a fixture; one file whole: `packages/ads-wire-meta/test/fixtures/setAccountCap/build-usd.json`)
- in `packages/ads-wire-meta`: `src/{request,answers,change,ad,create,index}.ts`, `src/notes.ts` lines 1 to 60; `test/conformance.test.ts`, `test/conformance/run.ts` lines 1 to 60 and from `runConformance` on, `test/answer.ts`; and only the places that name `EFFECTS`, `31` or the exports:
  `grep -n "EFFECTS\|31\|names = " packages/ads-wire-meta/test/{entry,account-of,harden}.test.ts`
- Meta: `https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account.md` (search `default_dsa_payor`, and the section "Updating"); `https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/pages-ig-account.md` ("Page-Backed Instagram Accounts")
- `packages/server/test/advertising/platforms/meta/fields.json`, the five extras: their `fields` are frozen there

## Owns

- `packages/ads-wire-meta/src/dsa.ts`, `packages/ads-wire-meta/src/instagram.ts`, `packages/ads-wire-meta/src/extra-notes.ts`, `packages/ads-wire-meta/src/ad.ts`, `packages/ads-wire-meta/src/index.ts`
- `packages/ads-wire-meta/test/dsa.test.ts`, `packages/ads-wire-meta/test/instagram.test.ts`
- `packages/ads-wire-meta/test/fixtures/{readDsaDefaults,setDsaDefaults,readPageInstagram,createPageInstagram,createAdOnInstagram}/*.json`
- `packages/ads-wire-meta/test/entry.test.ts`, `packages/ads-wire-meta/test/account-of.test.ts`, `packages/ads-wire-meta/test/harden.test.ts`, `packages/ads-wire-meta/test/conformance.test.ts`, `packages/ads-wire-meta/test/conformance/run.ts`
- `docs/HUMAN_TODO.md`

## Interfaces

```ts
export interface MetaDsaDefaults { payor: string | null; beneficiary: string | null }
export const metaAds: {
  readDsaDefaults: WireOperation<Record<string, never>, MetaDsaDefaults>;              // 'read'
  setDsaDefaults: WireOperation<{ payor: string; beneficiary: string }, { ok: true }>; // 'change'
};
export const metaInstagram: {
  readPageInstagram: WireOperation<{ pageId: string }, { id: string | null }>;         // null: the Page has none
  createPageInstagram: WireOperation<{ pageId: string }, { id: string }>;
  createAdOnInstagram: WireOperation<CreateAdInput & { instagramUserId: string }, { id: string }>;
};
```

**Settled**

- Use what is there: `getRequest`, `postRequest`, `actPath`, `digits`, `readAnswer`, `member`, `part`, `plainText`, `needSuccess`, `parseCreated`. No own JSON, no own error reading.
- **`readDsaDefaults` takes an answer only when its `id` is `act_<ctx.accountId>`** (Meta always sends it). `{}`, `[]`, another account's id: an error of class `unknown`. Else an answer nobody can read would say "both names are missing", and we would overwrite the names a person wrote. A name that is there but no text is an error too.
- "Over 512 characters" counts `length`; the text goes out as given.
- `createAdOnInstagram` is `createAd` with `instagram_user_id` (digits) directly beside `page_id`. `src/ad.ts` gets one internal function that builds both; `createAd` keeps its signature and every fixture and test of it passes **unchanged**.
- `readPageInstagram` asks for `fields=id`. Meta shows "an empty response" when there is none: `{}` and `{ "data": [] }` read as null, one entry or a bare object with `id` as the id, two entries as an error. All three Instagram operations are `confirmed: false` (no page names the kind of token); the note says so, that nothing calls them, and
  that the server's door does not let `page_backed_instagram_accounts` through.
- **The fixture run.** Extras have their fixtures in `test/fixtures/<operation>/` like all others. `run.ts` keeps `EFFECTS` (31) and gains `EXTRA_EFFECTS` (5); `runConformance` takes a last optional argument `{ effects, label }`, default the 31 and `KAD14 meta`. `conformance.test.ts` runs it twice: the 31 (the line stays `KAD14 meta: 31 of 31
  operations complete (100 %)`, which `docs/HOWTO.md` names) and the extras (`KAD14 meta extras: 5 of 5 operations complete (100 %)`). A folder that belongs to neither is still a problem: prove it. `test/runner.test.ts` stays as it is.
- `entry`, `harden` and `account-of` take the extras in by added entries; no case is removed or loosened.
- `META_EXTRA_NOTES` in the shape of `WIRE_NOTES`, one list for both objects, in `src/extra-notes.ts`.
- `docs/HUMAN_TODO.md`: one entry `- **TADF2-8** (**owner, now**) ...` directly after `**TADF-2**`: the text of the spec's table ("TADF2-8, for the owner, now", `grep -n "TADF2-8" autobuild/SPEC.md`) word for word, one sentence why (the point `cap_restart`), and `Confirm:`, that the account's number was given to the
  staff member who runs `node tools/ads/live-meta.mjs`.

## Done when

- fixtures first: per extra a `build`, an `answer` and an `error`; for the read of the names also `answer-absent`, `answer-empty` (both names null), `answer-one`, `error-other-account`, `error-no-id`; for the change `error-no-success`; for the ad on Instagram one with a lead form; each with page, day read, `confirmed`
- `dsa.test.ts`: every refusal of Q41.1544; 512 characters pass and 513 not; both names always sent; `{}`, `[]` and another account's id are errors; `expectSturdy` over both
- `instagram.test.ts`: the body equals that of `createAd` for each of its build fixtures but for the one member; what `createAd` refuses is refused; `expectSturdy` over all three
- `accountOf`: the account for the two of `metaAds` and the ad, null for the two that name a Page
- `node autobuild/steps/tadf2-checks.mjs tests` with `dsa`, `instagram`, `ad`, `entry`, `conformance`, `runner` (full paths, `.test.ts`) and `pnpm test packages/ads-wire-meta` pass; both KAD14 lines are printed
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `scope TADF2S02a` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Not confirmed:`, `Provides:`

## Out of scope

- When the names are set (S04c, S09b); any use of the Instagram operations (S16 asks).

## Review

By an agent that did not see the work. Give `readDsaDefaults` ten answers that are not what Meta sends: does one of them read as "both missing"?
