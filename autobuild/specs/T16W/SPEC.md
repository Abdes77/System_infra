# Spec of track T16W: stock in workflows

Part 16 of `docs/plan/BUILD_ORDER.md`, work groups M3 and F5 of `docs/plan/ROADMAP.md`: a workflow
step that posts a stock move, and a low-stock alert shipped in the template. The design is
`docs/design/part-16.md` (D16, D19, sections 4.9, 5, 9); it holds the exact names and this spec
points at them. Step ids are `T16WS01` to `T16WS06`. No migration, no online step. Branch
`claude/final-build-t16w`. Needs: T16C (stock in warehouses) and T08E (the workflow engine, step
runners, template workflows).

Words: a *step type* is one kind of workflow step (its definition in `@erp/workflow`, its runner in
the server, its form in the builder); the *principal* of a run is whose rights it uses; a balance is
*below minimum* when its `on_hand` is under the highest minimum of its reorder rules.

## Where the track starts

- From T16C: `postStockMove` (`InventoryCtx`), `inventoryTypes`, the types `stock_move` and
  `stock_balance` with `below_minimum`, balances keeping their history, `record.updated` events
  for every balance a posting or the reorder job writes; the `warehouse` and `admin` roles.
- From T08B, T08D, T08E: `defineStepType` (`packages/workflow/src/steps/`), `defineStepRunner` and
  `StepContext` (`ctx.principal`, `ctx.stepRun.command_id`), the editor's step forms, the template
  workflow format (`WorkflowBody`, record triggers with `on`, `fields` and `when`), the `notify`
  step and `recipientAccess`.
- If T15W is merged, its `invoicing.post` files are the model; this track follows their layout.
- The planner compares every name above with the merged code; where one differs, the merged name
  is used and the behaviour of the design stays.

## Requirements

- **Q16.37 The step.** The step type `inventory.post` of design 4.9: definition, runner, form;
  feature key `inventory.workflows` ("Workflows can post stock moves") in no plan; the runner
  posts through the run principal's store with the step run's command id; outcomes posted,
  `not_found`, `forbidden`, or the posting's validation code; a retried step posts once.
- **Q16.38 The low-stock alert.** `templates/crm/objects/inventory_workflows.json` with "Low stock
  alert" (design 4.9): it starts once when a balance's `below_minimum` turns true, not on later
  postings that leave it true, and notifies members of the roles `warehouse` and `admin` who may
  read the balance. The template stays sound and `pnpm seed:templates` publishes it.
- **Q16.39 Isolation and permissions.** K1 case 10 and K2 case 8 of design section 5; reviewer item
  5 examined by an agent that did not see the work.
- **Q16.40 Documents.** `docs/ARCHITECTURE.md` (the step), `docs/WORKFLOWS.md` or the file T08B
  made for the format (the step type), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KW1 alert once | a balance crossing below its minimum, then three more postings below it: one run, one notification per recipient | `pnpm test packages/server/test/workflows/inventory-post.test.ts` |
| K1 isolation leaks | 0; the step covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

With workflows on and the upgrade applied: an alert in the inbox when a product falls below its
minimum in a warehouse. With `inventory.workflows` on: workflow builders can add the step "Post
stock move".

## Frozen clauses changed

None.

## Out of scope

- Creating purchase orders from the alert (part 17 may add a step or a template workflow).
- An event of its own for low stock (design D16).

## Decisions taken by default

- The step posts with the run's principal (design D19).
- The alert is an ordinary template workflow on the balance's history-backed `fields` filter.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T16WS01 (part) | Workflow editor form of the step `inventory.post` (design 4.9), lazily loaded | builder draft source, `workflows.check` |

## Step outline

Tier and effort are suggestions. T16WS03 proves isolation and permissions; its review is by Fable
at `high`, an agent that did not see the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T16WS01 | The step type | build | Definition, runner, feature key; `inventory-post.test.ts` (outcomes, a retried step). Proven by `pnpm test packages/server/test/workflows/inventory-post.test.ts`, `pnpm test packages/workflow` | opus, high | opus, high | Q16.37 |
| T16WS02 | Low-stock alert | build | `inventory_workflows.json`; the test of KW1. Proven by the same test, `pnpm seed:templates` | sonnet, high | opus, high | Q16.38 |
| T16WS03 | Isolation and matrix | test | K1 case 10 and K2 case 8. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q16.39 |
| T16WS04 | Integration and harden | integrate | A workflow with a button trigger posting a draft move; the alert after a real posting; repairs. Proven by `pnpm verify` | opus, high | opus, high | all |
| T16WS05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; KW1 in the report | sonnet, medium | none | all |
| T16WS06 | Documents | docs | The lines of Q16.40. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q16.40 |

Order: T16WS01, then T16WS02; T16WS03 after T16WS01; then T16WS04 to T16WS06 in order.
