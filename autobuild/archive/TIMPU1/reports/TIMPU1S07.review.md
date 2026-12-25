# TIMPU1S07 · PDF: opening, and what a person can see on a page: review

Five findings, the third in four forms, all fixed, each with a case in `test/pdf-runs.test.ts`. Changed: `packages/intake-docs/src/pdf/glyphs.ts`, `letters.ts`, `open.ts`, `visible.ts`, `packages/intake-docs/test/pdf-runs.test.ts`, five lines `- TIMPU1S07 (review):` in `docs/DECISIONS.md`.

## Found and fixed

1. **High: slanted text came as pieces in a wrong order.** The angle of a run was taken from the way up of its letters, so the italic that Chromium and other programs make by slanting an upright font counted as turned text: "Italic words 12.50 kg", printed by Chromium, came as `It`, `kg`, `12`, `wo`, `rds`, `.50`, `alic`. The angle now comes from the line and the height is measured across it. The made-up documents hold no such text.
2. **Medium: signs of numbers changed sides in Arabic and Hebrew.** `15%` before an Arabic word came as `%15`, `$12.50` as `12.50$`. A browser moves the sign to the other side only after an Arabic letter; the code turned it back always. All 17 right-to-left lines printed by Chromium for this review now come as written; 12 of them did not before.
3. **Medium: hidden text was given (D8), in four forms.**
   - A letter under the edge of two tiles of a scan: `covered` asked for one picture over all of it, so parts of a scanner's own text came out as runs.
   - Text in a group painted through a mask, when the group sets `/SMask /None` for itself.
   - Letters slanted flat onto their line (12 points by name, 0.01 as drawn).
   - Text cut away by letters drawn before it in rendering modes 4 to 7.
4. **Medium: visible text could be dropped as `covered`.** A later picture cut to a shape (a round logo, a triangle) hid all text in the box around that shape. Such a glyph is now judged by the drawing of the page.
5. **Low: `openPdf` threw for a `Buffer`.** pdf.js refuses one, and `Buffer.slice()` is no copy. The bytes are now copied into a plain `Uint8Array`.

The eight tests added or extended for these fail with the four source files as they were before the review and pass now.

## Seen and left

- Text under a picture that pdf.js leaves out for its size (over 50 megapixels) is given when the page has 20 visible characters or more, and no notice says so. It gives a planted text no more than D8's written limit (a drawn shape over it) does. Now written down in `docs/DECISIONS.md`. For TIMPU1S11.
- Text cut away by a path that is no box, inside the box around it, stays visible, as the builder wrote. Judging it by the drawing would work, but would draw many more pages and could lose a faint decimal point.
- Text in a group with a blend mode that shows nothing by the format: pdf.js 6.5.438 draws it all the same, so it counts as seen.
- `W n` without a path cuts everything by the format; pdf.js ignores it, and so does the code.
- Text in the colour of a dark ground (black on black) is not in D8 or the brief and is given.

## Checked without a finding

- Opening: codes, passwords, the loading task ended on every failure, the second opening closed with the first, options against the brief; `isEvalSupported` and `stopAtErrors` are as the report says.
- The order of texts in the drawing against that of the walk (`operationsFilter` sees each text operator once); state over groups, forms, annotations, unbalanced `Q` and `EMC`; `/UserUnit`; missing fonts; inline and stencil pictures.
- Kinds of pages, tiles, notices (no text of the document in them), the byte order mark in `src/kind.ts`.
- Tests: each form of `HIDDEN_FORMS` has a case that checks the count and the visible neighbour; the made-up PDFs are compared with their expected files, none of which changed.
- `THIRD_PARTY.md` has the row for officeparser 8.9.1 (MIT) and the notice stands in `glyphs.ts`. This review copied no file. No frozen contract file changed.

## Commands, after the changes

- `node autobuild/steps/timpu1-checks.mjs guard TIMPU1S07`: exit 0, `nothing out of bounds`
- `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S07`: exit 0, `Test time: 26.5 s of 100 s for 13 files`
- `pnpm test packages/intake-docs/test/pdf-runs.test.ts`: 55 tests passed, 3.0 s in all (limit 4 s)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `node autobuild/steps/timpu1-checks.mjs report TIMPU1S07`: exit 0 (run before this file was written)
- Full `pnpm verify`: not run by this review. The gate note asks for it only when a review changes a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`; none was.
