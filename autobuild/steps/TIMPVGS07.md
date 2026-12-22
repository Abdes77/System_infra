# TIMPVGS07 · The source `google_sheets`

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.

When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/google-verify-TIMPVGS07.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, this step's tests in it. If only tests outside the track fail, by time or load, run
`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `taskset -c 0-2 pnpm verify` (one CPU stays free), and name both runs. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Rerun only what your own change touches. No change: no run. A change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

Each tab of the sheets a person links is read as a table of text cells, whole or not at all: a sheet that changed
meanwhile is said, never guessed. TIMPV1's kit proves it (KIMP20 to KIMP22).

## Read

- autobuild/SPEC.md Q40.247 to Q40.251; docs/design/part-40-sources-review.md section 1 (V1, V2, V3, V8, V9, V11)
- packages/server/src/intake/sources/define.ts, answer.ts, google-sheets-cells.ts (step TIMPVGS06), and run.ts lines 200 to 230 (codes) and 742 to 880 (sizes, pages)
- connectors/types/google.ts (the operations); fakes/google-sheets.ts
- kit.ts lines 78 to 250, and of 1343 to 2100 only the case that fails

## Owns

- packages/server/src/intake/sources/google_sheets.ts (new); its import line in index.ts under the comment for tracks
- packages/server/test/intake/sources/google-sheets.test.ts (new); `- TIMPVGS07:` lines in docs/DECISIONS.md
- repairs in google-sheets-cells.ts, connectors/types/google.ts (`Connector changes:`) and the fake (`Fake changes:`), each with a test and a line in the report

## Do not change

TIMPV1's files (kit, cases, runner, cells). If a case cannot hold for Sheets, stop at it and say so in the report.

## Interfaces

Key `google_sheets`, kind `sheet`, param `spreadsheets` (`labelKey` `connectors:google_sheets.params.spreadsheets`, required, max 20), operations `import_spreadsheet`, `import_heads`,
`import_page`. Pace: two calls a page, 6,000 ms each, `minIntervalMs` 1,000 (60 a minute), `pageSize` 1,000. No `waitMs`: Google sends no header about what is
left. `account`: `{ id: null, label: null }` without a call.

**Objects.** Links by `readLink`, no request for a bad one; the same id twice counts once; more than 20 is `refused`. Paged; the cursor is JSON `{ i, t, good, last }`: link,
first tab, links that worked, last failure code. One page is one spreadsheet, at most 20 tabs and fewer when their encoded ranges pass 6,000 characters (at least one):
`import_spreadsheet`, then `import_heads` with, for each tab, `to` = min(20, the tab's rows) and `columns` = min(500, the tab's columns); a tab with 0 rows or 0 columns is `tab_not_a_table` and is not asked. Object: key `<id>:<sheetId>`, label `<title> – <tab>`, `idField` `row_number`, `count`
null, `changes` `full`. Hidden tabs count. Left out with a notice: `tab_not_a_table` (type other than `GRID`, or no rows), `tab_without_header` (nothing in its first 20
rows). If `import_heads` is `too_large`, its tabs are all given, with the notice `tabs_not_checked`. One bad link does not end the list: a malformed one is `link_not_valid`;
404 `sheet_not_found`, 403 `sheet_not_allowed`, 400 of `import_spreadsheet` `not_a_google_sheet` (an Excel file that only lies in Drive); a 400 of `import_heads` is returned as it is (`refused`), never `not_a_google_sheet`. Other codes are returned as they are. If no link worked,
the answer is the last failure (malformed and 400: `refused`). So that a person can tell which link: each of these notices names in `object` the id, `<id>:<sheetId>` for a
tab, and `link_<place in the list, from 1>` for a malformed one, one notice each.

**Which tab.** `fields` and `read` take only a key `^<id>:\d{1,10}$` whose id is among the links given; else `not_found` without a request. A tab that is gone is `not_found`,
on a later page `cursor_expired`. Columns asked: the tab's, at most 500.

**Header.** It is in rows 1 to 20 (`headerOf`); none is `not_found`. `fields` and the first page look for it the same way: ask `k` rows from row `a` (first 1, never beyond the tab's rows). A sure
header ends the search. Else go on at `a + k`, up to row 20, keeping the first row with one filled cell; after row 20 that one is the header. So the cursor of a search is
`{ v: 1, a, k, o }`, `o` the row kept or null; each page of it is `import_spreadsheet` and `import_page` with one range.
**Fields.** `k` is min(220, max(20, floor(20,000 / columns))). `too_large` is answered with no items and a cursor for the next smaller of 220, 50, 20, 5, 1 rows at the same `a`; only at 1 is it
`too_large`. The fields are `sheetFields(header, the rows below it that were read)`. Notice `columns_not_looked_at`, the tab's columns less 500, if it has more.
**First page.** `k` is max(1, floor(20 × `size` / 1,000)), so the runner's halving after `too_large` works. The rows below the header in the same answer are its rows; a kept
row `o` gives a page without rows and the cursor to `o + 1`. Notice `rows_above_header` with the filled rows above it.
**Later pages** are one call with three blocks: the header row, the last filled row handed on (the header if none), and the rows `n` to min(`n` + s - 1, `r`), where s is
max(1, floor(min(1,000, 20,000 / columns) × `size` / 1,000)). A range beyond `r` is never asked.
The cursor is JSON `{ v: 1, t, h, n, l, w, k, r, c, z }`: tab title, header row, next row, last filled row, hash of that row, hash of the header, `rowCount`, columns
asked, time zone. **Both hashes cover the saved columns only** (the keys of `q.fields`), short rows padded with null first: the first 32 hex digits of SHA-256 over the JSON of
`v`, `e` and `t` of the cells (not `f`). Check every member and its range (`h` <= `l` < `n` <= `r`); anything else is `cursor_expired` without a request.
- The first page compares the saved columns with the header: each text equals the saved label, or is empty where the label is `column_<n>`; else `cursor_expired`. Never the number of
  columns: `fields` saw 220 rows and this page 20. A header right of the saved columns is new: notice `columns_added`, and the read goes on without it.
- `cursor_expired` on a later page: the header or the last row has another hash, `rowCount` is below `r`, another tab id (renamed, and another took the name), or Google answers
  400 or 404 (renamed, gone or shrunk).
- `bad_answer`: another tab id on a first page, another number of blocks, a block whose `from` is not the row asked, more rows than asked, an empty 204 in the middle of a read.
  An empty 204 on the first page is a table without rows, and the last page.
- The end is `r`, never an empty page. If `rowCount` is above `r` on the last page, rows came in meanwhile: notice `rows_added` with the difference.
- Blank rows are left out, without a notice (a sheet has a thousand of them below its data). Short rows are filled with null. Ids are the row numbers as text, `changedAt` null.
  A filled cell right of the saved columns is counted in `cells_without_column`; a column added there during the read changes nothing else.
- Cells by `sheetCell`; a `<letters>:currency` column gets its `currency`. Each notice of a cell names the column of `q.fields`. A `CURRENCY` cell in a column that is not `money` is `currency_not_read`.

Notices hold codes, object keys and column names only. Every page of one read has exactly the columns of `q.fields`.

## Done when

- `sourceCases(googleSheets, googleSheetsFake)` passes with every case id, and `.tmp/intake-sources/google_sheets.json` has `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0;
  the report quotes the figures as KIMP20, KIMP21, KIMP22
- own describes: `objects` (one bad link among good ones, none good, 45 tabs, long names, which link a notice names), `header search` (header in row 15, one column only, sizes
  5 and 1), `changed meanwhile` (a row inserted, deleted, sorted, edited, added at the end; the header renamed; tab renamed, shrunk, gone, its name taken; two alike rows),
  `too large` (`fields`; the first page; both down to one row), `end of a tab` (data to the last grid row, blank rows at a page's edge, size 1), `wide` (500 columns and more), `hostile cursor`
- the test asserts that the parameter's label exists in packages/i18n/locales/en.json
- the three phases pass; last, the full run of the gate note

## Out of scope

Drive, `.xlsx` in Drive (dropped as a file), formulas, colours, notes, merged cells, hyperlinks, person chips, which column means what.
