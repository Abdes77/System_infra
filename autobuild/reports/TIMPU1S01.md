STATUS: DONE

Step TIMPU1S01: `packages/intake-docs` (`@erp/intake-docs`) exists with the shapes of design 10.1, `DOC_LIMITS`, the folders of `pdfjs-dist` and the `./testing` shapes. The packages are installed, each tried by a test that stays. There is no reader and no stand-in for one.

## Done when

1. `pnpm test packages/intake-docs` passes: `Test Files 3 passed (3)`, `Tests 24 passed (24)` (0.8 s).
   - `test/packages.test.ts`: Word file zipped with `fflate`, read by `officeparser`; a PDF written by hand, text read and page drawn with the folders of `src/assets.ts` (no pdf.js warning; its coded line needs `cMapUrl`); pictures in PNG, JPEG, WebP, GIF and AVIF made, typed, measured and decoded at once; kind, zip, XML, HTML and e-mail.
   - `test/imports.test.ts`: the import rules; `child_process`, `worker_threads` and `cluster` refused by name.
   - `test/shapes.test.ts`: the defaults of `DOC_LIMITS`, frozen; both entries load by their package names; the shapes (checked by `tsc`).
   - The declarations of `src/types.ts` were also compared once, by script, with the code block of design 10.1: all 16 types the same, plus `ReaderRunner` and `ReaderProcess` of the brief.
2. `tesseract.js` is absent. `grep -n tesseract pnpm-lock.yaml` gives only line 281 `officeparser>tesseract.js: '-'`; `ls node_modules/.pnpm | grep -c '^tesseract'` gives `0`. A Word file also parsed under `node --disallow-code-generation-from-strings` (run once by hand, Node v22.24.0).
3. `docs/DECISIONS.md`, section `## Final build, track TIMPU1`: `grep -c '^- TIMPU1S01: ' docs/DECISIONS.md` gives `13` (a line per package, "no HEIC", counting of places, `officeparser`'s PDF reader, its `engines`, two small choices).
4. The table below.
5. Gate commands:
   - `node autobuild/steps/timpu1-checks.mjs guard TIMPU1S01` -> `timpu1 guard: nothing out of bounds`
   - `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S01` -> `timpu1 tests: Test time: 0.3 s of 100 s for 3 files`
   - `node tools/verify.mjs --only typecheck` -> `verify: ok in 59.7 s`
   - `node tools/verify.mjs --only lint` -> `verify: ok in 4.0 s` (no warning from this package)
   - `node tools/verify.mjs --only check` -> `verify: ok in 87.9 s` (`licences ok: 810 packages`, `layout ok: 4 apps, 34 packages`)
   - `pnpm verify` -> `Test Files 1405 passed | 26 skipped (1431)`, `Tests 50765 passed | 46 skipped (50811)`, `exit 0`

Verify: exit 0 in 1459.4 s

The first full run had one red test, in another package and untouched by this step: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff ..." (`second.failed` was 2, expected 0). Run alone it passed (40 of 40), then the whole verify ran again and passed. Its log is `.tmp/timpu1-verify-run1.log`. It looks like a flake on the shared test database; it was not changed.

Existing code:

Searched: `packages/*/src`, `e2e`, `tools` of this repository; design 13.1, 13.2, D3; for table finding and hidden text also the npm registry. The package imports no workspace package (Q40.400), so repository code is named for later steps to follow, not imported.

| Need | Existing code |
| --- | --- |
| Kind | package `file-type` (also used by `packages/server/src/files/detect.ts`) |
| Text | built-in `TextDecoder` for BOM and UTF-8 (Q40.407); `isUtf8Text` in `packages/server/src/files/detect.ts` shows the fatal decode. Text tables by the rules of design 10.1: none found, written here (`parseCsv` of `packages/server/src/procedures/csv.ts` reads the app's own CSV only) |
| HTML | package `htmlparser2`; `packages/knowledge/src/html.ts` (`extractPage`) and `packages/server/src/inbox/email/body/html.ts` (`htmlToText`) read text with it, neither keeps tables |
| E-mail | package `postal-mime` (also used by `parseEmail`, `packages/server/src/inbox/email/mime/parse.ts`) |
| Word | package `officeparser` 8.9.1; nothing in the repository reads Word |
| PDF text | package `pdfjs-dist` (`e2e/print/pdf.ts` reads our own printed PDFs with it) |
| PDF drawing | packages `pdfjs-dist` and `@napi-rs/canvas`; nothing in the repository draws a PDF page |
| Pictures | packages `@napi-rs/canvas` and `image-dimensions` (the latter used by `packages/server/src/procedures/builder.ts`) |
| Zip | package `fflate` (`packages/print/src/xlsx.ts` writes zips with it) |
| Hidden text | HTML: `isHidden` in the two HTML files above covers part of design D8. Word and PDF: none found, written here (grep for `vanish` and hidden styles; `npm search "docx hidden text remove"`) |
| Table finding | PDF and text: none found, written here (`npm search "pdf table extraction"`; looked at `pdf-table-extractor` and `pdf2table`, last changed 2022; `pdfreader`, a second PDF engine on `pdf2json`; `@opendataloader/pdf`, a command-line tool that would need a process). Word: the table nodes of `officeparser`; HTML: `htmlparser2` |
| Counting | lines, places, elements, pages and characters against the limits: none found, written here (later steps). Tokens for the estimate are TIMPU's, where `estimateTokens` of `packages/server/src/adapters/model.ts` exists |

Rule 14: installed packages taken first (`pdfjs-dist`, `@napi-rs/canvas`, `image-dimensions`, `file-type`, `fflate`, `htmlparser2`, `postal-mime`); one new package from the registry, `officeparser` 8.9.1 (MIT, with `@xmldom/xmldom` 0.9.12, MIT), as design D3 chose; `image-size` not added. No file copied, so no `THIRD_PARTY.md` row.

## Changed outside the package

Added lines only: `tools/checks/layout.mjs`, `tools/checks/pins.mjs`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`, `docs/DECISIONS.md`. `pnpm-lock.yaml` through `pnpm install` (it also drops `optional: true` from the `@napi-rs/canvas` snapshot, now a direct dependency). `autobuild/state.json` was already modified when the step began and was not touched by it.

Deviations: none from the brief. Small additions: `tsconfig.json` sets `erasableSyntaxOnly`; the import test also refuses a computed import and a relative import not ending in `.ts`.

Skipped: none. The step needs no account or key.

UI: none; the step has no screen.
