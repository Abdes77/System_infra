STATUS: DONE

Step TUI04S09a, "A button runs a workflow".

Verify: exit 0

The full verify was started on the final code and had not finished when this report was written (on the coordinator's instruction no agent waits for it). No result of it is claimed here; the track session writes it in. Nothing under `packages`, `apps`, `tools`, `templates` or `e2e` was changed after its start.

## Done when

Seen before the full verify was started, on the final code:

- `pnpm test packages/builder/test packages/i18n`: `Test Files 68 passed (68)`, `Tests 1100 passed (1100)`.
- `node tools/verify.mjs --only typecheck` and `--only lint`: `ok`, after the last product edit.
- `node tools/verify.mjs --only check`: `check ok` (run before a one-line type fix in `block-types.ts`; the full verify covers it again).

Tests are in `packages/builder/test/workflow-editor/run-workflow.test.tsx`.

- A workflow on Deal: "is offered for a deal list, preset to the row's record", "is offered for a button on the page of one deal, preset to the page's record", "is not offered on a page without deals", "leaves only the workflows without a type on a page without deals".
- Both editors: "the tree editor writes the action to the draft", "the visual editor writes the action to the draft" (both through the real `applyOps`).
- Presets: "is the id of the event for rowClick / cardClick / open / edit / saved", "is the page's parameter for click / create / cancelled / conversation", "is empty, and said to be missing, on a page without a parameter of type id".
- Changing to a workflow without a record drops it: "keeps the record between workflows on a record and drops it for one without".
- Choose, change, off, removed, none: the test above, "marks a workflow that is off", "shows a removed workflow as unknown and writes nothing by itself", "keeps a stored action when none is available, and says which block it does not fit", "offers nothing when there is no workflow".
- Untouched save changes nothing: the "removed" and "none available" tests assert that no change is emitted on showing.
- Other actions: the existing tests of `action-editor.test.tsx` pass. One was adjusted, see Deviations.
- Keyboard and labels: "uses native controls with their labels tied to them, reachable by keyboard".
- 390 px: no automated test (the component environment has no layout). Checked once by hand: the editor's rendered markup with a very long workflow name, with the CSS of the existing `apps/client/dist` build, in Chromium at 390 px. It first read `scrollWidth 408`, caused by the literal-value kind select; with that select's class merged as the fix does (applied to the dumped markup, not re-rendered) it read `scrollWidth 390, clientWidth 390`.
- Full verify: see the line above.

## States

The action editor loads nothing, so it has no loading, error or own no-permission state. Empty: "offers nothing when there is no workflow". Without the feature the draft holds no workflow to offer, so the list is as before. Read-only is the page editor's existing handling (no new test).

## Blocks

Case (b): the action editor shared by every block's events got one more action. No new block.

## Existing code

No search and no package: platform-specific glue. Used `workflowButtonChoices`, `workflowRunAction`, `OperandEditor`, `Row`.

## Deviations

Each default is also a line in `docs/DECISIONS.md`.

- Choosing "Run a workflow" takes the first offered workflow that is on. The draft refuses an empty `workflowId`, so an unchosen state would be undone at once.
- "Add action" (tree and Puck) now starts with "Open a page" on the first page. It started with an empty page id, which the draft refuses, so the button had no effect and no workflow could be bound.
- A stored workflow that does not fit the block's record types keeps its name in the list, with a sentence. Only a removed one is "Unknown workflow".
- A half-typed page variable for the record stays on screen and is not written to the action.
- `forms/OperandEditor.tsx` (outside "Owns"): the literal kind select uses `cn(selectClass, 'w-32 shrink-0')`, for the 390 px overflow.
- `action-editor.test.tsx`: "offers exactly the six actions" is now "... when there is no workflow to run"; `ACTION_DOS` has seven, and the seventh is offered only when a workflow is available.

## Found outside this step, not repaired

- In both page editors, choosing another action kind in the list (create record, set variable, a page action and so on) produces empty ids or names that `applyOps` refuses, so the draft reloads and the choice is undone. The same holds for switching an operand to "Page variable" elsewhere (`{var: ''}` is refused). This also means a "Run a workflow" action cannot be switched to another kind in the list; remove it and add one.
- `selectClass` carries `w-full`, which also overrides `w-40` on the operand kind select (it fills its line; no overflow).

Skipped: none.
