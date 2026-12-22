# TIMPU1S07B · PDF: lines, columns of prose, and going on where a call stopped

## Outcome

`readDocument` reads PDFs: visible runs become lines in the order a person reads them, each with its number, page and box, and a
long document is read over several calls that together give exactly what one call would. The model tracks cite these line
numbers, so the same line has the same number whoever reads it.

## Read

- docs/design/part-40-documents.md: 10.1 (types, "PDF lines", "Going on", "Its own process"), D10; autobuild/SPEC.md: Q40.403, Q40.410, Q40.411, "Corrections", 1 and 3
- packages/intake-docs/src/pdf/**, src/process/**, src/reader.ts, collect.ts, core.ts; test/pdf-write.ts
- notes for you: autobuild/reports/TIMPU1S01B.review.md (its last point: `rest` with the last page) and TIMPU1S04.review.md (finding 3: `maxChars` in a later call); also what `grep -n TIMPU1S07B autobuild/reports/*.md` finds in the reports from TIMPU1S06 on

## Owns

- packages/intake-docs/src/pdf/lines.ts, columns.ts, resume.ts, read-pdf.ts, one entry in src/core.ts, test/pdf-lines.test.ts,
  docs/DECISIONS.md, THIRD_PARTY.md (only for a copied part)

## Interfaces

- `lines.ts`: `pageLines(page) → PageLine[]`, each with its runs, text, box (fractions of the upright page, 0 to 1) and role. Kept apart from
  numbering, so that TIMPU1S08 can take runs out of a page as a table **before** its lines are made and columns of prose are split.
- Runs of one baseline in order make a line, with one space between them; right-to-left lines join their runs from right to left. A gutter
  that runs over at least 5 lines splits columns of prose: the column where the text begins is read whole first (the right one on a page of right-to-left text); a heading over
  both columns comes before them. Without a gutter, lines go from top to bottom.
- Roles: `heading` for a line clearly larger than the page's usual text (the factor is a named constant you choose, noted in docs/DECISIONS.md), `item` for a line that starts with a list mark (`•`, `-`,
  `–`, `*`, `1.`, `a)`), else `text`. All numbers of this step stand in one exported constant, `LINE_RULES`.
- `resume.ts`: the state after a page: next page, line and table number, characters and cells so far (both limits are of the document), the count of ended pages that TIMPU1S01B's `parent.ts` keeps, and room for TIMPU1S08's open table and rows. Plain JSON, at most 16 kB, checked field by field when it comes back.
- `read-pdf.ts`: from the state, up to `pagesPerCall` pages; after each page it sends the page's parts and the state, so the parent can end the call at `maxMs` or go on after a killed page. The result's `resume` is the state after the last page read, `null` when the document is at its end.
- A page that `pdfjs-dist` cannot read inside a readable document is `empty` with the notice `page_unread`, as a killed one, but does not count to the three ended ones; when no page of the document's first call can be read: `corrupt`.
- Lines of `picture` pages: none.

## Done when

- `pdf-lines.test.ts`: order in two and three columns, a heading over them, 4 lines side by side (no split), a right-to-left page in two
  columns, mixed directions in a line, superscripts, roles, boxes; a document of several pages read in calls of 1, 2 and 25 pages gives equal lines, numbers and notices
  as one call; through `readDocument`: a small `maxMs` gives the pages read and a `resume` that goes on without a gap; a page that holds the process too long is `page_unread` and the pages after it are read, in calls of 1 and of 25 pages alike; an aborted signal gives `time`
- over the made-up PDFs without tables: every expected value stands in one line, or in two neighbouring ones where the data wraps it, and the box of the line holds it on the page
- `encrypted`, `corrupt`, `empty`, `too_many_pages` come out of `readDocument` for a PDF
- ms per page for lines is printed as `Speed lines: <ms> ms a page`
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- Tables: until TIMPU1S08 every table's rows are lines.

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right; make the code satisfy them.
Change one only when the document itself, looked at, shows that the expected result is wrong: change its data or the script and run the script
again, never the expected file by hand, with the report line `Expected changed: <id>, <what>, <why>`. The reviewer checks each.

## Do not change

Everything outside the paths of "Owns"; the hidden-text rules of TIMPU1S07 (a mistake found there is repaired with a case and named in the report).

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
- Time: all test files of the package together at most 100 s, hooks counted; `pdf-lines.test.ts` at most 4 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S07B: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

Finding columns of prose by their gutter is also done in `packages/intake-docs/node_modules/officeparser/dist/parsers/pdf/textLayout.js` (MIT, 2,585 lines) with other rules. Do not read it whole; `grep -n -i 'gutter\|function .*column'` shows its two or three functions, worth a look only when a case defeats design 10.1's rule. Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S07B
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S07B
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S07B          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S07B.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S07B.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
