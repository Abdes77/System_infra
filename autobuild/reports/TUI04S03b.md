STATUS: DONE

# TUI04S03b: the formula input is TUI05's editor

`W/inputs/FormulaInput.tsx` draws `LazyFormulaEditor`. The `Textarea` stand-in is gone. No file of TUI05 was copied
or changed. The full verify is also the full verify of the merge `ea7626fc4`.

Verify: exit 0

(`tui04-checks.mjs run TUI04S03b verify`: `verify: ok in 3560.1 s`; 110,942 tests passed, 63 skipped,
2,497 files. No product file was changed after it.)

## Done when

1. `pnpm test packages/builder/test packages/i18n packages/ui/test`: `Test Files 63 passed (63), Tests 867 passed (867)`,
   `formula-input-source.test.ts` among them.
   `node autobuild/steps/tui04-checks.mjs editor`: `TUI05's editor of main is used`.
2. Tests (T is `workflow-editor/trigger-form.test.tsx`, I is `inputs.test.tsx` beside it):
   - A name and a function suggested and taken by the keyboard: T "takes a name and a function by the keyboard".
   - A variable of a step's place offered there and not elsewhere: I "at %s offers the record a step before made: %s".
     Names of the drawer's copy, not of the saved trigger: T "offers the names of the copy being edited, ...".
   - Drawn without `records.formulas` and with a source without `api.formulas`, and with the feature on, asking no
     formula procedure: T "is drawn %s and asks no formula procedure" (no test source has `api.formulas`).
   - A problem once: I "says one the editor has words for once". One the editor has no words for, and one without a
     place: I "says %s in our words, tied to the input". Several: I "says every problem, each once".
   - Untouched save sends nothing: T "an untouched save" (existing, unchanged, now over the editor).
   - Escape: T "closes the list with Escape first, and only then asks about the drawer".
3. S03's and S04's tests pass. Three of S03's tests in I now read the editor's message line. They assert the same
   exact sentence (`messages(host)` equals `[name]`), and that the input's description holds it. The description now
   also holds the hint and the editor's place lines, so `toBe` on the whole description became `toContain`.
   "No `aria-invalid`" is now `aria-invalid="false"`, which is what the editor writes.
4. `pnpm bundle:report`: exit 0, `Client shell (entry and static imports), gzip: 321.2 kB (target <= 350 kB)`.
   Neither `formula-editor-*.js` (4.37 kB) nor the function chunks (`functions-*.js`, `all-*.js` 11.08 kB) is in the
   shell. See Deviations for the builder's own chunk.
5. Full verify: above. Also alone: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each
   ended `verify: ok`.

## States and keyboard

The input is a part of the trigger drawer. Loading: the editor's Suspense text (`LazyFormulaEditor`). Checking and
check failed: the drawer's own note, `DrawerCheckNote`, as before. Empty: an empty condition is not stored (existing
trigger-form tests). Error: I "says ... tied to the input". Read-only: the drawer cannot be saved while locked, as
before. No permission: the section itself, unchanged. Keyboard: the name/function and Escape tests in T.

## For the reviewer and the chain session

- **What is hidden from the person is not known in the browser.** `packages/server/src/procedures/workflows.ts`
  184 to 188 works out `hidden` inside `workflows.check`, and the answer carries only `issues` and `features`
  (from line 189). So the list offers every name of the draft, and a hidden one is refused by the check when used
  (`unknown_name`). No second rule was built. Offering only readable names needs the check (TUI05's) to say
  what is hidden.
- Not looked at in Chromium (1280 and 390 px, `ar-XB`): no browser test was added, `e2e` is protected in this step.
  The list is the editor's own, in the flow of the drawer body with the input's width.
- The merge `ea7626fc4`: nothing of it was changed here.
- No catalog text was added or removed.

Deviations:
- The brief says `issues` from `useIssues(path)`. The editor shows only the first issue it gets and takes no
  description, so it gets the first issue it has words for. All others are listed under it in our words
  (`ErrorList`). `aria-describedby`, `aria-invalid` and `required` are set on its text area from `FormulaInput`
  (a `MutationObserver`, because the editor is loaded late). A property of `FormulaEditor` for these would
  replace that; `packages/ui/src/formula-editor` is frozen for this step.
- New `FormulaBodyProvider` (exported by `FormulaInput.tsx`): the trigger drawer edits a copy, and `FormulaInput`
  keeps its properties. The forms of S06 to S08 that edit a step's copy can use it too; without it the saved body is read.
- `TemplateInput.tsx` (not under "Owns"): its catalog words moved to `workflowWords` in `names.ts`, so both inputs
  share them.
- `.dependency-cruiser.cjs`: the builder's formula entry went from `index`, `eval`, `print` (unused) to `functions`
  only, as the brief says; the two lines of ARCHITECTURE section 2 follow.
- "The function list is not loaded with the builder": `FormulaInput` imports it only dynamically. The function
  implementations (`all-*.js`) are nevertheless a static import of other lazy chunks of the builder, through
  `@erp/config`'s workflow check, which this step did not change. They are not in the first load.
- `pnpm-lock.yaml`: the one workspace link `@erp/formula` of the builder.
- New test helper `packages/builder/test/workflow-editor/formula.ts`.

Skipped: none.

Existing code: nothing was searched; the step wires existing parts (`LazyFormulaEditor`, `functionList`,
`workflowNamesAt`, `ErrorList`, `issueText`).
