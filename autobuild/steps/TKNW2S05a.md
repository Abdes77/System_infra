# TKNW2S05a · The model adapter's task `knowledge.playbook`: web search through `@ai-sdk/anthropic`

## Outcome

The platform's existing model adapter can run one multi-step AI SDK call with the provider's web
search, so playbook research (TKNW2S05) needs no T13C and no harness of its own (Q37.23; builder
rule 14; owner, 14 and 16 December 2026; `autobuild/SPEC.md` "Need T13C dropped"). Everything is
an additive, optional member of `runModelSteps` in `packages/server/src/adapters/model.ts`
(`generateText` of `ai` with tools and `stopWhen`): every existing caller (the inbox's reply turn,
`ai.ask`) gets exactly the options it gets today.

1. `MODEL_TASKS = { 'knowledge.playbook': { webSearch: true } } as const` and `type ModelTask`:
   the small per-task configuration. `ModelStepsInput` gains optional:
   - `task?: ModelTask` and `webSearch?: { maxUses: number }` (an `Error` for a task whose entry
     does not allow web search, or without a task);
   - `lastStepNote?: string | null` (default `LAST_STEP_NOTE`, today's behaviour; `null`: no forced
     last step without tools);
   - `prepareStep?` (the caller's per-step settings: instructions and tool choice for a step),
     passed to the SDK's `prepareStep` and merged with the adapter's own last-step rule, which wins
     on the last step;
   - `done?: () => boolean`, one more stop condition beside `stepCountIs(maxSteps)`.
2. `ModelStepsResult` gains `sources` (`result.sources` of kind url: `{ url, title }`) and
   `responseMessages` (`result.response.messages`), so a caller can read what the searches
   returned.
3. `modelHooks.webSearch` (default `false`) and `webSearchReady()`: true with a live Anthropic
   model (`ANTHROPIC_API_KEY` and `AI_MODEL`) or, in tests, a model in `modelHooks.languageModel`
   with `modelHooks.webSearch` true. With `webSearch` asked and not ready, `runModelSteps` throws
   `ModelSearchUnavailableError` (`code: 'search_unavailable'`) before any model call. When ready,
   the tool set gets `web_search`: the provider's web search tool
   (`anthropic.tools.webSearch_<date>({ maxUses })`, the newest the installed version offers).
   Read `packages/server/node_modules/@ai-sdk/anthropic/dist/index.d.ts` (after `pnpm install`)
   for its name, options and result type.
4. **`pause_turn`.** Read how the installed provider maps a step that Anthropic ends with
   `pause_turn` (a long server-side search) and whether the SDK's loop goes on after it. If it
   does, nothing is added. If it ends the call, `runModelSteps` continues it: the paused step's
   response messages are sent again in one more step of the same call budget, counted against
   `maxSteps`, never more (the provider's documented way; no other loop). Record what you found in
   a DECISIONS line.
5. Exported from `packages/server/src/adapters/index.ts` with the types, for the staff package.
6. Tests `packages/server/test/ai/model-task.test.ts` (a scripted `MockLanguageModelV4` that
   records the options it receives): the provider tool with its `maxUses` only for the task; not
   ready → the error and no call; `lastStepNote: null` → no `toolChoice: 'none'`; the caller's
   `prepareStep` reaches the SDK and the last-step rule still wins; `done` stops early; `sources`
   and `responseMessages` returned; a step ended by `pause_turn` (as the installed provider
   reports it) and the call goes on to the next step; a call without `task` gets the same options
   as before (compare with today's options object).

## Read

- `autobuild/SPEC.md` Q37.23, "Change of 14 December 2026", "Need T13C dropped"; `docs/design/part-37.md` M4
- `packages/server/src/adapters/model.ts` (whole), `packages/server/src/adapters/index.ts` lines 1–20
- `packages/server/test/ai/model.test.ts` lines 1–80; `packages/server/test/inbox/ai/conversations.ts` lines 1–60 (scripted results)
- `packages/server/node_modules/@ai-sdk/anthropic/dist/index.d.ts` (web search tool, finish reasons) and the SDK's `prepareStep`/`stopWhen` types in `packages/server/node_modules/ai/dist/index.d.ts`

## Owns

- `packages/server/src/adapters/model.ts` (the additions), `packages/server/src/adapters/index.ts` (exports)
- `packages/server/test/ai/model-task.test.ts` (new); `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/server/test/ai/{ai,model}.test.ts` and every test under
  `packages/server/test/inbox/**` (they pass as they are); `packages/server/src/inbox/**`;
  `packages/knowledge/**`; `e2e/**`. No live model call in any test.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/ai packages/server/test/inbox/ai` passes, with every case of item 6
- `docs/DECISIONS.md` ends with the lines
  `- TKNW2S05a: reuse existing model adapter instead of T13C: runModelSteps gains the task knowledge.playbook (the provider's web search tool through @ai-sdk/anthropic) and the optional lastStepNote, prepareStep, done, sources and responseMessages; without web search a task asking for it throws search_unavailable` and
  `- TKNW2S05a: pause_turn: <what the installed provider and SDK do, and what the adapter does about it>`

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a
minor note is one row in `autobuild/FINDINGS.md` and a line in your report, then go on. A gate
failure whose only cause is `pnpm verify` or `pnpm test:e2e` timing out is a timing near a limit:
one FINDINGS row, the gate is run again, nothing is raised or repaired.

## For the reviewer

Flag as MUST any duplicate of code main already has (builder rule 15) and any own loop, retry or
tool runner beside the AI SDK; the `pause_turn` continuation, if any, must be bounded by
`maxSteps` and exist only because the installed SDK would otherwise end the call. Check that every
existing caller's options are unchanged (the inbox's prompt, tools, bounds and last-step note),
that web search is offered only to the task that allows it, and that no test reaches the network.

## Out of scope

- The research conversation and KK5 (TKNW2S05); storage and the runner (TKNW2S05b).
