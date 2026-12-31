# TUI10: merge of main ac70546eec

Merge base 5067f0a710; both sides kept. `docs/DECISIONS.md`, "Merge of main ac70546eec into TUI10", has the reasons.

## Conflicted files

- `apps/client/src/router.tsx`: main's routes; the track's `/outputs` named with them.
- `apps/client/test/page-data-chunks.test.tsx`: the cases of both.
- `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/BLOCKS.md`: the text of both.
- `docs/acceptance/suites.json`: main's. `tools/contract-frozen.json`: main's, then `pnpm contract:record`.
- `packages/blocks/package.json`: the exports of both.
- `packages/blocks/src/contract.ts`: `data()` takes main's `views` as 4th and the track's `env` as 5th argument.
- `packages/blocks/src/hooks.ts`: the hooks of both.
- `packages/blocks/src/fields/FieldValue.tsx`: main's, with the case `attachment`.
- `blocks/calendar/Component.tsx`, `blocks/list/Component.tsx`: main's look, view and label; the track's `leads` decides what is drawn as a button.
- `blocks/detail/Component.tsx`: edit needs the right and a bound event; delete does not ask `leads`.
- `packages/builder/src/Builder.tsx`, `context.tsx`, `forms/context.tsx`, `forms/SettingsForm.tsx`: the members of both; main's `queryable` takes the place of the track's `stored`.
- `packages/builder/src/page-editor/PageEditor.tsx`, `lookups.ts`, `puck/PuckEditor.tsx`, `puck/env.tsx`: both; the document preview loads on demand.
- `packages/builder/test/forms/settings-form.test.tsx`: the cases of both.
- `packages/config/src/resolve.ts`: main's proposals and links on the track's `trimBlocks` (`{ root, lost }`) and `closePages`.
- `packages/i18n/locales/en.json`: union by key; `ar-XB.json` made by its script.
- `packages/permissions/test/matrix/part-10b.test.ts`: main's short form; the track's stricter checks of a file moved to `part-10b-run.ts`.
- `packages/print/src/report/chart.ts`, `table.ts`, `test/report/table.test.ts`: main's drawing and time line, the track's models.
- `packages/print/src/report/screen.ts`: main's. The two files had different purposes (server: paper form of a shared screen; browser: entry of the report blocks), so the track's is `screen-entry.ts` behind the same export `@erp/print/report/screen`.
- `packages/runtime/src/AppRuntime.tsx`: the members of both.
- `packages/runtime/src/data/RuntimeDataProvider.tsx`: main's whole, with `building`, `outputs` (`mine: cache.mine`), `emails` and `askFor`.
- `packages/runtime/src/data/errors.ts`, `test/device/persist.test.ts`: both.
- `packages/runtime/src/nav/prefetch.ts`: both; nothing is asked before the periods are loaded, nor for another person.
- `packages/runtime/src/render/OpenPageProvider.tsx`: both; `mine` is taken before the import of the renderer and asked before `downloadBlob` and in the catch.
- `packages/server/src/print/build.ts`, `load.ts`, `locales/en.json`: a given page (main) is taken as given, any other is what the person sees (track).
- `packages/server/src/reports/export.ts`: both; the page is what the person sees, stored totals and copy as on main.
- `packages/server/test/shell/entries.test.ts`: main's rows and the entry `print.outputs`.

Rights changed: `packages/config/src/resolve.ts` (a proposed page is trimmed and closed like a published one), `packages/config/src/link-config.ts` (a link's page also loses what is made of a removed setting), `packages/server/src/print/build.ts`, `packages/server/src/print/load.ts`, `packages/server/src/reports/export.ts` (a file holds only what the person's page holds and does not say that something is hidden), `packages/runtime/src/data/RuntimeDataProvider.tsx`, `packages/runtime/src/render/OpenPageProvider.tsx`, `packages/runtime/src/nav/prefetch.ts` (nothing is asked, kept or handed out for another person than who asked), `packages/permissions/test/matrix/part-10b-run.ts`, `part-10b.test.ts`, `part-32-reports.test.ts` (the oracles). In each the stricter side holds; no new way to see something.

## Tests of main changed, because the track's rule is stricter

- `packages/config/test/resolve-proposed.test.ts`, `packages/config/test/server/portal-link.test.ts`, `packages/builder/test/assist/apply.test.tsx`: a list that lost every column, and a page that lost all it shows, is gone, not empty. The assistant still says why (`ProposedPage.tsx`).
- `packages/server/test/reports/export-reporting.test.ts`, `packages/server/test/print/given-page.test.ts`: no notice about hidden fields.
- `part-32-reports.test.ts`: 33 files instead of 42 read stored totals; a block that is not in the file asks nothing.

## First load

`shellKb` 346.9 (merged as it was: 347.91; main alone 341.96; ceiling 346.96). The periods of a report page load with the first such page, the report settings share helpers, classes used once are styles.

## Checks

- `pnpm db:setup`, `pnpm db:migrate`: ok. Typecheck (64 tasks), lint, check: ok.
- blocks, builder, runtime, print, config, permissions, client, i18n, ui: 734 files, 37,301 tests passed.
- server (print, reports, isolation, procedures, shell), api-contract, the admin template source: 245 files, 7,403 tests passed; 2 files (2 tests) skipped.
- db, tools, server ai and assistant, and the report blocks again: 574 files, 14,219 tests passed.

## Open

- An independent review of this merge (tenant isolation and rights) has not been done.
- A list with a saved view that also stores columns, all of them hidden from the person, goes whole (configuration.md §5.9), though the view could give others. The stricter rule was kept.
- `autobuild/plan.json` names `packages/print/src/report/screen.ts` for TUI10S13a; that file is now `screen-entry.ts`.
- No browser suite and no full `pnpm verify` was run. `autobuild/steps/tui10-checks.mjs` is untouched.
