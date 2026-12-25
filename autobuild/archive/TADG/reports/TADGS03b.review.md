# Review of TADGS03b · Fixtures of errors and reading

No fixture had a wrong shape or a wrong expected answer. Two notes were corrected.

## Found

1. **Low, changed.** `packages/ads-wire-google/test/fixtures/errors/error-field-required.json`: the note said that the text is that of
   Google's page and also that it "is not Google's own". It is Google's, on the page and in the definition. Note corrected.
2. **Low, note changed, answer kept.** `packages/ads-wire-google/test/fixtures/errors/error-data-manager-conflict.json`: Google's page names
   `ABORTED` among the errors to retry. Correction C9 makes a 409 `conflict`, and section 6 wins, so the answer stays. The note now says it.
   The Google Ads page says the same of its 409 `ABORTED`. **For later steps:** code that retries only `transient` never repeats such a
   request. The step that writes `WIRE_NOTES` (TADGS15) should say that a `conflict` with code `ABORTED` may be sent again.

No behaviour changed, so no test was added.

## Checked

- Read every fixture (191 files); compared the expected answers by eye with Q41.605, Q41.607, Q41.610 to Q41.612, corrections C4, C6 and C9,
  the contract's comments, and the interfaces in the briefs TADGS04b, TADGS05 and TADGS06. They agree, also on an account without a
  name: TADGS05 asks for its id, although research section 3 calls it an empty name.
- With a throwaway script against the definition (`.tmp/tadg/ads.json`, downloaded earlier today): every member, type and enum value in
  the Google Ads answers and failures exists, and each selected field that is filled is in its `fieldMask`. Error texts are the
  definition's, but for the four invented ones (their notes say so) and `TOO_SHORT`, whose text is that of Google's error page.
- With a second one against Google's 11 field pages, fetched today: every field in a query is selectable, filterable or sortable where it is
  used so, and every other resource named in a query is attributed to the one in `FROM`.
- The five bodies of `errors/` marked confirmed: the 401, both violations and `SERVICE_DISABLED` against the saved pages, the minute
  limit in its `details` (request and project numbers are replaced by invented ones).
- The report's counts of files and its list of `confirmed: false` match the files. No fixture tool was changed. No frozen contract file
  changed, nothing was copied from elsewhere.

Not covered by a fixture, as the builder's report says: a full page of 500 rows, more than 25 interests, several clients of one manager. The
unit tests of TADGS05 and TADGS06 must prove them.

## Commands, after the changes

- `pnpm test packages/ads-wire-google`: 9 files, 734 tests passed. `pnpm exec biome check packages/ads-wire-google`: clean.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief asks.
