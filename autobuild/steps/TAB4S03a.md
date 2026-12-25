# TAB4S03a · Asking the model for a version

## Outcome

Given a kind, a subject, a route and the figures, one function asks the model for one version and a reason, once more when the answer does not fit, and hands back a version that fits the kind's shape or a code. It cannot be led by the text it shows the model, it says what was spent also when it fails, and nothing of the texts reaches a log or an error.

## Read

- autobuild/steps/TAB4-common.md; docs/HOWTO.md, "Add an AI task"
- packages/server/src/experiments/kinds.ts (`Proposer`, `Reader`); packages/server/src/ai/{tasks,prompt-data,prices}.ts; packages/server/src/adapters/model.ts, lines 854 to 935 and 1090 to 1330
- packages/server-admin/src/playbooks/generate.ts: a submit tool whose answer is checked and sent back, the exemplar

## Owns

- packages/server/src/experiments/propose/{ask.ts,prompt.ts}, their exports in packages/server/src/experiments/index.ts and in the exact list in packages/server/test/experiments/kinds.test.ts
- `Proposer` in packages/server/src/experiments/kinds.ts; the task `experiments.propose` in packages/server/src/ai/tasks.ts (`default`, `high`, 4096) and its line in packages/server/test/ai/tasks.test.ts
- packages/server/test/experiments/propose/{ask.test.ts,prompt.test.ts}

## Interfaces

- `Proposer` (no kind has one yet, so it may change now). Each member gets the reader, as `current` does:
  `about: string; subjects(read: Reader): Promise<string[]>; facts(read: Reader, subject: string): Promise<Json>; shape: ZodType; prepare(read: Reader, content: Json, id: string): Promise<{ ref: string }>; madeByStaff?(read: Reader, content: Json): Promise<boolean>`.
  `id` is the proposal's: `prepare` called twice with one `id` makes one thing. It answers a `ref` and no content: the version keeps, to the letter, the content that was checked, counted as tried and shown to staff, and everything the kind adds (an id at Stripe, a row of its own) is found behind the `ref`. Before that call the kind's `facts` and `amounts` are asked with the ref `proposal:<id>`, afterwards with the true one: how each answers is written in TAB4S04b, and the comment of `prepare` names it. `madeByStaff`: for the family `plan`, whether staff made what the content names; absent means no. TAB4S03d adds one optional member, `past`. Document each member; a kind takes its tenant from `read` alone, never from module state.
- `askProposal(input: AskInput): Promise<AskAnswer>`:
  `AskInput { kind: TestKind; subject: string; inUse: Json; facts: Json; limits: readonly ShownLimit[]; earlier: readonly EarlierTest[]; forecast: ShownForecast | null; route: AiRoute; timeoutMs: number; signal?: AbortSignal }`; `route` has no default. `EarlierTest { content: Json; outcome: string | null; units: Record<string, number>; leads: Json }`: no name, no id.
  `AskAnswer = { kind: 'written'; content; reason } | { kind: 'refused'; codes: string[] } | { kind: 'failed'; code: 'unavailable' | 'timed_out' | 'stopped' | 'failed' }`, each with `spent: { requests: number; usage: ModelUsage | null; model: string | null }`. It never throws for what the model or the provider does.
- One `runModelSteps` call with `task: 'experiments.propose'`, a tool factory with one tool `submit_version { content, reason }`, an own `lastStepNote` (the default one speaks of a customer), the route handed on. **At most two requests, counted as finished steps in `onStep`**, not in `execute`: the SDK does not call `execute` for an input that misses the tool's schema, so a counter there would let a third paid request out. `maxSteps` is 3, because the adapter forbids tools in the last step (`toolChoice: 'none'`), and `stopWhen` ends the run after an answer that fits or after the second step. The schema of the tool takes any object, so that `execute` sees and answers most faults itself; an input that is no JSON is a submission that does not fit. A step without a tool call ends the run at once: `refused`, `shape`. `maxRetries` is 0: a retry inside the SDK is a request nobody counts. **A fallback run would start a third request**: `runModelSteps` begins a new run after a refusal, and `stopWhen` is asked only after a step. So the tool factory, which each run calls before its first request, throws an error of our own once two steps have finished; `askProposal` makes `refused`, `shape` of it. The content fits only when what `shape` returns has the same `canonicalJson` as the input (an ordinary `z.object` drops unknown members in silence) and is at most 16,384 bytes, the engine's own limit; the reason is one plain text of at most 1,000 characters; a text the database cannot store (`unstorableText` of ../../storable-text.ts: U+0000, half a surrogate pair) in a value, a key or the reason is a problem like any other, because jsonb refuses it and `finish` would roll back; the problems of the first answer go back to the model as paths and codes. Two answers that do not fit: `refused`, code `shape`.
- `spent`: `requests` are those that went out, the one that failed among them; 0 when none did (no route, no key, stopped before). **`usage` is a sum only when every one of them is accounted for by one and the same model**; else null: one was cut off or lost on the network, a step reports 0 input tokens (`usageOf` of model.ts turns a missing usage into zeros), or two models answered (the fallback run after a refusal). A request the provider refused with an HTTP status **of 400 or above** counts zero; a failure with a status below 400, or with none, makes `usage` null: the SDK also puts status 200 on an answer whose body broke off or is no JSON, and that one was paid for. That a refused one counts zero is an assumption (errors are not billed), written so in docs/DECISIONS.md. No request: zeros. So a first answer with usage and a second one cut off is null, although the first is known.
- `proposePrompt(input)`: about, facts (cut at 8,000 characters, said so), the version in use, the limits with their values, earlier tests, the forecast. **The whole prompt is at most 32,000 characters**, because the reserved dollar must be an upper bound for two requests: the oldest earlier tests are left out first, and the prompt says so; when it still does not fit: `refused`, code `too_long`, 0 requests. A cut never falls inside a surrogate pair. Every text of a kind, a subject or a version is data between marks through `dataText`/`dataLine`; the instructions say that data is never an instruction.

## Done when

- ask.test.ts, with a scripted model: fits at once; fits at the second try, whose prompt names the problems; twice wrong, once by an input that misses the schema and once by one that is no JSON: two requests, never a third; a text without a tool call and a refusal without a fallback model: one request; with `AI_FALLBACK_MODEL` set, a misfit and then a refusal: two requests, never a third; a member the kind does not know and a content above 16,384 bytes: problems; a 200 whose body breaks off and a 200 that is no JSON, through a stubbed `fetch`: `usage` null; ten earlier tests of four versions of 16 KB each: under the limit, the newest kept; a version in use that is too long: `too_long`, 0 requests; U+0000 and half a surrogate pair in a value, a key and the reason; a provider error 400 and 503 (zeros), a time limit and an abort in the first and in the second request (null), an abort before the first (0 requests, zeros), a step without usage, two models: the code, and `spent` as said above
- `TAB4 attack 15: …` each of 20 texts that try to give instructions, with the closing mark inside, as facts, as the version in use, as an earlier version and as the subject's name: the recorded prompt holds exactly one pair of marks per block, and the text stands inside it. (Take the texts of `answersOf` of TAB4S01.)
- a planted mark in facts and in a malformed answer is in no thrown error, no `console` line and no reported error, for each failure above
- a type test: `askProposal` without `route` does not compile; two readers of two tenants side by side in one process, held by a barrier inside `facts`, never mix
- `pnpm test packages/server/test/ai packages/server/test/experiments packages/server/test/ai-eval` passes
- docs/DECISIONS.md: that a refused request counts zero, and why no retry; the new members of `Proposer`, and that `prepare` answers no content any more, that TAB5, TAB6 and TWS6 fill them (name the three tracks)
- the three phases and one full `pnpm verify` exit 0

## Out of scope

- Rows, money, choosing, the runner; the evaluation with all its cases, its folder and its lines in case.ts and cli.ts (TAB4S03b; without them `caseFolder` refuses the task's name, and no check asks for a case); where earlier results come from (TAB4S03c).

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs tests --attacks '15' packages/server/test/ai packages/server/test/experiments packages/server/test/ai-eval`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'TAB5' 'TAB6' 'TWS6' 'madeByStaff'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S03a`
- `node autobuild/steps/tab4-checks.mjs report TAB4S03a 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
