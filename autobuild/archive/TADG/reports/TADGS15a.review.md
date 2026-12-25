# TADGS15a · Review

Three things found and repaired, none of them in code that builds a request or reads an answer. No frozen contract file changed, no fixture changed, nothing copied.

## Found and repaired

1. **Medium: the note of `readFigures` gave one day too many.** It said "at most 31 days at once". Google's text for `queryError.DATE_RANGE_TOO_WIDE` is "a range smaller than 31 days", and the research
   document (section 7) and the fixture `readFigures/error-too-wide.json` say "fewer than 31". A caller that followed the note could get exactly this error. `src/notes.ts` now says "fewer than 31 days".
   New test in `test/conformance.test.ts`: the number in the note is the one in Google's error text.
2. **Low: the note of `sendResults` left out one cause of a `TypeError` for the whole request.** An `at` that is no instant makes `build` throw, like an empty `key`. A caller that relied on the list would have
   lost the whole request to one such result. Added, and `valueMinor` is now named. New test: each of `key`, `kind`, `at`, `valueMinor` broken makes `build` throw, and each stands in that sentence.
3. **Medium: the conformance test let a reading operation give anything for a broken answer with status 200.** So a reader that took a broken `results` for an empty list (no spending, no leads) passed.
   Now a value is allowed only for the answer that has no rows at all, because Google leaves an empty list out. `sendResults`, `createKeywords` and `addNegativeKeywords` must also give one entry for each entry
   of the input. The case "deep lists" now has `resourceNames` too. The code already held all of this.

## Broken on purpose, each undone

- A note renamed: 2 tests fail.
- Another account in the names of `change.ts`: 9 fail.
- `parse` that throws: 35 fail.
- `listConversions` that takes a broken `results` for an empty list: 1 fails. The changed check of point 3 is the one that catches it.
- The comparison of counts in `keywords.ts` taken out: the conformance test does not notice. I did not run the other tests of the package against this one.

## Checked, no change needed

- The repairs in the other files of the package, line by line: `clientsIn`, `risen`, `lastIdOf`, `nextPageToken`, `madeIn`, `dailyMicros`, `decidingOf`, `idOfCampaign`, the shared refusals. Order of checks and results are the same as before.
- `failureOf`: a resource name that is no text is no success, and the outcome stays `unknown`.
- `src/index.ts`: four values, no cast, the constants of the brief; `src/wire.ts` unchanged.
- The notes against sections 3, 5, 6 and 7 of the research document, against the code, and against what the earlier reports ask for.
- Exports used only in their own file and by tests are those the builder's report lists, and `CreateAssetGroupInput` and `LinkCampaignAssetsInput` are types of the public operations.

## Left open

- **For TADGS15b (low, found by the builder, not repaired):** `linkCampaignAssets` and the links of `createAd` do not compare the account in the name of a link in Google's answer. The brief of TADGS15b has
  "ids of another account in an answer" under "Answers", so I left it there.
- **For TADS:** the line in the builder's report "Ask for figures of at most 31 days at once" is wrong in the same way as point 1: fewer than 31.

## Commands run after the last change

- `pnpm test packages/ads-wire-google --reporter=default`: `Test Files 33 passed (33)`, `Tests 2950 passed (2950)`, `fixtures: 590 used, 590 on disk`, `KAD14 33 of 33 operations (100 %)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says. The builder's `Verify: exit 0 in 1608 s` is from before these changes; the next builder's run covers them.
