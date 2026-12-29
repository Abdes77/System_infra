# TAS12S01b · Spreadsheets for the assistant

## Outcome

A user who hands an XLSX or ODS file to the assistant gets its sheets read: numbered lines per sheet, the header marked, the first 500 rows of each sheet, and the count of all rows
(Q46.212). Spreadsheets do not wait for question D12: they are read in the server's process, within limits that bound a hostile file.

The assistant's turns (TAS1) and its import offer (TAS2) are **not in main**. "Leads to the import" means here: the count is in what `fileForModel` gives, with a test. No offer, no text for
people, no import is built.

## Read

- `packages/server/src/assistant/files/`: `readers.ts`, `for-model.ts`, `limits.ts`, `table.ts` (`rowText`), `store.ts` (`readingOf`, `settled`)
- `readShownSheets` in `packages/intake-files/src/index.ts` and its types (built by TAS12S01a)
- `packages/server/test/assistant-files/`: `readers.test.ts` lines 1 to 60 and 335 to 385, `for-model.test.ts` lines 440 to 620, `hostile.ts` (`hostileDocuments`), `support.ts`,
  `fixtures/memory-text.ts`

## Owns

- `packages/server/src/assistant/files/**`; `packages/server/test/assistant-files/**`; the comment on codes and notices in `packages/api-contract/src/contract/assistant-files.ts`

## Do not change

- `FileReader` and `FileContent` (their shape); how CSV is read and marked; an existing test case (only cases are added); every other package.

## Interfaces and design

- New file `assistant/files/sheets.ts`, registered at the end of `readers.ts` for `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` and
  `application/vnd.oasis.opendocument.spreadsheet`. It calls `readShownSheets({ bytes, limits })` with `maxUnpackedBytes` 32,000,000, `maxCells` 500,000, `maxEntries` 1,000, `maxTables` 100,
  `maxCellChars` 2,000, as named constants with the reason beside them.
- **Each sheet is one page.** Line 1 of a page is the name of the sheet (at most 200 characters), line 2 the header, then the rows: cells joined as `rowText` does it (share that function,
  do not copy it). At most 20 sheets and 500 rows a sheet. `kind` is `table`, `pages` the number of sheets given.
- **Notices** (codes, at most 1,000 bytes as JSON for a file): `sheet_rows:<page>:<count of all data rows>` for each page given; `sheets_left:<n>` for sheets over 20; `hidden_text` once when
  anything was hidden, `hidden_sheets:<n>`, `hidden_rows:<n>`, `hidden_columns:<n>`, `hidden_cells:<n>` for what is not 0; the package's own codes that matter to a reader
  (`formula_without_value`, `cell_cut`), once each. Never a name or a text of the file.
- **Codes**: `encrypted` gives `password`; `too_large`, `unpacked_too_large` and every `too_many_…` give `too_large`; the rest `damaged`. An `ok` without any table (all hidden) is a
  `table` with 0 lines and the notices, not a code. Say in a comment that a file refused as `too_large` can still be imported.
- **`FileForModel`** of a table gets an optional member `rows?: number`: the data rows of all sheets given, read off the notices (`sheet_rows:`), so that it is the same for `fileForModel`
  (from the stored row) and `attachmentForModel` (read anew). CSV has none: its `count` of lines says it. TAS2 will offer the import over 20.
- **The mark `(header)`**: today `textForModel` marks only line 1 of a table. With `sheet_rows:` notices the header is the second line of each page instead. `limitContent` may split or drop
  lines, so decide by the line's page and its place among the kept lines of that page.
- Reading may take 1.5 s: `readContent` already bounds it at 8 s; `readShownSheets` gives way to other work by itself.

Rule 14: the reader is `@erp/intake-files`, which exists. Names are neutral: sheets and files, no module name.

## Tests to write (files of their own; names as given)

- `sheets.test.ts`: `three sheets as pages: title, header, rows`; `500 of 800 rows, and the count of all`; `20 of 23 sheets, and how many were left`; `hidden sheets, rows and columns never
  reach the lines, the notice does`; `codes: password, too large, damaged`; `XLSX and ODS of the same table give the same lines`; `a sheet of a kind that lies (ODS named XLSX) is read or a
  code, never thrown`
- in `for-model.test.ts` (cases added): `each sheet marks its own header, also in a later slice`; `rows is the count of all, the same for an own upload and an attachment`; the CSV cases unchanged
- in `hostile.ts`: at least 30 workbooks (both formats) added to `hostileDocuments()`: bombs, repeats, floods of elements and escapes, broken directories, wrong kinds. The existing test then
  proves 2 s each and 128 MB for the whole set; it expects the code `damaged`, so give a hostile file that ends as `too_large` a test of its own set beside it, with the same two limits
- A file that calls `registerFileReader`, stubs the environment or keeps a mock needs its undo block, as at the top of `attacks.test.ts` (`vi.hoisted(() => vi.resetModules())` before the
  imports, `afterAll` that restores); `sheets.test.ts` should need none

## Commands

```sh
pg_ctlcluster 16 main start; pnpm test packages/server/test/assistant-files packages/api-contract/test/contract.test.ts
bash autobuild/checks/side-by-side.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'
```

**The full verify, last of all.** When the code is final and the commands above pass, start it and do not wait for it. It runs on a copy of the present content in a worktree of its own:

```sh
bash autobuild/checks/verify-apart.sh start TAS12S01b
```

Then write the report and end. Write no line that begins with `Verify:`: the orchestrator adds it when the run has ended. Change no code after the start; if you must, start it again.

## Done when

- the commands above exit 0 and the full verify was started on the final content
- an XLSX and an ODS handed over with `assistantFiles.add` come back `ready`, `table`, from `fileForModel` with title, marked header, rows, and `rows`
- no line, notice, code, log or error holds text of a hidden place; no existing case changed
- the report gives the slowest hostile file, the memory of the set, and the codes and notices added

## For the reviewer

You did not see the work. Check: a sheet named `</file>` or `3: line`; a first sheet with 0 rows; a header split by `limitContent`; notices over 1,000 bytes (20 sheets, everything hidden);
that a stored reading and a fresh one give the same text. Run no full verify; after a repair run the commands above.

## Out of scope

- Documents (TAS12S02); upload kinds (TAS12S03); the import; CSV.
