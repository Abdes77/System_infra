# Spec of track T08D: the workflow editor

**Only UI: this track waits at the end** (owner, 9 December 2026, builder rule 16 of
`autobuild/RULES.md`). Its value is only screens; it is built from the owner's mockups after the
other tracks. Its steps stay as written for then; see "Screens for later".

Part 8 of `docs/plan/BUILD_ORDER.md`, work group F5 of `docs/plan/ROADMAP.md`: the visual editor
for workflows in the builder, and "Run a workflow" as a button's action. The design is
`docs/design/part-08.md` (sections 2.18 to 2.21, 2.25, 4.4). Step ids `T08DS01` to `T08DS11`.
Requirement ids `Q8.40` to `Q8.48`. No migration, no procedure, no table. Branch
`claude/final-build-t08d`.

Words: a *card* is one step drawn in the editor; a *lane* is a branch (`then`, `else`,
`approved`, `rejected`) drawn as a nested list under its step.

## Where the track starts

Tracks T08C, T08A and T07A are merged (and through T08C, T04, T07B and T08B). The planner first
compares design 4.4 and section 10.5 with the code: the builder's draft source and section
navigation as T04 left them (`packages/builder/src/`), the action editor of block events, the
procedures `workflows.check` (T08C), `connections.list` and `connections.types` (T08A),
`people.list` (T07A), and `functionList()` of `@erp/formula/functions` (T07B).

Workflows already exist as objects of kind `workflow` in the draft; this track only edits them
through `builder.draftApply`. Nothing runs them until T08E. The engine track needs this one
(design 2.2): its acceptance builds a workflow through this editor.

## Requirements

- **Q8.40 The section.** The builder shows "Workflows" to a user with `config.edit.workflows`
  in a tenant with `workflows.core`, and to nobody else. It lists the draft's workflows (name,
  trigger summary, enabled, issue count), creates one from five starting points (record
  created, a field changes, schedule, button, outside call), duplicates and removes one. Every
  change is sent as `builder.draftApply` operations of kind `workflow` with the draft's `rev`;
  a `draft_rev` conflict reloads and says so.
- **Q8.41 Trigger and run-as.** One form per trigger kind (record type and field pickers from
  the draft schema; events; schedule choices with the next five run times from `nextRunAt` in
  the chosen time zone; button type and roles; incoming-call inputs, with the note that
  endpoints are made in Settings, Workflows). The run-as picker offers the triggering person
  (not for schedules and outside calls) or a role of the draft, with the text that only someone
  holding all of the role's rights can publish it.
- **Q8.42 The step tree.** Steps are nested lists with headed lanes; "Add step" between cards
  and at the end of each lane offers the step types whose feature key is on; "Move up" and
  "Move down" work within a lane; "Remove" removes the step and its lanes after a confirmation
  that names how many steps go. After every edit the body has no `treeIssues` (a test drives
  1,000 random edits). Indentation uses logical properties only.
- **Q8.43 Formulas and texts.** `FormulaInput` shows the issues of its path from
  `workflows.check` (400 ms after the last key), linked with `aria-describedby`, and a list of
  functions; `TemplateInput` edits each language and shows placeholders; `AuthorTextInput`
  refuses `{{` and offers `{record}`, `{actor}`, `{count}`.
- **Q8.44 Step forms.** A form per step type (design 4.2a and 4.4): condition; create and update
  a record (field picker of the type, one formula per field, target choice for update); wait
  (hours or a date formula); email (address formulas, at most 20; subject and body templates);
  notify and approval (`RecipientsPicker` with people from `people.list`, roles and user fields;
  mode, due hours, escalation people for an approval); call a connector (`ConnectionPicker`, the
  operation's input form, declared outputs for `http`, `saveAs`).
- **Q8.45 A button runs a workflow.** The action editor of block events offers "Run a
  workflow": a picker of the draft's workflows that have a button trigger, and the record
  operand.
- **Q8.46 Refusals are explained.** Draft issues show at their workflow and step; a publish
  refused with `run_as_exceeds` opens the workflow and lists the missing rights from the issue's
  message in plain words.
- **Q8.47 Accessible and light.** Every new screen passes the accessibility scan with keyboard
  use of the tree (a test tabs through a three-level tree); built-in text from the namespace
  `workflowEditor`; the client shell does not grow (the editor sits in the builder bundle).
- **Q8.48 Documents.** `docs/ARCHITECTURE.md` (builder section) and `docs/HOWTO.md` ("Add a
  workflow step type": the form) gain lines; `docs/BLOCKS.md` names the action.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1, K2 | unchanged (no table, no procedure) | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K6 navigation and shell size | not worse than at the start | `pnpm kpi:k6` |
| Editor tests | 100 % pass, the 1,000 random edits included | `pnpm test packages/builder/test/workflow-editor` |
| KA browser suite | 100 % pass, none skipped, the new files included | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings | `pnpm test:a11y` |
| K3, K4, K5, K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k4`, `pnpm kpi:k5`, `pnpm kpi:k7` |

## What changes for people using the app

Nothing until `workflows.core` is switched on. Then administrators with the workflow grant find
"Workflows" in the builder and "Run a workflow" among a button's actions. Published workflows do
nothing until T08E is merged (the feature is off everywhere until then).

## Frozen clauses changed

None.

## Out of scope

- Running workflows, run history, approvals, endpoints and usage pages (T08E).
- A canvas with free placement; joining branches; a test run from the editor.
- The formula editor of T07D (it may replace `FormulaInput` later).

## Decisions taken by default

- The tree is drawn as nested lists, not a canvas, and needs no graph library (design 2.18).
- Formula issues come from `workflows.check`; no formula is parsed in the browser for checking.
- Endpoints of incoming calls are managed in Settings, Workflows (T08E), not in the editor.
- No new procedure: the editor uses `builder.*`, `workflows.check`, `connections.*`,
  `people.list`.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. This whole track waits at the end; its screens are listed below and in
`autobuild/UI_DEFERRED.md`, and its steps above stay as written for then.
Existing screens keep working and their tests stay as they are.

The whole track is UI: no migration, no procedure, no table. Every step below waits for the owner's mockups; the pure tree model (`tree-model.ts`) is built with the editor then. The procedures it calls already exist from T08A to T08C and are built by T08E.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T08DS01 | Builder section "Workflows" for `config.edit.workflows` in a tenant with `workflows.core`: list of the draft's workflows (name, trigger summary, enabled, issue count), create from five starting points, duplicate, remove | builder draft operations (`builder.*` draft source), `workflows.check` |
| old T08DS02 | Workflow editor with one trigger form per kind (record type, field, events, schedule with next five run times, button type and roles, incoming-call inputs) and the run-as picker | draft source, `nextRunAt` (workflow package), `workflows.check` |
| old T08DS03 | Step tree: nested lists with headed lanes; add, move up and down, remove with a count confirmation; pure `tree-model.ts` with 1,000 random edits test | draft source, `workflows.check` |
| old T08DS04 | `FormulaInput` (issues from `workflows.check` after 400 ms, function list), `TemplateInput` (per language, placeholders), `AuthorTextInput` | `workflows.check` |
| old T08DS05 to T08DS07 | Step forms: condition, create and update record, wait, email, notify, approval (`RecipientsPicker`), call a connector (`ConnectionPicker`) | `people.list`, connections list procedures, `workflows.check` |
| old T08DS08 | "Run a workflow" in the block-event action editor (workflows with a button trigger, record operand); draft issues per workflow and step; the `run_as_exceeds` explanation on a refused publish | draft source, builder publish |
| old T08DS09 | Browser and accessibility suites `e2e/workflow-editor.spec.ts`, `e2e/a11y/workflow-editor.spec.ts` | as old T08DS01 to T08DS08 |

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions; no step
builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T08DS01 | The section and the list | build | `packages/builder/src/workflow-editor/WorkflowList.tsx`, the section entry, the operations through the draft source, `.dependency-cruiser.cjs` (builder may import `workflow`); namespace `workflowEditor`; tests. Proven by `pnpm test packages/builder`, `pnpm check` | opus, high | opus, high | Q8.40 |
| T08DS02 | Trigger and run-as | build | `WorkflowEditor.tsx`, `TriggerForm.tsx`, `RunAsPicker.tsx`; tests. Proven by `pnpm test packages/builder/test/workflow-editor` | opus, medium | opus, medium | Q8.41 |
| T08DS03 | The step tree | build | `StepTree.tsx` and its pure model `tree-model.ts` (add, move, remove with counts); `test/workflow-editor/tree-model.test.ts` with 1,000 random edits. Proven by that test | opus, high | opus, high | Q8.42 |
| T08DS04 | Formula, template and author-text inputs | build | `FormulaInput.tsx`, `TemplateInput.tsx`, `AuthorTextInput.tsx` with `workflows.check`; tests with a mocked procedure. Proven by `pnpm test packages/builder/test/workflow-editor` | opus, high | opus, medium | Q8.43 |
| T08DS05 | Forms: condition, records, wait | build | `steps/condition.tsx`, `createRecord.tsx`, `updateRecord.tsx`, `wait.tsx`; tests | sonnet, high | opus, medium | Q8.44 |
| T08DS06 | Forms: email, notify, approval | build | `steps/email.tsx`, `notify.tsx`, `approval.tsx`, `RecipientsPicker.tsx`; tests | sonnet, high | opus, medium | Q8.44 |
| T08DS07 | Form: call a connector | build | `steps/callConnector.tsx`, `ConnectionPicker.tsx`; tests | sonnet, high | opus, medium | Q8.44 |
| T08DS08 | Button action and refusals | build | "Run a workflow" in the action editor; issue display per workflow and step; the `run_as_exceeds` explanation; tests | sonnet, high | opus, medium | Q8.45, Q8.46 |
| T08DS09 | Browser and accessibility suites | test | `e2e/workflow-editor.spec.ts` (build a workflow with a condition and both lanes, a formula error shown and fixed, publish, the published draft holds it; a refused publish with `run_as_exceeds`), `e2e/a11y/workflow-editor.spec.ts`. Proven by `pnpm test:e2e`, `pnpm test:a11y` | sonnet, high | opus, medium | Q8.40 to Q8.47 |
| T08DS10 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict` with the suite `workflow-editor` added to `tools/accept/suites.json`; K3, K4, K5, K7 read once | sonnet, medium | none | all |
| T08DS11 | Documents | docs | The lines of Q8.48 | sonnet, medium | sonnet, medium | Q8.48 |

Order: S01, then S02 and S03; S04 after S01; S05 to S07 after S03 and S04; S08 after S01; S09
after S02 to S08; then S10, S11.
