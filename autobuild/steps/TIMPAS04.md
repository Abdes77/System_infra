# TIMPAS04 · The call

Needs from TIMPK: `proposePlan({ tables: { table, profiles }[], targets, dictionary, hints? }) → { plan, open }`, step TIMPKS09 (which brings
TIMPKS07 and TIMPKS08 with it). It was merged after TIMPAS05 (its report, `Plan changes needed:`).

## Outcome

`proposeWithModel` runs the rules, asks the model once for what is open, merges the answer and says what is still to ask. Whatever the
model or the credit does, the caller gets a valid plan and never an error for the AI's sake. (Q40.64, Q40.65)

## Read

- autobuild/SPEC.md Q40.64, Q40.65; docs/design/part-40-core.md 4.4 and 5.2; packages/intake/src/propose.ts
- packages/server/src/intake/ai-map-request.ts, ai-map-answer.ts
- packages/server/src/adapters/model.ts: `AskModelInput`, `runTurn`, `ModelUnavailableError`, `textModelReady`, `mockTurn`, `declinedStructured`
- packages/server/src/procedures/ai.ts (the order of counting), ai/usage.ts, ai/route.ts, usage.ts, ai-limit.ts, limits/quota.ts, middleware/tenant-state.ts
- `aiStepHooks` in workflows/ai-step.ts; `bounded` in knowledge/extract.ts; packages/server/test/ai/model.test.ts (live path with a stubbed `fetch`), test/ai/support.ts (`grant`)

## Owns

- packages/server/src/intake/ai-map.ts, packages/server/test/intake/ai-map.test.ts (new); docs/DECISIONS.md

## Do not change

- `packages/intake/**` (track TIMPK's; never a stand-in for it either), `packages/server/src/adapters/model.ts`,
  `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- `packages/server/src/ai/**`; ai-map-request.ts, ai-map-answer.ts and their tests, unless a fault shows: then the smallest repair with a test, under `Deviations`.

## Interfaces

**First command:** `grep -q proposePlan packages/intake/src/index.ts`. If it fails, the merge is missing: report `STATUS: BLOCKED` with "TIMPK is
not merged" and stop. Never write a stand-in for the package and merge nothing yourself.

```ts
export async function proposeWithModel(input: {
  tenantId: string; userId: string; tables: MapTable[]; targets: TargetType[]; hints?: ProposeHints; dictionary: Dictionary;
  samples: MapSamples; route?: AiRoute; signal?: AbortSignal; timeLimitMs?: number; counters?: UsageCounters;
  goOn?: { plan: IntakePlan; open: OpenItem[]; stillToAsk?: ToAsk[]; source?: 'rules' | 'rules+ai' };   // stillToAsk absent: nothing asked yet
}): Promise<{ plan: IntakePlan; open: OpenItem[]; source: 'rules' | 'rules+ai'; usage: ModelUsage; stillToAsk: ToAsk[]; taken: Taken[]; dropped: Dropped[] }>;
```

`ai-map.ts` also re-exports `buildMapRequest`, `mergeProposal` and `ToAsk`. More than the spec has, each a decision: `ToAsk` instead of a table's name, `goOn.open` (the date questions cannot be read off a plan), `goOn.source`, `dictionary`,
`counters` (the request's own, so usage is written once), `taken` (a screen must be able to show what the AI decided) and `dropped`.

**The contract for the caller** (the core's `plan.propose`, TIMPS1S08), in the file's header and the report:
1. The first call goes either without `goOn`, and the rules run here, or, when the caller ran the rules itself, with `goOn: { plan, open }` and no `stillToAsk`. Both end alike. Every further call passes `plan`, `open`, `stillToAsk` and `source` of the answer before.
2. **Tables and profiles are passed whole**, all rows, all examples and formats, at every `samples` value. This function does the withholding; a caller that strips them loses choices, references, ids and number signs.
3. **What was asked and failed counts as asked** and is not in `stillToAsk`. The caller saves the answer's `stillToAsk` as it is; keeping failed tables in it would repeat for ever.

**Order.** The clock starts on entry and `timeLimitMs` covers everything, the rules too: 20,000 when absent, not a positive number or larger (a hosted function ends after 30 s, and the rules may take 10 s).
1. Without `goOn`: `proposePlan`; with it the rules do not run and its plan stands wherever the turn fails. Entries of `goOn` for tables or columns that are not in the file are left out.
2. `buildMapRequest` (it is pure). `asked` empty: the plan, `stillToAsk` empty, nothing counted.
3. Less than `MIN_TURN_MS` (5,000) left. Without `goOn`: no turn, `stillToAsk` full, and the next call skips the rules. With `goOn`: the turn is made with what is left, so a caller that repeats always ends.
4. The tenant's state is read by `tenantId` with the server's `runtimeReader`, never taken from the caller. Without `intake.ai`, or when `stageRefusal({ effect: 'spend' }, billing.stage)` (middleware/stage.ts) refuses, stop. The route is `eu` when `routeOf(features)`
   says so, **whatever the caller passes**.
5. `intakeAiHooks.ready(route, 'intake.map')`, by default `textModelReady`: false without a model setting, so the stand-in never answers a customer.
6. `quotaRefusal(…, 'ai.tokens_month')`, then `countDaily` last, so a refused call uses up no allowance. Count `ai_requests` 1 a turn.
7. **One `askModel` call**: task `intake.map`, `tools: {}`, no `toolChoice`, `output: mapAnswerSchema`, `maxRetries: 0`, `timeoutMs`, `abortSignal`.
8. `readMapAnswer`, `mergeProposal`; `source` is `rules+ai` once an item was taken now, else `goOn.source`, else `rules`.

**How each ending is answered**

| Ending | Plan | `stillToAsk` |
| --- | --- | --- |
| merged | the merged one | the request's `next` |
| timeout, aborted signal, refusal, cut off, answer outside the schema or without output | the plan before the turn | `next`, for what was asked counts as asked |
| stopped in 4 to 6; `ModelUnavailableError`; a refused request (any other 4xx) | the plan before the turn | empty |
| anything unexpected in 2 to 8: a reader, the quota, the allowance, a malformed `AI_TASK_OVERRIDES` (`textModelReady` throws then) or the merge throws | the plan before the turn | empty |

A table whose type was asked and not settled leaves `stillToAsk`, also its later columns. The catch-all is one `try` around 2 to 8. The stand-in ignores time limits, so the call has a bound of its own beside `timeoutMs` (the pattern `bounded`); a late answer is
thrown away and its rejection caught.

**Retries.** `maxRetries: 0` turns the SDK's retries off without a change to the adapter. **One thing a caller cannot turn off:** when `AI_FALLBACK_MODEL` (on `eu` `AI_BEDROCK_FALLBACK_MODEL`) is set and the model declines, the adapter asks the fallback model
once. It stays one turn to us, inside the same `timeoutMs`. Say so in the file's header and the report.

**Usage** as `chat`: `countModelUsage(counters, 'intake.map', turn)`, also from `ModelUnavailableError` and from `NoObjectGeneratedError` (import it from `ai`; its `usage` is the SDK's form: `inputTokens`,
`outputTokens`, `inputTokenDetails`). Three endings carry no usage, or only half of it, and are counted by estimate (characters of the request divided by 4 as input):
- a timeout or an aborted signal: the input estimate;
- `NoOutputGeneratedError` (all output went into thinking; the adapter throws it without usage): the input estimate **and the task's output limit** as output;
- a refusal whose fallback then fails with a misfit: the adapter adds the first ask's usage only to `ModelUnavailableError`, so when the route has a fallback model and the error's `response.modelId` is that model, add the input estimate once more for the first ask.
Without `counters` of the caller, write your own with `writeUsage` and add them with
`noteLocalUsage`. A failed write changes no answer.

**Silence.** Never log or return an error of the SDK: an `APICallError` can quote the request. One log line at most, with the kind of failure from a closed list. No name, cell, answer or `why`.

**Where it runs.** In a request, outside any transaction, never in a job (the header says it; a test proves that nothing under `src/jobs` or `src/workflows` imports it). It opens no tenant database: rights and hidden fields are the caller's work, done in `targets`.
`userId` goes to nobody. Errors of the caller's own making (tables that do not pass `assertTable`) may throw.

## Working on this machine

- Run `pg_ctlcluster 16 main start` and then `pnpm db:setup` before any test or verify.
- **Speed.** Run independent narrow checks at the same time in one shell call (`a & b & wait`, each with its own log and exit
  code), as long as they do not share a database or port: typecheck, lint and one test file without a database go together.
  A new measuring script takes about a minute at most. This never means leaving out a check.
- Print this step's checks (never edit autobuild/plan.json); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS04').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass. It takes 20 to 25 minutes and the gate does not run it for this step:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas04-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas04-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile.
  Keep the log: the gate reads its last line. Only when that is `exit 0`, write `Verify: exit 0` on a line of its own in the report. A failing test of this
  track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under
  `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS04.md`. Decisions go at the very end of docs/DECISIONS.md under
  `## Final build, track TIMPA` (add the heading if it is missing), one line each, starting `- TIMPAS04:`.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks. The next
  builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `ai-map.test.ts` passes with at least 52 tests, titles starting `falls back:` (18), `asks:` (8), `goes on:` (10), `usage:` (10), `live:` (6)
- `falls back:` each row of the table, and one by one: nothing to ask, feature off, billing stage, not ready, no credit, allowance spent, route not set, provider down, a 400, refusal, cut off, no output, misfit, over its time (with an `ask` that never ends), signal aborted, a throwing state reader, quota read
  and `countDaily`, malformed `AI_TASK_OVERRIDES`; and slow rules: no turn, `stillToAsk` full, the next call asks
- `goes on:` a file of three calls; a table of 100 askable columns, each asked once; a failed second turn keeps the first one's result and `source`; the first call with a caller's own rules ends as without `goOn`; a table whose type stays open leaves the list; a plan with a field that is hidden by now: good items are still taken, its key is not in the request
- `asks:` one turn at most (counted with `setModelTurnListenerForTests`); a tenant with `ai.route_eu` stays on `eu` when the caller says `default`; another tenant's feature or credit has no effect; `samples: 'none'` puts no cell into the request that was sent; a file with only unaskable names uses no allowance
- `usage:` each of the three estimates, the counters written once, a failed write
- `live:` with a stubbed `fetch`: one HTTP request on a 529 and on a 429, the schema in `output_config.format`, no tool, the time limit reaches the request, usage of a misfit answer counted; two requests only with a fallback model set
- the report has `Retries:`, `Interface:` (the contract above as built) and `For TIMPS1:` (how its port maps to it)

## Out of scope

- A procedure, saving the plan, the customer's setting (TIMPS1). Running the evaluation (TIMPAS06).
