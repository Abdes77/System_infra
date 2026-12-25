STATUS: DONE

# TIMPU1S08 · PDF: tables

Clean tables of a PDF come out as `FoundTable`s with a place for every cell, over pages and over calls. Everything that is not certain stays lines, with one `table_uncertain` per table.

New files in `packages/intake-docs`: `src/pdf/tables.ts` (the rules and what a table is), `src/pdf/table-pages.ts` (pages and calls), `src/pdf/beside.ts` (prose beside a table), `test/pdf-tables.test.ts`. Changed: `src/pdf/lines.ts`, `read-pdf.ts`, `resume.ts`; `columns.ts` only exports four names more. `src/collect.ts` and `src/process/parent.ts` needed no change: they already join the parts of one number.

## Done when

1. **`pdf-tables.test.ts` with the cases of the brief.** `pnpm test packages/intake-docs/test/pdf-tables.test.ts`: `Tests 42 passed (42)`, 3.6 to 4.3 s alone (limit 5 s). Beside the other 14 test files of the package it takes longer (7.1 s was measured before its reading was moved to run beside the child process). Every case of the list is there, with the table of 6 rows whose every column is text of 3 words or more (TIMPU1S07B review). The parts of a table are compared between one call and calls of 1 and 2 pages; calls of 25 pages are the two documents of `documents/borders/`, read through the real entry process and equal to the expected tables.
2. **All made-up PDFs, 0 wrong cells; at least 90 % of the clean tables whole.** Printed by the test: `PDF tables: 0 wrong cells in 9 found tables; 9 of 9 clean tables whole`. In `text` no table is found: 4 of its 10 PDFs (01, 02, 06, 09) have `table_uncertain`, the others no notice. So its row rule is met without a row to test it on.
3. **100 seeded small changes.** Printed by the test: `100 small changes: 96 tables found, 12558 cells, 0 wrong`. The same test with another seed and 4,000 changes, run once by hand: 508,016 cells, 0 wrong.
4. **Gate commands**, each exit 0:
   - `guard`: `nothing out of bounds`
   - `tests`: `Test time: 47.5 s of 100 s for 15 files`
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. `check` ran before two last small edits (a comment and an unused argument in `src/pdf`, the reading in the test); the full verify after them holds it too.

Verify: exit 0 in 1888 s

`Test Files 1539 passed | 26 skipped`, `Tests 60055 passed | 48 skipped`. A first full run was red in one place outside this package: `tools/kpi/test/kpi.test.ts > runSuite`, `Hook timed out in 10000ms`, in a hook that waits for a database lock other tests hold. It passed alone (22 of 22), and the whole then ran again and was green. Nothing was changed between the two runs.

## Also tried (not in the repository)

- Random tables drawn as pages with a known truth (wrapped cells, rows cut by a page, headings, totals, headers of two lines). It found many faults on the way, which are repaired. A run of 41 seeds (123,000 documents) left 1 wrong table: a first row on page 7 taken for the header of a new table, its table having been uncertain or lost on earlier pages. It is **not repaired**. The last run, 12 other seeds (36,000 documents), had none.
- The price of that caution: of these random tables, most of them made to be hard, only about 1 in 5 is found whole; the others are lines.
- A page of 5,000 lines takes 0.03 to 0.15 s, and 2.6 s in the worst shape tried (rows and single texts by turns); 10,000 such lines go over `maxPageMs` and become `page_unread`.

Deviations:
- The state holds more than the brief names: where the texts of each column begin and end, their widths, the count of filled cells, the lines at the edges of the page. Without them the rules differ from page to page.
- The last row of an open table waits for the next page when a cell of it could go on there; it comes with the next call. The brief lets only rows wait that are not yet a table, but then a cell cut by the end of a page came short, which is a wrong cell.
- `count` of `table_uncertain` is the number of lines given, not of rows: which lines make one row is what was not certain.
- `src/pdf/columns.ts` lies beside the files of "Owns"; it got four `export` words.
- Each choice has its line in `docs/DECISIONS.md` (12 lines).

Skipped: none.

Rule 14: searched once, `npm search pdf table extract` (unpdf, pdf.js-extract, pdf-parse, pdf2-like, extract-pdf, @firecrawl/pdf-inspector and others). None finds tables by the rules of the design with a place for each cell and an answer for "not certain". `officeparser`'s `rulings.js` (MIT) was read and not used: drawn rules may only confirm a table, and nothing here needs that. Nothing copied, no dependency added, no row in `THIRD_PARTY.md`.

Design gaps:
- 10.1 says a table goes on when the next page's first texts fall into its ranges. That alone takes rows for a header after an uncertain table, and gives cut cells; the stricter rules are in `docs/DECISIONS.md`.
- The made-up `text` PDFs hold no table that is found, so they do not test the rows of found tables; TIMPU1S10, which counts over all formats, should not read them as proof of found rows.

UI: none built, none deferred.
