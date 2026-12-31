# TUI04S09b · A refused publish or rollback is explained, and what will be refused is said before publishing

**Two briefs, one step** (order 1031, point 2). Build this brief first, then `autobuild/steps/TUI04S09c.md` whole, in the same step: its outcome, files, tests and "Done when" count here too. One report (`autobuild/reports/TUI04S09b.md`) and one review for both; where the second brief names a report or a check of TUI04S09c, it is the one of TUI04S09b.

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work. This step builds its screens in the design of `autobuild/designs/vanyre/`; the measures are in the spec's section 4, no builder opens the mock-ups.
Paths: `B/` is `packages/builder/src/`, `W/` is `packages/builder/src/workflow-editor/`.
Depends on: TUI04S02b. Requirements: QU04.6.

## Outcome

Whoever publishes or rolls back and is refused reads in words which workflow it is, what is wrong and which right he lacks, and gets there with one click.

## Read

- autobuild/SPEC.md sections 2.4, 4.4 (second paragraph), 5 (rows "TUI02", "Builder files")
- W/{issues.ts,issue-text.ts,Workflows.tsx,WorkflowEditor.tsx,RefusedNote.tsx}; packages/builder/test/workflow-editor/refusals.test.ts (the data)
- packages/builder/src/{store.ts (`publish`, `refused`),Builder.tsx,context.tsx}, versions/VersionsSection.tsx (`rollback`); packages/builder/test/versions/versions.test.tsx, test/store/publish-issue-text.test.ts (main's texts of a refusal), test/workflow-editor/refused.test.tsx

## Owns

- W/PublishRefusal.tsx, W/right-words.ts (new), W/Workflows.tsx (follows `openWorkflowId` instead of its own `openId`), W/RefusedNote.tsx
- packages/builder/src/Builder.tsx (one line for the component, the section switched by `openWorkflow`), context.tsx (`openWorkflowId: string | null`, `openWorkflow(id: string | null)`), versions/VersionsSection.tsx (the same component for a refused rollback), store.ts only when the general line cannot be parted without it
- packages/builder/test/workflow-editor/publish-refusal.test.tsx (new), refused.test.tsx, test/versions/versions.test.tsx
- `packages/i18n/locales/en.json` (`workflowEditor:refusal.*`, `workflowEditor:right.*`) and the generated `ar-XB.json` (`pnpm i18n:test-language`); lines at the end of `docs/DECISIONS.md`

## Do not change

- **Also protected, by path** (the gate restores any change there and the attempt fails, even one export): `docs/contracts/configuration.md`, `tools/contract-frozen.json`, `apps/client/src/views/shell.tsx`, `apps/client/src/router.tsx`, `tools/seed`, `tools/e2e`, `apps`, `packages/server/src`, `packages/api-contract/src`, `packages/server-admin/src`, `packages/config/src`, `packages/runtime/src`, `packages/blocks/src`, `packages/ui/src/components`, `e2e`, `tools/accept`, `tools/contract-baseline.json`, `packages/db/migrations`, `packages/db/online`, `tools/checks`, `tools/kpi`, `tools/verify.mjs`, `tools/verify-run.mjs`, `tools/e2e-gate-allow.json`, `playwright.config.ts`, `playwright.perf.config.ts`, `playwright.pwa.config.ts`, `vitest.config.ts`, `e2e/a11y/scan.ts`, `packages/config/src/features.ts`, `packages/ui/src/layout`, `packages/ui/src/styles.css`, `packages/blocks/src/blocks/form`, `packages/blocks/src/blocks/detail`. Compare `git status --short` with this list before the full verify. What you need from there is taken as it is exported now; when the step cannot be built so: `STATUS: BLOCKED` with the file and the reason.
- What the step's `protect` list holds: the frozen contract tests, `docs/contracts`, migrations, `docs/design`, `docs/plan`, `docs/REQUIREMENTS.md`, feature keys, plans and templates, `tools/checks`, the configurations of the test runners, the shell and its tokens (TUI01), the blocks `form` and `detail` (TUI09), `autobuild/` except your report.
- The logic of the spec's 2.3 (`packages/workflow/src`, `W/{list,ops,issues,button}.ts`): use it; a second copy is refused at the review. Proven wrong there: repair it with a test that shows it, and say so.

## Interfaces

- **Blocks first** (`autobuild/RULES.md` 17): (a) an existing block with its settings on a configured page; (b) the existing block with one more setting, added to the block itself; (c) a general new block with settings, offered in the builder; (d) hand-coded only for what cannot be a block today, with the line `NOT FROM BLOCKS: <screen>: <reason>` in the report. Here: (d), `NOT FROM BLOCKS: the workflow editor, refusals: the builder itself draws no block (docs/design/part-60.md section 2)`.
- The data is `store.refused` (S02a; TUI02's member) through `workflowPublishRefusals(refused, objects)`; the rollback's error through `workflowValidationIssues(error)`. Each track draws its own kind of object only: TUI02 the roles, we the workflows. When TUI02's lines are in the tree, ours stand beside them. `openWorkflowId` lives in the builder's context, because a section may be mounted anew (TUI05 does so).
- `rightWords(t, right, lookups, lang)` for the eight shapes of `WorkflowMissingRight`: a type, field, step or grant by its name; a field or type the draft does not know as "something you may not see", never an id; `updatedBy` as "who saved the record". `unreadable`: a general sentence.
- `PublishRefusal`: one card per workflow with "Open the workflow", and the limit of `too_many_active`.
- **Each problem is said once.** One check judges publish and rollback and answers everything together (workflows, formulas, roles, fields). What stands at another object keeps main's line and words (`publishIssueText`, `describeError`; `builder-error`, `versions-error`), built from those problems only and not drawn when none is left; in the section `workflows`, where that line is not drawn today, it is drawn for them. `RefusedNote` says nothing a card says: its test case "a refusal of the publish check" then expects the card.

## Done when

- `pnpm test packages/builder/test packages/i18n` passes, with: each of the eight shapes in words; two refused workflows and another object's problem; `too_many_active`; a refused rollback; the cards gone after the next success and kept by a reload; a data source refused by its own editor (`onRefused`) shows no workflow card
- the message built by the server's own check is read by the screen (`packages/server/test/workflows/publish-refusal-reader.test.ts` stays green)
- a refused publish is announced (`role="alert"`) and the focus goes to its heading; keyboard alone to the workflow, from any section
- `git diff --stat` of Builder.tsx, store.ts, context.tsx and VersionsSection.tsx stands in the report: only added lines and the lines they need
- no sentence of ours shows a path, a code or an id; `test/store/publish-issue-text.test.ts` stays green unchanged; at 390 px no sideways scroll
- the full verify, proven as section 6 says (`verified`)

## Out of scope

- The button action (S09a). The draft's problems and what is said before publishing (S09c). Roles that were refused (TUI02). Browser tests (S10).
