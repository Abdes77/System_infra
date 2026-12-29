# TIMPUS11 · Places in the preview

> **NEEDS TIMPS IN MAIN.** The run is paused before this step until `origin/main` holds track TIMPS (`intake.preview.*`) and is merged into this branch.
> `node autobuild/steps/timpu-gate.mjs timps` must exit 0 before anything else; if it does not, report BLOCKED. It does not need TIMPUS10.

## Outcome

In the preview each value read from a document says where it was read, which ones a person should look at twice, and what of the
document nobody read.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/SPEC.md Q40.477; docs/design/part-40-documents.md D8, D11; docs/design/part-40-core.md 5.3
- TIMPS's preview as built, which wins over every document: the contract and handler of `intake.preview.get`, its job, its closing report
- packages/server/src/intake/document-store.ts; `status` in procedures/intake/documents.ts

## Owns

- The answer of `intake.preview.get` in contract and handler: one field added, nothing taken away; packages/server/src/intake/document-places.ts (new)
- packages/server/test/intake/document-preview.test.ts (new); isolation cases of the preview where the new field needs them; autobuild/FABLE_OWED.md

## Do not change

- How the preview is computed, its job, the load; the other files of TIMPS

## Interfaces

- A row's field value that came from a document gets `{ place, from: 'text' | 'picture', unsure? }`; a value from a file gets nothing. A value made of several cells names each place. The rights of the preview stay as they are: a value hidden there has no place either.
- The answer also holds, per document source: unread pages with why, the count of unused lines, marked text left out by page, `bodies_differ`; and rows whose cells all stand on the lines of another row are marked (TIMPU2's advice).
- Numbers and codes only, never `detail`. Names and values are plain text; the contract's comment says that a screen shows them isolated (`<bdi>`), never as HTML or a link.
- No frozen contract test names the import. If one had to change all the same, report BLOCKED with the clause.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-preview.test.ts packages/server/test/intake/preview` passes, so TIMPS's own preview tests too: a found table, an extracted one, a CSV beside them, a hidden field, a transform of two columns, a document with unread and marked lines, a colleague
- `timpu-gate.mjs tests packages/api-contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/intake-documents.test.ts` passes
- `node autobuild/steps/timpu-gate.mjs timps`, `outside`, `fences`, `owed TIMPUS11` and `phases` exit 0
- The report holds `Merged:` (the commit of main), `Frozen:`

## Out of scope

- A screen; the load.
