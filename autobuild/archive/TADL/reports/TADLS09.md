STATUS: DONE

# TADLS09 · Status, budget, bid, end day

Verify: exit 0 in 1599 s (1426 test files, 51548 tests)

Fable owed: TADLS09: second look at setStatus, setBudget, setBid and setEndDay (money: a change that is lost or misread)

Fixtures first: written from the vendor's pages at 07:59 UTC on 22 December 2026, before `src/changes.ts` or any change in `src`. The sums below were taken then and still match.

```
25074c0122fd73dfcfc0f9f0f45655964462c9795a49b69aca0bbc717d09841b  packages/ads-wire-linkedin/test/fixtures/setStatus/answer.json
0b056c3cc36c8e330dfc22307be0b0e59cee40db9416d089def410f1ffd63d5a  packages/ads-wire-linkedin/test/fixtures/setStatus/build-ad.json
0004dbd4e48134876c71e0e6c8f23ff151293f378d0971db0da17faa6ef83920  packages/ads-wire-linkedin/test/fixtures/setStatus/build-campaign.json
eaab5bc201500650a464d3d954a54c4c53e56f70be339dfd0334e9a2b35dc823  packages/ads-wire-linkedin/test/fixtures/setStatus/build.json
223874b3456893d0ea0071fba780c9f5e9be71237396d358ec91d134b626b18f  packages/ads-wire-linkedin/test/fixtures/setStatus/error-ad-in-review.json
20f297a9294c82009beba687635efaaa7ed67e6a2d0170bd768190c44e1425a6  packages/ads-wire-linkedin/test/fixtures/setStatus/error.json
108db265954ef42b16cfa76eca6aa6275c4fe2819e0240c8d4a33b7a2fca5a2e  packages/ads-wire-linkedin/test/fixtures/setBudget/answer.json
3a0c4c7b0b770cc5dc43d527f0a0d8c9ec0badc3fd16a94bdf1a1eb7501c1c01  packages/ads-wire-linkedin/test/fixtures/setBudget/build-yen.json
33ccf246edbc442aeff46559901e8cedf7e25eb91e719e9a3662efcef7eb42ea  packages/ads-wire-linkedin/test/fixtures/setBudget/build.json
a96eba697cf242d5bb8430082baadf87ea802d084f5f40b367c6d2d4c618626d  packages/ads-wire-linkedin/test/fixtures/setBudget/error-timeout.json
99403dbd13de6424160fee3ea2d6879a29bfccc313e1076a9d4c7ea53dd1091f  packages/ads-wire-linkedin/test/fixtures/setBudget/error.json
1e6f5639b070e9f41cf320b58ba0b3469bae842fe2a0b241a8138cab0392a8eb  packages/ads-wire-linkedin/test/fixtures/setBid/answer.json
d3a788d6f4d10054dbea4de13fcf56feed367022b19a5775134d8c98fa676b00  packages/ads-wire-linkedin/test/fixtures/setBid/build-automatic.json
7097d9da62ecdfcf44702e5901838eff7514c63e437dfd09ae8b026519eead04  packages/ads-wire-linkedin/test/fixtures/setBid/build-leads.json
514d9839fe699c8ce62c92672edd94c1f6e9823200873727c1c3ca5f63628a77  packages/ads-wire-linkedin/test/fixtures/setBid/build-target.json
f58da3417a468e7ab041e7def5a2b19f2e2ab79fba4503ca7669502bb47b1baa  packages/ads-wire-linkedin/test/fixtures/setBid/build.json
fb0947f6b4111fd3b6928cf5c8bfdcded0fd65e0829403ceb314f58bfaa61c79  packages/ads-wire-linkedin/test/fixtures/setBid/error.json
91eba9bd81ccbb61629a020a0815bf366063d632a253046c0a964ec582e628e0  packages/ads-wire-linkedin/test/fixtures/setEndDay/answer-several.json
596d572dad92bcee7d80f3b943821abdb1a20a0a23259b9a15c6b32ca70a5d6e  packages/ads-wire-linkedin/test/fixtures/setEndDay/answer.json
bf8380e169d43cade14e4f5535b0ebb85cf0d5ba2fc79644a665f3fcadb80742  packages/ads-wire-linkedin/test/fixtures/setEndDay/build-several.json
a60e59a6e98b1524248d8e4f8eadba90804edc412ecb833b978fe82c9f634258  packages/ads-wire-linkedin/test/fixtures/setEndDay/build.json
9440683f78af1aea46e8ce3ed491299a15ebb5b112d654faff38496a03a8206f  packages/ads-wire-linkedin/test/fixtures/setEndDay/error-several-no-content.json
3808730a769b84f48898eb499a70de0365ee1f45abbd2b63acb599c5cf355395  packages/ads-wire-linkedin/test/fixtures/setEndDay/error.json
```

Fixtures changed: none.

Rule 14: no new search (contract, section 2: the track's one search was TADLS01). Nothing copied, no package added.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures setStatus setBudget setBid setEndDay`: `tadl fixtures ok`; `notes` with the same names: `tadl notes ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts changes.test.ts surface.test.ts`: `KAD14 16 of 28`, `1064 tests passed`, `tadl tests ok`
- Only 204, or a complete batch answer, is `ok`: `test/changes.test.ts` gives each operation every status from 100 to 599, with an empty body and with a batch's body. A 408 and every 5xx have
  `outcome: 'unknown'`, and so has a cut body (for a batch, cut at every length).
- `grep -q 'wire: AdsWire' packages/ads-wire-linkedin/src/adapter.ts`: exit 0; the type `Unfinished` is gone
- `scope`: `tadl scope ok`; `contract`: `tadl contract ok`; the lines `Fixtures first:` and `Fable owed:` are above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0
- `node autobuild/steps/tadl-checks.mjs save TADLS09`: the `Verify:` line above, then `tadl save ok`, exit 0. Of the whole repository 51502 tests passed and 46 were skipped (26 files), none of them in this
  package. `verified TADLS09` passes.

Pages opened: (22 December 2026, `?view=li-lms-2026-11`) create-and-manage-campaigns, create-and-manage-campaign-groups, create-and-manage-creatives, error-responses, conversion-tracking.

## For the reviewer and later steps

- Not confirmed by any page: a patch of `costType`; the nested patch of `runSchedule`; the HTTP status of the batch answer for LinkedIn campaigns; the body of the 400 for an ad in review. Fixtures and
  notes say so. Nothing here was tried against LinkedIn.
- A batch answer is read by its entries whatever its HTTP status is: a 4xx whose body has `results` or `errors` has `outcome: 'unknown'`, because an ad group beside the refused one may have the new end.
  A 4xx that names no ad group stays `not_applied`. An error for an ad group that was not asked for also prevents `ok`.
- The page of creatives writes `Status` with a capital in its batch sample; the page of errors writes `status` for LinkedIn campaigns. Only `status` is read, so the other spelling would be class `unknown`,
  never `ok`.
- `setEndDay` puts all ids in one address, so a campaign with about 400 ad groups or more (ids of nine digits) goes over the 4,000 bytes of a query and throws a `TypeError`.
- TADLS10 to TADLS13: with the type `AdsWire`, the optional operations are `… | undefined` for the compiler. A test takes `readFigures` and the like from its own file in `src`; the conformance and
  surface tests hold that `wire` has it.

Deviations:

- Small changes in files of earlier steps: `runSchedule` in `src/create.ts` is exported; `src/objects.ts` has `objectPath`, taken out of `getObject`, which uses it now with the same result.
- `test/accounts.test.ts` and `test/images.test.ts` import `listIdentities` and `startImageUpload` from their files in `src`, because of the final type. No assertion changed.
- `setEndDay` also throws for a `campaignId` that is no bare number. This and the reading of a batch are two lines in `docs/DECISIONS.md`.
- The step has about 1,360 changed lines, over the contract's guide of about 770: 23 fixtures (817 lines), 302 lines of tests, 146 lines in `changes.ts`.

Skipped: none. Nothing was sent to LinkedIn's API.
