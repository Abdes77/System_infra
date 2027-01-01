# TUI04S03b · The formula input is TUI05's editor

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work.
Paths: `B/` is `packages/builder/src/`, `W/` is `packages/builder/src/workflow-editor/`.
Depends on: TUI04S03, TUI04S04. Requirements: QU04.4. Why: the merge of main `fccd63fb6` (commit `ea7626fc4`) brought TUI05's editor, and `packages/builder/test/workflow-editor/formula-input-source.test.ts` is red until this step is done. **It is the only test known to be red on this tree.** The full verify of this step is also the full verify of that merge.

## Outcome

Every formula of a workflow is written in the editor of `@erp/ui/formula-editor`: suggestions of the names and functions that may be used at that place, problems in place. The stand-in is gone. No second editor, no copy of a file of TUI05.

## Read

- autobuild/SPEC.md section 5, row "Formula editor"; the reports of TUI04S03 and TUI04S04 with their reviews
- W/inputs/{FormulaInput.tsx,names.ts}, W/{TriggerForm,EditorDrawer}.tsx, W/{use-workflow-check,issue-text}.ts; B/formulas/{LazyFormulaEditor,tools}.tsx, B/formulas/names.ts; packages/ui/src/formula-editor/ (whole) and its tests; where TUI05 draws it in B/schema-editor
- packages/formula/src/functions/{index,registry}.ts; packages/server/src/procedures/formulas.ts 340 to 370 (the shape of a function)

## Owns

- W/inputs/{FormulaInput.tsx,names.ts}; W/{TriggerForm,EditorDrawer}.tsx only where the editor needs it (focus, Escape, width); packages/builder/test/workflow-editor/
- packages/builder/package.json (`"@erp/formula": "workspace:*"`), pnpm-lock.yaml, .dependency-cruiser.cjs (the builder may import `@erp/formula/functions`, nothing else of it), the line of `builder` in section 2 of docs/ARCHITECTURE.md: only if needed
- `packages/i18n/locales/en.json` (`workflowEditor:*`: what is needed; texts nobody uses any more leave) and the generated `ar-XB.json` (`pnpm i18n:test-language`); lines at the end of `docs/DECISIONS.md`

## Do not change

- What `protect` of this step in autobuild/plan.json holds; `packages/ui/src/formula-editor` and `B/formulas` (TUI05's: used, not changed). A fault there: `STATUS: BLOCKED` with file and line, or a line for the chain session when the step can go on.
- `formula-input-source.test.ts` as an assertion: it passes because `FormulaInput.tsx` uses `LazyFormulaEditor` and has no `Textarea`.

## Interfaces

- `FormulaInput` keeps its properties, so no caller changes. It draws `LazyFormulaEditor` with `issues` from `useIssues(path)` (not `check`: the workflow's check is the one that knows the variables), `names` of `workflowNamesAt(body, stepId, schema, lang)` and the functions of `functionList()`, loaded with the editor and not with the builder.
- **It is drawn whatever `useFormulaTools()` says.** Those tools are for record formulas and are null without the feature `records.formulas` and in the staff app; a condition of a workflow needs neither. Nothing of the tenant's API is called by the input.
- Names are only those the person may read under the **draft**, as the check answers them; a name hidden there is not offered. Where the tree does not know what is hidden from the person, say so in the report with the line, and build no second rule.
- Every problem the check gives stays readable in our words (`issueText`): when the editor's own words cover a code, they are not shown twice; a code it does not know, or a problem without a position, still shows its text, tied to the input by `aria-describedby`.
- `required` and the hint stay. A formula stays `dir="ltr"`, in `ar-XB` too. A long list of suggestions stays inside the drawer at 390 px.
- Escape closes an open list of suggestions and not the drawer; a second Escape does what it did before. The focus stays in the drawer.

## Done when

- `pnpm test packages/builder/test packages/i18n packages/ui/test` passes, `formula-input-source.test.ts` among them; `node autobuild/steps/tui04-checks.mjs editor` exits 0
- tests: a name and a function are suggested and taken by the keyboard in the trigger's condition; a variable of a step's place is offered there and not elsewhere; the input is drawn without `records.formulas` and with a source without `api.formulas`; a problem shows once, and one the editor has no words for shows ours; opening a trigger form and saving untouched sends nothing new; Escape as above
- S04's and S03's tests pass; one that typed into the text area types into the editor and asserts as strictly as before
- `pnpm bundle:report` exits 0: neither the editor nor the function list is in the first load, the reading stands in the report
- the full verify, proven as section 6 says (`verified`)

## The reviewer

Plants: `check` given instead of `issues`; the names of another step; the input hidden when the tools are null; an unknown code dropped; Escape reaching the drawer. A test turns red for each. Looks at the trigger form in Chromium at 1280 and 390 px, English and `ar-XB`, with the list open. **Reads the merge** `ea7626fc4` as well: what of main's was touched by hand (`B/Builder.tsx`, `B/source.ts`, `docs/contracts/configuration.md` 7.14, 7.15 and 10.7, the two lists).

## Out of scope

- The steps' forms (S06 to S08), the shell, the limits (S15).
