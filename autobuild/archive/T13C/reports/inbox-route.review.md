# Independent review: the inbox AI turn on the tenant's route (merge commit 40f2d6fc)

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).
Scope: the data-location change made inside the third closing merge of main into T13C
(`git diff 40f2d6fc^1 40f2d6fc -- packages/server/src packages/server/test/inbox`, compared with
`40f2d6fc^2`): `ModelStepsInput.route`, `euSettings()`/`bedrockModel()`, `stepsModelReady(route)`,
`inboxModelTurn`'s `routeOf(runtime.features)`, the reply job's readiness check, and
`packages/server/test/inbox/ai/route.test.ts`.

Rule checked: a tenant with `ai.route_eu` has its data processed only on the eu route (Amazon
Bedrock, EU region, explicit AI_BEDROCK_* credentials, never AWS_*, never ANTHROPIC_API_KEY), and is
refused rather than moved to the default route when the eu route is not configured.

Verdict: **the merge's design is right. Two defects were found and fixed (one medium, one low).**
Each fix has a test that fails without it.

## Findings

| # | Severity | Finding | Status |
| --- | --- | --- | --- |
| 1 | Medium | The reply job checked readiness on the route of the runtime row it reads now (`platformApi().tenant_runtime`), but `inboxModelTurn` read the route again from the runtime reader's 30 s cache. For up to 30 s after `ai.route_eu` was granted, a turn the job had checked as eu-ready ran on the cached default route: with both routes configured the customer conversation and business facts went to api.anthropic.com; with only the eu route configured the default route had no key, so `runModelSteps` answered with the stand-in and its text reached the customer (breaks TINB3S09 too). | Fixed |
| 2 | Low | `runModelSteps` on the default route fell back to the stand-in whenever `ANTHROPIC_API_KEY` was unset, even in live mode (eu settings set). `askModel` refuses that case with `route`. It is the route by which finding 1 delivered stand-in text, and any future caller that skips `stepsModelReady` would do the same. | Fixed |
| 3 | Info | Grants and revokes of `ai.route_eu` take up to 30 s to reach `ai.ask` and the knowledge extraction (runtime reader cache, keyed by tenant). This is the platform's accepted behaviour, as the extraction-route review recorded. After fix 1 the reply job reads its route uncached. | Not changed |
| 4 | Info | `stepsModelReady('eu')` checks the settings but not that `@ai-sdk/amazon-bedrock` loads. If the package were missing, the turn would throw `route` before any request. The job then retries, and on the last attempt the turn is `failed` and handed over to a person. The customer gets no text and no data leaves. The package is installed (`catalog:`). | Not changed |

## 1. The route comes from the right tenant

- `runReply` reads `activeRuntime(ctx.tenantId)`, the job's tenant, uncached. Before the fix, `inboxModelTurn` read `inboxModelHooks.runtime.get(input.tenantId)`. `decideTurn` gets `ctx.tenantId`, so the tenant was right. `runtimeReader()` caches in a `ttlCache` keyed by tenant id, so no other tenant's features can be served. The defect was the staleness of finding 1, not the tenant.
- Fix: `const route = routeOf(runtime.features)` serves both `stepsModelReady(route)` and `decideTurn(…, route)` → `inboxModelTurn({ …, route })`. `InboxModelTurnInput.route` is optional. When it is absent (direct callers and tests), `routeOf` of the runtime reader's features is used as before. The daily limit is still read from the runtime reader.

## 2. Every path of `runModelSteps` on eu uses the EU model

- `stepsModel(route)` picks one `LanguageModel` before `generateText`. The SDK uses that one model for every step, every tool step, the last `toolChoice: 'none'` step (`prepareStep` changes only `toolChoice` and `instructions`) and every retry (`maxRetries` retries the same `doGenerate`). There is no refusal fallback in `runModelSteps`, so no second model.
- On eu in live mode the model is `bedrockModel('primary')`. It has an explicit region, `baseURL`, `apiKey: ''` and a `credentialProvider` from AI_BEDROCK_*. `euSettings()` checks every setting (region `eu-*`, no `global.`/`us.`/`apac.` profile, ARN region) before any request, and a missing or non-EU setting throws `route`. No path reaches `anthropicModel`.
- New test: a 500 that the SDK retries, then a `handoff_to_human` tool step, then the last no-tool step. It checks that all three requests go to `bedrock-runtime.eu-central-1…/invoke`, are signed with `AKIDTESTEU`, that the last one carries `LAST_STEP_NOTE`, and that `AWS_*` is planted wrong. This test adds coverage only; it also passes without the fixes.

## 3. Readiness and refusal leak nothing, and the stand-in never reaches a customer

- `stepsModelReady('eu')` is `euConfigured()`, which calls `euSettings()` in a try. It makes no request and returns only a boolean. The refusal message names a setting only (`AI_BEDROCK_REGION is not set`), never a value, key or tenant data. It goes to the job queue (scrubbed), never to a customer. `giveUp` hands the conversation to a person, and the customer notice is the catalog text.
- The stand-in path: before the fixes, finding 1 sent stand-in text to a customer, as described there. After the fixes, readiness and the turn share one route. A live default turn without a key is `route`, and the stand-in answers only when no AI setting is set, which is also when `stepsModelReady` is false for both routes, so the job makes no turn.

## 4. TINB3's behaviour for default-route tenants

- No AI setting: stand-in, as before. `ANTHROPIC_API_KEY` with `AI_MODEL`: Anthropic `AI_MODEL`, as before. The bounds (`outputCap` default 1,024, cap 16,000, `callSignal`, `timeoutMs` → `deadline`, `maxRetries`) are as TINB3 tested them. The only change from fix 2 is a configuration TINB3 never had: eu settings without an Anthropic key, on a default-route turn.
- `git diff 40f2d6fc^2 40f2d6fc -- packages/server/test/inbox` adds `route.test.ts` only. No TINB3 test was removed or loosened. `test/inbox/ai/model.test.ts`, `reply.test.ts`, `injection.test.ts`, `takeover.test.ts` and the rest are byte-identical to main and pass.

## 5. Other model callers in packages/server/src

`grep -rn "askModel\|askText\|runModelSteps\|generateText\|inboxModelTurn\|streamText\|generateObject" packages/server/src`:
- `procedures/ai.ts` `runAsk`: `route: routeOf(ctx.features)`.
- `knowledge/extract.ts` → `knowledge/model.ts` `askForFacts` → `askModel`: `route: routeOf(state.features)`.
- `inbox/ai/model.ts` `inboxModelTurn` → `runModelSteps`: the route (after fix 1, from the job's row).
- `askText`: exported from `adapters/index.ts`, with no caller in `src`.
- `generateText` only inside `adapters/model.ts` (`sdkTurn`, `runModelSteps`). `createAnthropic` and Bedrock are built only there.

## 6. Tests

`packages/server/test/inbox/ai/route.test.ts` now has 12 cases, 3 of them new:
- `keeps every step on Bedrock: a retried call, a tool step and the last no-tool step`: coverage for point 2.
- `a default-route turn with only the eu route configured is refused, never the stand-in`: fails without fix 2 (it returned the stand-in's `We come on Monday.`).
- `runs the turn on the route of the row it checked, not on a stale cached one`: the tenant is granted `ai.route_eu` in the database, and the runtime reader hook returns the features from before the grant. Fails without fix 1 (the request went to api.anthropic.com).

The tests use no network (fetch is stubbed, AWS_* planted wrong) and no timers except the SDK's fixed retry delay (about 2 s, inside a 30 s timeout). Each job case makes its own tenant. With the fixes stashed, exactly the two fix tests fail, and the other 10 cases pass.

## Commands

| Command | Exit | Time |
| --- | --- | --- |
| `pnpm test packages/server/test/inbox/ai/route.test.ts` without the src fixes (stashed) | 1 (2 failed, 10 passed) | ~9 s |
| `pnpm test packages/server/test/inbox/ai/route.test.ts` | 0 (12 passed) | ~9 s |
| `pnpm test packages/server/test/inbox packages/server/test/ai packages/server/test/knowledge` | 0 (50 files, 872 tests) | 88 s |
| `pnpm check` | 0 | 55 s |
| `pnpm verify` | 0 | 1,131 s (1,139 files passed, 20 skipped; 37,528 tests) |
