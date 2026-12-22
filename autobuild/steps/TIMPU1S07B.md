# TIMPU1S07B · PDF: lines, columns of prose, and going on where a call stopped

## Outcome

`readDocument` reads PDFs: visible runs become lines in the order a person reads them, each with its number, page and box, and a
long document is read over several calls that together give exactly what one call would. The model tracks cite these line
numbers, so the same line has the same number whoever reads it.

## Read

- docs/design/part-40-documents.md: 10.1 (types, "PDF lines", "Going on", "Its own process"), D10; autobuild/SPEC.md: Q40.403, Q40.410, Q40.411, "Corrections", 1 and 3
- packages/intake-docs/src/pdf/**, src/process/**, src/reader.ts, collect.ts, core.ts; test/pdf-write.ts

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
- `resume.ts`: the state after a page: next page, line and table number, characters so far (`maxChars` is of the document), and room for TIMPU1S08's open table and rows. Plain JSON, at most 16 kB, checked field by field when it comes back.
- `read-pdf.ts`: from the state, up to `pagesPerCall` pages; after each page it sends the page's part and the state (`emitPage`), so the parent can end the call at `maxMs` or go on after a killed page. The result's `resume` is the state after the last page read, `null` when the document is at its end.
- A page that `pdfjs-dist` cannot read inside a readable document is `empty` with the notice `page_unread`, as a killed one, but does not count to the three; when no page of the document's first call can be read: `corrupt`.
- Lines of `picture` pages: none.

## Done when

- `pdf-lines.test.ts`: order in two and three columns, a heading over them, 4 lines side by side (no split), a right-to-left page in two
  columns, mixed directions in a line, superscripts, roles, boxes; a document of several pages read in calls of 1, 2 and 25 pages gives equal lines, numbers and notices
  as one call; through `readDocument`: a small `maxMs` gives the pages read and a `resume` that goes on without a gap; a page that holds the process too long is `page_unread` and the pages after it are read; an aborted signal gives `time`
- over the made-up PDFs without tables: every expected value stands in one line, or in two neighbouring ones where the data wraps it, and the box of the line holds it on the page
- `encrypted`, `corrupt`, `empty`, `too_many_pages` come out of `readDocument` for a PDF
- ms per page for lines is printed as `Speed lines: <ms> ms a page`
- the full `pnpm verify` was run and its line is in the report (gate note); `Rule 14:` is in the report

## Out of scope

- Tables: until TIMPU1S08 every table's rows are lines.

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right.
Make the code satisfy them. Change one only when the document itself, looked at, shows that the expected
result is wrong; then change its data or the script and run the script again, never the expected file by hand, and write a
line `Expected changed: <id>, <what>, <why>` in the report (the gate asks for it). The reviewer checks each.

## Do not change

Everything outside the paths of "Owns"; the hidden-text rules of TIMPU1S07 (a mistake found there is repaired with a case and named in the report).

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
  damaged files of TIMPU1S11 at most 35 s of them; `pdf-lines.test.ts` at most 4 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S07B: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Finding columns of prose by their gutter is done in `node_modules/officeparser/dist/parsers/pdf/textLayout.js` (MIT, 2,585 lines) with other rules; read it for its cases, copy only a part that does design 10.1's rule (with its `THIRD_PARTY.md` row). If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S07B.json`. The report states its true exit code in one of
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
