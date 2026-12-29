# TIMPVNS02b · Review

Two small places where the fake was kinder than the vendor's schema; both fixed. No fault found in `notion-cells.ts`.

## Found and fixed

1. **Medium: `cutAtHundred` did not cut a rollup's array.** The vendor's schema has `maxItems: 100` there too (`arrayPartialRollupValueResponse` in /openapi.json), and `notion-cells.ts` calls an array of 100 a gap, but the fake gave a longer array whole, so a test could never show that cut. The row now ends at 100 by the same option; the property endpoint still pages all items. The brief names only texts, options and files, so the wider reading has a line in docs/DECISIONS.md. Test: `cut at 100`, extended with a rollup of 130.
2. **Low: `retype` made schema members without what the vendor requires.** `status` lacked `default_option`, `unique_id` lacked `prefix`, `formula` lacked `expression`. All three are given now. Test: new describe `a changed type` (3 tests).

## Seen and left

- One text piece of the default table `Berth log` (`LONG_NOTE`) has 2,052 characters; the schema allows 2,000 in `text.content`. The brief freezes the default tables, and the piece is harder for a reader than the vendor is, not kinder.
- A test table that gives a short `config` for a relation or rollup is passed through as it is, as the builder's report says.

## Checked

- **Vendor pages**, read again (documentation only): pagination, retrieve-database, page-property-values, property-item-object, retrieve-a-page-property, property-object, request-limits, status-codes and /openapi.json in the parts that matter; retrieve-a-data-source and query-a-data-source by search for the points of the brief.
- **Shapes:** answers of the fake (default tables with the options off and with `shortPages`, `untitled`, `cutAtHundred`, `partialResults` on; the empty form of 24 property types in a row and on the property endpoint; seven changed types; 400, 429, 503, 529) held against the OpenAPI schemas with a throwaway script outside the repository. After the fixes the one real difference left is the long text piece above. `users/me` was also reported, but only because the script had loosened `additionalProperties`.
- **Currencies:** the format list of property-object, "Number", equals the list in the test; the formats without a code are the ones the vendor does not pin to one currency.
- **Code read:** the short-page cursors, the hidden rollups, the id encodings, the counting of `limited`, and in `notion-cells.ts` the gaps, `fill`, the addresses and the fields that take no list.
- **Existing tests:** the three the builder changed each stood on a piece without members the vendor requires. None was weakened.
- No copied file, no new dependency, no secret, no frozen contract file changed.

## Commands, after the fixes

- `pnpm exec vitest run packages/server/test/intake`: 49 files, 2435 tests passed.
- `tsc --noEmit` on the fake and its test, and on `notion-cells.test.ts`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: all ok.
- No full `pnpm verify`: the brief excludes it for this step.
