STATUS: DONE

# TAS5S03r · A screen as a PDF, and the right to export

New: `packages/server/src/reports/may-export.ts` (`mayExport`), `packages/server/src/share/page.ts` (`screenPage`), `packages/server/src/share/copy.ts` (`makeScreenCopy`, `ScreenCopyError`), the catalog key `reports:screen.notPart` in `packages/server/src/print/locales/en.json`, the tests `packages/server/test/share/{page,copy}.test.ts`. `packages/server/test/share/support.ts` already existed (TAS5S04); two helpers (`screenBlock`, `screenTree`) were added and nothing in it changed.

## Done when

1. `pnpm test packages/server/test/share/page.test.ts`: `Test Files 1 passed (1)`, `Tests 20 passed (20)`, `describe('screen to page')`.
2. `pnpm test packages/server/test/share/copy.test.ts`: `Test Files 1 passed (1)`, `Tests 14 passed (14)`, `describe('mayExport')` 4 and `describe('the copy')` 10, on a real workspace with `records.csv` and no report feature, reading `readFakePdfs`.
3. `pnpm verify`: exit 0 (run after the last change under `packages/`). Typecheck, lint and check also passed alone before it.

Verify: exit 0 in 1679 s

Rule 14: no search; the step is glue over the platform's own report blocks, loader, renderer and limits. No package added, no file copied.
Reuse: `buildPrint` with a given `page`, the `screen.figure` and `screen.text` definitions, the settings of `report.list`, `report.chart` and `report.export`, `renderPdf`, `MAX_ATTACHMENT_BYTES`, `printText`.

Deviations:
- A block's `visibleWhen` is kept as a `stack` around its paper blocks (the table does not mention it).
- A list with more than 20 columns gets one muted "not in this copy" line besides its `notPart` entry, and no totals for the columns left off.
- A `detail` needs a lower-case UUID in `recordId.value`; a `calendar` with one unfit source is left out whole.
- The choices are in `docs/DECISIONS.md` under `## Final build, track TAS5`.

Skipped: none (no live check; the renderer is the stand-in or a local HTTP server in the test).

UI deferred: none from this step (no screen; sharing and its button come with the later steps).
