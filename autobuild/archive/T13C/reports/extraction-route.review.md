# Independent review: knowledge extraction on the tenant's AI route (commit 9aba89af)

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).
Scope: `git show 9aba89af` only: `packages/server/src/knowledge/extract.ts`, `packages/server/src/knowledge/model.ts`, their tests and two docs/DECISIONS.md lines.

Verdict: **the code change is correct and is kept unchanged.** One test gap (medium) was closed with two new tests; one low finding is recorded and not changed.

## 1. The route comes from the right tenant

- `runKnowledgeExtract` reads `state = (extractHooks.runtime ?? sharedRuntime).get(ctx.tenantId)` and passes `routeOf(state.features)`. `ctx.tenantId` is the job's tenant, and `ctx.db` (used for the page and facts) is the same tenant's database. The state is a local of the run, so no state is shared between jobs.
- `runtimeReader()` (middleware/tenant-state.ts) caches in `ttlCache` keyed by `tenantId` (30 s). Another tenant's features cannot be served. `platform_api.tenant_runtime` coalesces features to `[]`, so `routeOf` always gets a list here.
- Info (pre-existing, same as the request path): a grant or revoke of `ai.route_eu` takes up to 30 s to reach extraction jobs.
- `extractionInput` copies `route` into the `AskModelInput` only when given. The job always gives it (`eu` or `default`).

## 2. Every caller of the model adapter

`git grep` for `askModel`, `askText`, `askForFacts`, `generateText`, `createAnthropic` and Bedrock, outside tests and docs:
- `packages/server/src/procedures/ai.ts` `runAsk`: `route: routeOf(ctx.features)` (already there before this commit).
- `packages/server/src/knowledge/extract.ts` → `askForFacts` → `askModel`: now with the route.
- `askText`: exported from `adapters/index.ts`, but no caller outside tests.
- `packages/ai-evals`: binds `askModel` as a `ModelPort` only in its tests and in the evaluation runner (fixtures, not tenant data). The bot side of an evaluation goes through `runAsk`, which has the route.
- `adapters/model.ts` is the only place that builds a provider (`createAnthropic`, Bedrock). `knowledge/crawl*.ts`, `retrieve.ts`, `items.ts`, `sources.ts` and `site.ts` call no model.

No path sends a tenant's data to the model without the tenant's route.

## 3. A refused eu extraction in the job queue

- In live mode, `askOnce` sends `route === 'eu'` only to `bedrockTurn`. `bedrockTurn` throws `ModelUnavailableError('route', 'model: the eu route is not configured (<setting> …)')` before any request. There is no path to `anthropicTurn`. The fallback ask uses the same route.
- The job writes usage in its `finally` and throws the error again (it is not `gone`). The queue (`@erp/jobs` run.ts) records it, then retries. On the last attempt the page is first marked `knowledge_extract_failed` and the refusal leaves that mark.
- The error message names only a setting (for example `AI_BEDROCK_REGION is not set`). It contains no page text, key or tenant data. The queue also scrubs and truncates job messages (`scrubMessage`, `MAX_MESSAGE`).
- With no live settings at all, the stand-in answers (`mock-eu`). No data leaves the process.
- **Low (kept):** each refused attempt counts one `ai_requests` against the daily allowance and in usage, and the queue retries this fixed configuration error until its last attempt. Every failed call of the job behaves this way (extract.ts step 4). Changing it would change billing, which is outside this review. Recorded in docs/DECISIONS.md.

## 4. The tests

- The commit's job test proves the route is passed: it failed when I removed the route (`expected undefined to be 'eu'`). The adapter test proves an eu `extractionInput` never reaches `generateText`.
- **Medium (test gap, fixed):**
  - The job test gave `ai.route_eu` through `runtimeWith`, which adds the key to *every* tenant it reads. It also ran the two tenants one after the other on different readers. So it could not catch a route read from the wrong tenant or cached across jobs.
  - No test ran the job itself through the real adapter for a refused eu call.
  - Two cases were added to `packages/server/test/knowledge/extract.test.ts`:
    1. *takes the route from each job's own tenant*: `ai.route_eu` is granted on the platform (`grantFeatures`) to one tenant only. Then eu, plain, eu pages are interleaved on one real `runtimeReader()` that caches both tenants. Every eu ask must be `eu` and every plain ask `default`. Checked to fail with a mutant that caches the route across jobs (`expected 'eu' to be 'default'`).
    2. *refuses an eu tenant's page when the eu route is not configured*: the real `askModel`, live (`ANTHROPIC_API_KEY` and `AI_MODEL` set, every `AI_BEDROCK_*` empty), with `generateText` a spy (`vi.mock('ai')`, no network). The attempt rejects with `ModelUnavailableError('route')`, the message holds no page text, and the page is kept. The last attempt rejects again, marks the page `knowledge_extract_failed`, stores no fact and writes `ai_requests` 1 per attempt. `generateText` is never called. Checked to fail without the repair: the default route reached `generateText`.
- Flakiness: the cases are sequential, run on fresh tenants, use no timers and stub env only inside the test (`vi.unstubAllEnvs` in `afterEach`). The knowledge and AI tests passed twice in a row (301 of 301 each run).
- Nothing was removed or loosened, and no limit was raised. The commit's DECISIONS lines are accurate.

## Commands

- `pnpm db:setup`: exit 0
- `pnpm test packages/server/test/knowledge/extract.test.ts`: exit 0 (15 of 15). With the repair removed: exit 1 (3 failed). With the cross-job route mutant: exit 1.
- `pnpm check`: exit 0
- `npx biome check packages/server/test/knowledge/extract.test.ts`: clean after format
- `npx tsc --noEmit -p packages/server`: exit 0
- `pnpm test packages/server/test/knowledge packages/server/test/ai`: exit 0 twice (15 files, 301 tests)
