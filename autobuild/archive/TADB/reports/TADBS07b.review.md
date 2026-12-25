# TADBS07b · Review

Two problems found and repaired. Neither made a refused change read as done.

## Found and changed

1. **Medium: ids of keywords and negative words that were made were thrown away when Microsoft leaves the
   list of errors out.** `createKeywords` and `addNegativeKeywords` used `changeResult`, the strict rule for
   changes that send no id back. An answer `{"KeywordIds": ["…", "…"]}` became one error of class `unknown`,
   although each keyword had its id. The research document says otherwise: "Values in JSON" (a member that is
   missing is the same as `null`, except after a change), "Open: answer of a change" (the operations of the
   strict rule are listed and these two are not; "for creates the id decides"), and `createdId` with the
   fixture `createCampaign/answer-errors-missing.json` does it that way.
   Now a missing list holds no error and the ids decide, item by item: no id and no error is still class
   `unknown`. A list that is there and cannot be read still puts the whole answer in error. `setStatus`,
   `setBudget`, `setEndDay` and `setBid` keep the strict rule.
   The builder's test "puts the whole answer in error without the list of errors" asserted the wrong rule. It
   is replaced by tests of the missing list (both operations) and of an unreadable one.
2. **Low: wrong `field`.** A negative word whose own error cannot be read named `PartialErrors`, a member that
   answer does not have. It now names `NestedPartialErrors`. `partialErrors` in `src/errors.ts` got an optional
   last argument for it; other callers are unchanged. With a test.

Changed files: `packages/ads-wire-microsoft/src/keywords.ts`, `packages/ads-wire-microsoft/src/errors.ts`,
`packages/ads-wire-microsoft/test/keywords.test.ts`, and one line in `docs/DECISIONS.md`.

## Seen and left

- When the campaign itself is refused (1100) and the list of ids does not have one place per word, the answer is
  `unreadable` with outcome `unknown`, not 1100. The brief settles this and the builder recorded it. It is the
  careful side; the live check will show what Microsoft sends.

## Checked without a finding

- **A refused change that reads as done:** the four changes go through `changeResult`; `{}`, an unreadable entry
  and an error at any `Index` are not done. `setEndDay` is `unknown` after any refused ad group.
- **An end day one day off:** the day goes as three whole numbers without a zone. Microsoft's `adgroup` page says
  the end is inclusive, in the time zone of the campaign, and that 2 January 2050 or later means no end.
- **A field nobody asked for:** only the ids and the changed field are sent, with `BudgetType` and the `Type` of
  an ad as the brief settles. The `campaign`, `adgroup` and `keyword` pages say that what is left out is not
  changed, for the fields used here; `IsPolitical` is the exception and is in the note.
- Addresses, parents and limits against the research document, refusals, the notes, and `Rule 14:` in the report.
- No fixture changed, so there was no row in `CORRECTIONS.md` to open. No copied file. No frozen contract file
  changed.

## Commands run after the repair

- `pnpm test packages/ads-wire-microsoft`: 19 files, 2095 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `node autobuild/checks/tadb-checks.mjs` with `tests keywords.test.ts:10 change.test.ts:22`, `fixtures` (all six
  operations), `changed`, `wire`, `scope`, `scope frozen`: all ok.
- **Not run:** the full `pnpm verify`, which the brief leaves to the builder and to TADBS14b. `src` was repaired
  here, so the builder's `Verify: exit 0` is from before these repairs.
