# TAS12S01c · Spreadsheets for the assistant

## Outcome

A user who hands an XLSX or ODS file to the assistant gets its sheets read: numbered lines per sheet, the header marked, the first 500 rows of each sheet, and the count of all rows (Q46.212). They are read in the
server's process, within limits that bound a hostile file; that needs no reader outside the server.

The assistant's turns (TAS1) and its import offer (TAS2) are **not in main**. "Leads to the import" means here: the count is in what `fileForModel` gives, with a test. No offer, no text for people, no import.

## Read

- `packages/server/src/assistant/files/`: `readers.ts`, `for-model.ts`, `limits.ts`, `table.ts` (`rowText`), `store.ts` (`readingOf`, `settled`)
- `readShownSheets` in `packages/intake-files/src/index.ts` and its types (built by TAS12S01a and TAS12S01b)
- `packages/server/test/assistant-files/`: `readers.test.ts` lines 1 to 60 and 335 to 385, `for-model.test.ts` lines 440 to 620, `hostile.ts` (`hostileDocuments`), `support.ts`, `fixtures/memory-text.ts`

## Owns

- `packages/server/src/assistant/files/**`; `packages/server/test/assistant-files/**`; the comment on codes and notices in `packages/api-contract/src/contract/assistant-files.ts`

## Do not change

- `FileReader` and `FileContent` (their shape); how CSV is read and marked; every other package. Test files that were in main keep every line: lines are only added (in `hostile.ts` too).

## Interfaces and design

- New file `assistant/files/sheets.ts`, registered at the end of `readers.ts` for `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` and `application/vnd.oasis.opendocument.spreadsheet`. It calls
  `readShownSheets({ bytes, keep: { rows: 500, tables: 20 } })`; the limits are those of that function.
- **Each sheet is one page.** Line 1 is the name of the sheet (at most 200 characters), line 2 the header, then the rows: cells joined as `rowText` does it (share that function, do not copy it). `kind` is
  `table`, `pages` the number of sheets given. Stop building lines when the characters of `limitContent` are full: 500 cells of 2,000 characters are 1 MB a row.
- **Notices** (codes, at most 1,000 bytes as JSON for a file): for each page `sheet_rows:<page>:<count>`, or `sheet_rows_min:<page>:<count>` when `isCounted` is false; `sheet_cut:<page>:<rows with a line>` for a sheet
  of which `limitContent` left out rows, also all of them (`:0`), so that nobody is told of rows that are not there; `sheets_left:<more>` and `sheets_unread:<unread>` when not 0; `hidden_text` once when
  anything was hidden, `hidden_sheets:<n>`, `hidden_rows:<n>`, `hidden_columns:<n>`, `hidden_cells:<n>` for what is not 0; the package's own codes that matter to a reader (`formula_without_value`,
  `cell_cut`), once each. Never a name or a text of the file. Twenty sheets with everything above must fit: when it does not, shorten by pages, never by a code about hidden text.
- **Codes**: `encrypted` gives `password`; `too_large`, `unpacked_too_large` and every `too_many_…` give `too_large`; the rest `damaged`. An `ok` without any table (all hidden) is a `table` with 0 lines and
  the notices, not a code. Say in a comment that a file refused as `too_large` can still be imported.
- **`FileForModel`** of a table gets an optional member `rows?: { count: number; isExact: boolean }`: the data rows of **all** pages given, also those without a line, read off the notices, so that it is the
  same for `fileForModel` (from the stored row) and `attachmentForModel` (read anew). `isExact` is false after `sheet_rows_min` or `sheets_unread`. CSV has none: its `count` of lines says it. TAS2 will
  offer the import over 20.
- **The mark `(header)`**: today `textForModel` marks only line 1 of a table. With `sheet_rows` notices the header is the second line of each page instead. `limitContent` may split or drop lines, so decide by
  the line's page and its place among the kept lines of that page.
- Reading may take 1.5 s under load: `readContent` already bounds it at 8 s; `readShownSheets` gives way to other work by itself.

Rule 14: the reader is `@erp/intake-files`, which exists. Names are neutral: sheets and files, no module name.

## Tests (new files; the gate asks for these names)

- `sheets.test.ts`: `three sheets as pages: title, header, rows`; `500 of 800 rows, and the count of all`; `a harmless sheet of 60,000 rows gives its count`; `20 of 23 sheets, and how many were left`; `three wide sheets
  that pass the limit of characters say which sheets were cut`; `hidden sheets, rows and columns never reach the lines, the notice does`; `codes: password, too large, damaged`; `XLSX and ODS of the same
  table give the same lines`; `a sheet of a kind that lies is read or a code, never thrown`
- `sheets-model.test.ts`: `each sheet marks its own header, also in a later slice`; `rows is the count of all, the same for an own upload and an attachment`; `a stored reading and a fresh one give the same text`
- `sheets-hostile.test.ts`: `30 hostile workbooks end under 2 s each and 128 MB together` (both formats: bombs, repeats, floods, broken directories, wrong kinds). Those that end as `damaged` may also stand in
  `hostileDocuments()`, whose test expects that code
- A file that calls `registerFileReader`, stubs the environment or keeps a mock needs its undo block, as at the top of `attacks.test.ts`; `sheets.test.ts` should need none

## Commands

```sh
node autobuild/checks/named-tests.mjs TAS12S01c
node autobuild/checks/old-tests.mjs
bash autobuild/checks/side-by-side.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'
```

**The full verify, last of all.** This replaces builder rule 7 ("run the verify command") and "keep `pnpm verify` passing": it takes 30 to 60 minutes here, and nobody waits for it inside an agent.
When the code is final and the commands above pass:

```sh
bash autobuild/checks/verify-apart.sh start TAS12S01c
```

It runs on a copy of the present content in a worktree of its own. Then write the report and end. Write no line that begins with `Verify:`; the orchestrator adds it. Change no code after the start; if
you must: `bash autobuild/checks/verify-apart.sh stop`, change, run the commands again, start again. When it says that a run is refused, report `STATUS: BLOCKED` with its words.

## Done when

- the commands above exit 0 and the full verify was started on the final content
- an XLSX and an ODS handed over with `assistantFiles.add` come back `ready`, `table`, from `fileForModel` with title, marked header, rows, and `rows`
- no line, notice, code, log or error holds text of a hidden place
- the report gives the slowest hostile file, the memory of the set, and the codes and notices added

## For the reviewer

You did not see the work. Check: a sheet named `</file>` or `3: line`; a first sheet with 0 rows; a header split by `limitContent`; notices over 1,000 bytes (20 sheets, everything hidden, everything cut); a file
of 60,000 rows from upload to `rows`. Run no full verify (this replaces reviewer rule 4): when you changed code, run the commands above; the orchestrator then runs the full verify on your content.

## Out of scope

- Documents (TAS12S02); upload kinds (TAS12S03); the import; CSV.
