# TIMPU1S09 · Pictures: drawing pages, bands, crops, turning

## Outcome

A page of a PDF, a scan or a photo becomes JPEG pictures of a size no model shrinks, upright, without any hidden data of the
original, and every rectangle on such a picture leads back to its place on the page within 2 pixels. A photo is read as a document of one
picture page.

## Read

- docs/design/part-40-documents.md: 10.1 (functions, `PageImage`, `Band`, "Picture page"), D3, D4, D5, D14; autobuild/SPEC.md: Q40.409
- packages/intake-docs/src/process/**, src/pdf/open.ts, runs.ts, src/core.ts, read.ts, assets.ts; the track's section of docs/DECISIONS.md (command below)
- notes for you: autobuild/reports/TIMPU1S01.review.md (`wasm/` and `iccs/` were never used by a test; this step is the place); also what `grep -n TIMPU1S09 autobuild/reports/*.md` finds in the reports from TIMPU1S06 on

## Owns

- packages/intake-docs/src/pictures/** (draw.ts, bands.ts, picture.ts, errors.ts), one entry in src/core.ts, the task `draw` in src/process/entry.ts, src/index.ts,
  test/pictures.test.ts, test/fixtures/**, docs/DECISIONS.md

## Interfaces

- `drawPage`, `cutBands`, `wholeImage`, `cropPlace` with the signatures of 10.1, `drawPage` with the runner as its second parameter, as `readDocument`. `drawPage`, and reading a photo, run in the reading process with `maxPageMs` and `maxMemory`. `drawPage` takes no limits in 10.1, so it calls `drawWith(input, runner, limits)`, which is not exported from `src/index.ts`; tests give it small limits. The other three work in the caller's, on a JPEG this package made and whose size it knows. `cutBands`, `wholeImage` and `cropPlace` are not asynchronous and get only
  a `PageImage`: checked, `new Image()` of `@napi-rs/canvas` with JPEG bytes as `src` decodes at once, so this works. The JPEG comes from a process that read hostile bytes: its header's size is read with `image-dimensions` and must equal `width` and `height` and be under the bound below, before it is decoded here. The bytes are never given as a string (a string is a path or an address there).
- `drawPage` has no way to answer a code in 10.1, and Q40.401 says bad input never throws. Settled here: it rejects only with `DocReadError`
  (`class DocReadError extends Error { code: DocErrorCode }`, message = the code), exported from `src/index.ts`; a `page` outside the document is the caller's mistake and rejects with `RangeError`. A line in docs/DECISIONS.md and
  in the report under `Design gaps:`. A drawing ended at `maxPageMs` or by `signal` rejects with the code `time`, one ended at `maxMemory` with `picture_too_large`.
- Width 1,344 by default; `turn` turns the upright page clockwise and the width is that of the turned picture; the page is white under everything. The result's `width × height` is checked against
  `maxPixels` **before** the canvas is made (a page 100 points wide and 100,000 high). Canvas memory is given back at the end (width and height set to 0).
- A drawn picture has a bound of its own, far below `maxPixels`: a picture of 1,344 × 37,000 is 46 bands, and cutting them held the caller for 1,246 ms (an A4 page: 67 ms). `MAX_DRAWN_PIXELS`, 12,000,000 unless you find a better one; over it `picture_too_large`: a `Design gaps:` line.
- Memory: a colour A4 page at 600 dots an inch (34.8 megapixels, a 1.2 MB file, an ordinary office scan) took 544 MB when `pdfjs-dist` decoded it, one of 48.8 megapixels 693 MB; at 300 dots 251 MB. Both are inside `maxPixels` and must be drawn within `maxMemory`: for example decode a page's one large JPEG with the canvas, at the
  size needed, instead of through `pdfjs-dist`. If one cannot be, set a lower limit for pictures in a PDF, answer `picture_too_large` (never `time`) and write it under `Design gaps:`.
- Scanners also write CCITT, JBIG2 and JPEG 2000. `pdfjs-dist` decodes the last two with WebAssembly from its folder `wasm/`; a failure is a white page without an error. Python's Pillow here writes G4 and JPEG 2000 streams (checked: both features are on); a JBIG2 generic region can hold the same G4 data.
- Photos: the size is read with `image-dimensions` before decoding: over `maxPixels` → `picture_too_large`; no size → `corrupt`. After decoding the real size is compared again. The EXIF turn mark is applied by `loadImage`
  on loading (checked: a 400 × 200 JPEG with mark 6 loads as 200 × 400), and `image-dimensions` gives the size before turning. A GIF or WebP gives its first frame. A picture smaller than the width is not enlarged above twice its size.
- Bands by D5: at most 896 high, each beginning 84 above the end of the one before (an A4 page of 1,344 × 1,902 gives 3: from 0, 812 and 1,624), JPEG quality 85, `id` made of page, turn and the band's number. `toPage(box)` gives fractions of the
  **upright** page for every turn, clamped to 0 to 1. `wholeImage`: `ceil(w / 28) × ceil(h / 28)` at most 1,536 and no side over 1,568.
- `cropPlace(image, box, margin?)`: `box` is in fractions of the upright page; the margin in the same unit, small by default; a box outside or with swapped sides is clamped, never an exception; at least 1 × 1 pixel.
- `readDocument` of a picture: `format: 'image'`, one page of kind `picture` with the turned size, no line. Every output is newly encoded, so nothing of the original's metadata can be in it.

## Done when

- `pictures.test.ts`: the marks 1 to 8; `toPage` exact within 2 pixels for the four turns, on a page with coloured corner marks found again in the band; the sizes and overlaps of bands for A4 upright and across, a long till receipt and a small card; the limit on
  `wholeImage`; crops at each corner; a marker text in EXIF, XMP, a PNG text part and a JPEG comment is in no output; a header that states 60,000 × 60,000 is `picture_too_large` before any decoding; a picture of 60 megapixels inside a PDF; an A4 page of 600 dots an inch in colour and one just under `maxPixels`, each in a process of its own;
  a small PDF each with CCITT, JBIG2 and JPEG 2000 (`test/fixtures/`), drawn through the runner with ink at a known place; a page of 100 × 2,700 points and the time its bands hold the caller (printed); a 100,000 point page both ways; a page of 2 million lines, ended at a small page limit through `drawWith`; an aborted signal; a broken JPEG
- over the made-up `scan`, `photo` and `hand` files: each page is drawn, its size right, and the expected `box` of three values per document lies on ink
- ms per page is printed as `Speed drawing: <ms> ms a page`
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- Any model; finding out that a page is upside down (the opening turn does, D7); HEIC.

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
- Time: all test files of the package together at most 100 s, hooks counted; `pictures.test.ts` at most 7 s (draw each page once per file). Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S09: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

Taken: `pdfjs-dist` with `@napi-rs/canvas` (drawing, decoding, turning by the EXIF mark, JPEG), `image-dimensions` (size from the header). packages/server/src/print/images.ts shows how picture bytes are judged here. Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S09
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S09
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S09          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S09.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S09.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
