STATUS: DONE

The work of TIMPU1S02 was applied from `autobuild/failed/TIMPU1S02.patch` without changes, as the brief says, and read against the brief. New in this step: the list of exports in `packages/intake-docs/test/shapes.test.ts` (`borderDocuments`, `documentBytes`, `madeUpDocuments`) and one line in `docs/DECISIONS.md`. What the script and its files hold is described in `autobuild/reports/TIMPU1S02.md`.

## Done when

1. `node packages/intake-docs/tools/make-documents.mjs --check` exits 0 on a second run: **holds**. Run twice in a row, each time `make-documents: 12 documents as committed`, exit 0; `git status` was the same before and after.
2. `documents/borders/` and `documents.test.ts`: **holds**. The folder has `border-01` and `border-02`, each as PDF and JSON. `documents.test.ts`: 52 tests passed in 95 ms. Sizes: `files/` 450,337 bytes, `borders/` 169,806 bytes with its two JSON files.
3. Each PDF looked at as a picture: **holds**. All 61 pages of the 8 PDFs were drawn with `pdftoppm -r 60 -png` into `.tmp/`: the 9 pages of `clean` and pages 23 to 26 of both border documents at that size, the other border pages (one line each) on a contact sheet at half of it. Nothing cut, overlapping or empty. In `border-02` the header and the first data row are the last two rows of page 25.
4. The commands of the gate note: **holds**.
   - `guard`: `nothing out of bounds`, exit 0
   - `docs`: `10 documents`, exit 0
   - `tests`: `Test time: 0.9 s of 100 s for 4 files`, exit 0; `Tests 77 passed (77)`
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
   - `report`: run after this file was written, as the gate note asks

No full `pnpm verify`: this step changed nothing outside `packages/intake-docs`, `docs/` and its own report. `autobuild/state.json` was already changed when the step began.

Rule 14: nothing was copied and no package was added, so `THIRD_PARTY.md` has no new row. Nothing was searched in this step; the work taken over uses installed packages (`pdfjs-dist`, `fflate`, `@playwright/test`, `htmlparser2`, `file-type`), and its Word parts are written by hand as `packages/print/src/xlsx.ts` does.

Deviations (all from the work taken over):
- A third function in the testing entry, `borderDocuments()`, which the brief accepts.
- Printed pages have ligatures off, because `pdfjs-dist` gives a drawn-together pair of a Type 3 font no text or swapped letters (docs/DECISIONS.md). So the made-up files do not test that fault; real files read by TIMPU1S07 can hold it.
- `clean-03` and `clean-04`, printed by LibreOffice, embed the container's Liberation fonts: LibreOffice takes no font from a data URL.

For a later step: TIMPU1S03 adds a name to the testing entry and must add it to the same list in `shapes.test.ts`.

Skipped: none.
