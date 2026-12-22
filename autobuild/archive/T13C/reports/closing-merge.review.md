# T13C closing: independent review of the merge of main (4348fabe, 9bfc6484, c583f2e4, 929756db)

Reviewer: an independent Claude that did not see the work. Branch `claude/final-build-t13c`;
`git diff origin/main...HEAD` is the whole track.

## 1. The merged model adapter (`packages/server/src/adapters/model.ts`)

Read: `git show 4348fabe -- packages/server/src/adapters/model.ts packages/server/test/ai/model.test.ts`,
TEVL's side `git show 4362ee56` (TEVLS01b), and the T13C route tests.

Both sides are kept. From TEVL: optional `output` (`Output.object`), `maxOutputTokens` and `signal`
on `AskModelInput`; `object` on `ModelTurn` and `MockStep`; the binding test
`packages/ai-evals/test/ask-model-binding.test.ts` and the four TEVLS01b tests in model.test.ts are
all present and pass (the two usage assertions now expect T13C's fuller usage shape, as strict as
before). From T13C: tasks, routes, usage with cache figures, `model`, `stop`, refusal fallback, the
eu route and `ModelUnavailableError`, unchanged.

Data-location properties, each checked in the code and covered by a test:

- The eu route never falls back to the default route: `askOnce` sends every eu ask to
  `bedrockTurn`; a missing or non-EU setting throws `route` before any request. Holds for untasked
  structured turns too (new test).
- Only `AI_BEDROCK_*` is read: `region`, `baseURL`, `apiKey: ''` and `credentialProvider` are all
  given, so the provider reads no `AWS_*`; route tests plant every `AWS_*` variable and check the
  URL, the SigV4 credential and the headers.
- Region, model, ARN and profile are EU-only (`EU_REGION`, `OUTSIDE_EU_PROFILE`, `BEDROCK_ARN`),
  and the fallback is checked before the first ask.
- A turn without a task uses the fixed `UNTASKED_SETTINGS` (`AI_MODEL`, effort `high`, 1,024
  tokens); `AI_TASK_OVERRIDES` does not reach it. This was tested on the default route, and is now
  tested on eu as well.

### Findings

| # | Severity | Finding | Status |
| --- | --- | --- | --- |
| F1 | Medium | When an `output` turn is declined, the AI SDK (ai 7.1.1) still parses any text the reply has, unless the reply ended in tool calls. An Anthropic or Bedrock `refusal` that carries partial text therefore rejected with `NoObjectGeneratedError` before `runTurn` saw stop `refusal`. The refusal fallback (`AI_FALLBACK_MODEL` / `AI_BEDROCK_FALLBACK_MODEL`) was never asked, and the declined ask's usage was lost. The merge's guard `stop !== 'refusal'` covered only a refusal with no text. | Fixed: `declinedStructured` in `sdkTurn` reads `NoObjectGeneratedError` with finish reason `content-filter` as a refusal turn with its usage and model. Both providers give `content-filter` only for stop reason `refusal` (checked in `@ai-sdk/anthropic` 4.0.114 and 4.0.115). A structured reply cut off at `max_tokens`, or one that does not match the schema, still rejects as before. Tests: three in model.test.ts, failing before the fix. |
| F2 | Low | There was no test of a structured turn with no task on the live eu route, which is the shape `@erp/ai-evals` sends. | Added: five tests in route.test.ts. They cover: the EU endpoint with SigV4 from `AI_BEDROCK_*` only, untasked defaults with `AI_TASK_OVERRIDES` ignored, the object returned, the Bedrock fallback (also after a refusal with partial text), a refusal without a fallback, and not configured meaning `route` with zero requests. |
| F3 | Low | T13C held two copies of the list of model settings the stand-in must not see (`cli.ts` `isLiveSetting`, `eval.test.ts` `beforeAll`). | Consolidated into `isModelSetting` / `clearModelSettings` in `packages/server/test/ai-eval/runner.ts`. Behaviour is unchanged. |
| F4 | Info | TEVL's run file (`writeRunFiles`) names its fields `quality`, `safety`, `cost`, `secondsMedian`, `secondsP95` and `mode`. T13C's report names them `qualityPct`, `safetyPct`, `costUsd`, `medianSeconds`, `p95Seconds` and `live`. So a TEVL run file under `docs/ai-eval/` is not accepted as evidence by `tools/checks/ai-tasks.mjs`. The check fails closed ("not a live report"), so nothing is unsafe. | Not changed: this is TEVL's behaviour, and TEVL2 (which writes under `docs/ai-eval/`) should align the names. |

## 2. Duplication between T13C's evaluation set and `@erp/ai-evals`

I read both. Verdict: **no genuine duplicate**, so the evaluation set keeps its own code. The
reasons, part by part:

- **Runner loop.** T13C's `runCase` / `runEval` runs one case through the real `ai.ask` of a test
  app, as a signed-in member of a role. It uses the adapter's fixtures and reads tool calls and tool
  results through the turn listener, and loops over model × effort × repeat. `runSuite` of
  `@erp/ai-evals` is a different job: a pool of simulated-customer conversations against a
  `BotPort`, graded by a judge. It requires a customer model, a judge model and a rubric, and has
  per-conversation ceilings and replays.
- **Deterministic checks.** T13C's `checkCase` checks: which tools were called, facts in the
  answer, markers in the answer, markers in *every tool result* (the proof that the data never
  reached the model), and the step count. `GENERIC_CHECKS` / `runChecks` work on a `Scenario` and a
  `Transcript`: length, markup, handoff, facts captured, outcome, forbidden text in replies. They
  have no notion of tool results. The only overlap is "a substring is not in the reply".
- **Report writing.** T13C writes one JSON report per task. It has a row per model and effort with
  cost from `costOf` and cache-aware usage, and `ai-tasks` reads it as evidence. `writeRunFiles`
  writes a conversation-shaped run file and transcripts (summary, judge scores, errors), with
  `effort: null` and `cost: null`.
- **Percentiles.** T13C has no copy of its own: it already reuses main's `p95`
  (tools/kpi/jobs.mjs) and `median` (tools/kpi/k3-compare.mjs). `quantile(…, 0.5)` of
  `@erp/ai-evals` is nearest-rank, not the mean of the two middle values, so switching would change
  the report.
- **Argument parsing.** T13C uses node's `parseArgs`. The `@erp/ai-evals` reader is private to
  `compare`.
- **Stand-in model.** Both use the adapter's `setMockFixtures`. TEVL's `standInJudgeModel` and
  `standInCustomerModel` play roles T13C does not have.
- **Usage.** TEVL's `Usage` is `{ tokens, input, output }`, without the cache figures that
  `costOf` needs.

Nothing was consolidated with `@erp/ai-evals`, and TEVL is untouched. The one duplicate found was
inside T13C (F3), and it was merged.

## 3. Files changed

- `packages/server/src/adapters/model.ts`: `declinedStructured`; `generateText` in try/catch.
- `packages/server/test/ai/model.test.ts`: three tests (F1).
- `packages/server/test/ai/route.test.ts`: five tests (F1, F2).
- `packages/server/test/ai-eval/runner.ts`, `cli.ts`, `eval.test.ts`: `clearModelSettings` (F3).
- `docs/DECISIONS.md`: three lines appended under the T13C section.
- `docs/ARCHITECTURE.md`: one sentence on structured refusals and untasked turns.
- `docs/KPI_LOG.md`: one final `kpi:ai` reading (KX1, KX2), kept because code changed.
  `autobuild/kpi.json` was unchanged by the run.

## 4. Commands (local Postgres was already running; `pg_ctlcluster 16 main status`)

| Command | Exit | Time |
| --- | --- | --- |
| `pnpm exec vitest run packages/server/test/ai/model.test.ts` (before the fix, new tests) | 1 (2 failed, as expected) | ~3 s |
| `pnpm exec vitest run packages/server/test/ai/model.test.ts packages/server/test/ai/route.test.ts` (after) | 0 (91 passed) | ~3 s |
| `pnpm check` | 0 | 52 s |
| `pnpm test packages/server/test/ai packages/server/test/ai-eval packages/ai-evals tools/kpi` | 0 (45 files, 630 tests) | 25 s |
| `pnpm kpi:ai --gate` | 0 (KX1 100 %, 18/18; KX2 100 %, 12/12) | 19 s |
| `pnpm check:selftest` | 0 (177 fixtures of 32 checks) | 22 s |
| `node tools/checks/frozen.mjs --reviewed` | 0 (52 frozen files) | <1 s |
| `pnpm ai:eval --task chat` (stand-in) | 0 (quality 12/12, permission 8/8, injection 6/6, canary 4/4) | 9 s |
| `pnpm verify` | 0 (1,046 files passed, 18 skipped; 35,772 tests passed, 33 skipped) | 995.3 s |

No server was started.
