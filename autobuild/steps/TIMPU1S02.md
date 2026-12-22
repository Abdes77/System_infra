# TIMPU1S02 · The made-up documents: data, script, groups `clean` and `text`

## Outcome

34 documents a small business could really hand over, with the exact result a perfect reader gives, so that
every reader of the track, and the model tracks after it, are measured against files nobody tuned to the
code. All people, companies, addresses and numbers are invented. The files are committed; the tests read
them and never start a browser.

## Read

- docs/design/part-40-documents.md: section 9 ("The evaluation set"), 10.1; docs/design/part-40.md 14.1
- autobuild/SPEC.md: Q40.413
- packages/intake-docs/src/types.ts, src/testing/index.ts; tools/print/renderer.mjs lines 1 to 40

## Owns

- packages/intake-docs/tools/make-documents.mjs (and files beside it), packages/intake-docs/documents/**,
  packages/intake-docs/src/testing/**, packages/intake-docs/test/documents.test.ts,
  docs/DECISIONS.md, THIRD_PARTY.md (only for a copied file)

## Interfaces

- `documents/data/*.json` (invented data), `documents/files/<id>.<ext>`, `documents/expected/<id>.json` (one
  `ExpectedDocument`), ids `clean-01`, `text-01`. The testing entry gains `madeUpDocuments(): ExpectedDocument[]`
  (sorted by id) and `documentBytes(document): Uint8Array`.
- The whole set of 60, so that TIMPU1S03 adds up with you (en / sv / de / ar):

| Group | Count | en | sv | de | ar | Files | Without rows |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| `clean` | 10 | 5 | 3 | 1 | 1 | 6 PDF, 2 Word, 2 HTML | 0 |
| `text` | 24 | 12 | 8 | 2 | 2 | 10 PDF, 5 Word, 5 e-mail, 4 pasted (text or HTML) | 3 |
| `scan` | 14 | 7 | 5 | 2 | 0 | S03 | 1 |
| `photo` | 8 | 4 | 2 | 1 | 1 | S03 | 1 |
| `hand` | 4 | 2 | 2 | 0 | 0 | S03 | 0 |

- Two further PDFs stand outside the 60, in `documents/borders/` with their expected results: a table over the pages 25 and 26 with a
  repeated header, and one whose header and first data row are the last two rows of page 25 (Q40.411; `pagesPerCall` is 25; TIMPU1S08 reads them; keep the other pages nearly empty).
- `clean` holds at least: a table over 3 pages with a repeated header; one with page numbers and a running
  head between its parts; one with cells wrapped over two lines; one with some empty cells (under 20 %); one with
  numbers set to the end of the column; a document with two tables; a Word and an HTML table with merged
  cells. `text`: price lists with section headings and wrapped lines, customer lists as paragraphs, menus, prose
  e-mails and pasted text, a letter; at least two in two columns of prose.
- Printing: Chromium at `/opt/pw-browsers/chromium` (checked: `--headless --no-sandbox --print-to-pdf` works,
  under a second a file; or Playwright's `chromium` as the renderer does). Fonts as data URLs from
  packages/ui/src/fonts (Manrope for Latin, Alexandria for Arabic; their rows are in THIRD_PARTY.md), not the
  container's own. Chromium writes such fonts as Type 3, one text item per glyph, Arabic from left to right in
  presentation forms: so documents of a second producer are wanted too. LibreOffice is here (`soffice --headless
  --convert-to pdf` works, 1 s): make at least 4 of the 16 PDFs from the Word file of the same data with it.
- Expected values are written from the data, never read from the output of the package's own readers. The
  script fills `page` (and for a PDF `box`) by finding each value in the printed file with `pdfjs-dist` and stops with an
  error naming the document when a value is not there: so a cut or overprinted value is found here.
- `node packages/intake-docs/tools/make-documents.mjs` writes all; `--only <id>` one; `--check` makes all in
  `.tmp/intake-docs-check/`, compares the expected files with the committed ones and exits 1 on a difference,
  changing nothing in the repository. No clock and no `Math.random`: a fixed seed. JSON is written the way
  `biome check` wants it (run `biome format --write` on the folder as the script's last act).
- E-mail addresses end in `example.com` (or `.example`); telephone numbers come from ranges reserved for fiction
  (UK 020 7946 0000 to 0999, US 555-0100 to 0199, Sweden 070-174 06 05 to 74, 08-465 004 00 to 99; for others use
  these), with the source in a comment.
- Styles in the script use logical names (`text-align: end`, `margin-inline`): the check `logical-css` reads packages/**.
- Size: these 34 files at most 3 MB together (the 60: 12,000,000 bytes).

## Done when

- `node packages/intake-docs/tools/make-documents.mjs --check` exits 0 on a second run
- `documents.test.ts` passes: counts per group, language and kind of the table above for the groups that exist; unique
  ids; every `SourceTable` keeps the rules of 14.1; `places` has the shape of `rows`; every file is there, is of its
  kind by its bytes, and none is unnamed; every value of a text file, e-mail, HTML or Word document stands in its
  decoded text; addresses and numbers are of the allowed ranges; the folder's size
- you looked at each PDF once as a picture (`pdftoppm -r 60 -png` into `.tmp/`): nothing cut, overlapping or empty
- the report has `Rule 14:` and the full `pnpm verify` line (gate note)

## Out of scope

- The groups `scan`, `photo`, `hand` and the counting (TIMPU1S03); any reader.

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
  damaged files of TIMPU1S11 at most 35 s of them; `documents.test.ts` at most 3 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S02: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

The Chromium start is in tools/print/renderer.mjs and tools/e2e/browser.mjs, the way to write an Office zip with `fflate` in packages/print/src/xlsx.ts (read them; a package may not import another). If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S02.json`. The report states its true exit code in one of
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
