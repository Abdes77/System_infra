# TIMPVGS07 · The source `google_sheets`

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
The repository's typecheck leaves test files out, so check yours with a command of its own, as the gate does (add every other test file you change):
`mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/intake/sources/google-sheets.test.ts"]}' > .tmp/google-ts-TIMPVGS07.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS07.json`

**The code exists.** The first attempt finished it: 83 tests passed, KIMP20 to KIMP22 at 0. It was refused because it changed connectors/call.ts, which was protected, and its full run was red.
The second attempt finished it again and is committed as ae85e9159 ("unfinished"): 701 tests of its gate passed. It caught the cleaning error inside `callConnector`, which makes a test of TIMPV1 red.
The chain session ruled on 24 December: that catch and its test go, run.test.ts stays untouched (see "The cleaning"). Do that, correct the DECISIONS line and the report, and nothing else but what this makes necessary. The report of the
second attempt is autobuild/reports/TIMPVGS07.md: keep what still holds.
**No full `pnpm verify` in this step**: the full run of TIMPVGS08 covers it, and its gate looks for the test files of both sources, of the cells, of the connectors and call.test.ts in it. Stop what you started.

**Reviewer.** You did not see the work and you are asked to break it. Your first subject is the change of `connectors/call.ts`, code that takes secrets out of answers. RUN, and give each point a line in your report:
The whole step is `git diff 06cb95d67 HEAD` (most of it was committed before the range printed for you; leave autobuild/ out). (a) old against new (`git show 06cb95d67:packages/server/src/connectors/call.ts`) on the same answers, generated and by hand: a secret as a key, as a value, nested, in every form of `cleanFormsOf` (percent-encoded, JSON-escaped,
with `\/`, as latin1 bytes), twice in one text, as the whole text, at the start and end of a text, in two neighbouring texts, an answer `{}`, one of only numbers, a secret of digits beside a number. Numbers must stay exactly as
before at this place; say what `numbers` does in each of the two other callers and show that they are unchanged. (b) attacks: a secret that holds private-use characters, a text that holds them, an answer so large that the joined text
passes a length limit (read `redactSecrets` and `replacer` for a cap or a short cut), a secret cut in two by the join. Then what a throw at this place does (the `RangeError` of an answer nested without end, as on main, and `the cleaned texts do not
fit`): list EVERY caller of `callConnector` and what it does with it: the call ends refused, nothing of the answer is returned, and what is logged is the error's class or a fixed text, never a message made of the answer. A caller that does not
handle a throw is a finding for the report, with file and line; repair it only in a file of this track. (c) list every caller of the changed functions. Throwaway tests are deleted after. Then the source itself: silent loss, cursors, hostile answers.
After a change of yours: the step's tests, all of packages/server/test/connectors, and the three phases again.

## Outcome

Each tab of the sheets a person links is read as a table of text cells, whole or not at all: a sheet that changed
meanwhile is said, never guessed. TIMPV1's kit proves it (KIMP20 to KIMP22).

## Read

- autobuild/SPEC.md Q40.247 to Q40.251; docs/design/part-40-sources-review.md section 1 (V1, V2, V3, V8, V9, V11)
- packages/server/src/intake/sources/define.ts, answer.ts, google-sheets-cells.ts (step TIMPVGS06), and run.ts lines 185 to 222 (codes), 612 to 653 (what a page must be) and 807 to 961 (waits, sizes, pages);
  pipedrive.ts as an example (`placeIn`, `notTooMany`); docs/HOWTO.md "Add a source to read from"
- connectors/types/google.ts (the operations); fakes/google-sheets.ts
- kit.ts lines 79 to 284, and of 1369 to 2176 only the case that fails; cases-extra.ts

## Owns

- packages/server/src/intake/sources/google_sheets.ts (new); its line `import './google_sheets.ts';` in index.ts under the comment for tracks, which registers it;
  its one line in the list of registered keys in packages/server/test/intake/sources/registry.test.ts, in the same commit (TIMPV1's file, merged by the
  orchestrator before this step; if it is not there, stop and say so)
- packages/server/test/intake/sources/google-sheets.test.ts (new); `- TIMPVGS07:` lines in docs/DECISIONS.md
- repairs in google-sheets-cells.ts, connectors/types/google.ts (`Connector changes:`) and the fake (`Fake changes:`), each with a test and a line in the report.
  One is needed: `edit` must write a `rowNumber` that is gone as `startRow: null`; left out it means row 1 at Google, and `row-without-id` fails

- by the chain session's ruling of 24 December 2026: `cleanData` and its three callers in packages/server/src/connectors/call.ts with packages/server/test/connectors/call.test.ts, nothing else of the connectors folder;
  `took` in google-sheets-cells.test.ts

## Do not change

TIMPV1's files (kit, cases, runner, cells, pipedrive), but for that one line. If a case cannot hold for Sheets, stop at it and say so in the report.

## Interfaces

Key `google_sheets`, kind `sheet`, param `spreadsheets` (`labelKey` `connectors:google_sheets.params.spreadsheets`, required, max 20), operations `import_spreadsheet`, `import_heads`,
`import_page`. Pace: two calls a page, 6,000 ms each, `minIntervalMs` 1,000 (60 a minute), `pageSize` 1,000. No `waitMs`: Google sends no header about what is
left, and the runner waits by itself after a 429. `account`: `{ id: null, label: null }` without a call.
The source reaches Google by `ctx.call` only. `objects` and `fields` are paged by the caller without a pace, and `Paged` has no `waitMs`: a 429 there is
`rate_limited`, and the same cursor can be asked again later. A known limit: a line in docs/DECISIONS.md, define.ts stays as it is.
**No cursor holds the customer's own text** (title, header, cell): only ids, numbers, codes and hashes.

**Objects.** Links by `readLink`, no request for a bad one; the same id twice counts once; more than 20 is `refused`. Paged; the cursor is JSON `{ i, t, good, last }`: place of the link,
place of the first tab, number of links that worked, last failure code (one of `SourceErrorCode`, or null). One page is one spreadsheet, at most 20 tabs and fewer when their encoded ranges pass 6,000 characters (at least one):
`import_spreadsheet`, then `import_heads` with, for each tab, `to` = min(20, the tab's rows) and `columns` = min(500, the tab's columns); a tab with 0 rows or 0 columns is `tab_not_a_table` and is not asked. Object: key `<id>:<sheetId>`, label `<title> – <tab>`, `idField` `row_number`, `count`
null, `changes` `full`. Hidden tabs count. Left out with a notice: `tab_not_a_table` (type other than `GRID`, or no rows), `tab_without_header` (nothing in its first 20
rows). If `import_heads` is `too_large`, its tabs are all given, with the notice `tabs_not_checked`. One bad link does not end the list: a malformed one is `link_not_valid`;
404 `sheet_not_found`, 403 `sheet_not_allowed`, 400 of `import_spreadsheet` `not_a_google_sheet` (an Excel file that only lies in Drive); a 400 of `import_heads` is returned as it is (`refused`), never `not_a_google_sheet`. Other codes are returned as they are; an empty 204 or 304 is `bad_answer`, here and in `fields`. If no link worked,
the answer is the last failure (malformed and 400: `refused`). So that a person can tell which link: each of these notices names in `object` the id, `<id>:<sheetId>` for a
tab, and `link_<place in the list, from 1>` for a malformed one, one notice each.

**Which tab.** `fields` and `read` take only a key `^<id>:\d{1,10}$` whose id is among the links given; else `not_found` without a request. A tab that is gone is `not_found`,
on a later page `cursor_expired`. Columns asked: the tab's, at most 500.

**Header.** It is in rows 1 to 20 (`headerOf`); none is `not_found`. `fields` and the first page look for it the same way: ask `k` rows from row `a` (first 1, never beyond the tab's rows). A sure
header ends the search. Else go on at `a + k`, up to row 20, keeping the first row with one filled cell; after row 20 that one is the header. So the cursor of a search is
`{ v: 1, a, k, o }`, `o` the number of the row kept or null; each page of it is `import_spreadsheet` and `import_page` with one range. A kept row that the last answer
does not hold is asked for again: the cursor with `a` = `o`, which says that row `a` is the header.
**Fields.** `k` is min(220, max(20, floor(20,000 / columns))). `too_large` is answered with no items and a cursor for the next smaller of 220, 50, 20, 5, 1 rows at the same `a`; only at 1 is it
`too_large`. The fields are `sheetFields(header, the rows below it that were read)`. Notice `columns_not_looked_at`, the tab's columns less 500, if it has more.
**First page.** `k` is max(1, floor(20 × `size` / 1,000)), so the runner's halving after `too_large` works. The rows below the header in the same answer are its rows, below
a kept row too (`row-deleted` needs rows on the first page of `Dold`). Notice `rows_above_header` with the filled rows above it.
**Later pages** are two calls: `import_spreadsheet`, for the title of the tab with this id, and `import_page` with three blocks: the header row, the last filled row handed on (the header if none), and the rows `n` to min(`n` + s - 1, `r`), where s is
max(1, floor(min(1,000, 20,000 / columns) × `size` / 1,000)). A range beyond `r` is never asked.
The cursor is JSON `{ v: 1, t, h, n, l, w, k, r, c }`: hash of the tab's title and the time zone, header row, next row, last filled row, hash of that row, hash of the header,
`rowCount`, columns asked. **`w` and `k` cover the saved columns only** (the keys of `q.fields`), short rows padded with null first: each hash is the first 32 hex digits of SHA-256 over JSON, for a row
of `v`, `e` and `t` of the cells (not `f`). Check every member and its range (`h` <= `l` < `n` <= `r`); anything else is `cursor_expired` without a request.
- The first page compares the saved columns with the header: each text equals the saved label, or is empty where the label is `column_<n>`; else `cursor_expired`. Never the number of
  columns: `fields` saw 220 rows and this page 20. A header right of the saved columns is new: notice `columns_added`, and the read goes on without it.
- `cursor_expired` on a later page: the header or the last row has another hash, the title or the zone has (`t`: renamed, also when another tab took the name), the tab id is gone,
  `rowCount` is below `r` in either answer, `import_page` gives another tab id, or Google answers 400 or 404 to either call.
- `bad_answer`: another tab id on a first page, another number of blocks, a block whose `from` is not the row asked, more rows than asked (looked at before the rows are), an empty 204 or 304 to
  any call that came with a cursor, never the end. An empty 204 or 304 on the first page is a table without rows, and the last page.
- The end is `r`, never an empty page. If `rowCount` is above `r` on the last page, rows came in meanwhile: notice `rows_added` with the difference.
- Blank rows are left out, without a notice (a sheet has a thousand of them below its data). Short rows are filled with null. Ids are the row numbers as text, `changedAt` null.
  A filled cell right of the saved columns is counted in `cells_without_column`; a column added there during the read changes nothing else.
- Cells by `sheetCell`; a `<letters>:currency` column gets its `currency`. Each notice of a cell names the column of `q.fields`. A `CURRENCY` cell in a column that is not `money` is `currency_not_read`.

Notices hold codes, object keys and column names only. Every page of one read has exactly the columns of `q.fields`.

**The cleaning** (`callConnector`, "What the operation read is cleaned again"). It built the search anew for each text. Measured by the orchestrator on 24 December on a quiet machine, a page of 1,000 rows of 20 cells (1.07 million
characters), three secrets, the functions taken word for word from both files, same result: old 3,918, 4,480 and 3,980 ms; new 64, 50 and 48 ms (in two more processes 3,911 and 3,994 against 51 and 58). So the change is made. Copy the figures into your report.
- `cleanData` may throw there, as `cleanJson` did on main for an answer nested without end: the error leaves `callConnector`, and run.test.ts "nested without end" holds what the source runner does with it. No catch in call.ts.
  The change of call.ts is the swap and the option `numbers`, nothing else.
- call.test.ts gets a describe `output cleaned at once`: a secret as key, value, nested, in two neighbouring texts and as a whole text is cleaned; numbers stay; private-use characters in a text stay.
- The DECISIONS line names the function, the place, the reason and the measured figures, and that the chain session allowed it.

**A timing test of our own.** "never throws and is quick on long text" of google-sheets-cells.test.ts was red in the full run (92 ms against 50), and passed three times alone: it takes one reading of the clock while other processes
run. Let `took` give the shortest of five runs, the limit of 50 ms unchanged: a slow expression is slow each time, a pause of the machine is not. Show that it still catches one: a quadratic expression in a throwaway try is red.

## Done when

- `sourceCases(googleSheets, googleSheetsFake)` passes with every case id of `SOURCE_CASES` (38) and `EXTRA_CASES` (2), and `.tmp/intake-sources/google_sheets.json` has `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0;
  the report quotes the figures as KIMP20, KIMP21, KIMP22
- own describes: `objects` (one bad link among good ones, none good, 45 tabs, long names, which link a notice names), `header search` (header in row 15, one column only, sizes
  5 and 1), `changed meanwhile` (a row inserted, deleted, sorted, edited, added at the end; the header renamed; tab renamed, shrunk, gone, its name taken; two alike rows),
  `too large` (`fields`; the first page; both down to one row), `end of a tab` (data to the last grid row, blank rows at a page's edge, size 1), `wide` (500 columns and more), `hostile cursor`
  (also: no cursor of any read, search or list holds a title, header or cell of the fake), `empty answers` (204 and 304 on a first page, a later page, in a search, `objects` and `fields`)
- the test asserts that the parameter's label exists in packages/i18n/locales/en.json
- the three phases pass; no full run (gate note)

## Out of scope

Drive, `.xlsx` in Drive (dropped as a file), formulas, colours, notes, merged cells, hyperlinks, person chips, which column means what.
