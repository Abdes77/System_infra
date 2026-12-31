# TIMPU1S07 · PDF: opening, and what a person can see on a page

## Outcome

For each page of a PDF the package knows its size, its kind and its **visible** text runs with place, size and direction; what a person
cannot see is counted and gone before anything looks for lines or tables. This is the place where a document could
speak to a model behind the customer's back, so it is a step of its own (the spec's TIMPU1S07 is split: this step decides what is visible,
TIMPU1S07B builds lines from it).

## Read

- docs/design/part-40-documents.md: 10.1 ("PDF lines", "Picture page", limits), D8, D14; autobuild/SPEC.md: Q40.403, Q40.408, Q40.409 (`DocPage.kind`), "Corrections", 4
- packages/intake-docs/src/reader.ts, collect.ts, assets.ts, limits.ts, kind.ts
- notes for you: autobuild/reports/TIMPU1S01B.review.md and TIMPU1S04.review.md (their lists of what was left); `grep -n ligature autobuild/reports/TIMPU1S02a.md` (a drawn-together pair can come out with no text)
- the `officeparser` files named under "Existing code first"

## Owns

- packages/intake-docs/src/pdf/open.ts, runs.ts, visible.ts (and files beside them in `src/pdf/`),
  test/pdf-runs.test.ts, test/pdf-write.ts (a small writer of PDF bytes for tests), docs/DECISIONS.md, THIRD_PARTY.md
- the byte order mark only: src/kind.ts, a case in test/kind.test.ts

## Interfaces

- A PDF that starts with a UTF-8 byte order mark is `unknown_format` today (`kindOf` in src/kind.ts). `pdfjs-dist` opens such a file (tried with `clean-01`: 3 pages, all text), so repair it here: the mark, then `%PDF-`, is a PDF, whatever the hint. The bytes go to `openPdf` unchanged.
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
  shapes drawn before it, or draw the page once and look at the pixels, but only for pages that hold near-white text; drawn with an opacity under 0.05; in a layer that is switched off; covered by a picture that is drawn later and is not transparent (some scanners write their recognised text in normal mode and lay the page's picture over it). The
  notice `hidden_text` has the page and the count of characters, never the text. A pattern or a colour that cannot be read counts as visible.
- Kind: `picture` when fewer than 20 visible characters and pictures over at least half of the page (tiles of one scan taken together); then an invisible text layer over the
  picture is the scanner's own, gives no line and counts as hidden text; `empty` when neither text nor picture; else `text`. Pictures on a text page: notice `pictures_skipped`.
- A picture over `maxPixels` inside a PDF is dropped by `pdfjs-dist` with a warning only. A page left with nothing because of that must not come back as `empty` in
  silence: give `pictures_skipped` for it (`stopAtErrors: true` makes it an error you can see). Not reading its pixels at all is the point.

## Done when

- `pdf-runs.test.ts`, with PDFs written in the test: one case for each hidden form (hidden counted, visible neighbour kept), white on a dark bar kept, white on a picture kept; text under a picture drawn later (hidden, and the page is `picture`) and text over one (kept);
  spacing inside a `TJ` array; all four `/Rotate` values and a shifted page box; two sizes on one baseline; Arabic with a number inside; ligatures; a password; an owner's password only; no pages; a broken cross-reference
- over the made-up PDFs: the text of every page's runs, spaces removed, holds every expected value of that page; pages of `scan` are `picture`, the one with an
  invisible layer included, none of its words given; none of the others is
- one page with 5,000 glyphs is read in under 300 ms alone (printed, not asserted)
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- Lines, columns of prose, continuing, the entry in `read.ts` (TIMPU1S07B); tables (S08); drawing for the caller (S09). Text under a drawn vector shape (D8's written limit).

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
- Time: all test files of the package together at most 100 s, hooks counted; `pdf-runs.test.ts` at most 4 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S07: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

Taken: `pdfjs-dist`. Reading colour, rendering mode and place of each glyph from a page's operator list is solved in the installed `officeparser` (MIT): `packages/intake-docs/node_modules/officeparser/dist/parsers/pdf/textGlyphs.js` (`collectGlyphs`), `pdfColor.js`, `geometry.js`, `pdfShapes.js`. Its `exports` do not open these files, so copy what you need, turned into erasable TypeScript, with its notice and a `THIRD_PARTY.md` row (version 8.9.1, MIT, changes). Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S07
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S07
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S07          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S07.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S07.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
