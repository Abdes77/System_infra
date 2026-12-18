# T13C second closing merge: independent review of c8a33b30 and 93aab4e9

Reviewer: an independent Claude that did not see the work. Branch `claude/final-build-t13c`,
reviewed on 18 December 2026. Scope: `git show c8a33b30`, `git show 93aab4e9` (the repairs after
the merge 4800978d of main into T13C), against the data-location rule of `ai.route_eu`: a tenant
with that feature is served only on the eu route (Amazon Bedrock, EU region), never silently on
the default route (design part 13, 2.18; `packages/config/src/features.ts`: "AI requests of this
workspace are processed in the EU").

## Findings

| # | Severity | Finding | Outcome |
|---|----------|---------|---------|
| 1 | High | TKNW's extraction call (`knowledge.extract`, `packages/server/src/knowledge/extract.ts` → `askForFacts` → `askModel`) named no `route`, so `runTurn` took `'default'`: a tenant with `ai.route_eu` had the text of its website pages sent to Anthropic's default route. The merge's own DECISIONS line said the turn runs "on the default route". | Repaired (see Changes) with tests; checked to fail without the repair. |
| 2 | Low | `routeOf(undefined)` now returns `'default'` (c8a33b30): a missing feature list is read as "not granted" rather than refused, which is fail-open for a data-location rule. Not reachable from server code: `TenantContext.features` is a required `readonly string[]`; the request path (`middleware/rpc.ts`) sets `[]` and then `runtime.features`; `platform_api.tenant_runtime` coalesces the list to `'[]'`; `ai.ask` is the only caller of `runAsk`. Only TKNW's test (`runAsk({} as never, …)`) passes no list. | Kept; recorded. Restoring the throw would mean editing TKNW's test input to `{ features: [] }`. |
| 3 | Info | A fallback ask that ends at the shared deadline throws the SDK's abort error, not `ModelUnavailableError`, so the declined first ask's tokens are not carried on the error (`runTurn` carries them only for `ModelUnavailableError`). No effect today: `ai.ask` passes no `timeoutMs`, and `knowledge.extract` counts tokens only from a returned answer (TKNW's own rule). | Not changed. |
| 4 | Info | `AbortSignal.timeout(timeoutMs)` is now built in `runTurn`, so the stand-in also throws on an invalid `timeoutMs` (negative, NaN); main built it only for a live call. The one caller passes 12,000. | Not changed. |

## What was checked and holds

- Every live model caller: `procedures/ai.ts` `runAsk` (route `routeOf(ctx.features)`), and
  `knowledge/extract.ts` (finding 1, now `routeOf(state.features)`). No other server, job, outbox,
  staff or admin path calls `askModel`/`askText` (`packages`, `apps`); `@erp/ai-evals` binds
  `askModel` for evaluation runs on synthetic conversations, no tenant data.
- `routeOf`: `features?.includes('ai.route_eu') === true` gives `eu` only for a list that holds the
  key; an EU tenant always arrives with its list (finding 2).
- 93aab4e9, one deadline per turn: `runTurn` builds `AbortSignal.timeout(timeoutMs)` once and
  `callSignal` combines it with `abortSignal` and `signal` (`AbortSignal.any`) on both asks, so the
  refusal fallback runs in what is left of the 12 s, inside `CALL_LIMIT_MS` (14 s) and the 20 s job
  run. The new test (200 ms of 300, checked 150 ms later) is ordered by timer expiry, not flaky.
- `toolChoice` only on a turn with tools, never on `askText`; `maxRetries` passed only when given
  (with 0, a 429/5xx `APICallError` still maps to `ModelUnavailableError('provider')`); the output
  limit is floored at 1 and capped at 16,000, the cap also bounding an `AI_TASK_OVERRIDES` limit
  (no limit raised). Both routes take these through the one `sdkTurn`; the eu route's EU-only
  region, model, ARN, profile, endpoint and explicit credentials are unchanged.
- c8a33b30 `usageOf`: `outputTokens ?? max(0, totalTokens − inputTokens)` only fills a missing
  output figure; with both reported (Anthropic, Bedrock) nothing changes, and `tokens` stays
  `input + output`, never below a reported total.

## Changes

- `packages/server/src/knowledge/model.ts`: `ExtractionInput.route?: AiRoute`, passed into the
  turn when given.
- `packages/server/src/knowledge/extract.ts`: the call gets `route: routeOf(state.features)` from
  the runtime state the job already reads (30 s cache, as the request path). An eu extraction
  without the eu settings is refused (`ModelUnavailableError('route')`) and retried by the queue,
  never moved to the default route.
- Tests added: `packages/server/test/knowledge/extract.test.ts` (an `ai.route_eu` tenant's pages
  are all asked on `eu`, another tenant's on `default`; `runtimeWith` takes extra feature keys) and
  `packages/server/test/knowledge/model.test.ts` (an eu extraction input never reaches
  `generateText` with only the Anthropic key set). No test removed or loosened.
- `docs/DECISIONS.md`: two lines under the T13C second closing merge.

## Commands

All on this container, after the repair:

- `pnpm check`: exit 0.
- `pnpm test packages/server/test/ai packages/server/test/knowledge packages/server/test/ai-eval`:
  exit 0, 15 files, 299 tests.
- `pnpm kpi:ai --gate`: exit 0, KX1 18 of 18, KX2 12 of 12.
- `pnpm verify`: exit 0 in 975 s.
- Without the change to `extract.ts`, the new extraction case fails (`expected undefined to be
  'eu'`).
