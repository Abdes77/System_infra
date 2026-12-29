# Review of TIMPKS09C

No changes needed.

Review sample: `fresh-en-03`, `fresh-en-04`, `fresh-en-06`, `fresh-sv-02`, `fresh-sv-04`, `fresh-sv-05`, `fresh-mx-02`, `fresh-mx-04`, `fresh-mx-06` (the four ambiguous ones among them). Type, kinds and fields worked out from the print without `--answers`, then compared: no difference in type or field, and none in kind.

- The sample was not fully blind: the builder's report, which I read first, names the type of the four ambiguous tables and five debatable columns.
- Where kind hangs on the number of different values, 8 printed rows do not settle it. I settled those columns with a count over all rows.

## What was checked

- **All 21 tables, all rows.** A throwaway script that uses no detection code listed filled and distinct cells for each column. I read that list against design 14.3: a `choice` has at most a fifth distinct, an `identifier` is all distinct without a space, day and month order can be told or `dateAlternatives` is given, `1,234` alone has no format. No expectation contradicts it.
- **The other 12 tables** were read with their answers. No type or field I would change.
- **Points the builder left open**, settled against "Expectations" of TIMPKS02, all as the builder has them: `vat_no` beside `registration_no` none; `Phone` in `fresh-en-04` is `text` with the field `phone` (2 of 13 cells are words); `Job` is the name of the sale; `Email_2` and `TOTAL_2` none; the columns of a contact person or an employer none.
- **Notation** (zero-padded codes, whole kronor with spaces, VAT numbers, second addresses, contact persons) agrees with the earlier tables that are not held out.
- **Difficulty.** Columns with a field: 54, 55 and 57 % (english, swedish, mixed), against 60, 58 and 61 % in the earlier open tables. Tables of the Swedish and mixed groups are about two columns wider. 105 of 227 headers also occur in the earlier tables, mostly plain ones such as `Email` and `Namn`; no row is repeated. Neither a trap nor a gift.
- **`fresh.test.ts`**: the six titles assert what the brief lists, nothing skipped, only `assertTable` imported from the package.
- **Scope**: no existing file of packages/intake changed, no frozen contract file changed, nothing copied, no secret.

## Remarks, not changed

- Minor: some cells do not fit each other. `Bransch` in `fresh-sv-04` is random beside the firm names (a concrete firm under `Detaljhandel`), and one row of `fresh-mx-04` has a Swedish postcode with `Danmark`. No type, kind or field depends on it.
- For TIMPKS09D: by the fourth decision line, cells the design leaves open (numbers with few different values, amounts with a unit) were avoided. A figure for kinds on this set says nothing about such cells.
- That the tables were made without sight of the code or a figure is the builder's statement; a review cannot prove it. The builder names what was seen beyond the list, the scorer's limits among it.

## Read by the reviewer beyond the list

- My cut of TIMPKS02.md was too wide: I also saw the scorer's interface and its limits.
- The open earlier tables, through a filter, for the notation check. The script loaded `HELD_OUT` only to leave those tables out and to count repeated headers and rows; it printed none of them.
- `pnpm test packages/intake/` printed `KIMP2a 100 %` for the earlier tables, after the comparison.
- Not opened: packages/intake/src, the dictionaries, the held-out files, the other tests. No detection, matching or proposal was run on a fresh table.

## Checks run

All 10 checks of this step exit 0: typecheck (from cache), lint, check, `pnpm test packages/intake/` (18 files, 1783 tests), the six titles, files, totals, no use of the measured code, the two on the report. The full `pnpm verify` was not run, as the brief says; its `exit 0` is the builder's.
