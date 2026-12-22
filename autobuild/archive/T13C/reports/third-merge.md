# T13C third closing merge of main (TINB3)

Branch `claude/final-build-t13c`, 18 December 2026. Merge commit `40f2d6fc` ("Merge origin/main
into claude/final-build-t13c (third closing merge, TINB3)"); main at `a9432d0e` (PR #68, TINB3).
Previous merge base `1159e0a3`. Not pushed.

## What TINB3 changed in the AI adapter and `ai.ask`

`git log 1159e0a3..origin/main -- packages/server/src/adapters/model.ts packages/server/src/procedures/ai.ts`:

| Commit | File | Change |
| --- | --- | --- |
| 6725c451 (TINB3S02) | model.ts, procedures/ai.ts | `runModelSteps`: one AI SDK `generateText` with tools that carry their own `execute`, `stopWhen: stepCountIs(maxSteps)`, the last step `toolChoice: 'none'` with `LAST_STEP_NOTE`; `modelHooks.languageModel` test seam; a stand-in on `MockLanguageModelV4`. `countDaily`/`DEFAULT_DAILY_REQUESTS` moved unchanged to `ai-limit.ts`, re-exported from `procedures/ai.ts`. |
| 57cd2849 (TINB3S09) | model.ts | `stepsModelReady()`: no turn without a real model, so the stand-in's text never reaches a customer. |
| d38d4c63, 0c6ff32f (merges of main) | model.ts | `runModelSteps` shares `askModel`'s bounds: `CallBounds`/`callSignal`, `outputCap` (1,024 default, 16,000 cap), `maxRetries`; `anthropicModel(key)` helper. |

Its caller: `packages/server/src/inbox/ai/model.ts` (`inboxModelTurn`, the reply job's turn),
readiness in `packages/server/src/inbox/ai/reply/job.ts`.

## How it was combined

- `askModel` stays one function: T13C's `askModel`/`askText`/`runTurn`/`sdkTurn` with both routes,
  refusal fallback, provider-failure mapping and declined structured turns, unchanged. TINB3's
  steps section (`runModelSteps`, `stepsModelReady`, `modelHooks`, `LAST_STEP_NOTE`, stand-in)
  follows it. Imports are the union of both sides.
- `runModelSteps` uses T13C's `outputCap(asked, fallback)` with `UNTASKED_SETTINGS.maxOutputTokens`
  (1,024, main's default) and T13C's `callSignal`, its `timeoutMs` turned into a `deadline`.
  TINB3's tests of the bounds (1024 / 16,000 / 77; timeout and `maxRetries: 0`) pass unchanged.
- `anthropicModel(key, modelId = AI_MODEL)` serves `anthropicTurn` and the steps.
- `procedures/ai.ts`: `countDaily`/`DEFAULT_DAILY_REQUESTS` from `ai-limit.ts` (re-exported),
  T13C's `routeOf` and `countModelUsage` kept.
- Shared files: `docs/BUILD_REPORT.md` and `docs/DECISIONS.md` keep TINB3's section then T13C's;
  `autobuild/kpi.json` keeps main's K1/K2 readings (T13C's KX1/KX2 were not in conflict);
  `packages/config/src/features.ts` and the contract test's list: `inbox.ai.reply` then
  `ai.route_eu`. No frozen file changed (`frozen.mjs` ok), so no `contract:record`.
- Findings line regenerated (`findings.mjs --report --write`: unchanged).

## Route addition (a model caller without the tenant's route)

TINB3's `runModelSteps` sent a tenant's inbox conversation and business facts to the default
route (Anthropic) whatever its features: an `ai.route_eu` tenant's customer data would have left
the EU. Added in the merge commit:

- `ModelStepsInput.route`; on `eu` the model is `bedrockModel('primary')`: `bedrockTurn` was split
  into `euSettings()` (every AI_BEDROCK_* setting and the EU checks), `bedrockModel()` (explicit
  region, endpoint, empty API key and credentials; no AWS_* read) and the turn, so both callers
  share one Bedrock path. A missing or non-EU setting is `ModelUnavailableError('route')`; the
  default route's key is never used. Offline, the stand-in answers as before.
- `stepsModelReady(route = 'default')`: on `eu` true only with valid eu settings.
- `inboxModelTurn` reads `routeOf(runtime.features)` from the same runtime row as its limit and
  passes it; the reply job checks `stepsModelReady(routeOf(features))` from the runtime row it
  already reads for `active`, so an unconfigured eu tenant gets no turn.
- Test: `packages/server/test/inbox/ai/route.test.ts` (9 cases: Bedrock URL and SigV4 with
  AI_BEDROCK_* only, refusal without eu settings and no request, readiness per route, the offline
  stand-in, `inboxModelTurn` for an eu / unconfigured eu / default tenant, the reply job for an eu
  tenant without and with the eu route). With the route removed from `inbox/ai/model.ts` and
  `job.ts`, the four inbox-level cases fail (the turn reached api.anthropic.com).

Kept as TINB3 built it (for the chain session): `runModelSteps` has no refusal fallback, no
provider-failure mapping and no task settings; the inbox's `task` is still not passed
(`AI_TASKS` is only `chat`).

## Commands

| Command | Exit | Time | Result |
| --- | --- | --- | --- |
| `pnpm install` | 0 | 1.4 s | lockfile from main |
| `node tools/checks/findings.mjs --report --write` | 0 | <1 s | unchanged |
| `node tools/checks/frozen.mjs` | 0 | <2 s | 52 files match; no record needed |
| suite totals (`tools/accept/run.mjs` `totalSeconds`) | – | – | core 11,700 s (≤ 12,600), all 16,060 s (≤ 16,200) |
| `pnpm db:setup`, `pnpm db:migrate` | 0 | – | 3620, 3621 applied |
| `pnpm check` | 1, then 0 | 57.0 s, 56.1 s | first run: PostgreSQL had stopped with the session (deploy-build could not connect); restarted, ok |
| `pnpm test` ai, ai-eval, knowledge, inbox, ai-evals, api-contract, tools/kpi (+ inbox-ai procedures, inbox isolation, config tests) | 0 | 126.0 s | 135 files, 2,648 tests |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 1.5 s | ok |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | 0.03 s | ok |
| `pnpm check:selftest` | 0 | 23.2 s | 177 fixtures of 32 checks |
| `pnpm kpi:ai --gate` | 0 | 20.4 s | KX1 18 of 18, KX2 12 of 12 |
| `pnpm kpi:k1 --gate` | 0 | 170.3 s; re-run 172.2 s | 0 leaks, 1,914 cases |
| `pnpm kpi:k2 --gate` | 0 | 64.4 s | 12,945 of 12,945 |
| `pnpm verify` | 0 | 1,216.0 s | 1,139 files passed (20 skipped), 37,525 tests; over 1,000 s: the known 4-CPU machine-size issue |
| `pnpm test:e2e` | 0 | 2,037.9 s | 184 passed |

No test flaked. No repair commit was needed after the merge.

Open for the chain session: `kpi:k1` takes about 171 s on this container, just over the 170 s of
the extras `S097:kpi:k1` and `S099:kpi:k1` (set by T13C from a 109.3 s reading; K1 grew from
1,878 to 1,914 cases with TINB3); not raised in a merge. The core `kpi:k1` limit is 240 s.

## Acceptance time budget after the merge (chain session follow-up)

The open point above is closed within autobuild/CHAIN.md, "Room in the acceptance time budget"
(no suite dropped, no cap raised, no `minPassed` changed, every lowered timeout at least 1.5 x its
measured wall time). Measured on this 4-CPU container, one command at a time, no other load:

| Command | Run 1 | Run 2 | Larger | 1.5 x larger |
| --- | --- | --- | --- | --- |
| `pnpm kpi:k1 --gate` | 164.0 s (0 leaks, 1,914 cases) | 175.4 s (0 leaks, 1,914 cases) | 175.4 s | 263.1 s |
| `pnpm kpi:k6` (its suite command) | 143.2 s (target met) | 143.6 s (target met) | 143.6 s | 215.4 s |

| Suite | origin/main | Before | After |
| --- | --- | --- | --- |
| `S097:kpi:k1` (extras) | 300 s | 170 s | 270 s |
| `S099:kpi:k1` (extras) | 300 s | 170 s | 270 s |
| `kpi:k6` | 520 s | 520 s | 460 s |

The two extras need +200 s; 140 s were free (all 16,060 s of 16,200), the other 60 s come from
`kpi:k6`. Totals: core 11,640 s (≤ 12,600), all 16,200 s (≤ 16,200).
`node autobuild/archive/T13C/checks/t13c-suites.mjs`: ok. The KPI rows the measuring runs wrote to
`docs/KPI_LOG.md` and `autobuild/kpi.json` were reverted. The core `kpi:k1` suite (240 s, main's
value, unchanged by T13C) is below 1.5 x 175.4 s too; it is left as main has it for the chain
session, since T13C did not change it.

## Sixth merge (T20A, PR #73)

What T20A (client portal) changed in the conflicted code files, and how it was combined:

- `packages/server/src/app.ts`: T20A moved the request-id, security-header, settings-refusal,
  origin and body-limit middleware into `middleware/common.ts` (shared with the new portal app,
  `portal/app.ts`). Main's `settingsRefusalStage()` is taken; it calls `settingsRefusal()` of
  `domain.ts`, which still ends with T13C's `ai-task-overrides-invalid`, so the start-up refusal
  for a malformed `AI_TASK_OVERRIDES` stays (client API and portal API alike). The comment names
  `AI_TASK_OVERRIDES` again.
- `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` (list and
  title), `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`: main's
  `portal`, then `ai.route_eu` (exclusions joined `key !== 'portal' && key !== 'ai.route_eu'`).
- Shared documents (`docs/ARCHITECTURE.md`, `BUILD_REPORT.md`, `DECISIONS.md`, `HOWTO.md`,
  `HUMAN_TODO.md`, `KPI_LOG.md`, `RUNBOOK.md`, `autobuild/FABLE_OWED.md`): main's appended lines
  first, then T13C's; in `HUMAN_TODO.md` T13C's loose lines got their own heading so they do not
  read as part of main's new "Portals" section.
- `tools/accept/suites.json`: main's `portal:signin` and `portal:containment`, then `kpi:ai`.
  Totals core 11,580 s (≤ 12,600), all 16,140 s (≤ 16,200); nothing lowered.
- `autobuild/kpi.json`: main's readings (the auto-merge had kept T13C's older K2 detail) plus KX1
  and KX2.

Route addition: none. T20A adds no caller of `askModel`, `askText` or `runModelSteps`.

Commands (this 4-CPU container; by the chain session's change of plan `pnpm verify` and
`pnpm test:e2e` were not run here, chain B's clean-copy gate runs both):

| Command | Exit | Time | Result |
| --- | --- | --- | --- |
| `pnpm install` | 0 | 1.4 s | lockfile from main |
| `pnpm db:setup`, `pnpm db:migrate` | 0 | – | tenant/2000_portal_identities.sql applied |
| `node tools/checks/findings.mjs --report --write` | 0 | <1 s | unchanged |
| `pnpm check` | 0 | 50 s | public-api ok (no `api:openapi` needed), frozen ok (no `contract:record` needed), ai-tasks ok |
| `pnpm lint` | 0 | 2 s | warnings only |
| `pnpm typecheck` | 0 | 34 s | 33 tasks |
| `pnpm test` ai, ai-eval, inbox/ai, knowledge, api-contract, billing, portal, tenant-domain, custom-domains-safety, config/test/server | 0 | 66 s | 65 files, 1,208 tests |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 1 s | 52 files |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | <1 s | ok |
| `pnpm check:selftest` | 0 | 20 s | 195 fixtures of 34 checks |
| `pnpm kpi:ai --gate` | 0 | 18 s | KX1 18 of 18, KX2 12 of 12 (log rows of the run reverted) |

No test flaked; no code repair was needed.
