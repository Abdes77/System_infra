STATUS: BLOCKED

Everything the step owns is built and passes. One gate command cannot pass: `timpu1-checks.mjs tests TIMPU1S02` exits 1 because of one assertion in a file outside "Owns", which the brief freezes ("Do not change: everything outside the paths of Owns").

**What is wrong with the frozen file.** `packages/intake-docs/test/shapes.test.ts`, line 62, written by TIMPU1S01 when the testing entry held types only:

    expect(Object.keys(await import('@erp/intake-docs/testing'))).toEqual([]); // types only

The brief of this step says "The testing entry gains `madeUpDocuments()` and `documentBytes()`". Any function exported there makes this line fail, so the two cannot both hold. I did not edit the file. The correction needed, for whoever may change it:

    expect(Object.keys(await import('@erp/intake-docs/testing')).sort()).toEqual([
      'borderDocuments',
      'documentBytes',
      'madeUpDocuments',
    ]);

It is the last assertion of its test, and the other 76 tests of the package pass. TIMPU1S03 adds `scoreExtraction` to the same entry and will meet the same line, so its brief should own the file too (or the assertion should name only what must be there).

## Done when

1. `node packages/intake-docs/tools/make-documents.mjs --check` exits 0 on a second run: **holds**. Run twice in a row after a full run, each time `make-documents: 12 documents as committed`, exit 0. A full run again gave the same bytes for every file (`diff -r` empty).
   Tried on purpose and refused with exit 1, the files put back afterwards: a value changed in the data, a changed place in an expected file, a stray file, a PDF swapped for another, a type size that spreads the table over more pages, columns too narrow for their e-mail addresses.
2. `documents/borders/` and `documents.test.ts`: **holds**. `node autobuild/steps/timpu1-checks.mjs docs TIMPU1S02` prints `timpu1 docs: 10 documents`, exit 0. `pnpm test packages/intake-docs/test/documents.test.ts`: `Tests 52 passed (52)`, the whole run 0.2 s. It covers every item the brief lists. In Word and HTML files each value must stand in a cell of its own, as often as expected.
   Size: `files/` 450,337 bytes, `borders/` 169,806 bytes with its two JSON files.
3. Looked at each PDF as a picture: **holds**. All pages of all 8 PDFs, the pages with tables at 80 dots an inch with the expected boxes drawn on them, the 48 nearly empty border pages at 25: nothing cut, overlapping or empty, and the boxes sit on their values. This was at 80 and 25 instead of the brief's 60. The 2 Word files (through LibreOffice) and the 2 HTML files were looked at too.
4. The commands of the gate note: **does not hold**, for the one reason above.
   - `guard`: exit 0, `docs`: exit 0
   - `tests`: exit 1, `1 failed | 76 passed (77)`, the failure being shapes.test.ts line 62
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

No full `pnpm verify`: no file outside `packages/intake-docs` and `docs/` changed. `autobuild/state.json` was already changed when the step began.

## What was built

- `tools/make-documents.mjs` (all, `--only <id>`, `--check`) and beside it `tools/documents/`: `data.mjs` (the data files and their rules), `html.mjs`, `word.mjs`, `print.mjs` (Chromium, LibreOffice), `find.mjs` (places in a printed PDF).
- 12 data files, documents and expected results. In `clean`: 01 three pages with a repeated header; 02 running head and page numbers; 03 wrapped cells (LibreOffice); 04 two tables (LibreOffice); 05 German, numbers set to the end, empty cells; 06 Arabic; 07 Word with merged cells; 08 Word; 09 HTML with merged cells; 10 HTML with empty cells.
- To add a document: a data file. To add a layout: one entry in `BLOCKS` of `html.mjs` (and `word.mjs`). To add a format: one entry in `FORMATS` of `make-documents.mjs`. `find.mjs` finds values in table cells; a value inside a sentence (TIMPU1S02B) needs a further function there.

Found on the way, for TIMPU1S07: in a Chromium PDF a ligature can come out of `pdfjs-dist` with no text ("matt" read as "ma"), and joined Arabic pairs came out with their letters swapped. The made-up files are printed without ligatures, so they do not test this; real files can hold it.

Rule 14: nothing was copied and no package was added, so `THIRD_PARTY.md` has no new row. Installed packages used: `pdfjs-dist` for the text of a print, `fflate` for the Word zip, `@playwright/test` for Chromium, `htmlparser2` and `file-type` in the test. The Word parts are written by hand as `packages/print/src/xlsx.ts` does, which the brief points to; the npm registry was not searched for a Word writer.

Deviations:
- A third function in the testing entry, `borderDocuments()`: the border documents stand outside the 60, so `madeUpDocuments()` must not give them, and TIMPU1S08 needs them. They carry the group `clean`.
- Ligatures are off in printed pages (reason above and in docs/DECISIONS.md).
- PDFs of LibreOffice embed the container's Liberation fonts, since LibreOffice takes no font from a data URL.
- The invented data was drafted with a throw-away script; the committed JSON is the source and is meant to be edited by hand.

Skipped: none.
