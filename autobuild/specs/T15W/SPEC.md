# Spec of track T15W: invoices in workflows

Part 15 of `docs/plan/BUILD_ORDER.md`, the workflow part of work group M2 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-15.md` (D12, sections 4.8, 5, 9); it
holds the exact names and this spec points at them. Step ids are `T15WS01` to `T15WS04`. No
migration, no online step. Branch `claude/final-build-t15w`. Needs: T15I (posting), T08E (the
workflow engine and step runners).

Words: a *step type* is one kind of workflow step; its definition lives in `@erp/workflow`
(T08B's `defineStepType`) and its runner in the server (T08E's `defineStepRunner`). A *run
principal* is the person or role a workflow run acts as.

## Where the track starts

- From T08B, T08D, T08E (`docs/design/part-08.md` 4.2a, 10.2, 10.4): `defineStepType` in
  `packages/workflow/src/steps/` with a line in its index, `defineStepRunner`, `StepContext`
  (`principal.store`, `principal.actor`, `stepRun.command_id`), `StepOutcome`, the step forms of the
  workflow editor in `packages/builder/src/…`, the template workflow format, and the recipe "Add a
  workflow step type" in `docs/HOWTO.md`.
- From T15I: `postInvoice(ctx, { id, expectedVersion, commandId })` and its refusal codes, the
  invoicing types and template, the role `finance`, the named action `post`.
- The planner compares these names with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q15.95 The step.** Step type `invoicing.post` (design 4.8): definition with its schema, refs,
  feature `invoicing.workflows` (new key, in no plan); runner calling `postInvoice` with the run
  principal's store and actor and the step run's command id; a refusal is `fail` with its code, a transient error throws. (The editor form is deferred to UI_DEFERRED.md, owner 9 December 2026.)
- **Q15.96 Template workflows.** `templates/crm/objects/invoicing_workflows.json` with "Approve and
  post" and "Overdue reminder" (design 4.8), both `enabled: false`; the template stays sound.
- **Q15.97 Isolation and permissions.** K1 case 14 and K2 case 8 of design section 5; reviewer item 8
  (the runner) examined by an agent that did not see the work.
- **Q15.98 Documents.** `docs/ARCHITECTURE.md` (one line under workflows), `docs/HOWTO.md` (the step in
  the list of step types if the recipe lists them), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the step covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

With `invoicing.workflows` on, a builder can add "Post invoice" to a workflow. After the CRM
upgrade, two workflows are in the template, switched off: an approval by the Finance role before
posting, and an e-mail reminder three days after an unpaid due date.

## Frozen clauses changed

None expected. If a frozen workflow corpus test must change, the step records it with consent and
a Fable review.

## Out of scope

- A "send invoice" step (sending stays a button and a procedure of T15S).
- Loops over many invoices; dunning fees.

## Decisions taken by default

- The step acts only as the run principal, so a role without `post` cannot post through a
  workflow (design D12).
- Template workflows ship switched off.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T15WS02, T15WS04 | Workflow editor form of the step `invoicing.post`; `e2e/invoicing-workflow.spec.ts` (switch on the approval workflow, request approval, approve as Finance, the invoice is posted) | builder draft source, `workflows.check`, `approvals.decide` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T15WS03 → T15WS02, T15WS05 → T15WS03, T15WS06 → T15WS04; removed: T15WS02, T15WS04.

## Step outline

Tier and effort are suggestions. T15WS01 runs postings as a workflow principal; its review is by
Fable at `high`, an agent that did not see the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15WS01 | Step type and runner | build | The definition, the runner, the feature key, `packages/server/test/workflows/invoicing-post.test.ts`, K1 case 14, K2 case 8. Proven by the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q15.95, Q15.97 |
| T15WS02 | Template workflows | build | `invoicing_workflows.json`, a simulation test of both (T08B's `simulate`), the template test. Proven by `pnpm test packages/server/test/crm-template.test.ts`, `pnpm seed:templates` | sonnet, high | opus, medium | Q15.96 |
| T15WS03 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2 --strict`; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T15WS04 | Documents | docs | The lines of Q15.98. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.98 |

Order: as numbered.
