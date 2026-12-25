STATUS: DONE

# TADGS10 · Changes and keywords

## Done when

1. **The six folders of fixtures pass.** `pnpm test packages/ads-wire-google` → `Test Files 24 passed (24)`, `Tests 2173 passed (2173)`. Every file of
   `setStatus`, `setBudget`, `setEndDay`, `setBid`, `createKeywords` and `addNegativeKeywords` runs: `build*` through `expectRequest`, `answer*` and `error*`
   through `parse` with `toEqual`, and each request through `unknownNames` (empty).
2. **Generated keyword lists (seeded, 300 cases) put every id and error on its own input.** Same command, `test/keywords.test.ts`, "300 generated lists", once
   for each of the two operations. The lists mix good, bad, failing and lost texts (no result and no error); every tenth has bad texts only. The number of the
   input stands in Google's id and message, so a shifted one is seen. For excluded keywords the contract has no id, so there the errors are compared.
3. **`accountOf` names the account for each request, and `updateMask` names exactly the members sent.** Same command. `accountOf` runs on every request the
   fixture and generated tests build. "names in each mask exactly the members sent" compares the mask with the members of `update` for every change fixture.
   The one exception is a bid without an amount: its mask names one field that is not sent, which clears it, as the fixtures have it.
4. **`pnpm verify` ran to its end.** One run. No code, test or document changed after it; only this report was written.

Verify: exit 0 in 1545 s

- That run: `Test Files 1426 passed | 26 skipped (1452)`, `Tests 52914 passed | 46 skipped (52960)`. This step's tests skip nothing.
- The time is over the 1,000 to 1,400 s the brief calls normal. No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before, passed (9 tests).

Further check: I broke the code on purpose in twelve places, one at a time, and put each back. Eleven made tests fail. The twelfth (leaving out the check for
budget part `0`) did not, because `resource()` throws a `TypeError` for `0` as well; the check only gives the clearer message.

## What was built

- `src/change.ts`: `setStatus`, `setBudget`, `setEndDay`, `setBid`. `src/keywords.ts`: `createKeywords`, `addNegativeKeywords`. Tests: `test/change.test.ts`, `test/keywords.test.ts`.
- Not exported from `src/index.ts`; that is TADGS15a.
- Used from the package: `operation`, `failureOf` and `madeIn` of `src/create/links.ts`, `bidOf`, `checkBid`, `accepted`, `isKeyword`, `failuresOf`.
- Existing code (rule 14): nothing generic was needed, so no package was searched, opened or added. No page of Google was opened; the research document and the fixtures were enough.

Deviations:

- None from the interfaces. Choices the brief leaves open, each a line in `docs/DECISIONS.md`:
  - When `results` has not one entry for each sent text, no result is trusted and texts without an own error are class `unknown`.
  - An error without an index belongs to the texts without a result. When every text has a result or an own error, the whole answer is class `unknown`.
  - A text with both an error and a result gets the error, with outcome `unknown`.
  - When no text was sent, every text is listed with `keyword_not_valid` also after an error status.
  - `addNegativeKeywords` on a campaign of kind `O` is sent and left to Google.
- `createCampaign` already has the check of the daily amount, and `links.ts` the choice between several errors, but neither is exported and those files are not
  owned here. Both are one line and stand again in the new files.

Fixture corrections: none.

Known limit, not changed (`src/account-of.ts` is not owned here): a keyword that itself reads like `customers/5` makes `accountOf` throw, so the server would not send that
list. Nothing wrong is sent, but one such text holds up the others. Excluded words in `createCampaign` pass through the same check.

For `WIRE_NOTES`:

- `setBudget`: a budget that several campaigns share changes for all of them. The id does not say so: the caller must look at `sharedBudgetId` before it calls.
- `setBudget`: that Google accepts the second operation when the campaign has this budget already is not confirmed (OP3). If it refuses, nothing has changed and
  the answer is an error with `not_applied`. If a live check shows a refusal, only the first operation is to be sent.
- `setBudget`: when a person had given the campaign another budget, Google ignores what was spent on that one: 10 spent and then a budget of 11 can cost 21 that day.
- `setBid`: no amount clears the old one. `max_clicks` without `maxClickMinor` removes an old most for one click, and a change of strategy leaves the old strategy's limit
  behind. A caller that wants to keep a limit must send it again. Not confirmed: the mask without a value for `targetSpend`, and `max_conversions` on Demand Gen.
- `setStatus`: removing is final, and a campaign's budget stays. The ad of an asset group is the asset group. The last asset group of a campaign cannot be
  removed (C5): add another active one first, or pause or remove the campaign. Whether the last one can be paused is not confirmed.
- `createKeywords`: what Google answers for a keyword that is there already is not confirmed. The `field` of an error counts the sent texts, not the input.
- `addNegativeKeywords`: always phrase match; refused on Demand Gen (OP19).

Skipped: none. The brief allows no live call, so the points above marked "not confirmed" stay open for the live check.
