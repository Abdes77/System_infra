# TIMPU1S08 · PDF: tables

## Outcome

Clean tables in a PDF come out as `FoundTable`s with a place for every cell, and everything else stays lines. A cell in the wrong column
would go into a customer's data without a model or a person having a reason to doubt it, so the rule is: never a wrong cell in preference to a missed table. When unsure, it is
not a table.

## Read

- docs/design/part-40-documents.md: 10.1 ("PDF tables" is the rule, "Going on", `FoundTable`, `DocNotice`), D2, section 9 (KIMP31); docs/design/part-40.md 14.1
- autobuild/SPEC.md: Q40.404, Q40.410, Q40.411, "Corrections", 3
- packages/intake-docs/src/pdf/**, src/columns.ts, collect.ts; test/pdf-write.ts, test/pdf-lines.test.ts

## Owns

- packages/intake-docs/src/pdf/tables.ts (and files beside it), src/pdf/lines.ts, resume.ts and read-pdf.ts where tables are taken out first,
  test/pdf-tables.test.ts, docs/DECISIONS.md, THIRD_PARTY.md (only for a copied part)

## Interfaces

- `TABLE_RULES`, one exported frozen constant with every number of 10.1 (rows 3, columns 2, filled 0.8, and any tolerance you add, each with its unit and reason).
- Tables are looked for in the runs of a page before columns of prose are split (TIMPU1S07B): two columns of prose must not become a table, nor a table be read as prose.
- A cell wrapped over lines: the further line has runs in some columns only and stands closer than the table's row distance; its text is joined with one space, its place is the box
  around all its lines. If it cannot be told from a new row, the table is uncertain.
- A run that spans two columns' ranges (a section heading inside the table, a total line) is not a cell: the table ends there, or, when rows of the same ranges go on after it, is uncertain. Do not
  guess that it is a category.
- Pages: a table goes on when the next page's first runs, after running heads and page numbers (short lines at the edge of the page, equal but for a number on neighbouring pages), fall into the same ranges.
  A repeated header is dropped. The places name the page of each value; `FoundTable.page` is the first one. Running heads themselves stay lines.
- Calls: `resume` holds the ranges, header and number of a table that reaches the end of the last page read, and up to two rows there that are not yet a table (they are then in neither `lines` nor `tables` of this call). The next call gives the rest as a
  `FoundTable` with the same `number` and `continues: true`, `columns` equal, a repeated header dropped; the pending rows become the start of a table or lines. A table once given stays one: a page that breaks its rules ends it, and its rows are lines.
  Within one call a table over pages is one `FoundTable`. A page that was not read (`page_unread`) ends an open table. What does not fit into 16 kB: the open table ends there, pending rows become lines with `table_uncertain`. A line each in docs/DECISIONS.md.
- More than 50 columns or 50 tables of D14 are the caller's limits, not this package's. Uncertain: all its rows are lines, one notice `table_uncertain` per table with its page and the count of rows.

## Done when

- `pdf-tables.test.ts`: for each rule of 10.1 a case just inside and one just outside; a numeric first row; numbers set to the end; an empty column; 79 % and 81 % filled; two tables on a page; a table
  beside prose; prose in two columns; wrapped cells; a section heading inside; a total line; three pages with a repeated header, without one, with page numbers; a table over a call's end in calls of 1, 2 and 25 pages, the parts of one `number` joined being equal to one call over all pages; the two documents of `documents/borders/`; a `resume` turned to JSON text and back
- over **all** made-up PDFs: 0 wrong cells. In `clean`, a found table is compared cell by cell with the expected one. In `text`, each row of a found table must hold only values of one expected row, or be a row that
  the document really prints as such. In `clean`, at least 90 % of the tables are found whole (counted over all formats in TIMPU1S10; here over the PDFs, printed)
- 100 seeded small changes of the clean pages' runs (a shift of up to 3 points, a run left out, two runs swapped): never a cell in a wrong column
- the full `pnpm verify` was run and its line is in the report (gate note); `Rule 14:` and `Design gaps:` (or "none") are in the report

## Out of scope

- What the columns mean; tables in pictures; Word, HTML and text tables (done).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right.
Make the code satisfy them. Change one only when the document itself, looked at, shows that the expected
result is wrong; then change its data or the script and run the script again, never the expected file by hand, and write a
line `Expected changed: <id>, <what>, <why>` in the report (the gate asks for it). The reviewer checks each.

## Do not change

Everything outside the paths of "Owns".

## Rules of this package

- Node only; the child process of TIMPU1S01B loads the source with plain `node`, so erasable TypeScript: no `enum`, `namespace` or
  parameter properties; `import type`; relative imports end in `.ts`. `src/index.ts` exports by name.
- `src` imports its own files and the packages of `packages/intake-docs/package.json`; no workspace package.
  `packages/intake`, `packages/intake-files` and `packages/server/src/intake` belong to tracks running now:
  never create, change or import them.
- `src` holds no `fetch`, `node:module`, `node:http(s)`, `node:net` or `node:worker_threads`, and
  `node:child_process` in `src/process/host.ts` only (checks `egress-only`, `script-sandbox`); the words deal, contact, company, companies are no identifier and no string in `src`
  (check `no-crm-code`); the text of a call of eval stands in no file of the package, tests and `.html`
  included (check `no-eval`: put such a fixture together from two strings).
- Bad input never throws out of a public function that returns a `DocResult`. `detail` and every error
  message hold no text of the document.
- Every test file starts with the line `// @vitest-environment node` (so `vitest.config.ts` stays as it is).
  No skip, only, todo, retry or own time limit. Each test takes under 2 s alone (the limit is 5 s, and
  verify loads the machine). Time budget: all test files of the package together at most 75 s, the 1,000
  damaged files of TIMPU1S11 at most 35 s of them; `pdf-tables.test.ts` at most 5 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S08: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Search once for a table finder that gives positions (npm: `pdf table extract`); the design's rules decide what is a table, so a package that guesses more does not fit. `rulings.js` of `officeparser` (MIT) reads drawn rules; they may confirm a table, never make one. If you find a fitting piece this brief does not name (installed package first, then the npm
registry, then GitHub; MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL over its whole
dependency tree; nothing from n8n or the projects `CLAUDE.md` names), use it. A copied file or function
gets its row in `THIRD_PARTY.md` (in every step you may add one) and keeps its notice. The report has a line `Rule 14:`: what was
searched, what was used.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs this step's checks in autobuild/plan.json (read them; run each with `sh -c` from the
repository root before you report), among them `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`. It does not run the full `pnpm verify`: that passes the 1,000 s limit on time alone on this
4-CPU container (1,150 to 1,570 s). You run it once, last, when all else passes:
`pg_ctlcluster 16 main start`, then `pnpm verify` in the background to its end; then
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S08.json`. The report states its true exit code in one of
exactly two forms, on a line of its own:

- `Verify: exit 0 in <s> s`
- `Verify: exit 1 in <s> s, only packages/server/test/limits/import-start.test.ts failed (main, pull request 103)`,
  with vitest's output of that file below it. This test is red on `main` on a fresh database (404
  NOT_FOUND) and pull request 103 repairs it. Do not repair, change or skip it, and do not start the
  run or the step again because of it. The gate accepts this form only when no other file failed.

Any other red run is not done: repair a test of this package; for a test of another package this step does
not touch, run that file alone, note it, and run the whole once more. Never write an exit code the run did
not have. Leave no process running. The reviewer runs the plan's checks, and the full `pnpm verify` again
only when the review changed a file under `packages/intake-docs/src` (same two forms).
