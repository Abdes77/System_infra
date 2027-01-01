# TUI04S09a · A button runs a workflow

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work. This step builds its screens in the design of `autobuild/designs/vanyre/`; the measures are in the spec's section 4, no builder opens the mock-ups.
Paths: `B/` is `packages/builder/src/`, `W/` is `packages/builder/src/workflow-editor/`.
Depends on: TUI04S02a. Requirements: QU04.6.

## Outcome

Whoever builds a page can let a button, or another event of a block, run a workflow of the draft, on the right record.

## Read

- autobuild/SPEC.md sections 2.5 (last line), 4.4 (first paragraph)
- W/button.ts and packages/builder/test/workflow-editor/button.test.ts (the data); packages/runtime/src/actions.ts 40 to 62 (what an operand can name: `field`, `var` with `page.<parameter>`)
- packages/builder/src/forms/{ActionEditor.tsx,context.tsx,OperandEditor.tsx}, page-editor/{BlockPanel.tsx,PageEditor.tsx,lookups.ts}, puck/{config.tsx (`EventsField` and what gives it its lookups),env.tsx,PuckEditor.tsx}; packages/builder/test/forms/action-editor.test.tsx
- packages/blocks/src/blocks/*/definition.ts, only `events`; packages/blocks/src/blocks/button/settings.ts (a button names no record type)

## Owns

- W/RunWorkflowFields.tsx, W/block-types.ts (new); packages/builder/src/forms/{ActionEditor.tsx (`ACTION_DOS`, one branch),context.tsx} and page-editor/lookups.ts (`workflows` in the lookups; the record types of the open page and block); page-editor/{BlockPanel,PageEditor}.tsx and puck/{config,env,PuckEditor}.tsx, only what hands these on
- packages/builder/test/workflow-editor/run-workflow.test.tsx (new), test/forms/action-editor.test.tsx
- `packages/i18n/locales/en.json` (`builder:forms.action.runWorkflow`, `workflowEditor:run.*`) and the generated `ar-XB.json` (`pnpm i18n:test-language`); lines at the end of `docs/DECISIONS.md`

## Do not change

- **Also protected, by path** (the gate restores any change there and the attempt fails, even one export): `docs/contracts/configuration.md`, `tools/contract-frozen.json`, `apps/client/src/views/shell.tsx`, `apps/client/src/router.tsx`, `tools/seed`, `tools/e2e`, `apps`, `packages/server/src`, `packages/api-contract/src`, `packages/server-admin/src`, `packages/config/src`, `packages/runtime/src`, `packages/blocks/src`, `packages/ui/src/components`, `e2e`, `tools/accept`, `tools/contract-baseline.json`, `packages/db/migrations`, `packages/db/online`, `tools/checks`, `tools/kpi`, `tools/verify.mjs`, `tools/verify-run.mjs`, `tools/e2e-gate-allow.json`, `playwright.config.ts`, `playwright.perf.config.ts`, `playwright.pwa.config.ts`, `vitest.config.ts`, `e2e/a11y/scan.ts`, `packages/config/src/features.ts`, `packages/ui/src/layout`, `packages/ui/src/styles.css`, `packages/blocks/src/blocks/form`, `packages/blocks/src/blocks/detail`. Compare `git status --short` with this list before the full verify. What you need from there is taken as it is exported now; when the step cannot be built so: `STATUS: BLOCKED` with the file and the reason.
- What the step's `protect` list holds: the frozen contract tests, `docs/contracts`, migrations, `docs/design`, `docs/plan`, `docs/REQUIREMENTS.md`, feature keys, plans and templates, `tools/checks`, the configurations of the test runners, the shell and its tokens (TUI01), the blocks `form` and `detail` (TUI09), `autobuild/` except your report.
- The logic of the spec's 2.3 (`packages/workflow/src`, `W/{list,ops,issues,button}.ts`): use it; a second copy is refused at the review. Proven wrong there: repair it with a test that shows it, and say so.

## Interfaces

- **Blocks first** (`autobuild/RULES.md` 17): (a) an existing block with its settings on a configured page; (b) the existing block with one more setting, added to the block itself; (c) a general new block with settings, offered in the builder; (d) hand-coded only for what cannot be a block today, with the line `NOT FROM BLOCKS: <screen>: <reason>` in the report. Here: (b), the action editor every block's events share gets one more action; no new block, no line.
- `FormLookups.workflows?` is optional, as `dataSources?` is, so no other caller changes. In `forms/context.tsx`, `page-editor/lookups.ts`, `BlockPanel.tsx` and `puck/config.tsx` lines are only added and no signature changes: TUI05 changes `lookupsOf` and `FormLookups` in its branch.
- **Which record types a block's event can hand on** (`blockTypesOf(page, node)`): the block's own `settings.typeId`; for a block without one (a button) the record types named by any block of the page. The event editors stand outside every `TypeScopeProvider` today: both callers (`BlockPanel`, `EventsField` of puck) set it. Offered are the workflows of `workflowButtonChoices(objects, type)` over these types, plus those without a type, each once.
- The record operand, only when the workflow takes a record, is preset: `{ field: 'id' }` for an event that carries an id (`rowClick`, `cardClick`, `open`, `edit`, `saved`), else `{ var: 'page.<name>' }` with the page's first parameter of type `id`, else empty with a sentence that says what is missing.
- "Run a workflow" is offered when such a workflow exists or the action is one already; a tenant without the feature sees what it saw. An off workflow is marked ("off: the button will say that it was not found"), a removed one shown as unknown.
- The stored action equals `workflowRunAction(choice, recordId)`.

## Done when

- `pnpm test packages/builder/test packages/i18n` passes, with: a workflow on Deal offered for a deal list, for a button on the page of one deal, and not on a page without deals; in both editors of a page (tree and Puck)
- each preset of the operand by event and page; changing to a workflow without a record drops it
- choose, change, an off and a removed workflow, none available
- an action of another kind and every existing test of the action editor unchanged
- by keyboard; labels tied to their fields; at 390 px no sideways scroll
- the full verify, proven as section 6 says (`verified`)

## Out of scope

- What the button does at run time (built). Which record types a page parameter may hold (nothing says it; the server checks the record again). Refused publishes (S09b).
