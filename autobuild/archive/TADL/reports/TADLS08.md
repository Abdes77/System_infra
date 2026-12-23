STATUS: DONE

# TADLS08 · Ads and images

Verify: exit 0 in 1625 s (1425 test files, 51413 tests)

Fable owed: TADLS08: second look at the upload address check (the token leaves only to LinkedIn) and createAd

This is attempt 2. Attempt 1 built the step and made the full run above, but ended without this report. Attempt 2 read all of its code, tests and fixtures, changed none
of them, compared the fixtures with the vendor's pages again and repeated every check below except the full run. The SHA-256 of every file in
`autobuild/reports/TADLS08.verify.json` equals that of the file on disk, so the full run covers the code as it is.

Fixtures first: the order below is from the file system's creation times (22 December 2026, UTC); attempt 1 left no list of its own, so the sums were taken in attempt 2.

- 07:15:37: nine of the ten fixtures. 07:16:24: the first file in `src` (`ads.ts`; also the additions to `ids.ts`, `request.ts`, `notes.ts`). 07:17:41: `images.ts`.
- The tenth, `uploadImage/error.json`, has the creation time 07:16:24.597, 5 ms before `ads.ts` and 77 s before `images.ts`, the file it tests. So it was written, or written again, in the
  same go as `ads.ts`. Whether an earlier version existed cannot be seen any more.

```
bb26f88e1719f2e47c35edee4a205f875c0f09be11af89240f9707afbe653080  packages/ads-wire-linkedin/test/fixtures/createAd/answer.json
85e1dc6a61f7b26d9f770fc8d372262eb5a88dd31289faa5cf6b102ac76ce239  packages/ads-wire-linkedin/test/fixtures/createAd/build-leads.json
44320cd0e9528c83d15e447bd8553ffe1603710260f8fdc7e58be6187950589c  packages/ads-wire-linkedin/test/fixtures/createAd/build.json
6b1a7f557665943d533e3bc5fc2fd071e212ee8692107d14671db4b0c7256fad  packages/ads-wire-linkedin/test/fixtures/createAd/error.json
4db7a05eac9f98806b00306875d9994565e8c03d8317433837b8669368115b6d  packages/ads-wire-linkedin/test/fixtures/startImageUpload/answer.json
cabe849021f9e2c0407fbe43af6d775d754869443caa40c399f1650ebbe4b8dd  packages/ads-wire-linkedin/test/fixtures/startImageUpload/build.json
738f1340b7adbea604c1bb940fa83bf1334a5c02fff42e10b1e42ca74a5ec6bf  packages/ads-wire-linkedin/test/fixtures/startImageUpload/error.json
ebbf2eda0e38b3b51df47fe26638b9f8365c5234a54676436fd695dedf9f2e7b  packages/ads-wire-linkedin/test/fixtures/uploadImage/answer.json
5434bfcd11fb84f4ad951ae0385b5731940a35f9cca22459b4112a4de2cbcb3b  packages/ads-wire-linkedin/test/fixtures/uploadImage/build.json
9df4615ca81cb547127d2074efdce981e1cda1cc660ece85c7421294c31b57b8  packages/ads-wire-linkedin/test/fixtures/uploadImage/error.json
```

Fixtures changed: none in attempt 2. For attempt 1 see `uploadImage/error.json` above; its proof is the page's table of errors: 415, `UNSUPPORTED_MEDIA_TYPE`, "The uploaded file
format is not supported."

Rule 14: no new search (contract, section 2: the track's one search was TADLS01). Nothing copied, no package added.

## Done when

Run in attempt 2:

- `node autobuild/steps/tadl-checks.mjs fixtures createAd startImageUpload uploadImage`: `tadl fixtures ok`; `notes createAd startImageUpload uploadImage`: `tadl notes ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts ads.test.ts images.test.ts`: `KAD14 12 of 28`, `929 tests passed`, `tadl tests ok`
- The table `HOSTILE` in `test/images.test.ts` has more than the 25 hostile addresses asked for (a test holds that number and that no row is there twice). It has every kind the
  brief names. Each row must throw in `uploadImage` and be class `unknown` in `startImageUpload`. A second test puts 139 signs at every place of a right address and
  fails if an accepted one leaves LinkedIn's host or folder.
- `scope`: `tadl scope ok`; `contract`: `tadl contract ok`; the lines `Fixtures first:` and `Fable owed:` are above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0

Run in attempt 1, not repeated because no file it covers has changed:

- `node autobuild/steps/tadl-checks.mjs save TADLS08`: the `Verify:` line above, then `tadl save ok`; 0 failed tests, 46 skipped tests and 26 skipped files in the whole repository

Pages opened: (in attempt 2, 22 December 2026, `?view=li-lms-2026-11`) create-and-manage-creatives, images-api, vector-asset-api, image-ads-integrations,
event-ads-integrations, posts-api. Method, address, field names, label words and success status agree with the fixtures.

## For the reviewer and later steps

- Unconfirmed, and so in the notes: `distribution` and `leadgenCallToAction` in `createInline`; `Content-Type` of an image upload; that the path of the upload address holds the
  image's id. A caller uses the id that `startImageUpload` gave.
- **The call of `uploadImage` must not follow a redirect**, or the token could leave LinkedIn although the address was checked. The wire cannot enforce that; `WIRE_NOTES.uploadImage` says it
  and a test holds the sentence. The code that sends the requests is outside this track and was not checked here.
- TADLS09 to TADLS13: `identityUrn(ctx)` in `src/ids.ts` gives the page's URN and throws without a page.

Deviations:

- The upload address is stricter than the brief: any `%` in its path is refused, not only an encoded slash, and so is a segment of dots. An encoded sign in the query is allowed.
- `createAd` also throws for a landing page with white space, a backslash or a control character, and `uploadImage` for a `mime` other than the contract's two. All in two lines of
  `docs/DECISIONS.md`.
- Small additions to files of earlier steps: `onlyFeed` in `src/create.ts` is exported (that file is not in the brief's list), `MAX_BODY` and `BEARER` in `src/request.ts` are exported
  constants, `identityUrn` and the kind `adForm` in `src/ids.ts`.
- The step has about 1,200 changed lines, over the contract's guide of about 770: ten fixtures that each repeat a whole input, and the tables of refused inputs.

Skipped: none. Nothing was sent to LinkedIn's API.
