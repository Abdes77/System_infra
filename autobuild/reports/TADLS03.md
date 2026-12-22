STATUS: DONE

# TADLS03 · Fixture format, harness, accounts and structure

Verify: exit 0 in 1156 s (1412 test files, 50600 tests)

This is the second full run. The first ended with exit 1 after 1208 s: six tests failed in two files this track does
not touch, `packages/server/test/inbox/ai/kpi.test.ts` (KINB9 p95 8302 ms, target 8000 ms) and
`packages/server/test/inbox/ai/reply.test.ts` (five tests over vitest's 5 s limit). Run alone, both files passed (39 of
39, KINB9 p95 6452 ms). I read that as load on this container; the cause was not looked into further. No code, test or
limit was changed between the two runs.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures listAccounts getAccount listObjects getObject findByMarker`:
  `tadl fixtures ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts`: `KAD14 0 of 28`, `116 tests passed`, `tadl tests ok`
  (71 of the 116 are in `conformance.test.ts`). `wire` has no operation yet, so 0 is the right number: the fixtures'
  form and the rules for requests are checked now; `build` and `parse` are compared only for the test's toy operations.
- `Not confirmed:` below.
- `node autobuild/steps/tadl-checks.mjs scope`: `tadl scope ok`; `contract`: `tadl contract ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (0.9 s, 3.6 s, 70.8 s)
- `node autobuild/steps/tadl-checks.mjs save TADLS03`: `tadl save ok`, the line at the top.

Not confirmed:

- `listObjects/error-quota.json`: the text of a 429 that names a day limit. The page `rate-limits` says day limits exist
  and end at midnight UTC; no page shows such an answer.
- `getObject/error.json`: the text of an error with `BILLING_HOLD`, and that it comes as a 403. The word is a serving
  status on the page of accounts; no page shows an error that names it.

Three fixtures are `confirmed: true` for status and body form while their `note` says where the text comes from:
`getAccount/error.json` and `getObject/answer-not-found.json` ("Not Found." is shown for a missing entry in the batch get
of LinkedIn campaigns), `findByMarker/error.json` (the page's name of status 500).

Pages opened: (all with `?view=li-lms-2026-11`, 22 December 2026, each answered 200) `create-and-manage-accounts`,
`create-and-manage-campaign-groups`, `create-and-manage-campaigns`, `create-and-manage-creatives`,
`shared/api-guide/concepts/error-handling`, `shared/api-guide/concepts/rate-limits`.

## What later steps need to know

- `test/fixtures.ts`: `fixtureFile('listObjects', 'build-ad')` gives one file, `buildFixture<I>(file)` gives
  `{ ctx, input, request }`, `answerFixture<I, O>(file)` gives `{ ctx, input, response, expected }`; also
  `fixtureFiles(operation)`, `fixtureFolders()`, `BASE_CONTEXT`. A JSON request body arrives as text, bytes as `Uint8Array`.
- Addresses and header names are compared exactly. Order of the query in `findByMarker`:
  `…&pageSize=100&sortOrder=DESCENDING&pageToken=…`, the order of LinkedIn's own sample.
- `reviewReasons` of a campaign or ad group are its `servingStatuses` as they come. No fixture settles `RUNNABLE`
  (Q41.1012 says "hold reasons", so it should be left out): the one object that has it is filtered out by its marker.
- The harness also refuses: unknown members of a fixture; an `answer` or `error` whose `body` holds a fraction or an
  unsafe integer (use `bodyText`); a request body with an unsafe integer; response header names not in lower case.
- An operation with no fixture, or lacking a kind, is a table row and not a failure; TADLS14 makes it strict.

Fixtures first: (no operation has code in `src`)

```
ef7e82545d1f7a9a839c94d020da243681cd2234d2e3c83af27c433067cdaf2e  packages/ads-wire-linkedin/test/fixtures/findByMarker/answer-no-match.json
fa015c68373fa4d827f32e1e053c063db45556eebfe2bf4443ff73c1a3874962  packages/ads-wire-linkedin/test/fixtures/findByMarker/answer.json
eab77b13e31f42262be7c0226642a25ed444734933e2e95104306c71903bd67b  packages/ads-wire-linkedin/test/fixtures/findByMarker/build.json
139a454a4cff5de68b99a818470419277f3b3f088d4c4421e5a860c8c6ba5f72  packages/ads-wire-linkedin/test/fixtures/findByMarker/error.json
d14de0e4253c0b47af1c31b648990f2c7537bd801572d8c16a8a03bc86e72ad3  packages/ads-wire-linkedin/test/fixtures/getAccount/answer.json
8160aa9f059733d85a55d3943586e8d114d099a85018015f061d60b4fd7c7220  packages/ads-wire-linkedin/test/fixtures/getAccount/build.json
c629433f8dc4d2b8592181a92c99bcc2ffc49482ed45e14cb34db6065117414e  packages/ads-wire-linkedin/test/fixtures/getAccount/error.json
e3e9cb5fd596df70c5472b6e80f0997158ea503edc62327561c135d936e6af34  packages/ads-wire-linkedin/test/fixtures/getObject/answer-not-found.json
f97748c6b7d4b2905802658775e45f9e57b1c3520fe47809a8305a5fd5db8374  packages/ads-wire-linkedin/test/fixtures/getObject/answer.json
1e03ec860b3d1775c93b6287a62667ec9c27e98361bc84d2eb21b96c55a54787  packages/ads-wire-linkedin/test/fixtures/getObject/build.json
06859c27cba64e09f9d790a9dfcec7f09da92d012f23bf7683a7ed21fb97e5d6  packages/ads-wire-linkedin/test/fixtures/getObject/error.json
024834361f75548fea36795625954995ee0887391fcbe4ba2208affc00d06e45  packages/ads-wire-linkedin/test/fixtures/listAccounts/answer.json
3a4f3483b6876e00b46785ab86be9a6a18e13b4ed74794203d3b90e0e5a4c481  packages/ads-wire-linkedin/test/fixtures/listAccounts/build.json
6cebd63f18cf03cdf1287ea1612136f1e715324a14a4169ca5253c48d672c194  packages/ads-wire-linkedin/test/fixtures/listAccounts/error.json
c1addecc7fad11210ab790e6cd99299da2797d579a57fecd725ec3c863f92b0e  packages/ads-wire-linkedin/test/fixtures/listObjects/answer-ad-group.json
521401635c2e633c23bd5a4e8ab6fc979b6059f964f1b33e3134f3f0ff77ef3c  packages/ads-wire-linkedin/test/fixtures/listObjects/answer-ad.json
5414f5c4488a4c40d035d3ebc3545c87a53013fbbf4c059c41b155c117c465de  packages/ads-wire-linkedin/test/fixtures/listObjects/answer-campaign.json
65053a49277ab794b88742f703cf27bdf580488a9756da341cb76da02cb05c44  packages/ads-wire-linkedin/test/fixtures/listObjects/build-ad-group.json
e606694940859deed303e33064b636751d2cc84245889bc57f2baae01d1e9fd7  packages/ads-wire-linkedin/test/fixtures/listObjects/build-ad.json
7969977396b4bfee14013c0cd974d762ce194e5c3fbfe478cb5b8154fe3bc50f  packages/ads-wire-linkedin/test/fixtures/listObjects/build-campaign.json
f049cfa0c952f24cdb90a6775635af8a5b0a544a4c949226b6ebc4f25f1319de  packages/ads-wire-linkedin/test/fixtures/listObjects/error-quota.json
c2987e0e70b2c17a24f20f8d1732bd2f3d2cb61cf507495287ec9eb3e85ec3c6  packages/ads-wire-linkedin/test/fixtures/listObjects/error-rate.json
```

Deviations:

- Size: 1,187 lines against the contract's "about 770". The 22 files the brief lists take 692 lines after `biome`, the
  test 391, the reader 95, the context 9. Cutting further would have meant dropping named cases or examples.
- No line in `docs/DECISIONS.md` (rule 1): the brief freezes everything outside the package. The choices are listed above.
- Rule 14: no search; TADLS01 made the track's one search, and nothing here is a generic piece.

Skipped: nothing. This step has no live check; no request went to LinkedIn's API.
