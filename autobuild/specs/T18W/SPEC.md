# Spec of track T18W: journal entries in workflows

Part 18 of `docs/plan/BUILD_ORDER.md`, work group M5 of `docs/plan/ROADMAP.md`: a workflow step that
posts a journal entry, and an approval workflow in the template. The design is
`docs/design/part-18.md` (D12, section 4.7, 5, 9); it holds the exact names and this spec points at
them. Step ids are `T18WS01` to `T18WS05`. No migration, no online step. Branch
`claude/final-build-t18w`. Needs: T18L (`postManualEntry`), T08E (step runners).

## Where the track starts

- From T18L: `postManualEntry(ctx, { id, expectedVersion, commandId })` in
  `packages/server/src/ledger/post.ts`, the type `ledger_entry`, the action `post`, the role `finance`.
- From T08B and T08E (`docs/design/part-08.md` section 10): `defineStepType` in
  `packages/workflow/src/steps/`, `defineStepRunner`, `StepContext.principal`, the step run's command
  id, the template workflow format; T08D's step form folder. Part 15's T15W step `invoicing.post` is the
  model if it is merged.
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q18.120 Feature key.** `ledger.workflows` in `packages/config/src/features.ts`, in no plan.
- **Q18.121 Step type.** `packages/workflow/src/steps/ledger-post.ts` and its line in the index: schema
  `{ type: 'ledger.post'; target: { kind: 'trigger' } | { kind: 'var'; name } }`, feature
  `ledger.workflows`, refs the entry type.
- **Q18.122 Runner.** `packages/server/src/workflows/steps/ledger-post.ts`: `postManualEntry` with the run
  principal's store and actor and the step run's command id; a refusal is `fail` with its code; a
  transient error throws.
- **Q18.123 Form.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `packages/builder/src/workflows/steps/ledger-post.tsx` (target choice), catalog
  keys.
- **Q18.124 Template workflow.** `templates/crm/objects/ledger_workflows.json` with "Approve journal
  entry" (design 4.7), `enabled: false`; the template stays sound.
- **Q18.125 Proof.** `packages/server/test/workflows/ledger-post.test.ts`: posting through the step, a
  refusal, a repeated run posts once, the template workflow simulated end to end; K1 case 13 and K2 case
  9 of design section 5.
- **Q18.126 Documents.** `docs/ARCHITECTURE.md` (one line), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the step covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

With `ledger.workflows` on and the upgrade applied: the workflow editor offers "Post journal entry";
the template carries a switched-off workflow "Approve journal entry" an admin can enable.

## Frozen clauses changed

None.

## Out of scope

- Approval rules inside posting itself; other ledger steps.

## Decisions taken by default

- The step posts with the run's principal, so a workflow without `post` fails `forbidden`.
- The template workflow ships switched off.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T18WS02 | Workflow editor form `packages/builder/src/workflows/steps/ledger-post.tsx` (target choice) with catalog keys | builder draft source, `workflows.check` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T18WS03 → T18WS02, T18WS04 → T18WS03, T18WS05 → T18WS04, T18WS06 → T18WS05; removed: T18WS02.

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T18WS01 | Step type and runner | build | The key, the step type, the runner, unit tests. Proven by `pnpm test packages/workflow packages/server/test/workflows/ledger-post.test.ts` | opus, high | opus, high | Q18.120 to Q18.122 |
| T18WS02 | Template workflow | build | `ledger_workflows.json`; template soundness. Proven by the template test, `pnpm seed:templates` | sonnet, high | opus, medium | Q18.124 |
| T18WS03 | Proof | test | The end-to-end simulation, K1 case 13, K2 case 9. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q18.125 |
| T18WS04 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| T18WS05 | Documents | docs | The lines of Q18.126. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q18.126 |

Order: T18WS01 first; T18WS02 after it; T18WS03 after T18WS02; then T18WS04 and T18WS05.
