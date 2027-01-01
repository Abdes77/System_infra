# TIMPUS11 · Places in the preview

> **NEEDS TIMPS IN MAIN.** The run is paused before this step until `origin/main` holds track TIMPS (`intake.preview.*`) and is merged into this branch.
> `node autobuild/steps/timpu-gate.mjs timps` must exit 0 before anything else; if it does not, report BLOCKED. It does not need TIMPUS10.

## Outcome

In the preview each value read from a document says where it was read, which ones a person should look at twice, and what of the
document nobody read.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/SPEC.md Q40.477; docs/design/part-40-documents.md D8, D11; docs/design/part-40-core.md 5.3
- TIMPS's preview as built, which wins over every document (names as on its branch at a005c46812): `packages/api-contract/src/contract/intake/preview.ts` (`intakePreviewOutputSchema`, `intakePreviewExampleSchema`);
  `packages/server/src/procedures/intake/preview.ts`; `readPreview`, `examplesOf`, `rowsAsked`, `valuesOf`, `showsOf` in `packages/server/src/intake/preview-read.ts`; its job `jobs/intake-preview.ts`; its closing report. `PlanField` in packages/intake/src/types.ts
- Beside it, to know and not to change: `load.ts` and `report.ts` in the same two folders
- packages/server/src/intake/document-store.ts; `status` in procedures/intake/documents.ts

## Owns

- The answer of `intake.preview.get`: fields added, nothing taken away, in contract/intake/preview.ts and packages/server/src/intake/preview-read.ts; packages/server/src/intake/document-places.ts (new), which holds all that is more than a line there
- packages/server/test/intake/document-preview.test.ts (new); `packages/server/test/isolation/intake-cases/preview.ts` where the new fields need a case; autobuild/FABLE_OWED.md

## Do not change

- How the preview is computed (`preview.ts`, `rows.ts`), its job, the load, the report; the other files of TIMPS

## Interfaces

- **The contract of TIMPS is stable.** What holds there: `intake.load.start` refuses with `CONFLICT`, and with `confirm_updates` and `confirm_columns` `missing` always holds all three lists (`updates`, `unusedColumns`, `unusedTables`; empty where nothing is missing);
  tables are named by their key everywhere (`object`); `intake.report.get` answers any run of the project, one of kind `extract` too; each page of `intake.report.skipped` is a whole CSV file of one table. This step changes none of it.
- An example gets `places` beside `values` (whose form stays): by the key of a field, for a value that came from a document, the list of its `{ place, from: 'text' | 'picture', unsure? }`; a value from a file gets nothing. A value made of several cells (`PlanField.from.columns`, and a column its `transform` names) names each place.
  They come from `intake_rows.places`, in the order of `cells`, which `rowsAsked` does not read yet. The rights of the preview stay as they are: a value that is not in `values` has no place either.
- The answer also holds, per document source: unread pages with why, the count of unused lines, marked text left out by page, and the notice `bodies_differ`: the table of such a message is there and can be loaded, and the person is told that its two bodies differ; and rows whose cells all stand on the lines of another row are marked (TIMPU2's advice).
- Numbers and codes only, never `detail`. Names and values are plain text; the contract's comment says that a screen shows them isolated (`<bdi>`), never as HTML or a link.
- No frozen contract test names the import. If one had to change all the same, report BLOCKED with the clause.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-preview.test.ts packages/server/test/intake/preview` passes, so TIMPS's `preview.test.ts` and `preview-procedures.test.ts` too: a found table, an extracted one, a CSV beside them, a hidden field, a transform of two columns, a document with unread and marked lines, an e-mail whose bodies differ (its table with places, and the notice), a colleague
- `timpu-gate.mjs tests packages/api-contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/intake-documents.test.ts` passes
- `node autobuild/steps/timpu-gate.mjs timps`, `outside`, `fences`, `owed TIMPUS11` and `phases` exit 0
- The report holds `Merged:` (the commit of main), `Frozen:`

## Out of scope

- A screen; the load.
