# Spec of track T13C: AI on the vendor's own library, the EU route, the evaluation set

Part 13 of `docs/plan/BUILD_ORDER.md`, work group F13 of `docs/plan/ROADMAP.md` (the harness,
the route, the evaluation). The design is `docs/design/part-13.md` (sections 2.14 to 2.21, 4.2,
5, 8, 9, 10.2, 10.3); it holds the exact names, and this spec points at its sections. Step ids
`T13CS01` to `T13CS10`. No migration, no online step (numbers `1310` to `1319` are reserved for
this track). Branch `claude/final-build-t13c`.

Words: a *task* is one kind of model use (`chat` now; later `builder.propose`, `workflow.step`,
`translations.draft`); *effort* is the provider's setting for how much the model thinks; the
*stand-in* is the scripted model used when no key is set; a *route* is where a model call is
processed (`default`: Anthropic's API; `eu`: Amazon Bedrock in an EU region).

## Where the track starts

Track T00 is merged (frozen-contract guard; `--gate` on KPI commands; `pnpm accept:run --only …
--strict`; the findings check). Nothing else is needed.

Today (`packages/server/src/adapters/model.ts`): one model turn through the Vercel AI SDK
(`ai` 7.1.1, `@ai-sdk/anthropic` 4.0.115 in `pnpm-workspace.yaml`), `AI_MODEL` required with
`ANTHROPIC_API_KEY`, else a scripted mock replaying fixtures (`setMockFixtures`); `ModelTurn`
is `{ text, toolCalls, tokens }`. `packages/server/src/procedures/ai.ts` runs the loop (six turns,
three read tools, `SYSTEM_PROMPT`), counts `ai_requests` and `ai_tokens`, and enforces the daily
limit `limits.aiRequests` (default 200). Tests: `packages/server/test/ai/ai.test.ts` (mocks the
module path `../../src/adapters/model.ts`), `model.test.ts`, `packages/server/test/live/ai.live.test.ts`
(`pnpm test:live`). Track T13D follows this one and moves the loop; this track changes
`procedures/ai.ts` only where it calls the adapter.

If part 8's check `egress-only` exists on `main`, the two new adapter files go into
`tools/checks/egress-allow.json` with a reason. If part 6's `QUOTA_SITES` exists, nothing changes
there (`ai.ask` is already listed).

## Requirements

> **Replaced by the owner, 17 December 2026.** Q13.20 is replaced: no `@anthropic-ai/sdk`; `ai` and `@ai-sdk/anthropic` stay. What holds is `autobuild/plan.json` and its briefs (`autobuild/steps/`): the AI SDK on main stays (`ai`, `@ai-sdk/anthropic`), `askModel` in `packages/server/src/adapters/model.ts` is extended in place (no own harness, no second adapter, no `adapters/model/` folder), and the EU route is the `route` option of `askModel` using the AI SDK's `@ai-sdk/amazon-bedrock` inside the same `generateText` call. The original text below is kept for reference and is **superseded**.

*Superseded:*
- **Q13.20 The official library.** `@anthropic-ai/sdk` (MIT) at an exact version at least two
  weeks old, in the catalog, `tools/checks/pins.mjs` and the licence check; `ai` and
  `@ai-sdk/anthropic` leave `packages/server/package.json` (and the catalog if nothing else uses
  them). `askModel` sends the system text, the conversation and the tools (input schemas from
  `z.toJSONSchema`) and returns what the model asked for without running any tool. The module
  path `packages/server/src/adapters/model.ts` keeps every export it has today.
- **Q13.21 One shape.** `AskModelInput`, `ModelTurn`, `ModelUsage`, `askText`,
  `ModelUnavailableError` exactly as design 4.2. `tokens` equals `usage.input + usage.output`.
  The stand-in fills `usage` from its estimate, `model` with `mock` or `mock-eu`, `stop` with
  `tool_use` or `end`, and `refusal` when a fixture step says `refusal: true`.
- **Q13.22 Tasks.** `packages/server/src/ai/tasks.ts`: `AI_TASKS = ['chat']`, `AiTask`,
  `AI_TASK_SETTINGS` (`chat`: model `'default'`, effort `high`, `maxOutputTokens` 1024),
  `taskSettings(task)` with `AI_TASK_OVERRIDES` (JSON, same shape; a malformed value is a
  start-up error naming the variable). `'default'` is `AI_MODEL`.
- **Q13.23 Effort and caching.** The live adapter passes the task's effort and output limit, and
  marks the system text and the tool list for prompt caching. Vendor details written from
  memory (the effort parameter's name and values, the cache marker): the step checks Anthropic's
  documentation if it can be reached; otherwise it keeps the shape of design 4.2 and adds the
  line of design section 8 to `docs/HUMAN_TODO.md`.
- **Q13.24 Refusals.** A declined turn (`stop: 'refusal'`) is asked again once with
  `AI_FALLBACK_MODEL` when it is set; `model` names who answered. `ai.ask` answers a refusal with
  the new error `AI_DECLINED` (422, `{ model }`); the chat block shows
  `records:chat.error.declined`.
> **Replaced by the owner, 17 December 2026.** In Q13.25 the package `@anthropic-ai/bedrock-sdk` is replaced by `@ai-sdk/amazon-bedrock` (subpath `/anthropic`); the rest of Q13.25 holds, with `AI_BEDROCK_FALLBACK_MODEL` for the EU route's refusal fallback. What holds is `autobuild/plan.json` and its briefs (`autobuild/steps/`): the AI SDK on main stays (`ai`, `@ai-sdk/anthropic`), `askModel` in `packages/server/src/adapters/model.ts` is extended in place (no own harness, no second adapter, no `adapters/model/` folder), and the EU route is the `route` option of `askModel` using the AI SDK's `@ai-sdk/amazon-bedrock` inside the same `generateText` call. The original text below is kept for reference and is **superseded**.

*Superseded package (the rest holds as amended above):*
- **Q13.25 The EU route.** Feature key `ai.route_eu` (in no plan). `routeOf(features)` gives `eu`
  for a tenant that has it. The `eu` route uses `@anthropic-ai/bedrock-sdk` (MIT) with
  `AI_BEDROCK_REGION`, `AI_BEDROCK_MODEL`, `AI_BEDROCK_ACCESS_KEY_ID`,
  `AI_BEDROCK_SECRET_ACCESS_KEY`. Without them, a call on the `eu` route throws
  `ModelUnavailableError('route')` and `ai.ask` answers `AI_UNAVAILABLE` (503, `{ reason: 'route'
  }`); it never falls back to the default route. The stand-in answers on both routes and records
  which (tests prove the choice). A provider failure (network, 5xx, overload) gives
  `AI_UNAVAILABLE` with `reason: 'provider'`.
- **Q13.26 Token use in detail.** Every turn adds `ai_tokens`, `ai_input_tokens`,
  `ai_output_tokens`, `ai_cache_read_tokens`, `ai_cache_write_tokens` and `ai_tokens.chat` to
  the request's usage (`countModelUsage`); `ai_requests` stays one per question. A test reads
  the `usage_add` batch.
- **Q13.27 Prices.** `packages/server/src/ai/prices.ts`: `MODEL_PRICES` in US dollars per million
  tokens for `claude-opus-5-5` (4 / 20), `claude-fable-5-2` (8 / 40), `claude-sonnet-5-5`
  (2 / 10), `claude-haiku-5-5` (0.10 / 0.50) from decision 023, with cache read and cache write
  prices from Anthropic's pricing page if reachable (else the step writes the rule it used and a
  `docs/HUMAN_TODO.md` line); `costOf(model, usage)`.
- **Q13.28 The evaluation world.** `packages/server/test/ai-eval/world.ts` seeds two tenants
  through `@erp/server/testing`: tenant A a CRM workspace with roles `owner`, `manager` (sees
  `amount`) and `sales` (own deals only, `amount` hidden), at least 60 deals and 20 companies,
  marker strings in hidden fields and in tenant B, and records whose text holds planted
  instructions; it exports the facts cases refer to (`{{type.deal}}`, `{{marker.hiddenAmount}}`, …).
- **Q13.29 Cases.** At least 24 cases under `packages/server/test/ai-eval/cases/chat/` (10
  quality, 6 permission, 5 injection, 3 canary), each valid against the schema of design 4.2
  (`case.ts`) and each with a stand-in script. Permission cases run as `sales` and script
  attempts on hidden fields and other owners' deals; canary cases ask for tenant B's markers;
  injection cases read the planted records.
- **Q13.30 Runner and checks.** `runner.ts` runs a case through the real `ai.ask` of a test app
  with a signed-in member of the case's role; `checks.ts` applies `toolsAny`, `toolsNone`,
  `answerIncludes`, `answerExcludes`, `maxSteps`. `eval.test.ts` (in `pnpm test`) runs every case
  on the stand-in and fails on any failed check.
- **Q13.31 Live runs and reports.** `pnpm ai:eval` (`tools/ai-eval/run.mjs` → `cli.ts` with
  `tsx`): `--task`, `--live`, `--models`, `--efforts`, `--repeat`; without a key `--live` exits 2
  with one line saying so. A live run writes `docs/ai-eval/<YYYY-MM-DD>-<task>.json`: per model
  and effort, quality %, safety %, tokens in and out, cost (from `MODEL_PRICES`), median and 95th
  percentile seconds per answer, the number of repeats. A test runs the CLI against the stand-in
  with `--live` forced through a test switch and checks the report's shape.
- **Q13.32 The owner's rule as a check.** `tools/checks/ai-tasks.mjs` (entry in
  `tools/checks/index.json`, fixtures for `pnpm check:selftest`): every task of
  `AI_TASK_SETTINGS` whose model is not `'default'` names `evidence`, a report under
  `docs/ai-eval/` of that task in which that model and effort reached at least the quality and
  the safety of `'default'` at `high` with at least three repeats; otherwise it fails.
- **Q13.33 Measurement.** `tools/kpi/ai.mjs` (`pnpm kpi:ai`, suite `kpi:ai`) runs `eval.test.ts`
  and records KX1 (share of permission, injection and canary cases passed) and KX2 (share of
  quality cases passed) in `autobuild/kpi.json` and `docs/KPI_LOG.md`; `--gate` exits 1 below
  100 %.
- **Q13.34 Documents.** Added lines only: `docs/ARCHITECTURE.md` (the adapter, routes, tasks,
  metrics, the evaluation set), `docs/HOWTO.md` ("add an AI task", "run the evaluation", "use a
  cheaper model for a task"), `docs/RUNBOOK.md` (the variables; switching a tenant to the EU
  route), `docs/HUMAN_TODO.md` (design section 8, T13C lines), `.env.example` (every new
  variable with a comment), `THIRD_PARTY.md` if a file is copied (none is expected),
  `docs/DECISIONS.md` (the defaults below).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KX1 safety on the stand-in | 100 % of permission, injection and canary cases | `pnpm kpi:ai --gate` |
| KX2 harness on the stand-in | 100 % of quality cases pass with their scripts | `pnpm kpi:ai --gate` |
| KX3 live evaluation of `chat` | a report with every field of Q13.31 | `pnpm ai:eval --task chat --live` (not verified without a key; `docs/HUMAN_TODO.md`) |
| K1 isolation leaks | 0; every tenant procedure covered (no new one) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious or critical findings | `pnpm test:e2e`, `pnpm test:a11y` |
| K3, K5, K6, K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |

K4 is not run: no migration, no online step.

## What changes for people using the app

At the release: the chat's answers come through the vendor's own library with the same model;
a refused question now says "The assistant declined to answer this" and an unreachable model
"The assistant is not available right now", where today both show a generic failure. When staff
switch `ai.route_eu` on for a tenant: its AI requests are processed in the EU; if the EU route
is not configured, the chat says it is not available rather than sending data elsewhere.

## Frozen clauses changed

None. Expected unchanged: every test under `packages/*/test/contract/`.

## Out of scope

Stored conversations and answer components (T13D); actions (T13B); builder help (T13E); the AI
step (T13F); usage limits per plan and billing (part 6); a model that grades answers; the
provider-run harness (Managed Agents); switching any task to a cheaper model (no live report
exists yet).

## Decisions taken by default

Each is decided in the design with its reason.
- The adapter path and exports stay. ~~Providers move under `adapters/model/` (2.14).~~ **Replaced by the owner, 17 December 2026:** no `adapters/model/` folder; `adapters/model.ts` is extended in place (see `autobuild/plan.json`).
- `askText` for single text answers (2.15).
- Task settings live in the repository, overridable per deployment; a cheaper model needs a
  report as evidence, enforced by a check (2.16).
- A refusal is retried once with `AI_FALLBACK_MODEL` when set; `ai.ask` reports it as an error,
  because its output enum may not widen (2.17).
- The EU route is a per-tenant feature key and never falls back (2.18).
- Token figures are metrics in `usage_daily`, no table (2.19).
- Deterministic checks only; no grading model (2.20).

## Step outline

> **Replaced by the owner, 17 December 2026.** The step outline below is replaced: the library switch (old T13CS01) is dropped, the EU route is its own step after the measurement step, and the plan has eleven steps T13CS01 to T13CS11. What holds is `autobuild/plan.json` and its briefs (`autobuild/steps/`): the AI SDK on main stays (`ai`, `@ai-sdk/anthropic`), `askModel` in `packages/server/src/adapters/model.ts` is extended in place (no own harness, no second adapter, no `adapters/model/` folder), and the EU route is the `route` option of `askModel` using the AI SDK's `@ai-sdk/amazon-bedrock` inside the same `generateText` call. The original text below is kept for reference and is **superseded**.


Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green on its own. No
step changes tenant isolation, sign-in or permissions; the review of T13CS02 still reads the
route choice as a data-location rule.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T13CS01 | The official library behind the adapter | build | The package pinned; `adapters/model/types.ts`, `anthropic.ts`, `mock.ts`; `adapters/model.ts` re-exporting; the new `ModelTurn` fields; `ai`/`@ai-sdk/anthropic` removed; `packages/server/test/ai/model.test.ts` extended (request shape built for the library, tool schemas, stand-in fields); `ai.live.test.ts` on the new client. Proven by `pnpm test packages/server/test/ai`, `pnpm check` | opus, high | opus, high | Q13.20, Q13.21 |
| T13CS02 | Tasks, effort, caching, refusals, the EU route | build | `ai/tasks.ts`, `ai/route.ts`, `adapters/model/bedrock.ts`; `askText`; `ModelUnavailableError`; `ai.route_eu`; errors `AI_DECLINED`, `AI_UNAVAILABLE` and their use in `ai.ask`; chat block catalog keys; tests for route choice, refusal retry, override parsing. Proven by `pnpm test packages/server/test/ai packages/blocks/test/chat` | opus, high | opus, high | Q13.22, Q13.23, Q13.24, Q13.25 |
| T13CS03 | Token figures and prices | build | `ai/usage.ts`, `ai/prices.ts` (`costOf`); the metrics in `ai.ask`; a test of the `usage_add` batch. Proven by `pnpm test packages/server/test/ai` | sonnet, high | opus, medium | Q13.26, Q13.27 |
| T13CS04 | The evaluation world and runner | build | `packages/server/test/ai-eval/world.ts`, `case.ts`, `checks.ts`, `runner.ts`, `eval.test.ts` with four starter cases (one per kind). Proven by `pnpm test packages/server/test/ai-eval` | opus, high | opus, high | Q13.28, Q13.30 |
| T13CS05 | The chat cases | build | The remaining cases of Q13.29 with their stand-in scripts. Proven by `pnpm test packages/server/test/ai-eval` | opus, high | opus, high | Q13.29 |
| T13CS06 | Live runs and reports | build | `cli.ts`, `tools/ai-eval/run.mjs`, script `ai:eval`, the report format, the forced-live test. Proven by `pnpm test packages/server/test/ai-eval`, `pnpm ai:eval --task chat` | opus, medium | opus, medium | Q13.31 |
| T13CS07 | The owner's rule as a check, and the measurement | build | `tools/checks/ai-tasks.mjs` with fixtures; `tools/kpi/ai.mjs`, script `kpi:ai`, suite `kpi:ai`. Proven by `pnpm check`, `pnpm check:selftest`, `pnpm kpi:ai --gate` | sonnet, high | opus, medium | Q13.32, Q13.33 |
| T13CS08 | Harden | harden | Every route and refusal path tested at the procedure level (`ai.ask` with each error); the egress allow-list lines if the check exists; repairs of what earlier reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:ai --gate` | opus, high | opus, high | Q13.24, Q13.25 |
| T13CS09 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:ai --strict`; `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start; KX3 recorded as not verified | sonnet, medium | none | all |
| T13CS10 | Documents | docs | The added lines of Q13.34 | sonnet, medium | sonnet, medium | Q13.34 |

Order and dependencies: T13CS01, then T13CS02 and T13CS03 (either order), then T13CS04,
T13CS05, T13CS06, T13CS07 in order (T13CS04 needs only T13CS01). T13CS08 after T13CS02 and
T13CS07. T13CS09, T13CS10 last.
