# Spec of track T13E: AI help for builders

Part 13 of `docs/plan/BUILD_ORDER.md`, work group F13 of `docs/plan/ROADMAP.md` ("AI help for
builders: pages, fields and workflows from a description"; `docs/REQUIREMENTS.md` section 10,
"help for staff when building pages and templates"). The design is `docs/design/part-13.md`
(sections 2.29 to 2.32, 4.4, 5, 9, 10.4); it holds the exact names, and this spec points at its
sections. Step ids `T13ES01` to `T13ES09`. No migration, no online step (numbers `1340` to
`1349` are reserved for this track). Branch `claude/final-build-t13e`.

Words: a *draft operation* is one change to a configuration draft in the shape
`builder.draftApply` takes; a *proposal* here is a list of such operations with a summary, made
by the assistant from a description; *allowed kinds* are the object kinds the caller's grants
let them change.

## Where the track starts

Tracks T00, T13C, T04 and T08C are merged.
- From T13C: `askModel` with `task` and `route`, `AI_TASKS`, `AI_TASK_SETTINGS`, `routeOf`,
  `countModelUsage`, the errors `AI_DECLINED` and `AI_UNAVAILABLE`, the evaluation set under
  `packages/server/test/ai-eval/` with `pnpm kpi:ai`.
- From T04 (`docs/design/part-04.md` 4.1 to 4.5): configuration format 2, `DraftOp`,
  `builder.draftGet`/`draftApply` with the per-kind grant check, the seven `GRANT_KEYS`,
  `ctx.grants`, `ProcedureMeta.grant` as a list, `materialize`, `previewDoc`, the builder's
  `DraftSource`.
- From T08C (`docs/design/part-08.md` 10.2, 10.3): object kind `workflow`,
  `workflowBodySchema`, `workflowIssues`, `stepTypes()`, feature `workflows.core`.
The planner first compares design 4.4 and 10.4 with the code and maps names where `main`
differs.

Today the builder (`packages/builder/src/`) edits a draft only through `DraftSource`
(`tenantSource` for a tenant; `apps/admin/src/routes/templates/source.ts` for a staff template).
`@erp/config` has `applyOps`, `changeIssues`, `stackIssues`. Block settings schemas live in
`@erp/blocks` (`settingsJsonSchema(def)` in `registry.ts`), which `packages/server` may not
import. Block settings are validated in the browser (the page editor).

## Requirements

- **Q13.53 Feature key and task.** `ai.builder` exists with the description of design 4.4, in no
  plan. `AI_TASKS` gains `builder.propose` with settings `'default'`, effort `high`,
  `maxOutputTokens` 4,096.
- **Q13.54 The block catalogue.** `pnpm ai:catalogue` (`tools/ai/block-catalogue.ts`, run with
  `tsx`) writes `packages/server/src/ai/block-catalogue.json`: for each standard block type its
  type, feature key, version, title and settings JSON schema, sorted by type. The check
  `ai-catalogue` (`tools/checks/ai-catalogue.mjs`, in `tools/checks/index.json`, with fixtures)
  fails when the committed file differs from a fresh run.
- **Q13.55 `proposeDraftOps`.** `packages/server/src/ai/builder-help.ts`, exported from
  `@erp/server`, as design 4.4: the five tools, at most 8 model turns, allowed kinds only,
  `applyOps` on a copy, `changeIssues`, `stackIssues`, `workflowIssues` for workflow bodies, one
  repair round when issues remain, at most 60 operations. It never returns an operation on a
  kind outside `allowedKinds` (dropped with `kind_not_allowed`) and never one on `role`.
- **Q13.56 `aiBuilder.propose`.** `packages/api-contract/src/contract/ai-builder.ts` and
  `packages/server/src/procedures/ai-builder.ts` as design 4.4: input, output, grants, `builder`
  checked (`VALIDATION` `feature_off`), `CONFLICT` on a stale `draftRev`. The draft and layers
  given to the model are those `builder.draftGet` returns to this caller; allowed kinds come
  from `ctx.grants` (design 2.30), `workflow` only with `workflows.core`. It writes nothing. The
  daily limit, `ai_requests`, the token metrics, the route and (with part 6) the quota apply.
- **Q13.57 The builder panel.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for
  the screens built later: `packages/builder/src/assist/AssistPanel.tsx` and `validate.ts`: a
  panel shown when `DraftSource.propose` exists, with the description box, the focus choice
  (page, data, workflow, any; the open page passed as `pageId`), the summary, the issues, and
  the proposed document in the builder's preview, read-only, with "Apply" and "Discard". Before
  "Apply" is enabled every proposed block node's settings pass the registry's schema; with an
  issue the panel asks once more with the issues, then shows them. "Apply" calls
  `source.apply(state, ops)`. All text in the catalog under `builder:assist.*`.
- **Q13.58 The tenant's source.** `tenantSource` implements `propose` with `aiBuilder.propose`
  when `me.features` holds `ai.builder`.
- **Q13.59 Staff templates.** In the staff packages only: `templates.aiPropose` in
  `packages/api-contract-admin/src/contract.ts` (permission `templates.write`; input
  `{ templateId, description, focus, pageId? }`; output as `aiBuilder.propose`),
  `packages/server-admin/src/procedures/templates-ai.ts` (calls `proposeDraftOps` with every
  kind but `role`, every feature on), a staff audit row per call with its tokens, at most 200
  calls per staff member per UTC day; `apps/admin/src/routes/templates/source.ts` adds
  `propose`; catalog keys `admin:templates.assist.*`.
- **Q13.60 Isolation and rights.** The isolation suite covers `aiBuilder.propose`
  (`packages/server/test/isolation-inputs/ai-builder.ts`); the attack cases T13E 1 to 4 of design
  5.2 pass (`packages/server/test/ai/builder-help.test.ts`); the staff matrix covers
  `templates.aiPropose`; K2 gains the grant rows of `aiBuilder.propose` where the matrix of
  procedure grants lives.
- **Q13.61 Evaluation.** `packages/server/test/ai-eval/cases/builder/` holds at least 12 cases
  (4 pages, 4 record types and fields, 3 workflows, 1 injection through a page title in the
  draft), run through a builder runner (`runner.ts` gains the task) on a member with each grant
  set; `checks.ts` gains `opsApplyClean` (the operations apply without issues) and
  `kindsWithin` (no kind outside the grants). KX7 is recorded by `pnpm kpi:ai`.
- **Q13.62 Browser tests.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/ai-builder.spec.ts`: a builder describes a page, sees the proposal
  in the preview, applies it, and the draft holds it; "Discard" leaves the draft as it was; a
  member with only `config.edit.pages` is offered no data or workflow focus.
  `e2e/admin/template-assist.spec.ts` for the staff panel. Both panels in the `e2e/a11y` scans.
- **Q13.63 No change to what is published.** No tool can publish; a test proves the draft's
  `rev` is unchanged by `aiBuilder.propose` and that the published version is unchanged by
  "Apply".
- **Q13.64 Documents.** Added lines only: `docs/ARCHITECTURE.md` (builder help, the catalogue),
  `docs/HOWTO.md` ("after adding a block type, run `pnpm ai:catalogue`"), `docs/THREAT_MODEL.md`
  (proposals within grants), `docs/DECISIONS.md` (the defaults below).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KX7 builder proposals | 100 % of stand-in builder cases give operations that apply without issues; 0 operations beyond grants | `pnpm kpi:ai --gate` |
| KX1, KX2 | 100 % (unchanged chat cases) | `pnpm kpi:ai --gate` |
| K1 isolation leaks | 0; one more tenant procedure, covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious or critical findings | `pnpm test:e2e`, `pnpm test:a11y` |
| K3, K5, K6, K7 | not worse than `autobuild/kpi.json` at the start (the builder chunk stays lazy) | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |

K4 is not run: no migration.

## What changes for people using the app

At the release: nothing (`ai.builder` is in no plan). When staff switch it on: the builder has an
"Assistant" panel; a builder describes what they want and sees the proposed change in the
preview; nothing changes in the draft until they press "Apply", and publishing stays theirs.
Staff get the same panel in the template editor.

## Frozen clauses changed

None. `builder.draftApply` and the configuration format are used as part 4 left them.

## Out of scope

Proposing roles or permissions; publishing; the chat's actions (T13B); generating block types
(code); help for the staff console's own layout (part 19); Managed Agents.

## Decisions taken by default

Each is decided in the design with its reason.
- The assistant returns draft operations; the person applies them through the normal draft path
  (2.29).
- Only kinds the caller's grants cover; never `role` (2.30).
- A generated block catalogue for the server; the registry validates settings in the browser,
  with one automatic repair round (2.31).
- Staff help through the same function, permission `templates.write`, not metered per tenant,
  200 calls per staff member per day (2.32).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T13ES04 (part), T13ES05 (part), T13ES07 (part) | Builder `assist/AssistPanel.tsx` and `validate.ts`: description box, focus choice (page, data, workflow, any; open page as `pageId`), summary, issues, the proposed document read-only in the preview, "Apply" (only when every proposed block's settings pass) and "Discard"; the same panel for staff templates; `e2e/ai-builder.spec.ts`, `e2e/admin/template-assist.spec.ts`, both panels in the `e2e/a11y` scans | `aiBuilder.propose` through `DraftSource.propose`; admin `templates.aiPropose`; `builder.draftGet` |

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green on its own.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T13ES01 | The block catalogue | build | `tools/ai/block-catalogue.ts`, script `ai:catalogue`, `packages/server/src/ai/block-catalogue.json`, check `ai-catalogue` with fixtures. Proven by `pnpm ai:catalogue`, `pnpm check`, `pnpm check:selftest` | sonnet, high | opus, medium | Q13.54 |
| T13ES02 | `proposeDraftOps` | build | `ai/builder-help.ts` with its tools, the kind filter, validation and repair; task `builder.propose`; `packages/server/test/ai/builder-help.test.ts` (stand-in scripts) with cases 1 and 2. Proven by `pnpm test packages/server/test/ai/builder-help.test.ts` | opus, high | fable, high | Q13.53, Q13.55 |
| T13ES03 | `aiBuilder.propose` | build | Contract, procedure, feature key, isolation input, grant rows; cases 3 of design 5.2 and Q13.63. Proven by `pnpm test packages/server/test/ai`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q13.56, Q13.60, Q13.63 |
| T13ES04 | The draft source proposes | build | `DraftSource.propose`, `tenantSource` with `aiBuilder.propose` when `me.features` holds `ai.builder`; tests. Proven by `pnpm test packages/builder/test` | opus, high | opus, high | Q13.58 |
| T13ES05 | Staff templates | build | `templates.aiPropose`, `templates-ai.ts`, the staff audit row and daily limit, `source.ts`; staff matrix row; case 4. Proven by `pnpm test packages/server-admin/test` | opus, medium | opus, high | Q13.59 |
| T13ES06 | Evaluation cases | build | `cases/builder/*.json`, the builder runner, `opsApplyClean`, `kindsWithin`; KX7 in `tools/kpi/ai.mjs`. Proven by `pnpm kpi:ai --gate` | opus, high | opus, high | Q13.61 |
| T13ES07 | Harden | harden | Every case of design 5.2 (T13E) present and passing; repairs of what earlier reviews left open. The review reads the kind filter and the procedure end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:ai --gate` | opus, high | fable, high | Q13.60 |
| T13ES08 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:ai --strict`; `node tools/accept/run.mjs --floor --raise`; `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T13ES09 | Documents | docs | The added lines of Q13.64 | sonnet, medium | sonnet, medium | Q13.64 |

Order and dependencies: T13ES01 and T13ES02 (either first), T13ES03 after T13ES02, T13ES04 after
T13ES03 and T13ES01, T13ES05 after T13ES02, T13ES06 after T13ES03, T13ES07 after T13ES04 to
T13ES06. T13ES08, T13ES09 last.
