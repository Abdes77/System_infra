# Spec of track T17W: purchasing in workflows

Part 17 of `docs/plan/BUILD_ORDER.md`, work groups M4 and F5 of `docs/plan/ROADMAP.md`: a workflow step that
places a purchase order, posts a goods receipt or posts a supplier invoice, and two template workflows (an
order approval and an alert on a blocked supplier invoice). The design is `docs/design/part-17.md` (D25,
sections 4.10, 5, 9, 10); part 8's design (`docs/design/part-08.md` 10.2, 10.4) defines the step extension
point. Step ids are `T17WS01` to `T17WS06`. No migration, no online step. Branch `claude/final-build-t17w`.
Needs: T17I (supplier invoices and `postPurchaseInvoice`; it brings T17O's `placeOrder` and `postReceipt`)
and T08E (step runners, approvals, the template workflow format).

Words: a *step type* has a definition (schema, references, feature key) in `@erp/workflow` and a *runner* on
the server; a run acts as its *principal* (part 8, 10.4); the *payment block* is set on a supplier invoice
that did not match its order.

## Where the track starts

- From T17O and T17I: `placeOrder`, `postReceipt` (`packages/server/src/purchasing/orders.ts`,
  `receipts.ts`), `postPurchaseInvoice` (`invoices.ts`), `purchasingTypes`; the types `purchase_order`,
  `purchase_receipt`, `purchase_invoice` with the field `payment_block`; the roles `admin`, `finance`.
- From T08B and T08E: `defineStepType` (`packages/workflow/src/steps/<type>.ts`, a line in its index),
  `defineStepRunner` (`packages/server/src/workflows/steps/`), `StepContext.principal`,
  `stepRun.command_id`, step outcomes, approval steps, record triggers with `fields` and `when`, the template
  workflow format; the step forms of the editor (`packages/builder/src/workflows/steps/`).
- From T15W or T16W, if merged: `invoicing.post` or `inventory.post` as the layout to follow.
- The planner compares every name above with the merged code; where one differs, the merged name is used and
  the behaviour of the design stays.

## Requirements

- **Q17.77 The step.** `purchasing.post` (design 4.10): definition with schema `{ type: 'purchasing.post';
  target: { kind: 'trigger' } | { kind: 'var'; name: string } }`, references to the three document types,
  feature `purchasing.workflows` ("Workflows can place orders and post receipts and supplier invoices", in no
  plan); the runner choosing `placeOrder`, `postReceipt` or `postPurchaseInvoice` by the target's type, with
  the principal's store and actor, the stored version and the step run's command id; outcomes posted or
  failed with `not_found`, `forbidden`, `wrong_type` or the validation code; a transient error throws. (The editor form is deferred to UI_DEFERRED.md, owner 9 December 2026.)
- **Q17.78 Template workflows.** `templates/crm/objects/purchasing_workflows.json` with "Approve and place
  order" and "Supplier invoice blocked" (design 4.10), both `enabled: false`, ids made once with `newId()`;
  the template sound and published by `pnpm seed:templates`.
- **Q17.79 Proof.** `packages/server/test/workflows/purchasing-post.test.ts`: the step on each document type, a
  repeated step run posts once, a refusal fails the step with its code; the approval workflow places the order
  on approval and notifies on rejection; the alert fires once when an invoice is posted blocked. K1 case 14
  and K2 case 8 of design section 5; reviewer item 7 (the runner) examined by an agent that did not see the
  work.
- **Q17.80 Documents.** `docs/ARCHITECTURE.md` (the step), `docs/HOWTO.md` (none if the step recipe already
  covers it), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KW posting once | a step run repeated 10 times places or posts its document once | `pnpm test packages/server/test/workflows/purchasing-post.test.ts` |
| K1 isolation leaks | 0; the step covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

With `purchasing.workflows` on: the workflow editor offers "Place or post purchasing document"; the template
brings, switched off, "Approve and place order" (an admin approves before the order is placed) and "Supplier
invoice blocked" (finance is notified when an invoice is blocked for payment).

## Frozen clauses changed

None.

## Out of scope

- A step that releases a payment block or records a payment; approvals inside purchasing itself (an approval
  is a workflow).

## Decisions taken by default

- The step acts as the run's principal; the run needs the action `post` on the document's type (design D25).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T17WS01 (part) | Workflow editor form of the step `purchasing.post` (target: trigger or variable) | builder draft source, `workflows.check` |

## Step outline

Tier and effort are suggestions. T17WS02 adds a runner that posts documents as a run's principal and proves
isolation and permissions; its review is by Fable at `high`, an agent that did not see the work. Each step
leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T17WS01 | Step definition | build | `purchasing-post.ts` in `@erp/workflow` with its index line, `purchasing.workflows`, tests. Proven by `pnpm test packages/workflow` | sonnet, high | opus, medium | Q17.77 |
| T17WS02 | Runner | build | The runner, `purchasing-post.test.ts`, K1 case 14, K2 case 8. Proven by the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q17.77, Q17.79 |
| T17WS03 | Template workflows | build | `purchasing_workflows.json`; tests of both workflows. Proven by the test, `pnpm seed:templates` | sonnet, high | opus, medium | Q17.78, Q17.79 |
| T17WS04 | Integration and harden | integrate | Both workflows enabled in a tenant and run through the API; repairs. Proven by `pnpm verify` | opus, medium | opus, medium | all |
| T17WS05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| T17WS06 | Documents | docs | The lines of Q17.80. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q17.80 |

Order: T17WS01, then T17WS02, then T17WS03 to T17WS06 in order.
