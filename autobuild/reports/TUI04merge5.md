STATUS: DONE

Merge of origin/main (e7da8fba17) into TUI04 (HEAD 1837d5641f, base 79c123d8e2). Nothing is committed; the settled files are added to the index.

## The conflicted files

- `packages/builder/src/store.ts`: main's store whole (refusal counter, `takeIn`, `afterRefusal`, `loadNew`, `propose`, `applyProposal`, `from`), with our `refused`, `refusedCode`, `forgetRefusal`. The error text and the refusal are now one state, set in three places (`sayRefused`, `sayMoved`, `NO_PROBLEM`), so main's rule "no success of something asked for before takes the word of a refusal away" holds for our cards too. What a workflow card says stays out of the line, now also for a refused page save.
- `packages/builder/src/Builder.tsx`: our cards and our rule for the line in the section Workflows, together with main's `assist.saysError`. While a proposal of the AI help hides the section, the builder says what the section would have said, as it does in the preview.
- `packages/builder/src/source.ts`: one `Partial<Pick<...>>` with main's `config` and our `workflows` and `people`.
- `packages/builder/src/page-editor/BlockPanel.tsx`: main's button without `aria-label` (its name is its visible text, QU05.38), our `addedAction(lookups)`.
- `packages/builder/src/page-editor/lookups.ts`: main's `lookupsOf(objects, { modes, features })`, `draftModes` and `useSame`; our `workflows` in it.
- `packages/builder/src/puck/PuckEditor.tsx`: main's `views` for the canvas, our `page` in the environment; `features` goes with it now.
- `packages/builder/src/puck/config.tsx`: as BlockPanel. What needs the chosen block moved into `ChosenBlockScope`, drawn only around a bound action: main's test draws the field outside Puck and the builder.
- `packages/builder/src/puck/env.tsx`: both type imports; `features` is a new optional member of `VisualEnv`.

## Wrong joins found and repaired

- `BlockPanel.tsx`: the settings form and our events section had the same React key (`node.id`). After choosing another list the old form stayed and edits went to the wrong block. This was in our branch before the merge; main's tests showed it (`raise.test.tsx`, `view-widget.test.tsx`). The section has a key of its own.
- `store.ts` with `RefusedNote.tsx`: main's new text "the draft was changed meanwhile" had no refusal code, so the section Workflows would have said that the draft could not be loaded. It now carries `draft_rev`. Cards of a refused publish stay beside it.
- `context.tsx`, `RefusedNote.tsx`: closing a refused proposal would have shown a wrong note in Workflows while the draft loads. New optional `errorSaid`.
- `context.tsx`, `PublishRefusal.tsx`: "Open the workflow" could be pressed while a proposal locks the builder. New optional `locked` turns it off.
- `workflow-editor/inputs/FormulaInput.tsx`: main's formula editor scrolls the chosen suggestion into sight itself; our second scroll is gone.
- `workflow-editor/Section.tsx`: uses main's `lazySection`, so a part that cannot be loaded is said in the tab.
- `packages/i18n/locales/{en,ar-XB}.json`: `workflowEditor` stood after `sharing`, but `init.ts` and the test of the namespaces have it before. Order only; the content is equal to the settled files. `pnpm i18n:test-language` was run.
- `sections.ts`: only its comment, which now names the workflows.

Read, nothing to repair: `forms/context.tsx`, `PageEditor.tsx`, `packages/builder/package.json`, `access.test.tsx`, `.dependency-cruiser.cjs`, `packages/config/src/index.ts`, `packages/server/src/index.ts`, `procedures/workflows.ts`, `packages/i18n/src/init.ts`, `apps/admin/src/routes/upgrades/page.tsx`, `packages/api-contract-admin/src/{contract,index}.ts`.

## Tests

- Changed: `test/workflow-editor/run-workflow.test.tsx`, helper `addAction`: finds the button by its visible text "Add an action: On click" instead of the `aria-label` "Add an action (On click)", which main removed for QU05.38. No other expectation changed; none was skipped or deleted.
- New: `test/workflow-editor/refusal-and-moved.test.tsx` (6 cases: the joined refusals above), `test/workflow-editor/not-loaded.test.tsx` (the section that cannot be loaded).

## What was run, on the final code

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test packages/builder/test packages/i18n`: exit 0, 119 files, 3443 tests passed.
- `pnpm test packages/server/test/workflows packages/server/test/shell`: exit 0, 48 files, 641 passed, 2 skipped (this merge step touched no server test).
- `pnpm test apps/client/test apps/admin/test`: exit 0, 112 files, 2832 passed.

Deviations: changed beside the eight files, for the repairs above: `context.tsx`, `sections.ts`, `workflow-editor/{PublishRefusal,RefusedNote,Section}.tsx`, `workflow-editor/inputs/FormulaInput.tsx` and the order in the two catalogs.

## Not verified

- No browser test (`pnpm test:e2e`, `pnpm test:a11y`) and no full `pnpm verify`. That a suggestion scrolls into sight inside the workflow drawer is now main's code alone and was tested in jsdom only, without layout.
- The step forms of the workflow editor (`workflow-editor/steps/index.ts`) still use plain `lazy`: a step form whose code cannot be loaded is not said in its place. Not caused by the merge, left as it is.
- The workflow formula inputs still offer every field name of the draft; main's own formula editors leave out fields hidden from the person (`formulas/shown.ts`). Not joined: it is a change of behaviour, not a conflict.
