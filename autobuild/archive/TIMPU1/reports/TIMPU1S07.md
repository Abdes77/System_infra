STATUS: DONE

# TIMPU1S07 · PDF: opening, and what a person can see on a page

`packages/intake-docs/src/pdf/`: `open.ts` opens a PDF or gives the code that says why not; `glyphs.ts` goes through a page's list of operators and gives every glyph and picture with place, size, colour, layer and clipping; `visible.ts` decides what a person sees (`HIDDEN_FORMS`); `letters.ts` puts right-to-left text in the order written; `runs.ts` joins the visible glyphs (`readPage`, `pageNotices`). Nothing is wired into `core.ts`; that is TIMPU1S07B.

## Done when

1. `test/pdf-runs.test.ts`, its PDFs written by `test/pdf-write.ts`. `pnpm test packages/intake-docs/test/pdf-runs.test.ts`: `Tests 48 passed (48)`; 3.2 s inside the run of the whole package (limit 4 s).
   - Hidden, each with a visible neighbour that is kept: mode 3 and 7; under 2 points by the font, the page, the text matrix and by squeezing; beside and above the page, outside the crop box, cut away; white (grey, near-white, CMYK, outline, on a white shape over a dark one, beside a dark shape); opacity of the text and of a group; a layer that is off, also around one that is on; under a later picture; by a blend mode, a mask, an empty glyph. A test fails when a form of `HIDDEN_FORMS` has no case.
   - Kept: white on a dark bar, on a picture and with a dark outline; text over a picture, under one with transparent pixels, half opacity or `Multiply`; a pattern.
   - A scan drawn over its text, and one with an unseen layer over it: `picture`, no runs, 29 characters hidden.
   - Spacing inside `TJ`; `/Rotate` 0, 90, 180, 270 with a shifted media and crop box; two sizes on one baseline; Arabic with numbers, brackets, Latin words and marks; ligatures; turned and vertical text; a form field; a password, an owner's password only, no pages, too many pages, a wrong table of objects, a cut end, a byte order mark.
2. The made-up PDFs (same file, `the made-up PDFs`): every expected value of the `clean`, `text` and `border` PDFs stands in the runs of its page inside its expected place, spaces removed; all their pages are `text` with nothing hidden. All pages of `scan` (and the two PDFs of `hand`) are `picture` without a run; the layer of `scan-07` counts as 116 hidden characters.
3. `Speed page: 27 ms for 5,000 glyphs and more` (6,000 glyphs, after other tests of the file had loaded pdf.js; limit 300 ms). A first page of a made-up document, pdf.js loaded with it, took 84 ms.
4. The gate commands, each exit 0:
   - `node autobuild/steps/timpu1-checks.mjs guard TIMPU1S07`: `timpu1 guard: nothing out of bounds`
   - `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S07`: `Speed start: 181 ms`, `Test time: 20.1 s of 100 s for 13 files`
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`
   - `pnpm verify`: `Test Files 1481 passed | 26 skipped (1507)`, `Tests 56341 passed | 48 skipped (56389)`, `exit 0`; its JSON is `.tmp/timpu1-verify-TIMPU1S07.json`

Verify: exit 0 in 1453 s

Rule 14: used `pdfjs-dist` (Apache-2.0) and `@napi-rs/canvas` (MIT), both installed. The matrices and the walk over the operators are adapted from the installed `officeparser` 8.9.1 (MIT): notice in `src/pdf/glyphs.ts`, a row in `THIRD_PARTY.md`. Text from right to left is about 100 lines of our own: what is needed is the way back from the page to the text, and the package's dependencies are fixed by `test/imports.test.ts`; the npm registry was not searched for it.

Deviations:
- `stopAtErrors: true` does not make the error visible in pdfjs-dist 6.5.438: the list of operators only ends early and the reason is not handed on. So a page with fewer than 20 visible characters and no picture is read again that way, and a shorter list counts as one skipped picture. Another fault on such a page gets the same notice. An oversized picture on a page with more text is not noticed.
- `isEvalSupported` is not given: this version has no such parameter.
- `openPdf` answers `{ document, pages, leftOut, close }`. On every failure it destroys the loading task itself; for an opened document the caller must call `close()`.
- More is hidden than the brief lists (clipped away, squeezed, masks, blend modes, empty Type 3 glyphs, one glyph claiming over 8 characters). Reasons and the other choices: 15 lines `- TIMPU1S07:` in `docs/DECISIONS.md`.
- A page that cannot be drawn has its near-white text hidden and counted, not kept.

Skipped: none.

For TIMPU1S07B:
- `pageNotices(page, read)` makes `hidden_text` and `pictures_skipped`; a `picture` page can still have a few visible runs.
- Text set to full width comes as several runs where its spaces are wider than 1.5 spaces; table cells nearer than that come as one run.
- Text turned on the page has a box taller than `height` and the lower edge of the box as baseline: do not put it in a line with level text.
- A bullet of a font of signs stays U+F0B7 and the like. A glyph without a known text is U+FFFD (the "tt" of "newsletter" in text-03, no expected value).

Known limits, also in `docs/DECISIONS.md`: a font whose letters look like others than its text says; text under a drawn shape (D8); text clipped by a path that is no box; a page whose letters are drawn as shapes is `empty`, without a notice.
