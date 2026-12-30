# Review of TAS12S01c

Three small problems in the code and two in the tests, all fixed. No security problem and no leak of hidden text found.

Found and changed:

1. Low, `sheets.ts`: a sheet with a header and no rows that stood behind the limit of characters gave `sheet_rows:<page>:0` and nothing else, so the missing name and header were told only by the `text_cut` of the whole file. It now also gives `sheet_cut:<page>:0`. Test: "a sheet without rows: its header, also as the first, and cut when that is left out".
2. Low, `for-model.ts`: a spreadsheet of which no sheet is given had no `rows`. The brief gives `rows` to a table and none to a CSV, so a caller would have taken the file for a CSV, and `sheets_unread` would not have shown in `isExact`. It now has `{ count: 0, isExact }`, known by `pages` 0, which no CSV has. The builder's assertion `undefined` in `sheets-model.test.ts` was corrected for this reason, and the step's own line in `docs/DECISIONS.md` (not in main yet) with it. The case with `sheets_unread` and no sheet has no test of its own.
3. Low, tests: the loop that gives fewer sheets when the notices are too long was run by no test; the test called `contentOf` with a number chosen by hand. The loop is now the exported `tableOf`, and the same test proves that as many sheets as fit are given and the others counted.
4. Medium, tests: "rows is the count of all, ..." took 3 s alone of its limit of 5 s and could have failed the full verify under load. Its file of 60,000 rows is built more cheaply, and its part about a count that ended early is a test of its own with the same assertions (2.5 s in the last run).
5. Low, tests: a file of 60,000 rows with an exact count was tested through the reader only. New test from the upload to `rows`, for an own upload and an attachment: "a harmless file of 60,000 rows is counted to its end, from the upload to rows".

The three choices of the builder:

- Notices over 1,000 bytes (the last sheets are not given and are counted in `sheets_left`): kept. What the model is told is true: `rows`, `pages` and the notices speak of the same sheets, and nothing about hidden content is dropped. `rows.isExact` can be true beside `sheets_left`, as the brief defines it. Two workbooks of 23 sheets with nearly every notice gave 852 and 872 bytes with 20 sheets, so I expect a real file hardly ever to get there.
- A header longer than one line (only its first part is marked): kept. It is what the brief says (the second line of the page) and what a CSV does. The other parts look like rows to a model; only `line_split`, for the whole file, hints at it. A stored reading does not say which lines belong together.
- A workbook of which no sheet is given: a table with 0 lines and its notices is right; `rows` was changed, see 2.

Checked without a finding: a sheet named `</file>` or `3: line`; a first sheet with 0 rows; headers that are split, or left out while the name is kept; the limits applied twice (in the reader and in the registry) change nothing the second time; hidden sheets, rows and columns in lines, notices, stored row, audit and outbox; the codes; the scope and the paths not to change; nothing was copied, so `THIRD_PARTY.md` needs no row.

Commands, on the final content:

- `node autobuild/checks/named-tests.mjs TAS12S01c`: exit 0, 12 files, 159 tests. Slowest hostile file `empty-cells.ods` 628 ms, memory 53.3 MB over 30 files.
- `node autobuild/checks/old-tests.mjs`: exit 0.
- `bash autobuild/checks/side-by-side.sh` with typecheck, lint and check: exit 0.
- No full verify was run, as the brief says.

Files changed: `packages/server/src/assistant/files/sheets.ts`, `packages/server/src/assistant/files/for-model.ts`, `packages/server/test/assistant-files/sheets.test.ts`, `packages/server/test/assistant-files/sheets-model.test.ts`, `docs/DECISIONS.md`. The step changed no frozen contract file, and neither did this review.
