# Room of the first load for S15 (measured 29 December 2026 in a copy; no test was run)

Limit 349.25 kB. Tree after S14: 349.16. With stand-ins for `report.chart` and `report.list` (real settings, copies of the cross table as components): **349.57 before, 348.04 after (-1.53)**; without the stand-ins 347.74. Typecheck of print, blocks, runtime, client, builder, server exits 0 without the stand-ins, and biome is clean.
The whole change: `git apply /tmp/claude-0/s/306677249659/scratchpad/room-S15.patch` (27 files; it applied to this tree). If the file is gone, build it from 1 to 6. S15's `protect` holds some paths, so the track session applies it before S15 and has it reviewed.

Part one, 1 to 5: 349.57 to 348.97 (enough for S15 alone, 0.28 left).
1. `packages/blocks/src/blocks/report.{table,pivot,compare}/`: `Component.tsx` also has `export { data } from './query.ts'`; `definition.ts` has `const load = () => import('./Component.tsx')` for both `lazyData` and `component`. -0.16. The prefetch loads the component anyway.
2. `PRINT_FORMULA_MAX` moves from `packages/print/src/blocks/settings/value.ts` to `common.ts` beside it (`value.ts` exports it on; `report/settings/table.ts` takes it from `common.ts`): `print.value` leaves the first load. -0.06.
3. The seven definitions `report.*`, `print.document`, `email.document`: `...xSettingsDef` in place of `type`, `version`, `settings`, `migrate`, `slots`; `feature` stays a literal for the check `feature-keys`. -0.13.
4. `firstVersion(type, feature, schema)` in `common.ts` builds the settings halves of the report blocks, `print.document` and `email.document`. -0.06.
5. Stylesheet, -0.19: `'transform'` in `document/allow.ts` was built as the class `transform` (now `'shape-rendering|transform'.split('|')`; keep the bare word out of comments too). One-off values become `style`: foot ground in `ReportTable.tsx`, sheet and skeleton in `DocumentPreview.tsx`, `EmailPreview.tsx`, the figure in `report.compare/Component.tsx`.

Part two:
6. `packages/runtime/src/render/OpenPageProvider.tsx`, `nav/prefetch.ts`: `@erp/print/report/periods` by `import()`, only for a page with `report.params`. The prefetch waits for it, then works out the variables; the provider draws a placeholder until it is there and throws a failed load. -0.93.

**S15 itself** writes its two definitions in the form of 1 and 3.
**Cost.** The first report page after a release waits for the periods (1.4 kB in two files) before its blocks and figures are asked. Opened without a prefetch it shows the placeholder first. Changing one source file reloads as much as before, within 1.3 kB.
**Tests to change (not a loosening):** `packages/runtime/test/render/initial-vars.test.tsx` calls `initialVars` directly, so `await loadPeriods()` comes first; add cases for a page opened without prefetch (no read before the periods), a failed load, and another person signed in meanwhile. The head of `periods-entry.test.ts` and of `periods.ts`, ARCHITECTURE.md line 6471 and BLOCKS.md line 94 say "first load" or `./query.ts`.
**Tests that cover it:** `packages/runtime/test/{render,nav}`, `packages/print/test`, `packages/blocks/test/{report,document,email-document,standard.test.ts}`, `packages/builder/test/forms`, `apps/client/test/style-sources.test.ts`, `tools/bundle/test`, `tools/ai/test`; look at the pictures of cross table, comparison and document preview again.
**`protect` paths of S15 touched:** `packages/runtime/src` (6), `packages/print/src/blocks` (2, 4). No other.
**Left out.** `refusal.ts` into `errors.ts` (-0.13): a change of it would reload 372 kB, not 314. Reserve, a decision for the track session: in `apps/client/vite.config.ts`, leave the files of the first load out of the preload lists (`build.modulePreload.resolveDependencies`): -0.98 more, but main alone would drop by 0.91 too, so it is main's weight, not this track's (`/tmp/claude-0/s/306677249659/scratchpad/vite.patch`; touches `apps`).
