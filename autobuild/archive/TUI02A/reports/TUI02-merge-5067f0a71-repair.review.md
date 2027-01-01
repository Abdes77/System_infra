VERDICT: APPROVED

Independent review, 29 December 2026, of the repair of `packages/blocks/src/blocks/list/FilterEditor.tsx` after merge bf88ec572 (main 5067f0a71 into TUI02). The reviewer did not see the work. The saved content was right and was taken as it is.

## The fault

- Without the repair (HEAD 3ca1247ff) `tools/bundle/test/blocks-side-effects.test.ts` is red: 1 failed, 3 passed; the only finding is `FilterEditor.tsx: const NamedValue = named<ValueEditorProps>(ValueEditor);`.
- It comes from the merge. The test's own checker (`import-effects.ts`), run on the file of each commit, finds nothing in the track's parent 167e9f1dd, nothing in main 5067f0a71, and that one line in bf88ec572. Main calls `named` inside `CONTROLS`; the merge took the call out into a constant of its own so that the track's `FilterValue` could use it.
- The review of the merge (`TUI02-merge-5067f0a71.review.md`) does not mention it.

## The repair

- Same behaviour. The body of `FilterValue` is unchanged; it gets the named control as an argument (`valueWithUnits(named(ValueEditor))`) and no longer from a constant. It is still made once, when the module is loaded, so the component keeps its identity between renders and an input keeps its focus.
- Main's form: against main the file now differs only by `FieldInput`, `valueWithUnits` around main's `named<ValueEditorProps>(ValueEditor)`, the type import for it, and the `orgUnit` line of the fields.
- Info, no repair: the calls inside `CONTROLS` still run at import, as main's do. The checker reads only lines at column 0, so it does not see them. `named` and `valueWithUnits` only return a function, so the rule the test protects (nothing is lost when the module is dropped) holds.
- No test or check was changed: 64ab2b731 differs from its parent in this file and `autobuild/state.json` only.

## Run by the reviewer, with the repair in place

- `vitest run tools/bundle/test/blocks-side-effects.test.ts packages/blocks/test/list`: exit 0, 7 files, 105 tests passed.
- `pnpm --filter @erp/blocks typecheck`: exit 0. `biome check` of the file: exit 0, no fixes.
- These ran in the working tree that also holds the uncommitted work of TUI02S07a (`packages/builder`, `packages/i18n`), which was not touched.

## The content

- Byte for byte the content of 64ab2b731: both are git blob `d5c120c071cdc42afd921070368090ea2e64100c`.
- No full `pnpm verify` was run by the reviewer. The one of 18:40 UTC (`.tmp/TUI02S07a-verify.log`) ends with exit 0 in 8302 s and shows the side-effects test green (4 tests), which the unrepaired file cannot give. The log does not record the blob it ran on.
