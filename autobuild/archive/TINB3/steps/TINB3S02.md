# TINB3S02 · Model seam on the AI SDK, daily limit and usage, the turn contract and three tools

## Outcome

One AI turn of the inbox is one AI SDK `generateText` call with tools and at most six steps,
through the platform's model adapter, counted against the tenant's daily AI allowance (QINB.42,
QINB.44; owner, 14 December 2026: no own AI harness). Nothing here loops over model calls itself.

- `packages/server/src/adapters/model.ts` gains one export, `runModelSteps({ system, messages,
  tools, maxSteps, abortSignal? })` → `{ text, steps, toolCalls, tokens, modelId }`: `generateText`
  of `ai` with the given AI SDK `tools` (with `execute`) and `stopWhen: stepCountIs(maxSteps)`,
  `maxOutputTokens` as the adapter's constant, and a `prepareStep` that gives the last step
  (`maxSteps`) `toolChoice: 'none'` and the source engine's last-step note, so a turn always ends
  with text. The model: a test seam (`modelHooks.languageModel`,
  null outside tests) when set; else with `ANTHROPIC_API_KEY` the Anthropic model of `AI_MODEL`
  exactly as `liveTurn` builds it; else a no-key stand-in built with `MockLanguageModelV4` of
  `ai/test` that answers the text of the adapter's existing fixtures (`setMockFixtures`, matched on
  the last user text), so a local run needs no account. `askModel`, its mock and `ai.ask` stay as
  they are.
- `countDaily` and `DEFAULT_DAILY_REQUESTS` move unchanged from `packages/server/src/procedures/ai.ts`
  to a new `packages/server/src/ai-limit.ts`; `procedures/ai.ts` imports and re-exports them, so its
  behaviour and tests do not change and both callers share the counter key
  `ai-requests:<tenant id>:<UTC day>`.
- `packages/server/src/inbox/ai/model.ts`: `inboxModelTurn({ tenantId, task, system, messages,
  tools, signal? })` with `task` `'inbox.reply' | 'inbox.leads'` (kept for T13C's `AI_TASKS`,
  passed on once the adapter takes it). Before the model: the tenant's `limits.aiRequests` (default
  200) from the platform runtime (`runtimeReader` of `packages/server/src/middleware/tenant-state.ts`,
  one module-level reader, a seam for tests) and `countDaily`; past the limit it throws
  `InboxAiLimitError` (code `ai_limit`) and the model is not asked. Each call counts one
  `ai_requests` and its tokens as `ai_tokens` with `UsageCounters` and `writeUsage` of
  `packages/server/src/usage.ts` (also when the model fails, as `ai.ask` does). Maximum steps
  `INBOX_MAX_STEPS = 6`. Document in the file: it is never called inside a transaction.
- `packages/server/src/inbox/ai/contract.ts`: the types of a turn, ported slim from the source's
  `packages/core/src/contracts/engine.ts`: the turn input (channel kind and capabilities, the lead
  `{ name, channels }`, the history items `{ direction, author, channel, at, text }`, the unanswered
  customer messages, the settings `InboxAiSettings`, `now`, first reply or not, trigger
  `inbound_message` or `takeover_released`), `NOT_A_FIT_CATEGORIES`, `END_DISPOSITIONS`, and
  `TurnAction` (a zod discriminated union of the three kept tools' actions). No id of any record
  is part of what the model sees or returns.
- `packages/server/src/inbox/ai/tools/definitions.ts`, ported from `ai/src/tools/definitions.ts`
  (descriptions and input schemas of `handoff_to_human`, `end_conversation`, `mark_not_a_fit`
  only; every other tool of the source left out): `turnTools(actions: TurnAction[], extra?)` returns
  AI SDK `tool()`s with zod input schemas whose `execute` checks the input, records the action in
  `actions` (once per tool per turn) and returns the source's result text; they read and write no
  data. `extra` is the hook for TINB4's `update_lead_fields` (it cannot replace a kept tool). The
  conversation a tool acts on is the turn's own, applied later by the reply job (TINB3S06); a
  schema has no id field, and an id the model adds is dropped.

## Read

- `autobuild/SPEC.md` QINB.42, QINB.44; `docs/design/part-36.md` D12
- `packages/server/src/adapters/model.ts`; `packages/server/src/procedures/ai.ts`; `packages/server/src/usage.ts`; `packages/server/src/middleware/tenant-state.ts`
- `node_modules/ai/dist/test/index.d.ts` (`MockLanguageModelV4`) and, by search, `generateText`, `stepCountIs`, `tool` in `node_modules/ai/dist/index.d.ts` (`ai` 7.1.1; run `pnpm install` first)
- Source: `packages/core/src/contracts/engine.ts`, `packages/ai/src/tools/definitions.ts`, `definitions.test.ts`

## Owns

- `packages/server/src/adapters/model.ts` (the new export and its seam), `packages/server/src/ai-limit.ts` (new), `packages/server/src/procedures/ai.ts` (the move only)
- `packages/server/src/inbox/ai/{model,contract}.ts`, `packages/server/src/inbox/ai/tools/definitions.ts` (new)
- `packages/server/test/inbox/ai/model.test.ts`, `packages/server/test/inbox/ai/tools.test.ts` (new)
- `THIRD_PARTY.md` (rows)

## Do not change

- `packages/server/test/ai/**`: the tests of `ai.ask` prove the move changed nothing.
- Every frozen file; `e2e/**`.

## Interfaces

- Consumes `InboxAiSettings` (TINB3S01). Provides `inboxModelTurn`, `InboxAiLimitError`,
  `INBOX_MAX_STEPS`, `turnTools`, `TurnAction` and the turn types to TINB3S03, TINB3S05, TINB3S06;
  `modelHooks.languageModel` is the seam every later test uses with `MockLanguageModelV4`.
- Reuses (rule 15; `docs/DECISIONS.md` lines "TINB3 (15 December 2026)"): the AI SDK already in
  the adapter, `countDaily`, `UsageCounters`/`writeUsage`, `runtimeReader`. Not ported: the
  source's engine loop (`engine.ts`, `engine/tools.ts`), model client, `model/types.ts`,
  `scripted.ts`, pricing.

## Reuse and port (builder rules 14 and 15)

- Reuse before port (rule 15, owner, 15 December 2026): use or extend what main has (named under
  Interfaces), never write a second copy; port from the owner's Customer-Support code only what main
  lacks. Source, read-only: `/tmp/claude-0/s/440333273814/scratchpad/cs/src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if that folder is gone, read a file with `gh api
  'repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1' --jq
  .content | base64 -d`. Each copied or adapted file gets a `THIRD_PARTY.md` row: file,
  `https://github.com/Abdes77/customer-support` branch `claude/autobuild` and the source path, that
  commit, licence "owner's own code", changes made. Rename the source's `contact` to `customer` or
  `identity` (`pnpm check:no-crm-code` also refuses `deal` and `company`).
- Existing code (rule 14): installed packages first, then the npm registry, then GitHub; MIT,
  MIT-0, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL only; nothing from n8n or the projects of
  `docs/SPEC.md` section 4. No own AI harness: loop, tool calling and retries are the AI SDK's
  (`ai`, Apache-2.0, installed). Say in your report what you searched and used.
- The reviewer treats a duplicate of something main already has as a MUST fix.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/inbox/ai/model.test.ts` passes, with `MockLanguageModelV4` through
  the seam: a tool call in step 1 reaches its `execute` and its result is in the prompt of step 2;
  a model that calls tools forever stops after six steps and its sixth step gets `toolChoice:
  'none'` and ends with text; past a daily limit of 2 the third turn is
  refused before the mock is called, and `countDaily` of `procedures/ai.ts` sees the same count;
  `ai_requests` 1 and `ai_tokens` equal to the mock's usage are written per turn (an injected writer);
  with no key and no seam the stand-in answers without any network call
- `pnpm test packages/server/test/inbox/ai/tools.test.ts` passes: the cases of the source's
  `definitions.test.ts` that concern the three kept tools; an input naming a conversation id or any
  extra key records an action without it; a bad input gives the model an error result and records nothing
- `pnpm test packages/server/test/ai` passes unchanged
- `pnpm check:licences` and `pnpm check:no-crm-code` pass
- the new tests run in under 20 s together

## Out of scope

- The prompt (TINB3S03), the guard (TINB3S05), applying an action (TINB3S06, TINB3S07); any
  change to `ai.ask`'s own loop; no screen and no browser test (rule 16).
