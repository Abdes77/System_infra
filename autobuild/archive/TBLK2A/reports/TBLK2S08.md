STATUS: DONE

# TBLK2S08 · One reading hook, and reading ahead

Shell: shellKb 343.71 before, 344.38 after (`pnpm bundle:report`, 344,380 bytes; `pass: true`). The merged main 2efc83bb8f has 342.58, so the track adds 1.80 kB of its 2 kB (at most 344.58): 0.2 kB is left for the steps after this one.

## Done when

1. **rows.test.tsx**: the same component over records and over a view draws the same table, the source changes while it is drawn, without `modules`, an unknown sort. It is two files, see "Deviations":
   - `packages/blocks/test/rows.test.tsx`, 9 cases over a fake runtime, whose two sources run different React hooks;
   - `packages/runtime/test/modules/rows.test.tsx`, 15 cases over the real `RuntimeDataProvider` and the stand-in of S07. Also here: a hidden column, a computed field, `truncated`, what is unavailable asks nothing.
2. **ahead-modules.test.tsx**, 19 cases: hover, click and drawing make one request and the first drawing has the rows; a click during the hover joins its read; a page without a module need asks what it asked before and loads no catalogue. Also: grant, feature, retired, other kind, unknown; stale answers; refusals; no connection; somebody else signs in while the catalogue loads; `wide`.
3. **define.test.ts**: two cases added (list, one), none of today changed. `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`, exit 0.
4. - The step's tests (first command of the brief): `Test Files 23 passed (23)`, `Tests 296 passed (296)`.
   - `pnpm test packages/blocks`: `Test Files 125 passed (125)`, `Tests 2030 passed (2030)`.
   - `Shell:` at the top.

Also run: `pnpm test packages/runtime apps/client packages/builder apps/admin`: exit 0, `Test Files 413 passed (413)`, `Tests 10944 passed (10944)`. That was before the hook's test was split into two files; no source file changed after it, and both files are in the runs above. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 on the final code. `pnpm verify` was not run, as the brief says.

Seven single faults were put into the code (catalogue not kept for the client, a second read at drawing, no check who is signed in, no `AHEAD`, no recovery from a hidden column, print not asking `source`, the unused branch asking). Each made at least one case fail; the files were put back. One of these runs failed 17 cases instead of 2, because a case of mine took it for granted that the catalogue's load begins within eight ticks. It now waits for it; twelve runs, four at a time, passed after that.

## What was built

- `packages/blocks/src/rows.ts`: `useRows`, `RowsState`, `RowsColumn`, `SourceRow`, `RowsSource`.
- `packages/blocks/src/known-rows.ts`: what of a question a source can answer; used by the hook and by reading ahead, so both name one key.
- `DataNeed` with `source: 'module'`; `ModuleRowsState.truncated?`.
- `packages/runtime/src/data/modules.ts`: query options shared by the hooks and `viewAhead`; `prefetch.ts` calls that.
- Print: `printNeeds` gives needs of records only (`PrintableNeed`).

Readers of `DataNeed`: `nav/prefetch.ts`, `print/tree.ts`, `print/printPage.ts` (its casts on `kind: 'list'` would have taken a view for a record list, and TypeScript said nothing), `tools/kpi/experiments-child.ts`. The server's print has a type of its own (`PrintNeed`).

## Deviations:

- **The test of the hook is in two places.** The check `imports` does not let `packages/blocks`, its tests included, import the runtime, where the stand-in of S07 is. No exception was made.
- **A file of its own for the pure part** (`known-rows.ts`): it is in the shell with the prefetch; in `rows.ts` it would take the hook there with it as soon as a block uses it.
- **A column hidden from a person is not known before the first answer**: `ViewInfo` does not say it. So "left out before the call" holds for columns that are gone or not marked. A question by a hidden column is refused once or twice, then asked without it; the refusal is never on screen. It comes back only when the block is drawn anew, and for up to five minutes not even then, while the cache holds the refusal.
- **An answer of a view younger than 10 s is not read again when a block is drawn.** Record lists do read again there. "Hover and click make one request" would not hold otherwise.
- **Files outside "Owns"**: `data/ahead.ts` holds `PREFETCH_STALE_MS` (exported on from `prefetch.ts`); `data/formulas.ts` and `keys.ts`, so that `usePlans('')` asks nothing; one line in `tools/kpi/experiments-child.ts`; `packages/blocks/test/calendar/definition.test.ts` asks `source` before `typeId`, because the type is wider now (same expectations).

For the steps that use the hook (TBLK5, TBLK6):

- The columns of records are the type's own fields. A system field (`createdAt`, `ownerId`) can be sorted and filtered by but is no column.
- `useRows` takes the record types from `BlockRuntime.recordTypes`. The runtime of an assistant's screen (`AnswerScreen.tsx`, `readingRuntime`) has none, so `useRows` is `unavailable` there until that member is added.
- The reading ahead of a need of records does not clean its filter, as before: a page of today must ask what it asked. A block that uses `useRows` over records with an old filter is then read once in vain.

Choices are in `docs/DECISIONS.md` (nine lines, TBLK2S08, and the record line).

Existing code (rule 14): not searched, this is glue of the platform over TanStack Query, which is installed. No file was copied.

NOT FROM BLOCKS: none; the step has no screen.

## Skipped:

None.
