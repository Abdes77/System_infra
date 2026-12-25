# Spec of track TIMPU1: reading documents (`@erp/intake-docs`)

Part 40, documents (`docs/design/part-40-documents.md`; decisions D2 to D5, D8, D14; sections 9 and
10.1): the code that turns a PDF, a Word file, an e-mail, a web page's HTML or pasted text into
lines of text and tables, each with its place in the document, and a scanned page or a photo into
pictures of a fixed size. No model is called. The design holds the exact names, shapes and rules and
this spec points at them. Step ids are `TIMPU1S01` to `TIMPU1S13`. No migration, no online step, no
procedure, no screen. Branch `claude/final-build-timpu1`. Needs: nothing unmerged; the track starts
on `main` as it is. The chain rules of this track are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_D.md`.

Words: a *place* is a `Place`, a *line* a `DocLine`, a *found table* a `FoundTable`, a *band* a
`Band`, a *limit* a member of `DocLimits` (design 10.1). A *picture page* has no usable text.

## Where the track starts

- No package `packages/intake-docs` exists on any branch. New packages are listed in
  `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`; `packages/stock` is the example.
- In the catalog already: `pdfjs-dist` 6 (used by the root's tests only), `postal-mime`,
  `htmlparser2`, `file-type`, `fflate`. `@napi-rs/canvas` 1.2 is in the lockfile as `pdfjs-dist`'s
  optional dependency. Not installed: `officeparser`, and a reader of a picture's size from its
  header (`image-size` is the first candidate; its licence is checked in the first step).
- Patterns to read first: `packages/server/src/inbox/email/mime/parse.ts` (`postal-mime`),
  `packages/knowledge/src/html.ts` (`htmlparser2`, skipping hidden text),
  `packages/server/src/print/images.ts` (checking a picture's bytes).
- TIMPR (`@erp/intake-files`) reads spreadsheets on its own branch at the same time. Neither package
  imports the other; do not create or change `packages/intake-files` or `packages/intake`.
- Nothing uses the package yet: TIMPU2, TIMPU3 and TIMPU will.

## Requirements

- **Q40.400 The package.** `packages/intake-docs` (`@erp/intake-docs`), entry `src/index.ts`, Node
  only, a second entry `src/testing/index.ts` (`@erp/intake-docs/testing`) for Q40.413. The layout
  check lists it; the dependency rules let it import no workspace package, and let no app and no
  browser-side package import it. New npm packages go into the catalog after the first step
  confirmed job, upkeep and licence over the whole tree (`pnpm check:licences`). `officeparser` is
  installed without `tesseract.js` (a pnpm override); parsing a Word file is proven to work without
  it.
- **Q40.401 Shapes and result.** Every type, function, error and notice of design 10.1, word for
  word; `SourceTable`'s rules of `docs/design/part-40.md` 14.1. Bad input never throws.
- **Q40.402 The kind of a document** as design 10.1; `heic` for HEIC and HEIF; a spreadsheet, a zip
  or any other kind is `unknown_format`.
- **Q40.403 PDF lines.** As design 10.1: runs, lines, columns of prose, right-to-left text, each
  line's box. `encrypted` for a file that needs a password. `standardFontDataUrl` and the character
  maps are given from the package's own copy in `pdfjs-dist`, so nothing is fetched.
- **Q40.404 PDF tables.** The rules of design 10.1 with their numbers in one exported constant,
  `TABLE_RULES`: a table over several pages, a repeated header, a wrapped cell, an uncertain table
  given as lines with `table_uncertain`. Never a wrong cell in preference to a missed table.
- **Q40.405 Word.** Paragraphs, headings, list items, tables with row and column spans, a table in a
  table as lines; tracked deletions left out, insertions kept. Hidden text is removed before
  parsing: the runs whose own properties or whose style says `vanish`, found with `htmlparser2` in
  XML mode. The unpacked size and entry count are checked with `fflate` before `officeparser` gets
  the file, and its own limits are set to the same values.
- **Q40.406 E-mail.** Subject and body; the HTML body when it holds a table, else the plain body;
  attachments with their bytes, at most 50 and `maxBytes` together, the rest `attachment_skipped`;
  an attached message is an attachment, not opened. No remote content is fetched.
- **Q40.407 HTML and pasted text.** HTML as design 10.1 and D8, with scripts, styles and comments
  dropped; text with its found tables; encodings other than UTF-8 by byte order mark, else UTF-8
  with `encoding_guessed` when bytes are invalid.
- **Q40.408 Hidden text.** Every form D8 lists, each with a fixture; nothing of it in a line, a
  table or a notice's `detail`; the notice `hidden_text` with page and count. A scan with an
  invisible text layer is a picture page.
- **Q40.409 Picture pages and drawing.** `DocPage.kind`; `drawPage`, `cutBands`, `wholeImage`,
  `cropPlace` with the sizes of D5; photos turned upright by their mark; no metadata of the original
  in any output; `picture_too_large` from the header before decoding (also for pictures inside a
  PDF, by `pdfjs-dist`'s own limit). `toPage` is exact within 2 pixels for every turn.
- **Q40.410 Places.** For every value of a found table and every line, the place leads back to the
  same text: checked over all fixtures by reading the document again at the place.
- **Q40.411 Continuing.** `fromPage` with the numbers of the call before gives the same lines and
  tables as one call over all pages, and the same line numbers.
- **Q40.412 Limits and hostile files.** Each member of `DocLimits`, checked before the memory it
  protects is used; `maxMs` and `signal` looked at between pages and between drawing steps.
  Fixtures: a zip bomb as Word file, a PDF with a million objects, a page 100,000 points wide, a
  picture whose header lies about its size, a deeply nested HTML, an e-mail of 10,000 parts. 1,000
  damaged files made from the fixtures by a fixed seed. The suite also runs with Node's
  `--disallow-code-generation-from-strings`, and with every network call failing the test.
- **Q40.413 The made-up documents.** The 60 documents of design section 9 with their expected
  tables, values and places, made by `packages/intake-docs/tools/make-documents.mjs` from data files
  of invented companies and people (`example.com` addresses, telephone numbers from ranges reserved
  for fiction). PDFs and drawn pages through the installed Chromium, Word files with `fflate`,
  damage to scans with the canvas and a fixed seed. The files are committed, together at most 12 MB;
  running the script again gives the same expected data. The handwriting font has an allowed licence
  (a font under Apache-2.0; not the Open Font License, which is not on the list) and its
  `THIRD_PARTY.md` row.
- **Q40.414 The counting.** `scoreExtraction(expected, actual, documentText)` in the testing entry,
  exactly as design section 9 "Counting", with hand-worked cases for each of right, missing, wrong
  and invented, and for rows in another order.
- **Q40.415 Documents.** `docs/ARCHITECTURE.md`, `docs/HOWTO.md` (a new kind of document),
  `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (packages taken; no HEIC), `THIRD_PARTY.md` where due.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP11 exact reading | 0 wrong cells in tables found by code; at least 90 % of the clean tables found whole; 100 % of places lead to the value | `pnpm test packages/intake-docs` |
| KIMP12 hostile documents | 100 % end as the expected code; 0 exceptions; none over 5 s or 512 MB among 1,000 damaged files | `pnpm test packages/intake-docs` |
| Speed | reported: ms per page for lines and for drawing | the same, printed |

## What changes for people using the app

Nothing yet.

## Independent review

Step TIMPU1S12, by an agent that did not see the work, as someone who sends a hostile document: can
it stop or slow the process, make it fetch or run something, or get text a person cannot see into a
line or table? Opus at high, with its line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

None.

## Out of scope

The model (TIMPU2, TIMPU3); the server, storage and settings (TIMPU); spreadsheets, CSV, vCard, zip
(TIMPR); the kinds design section 1 leaves out; recognising text in pictures by code.

## Decisions taken by default

- When unsure whether lines are a table, they are not.
- If `officeparser` does not fit, the reader of design D3's fall-back is written, with its line in
  `docs/DECISIONS.md`; the step does not stop for it.
- No separate process or worker for parsing: limits and time checks between pages. If a damaged file
  breaks KIMP12's 5 s inside one page, the harden step puts the call in a `worker_threads` worker.

## Step outline

Tier and effort are suggestions. The gates follow `autobuild/CHAIN_D.md` and difference 8 of
`autobuild/CHAIN_C.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPU1S01 | Package and packages chosen | build | The skeleton, the types, the lists, catalog and override; each npm package tried on one file; the choice noted | opus, medium | opus, medium | Q40.400, Q40.401 |
| TIMPU1S02 | The made-up documents | build | The data, the script and the files of `clean` and `text`, expected results | opus, high | opus, medium | Q40.413 |
| TIMPU1S03 | Scans, photos, handwriting; the counting | build | The remaining groups; `scoreExtraction` with its cases | opus, high | opus, medium | Q40.413, Q40.414 |
| TIMPU1S04 | Kinds, pasted text and HTML | build | The kind of a document, text and HTML readers, hidden HTML | opus, medium | opus, medium | Q40.402, Q40.407, Q40.408 |
| TIMPU1S05 | E-mail | build | The reader with attachments | sonnet, high | opus, medium | Q40.406 |
| TIMPU1S06 | Word | build | Size check, hidden text removed, lines and tables with spans | opus, high | opus, medium | Q40.405, Q40.408 |
| TIMPU1S07 | PDF lines | build | Runs, lines, columns, right-to-left, hidden text, continuing | opus, high | opus, high | Q40.403, Q40.408, Q40.411 |
| TIMPU1S08 | PDF tables | build | `TABLE_RULES`, tables over pages, uncertain ones as lines | opus, high | opus, high | Q40.404 |
| TIMPU1S09 | Pictures | build | Picture pages, drawing, bands, crops, turning, metadata gone | opus, high | opus, high | Q40.409 |
| TIMPU1S10 | Places | test | The reading back of every place; repairs | opus, medium | opus, medium | Q40.410 |
| TIMPU1S11 | Limits and hostile files | build | The hostile fixtures, the 1,000 damaged files, no code run, no network | opus, high | opus, high | Q40.412 |
| TIMPU1S12 | Harden: independent review | harden | The reading above; findings repaired with a case each | opus, high | opus, high | all |
| TIMPU1S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; KIMP11, KIMP12 and the speed in the report; the lines of Q40.415 | sonnet, medium | sonnet, medium | Q40.415 |

Order: as numbered; S05 and S06 may run beside each other after S04.

## Corrections of 21 December 2026 (part of this spec; they win over the text above)

Accepted by the chain session, from `docs/design/part-40-documents-review.md` section 2; the shapes
are in section 10.1 of the design as it is now.

1. **Q40.412, Decisions.** `readDocument` and `drawPage` do their work in a child process of Node,
   killed by the parent, from the first reader on, not in the harden step; no `worker_threads`
   worker. Pattern: `packages/script-sandbox/src/local.ts`. The limits `maxPageMs` 5,000 and
   `maxMemory` 512 MB are new. A killed PDF page is `empty` with the new notice `page_unread` and
   reading goes on; after three the document answers `time`.
2. **Q40.405, Q40.407, Q40.412.** New limit `maxElements` 300,000 for Word and HTML, checked before
   parsing, in the package's own pass over the XML too; `officeparser`'s
   `decompressionLimits.maxXmlElements` gets the same value.
3. **Q40.401, Q40.411.** `resume` (opaque JSON, at most 16 kB) replaces `fromPage`, `firstLine` and
   `firstTable` of the input and `nextPage`, `nextLine` and `nextTable` of the result. `FoundTable`
   gains `number` and `continues`. A fixture: a table over the border of two calls, with a repeated
   header, and one whose first two rows end a call.
4. **Q40.405, Q40.407, Q40.408.** Hidden in Word is also: white on no shading, under 2 points,
   comments, `altChunk` parts. Hidden in HTML is also: a `<style>` rule with one tag, class or id.
   Headers, footers and notes of a Word file are visible: they become lines. In a PDF the colour and
   the drawing mode of text come from the page's operator list, not from its text content.
5. **KPIs.** KIMP11 is now KIMP31, KIMP12 is KIMP32 (the numbers are taken by the core). KIMP32
   reads "none over 5 s a page or 512 MB, and the host's event loop never held over 1 s".
6. **Q40.400.** Write in `docs/DECISIONS.md` that `officeparser`'s PDF reader was tried and why it
   is not used (finding E4). Its `engines` ask for Node 22.23.4 or later, the repository for 22.12:
   note it, or pin a version that asks for less.
