# TIMPAS04 · The call

## Outcome

`proposeWithModel` runs the rules or takes the caller's plan, asks the model once for what is open, settles types, merges the answer and says what is still to ask. Whatever the model or the credit does, the caller gets a valid plan and never an error for the AI's sake. (Q40.64, Q40.65)

## Read

- autobuild/SPEC.md Q40.64, Q40.65; packages/server/src/intake/ai-map-request.ts lines 53 to 107 and 297 to 372, ai-map-answer.ts, ai-map-types.ts (signatures, codes)
- packages/intake/src/propose.ts lines 735 to 810 (`openColumns`, `proposePlan`)
- packages/server/src/adapters/model.ts lines 97 to 150, 185 to 215, 486 to 600, 745 to 795, 1087 to 1125
- packages/server/src/procedures/ai.ts lines 190 to 275 (the order of counting); ai/usage.ts, ai/route.ts, middleware/stage.ts, middleware/tenant-state.ts (all short); usage.ts lines 18 to 60; ai-limit.ts; limits/quota.ts lines 200 to 260
- `aiStepHooks` in workflows/ai-step.ts (lines 60 to 77); `bounded` in knowledge/extract.ts (457 to 495); packages/server/test/ai/model.test.ts lines 60 to 100 and 180 to 260 (live path with a stubbed `fetch`); test/ai/support.ts (`grant`)

## Owns

- packages/server/src/intake/ai-map.ts, ai-map-open.ts; packages/server/test/intake/ai-map.test.ts, ai-map-open.test.ts (all new); docs/DECISIONS.md

## Do not change

- `packages/intake/**` (finished, track TIMPK's), `packages/server/src/adapters/model.ts`, `packages/server/src/ai/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- **Never open** `packages/intake/test/fixtures/held-out/` or `fixtures/fresh/`, nor print a cell, header, id or miss of them: figures only.
- ai-map-request.ts, ai-map-answer.ts, ai-map-types.ts and their tests, unless a fault shows: then the smallest repair with a test, under `Deviations`. The evaluation's cases and checks (TIMPAS05): never.

## Interfaces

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

`ai-map.ts` also re-exports `buildMapRequest`, `mergeProposal`, `settleTypes` and `ToAsk`. What this has beyond the spec is a decision line each.

**The contract for the caller** (the core's `plan.propose`, TIMPS1), in the file's header and the report:
1. **The core runs the rules in a job and calls this function from a request**, with `goOn: { plan, stillToAsk }` out of the project; nothing else is needed, on the first call and on every later one. For the first call `stillToAsk` is left out, or the job stored every table as `{ table, from: 0, type: true }`: both mean "nothing asked yet" and give the same requests (tried).
   **An empty list means done**: the project's column starts as `[]`, so a first call may not pass that. The caller looks only at whether the list is empty. After a profile it should add the profile's `open` (`[]` if none).
2. Without `goOn` the rules run here. They cannot be stopped half-way (200 tables of 500 unknown headers took a minute), so this is for tests, the evaluation and small files, never for a request on a customer's file.
3. **Tables and profiles are passed whole**, all rows, all examples and formats, at every `samples` value; this function alone withholds. At the setting `off` the caller does not call. The clock starts on entry here: a caller that spent time on reading passes a smaller `timeLimitMs`.
4. **What was asked and failed counts as asked**: it is not in `stillToAsk` but in `dropped`, with a code. `dropped` and `taken` are those of this one call; a `taken` with `check: 'signs'` is a number or amount a person should look at.
5. The plan that comes back is a new object where it changed. `applyPlan` reads a plan as fixed after its first call: who edits one, edits a copy.

**What is open, read off a plan** (`openOf`, when `goOn.open` is absent; in the order of the tables and their columns). Tried against the finished `proposePlan` on the 40 open tables, alone and three a file, with and without new fields and given types: 300 of 300 equal.
- `type_unknown`: every table that no plan object names, one without data too, and the second table of a repeated name. Never with `given`.
- A column with data (its profile's kind is not `empty`) that no field, `sourceId` or currency of its object reads: `reference_unresolved` when `matchHeaders` gives it, for whatever reason, a writable reference field nothing fills, else `column_unmatched`. So a named header nobody knows, a birthday with a two-digit year and a number whose signs are not proven are `column_unmatched`; the kind is in the profile, not in `open`.
  A plan means the first column of a repeated name, a later one is `column_unmatched`. Call `matchHeaders` only for an object whose type has such a reference field, once a table.
- `date_order`: a field, **a new one too**, with a `date` or `dateTime` transform whose profile has two or more `dateAlternatives` and whose format is the first of them; not when `done.dates` names it.
- What a plan cannot show, each a line in the header: a first alternative that somebody confirmed, a new field kept as the rules made it, a column left out on purpose. These may be asked; what changes is in `taken`.

**What travels in `stillToAsk`** beside `{ table, from, type? }`: `done` on its first entry. `ai`: an item was taken in some call. `dates`: date questions the model answered with the pattern that stood, as table name and column positions, at most 500. No header and no cell. An empty list carries nothing.
**It comes back from a store, so `readToAsk` checks it** (zod, entry by entry): a table of the file, not named twice, name up to 200 characters; `from` a whole number from 0 to its last column. An entry that does not fit is left out, a `done` that does not fit alone; unknown members fall away. What is no list, `null` too, is an empty one: done.

**Order.** `timeLimitMs` covers everything: 20,000 when absent, not a positive number or larger (a hosted function ends after 30 s).
1. Without `goOn`: `proposePlan`; with it its plan stands wherever the turn fails. Entries of `goOn.open` for tables or columns that are not in the file are left out.
2. `readToAsk`, `openOf`, `buildMapRequest` (all pure; under 0.5 s for 200 tables of 500 columns). `asked` empty: the plan, `stillToAsk` empty, nothing counted.
3. **The time of the turn** is what is left, less `RULES_RESERVE_MS` (3,000) when the request asks for a type, for `settleTypes` runs after it inside the same limit (a trial: 0.1 to 0.5 s for 12 tables of 500 columns, 1.5 s for 12 of 20,000 rows). Under `MIN_TURN_MS` (5,000): without `goOn` no turn, `stillToAsk` full; with `goOn` the turn is made with what is left, 1 ms at least, so a caller that repeats always ends.
4. The tenant's state is read by `tenantId` with the server's `runtimeReader`, never taken from the caller. Without `intake.ai`, or when `stageRefusal({ effect: 'spend' }, billing.stage)` refuses, stop. The route is `eu` when `routeOf(features)` says so, **whatever the caller passes**.
5. `intakeAiHooks.ready(route, 'intake.map')`, by default `textModelReady`: false without a model setting, so the stand-in never answers a customer.
6. `quotaRefusal(…, 'ai.tokens_month')`, then `countDaily` last, so a refused call uses up no allowance. Count `ai_requests` 1 a turn.
7. **One `askModel` call**: task `intake.map`, `tools: {}`, no `toolChoice`, `output: mapAnswerSchema`, `maxRetries: 0`, `timeoutMs`, `abortSignal`.
8. `readMapAnswer`, `settleTypes`, `mergeProposal` on its plan and `open`; `taken` and `dropped` of both joined, types first. A table that became a new type leaves the list. `source` is `rules+ai` once an item was taken now, else `goOn.source`, else by `done.ai`, else `rules`.

| Ending | Plan | `stillToAsk` | added to `dropped` |
| --- | --- | --- | --- |
| merged | the merged one | the request's `next` | nothing |
| timeout, aborted signal, refusal, cut off, answer outside the schema or without output | the plan before the turn | `next`, for what was asked counts as asked | `not_finished` for each table asked |
| stopped in 4 to 6; `ModelUnavailableError`; a refused request (any other 4xx) | the plan before the turn | empty | `not_asked` for each table with something to ask |
| anything unexpected in 2 to 8 (a reader, the quota, the allowance, a malformed `AI_TASK_OVERRIDES`, the merge) | the plan before the turn | empty | the same |

A table whose type was asked and not settled leaves `stillToAsk`, also its later columns; if it had such, it is `not_finished`. The later columns of a table whose type was settled are asked in the next call. The catch-all is one `try` around 2 to 8. The stand-in ignores time limits, so the call has a bound of its own beside `timeoutMs` (the pattern `bounded`); a late answer is thrown away and its rejection caught.

**Retries.** `maxRetries: 0` turns the SDK's off. One thing a caller cannot turn off: when `AI_FALLBACK_MODEL` (on `eu` `AI_BEDROCK_FALLBACK_MODEL`) is set and the model declines, the adapter asks the fallback model once, inside the same `timeoutMs`. Say so in the header and the report.

**Usage** as `chat`: `countModelUsage(counters, 'intake.map', turn)`, also from `ModelUnavailableError` and `NoObjectGeneratedError` (from `ai`; its `usage` is the SDK's form). Three endings carry no usage or half of it and are counted by estimate (characters of the request divided by 4 as input):
- a timeout or an aborted signal: the input; `NoOutputGeneratedError` (all output went into thinking): the input **and the task's output limit** as output;
- a refusal whose fallback then fails with a misfit: when the route has a fallback model and the error's `response.modelId` is that model, the input once more for the first ask.
Without `counters` of the caller, write your own with `writeUsage` and add them with `noteLocalUsage`. A failed write changes no answer.

**Silence.** Never log or return an error of the SDK (an `APICallError` can quote the request) or the `path` of a `planSchema` error (it holds a cell). One log line at most, with the kind of failure from a closed list. No name, cell, answer or `why`.
**Where it runs.** In a request, outside any transaction, never in a job (a test: nothing under `src/jobs` or `src/workflows` imports it). It opens no tenant database: rights and hidden fields are the caller's work, done in `targets`. `userId` goes to nobody. Tables that do not pass `assertTable` may throw.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS04').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas04-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas04-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS04.md`. Decisions go at the very end of docs/DECISIONS.md, under `## Final build, track TIMPA`, one line each, starting `- TIMPAS04:`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `ai-map.test.ts` has at least 63 tests, titles starting `falls back:` (18), `asks:` (9), `settles:` (6), `goes on:` (14), `usage:` (10), `live:` (6); `ai-map-open.test.ts` at least 14, `open:` (8), `entries:` (6)
- `open:` the 40 open tables and a file of two with a reference, with and without `allowNewFields`: `openOf` equals the rules' `open`; a column a person mapped, a date turned, `done.dates`, a named e-mail column, a two-digit birthday, unproven signs. `entries:` each way not to fit, none throws
- `falls back:` each row of the table with its `dropped`, and one by one: nothing to ask, feature off, billing stage, not ready, no credit, allowance spent, route not set, provider down, a 400, refusal, cut off, no output, misfit, over its time (an `ask` that never ends), signal aborted, a throwing state reader, quota read and `countDaily`, malformed `AI_TASK_OVERRIDES`; slow rules: no turn, list full, the next call asks
- `settles:` type and fields in one answer; a wide table whose other columns are asked in the next call; a new type leaves the list; a failed turn leaves the type open; `proposePlan` runs for the settled tables only (counted); the turn's time is less by the reserve
- `goes on:` **with only `{ plan, stillToAsk }`, sent through JSON**: a file of three calls ends as when `open` and `source` are passed too; both forms of a first call are equal, and equal to a call without `goOn`; `[]`, `null` and nonsense: no turn, nothing counted; between two calls a person maps a column, renames a new field, takes a table out: none is asked or changed; 100 askable columns, each asked once;
  a failed second turn keeps the first one's result and `source`; a table whose type stays open leaves the list; a plan with a field that is hidden by now: good items are still taken, its key is not in the request
- `asks:` one turn at most (`setModelTurnListenerForTests`); a tenant with `ai.route_eu` stays on `eu` when the caller says `default`; another tenant's feature or credit has no effect; at `none` no value of any row in the request that was sent, on the first and a later call; a file with only unaskable names uses no allowance
- `usage:` each estimate, the counters written once, a failed write. `live:` with a stubbed `fetch`: one HTTP request on a 529 and on a 429, the schema in `output_config.format`, no tool, the time limit reaches the request, usage of a misfit counted; two requests only with a fallback model set
- the report has `Retries:`, `Interface:` (the contract as built), `For TIMPS1:` (how its port maps to it) and `Plan changes needed:` (later briefs that no longer fit, or "none")

## Out of scope

- A procedure, the rules' job, saving the plan, the customer's setting (TIMPS1). Running the evaluation (TIMPAS06).
