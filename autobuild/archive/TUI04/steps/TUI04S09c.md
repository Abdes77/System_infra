# TUI04S09c · What in a workflow will be refused, said before publishing

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work. This step builds its screens in the design of `autobuild/designs/vanyre/`; the measures are in the spec's section 4, no builder opens the mock-ups.
Paths: `B/` is `packages/builder/src/`, `W/` is `packages/builder/src/workflow-editor/`.
Depends on: TUI04S09b. Requirements: QU04.6.

## Outcome

The draft's problems of a workflow stand in words. Whoever only renames a workflow that uses something hidden from him reads in the editor, before he publishes, that publishing can be refused, and is told nothing of what is hidden.

## Read

- autobuild/SPEC.md sections 2.4, 4.4 (second paragraph), 5 (row "Builder files"), 6 ("Fields offered for a draft")
- autobuild/reports/TUI04S01e.md, "Would `workflows.check` say the same afterwards?" (the rename); packages/server/src/workflows/publish-check.ts, only `conditionIssues` (what the server judges of a role)
- W/{issues.ts,issue-text.ts,WorkflowEditor.tsx,PublishRefusal.tsx}; packages/builder/src/Builder.tsx (`draft-issues`), preview/Preview.tsx, only `PreviewApi`; packages/config/src/preview.ts and resolve.ts, only the comments at `withDraftFields` and `resolvePreview`

## Owns

- W/{DraftProblems,HiddenNotice}.tsx (new), W/WorkflowEditor.tsx (one line), packages/builder/src/Builder.tsx (the list `draft-issues`, only what leaves it)
- packages/builder/test/workflow-editor/{draft-problems,hidden-notice}.test.tsx (new)
- `packages/i18n/locales/en.json` (`workflowEditor:hidden.*`, `workflowEditor:issue.missing_ref`) and the generated `ar-XB.json` (`pnpm i18n:test-language`); lines at the end of `docs/DECISIONS.md`

## Do not change

- **Also protected, by path** (the gate restores any change there and the attempt fails, even one export): `docs/contracts/configuration.md`, `tools/contract-frozen.json`, `apps/client/src/views/shell.tsx`, `apps/client/src/router.tsx`, `tools/seed`, `tools/e2e`, `apps`, `packages/server/src`, `packages/api-contract/src`, `packages/server-admin/src`, `packages/config/src`, `packages/runtime/src`, `packages/blocks/src`, `packages/ui/src/components`, `e2e`, `tools/accept`, `tools/contract-baseline.json`, `packages/db/migrations`, `packages/db/online`, `tools/checks`, `tools/kpi`, `tools/verify.mjs`, `tools/verify-run.mjs`, `tools/e2e-gate-allow.json`, `playwright.config.ts`, `playwright.perf.config.ts`, `playwright.pwa.config.ts`, `vitest.config.ts`, `e2e/a11y/scan.ts`, `packages/config/src/features.ts`, `packages/ui/src/layout`, `packages/ui/src/styles.css`, `packages/blocks/src/blocks/form`, `packages/blocks/src/blocks/detail`. Compare `git status --short` with this list before the full verify. What you need from there is taken as it is exported now; when the step cannot be built so: `STATUS: BLOCKED` with the file and the reason.
- What the step's `protect` list holds: the frozen contract tests, `docs/contracts`, migrations, `docs/design`, `docs/plan`, `docs/REQUIREMENTS.md`, feature keys, plans and templates, `tools/checks`, the configurations of the test runners, the shell and its tokens (TUI01), the blocks `form` and `detail` (TUI09), `autobuild/` except your report.
- The logic of the spec's 2.3 (`packages/workflow/src`, `W/{list,ops,issues,button}.ts`): use it; a second copy is refused at the review. Proven wrong there: repair it with a test that shows it, and say so.

## Interfaces

- **Blocks first** (`autobuild/RULES.md` 17): (a) an existing block with its settings on a configured page; (b) the existing block with one more setting, added to the block itself; (c) a general new block with settings, offered in the builder; (d) hand-coded only for what cannot be a block today, with the line `NOT FROM BLOCKS: <screen>: <reason>` in the report. Here: (d), `NOT FROM BLOCKS: the workflow editor, what will be refused: the builder itself draws no block (docs/design/part-60.md section 2)`.
- `DraftProblems` draws the draft's problems at `objects.<workflow id>` by name and text, with "Open the workflow"; those lines leave the builder's general list, which is not drawn when nothing is left in it. `IssueText` and the rest of that list are not changed (TUI05 and TUI06 work on it).
- **The body.** `workflows.check` answers a hidden name of a changed workflow as one that does not exist, so `workflowEditor:issue.missing_ref` says "Something it names no longer exists, or you may not see it."
- **The role.** `workflows.check` never looks at the conditions of the role; `HiddenNotice` does. For a workflow that runs as a role of the draft: its conditions for the four actions (through `liveRoleDef`; `when` by `conditionFields`, both of `@erp/config`, and the field and the `when` of each `via`). When one names a field that `previewApi.config.resolved()` does not give this person for that record type, a status on the workflow's page says: "The role it runs with chooses records by something you may not see. Publishing a change to this workflow, even only of its name, can be refused; somebody who may see it can publish it."
- That answer is what the person sees of the draft, with the fields only the draft has. It is asked when such a workflow is opened by a holder of `config.publish`, and again after a change of the draft; never for another workflow. No `previewApi`, no `config.publish`, staff, a failed read, a record type the answer lacks: no notice.
- **A notice, never a judgement**: it blocks nothing, and no second rule of who may publish is written (section 6). What only the server can tell stays with the refusal (S09b).

## Done when

- `pnpm test packages/builder/test packages/i18n` passes, with: the draft's problems of two workflows and of another object, each said once
- **the rename**: an unchanged template workflow whose body, and one whose role's condition (also a computed field over a hidden one, also through a `via`), uses something hidden from the admin: the words stand on its page after the rename and before "Publish"
- no notice for who sees the field, for a field only the draft has, for a workflow that runs as the person, for staff, without `config.publish`, after a failed read; no request for a workflow without such a role
- the notice names no field, type or value; nothing hidden is in the page's text beyond the workflow's own formulas
- keyboard alone from a problem to its workflow; at 390 px no sideways scroll; `git diff --stat` of Builder.tsx in the report
- the full verify, proven as section 6 says (`verified`)

## Out of scope

- The refusal itself (S09b). A change of `workflows.check` (TUI05). The notices of a template upgrade (S01e): the workspace is given none today; a line under `For the chain session:` says so.
