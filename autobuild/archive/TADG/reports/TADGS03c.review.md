# Review of TADGS03c · The fixtures of creating and changing

No serious problem. No request, amount or exclusion was wrong. Four small corrections.

## Found and changed

1. **Small, a wrong fact.** `createKeywords/answer.json` and `addNegativeKeywords/answer.json` are marked `confirmed: true` and showed Google accepting `roof repair!` and `free!`. Google's page on criteria (read 22 December 2026) lists `!` as refused with `KEYWORD_HAS_INVALID_CHARS`, and `answer-second-failed.json` beside them shows that refusal for the same input. The texts are now `roof repair near me` and `free`.
2. **Small, notes.** `createKeywords/build.json` and `addNegativeKeywords/build.json` keep the `!`, because the wire checks length and words only. Their notes now say that Google refuses it.
3. **Small.** `addNegativeKeywords/error.json` had a shortened text for `USER_PERMISSION_DENIED`. It now has the text of Google's definition, as the other fixtures do.
4. **Small.** The TADGS03c line in `docs/DECISIONS.md` said that every change goes to `googleAds:mutate`. That is true of `setStatus`, `setBudget`, `setEndDay` and `setBid` only; it now says so.

These are data corrections in fixtures, so no new test was added; `fixtures.test.ts` reads the files.

Changed files:
- `packages/ads-wire-google/test/fixtures/createKeywords/answer.json`
- `packages/ads-wire-google/test/fixtures/createKeywords/build.json`
- `packages/ads-wire-google/test/fixtures/addNegativeKeywords/answer.json`
- `packages/ads-wire-google/test/fixtures/addNegativeKeywords/build.json`
- `packages/ads-wire-google/test/fixtures/addNegativeKeywords/error.json`
- `docs/DECISIONS.md`

No frozen contract file was changed by the step or by this review. No file was copied from elsewhere.

## Checked

- **Amounts.** Every `amountMicros`, target and click limit in `createCampaign`, `setBudget` and `setBid`, worked out by hand for 0, 2 and 3 decimals. All right.
- **Created campaigns.** Each is `PAUSED`, has a start and an end, its own budget with `explicitlyShared: false`, the political declaration, `PRESENCE` twice and no `paymentMode`. The automatic settings are switched off as OP4 says (Demand Gen on the ad). Demand Gen sends `upgradedTargeting: false`, and its ad groups `optimizedTargetingEnabled: false`.
- **Limits.** Age, gender, places, languages and excluded words against each input, with their order. Unknown age and gender are excluded as Q41.613 and C7 say.
- **Google's definition (v26, downloaded again).** A throwaway script checked the request bodies and the bodies of answers with status 200 of all 212 files for names, types and enum values. Its only remark was that the definition calls `Asset.imageAsset` output only; Google's own samples send it, so it stays. The error messages in the answer bodies equal the definition's, except number 3 above.
- **Errors.** A throwaway test compared the errors that are not refusals with what `src/errors.ts` reads from the bodies. For errors out of a partial failure it left out `outcome`, which I compared by eye with the empty entries.
- **Google's pages.** All 34 addresses were downloaded. I compared the passages that matter, not whole pages: asset automation, field masks, bid strategies, targeting criteria, demographic exclusions, asset requirements, order and temporary ids, `updateMask` and `remove`, lead forms on Demand Gen, Demand Gen budget minimum, language numbers.
- **Phone numbers.** `libphonenumber-js` gives `US` and `CA` for the two numbers, so TADGS08 can build these fixtures.
- **The deviations of the report** (national phone number, 9:16 in an asset group, the form alone without `partialFailure`) agree with Google's pages, the research document or the brief of TADGS09.

## For the next steps

- The report's list of differences between fixtures and the briefs of TADGS07 to TADGS09 is right. The open one is a Demand Gen plan with interests: TADGS07 accepts the campaign and TADGS08 refuses the ad group, which leaves a paused campaign without ad groups. No money is spent.
- TADGS07: Google allows 255 bytes for a budget's name and 256 characters for a campaign's. The budget takes the campaign's name, so a long name with accents can be refused. Google then refuses the whole request.

## Commands

- `pnpm test packages/ads-wire-google`: 18 files, 1288 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, as the brief tells the reviewer; the builder's log ends with `exit 0 in 1428 s`.
