# TIMPAS04 · The call

Needs from TIMPK: `proposePlan({ tables: { table, profiles }[], targets, dictionary, hints? }) → { plan, open }` (TIMPKS09D), here since
the merge before TIMPAS03.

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

- packages/server/src/intake/ai-map.ts, ai-map-open.ts; packages/server/test/intake/ai-map.test.ts, ai-map-open.test.ts (all new); docs/DECISIONS.md

## Do not change

- `packages/intake/**` (track TIMPK's; never a stand-in for it either), `packages/server/src/adapters/model.ts`,
  `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- **Do not open packages/intake/test/fixtures/held-out/** or **fixtures/fresh/**, nor print a cell, header, id or miss of them.
- `packages/server/src/ai/**`; ai-map-request.ts, ai-map-answer.ts and their tests, unless a fault shows: then the smallest repair with a test, under `Deviations`.

## Interfaces

**First command:** `grep -q proposePlan packages/intake/src/index.ts`. If it fails, the merge is missing: report `STATUS: BLOCKED` with "TIMPK is not merged" and stop. Never write a stand-in for the package and merge nothing yourself.

```ts
export async function proposeWithModel(input: {
  tenantId: string; userId: string; tables: MapTable[]; targets: TargetType[]; hints?: ProposeHints; dictionary: Dictionary;
  samples: MapSamples; route?: AiRoute; signal?: AbortSignal; timeLimitMs?: number; counters?: UsageCounters;
  /** `stillToAsk` as it was stored, unchecked. Absent (undefined): nothing asked yet. Present and empty: done. `open` and `source` are derived when absent. */
  goOn?: { plan: IntakePlan; stillToAsk?: unknown; open?: OpenItem[]; source?: 'rules' | 'rules+ai' };
}): Promise<{ plan: IntakePlan; open: OpenItem[]; source: 'rules' | 'rules+ai'; usage: ModelUsage; stillToAsk: ToAsk[]; taken: Taken[]; dropped: (Dropped | Unfinished)[] }>;
export type Unfinished = { table: string; column: null; code: 'not_finished' | 'not_asked' };
// ai-map-open.ts, both pure
export function openOf(input: { tables: readonly MapTable[]; targets: readonly TargetType[]; plan: IntakePlan; dictionary: Dictionary; done?: ToAsk['done'] }): OpenItem[];
export function readToAsk(stored: unknown, tables: readonly MapTable[]): ToAsk[];
```

`ai-map.ts` also re-exports `buildMapRequest`, `mergeProposal` and `ToAsk`. More than the spec has, each a decision: `ToAsk` instead of a table's name, `goOn.open`, `goOn.source`, `dictionary`,
`counters` (the request's own, so usage is written once), `taken` (a screen must be able to show what the AI decided) and `dropped`.

**The contract for the caller** (the core's `plan.propose`, TIMPS1S08), in the file's header and the report:
1. The first call goes without `goOn`, and the rules run here; or, when the caller ran the rules or a profile itself, with `goOn: { plan }`. After a profile it should add the profile's `open` (`[]` if none), see the date questions below.
   **Every further call passes `goOn: { plan, stillToAsk }` as stored, and needs nothing else.** The caller looks only at whether the list is empty; then it is done.
2. **Tables and profiles are passed whole**, all rows, all examples and formats, at every `samples` value. This function alone withholds; a caller that strips them loses choices, references, ids and number signs. At the setting `off` the caller does not call.
3. **What was asked and failed counts as asked**: it is not in `stillToAsk` (it would repeat for ever) but in `dropped`, with a code, so that the person can be told which tables the AI did not finish. `dropped` and `taken` are those of this one call.

**What is open, read off a plan** (`openOf`, when `goOn.open` is absent; in the order of TIMPK's rule O9, as `openColumns` of propose.ts has it; tried on the 40 open tables, alone and three a file: equal every time)
- `type_unknown`: every table that no plan object names, one without data too, and the second table of a repeated name.
- A column with data that no field, `sourceId` or currency of its object reads: `reference_unresolved` when `matchHeaders` gives it, for whatever reason, a reference field nothing fills, else `column_unmatched`.
  A plan means the first column of a repeated name, so a later one is `column_unmatched`. One that only another table's reference reads is still unmatched. The rules' own new fields are not in `open`; `askableColumns` finds them.
- `date_order`: a field, **a new one too**, with a `date` or `dateTime` transform whose profile has two or more `dateAlternatives` and whose format is the first of them, for so the rules write it; not when `done.dates` names it. Any other format was chosen by somebody.
- What a plan cannot show, each a line in the header: a first alternative that a person or profile confirmed, a new field a person kept as the rules made it, a column left out on purpose. These may be asked; what changes is in `taken`.

**What travels in `stillToAsk`** beside `{ table, from, type? }`: `done` on its first entry. `ai`: an item was taken in some call. `dates`: date questions the model answered with the pattern that stood, as table
name and column positions, at most 500. No header and no cell. An empty list carries nothing, and nothing follows it.
**It comes back from a store, so `readToAsk` checks it** (zod, entry by entry): a table of the file, not named twice, name up to 200 characters; `from` a whole number from 0 to its last column. An entry that does not fit is left out, a `done` that does not fit alone; unknown members fall away.
What is no list, `null` too, is an empty one: done, never "nothing asked yet".

**Order.** The clock starts on entry and `timeLimitMs` covers everything, the rules too: 20,000 when absent, not a positive number or larger (a hosted function ends after 30 s, and the rules took 0.4 to 3.8 s for 500 columns).
1. Without `goOn`: `proposePlan`; with it the rules do not run and its plan stands wherever the turn fails. Entries of `goOn.open` for tables or columns that are not in the file are left out.
2. `readToAsk`, `openOf`, `buildMapRequest` (all pure). `asked` empty: the plan, `stillToAsk` empty, nothing counted.
3. Less than `MIN_TURN_MS` (5,000) left. Without `goOn`: no turn, `stillToAsk` full, and the next call skips the rules. With `goOn`: the turn is made with what is left, so a caller that repeats always ends.
4. The tenant's state is read by `tenantId` with the server's `runtimeReader`, never taken from the caller. Without `intake.ai`, or when `stageRefusal({ effect: 'spend' }, billing.stage)` (middleware/stage.ts) refuses, stop. The route is `eu` when `routeOf(features)`
   says so, **whatever the caller passes**.
5. `intakeAiHooks.ready(route, 'intake.map')`, by default `textModelReady`: false without a model setting, so the stand-in never answers a customer.
6. `quotaRefusal(…, 'ai.tokens_month')`, then `countDaily` last, so a refused call uses up no allowance. Count `ai_requests` 1 a turn.
7. **One `askModel` call**: task `intake.map`, `tools: {}`, no `toolChoice`, `output: mapAnswerSchema`, `maxRetries: 0`, `timeoutMs`, `abortSignal`.
8. `readMapAnswer`, `mergeProposal` (an open type stays open until TIMPAS03B puts its function between the two; nobody calls `proposeWithModel` before TIMPS1); `source` is `rules+ai` once an item was taken now, else `goOn.source`, else by `done.ai`, else `rules`.

**How each ending is answered**

| Ending | Plan | `stillToAsk` | added to `dropped` |
| --- | --- | --- | --- |
| merged | the merged one | the request's `next` | nothing |
| timeout, aborted signal, refusal, cut off, answer outside the schema or without output | the plan before the turn | `next`, for what was asked counts as asked | `not_finished` for each table asked |
| stopped in 4 to 6; `ModelUnavailableError`; a refused request (any other 4xx) | the plan before the turn | empty | `not_asked` for each table with something to ask |
| anything unexpected in 2 to 8: a reader, the quota, the allowance, a malformed `AI_TASK_OVERRIDES` (`textModelReady` throws then) or the merge throws | the plan before the turn | empty | the same |

A table whose type was asked and not settled leaves `stillToAsk`, also its later columns; if it had such, it is `not_finished`. One entry a table. The catch-all is one `try` around 2 to 8. The stand-in ignores time limits, so the call has a bound of its own beside `timeoutMs` (the pattern `bounded`); a late answer is thrown away and its rejection caught.

**Retries.** `maxRetries: 0` turns the SDK's retries off without a change to the adapter. **One thing a caller cannot turn off:** when `AI_FALLBACK_MODEL` (on `eu` `AI_BEDROCK_FALLBACK_MODEL`) is set and the model declines, the adapter asks the fallback model once. It stays one turn to us, inside the same `timeoutMs`. Say so in the file's header and the report.

**Usage** as `chat`: `countModelUsage(counters, 'intake.map', turn)`, also from `ModelUnavailableError` and from `NoObjectGeneratedError` (import it from `ai`; its `usage` is the SDK's form: `inputTokens`,
`outputTokens`, `inputTokenDetails`). Three endings carry no usage, or only half of it, and are counted by estimate (characters of the request divided by 4 as input):
- a timeout or an aborted signal: the input estimate;
- `NoOutputGeneratedError` (all output went into thinking; the adapter throws it without usage): the input estimate **and the task's output limit** as output;
- a refusal whose fallback then fails with a misfit: the adapter adds the first ask's usage only to `ModelUnavailableError`, so when the route has a fallback model and the error's `response.modelId` is that model, add the input estimate once more for the first ask.
Without `counters` of the caller, write your own with `writeUsage` and add them with `noteLocalUsage`. A failed write changes no answer.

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
- `ai-map.test.ts` passes with at least 57 tests, titles starting `falls back:` (18), `asks:` (9), `goes on:` (14), `usage:` (10), `live:` (6); `ai-map-open.test.ts` with at least 14, `open:` (8), `entries:` (6)
- `open:` for each of the 40 open fixture tables and for a file of two with a reference, with and without `allowNewFields`: `openOf` of the rules' plan equals the rules' `open`, and every new field of the rules is askable (a difference is named under `Interface:` with its cause); a column a person mapped,
  a date turned to the second alternative, `done.dates`. `entries:` each way not to fit, and that none throws
- `falls back:` each row of the table with its `dropped`, and one by one: nothing to ask, feature off, billing stage, not ready, no credit, allowance spent, route not set, provider down, a 400, refusal, cut off, no output, misfit, over its time (with an `ask` that never ends), signal aborted, a throwing state reader, quota read
  and `countDaily`, malformed `AI_TASK_OVERRIDES`; and slow rules: no turn, `stillToAsk` full, the next call asks
- `goes on:` **with only `{ plan, stillToAsk }`, sent through JSON**: a file of three calls ends as when `open` and `source` are passed too; `[]`, `null` and nonsense: no turn, nothing counted; between two calls a person maps a column, renames a new field, takes a table out: none is asked or changed; a table of 100 askable columns, each asked once; a failed second turn keeps the first one's result and `source`; the first call with `goOn: { plan }` ends as without `goOn`; a table whose type stays open leaves the list; a plan with a field that is hidden by now: good items are still taken, its key is not in the request
- `asks:` one turn at most (counted with `setModelTurnListenerForTests`); a tenant with `ai.route_eu` stays on `eu` when the caller says `default`; another tenant's feature or credit has no effect; `samples: 'none'` puts no value of any row into the request that was sent, on the first and on a later call; a file with only unaskable names uses no allowance
- `usage:` each of the three estimates, the counters written once, a failed write
- `live:` with a stubbed `fetch`: one HTTP request on a 529 and on a 429, the schema in `output_config.format`, no tool, the time limit reaches the request, usage of a misfit answer counted; two requests only with a fallback model set
- the report has `Retries:`, `Interface:` (the contract above as built), `For TIMPS1:` (how its port maps to it) and `Plan changes needed:` with this line, word for word (kind `integrate`: the run stops here for it), and any later brief that no longer fits: `- before TIMPAS03B: merge origin/claude/final-build-timpk (TIMPKS09E, without its run files) if it is pushed, then node autobuild/ab.mjs next; if not, next all the same: TIMPAS03B has its fallback.`

## Out of scope

- Settling a table's type (TIMPAS03B). A procedure, saving the plan, the customer's setting (TIMPS1). Running the evaluation (TIMPAS06).
