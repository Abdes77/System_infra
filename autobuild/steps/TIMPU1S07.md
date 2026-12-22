# TIMPU1S07 · PDF: opening, and what a person can see on a page

## Outcome

For each page of a PDF the package knows its size, its kind and its **visible** text runs with place, size and direction; what a person
cannot see is counted and gone before anything looks for lines or tables. This is the place where a document could
speak to a model behind the customer's back, so it is a step of its own (the spec's TIMPU1S07 is split: this step decides what is visible,
TIMPU1S07B builds lines from it).

## Read

- docs/design/part-40-documents.md: 10.1 ("PDF lines", "Picture page", limits), D8, D14; autobuild/SPEC.md: Q40.403, Q40.408, Q40.409 (`DocPage.kind`), "Corrections", 4
- packages/intake-docs/src/reader.ts, collect.ts, assets.ts, limits.ts
- the `officeparser` files named under "Existing code first"

## Owns

- packages/intake-docs/src/pdf/open.ts, runs.ts, visible.ts (and files beside them in `src/pdf/`),
  test/pdf-runs.test.ts, test/pdf-write.ts (a small writer of PDF bytes for tests), docs/DECISIONS.md, THIRD_PARTY.md

## Interfaces

- `open.ts`: `openPdf(bytes, limits)` → the document or a `DocErrorCode`; always destroys the loading task. `getDocument` with
  `pdfjs-dist/legacy/build/pdf.mjs`, a **copy** of the bytes (it takes them over), the folders of `assets.ts`, `cMapPacked: true`,
  `useWorkerFetch: false`, `useSystemFonts: false`, `isEvalSupported: false` where the version knows it, `maxImageSize: limits.maxPixels`,
  `enableXfa: false`, `verbosity: 0`. `PasswordException` → `encrypted` (a file that opens without a password is read); more than `maxPages` →
  `too_many_pages`; anything else that does not open → `corrupt`; no pages → `empty`.
- `runs.ts`: `interface TextRun { text: string; box: { x0; y0; x1; y1 }; height: number; baseline: number; dir: 'ltr' | 'rtl' }` in points of the
  **upright** page from its top left corner (`/Rotate` and a page box that does not start at 0 taken into account), and
  `readPage(pdf, page): Promise<{ width; height; kind: DocPage['kind']; runs: TextRun[]; hidden: number; pictures: number }>`.
  `width` and `height` are the upright page's points.
- Seen on files of this container: Chromium writes each glyph of its fonts as an item of its own; Arabic comes from left to right on the page in
  presentation forms (`ﻠ` for `ل`), inside `ReversedChars` marks; `pdfjs-dist` puts an item of one space into a gap; it leaves out text outside the page without a word,
  so hidden text is counted from the operator list, not from `getTextContent`.
- Joining by 10.1: the same baseline within 0.3 of the text height and a gap under 1.5 spaces are one run, with a space where the gap is one. Right-to-left runs are given in
  logical order, numbers inside them keeping theirs, and Arabic presentation forms and Latin ligatures (`ﬁ`) as their plain letters (`normalize('NFKC')` on
  those characters only, never on the whole text).
- Hidden (each a reason in one list, exported for the tests): rendering mode 3 or 7; under 2 points as drawn (font size through both matrices); outside the page or outside the
  crop box; near-white (each channel at least 240) where what lies under it is near-white too, so white text on a dark bar is kept: look at filled
  shapes drawn before it, or draw the page once and look at the pixels, but only for pages that hold near-white text; drawn with an opacity under 0.05; in a layer that is switched off. The
  notice `hidden_text` has the page and the count of characters, never the text. A pattern or a colour that cannot be read counts as visible.
- Kind: `picture` when fewer than 20 visible characters and pictures over at least half of the page (tiles of one scan taken together); then an invisible text layer over the
  picture is the scanner's own, gives no line and counts as hidden text; `empty` when neither text nor picture; else `text`. Pictures on a text page: notice `pictures_skipped`.
- A picture over `maxPixels` inside a PDF is dropped by `pdfjs-dist` with a warning only. A page left with nothing because of that must not come back as `empty` in
  silence: give `pictures_skipped` for it (`stopAtErrors: true` makes it an error you can see). Not reading its pixels at all is the point.

## Done when

- `pdf-runs.test.ts`, with PDFs written in the test: one case for each hidden form (hidden counted, visible neighbour kept), white on a dark bar kept, white on a picture kept;
  spacing inside a `TJ` array; all four `/Rotate` values and a shifted page box; two sizes on one baseline; Arabic with a number inside; ligatures; a password; an owner's password only; no pages; a broken cross-reference
- over the made-up PDFs: the text of every page's runs, spaces removed, holds every expected value of that page; pages of `scan` are `picture`, the one with an
  invisible layer included, none of its words given; none of the others is
- one page with 5,000 glyphs is read in under 300 ms alone (printed, not asserted)
- the full `pnpm verify` was run and its line is in the report (gate note); `Rule 14:` is in the report

## Out of scope

- Lines, columns of prose, continuing, the entry in `read.ts` (TIMPU1S07B); tables (S08); drawing for the caller (S09). Text under a drawn shape (D8's written limit).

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
  damaged files of TIMPU1S11 at most 35 s of them; `pdf-runs.test.ts` at most 4 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S07: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Taken: `pdfjs-dist`. Reading colour, rendering mode and place of each glyph from a page's operator list is solved in the installed `officeparser` (MIT): `node_modules/officeparser/dist/parsers/pdf/textGlyphs.js` (`collectGlyphs`), `pdfColor.js`, `geometry.js`, `pdfShapes.js`. Its `exports` do not open these files, so copy what you need, turned into erasable TypeScript, with its notice and a `THIRD_PARTY.md` row (version 8.9.1, MIT, changes). If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S07.json`. The report states its true exit code in one of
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
