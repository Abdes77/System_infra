# Spec of track T08C: workflows in the configuration

Part 8 of `docs/plan/BUILD_ORDER.md`, work group F5 of `docs/plan/ROADMAP.md`: a workflow
becomes a configuration object with draft, publish and rollback; a sixth action starts one;
formulas are checked; a service role can be attached only by someone who holds all of it. The
design is `docs/design/part-08.md` (sections 2.22 to 2.29, 4.3, 5, 6). Step ids `T08CS01` to
`T08CS09`. Requirement ids `Q8.30` to `Q8.38`. No migration, no online step. Branch
`claude/final-build-t08c`.

Words: the *publisher* is the person who publishes or rolls back a version. A *service role*
is the role a workflow runs as when it does not run as the person who triggered it. To *cover*
a role is to hold every right it gives.

## Where the track starts

Tracks T04, T07B and T08B are merged (T02A, T07A and T03 need not be). The planner first
compares design section 10.5 ("Assumed of parts not built yet", the T04 and T07B items) and
design 4.3 with the code, and corrects file names in the briefs without changing what is
required.

- From T04: configuration format 2 (`packages/config`), the per-object store, `GRANT_KEYS`
  with `config.edit.workflows`, `ctx.grants`, `ProcedureMeta.grant` as a list, the kind table
  and the `feature_off` checks of `builder.draftApply`, `builder.publish` and
  `builder.rollback` in `packages/server/src/procedures/builder.ts`, permissions.md §2.9 as the
  last clause of §2, the limits map, `tools/kpi/k2.mjs` running more than one file.
- From T07B: `@erp/records/formula` (`planFormula`, `formulaEnv` with `vars` and `hidden`) and
  `@erp/formula` (`checkFormula`, `FType`).
- From T08B: `@erp/workflow` (design 4.2a).
- If T08A is merged and its `connections.*` procedures use the grant `customize`, this track
  switches them to `config.edit.workflows` (design 2.16).

Tracks that may run beside this one and touch the same files: T07D and T03 add members to
`packages/config/src/format/schema.ts` and `contract.ts` (keep theirs, add lines).

## Requirements

- **Q8.30 The kind.** `OBJECT_KINDS` holds `workflow`; its body is checked by
  `workflowBodySchema`; a document with a bad workflow is `invalid_shape` at `objects.<id>`;
  the patch units of design 4.3 hold (part 4's laws L1 to L5 pass with workflow objects in the
  generator); `resolveConfig` returns no workflow; `effectiveConfig` lists workflows after the
  other kinds. Every stored format-2 document still opens, and the frozen `format.test.ts`,
  `resolve.test.ts` and `fixtures.test.ts` pass unchanged; the fixture
  `packages/config/fixtures/v2/tenant-workflows.json` opens.
- **Q8.31 The action.** `ACTION_KINDS` holds `runWorkflow` with `workflowId` and an optional
  `recordId` operand; the runtime of this track's base ignores it with its warning (the engine
  track adds the call).
- **Q8.32 References and problems.** `referencedIds` and the missing-reference rule cover the
  references of design 4.3; `stackIssues` reports, at `objects.<id>`, `invalid_formula`,
  `invalid_workflow`, `run_as_required`, `start_missing` and `trigger_needs_type`, so a draft
  with one cannot be published. Formula checking uses the purposes `condition` and `value` with
  the scope of design 2.21; results are cached (a test proves a second `stackIssues` on the
  same schema and body plans nothing).
- **Q8.33 The service policy.** `buildServicePolicy(roles)` (design 2.27, `@erp/permissions`)
  equals `buildAccessPolicy(roles, user)` with every condition naming `user.id` never true; the
  matrix file `packages/permissions/test/workflow-principal-matrix.test.ts` proves it on every
  role and case of the frozen matrix and is run by `pnpm kpi:k2`.
- **Q8.34 Covering a role.** `coverIssues(holder, role)` (design 2.25) is empty exactly when the
  holder holds every grant, every allowed action with no condition or an equal condition, sees
  every field the role sees and may change every field the role may change; a holder whose
  policy has `all` covers everything; at least 200 generated cases each widen one thing and get
  one issue.
- **Q8.35 Editing needs its grant and keys.** `builder.draftApply` refuses an operation on a
  workflow without `config.edit.workflows` (`FORBIDDEN`, nothing applied), and with
  `feature_off` at `ops.<index>` an operation that needs a key the tenant lacks
  (`workflowFeatureUnits`).
- **Q8.36 Publishing checks the rights.** `builder.publish` and `builder.rollback` refuse with
  `VALIDATION` `run_as_exceeds` a version in which a workflow with a service role is new or
  changed, or its role changed, and the acting user does not cover that role; with
  `invalid_formula` a formula naming a field hidden from the acting user; with
  `too_many_active` more enabled workflows than `workflows.active` (default 50). Template
  objects the tenant did not change are not checked. Nothing is written on a refusal.
- **Q8.37 The check procedure.** `workflows.check` (feature `workflows.core`, grant
  `config.edit.workflows`) answers `{ issues, features }` for a body against the caller's draft
  schema, with step paths and character positions and the hidden-field rule; it has isolation
  inputs; K1 counts it.
- **Q8.38 Contracts and documents.** The clauses of design section 6 are changed with their
  record lines and reviews; feature keys `workflows.core`, `workflows.schedule`,
  `workflows.incoming`, `workflows.approvals`, `workflows.connectors` exist (off);
  `docs/ARCHITECTURE.md` (configuration and permissions sections), `docs/THREAT_MODEL.md` (a
  workflow as a way to act beyond one's rights) and `docs/DECISIONS.md` gain lines.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; one more procedure, covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the frozen matrix, part 4's file and the new file | `pnpm kpi:k2 --gate` |
| K7 configuration fixtures and upgrade | not worse; the new fixture opens | `pnpm kpi:k7` |
| K3, K4, K5, K6 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k4`, `pnpm kpi:k5`, `pnpm kpi:k6` |
| Procedure cases 1 to 5 of design section 5 | all pass | `pnpm test packages/server/test/workflows/permissions.test.ts` |
| KA browser suite | 100 % pass | `pnpm test:e2e` |

## What changes for people using the app

Nothing visible: no screen is added (the editor is T08D). With `workflows.core` on, a draft may
hold workflows (through the API), and publishing can be refused with the new codes.

## Frozen clauses changed

Each with a `- CONTRACT` line and the review report of its step (design section 6 has the
wording).

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/configuration.md` | §1.2, new §2.10, §2.7, §4.3, §5.9 | T08CS01 |
| `docs/contracts/configuration.md` | §4.2 | T08CS02 |
| `docs/contracts/permissions.md` | new §2.10, new §2.11 | T08CS03 |

Expected to pass unchanged: every frozen test of `packages/config`, `packages/permissions`,
`packages/records`. A needed change is recorded the same way and named in the step report.

## Out of scope

- The editor (T08D); running workflows, the `runWorkflow` call in the runtime, approvals,
  schedules, incoming calls, limits other than `workflows.active` (T08E).
- The general delegation rule of F10 (part 12 replaces the body of `coverIssues`).
- A `user.roles` variable in conditions.

## Decisions taken by default

- A workflow is a configuration object in format 2, without a new format version (design 2.22).
- A button starts a workflow through a sixth action (2.23).
- Problems are draft issues; detail through `workflows.check` (2.24).
- `coverIssues` is conservative and runs at publish and rollback, not at draft time; templates
  and staff upgrades are exempt (2.25).
- Formulas may name only fields their publisher can see (2.26).
- A service role runs without a user (2.27); schedules and incoming calls need one (2.28).
- One grant, `config.edit.workflows`, edits workflows; five feature keys (2.29).

## Step outline

Tier and effort are suggestions. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T08CS01 | The kind and the action | build | `packages/config/src/contract.ts`, `format/schema.ts` (kind and action), patch units, `format/refs.ts`; `.dependency-cruiser.cjs` (config may import `workflow` and records' `formula`); the fixture; `packages/config/test/workflow-kind.test.ts` (shape, units with part 4's generator, refs, not in `resolveConfig`); configuration.md §1.2, §2.10, §2.7, §4.3, §5.9 with record lines. Proven by `pnpm test packages/config`, `pnpm test:contract`, `pnpm kpi:k7` | opus, high | opus, high | Q8.30, Q8.31, Q8.38 |
| T08CS02 | Formula checks in the draft | build | `packages/config/src/workflow-check.ts` (environment of design 2.21 on `formulaEnv`, cache), the codes in `format/stack.ts`; `packages/server/src/workflows/env.ts` (`workflowEnv`); tests in `workflow-kind.test.ts`; configuration.md §4.2 with its record line. Proven by `pnpm test packages/config`, `pnpm test:contract` | opus, high | opus, high | Q8.32 |
| T08CS03 | Service policy and covering a role | build | `packages/permissions/src/service.ts` (`buildServicePolicy`, `coverIssues`); `test/service.test.ts`, `test/cover.test.ts`, `test/workflow-principal-matrix.test.ts` and its line in `tools/kpi/k2.mjs`; permissions.md §2.10, §2.11 with record lines. Proven by those tests, `pnpm kpi:k2 --gate`, `pnpm test:contract` | opus, high | fable, high | Q8.33, Q8.34 |
| T08CS04 | Editing: grant and keys | build | The `workflow` row of `draftApply`'s kind table, the `feature_off` rule with `workflowFeatureUnits`, the five feature keys; the `connections.*` grant if T08A used `customize`; procedure cases 1 of design section 5. Proven by `pnpm test packages/server/test/workflows/permissions.test.ts`, `pnpm test packages/server/test/procedures` | opus, high | fable, high | Q8.35 |
| T08CS05 | Publishing checks the rights | build | `packages/server/src/workflows/publish-check.ts` (`workflowPublishIssues`) called from `builder.publish` and `builder.rollback`; `test/workflows/publish-check.test.ts`; procedure cases 2 to 5. Proven by those tests | opus, high | fable, high | Q8.36 |
| T08CS06 | The check procedure | build | `packages/api-contract/src/contract/workflows.ts` (`check`), `packages/server/src/procedures/workflows.ts`, index lines, isolation inputs; `test/workflows/check-procedure.test.ts`. Proven by that test, `pnpm kpi:k1 --gate` | opus, medium | fable, high | Q8.37 |
| T08CS07 | Harden | harden | Every case of design section 5 for this track present and passing; `effect` set if `ProcedureMeta` has it; `docs/THREAT_MODEL.md` lines; repairs of what earlier reviews left open. The review reads the permission paths end to end: every way a workflow or a role changes reaches the publish check. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q8.33 to Q8.37 |
| T08CS08 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k7 --strict` with the suite `workflow-permissions` added to `tools/accept/suites.json`; K3 to K6 read once | sonnet, medium | none | all |
| T08CS09 | Documents | docs | The lines of Q8.38 | sonnet, medium | sonnet, medium | Q8.38 |

Order: S01, S02 in that order; S03 independent of both; S04 after S01; S05 after S02, S03 and
S04; S06 after S02; S07 after S05 and S06; then S08, S09.
