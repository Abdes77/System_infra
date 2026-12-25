# TIMPU1S08 · PDF: tables

## Outcome

Clean tables in a PDF come out as `FoundTable`s with a place for every cell, and everything else stays lines. A cell in the wrong column
would go into a customer's data without a model or a person having a reason to doubt it, so the rule is: never a wrong cell in preference to a missed table. When unsure, it is
not a table.

## Read

- docs/design/part-40-documents.md: 10.1 ("PDF tables" is the rule, "Going on", `FoundTable`, `DocNotice`), D2, section 9 (KIMP31); docs/design/part-40.md 14.1
- autobuild/SPEC.md: Q40.404, Q40.410, Q40.411, "Corrections", 3
- packages/intake-docs/src/pdf/**, src/columns.ts, collect.ts; test/pdf-write.ts, test/pdf-lines.test.ts
- notes for you: autobuild/reports/TIMPU1S01B.review.md (its last point: a table kept in `rest` when the last page is given is lost in silence) and TIMPU1S02.md (`borderDocuments()`); also what `grep -n TIMPU1S08 autobuild/reports/*.md` finds in the reports from TIMPU1S06 on
- autobuild/reports/TIMPU1S07B.review.md: a table of 5 or more rows whose every column is text of 3 or more words is still read column by column; this step takes such tables out before `pageLines`, with a case

## Owns

- packages/intake-docs/src/pdf/tables.ts (and files beside it), src/pdf/lines.ts, resume.ts and read-pdf.ts where tables are taken out first, src/collect.ts and src/process/parent.ts where a table's parts are joined,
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
  Within one call a table over pages is one `FoundTable`: the parent's side joins its parts (`parent.ts`). A page that was not read (`page_unread`) ends an open table. What does not fit into 16 kB: the open table ends there, pending rows become lines with `table_uncertain`. A line each in docs/DECISIONS.md.
- More than 50 columns or 50 tables of D14 are the caller's limits, not this package's. Uncertain: all its rows are lines, one notice `table_uncertain` per table with its page and the count of rows.

## Done when

- `pdf-tables.test.ts`: for each rule of 10.1 a case just inside and one just outside; a numeric first row; numbers set to the end; an empty column; 79 % and 81 % filled; two tables on a page; a table
  beside prose; prose in two columns; wrapped cells; a section heading inside; a total line; three pages with a repeated header, without one, with page numbers; a table over a call's end in calls of 1, 2 and 25 pages, the parts of one `number` joined being equal to one call over all pages; the two documents of `documents/borders/`; a `resume` turned to JSON text and back
- over **all** made-up PDFs: 0 wrong cells. In `clean`, a found table is compared cell by cell with the expected one. In `text`, each row of a found table must hold only values of one expected row, or be a row that
  the document really prints as such. In `clean`, at least 90 % of the tables are found whole (counted over all formats in TIMPU1S10; here over the PDFs, printed)
- 100 seeded small changes of the clean pages' runs (a shift of up to 3 points, a run left out, two runs swapped): never a cell in a wrong column
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included; `Design gaps:` may say "none"

## Out of scope

- What the columns mean; tables in pictures; Word, HTML and text tables (done).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right; make the code satisfy them.
Change one only when the document itself, looked at, shows that the expected result is wrong: change its data or the script and run the script
again, never the expected file by hand, with the report line `Expected changed: <id>, <what>, <why>`. The reviewer checks each.

## Do not change

Everything outside the paths of "Owns".

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Rules of this package

- **Nothing the package ships starts a process before TIMPU1S14**: no file of `src` names `child_process`, a thread or a cluster, and nothing
  goes where a check does not look. The owner allowed one file, `src/process/host.ts` (22 December 2026); TIMPU1S14 alone adds it. Readers run inside
  the entry of TIMPU1S01B; tests start it with `test/node-runner.ts`. `tools/checks/**` stays as it is.
- `src` runs with plain `node` in the reading process: erasable TypeScript (no `enum`, `namespace`, parameter properties), `import type`,
  relative imports ending in `.ts`. It imports its own files and the packages of its `package.json`, never a workspace package;
  `packages/intake`, `packages/intake-files` and `packages/server/src/intake` belong to other tracks: never create, change or import them.
- Checks that bite: `egress-only` (no `fetch` call, `node:http(s)`, `node:net`, `node:module` in `src`); `no-crm-code` (deal, contact, company,
  companies are no identifier and no string in `src`); `no-eval` (the text of a call of eval stands in no file, tests and `.html`
  included: put such a fixture together from two strings).
- Bad input never throws out of a public function that returns a `DocResult`; `detail` and errors hold no text of the document.
- Every test file starts with `// @vitest-environment node` (`vitest.config.ts` stays as it is). No skip, only, todo or retry. A time limit
  of its own only for a test or hook that starts a reading process: `SPAWN_TIMEOUT` = 70_000, as docs/DECISIONS.md allows
  (`grep -n -A8 '^## Tests that start an entry' docs/DECISIONS.md`); it never hides a slow reader, whose limits of 10.1 stay. Never assert a wall-clock time in
  vitest: print it, the gate reads it. Fixtures of one test file go to one reading process (`readMany`), each read once.
- Time: all test files of the package together at most 100 s, hooks counted; `pdf-tables.test.ts` at most 5 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S08: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

Search once for a table finder that gives positions (npm: `pdf table extract`); the design's rules decide what is a table, so a package that guesses more does not fit. `packages/intake-docs/node_modules/officeparser/dist/parsers/pdf/rulings.js` (MIT) reads drawn rules; they may confirm a table, never make one. Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S08
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S08
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S08          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S08.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S08.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
