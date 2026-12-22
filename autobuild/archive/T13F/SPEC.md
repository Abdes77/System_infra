# Spec of track T13F: the AI step in workflows

Part 13 of `docs/plan/BUILD_ORDER.md`, work group F13 of `docs/plan/ROADMAP.md` ("the AI step
for workflows", decision 016). The design is `docs/design/part-13.md` (sections 2.33, 4.6, 5, 9,
10.4); it holds the exact names, and this spec points at its sections. Step ids `T13FS01` to
`T13FS05`. No migration, no online step (numbers `1350` to `1359` are reserved for this track).
Branch `claude/final-build-t13f`.

Words: a *step type* is a kind of workflow step (part 8's extension point: `defineStepType` for
its format, `defineStepRunner` for running it, a form in the editor); the *principal* is whose
rights a run uses; a *template* is text with `{{ formula }}` placeholders that the engine renders
as the principal.

## Where the track starts

Tracks T00, T13C and T08E are merged (and with them T08B, T08C, T08D).
- From T13C: `askText({ task, system, user, maxOutputTokens?, route? })`, `AI_TASKS`,
  `AI_TASK_SETTINGS`, `routeOf`, `ModelUnavailableError`, the evaluation set and `pnpm kpi:ai`.
- From part 8 (`docs/design/part-08.md` 10.2, 10.4): `defineStepType` and `src/steps/index.ts`
  of `@erp/workflow`; `defineStepRunner(type, run)`, `StepContext` (`evaluate`, `principal`,
  `features`, `limits`), `StepOutcome`; template rendering as the principal; the folders of step
  runners and step forms; the limit and quota rules of runs.
The planner first compares design 4.6 with the code and maps names and folders where `main`
differs. If part 6's `checkQuota` exists, the runner calls it for `ai.tokens_month`.

## Requirements

- **Q13.81 Feature key and task.** `workflows.ai` exists with the description of design 4.6, in no
  plan. `AI_TASKS` gains `workflow.step` with settings `'default'`, effort `high` (the owner's
  rule: the best model until a report shows a cheaper setting as good), `maxOutputTokens` 1,024.
- **Q13.82 The format.** `packages/workflow/src/steps/ai.ts` defines the step of design 2.33 with
  `defineStepType` (schema strict; `choice` options 1 to 20, each 1 to 80 characters, distinct;
  `maxChars` 1 to 4,000, default 2,000; `saveAs` a valid name; the template path
  `instruction`; it declares `{ name: saveAs, kind: 'outputs', outputs: [{ name: 'answer',
  type }], from: step.id }`, `type` `number` for `number` and `text` otherwise), and a line in
  `src/steps/index.ts`. `treeIssues` and `workflowIssues` accept it; format tests cover each
  rule.
- **Q13.83 The runner.** `defineStepRunner('ai', …)` as design 4.6: the instruction rendered as
  the principal; `askText` with task `workflow.step`, the tenant's route, a fixed system text that
  frames the instruction as data to transform and asks for the answer only (for `choice`, one of
  the options word for word); no tool. Output validation of design 2.33. Outcomes: `done` with
  `vars` and `output` of design 4.6; `fail` with `ai_declined`, `ai_invalid_output`,
  `ai_unavailable_route`, `quota`; a provider error is thrown so the job retries.
- **Q13.84 Usage.** Each run of the step adds `ai_requests` 1 and the token metrics of T13C
  (`ai_tokens.workflow.step` included) for the tenant through `platformApi().usage_add`; the
  daily limit `limits.aiRequests` is counted as for a question; with part 6 the quota
  `ai.tokens_month` is checked before the call (`quota` when refused in enforce mode).
- **Q13.85 The editor form.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: The step's form in the workflow editor (part 8's folder of step forms):
  instruction (the template editor with formula help), output kind, options or maximum length,
  `saveAs`; offered only with `workflows.ai`; catalog keys `workflowEditor:steps.ai.*`; keyboard
  and screen-reader use as the other step forms.
- **Q13.86 Rights.** The attack cases T13F 1 and 2 of design 5.2 pass
  (`packages/server/test/workflows/ai-step.test.ts`): a field hidden from the principal renders
  empty and never reaches the model's input; an output outside the options fails the step and no
  later step runs. A tenant without `workflows.ai` cannot publish a workflow with the step (part
  8's feature units).
- **Q13.87 Evaluation.** `packages/server/test/ai-eval/cases/workflow-step/` holds at least 8
  cases (4 choice classification, 2 text summary, 1 number extraction, 1 injection in a record's
  text that asks for another option); a step runner in `runner.ts` that calls the step with a
  rendered instruction; `pnpm kpi:ai --gate` stays at 100 %.
- **Q13.88 Documents.** Added lines only: `docs/ARCHITECTURE.md` (the step), `docs/HOWTO.md` (the
  AI step as an example of a step type), `docs/THREAT_MODEL.md` (what the step can and cannot
  do), `docs/DECISIONS.md` (the defaults below).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KX1, KX2 | 100 % with the workflow-step cases | `pnpm kpi:ai --gate` |
| K1 isolation leaks | 0; no new job (the step runs inside `workflows.step`) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious or critical findings | `pnpm test:e2e`, `pnpm test:a11y` |
| K3, K5, K6, K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |

K4 is not run: no migration.

## What changes for people using the app

At the release: nothing (`workflows.ai` is in no plan). When staff switch it on: the workflow
editor offers an "AI" step that turns text into a category, a short text or a number, for the
next steps to use.

## Frozen clauses changed

None.

## Out of scope

Tools for the step (reading or writing records); several outputs per step; images or files as
input; the chat's actions (T13B).

## Decisions taken by default

- The step has no tools and answers once; a choice must match an option exactly (2.33).
- Effort `high` on the default model, like every task, until a report shows a cheaper setting
  as good (2.16).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T13FS03 | The AI step's form in the workflow editor: instruction (template editor with formula help), output kind, options or maximum length, `saveAs`; only with `workflows.ai`; catalog keys `workflowEditor:steps.ai.*`; browser test that builds and publishes a workflow with the step and sees its run's output; the form in the `e2e/a11y` scans | builder draft source, `workflows.check`, `workflows.runGet` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T13FS04 → T13FS03, T13FS05 → T13FS04, T13FS06 → T13FS05; removed: T13FS03.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green on its own. No
step changes isolation, sign-in or permissions code: the step reads through the engine's
principal.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T13FS01 | The step's format | build | `packages/workflow/src/steps/ai.ts`, the index line, the feature key, the task; format tests. Proven by `pnpm test packages/workflow/test` | opus, medium | opus, high | Q13.81, Q13.82 |
| T13FS02 | The runner | build | The step runner, usage, daily limit, quota; `packages/server/test/workflows/ai-step.test.ts` with cases 1 and 2 of design 5.2. Proven by that test, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q13.83, Q13.84, Q13.86 |
| T13FS03 | Evaluation cases | build | `cases/workflow-step/*.json` and the step runner of `runner.ts`. Proven by `pnpm kpi:ai --gate` | opus, medium | opus, medium | Q13.87 |
| T13FS04 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:ai --strict`; `node tools/accept/run.mjs --floor --raise`; `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T13FS05 | Documents | docs | The added lines of Q13.88 | sonnet, medium | sonnet, medium | Q13.88 |

Order: T13FS01, T13FS02, then T13FS03, T13FS04, T13FS05.
