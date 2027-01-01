# TAS1S02e · One call of a turn

Covers Q46.22, Q46.33, Q46.34. Build: opus, high. Needs: TAS1S02a, TAS1S02c, TAS1S02d.

## Outcome

`packages/server/src/assistant/turns/call.ts`: works on a turn whose lease the caller holds, until there is an answer or the time of one hosted function is used.

```ts
export type AssistantMode = 'on' | 'ask_always' | 'read_only' | 'off';
export interface TurnDeps {
  /** May the assistant go on now? The staff's stop and the tenant's features, read again; `fresh` before a save, past every cache of features. TAS1S04 and S04b fill it. */
  state(o?: { fresh?: boolean }): Promise<{ mode: AssistantMode; featuresOn: boolean }>;
  text(key: 'stopped'): Promise<string>;   // a catalog text in the user's language; TAS1S04 fills it
  now?: () => number;                      // tests
}
export type CallOutcome =
  | { kind: 'working'; why: 'time' | 'slow' | 'busy' | 'declined'; retryAfterMs?: number }   // the lease is given back; the next call goes on
  | { kind: 'answer'; text: string; stopped: 'done' | 'step_limit' | 'declined'; model: string; code?: string; last: LastWrite }
  | { kind: 'stopped'; code: string; last: LastWrite }                                       // assistant_off, slow, calls_full, limit_…
  | { kind: 'failed'; code: string; last: LastWrite } | { kind: 'lost' } | { kind: 'cancelled' };
export function runCall(ctx: TenantContext, of: { lease: Lease; row: TurnRow; messages: SdkMessage[]; grounds: GroundsCollector; startedAt: number; holdsValues?: boolean; lastStepOnly?: boolean }, deps: TurnDeps): Promise<CallOutcome>;
```

- **`runCall` makes the `ToolRun`** (`tools.ts`): `held` from its input, its own clock, signal and `deps`, the collector it was given and `holdsValues` (false when absent). Add the member `deps: TurnDeps` there; the tools of TAS1S03a, S07 and S08 reach lease, row, clock, stop and signal only through it.
- **Who gives the lease back**: `runCall`, with `releaseTurn`, for `working` and for a provider that is down. With `answer`, `stopped` and `failed` the lease is still held and `last` holds what is not written yet (the tokens of the last step, reads and parts since the last write); the end writes it in its own transaction (TAS1S03c), so nothing is counted twice or lost.
- **One `runModelSteps`**: task `assistant`, `route: routeOf(ctx.features)`, `maxSteps` = 12 less the steps the turn has had (1 with `lastStepOnly`), `stepTimeoutMs` and `timeoutMs` from the clock, `toolCallConcurrency: 1`, `maxRetries: 0` (the next call is the retry; the SDK's own waits up to 60 seconds and would start a request after the stop, P12), `onRefusal: 'return'`, `lastStepNote: ASSISTANT_LAST_STEP`, `abortSignal` of one controller that `ToolRun.end` fires. **Every limit of time goes through `stepTimeoutMs` and `timeoutMs`, never through the signal**: a signal of the caller made with `AbortSignal.timeout` can end the run as an `AbortError`, for which `isTimeout` is false. The signal is only for a run that must end now (`ToolRun.end`: a person's cancel, a lost lease, the stop). No transaction is open while the model runs.
- **The one place between two steps is `stopWhen`** (it is waited for). In this order: `run.ended` is set: stop; write `run.waiting` with the counters and grounds so far, and `cutSteps: 0` because a step has finished, in **one** write (which also tells of a cancel or a lost lease); `deps.state()`; the four limits; the clock. **The token limit counts the next request before it is sent**: the turn's tokens so far, plus an estimate of that request (the input of the last step as the provider counted it, plus a quarter of the bytes of what was added since; before the first step a quarter of the bytes of all of it): more than 200,000: no request, `limit_tokens`. The same look happens once before the first step, whatever the state of the turn. So the entries of all reads of a step are stored before the next request, with one audit row for them all (P15).
- **After the run, returned or thrown, read `run.ended` first**: our own reasons decide, never the name of an error. `lost` and `cancelled` write nothing more. `off`: `stopped`, code `assistant_off`; features gone: the same code. `calls_full`: `stopped` with that code; `error`: `failed`, code `internal`.
- **A step cut off by time** counts as slow only if it had at least 15 seconds: `cut_steps` rises by one; at 1 the outcome is `working`/`slow`, at 2 `stopped`, code `slow`. Any finished step sets it back to 0. Cut with less time: `working`/`time`. "Cut off by time" is `isTimeout(error)`. **Its tokens are counted by estimate** (a quarter of the characters of the prompt), but `onCutStep` is called for every step that ends by an error, before the error is known, also when the provider refused the request (a 529, a 429, a 400) and nothing was spent. So the callback only keeps the prompt; the estimate is made **after** the run, from the error: a limit of time, our own abort or a connection that broke while the answer was under way: counted; an answer of the provider with an error status (`APICallError` with `statusCode`, also as a `cause`): 0. In doubt: counted.
- **Busy** (`TenantBusyError`, an overloaded provider, a 429 with any `retry-after`): `working`/`busy` with `retryAfterMs` (at most 10,000); when no step finished or was cut in this call, the release says `unused`. Route missing or a request the provider refuses for good: `failed` (`ai_route`, `ai_request`). **A 400 or 413, a request that is too long among them, comes out of `adapters/model.ts` as the bare `APICallError`**: it ends the turn with `ai_request`, reported once by its status only (its text may quote the prompt), and is never thrown on: the user gets the answer of a turn, not a 500. A provider that is down: the lease is given back, the turn stays `working`, and the `ModelUnavailableError` is thrown on.
- **How a run ended** (P24): text with stop `end`: `done`; `max_tokens`: the text with `step_limit`; past a limit: the text if there is one, with `step_limit` and the limit's code, else `stopped`; a tool call in the last step (the SDK throws): `stopped`.
- **Declined** (S23, P10): when `calls` is empty and time is left, once more with `attempt: 'fallback'`; otherwise `working`/`declined`, the row gets `code = 'declined'` (`last.declined`, also when the second run of the same call is cut or busy), which stays for the rest of the turn: every later call asks with `attempt: 'fallback'`. Declined again, or no fallback model: `answer` with `stopped: 'declined'`.
- `countModelUsage(ctx.usage, 'assistant', turn)` for every step, also after a lost lease and for a `ModelUnavailableError` that carries usage.

- **Thirty tool calls a turn, the 31st is refused** and runs nothing: the tool answers with the code `limit_calls` and is not counted. The turn is not over by that alone: the model may answer with what it has, and the limit of steps ends it if it goes on asking (`overLimit` is true only past 30).
- **From TAS1S02d**: a call to a tool that is not in the list, or an input that is no JSON, never reaches our wrapper: the SDK answers it (only tool names and what the model wrote). It is therefore not in `run.waiting`: count it, as one of the thirty, from the `toolCalls` of the finished step. Empty `waiting` and `shown` together after a write and put the row written in `held.row`, or the six components are counted wrongly.
- **Names of S02c**: `commitTurn` is the `commitChange` for the write between two steps; `TurnFullError` from `releaseTurn` means that nothing was written and the lease is still held: the outcome is then `stopped`, `calls_full`, with `last`. `cutSteps` is a value, counters are differences.

## Read

- `packages/server/src/adapters/model.ts`: `runModelSteps`, `ModelUnavailableError`, `modelHooks`, `setMockFixtures`; `packages/server/src/assistant/turns/{store,budget,tools,prompt}.ts`; `ai/builder-help.ts` near its `runModelSteps`; `ai/{usage,route}.ts`

## Owns

- `packages/server/src/assistant/turns/call.ts`; new `packages/server/test/assistant/turns.test.ts`; small repairs in the four files above and their tests (the new member of `ToolRun`), named in the report

## Do not change

- `adapters/model.ts`, `ai/**`, the limits.

## Interfaces

- `TurnDeps` is all that is missing from TAS8: typed, required, filled in TAS1S04. Write no stand-in for it outside the tests.
- Tests use `modelHooks.languageModel` with a scripted model of their own; `setMockFixtures` picks its step by the tool messages after the last user message.

## Done when

- With a scripted model and clock: an answer after three reads (one write for them); no request after second 13; a step of 21 seconds cut; nothing past second 25; slow once, then stopped; **slow, then a finished step, the call killed after its write, then slow: still `working`**; a cut with 12 seconds is not slow; `last` holds the tokens of the last step, once
- **Tokens of a step without an end**: cut by `stepTimeoutMs`, by `timeoutMs` and by a cancel: the estimate, once; a 529, a 429 and a 400: 0, and `cut_steps` unchanged; a cut by either limit is `slow` or `time`, never `cancelled`
- **Lost lease, cancel, `off`, busy, each found in a tool, between tool and step, and before the first step: the model is asked 0 more times and nothing is written after it**
- A 429 with `retry-after: 30` leaves the turn `working` with `retryAfterMs`, after one request; provider down; refused route; **a 400 "prompt is too long" in the first and in the third step: `failed`, `ai_request`, saves told, nothing thrown; 150,000 tokens used and a result of 60 kB waiting behind a prompt of 45,000: no further request, `limit_tokens`**
- Declined with an empty turn, after a tool, twice; **declined, then slow, then an answer from the fallback model; slow, then declined, then slow: `stopped`**; each of the four limits; a model without a price; `max_tokens`
- Thirty tool calls in one step run one after the other and the 31st is refused by the limit; the model is asked once more and its answer is `done`
- While the model runs no transaction is open (a test that looks at the pool or `pg_stat_activity`)
- The commands below pass and the report has its `Verify: exit 0` line

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate
runs them again). Last, when every file is final, one full `pnpm verify` to its end, in the background, nothing edited and nothing else running meanwhile (17 to 27 minutes):

```sh
mkdir -p .tmp/tas1; cat > .tmp/tas1/verify.sh <<'SH'
L=.tmp/tas1/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas1/verify.sh TAS1S02e > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S02e.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S02e.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Follow every error from where it is thrown to the state it leaves, and every path to a second request after the stop. Compare the clock with the spec: earlier is allowed, later is not. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Going on after a call (S03b), writing the answer (S03c), procedures (S04).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S02e: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
