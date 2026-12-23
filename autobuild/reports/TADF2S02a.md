STATUS: DONE

# TADF2S02a: wire extras, payor and beneficiary, and the hidden Instagram account

`metaAds` (`src/dsa.ts`), `metaInstagram` (`src/instagram.ts`) and `META_EXTRA_NOTES` (`src/extra-notes.ts`) are built and exported. `src/ad.ts` has one internal `adRequest` behind `createAd` and `createAdOnInstagram`; `createAd`'s fixtures and tests are unchanged. TADF2-8 stands in `docs/HUMAN_TODO.md` directly after TADF-2.

## Done when

- Fixtures per extra (`build`, `answer`, `error`, and the named cases), each with page, day read 2026-12-23 and `confirmed`: under `test/fixtures/{readDsaDefaults,setDsaDefaults,readPageInstagram,createPageInstagram,createAdOnInstagram}/`; `createAdOnInstagram/build-lead-form.json` is the one with a form. Held by the extras run of `conformance.test.ts`. They were written together with the code, not strictly before it.
- `dsa.test.ts` (refusals, 512 pass and 513 throws, both names always, `{}`, `[]`, another account, `expectSturdy` over both), `instagram.test.ts` (body equal to `createAd`'s for each of its build fixtures but for the one member, the same refusals, `expectSturdy` over all three), `accountOf` cases in `account-of.test.ts`: all pass in the run below.
- `pnpm test packages/ads-wire-meta`: `Test Files 31 passed (31)`, `Tests 2100 passed (2100)`.
- `node autobuild/steps/tadf2-checks.mjs tests packages/ads-wire-meta/test/{dsa,instagram,ad,entry,conformance,runner}.test.ts`: `Test Files 6 passed (6)`, `Tests 370 passed (370)`, `tadf2-checks tests: ok`; printed `KAD14 meta: 31 of 31 operations complete (100 %)` and `KAD14 meta extras: 5 of 5 operations complete (100 %)`.
- A folder of neither set is a problem: test `conformance: a folder that belongs to neither run is a problem`.
- `tadf2-checks.mjs free`, `untouched`, `scope TADF2S02a`, `types`: each `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Full `pnpm verify`: ended `TADF2-EXIT 0` (`.tmp/tadf2-verify-TADF2S02a.log`).

Verify: exit 0
Rule 14: nothing generic in this step
Not confirmed: `setDsaDefaults`: no answer of the change stands on the ad account page (it names the return type `success` only). `readDsaDefaults`: how absent or unset names are answered, and its errors' HTTP status (ad account page). `readPageInstagram`, `createPageInstagram`, `createAdOnInstagram`: the page "Set Up Instagram Accounts With Pages" names no kind of token, shows no answer and no errors; its read asks for `username,profile_pic` where we ask for `id`, and it shows no "empty response"; the empty JSON body of the POST is our form. `createAdOnInstagram` also carries what `createAd` leaves unconfirmed.
Provides: `metaAds.readDsaDefaults: WireOperation<Record<string, never>, MetaDsaDefaults>`; `metaAds.setDsaDefaults: WireOperation<{ payor: string; beneficiary: string }, { ok: true }>`; `metaInstagram.readPageInstagram: WireOperation<{ pageId: string }, { id: string | null }>`; `metaInstagram.createPageInstagram: WireOperation<{ pageId: string }, { id: string }>`; `metaInstagram.createAdOnInstagram: WireOperation<CreateAdInput & { instagramUserId: string }, { id: string }>`; `interface MetaDsaDefaults { payor: string | null; beneficiary: string | null }`; `META_EXTRA_NOTES`; in the tests `EXTRA_EFFECTS` and the optional fourth argument `{ effects, label }` of `runConformance`.
Deviations: `harden.test.ts` lists `createAdOnInstagram` among the operations that send the key against repeats (it builds `createAd`'s request), and the title of that case no longer says "three"; nothing removed or loosened. A name that stands as `null` in the answer of `readDsaDefaults` is an error, not "absent" (DECISIONS). The ad account page lists `success` as the return type of an update, where Q41.1544 says the answer stands on no page; `confirmed: false` is kept.
Skipped: none
