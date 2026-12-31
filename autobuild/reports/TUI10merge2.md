# TUI10: merge of main cd8892af03 (bundle 21)

Merge base ebb138158a; both sides kept. Reasons: `docs/DECISIONS.md`, "Merge of main cd8892af03 (bundle 21) into TUI10".

## Conflicted files

- `autobuild/kpi.json`, `docs/acceptance/suites.json`: main's.
- `docs/DECISIONS.md`, `docs/KPI_LOG.md`: the lines of both, main's first.
- `docs/BLOCKS.md`: the track's sections, main's heading "Detail: delete, files, ..." in place of the old one.
- `packages/blocks/src/fields/FieldValue.tsx`: main's; `attachment` once (git had put both cases in without a conflict there).
- `packages/blocks/src/hooks.ts`: the members and hooks of both (`outputs`, `emails`, `building`; `recordFiles`, `modules`).
- `packages/builder/src/Builder.tsx`: the track's registry, main's `rolePickerRoles`; `rolesOf` is no longer used here.
- `packages/builder/src/page-editor/PageEditor.tsx`: the track's layout, type scope and preview, with main's `portalNote`.
- `packages/runtime/src/data/RuntimeDataProvider.tsx`: main's whole, plus `building`, `outputs`, `emails`, `askFor`. Printing takes `mine: cache.mine`.
- `packages/runtime/src/data/print.ts`: names the members only; the track's bodies stand in main's `print/access.ts` (one chunk for `print`, `outputs`, `emails`). `print` takes its file and e-mail members from the other two.
- `packages/server/test/shell/entries.test.ts`: main's rows with `print.outputs` in each; the track's last row has main's portal entries. NOT RUN: it needs a database.

Not in conflict, changed because of the merge:

- `packages/builder/src/print/DocumentPreviewPanel.tsx`: the reading code now loads at the first use. Only the document waits for it; a failed load is said there, with "Try again", and the builder stays. New case `packages/builder/test/print/reader-not-loaded.test.tsx`, red without the change.
- `apps/client/test/outputs/outputs.test.tsx`: loads that chunk ahead in `beforeAll`, as main's `owner.test.tsx` does with its own; one case was red without it. No assertion changed.
- `pnpm-lock.yaml`: main's, then `pnpm install`.

Rights changed: `packages/runtime/src/data/print.ts`, `packages/runtime/src/data/print/access.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx` (a print or a download is refused before it is asked once somebody else is signed in, also while its code loads, and its answer is dropped; a refused read shows nothing of its last answer), `packages/blocks/src/fields/FieldValue.tsx` (main's: no id of a person, company, record or file is shown). No new way to see something.

## Silent doubles

- Read by script: lines each side had added in the files both changed, keys of all catalogues, migration numbers. Found: the `attachment` case above, and the last row of `entries.test.ts` that lacked main's entries. Both repaired.
- `platform/0646` stands twice (`limits_text`, `limits_zero`): main has it so.
- `pnpm ai:catalogue` changes nothing; `pnpm contract:record`: nothing to record. `tools/accept/suites.json` (`minPassed`) is main's; the track had not changed it.
- `git diff cd8892af03` is empty for `autobuild/archive` and `e2e/admin/tenants.spec.ts`; this run's own files are as they were.

## Tests (phase 1, only the projects without a database)

- Typecheck: 65 of 65 tasks, and `tools`. Lint: no error (62 warnings).
- runtime 155 files, 2,978 tests; blocks 148, 2,726; builder 110, 3,146; print 47, 989; ui 36, 833; i18n 1, 12; client 119, 3,626. All passed.

## Open

- Phase 2: database tests (first `entries.test.ts`), `pnpm check`, bundle size. The first load was not measured.
- An independent review of the rights part of this merge has not been done.
- No browser suite was run.
- A press for a file whose code cannot be loaded reads as a file that could not be made or downloaded; another try within 5 s fails at once (main's `later.ts`).
- When that code fails to load in a page, the block says so and has no "Try again" (main's boundary of a block).
