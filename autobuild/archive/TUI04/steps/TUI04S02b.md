# TUI04S02b · The page of one workflow: frame, drawer, check and problem texts

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work. This step builds its screens in the design of `autobuild/designs/vanyre/`; the measures are in the spec's section 4, no builder opens the mock-ups.
Paths: `B/` is `packages/builder/src/`, `W/` is `packages/builder/src/workflow-editor/`.
Depends on: TUI04S02a. Requirements: QU04.1, QU04.6.

## Outcome

Opening a workflow shows its page: name, description, switch, the two cards "Starts" and "Runs with the rights of", a place for the tree, and its problems in words. The drawer, the check while editing and the problem texts are the parts every form of the next steps uses.

## Read

- autobuild/SPEC.md sections 2.2 (`workflows.check`), 2.3, 2.4, 4.1 ("One workflow", "A feature that is off", "Saving", "Check", "Staff")
- W/{Workflows,WorkflowList,RefusedNote}.tsx, W/{trigger-words,issues,ops}.ts; packages/builder/test/workflow-editor/helpers.tsx
- packages/builder/src/forms/{LocalizedTextEditor,parts}.tsx; packages/ui/src/components/ui/{sheet,dialog}.tsx
- packages/workflow/src/refs.ts (`workflowFeatureUnits`); packages/config/src/workflow-check.ts, only the comment and signature of `workflowFormulaIssues`

## Owns

- W/{WorkflowEditor,EditorDrawer,FeatureOff}.tsx, W/{use-workflow-check,issue-text}.ts(x) (new), its place in W/Workflows.tsx; packages/builder/test/workflow-editor/{editor,check}.test.tsx (new)
- `packages/i18n/locales/en.json` (`workflowEditor:editor.*`, `workflowEditor:issue.*`) and the generated `ar-XB.json` (`pnpm i18n:test-language`); lines at the end of `docs/DECISIONS.md`

## Do not change

- What the step's `protect` list holds: the frozen contract tests, `docs/contracts`, migrations, `docs/design`, `docs/plan`, `docs/REQUIREMENTS.md`, feature keys, plans and templates, `tools/checks`, the configurations of the test runners, the shell and its tokens (TUI01), the blocks `form` and `detail` (TUI09), `autobuild/` except your report.
- The logic of the spec's 2.3 (`packages/workflow/src`, `W/{list,ops,issues,button}.ts`): use it; a second copy is refused at the review. Proven wrong there: repair it with a test that shows it, and say so.

## Interfaces

- `useWorkflowCheck(id, body)`: `{ state: 'checking' | 'done' | 'failed', places: WorkflowIssuePlaces, at(path, { below }?): WorkflowIssue[], features: string[], retry() }`; 400 ms after the last change, a late answer is dropped, the same body is not asked twice. With `api.workflows` the server checks; without it (staff) the browser does, by `import()` of `workflowFormulaIssues` and `treeIssues`, so that no parser loads otherwise. The provider sits in `WorkflowEditor`; S03 to S08 read it with `useIssues(path)`.
- `EditorDrawer { open, title, description?, dirty, canSave, cannotSaveReason?, onSave(): Promise<boolean>, onClose(), children }` over `Sheet`, measures of section 4: closing with changes asks; a refused save keeps the drawer and what was typed, with `RefusedNote` in it; focus goes back.
- `issueText(t, issue, covered?)`: `workflowEditor:issue.<code>`, else `formula:issue.<code>` with `name`, else a general sentence.
- `FeatureOff`: while the body needs a key that is off, the server refuses **every** change that leaves the need in place (rename, move, switch off, remove one of two). The page then says which function is off and that nothing can be saved until it is on or gone, locks its forms, and offers "Remove all steps that need it" (one operation; not for a trigger) and "Remove the workflow".
- `WorkflowEditor` has named places for S04 (the two drawers) and S05 (the tree); until then the cards show their words only.

## Done when

- `pnpm test packages/builder/test/workflow-editor packages/i18n` passes; `check.test.tsx` (fake timers): one call per pause of 400 ms, a late answer dropped, failed and "Check again", the same body once (KU4e); the browser's check without `api.workflows` gives the same problems for a table of bodies
- every code of section 2.4 has its words (a test goes through the list)
- a feature off: two steps that need it, one step, the trigger; what is offered works in one operation and nothing else is sent
- the drawer: each way of closing while clean, dirty and saving; a refused save; focus back on its opener
- with the keyboard alone: open a workflow, change its name, come back to its row; at 390 px no sideways scroll
- `pnpm bundle:report` exits 0 (no parser in the shell)
- the full verify, proven as section 6 says (`verified`)

## Out of scope

- Trigger and rights forms (S04), the tree (S05), step forms, the button action (S09a) and refused publishes (S09b).
