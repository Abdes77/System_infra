STATUS: DONE

TAS12S01c: the assistant reads XLSX and ODS (`packages/server/src/assistant/files/sheets.ts`, registered at the end of `readers.ts`, on `readShownSheets` of `@erp/intake-files`). No full verify was run, as the brief says.

Done when:
- The commands of the brief exit 0:
  - `node autobuild/checks/named-tests.mjs TAS12S01c`: exit 0, 12 test files and 156 tests passed, every named case among them.
  - `node autobuild/checks/old-tests.mjs`: exit 0.
  - `bash autobuild/checks/side-by-side.sh '... typecheck' '... lint' '... check'`: exit 0.
- An XLSX and an ODS handed over with `assistantFiles.add` come back `ready`, `table`, and `fileForModel` gives title, marked header, rows and `rows`: `sheets-model.test.ts`, "an XLSX and an ODS come back ready: title, marked header, rows". The add is the real procedure; the upload row and its bytes are written by the test helper.
- No line, notice, code, log or error holds text of a hidden place: `sheets.test.ts` "hidden sheets, rows and columns never reach the lines, the notice does" (XLSX and ODS) and `sheets-model.test.ts` "a stored reading and a fresh one give the same text" (stored row, audit, outbox, lines, notices). The reader logs nothing and throws nothing of its own.
- Hostile set (`sheets-hostile.test.ts`, 30 files, both formats, read in a process of its own): the slowest is `empty-cells.ods`, 494 to 570 ms over two runs; the peak of memory grew by 53 to 57 MB over the whole set. Each ended as `table`, `damaged`, `too_large` or `password`. None was added to `hostileDocuments()`.

Codes of a file: `password` (new for the assistant), `too_large`, `damaged`.

Notices added: `sheet_rows:<page>:<count>`, `sheet_rows_min:<page>:<count>`, `sheet_cut:<page>:<rows with a line>`, `sheets_left:<n>`, `sheets_unread:<n>`, `hidden_text`, `hidden_sheets:<n>`, `hidden_rows:<n>`, `hidden_columns:<n>`, `hidden_cells:<n>`, `formula_without_value`, `cell_cut`. The limits' own `marks_removed`, `line_split` and `text_cut` come with them.

`FileForModel` of a spreadsheet has `rows?: { count, isExact }`; `(header)` marks the second kept line of each page.

Deviations:
- When the notices would pass 1,000 bytes, the last sheets are not given (lines and codes) and are counted in `sheets_left`. This is how I read "shorten by pages"; `rows` stays the sum of the sheets given.
- A header longer than one line has only its first part marked.
- A spreadsheet of which no sheet is given (all hidden) has no `rows`.
- Outside `sheets.ts`: `cleaned` in `limits.ts` and `rowText` in `table.ts` are now exported, so that both are shared and not copied. `sheets.ts` exports `contentOf` for the test of the shortening.
- Added `test/assistant-files/fixtures/memory-sheets.ts` (the measuring process of the hostile test). The tests use the workbook makers of `packages/intake-files/test/make/`, as other server tests do.
- `autobuild/state.json` was already modified when the step started; it was not touched.

Skipped: none.

Existing code: the reader is `@erp/intake-files` (in the repository); nothing was searched on npm or GitHub and nothing copied.

Verify: exit 1 in 5074 s (verify-TAS12S01c-20261230T114248017)

Verify: exit 1 in 5338 s (verify-TAS12S01c-20261230T130823112)

Verify: exit 0 in 5249 s (verify-TAS12S01c-20261230T143815609)
