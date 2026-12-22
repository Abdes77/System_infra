# TIMPU1S09 · Pictures: drawing pages, bands, crops, turning

## Outcome

A page of a PDF, a scan or a photo becomes JPEG pictures of a size no model shrinks, upright, without any hidden data of the
original, and every rectangle on such a picture leads back to its place on the page within 2 pixels. A photo is read as a document of one
picture page.

## Read

- docs/design/part-40-documents.md: 10.1 (functions, `PageImage`, `Band`, "Picture page"), D3, D4, D5, D14; autobuild/SPEC.md: Q40.409
- packages/intake-docs/src/process/**, src/pdf/open.ts, runs.ts, src/core.ts, read.ts, assets.ts; docs/DECISIONS.md, section of this track

## Owns

- packages/intake-docs/src/pictures/** (draw.ts, bands.ts, picture.ts, errors.ts), one entry in src/core.ts, the task `draw` in src/process/child.ts, src/index.ts,
  test/pictures.test.ts, docs/DECISIONS.md

## Interfaces

- `drawPage`, `cutBands`, `wholeImage`, `cropPlace` with the signatures of 10.1. `drawPage`, and reading a photo, run in the reader's process with `maxPageMs` and `maxMemory`. The other three work in the caller's, on a JPEG this package made and whose size it knows. `cutBands`, `wholeImage` and `cropPlace` are not asynchronous and get only
  a `PageImage`: checked, `new Image()` of `@napi-rs/canvas` with JPEG bytes as `src` decodes at once, so this works. The bytes are never given as a string (a string is a path or an address there).
- `drawPage` has no way to answer a code in 10.1, and Q40.401 says bad input never throws. Settled here: it rejects only with `DocReadError`
  (`class DocReadError extends Error { code: DocErrorCode }`, message = the code), exported from `src/index.ts`; a `page` outside the document is the caller's mistake and rejects with `RangeError`. A line in docs/DECISIONS.md and
  in the report under `Design gaps:`. A killed drawing (`maxPageMs`, `maxMemory`, `signal`) rejects with the code `time`.
- Width 1,344 by default; `turn` turns the upright page clockwise and the width is that of the turned picture; the page is white under everything. The result's `width × height` is checked against
  `maxPixels` **before** the canvas is made (a page 100 points wide and 100,000 high). Canvas memory is given back at the end (width and height set to 0).
- Photos: the size is read with `image-dimensions` before decoding: over `maxPixels` → `picture_too_large`; no size → `corrupt`. After decoding the real size is compared again. The EXIF turn mark is applied by `loadImage`
  on loading (checked: a 400 × 200 JPEG with mark 6 loads as 200 × 400), and `image-dimensions` gives the size before turning. A GIF or WebP gives its first frame. A picture smaller than the width is not enlarged above twice its size.
- Bands by D5: at most 896 high, each beginning 84 above the end of the one before (an A4 page of 1,344 × 1,902 gives 3: from 0, 812 and 1,624), JPEG quality 85, `id` made of page, turn and the band's number. `toPage(box)` gives fractions of the
  **upright** page for every turn, clamped to 0 to 1. `wholeImage`: `ceil(w / 28) × ceil(h / 28)` at most 1,536 and no side over 1,568.
- `cropPlace(image, box, margin?)`: `box` is in fractions of the upright page; the margin in the same unit, small by default; a box outside or with swapped sides is clamped, never an exception; at least 1 × 1 pixel.
- `readDocument` of a picture: `format: 'image'`, one page of kind `picture` with the turned size, no line. Every output is newly encoded, so nothing of the original's metadata can be in it.

## Done when

- `pictures.test.ts`: the marks 1 to 8; `toPage` exact within 2 pixels for the four turns, on a page with coloured corner marks found again in the band; the sizes and overlaps of bands for A4 upright and across, a long till receipt and a small card; the limit on
  `wholeImage`; crops at each corner; a marker text in EXIF, XMP, a PNG text part and a JPEG comment is in no output; a header that states 60,000 × 60,000 is `picture_too_large` with under 50 MB of memory more; a picture of 60 megapixels inside a PDF; a 100,000 point page both ways; a page of 2 million lines, ended at the page limit; an aborted signal; a broken JPEG
- over the made-up `scan`, `photo` and `hand` files: each page is drawn, its size right, and the expected `box` of three values per document lies on ink
- ms per page is printed as `Speed drawing: <ms> ms a page`
- the full `pnpm verify` was run and its line is in the report (gate note); `Rule 14:` is in the report

## Out of scope

- Any model; finding out that a page is upside down (the opening turn does, D7); HEIC.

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
  damaged files of TIMPU1S11 at most 35 s of them; `pictures.test.ts` at most 7 s (draw each page once per file). Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S09: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Taken: `pdfjs-dist` with `@napi-rs/canvas` (drawing, decoding, turning by the EXIF mark, JPEG), `image-dimensions` (size from the header). packages/server/src/print/images.ts shows how picture bytes are judged here. If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S09.json`. The report states its true exit code in one of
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
