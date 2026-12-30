# TIMPVGS02 · The made-up Google Sheets

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
No full `pnpm verify` in this step: the run at the end of TIMPVGS03 covers both fakes (docs/DECISIONS.md, the track's section).
**Reviewer.** Rerun only what your own change touches: no change, no run; otherwise the step's test, the type check and the phases.

## Outcome

A fake of the Sheets API for TIMPV1's kit, written before the connector and the source, with what a complete read must
give written out by hand. Later steps are held to it.

## Read

- autobuild/reports/TIMPVGS01.md "Google Sheets facts"
- autobuild/steps/TIMPVGS04.md section "Interfaces" (the requests), TIMPVGS06.md (columns and cells) and TIMPVGS07.md
  sections "Objects", "Fields" and "Reading" (what must come out)
- packages/server/test/intake/sources/kit.ts lines 78 to 193 (`SourceFake` and its parts), 295 to 520 (faults), and the
  cases `same-columns`, `row-deleted`, `bad-text`, `too-large`, `never-ending`, `foreign-next`; fakes/sample.ts as example
- packages/egress/src/testing.ts lines 103 to 135: `req.query` keeps only the last of a repeated name, so read `req.url`

## Owns

- packages/server/test/intake/sources/fakes/google.ts, fakes/google-sheets.ts, google-sheets-fake.test.ts (all new)
- `- TIMPVGS02:` lines in docs/DECISIONS.md, the track's section

## Do not change

Everything of TIMPV1 (kit, cases, breakers, other fakes, all of packages/*/src).

## Interfaces

`fakes/google.ts`, for both fakes: `GOOGLE_SIGN_IN_HOSTS` (`accounts.google.com`, `oauth2.googleapis.com`), `json(body, status?)`,
`googleError(code, status, message, reason?)` in Google's form `{ error: { code, message, status, details? } }` (`details` one
`google.rpc.ErrorInfo` with the reason), `signedIn(req, tokens)` (else 401 `UNAUTHENTICATED`), and a reader of the query that keeps
repeated names and answers 400 `INVALID_ARGUMENT` for a name that is unknown, empty or repeated without leave.

`fakes/google-sheets.ts` exports `googleSheetsFake: SourceFake` and the ids below. Entry `{ connector: 'google_sheets', settings: {},
secrets: {} }`; hosts `sheets.googleapis.com` and the two above; account `{ id: null, label: null }`; one path
`^/v4/spreadsheets/[A-Za-z0-9_-]+$`; no posts. Every name, address and number is invented.

**Answers.** Stricter than Google: the query is exactly `fields`, `prettyPrint=false` and, for cells, `ranges`; `fields` is one of
the four constant masks of TIMPVGS04; anything else is 400. `sheets[]` in tab order, with `ranges` only the tabs asked for, `data[]` in the order asked. Left out as Google does:
`sheetId`, `index`, `startRow`, `startColumn` when 0, `hidden` when false, a `properties` that is empty by that, trailing empty cells, trailing empty rows (`rowData` when all are), `effectiveFormat` for a
plain cell; an empty row between others is `{}`; a cell's `numberValue` 0 and `boolValue` false are always written. An unknown tab, a range that starts below the last row or right of the last
column, or ends outside: 400 `INVALID_ARGUMENT`. Ids: `EXCEL_ID` 400 `FAILED_PRECONDITION`, `PRIVATE_ID` 403 `PERMISSION_DENIED`, any other 404, for the mask `spreadsheetId` alone
(`check_access`) too.
`inputs`: samples for `import_spreadsheet`, `import_heads` and `import_page` with the inputs of the table in TIMPVGS04, together using `fields`,
`prettyPrint` and `ranges`; without them the kit stops with "the fake has no sample input".

**Spreadsheet A**, title `Kundregister (påhittat)`, `sv_SE`, `Europe/Stockholm`:

| Tab (id) | What it holds |
| --- | --- |
| `Kunder` (0) | row 1 a title in one cell; row 2 the headers `Namn`, `E-post`, `Telefon`, an empty one, `Postnr`, `Namn` again, `Kund sedan`, `Senast kontakt`, `Belopp`, `Rabatt`, `Aktiv`, `Ring kl`, `Status`, `Anteckning`, `Mobil`; column P has no header and is first filled in row 100; rows 3 to 3250 filled, `rowCount` 3400, `columnCount` 26 |
| `Kund's "2025"!A1` (4711) | headers in row 1, 26 rows in all, `rowCount` 26: the data ends at the end of the grid |
| `Tom` (12) | 1000 rows, no filled cell |
| `Diagram` (13) | `sheetType` `OBJECT`, no `gridProperties` |
| `Dold` (14) | `hidden: true`, one column only: header and 24 rows |

In `Kunder`, by hand in `cells`: row 4 ragged (two cells); row 7, 789, 790 and 1500 to 1502 blank (789 is the last row of a page: 26 columns, so 769 rows a page from 21); row
9 a phone as number 701234567 shown `0701234567`; row 10 the same number shown `701234567`; row 11 `Postnr` 45134 shown `451 34`; row 12 a
date 46083 and a date with time 46083.5625 (`2026-03-02`, `2026-03-02T12:30:00.000Z`); row 13 summer time 46204.5; row 14 a currency
1250.5 shown `1 250,50 kr` with the pattern `#,##0.00 [$kr-41D]` (SEK), row 23 one with
the pattern `#,##0.00 "kr"` (no currency; every other `Belopp` has the first pattern), a percent 0.25 shown `25 %`, a time 0.375 shown `09:00`, booleans both ways; row 15 `#N/A` as
`errorValue` in `Status`; row 16 a note of 40,000 characters; row 17 line breaks, quotes, `=1+1` as text, emoji, `|`; row 18 a negative serial
number with a date format; row 19 a date typed as text; row 20 `Mobil` 701740605 shown `070-174 06 05`; row 21 `Postnr` 1234 shown `012 34`; row 22 `Mobil` 46701740606
shown `+46 70 174 06 06`; row 24 `Loading...` as `errorValue` `LOADING` in `Status`; row 25 a date with a time in it, shown by a `DATE` format. Row 900 has a
filled cell in column R, right of all columns that `fields` finds. Rows 2001 and 2002 are alike in every cell. The rest is made by a formula of the row number.

**Spreadsheet B**, zone `GMT-07:00`, tab `Orders` (99): headers and 30 rows with a date with time.
Each tab above that is an object needs more than 20 rows: the source's first page ends at row 20, and the kit's case `row-deleted`
fails for an object that gives one page only (kit.ts line 1573).
**Spreadsheet C** (`SMALL_ID`, not in `params`, for own tests): `Liten` (7) with a header and three rows, `rowCount` 4; and a tab with
only a header.

`params`: `spreadsheets: ['https://docs.google.com/spreadsheets/d/<A>/edit#gid=0', '<B>']`. `objects`: the four tabs with a
header, `changes: 'full'`, `paging: 'offset'`, ids the row numbers as text, `changedAt` null, columns as TIMPVGS06 and TIMPVGS07 say.
`notices`: the sums by those two: `rows_above_header` 1, `cells_without_column` 1, and with their columns `error_cells` 1, `loading_cells` 1, `time_cut` 1,
`currency_not_read` 1; nothing for blank rows.

**`world()`**: `deleteRow(object, id)` takes the grid row out and lowers `rowCount`; `addField` writes a header and values into the first
column right of those that `fields` finds (Q in `Kunder`), so that `fields` then gives exactly one more; `change`, `expireMarks`, `expireCursors` do nothing.
**`asked`**: for the cells mask with two or more ranges the rows of the last range, else `null`: a first page and `fields` ask for one range, and their
`too_large` is tried in TIMPVGS07's own tests.
**`edit`** knows the request by its mask:
- `row`: shows each data row as `{ rowNumber, text }`, `rowNumber` a number and `text` the first text cell, and writes both back: the text
  into `effectiveValue.stringValue` and `formattedValue`, a changed `rowNumber`, of any type, into `startRow` of the block as it is (the kit writes text there and
  expects `bad_answer`). `raw` is `{ id: 'rowNumber', text:
  'text', textColumn }`. The header rows are never shown as rows.
- `noRows`: answers the request asked with the header and no other filled row, whatever body it was given (the kit may
  hand it the answer to another request), each block with its right `startRow`.
- `next`: Sheets has no next address; the end is `gridProperties.rowCount`. A `next` of digits makes it 5,000,000, any other text is
  written there as it is.
`freeText`: `stringValue`, `formattedValue`. `ids`: `title`, `startRow`. (`title` is not free text: it forms the range.)

## Done when

- google-sheets-fake.test.ts shows: every rule under "Answers", each named row, `deleteRow`, `addField`, the three `edit`s, `asked`
- every column of every object is written in at least one row, and the largest object has at least 3,200 rows
- the expected cells are typed by hand, not computed by code that will be under test
- describes `answers`, `rows`, `world`, `edit`, `asked`; the test, a type check of the three files and the three phases pass

## Out of scope

The connector, the source, running the kit's cases, Contacts.
