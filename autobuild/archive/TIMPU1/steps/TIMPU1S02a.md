# TIMPU1S02a · The made-up documents: script, group `clean`, and the borders between calls

## Outcome

The script that makes the made-up documents, the 10 of group `clean` and the 2 for the border between calls: files a small business could really
hand over, with the exact result a perfect reader gives, so that every reader of the track, and the model tracks after it, are measured against files nobody tuned to the
code. All people, companies, addresses and numbers are invented. The files are committed; the tests read
them and never start a browser.

## Read

- docs/design/part-40-documents.md: section 9 ("The evaluation set"), 10.1; docs/design/part-40.md 14.1
- autobuild/SPEC.md: Q40.413
- packages/intake-docs/src/types.ts, src/testing/index.ts; tools/print/renderer.mjs lines 1 to 40

## Before you start

TIMPU1S02 built this step completely and stopped at one line: `test/shapes.test.ts` still said the testing entry exports nothing.
Apply its work with `git apply autobuild/failed/TIMPU1S02.patch` (its report, if the patch holds one, is autobuild/reports/TIMPU1S02.md),
extend the list in `test/shapes.test.ts` to the names the entry now exports, check the work against this brief, and write the report
of this step. Do not build it anew. The third export `borderDocuments()` is accepted.

## Owns

- packages/intake-docs/tools/make-documents.mjs (and files beside it), packages/intake-docs/documents/**,
  packages/intake-docs/src/testing/**, packages/intake-docs/test/documents.test.ts, test/shapes.test.ts (the list of exports),
  docs/DECISIONS.md, THIRD_PARTY.md (only for a copied file)

## Interfaces

- `documents/data/*.json` (invented data), `documents/files/<id>.<ext>`, `documents/expected/<id>.json` (one
  `ExpectedDocument`), ids `clean-01`, `text-01`. The testing entry gains `madeUpDocuments(): ExpectedDocument[]`
  (sorted by id) and `documentBytes(document): Uint8Array`.
- The whole set of 60, so that TIMPU1S03 adds up with you (en / sv / de / ar):

| Group | Count | en | sv | de | ar | Files | Without rows |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| `clean` | 10 | 5 | 3 | 1 | 1 | 6 PDF, 2 Word, 2 HTML | 0 |
| `text` | 24 | 12 | 8 | 2 | 2 | S02B: 10 PDF, 5 Word, 5 e-mail, 4 pasted (text or HTML) | 3 |
| `scan` | 14 | 7 | 5 | 2 | 0 | S03 | 1 |
| `photo` | 8 | 4 | 2 | 1 | 1 | S03 | 1 |
| `hand` | 4 | 2 | 2 | 0 | 0 | S03 | 0 |

- Two further PDFs stand outside the 60, in `documents/borders/` with their expected results: a table over the pages 25 and 26 with a
  repeated header, and one whose header and first data row are the last two rows of page 25 (Q40.411; `pagesPerCall` is 25; TIMPU1S08 reads them; keep the other pages nearly empty).
- `clean` holds at least: a table over 3 pages with a repeated header; one with page numbers and a running
  head between its parts; one with cells wrapped over two lines; one with some empty cells (under 20 %); one with
  numbers set to the end of the column; a document with two tables; a Word and an HTML table with merged
  cells.
- Printing: Chromium at `/opt/pw-browsers/chromium` (checked: `--headless --no-sandbox --print-to-pdf` works,
  under a second a file; or Playwright's `chromium` as the renderer does). Fonts as data URLs from
  packages/ui/src/fonts (Manrope for Latin, Alexandria for Arabic; their rows are in THIRD_PARTY.md), not the
  container's own. Chromium writes such fonts as Type 3, one text item per glyph, Arabic from left to right in
  presentation forms: so documents of a second producer are wanted too. LibreOffice is here (`soffice --headless
  --convert-to pdf` works, 1 s): make at least 2 of the 6 PDFs from the Word file of the same data with it.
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
- The script must be easy to extend: TIMPU1S02B adds 24 documents as data and layouts, TIMPU1S03 the damaged pictures. It also writes the Word files (`fflate`); e-mail, text and HTML writers come with S02B unless `clean` needs them.
- Size: `clean` and `text` together at most 3,000,000 bytes, so these at most 1 MB.

## Done when

- `node packages/intake-docs/tools/make-documents.mjs --check` exits 0 on a second run
- `documents/borders/` holds the two PDFs and their two expected files; `documents.test.ts` passes: counts per group, language and kind of the table above for the groups that exist; unique
  ids; every `SourceTable` keeps the rules of 14.1; `places` has the shape of `rows`; every file is there, is of its
  kind by its bytes, and none is unnamed; every value of a text file, e-mail, HTML or Word document stands in its
  decoded text; addresses and numbers are of the allowed ranges; the folder's size
- you looked at each PDF once as a picture (`pdftoppm -r 60 -png` into `.tmp/`): nothing cut, overlapping or empty
- the commands of the gate note pass and the report has its lines

## Out of scope

- The group `text` (TIMPU1S02B); `scan`, `photo`, `hand` and the counting (TIMPU1S03); any reader.

## Do not change

Everything outside the paths of "Owns".

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Rules of this package

- **Nothing the package ships starts a process** (decision of the chain session, 21 December 2026): no file of `src` names
  `child_process`, a thread or a cluster, and nothing goes where a check does not look. Readers run inside the entry of TIMPU1S01B;
  tests start it with `test/node-runner.ts`. `tools/checks/**` stays as it is.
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
- Time: all test files of the package together at most 100 s, hooks counted; `documents.test.ts` at most 3 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S02a: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

The Chromium start is in tools/print/renderer.mjs and tools/e2e/browser.mjs, the way to write an Office zip with `fflate` in packages/print/src/xlsx.ts (read them; a package may not import another). Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S02a
    node autobuild/steps/timpu1-checks.mjs docs TIMPU1S02a
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S02a
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S02a          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

No full `pnpm verify` in this step, unless you change a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`. Then, last:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S02a.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S02a.json    # only after "exit 0"

and the report line `Verify: exit 0 in <s> s`. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
