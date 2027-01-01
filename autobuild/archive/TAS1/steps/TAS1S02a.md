# TAS1S02a · What a run of model steps must be able to do, and the two AI tasks

Covers Q46.22, Q46.33. Build: opus, high. Needs: nothing.

## Outcome

`runModelSteps` (`packages/server/src/adapters/model.ts`) gets the options the assistant needs. **A caller that gives none of them sends and gets exactly what it does today.**

| New in `ModelStepsInput` | Meaning |
| --- | --- |
| `stepTimeoutMs?: number` | the most time one step may take: `timeout: { stepMs }` of `generateText`, in the first and in the fallback run |
| `toolCallConcurrency?: number` | tools of one step that run beside each other; the SDK's default is unlimited. The assistant uses 1 (S3, P16) |
| `stopWhen?: () => boolean \| Promise<boolean>` | today only `boolean`; the SDK waits for a promise |
| `onRefusal?: 'fallback' \| 'return'` | `fallback` (default) is today's second run from the start; `return` gives the result with `stop: 'refusal'` back at once, because a run whose tools have saved must not start again from the question (S23, P10) |
| `attempt?: 'primary' \| 'fallback'` | `fallback` begins on the route's fallback model; default `primary` |
| `onCutStep?: (prompt: StepPrompt) => void` | called once when the run ends by an error while a step is under way: such a step never reaches `onStep`, so its tokens would be counted nowhere (S24) |

Also exported: `isTimeout(error: unknown): boolean`, true for the `DOMException` named `TimeoutError` of the step limit and of `timeoutMs`, also as the `cause` of what the SDK throws; and whatever tells a caller that the route has a fallback model (`fallbackModel(route)` exists). `providerFailure` leaves a timeout as it is today: it is no `ModelUnavailableError`.

`packages/server/src/ai/tasks.ts`: `AI_TASKS` gains `'assistant'` and `'assistant.permit'` at the end; settings `{ model: 'default', effort: 'high', maxOutputTokens: 2000 }` (what a step of 20 seconds can write, thinking included; more would only be cut off by time and lost) and `{ model: 'default', effort: 'high', maxOutputTokens: 600 }`, each with a one-line comment.

**What the installed SDK does** (read it in `node_modules/ai/src/generate-text`; prove each with a test, later steps rely on it):
1. `stepMs` covers the request, the SDK's retries with their waits **and the tools of that step**. When it fires the whole call rejects; earlier steps are known only from `onStepEnd`.
2. The signal does not stop a running tool. The SDK waits for it, then asks `stopWhen`, then `throwIfAborted`.
3. An error thrown in a tool's `execute` does **not** end the run: it becomes a `tool-error` the model reads, with the error's text.
4. `maxRetries` is 2 by default and follows the provider's `retry-after`, up to 60 seconds. `maxRetries` can be given already.
5. `stopWhen` is asked only after a step with tool calls.

## Read

- `packages/server/src/adapters/model.ts`: `ModelStepsInput`, `stepsRun`, `callSignal`, `providerFailure`, `runModelSteps`; `packages/server/src/ai/loop.ts` (`endedByTime`)
- `packages/server/test/ai/model-steps.test.ts`, `tasks.test.ts` (an exact list); `docs/HOWTO.md`, "Add an AI task"

## Owns

- `adapters/model.ts`, `ai/tasks.ts`; `packages/server/test/ai/model-steps.test.ts`, `tasks.test.ts` (cases added, the list extended)

## Do not change

- The behaviour of any present caller (`ai/loop.ts`, `ai/builder-help.ts`, the workflow step, the inbox, intake); the other tasks.

## Interfaces

- TAS1S02e uses all of them; TAS1S07 uses `assistant.permit` through `askModel` with `output`. The evaluation folders of the tasks come with TAS1S12a and S12b (`knowledge.playbook` shows that a task may be listed without one).

## Done when

- Tests with `modelHooks.languageModel` as a model that waits: a step over the limit ends the run and `isTimeout` is true; two steps each under the limit but together over it do not; a tool that runs longer ends the step too; `timeoutMs` still bounds the whole run
- Concurrency 1 runs three tools of one step in their order, never two at once; without the option nothing is passed
- An asynchronous `stopWhen` is waited for before the next request; `onRefusal: 'return'` asks the fallback model nothing; `attempt: 'fallback'` asks only it; `onCutStep` is called once with the prompt of the cut step
- The five facts above each have a test that fails if an update of the SDK changes them
- `isTimeout` is false for the caller's own abort, for `ModelUnavailableError` and for a plain error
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S02a > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S02a.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S02a.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Check that no present caller sends anything new, and that a timeout never becomes a `ModelUnavailableError` or the reverse. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Prices, quotas, usage metrics, the turn itself.

## Rules for this step

- **Rule 14 and 15:** the AI SDK (`ai` 7.1.1, installed) has the time per step, the order of tools and the asynchronous stop; pass them on, build none. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S02a: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
