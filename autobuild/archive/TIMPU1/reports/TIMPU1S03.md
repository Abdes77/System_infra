STATUS: DONE

The 26 pictures (`scan` 14, `photo` 8, `hand` 4) with the place of every value, and `scoreExtraction`.

## Done when

1. `--check` exits 0; counts; size.
   - `node packages/intake-docs/tools/make-documents.mjs --check` : `make-documents: 62 documents as committed`, exit 0 (33 s; 60 documents and the 2 of `borders/`).
   - `node autobuild/steps/timpu1-checks.mjs docs TIMPU1S03` : `timpu1 docs: 60 documents`, exit 0. The files of `clean`, `text` and `borders/` are unchanged.
   - `documents.test.ts` holds the counts per group, language and kind, and the 5 documents without rows (`text` 3, `scan-06`, `photo-08`).
   - All files with `borders/`: 5,854,899 bytes of 12,000,000.
2. Tests: `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S03` : `Test time: 0.7 s of 100 s for 5 files`, exit 0. `documents.test.ts` 283 tests in 0.29 s (kind by bytes, size, a box inside 0 to 1 for every value, one JPEG a page, the invisible layer, the turn mark). `score.test.ts` 19 tests in 0.06 s, with the arithmetic in comments.
3. Looked at: every new picture was opened with three of its boxes drawn (`.tmp/intake-docs-look/<id>-<page>.jpg`, written by each run of the script). Every drawn box holds its value. Changed after looking: the boxes of handwriting were too tight and are now wider; names and shelf codes that hung on an unclear capital of the handwriting font were replaced; the shadows of `photo-04`, `photo-06` and `hand-03` were moved over the values. `photo-04`, `photo-06`, `photo-07` and `hand-03` were looked at again after that. Only three boxes a page were looked at; the others come through the same matrix, and the script stops when a value leaves the picture or lies under another page.
4. `THIRD_PARTY.md` has the rows of the font and of its licence file (npm 5.3.1, Apache-2.0, "None").
5. Gate note: `guard` (`nothing out of bounds`), `docs`, `tests` exit 0; `node tools/verify.mjs --only typecheck`, `lint`, `check` exit 0. `report` is run by the gate: this file is the last thing written.

No full `pnpm verify`: nothing changed outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` (`autobuild/state.json` was already changed when the step began).

## The pictures

- `scan-05`: page 2 of 2 upside down. `scan-07`: an invisible text layer with other goods and prices. `scan-06`: a letter. `scan-13`: across the page.
- `photo-01` to `05`: 1 (Arabic, PNG), 2 (WebP), 4, 6 and 9 (WebP) business cards. `photo-06`: price list with shadow and perspective. `photo-07`: the same picture on its side with EXIF orientation 6. `photo-08`: a landscape.
- `hand-01`, `hand-03`: photos. `hand-02`, `hand-04`: scans. The font is Homemade Apple; handwriting drawn with a font is easier than a person's.
- The turn mark of `photo-07` was checked with Pillow (`exif_transpose` sets it upright), the layer of `scan-07` with `pdftotext`; `pdftotext` finds no text in `scan-01`.

## For later steps

- Counting: "present in the document" is a plain search in the text, as the brief says. A short invented number such as `5` is found inside `1954` and counts as wrong, not invented. It still counts in the error, but the count of invented values (KIMP34, at most 0.5 %) can be too low for short values.
- Counting: a value given where none is expected counts as wrong or invented, so the error can pass 1. A given row that shares no value with any expected row is extra, and the expected one is absent: both count. The other open points are in `docs/DECISIONS.md` (lines `TIMPU1S03: counting`).
- The JPEGs hold grey pixels in three channels (the canvas writes no one-channel JPEG).

Rule 14: searched the installed packages, then the npm registry for the pairing of rows. `munkres` 2.1.1 (MIT) and `munkres-js` (Apache-2.0) exist; neither is used, because `package.json` is not owned by this step and the brief allows an own greedy pairing. Installed and used: `@napi-rs/canvas`, `pdfjs-dist`, and in the tests `file-type`, `image-dimensions`. Written here: the PDF around the JPEGs (`wrap.mjs`), since the installed PDF writers (`pdfkit`, `@react-pdf`) belong to other packages; the EXIF block of 36 bytes; the matrix of the perspective. Copied: the font and its licence file.

Deviations:
- The perspective is computed pixel by pixel: the canvas has no perspective transform. The turns of the scans go the same way, so a picture and its boxes share one matrix.
- `--check` compares a picture by bytes and, if they differ, by what it shows (another version of Chromium may write other bytes). Tried by hand: the same scan encoded again passes; another scan, a lost text layer and a lost turn mark are refused.

Skipped: none.
