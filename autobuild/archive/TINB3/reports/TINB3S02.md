STATUS: DONE

Step TINB3S02: model seam on the AI SDK (`generateText`, `stepCountIs(6)`), daily limit and usage, turn contract and three tools. Attempt 3. The code from earlier attempts was kept after I read it through and checked it again. This attempt did not touch `autobuild/state.json` or any other build file apart from this report.

## Done when

- `pnpm verify` exits 0
  - Ran: `pnpm verify` (in the background, full run). Output: `Test Files  892 passed | 17 skipped (909)`, `Tests  32565 passed | 30 skipped (32595)`, exit 0.
- `pnpm test packages/server/test/inbox/ai/model.test.ts` passes
  - Ran: `pnpm test packages/server/test/inbox/ai/model.test.ts packages/server/test/inbox/ai/tools.test.ts`. Output: `Test Files  2 passed (2)`, `Tests  18 passed (18)`.
  - Every case uses `MockLanguageModelV4` through `modelHooks.languageModel`:
    - Step 1 calls `handoff_to_human`. Its `execute` records the action, and its tool result is in the prompt of step 2.
    - A model that calls tools forever stops after 6 steps. Steps 1 to 5 get `toolChoice` `auto`. Step 6 gets `{ type: 'none' }` and `LAST_STEP_NOTE` in its instructions, and the turn ends with text.
    - With a daily limit of 2, the third turn throws `InboxAiLimitError` (`code: 'ai_limit'`) and the mock has only 2 calls. `countDaily` of `procedures/ai.ts` sees the same counter: with a limit of 4 it allows one more request, then refuses.
    - A missing limit falls back to the default of 200.
    - An injected writer gets `ai_requests: 1` and `ai_tokens` equal to the mock's usage for each turn (2 steps = 30, 1 step = 15). A turn whose model fails still writes `ai_requests: 1`.
    - With no key and no seam, the stand-in answers the fixture text while `fetch` is stubbed, and the stub is never called.
- `pnpm test packages/server/test/inbox/ai/tools.test.ts` passes
  - Same run as above.
  - Cases taken from the source's `definitions.test.ts` for the three kept tools: one tool per contract action, valid inputs mapped to actions the contract accepts, field names and result texts, bad ranges and choices.
  - Added cases:
    - A `conversationId` or any extra key in the input is dropped, both on a direct call and through `generateText`.
    - No input schema has a field ending in `id`.
    - A bad input throws an error that the SDK passes to the model as an error result, and nothing is recorded (also checked through `generateText`).
    - Each tool records once per turn.
    - `extra` adds a tool but cannot replace a kept one.
- `pnpm test packages/server/test/ai` passes unchanged
  - Ran: `pnpm test packages/server/test/ai`. Output: `Test Files  2 passed (2)`, `Tests  21 passed (21)`. No file under `packages/server/test/ai` was changed.
- `pnpm check:licences` and `pnpm check:no-crm-code` pass
  - Output: `licences ok: 770 packages` and `no-crm-code ok: 949 files`.
- The new tests run in under 20 s together
  - The run above took `Duration  3.20s` (`real 0m4.6s` including global setup).

## What was built

- `packages/server/src/adapters/model.ts`:
  - New: `runModelSteps`, `modelHooks.languageModel` (the test seam), `LAST_STEP_NOTE`, the stand-in model built with `MockLanguageModelV4` that answers from the fixtures, and the `StepsMessage` type.
  - `anthropicModel()` was pulled out of `liveTurn`, so both build the model the same way. `askModel` and its mock behave exactly as before.
- `packages/server/src/ai-limit.ts`: `countDaily` and `DEFAULT_DAILY_REQUESTS`, moved unchanged. `procedures/ai.ts` imports and re-exports them.
- `packages/server/src/inbox/ai/model.ts`: `inboxModelTurn`, `InboxAiLimitError`, `INBOX_MAX_STEPS = 6`, `INBOX_AI_TASKS`, and `inboxModelHooks` (runtime reader, usage writer, clock). The file states that it is never called inside a transaction.
- `packages/server/src/inbox/ai/contract.ts`: the turn input types, `NOT_A_FIT_CATEGORIES`, `END_DISPOSITIONS`, and `TurnAction` (a zod discriminated union).
- `packages/server/src/inbox/ai/tools/definitions.ts`: `turnTools(actions, extra?)`, `TURN_TOOLS`, `TURN_TOOL_NAMES`, `findTurnTool`, `TurnToolInputError`.
- `THIRD_PARTY.md`: rows for `contract.ts`, `tools/definitions.ts` and `tools.test.ts`.
- `docs/DECISIONS.md`: two TINB3S02 lines.

## Reuse and port (rules 14 and 15)

- Searched: the installed packages and main.
- Used:
  - The installed `ai` 7.1.1 (Apache-2.0): `generateText`, `stepCountIs`, `tool`, `prepareStep`, and `MockLanguageModelV4` from `ai/test`.
  - `@ai-sdk/anthropic`, which was already in the adapter.
  - From main: `countDaily`, `UsageCounters`/`writeUsage` and `runtimeReader`.
- Nothing was searched on the npm registry or GitHub: the AI SDK already covers the generic part, and everything else is platform code.
- Ported from Customer-Support at `5e75fe36`: `packages/core/src/contracts/engine.ts` (slimmed) and `packages/ai/src/tools/definitions.ts` with its test (the three kept tools only).
- Not ported: the engine loop, the model client, `model/types.ts`, `scripted.ts`, pricing.
- `docs/DECISIONS.md` has the line "reuse existing ... instead of port".

## Deviations

- The system text and the last-step note go to the SDK's `instructions` option, not `system`. In `ai` 7.1.1, `system` is marked `@deprecated Use instructions instead`. The last step's `prepareStep` sets both `toolChoice: 'none'` and the instructions with the note added.
- `runModelSteps` takes one extra optional field, `spent: { tokens }`, that `onStepEnd` adds to after each step. This lets a turn whose model fails mid-way still write the tokens it used, the same way `runAsk`'s `spent` works. Recorded in `docs/DECISIONS.md`.
- A kept tool called a second time in one turn records nothing and returns `status: rejected` to the model. `category` and `disposition` are required in `TurnAction`. The no-key stand-in never calls a tool, because the adapter's fixtures script `ai.ask`'s tools, which an inbox turn does not have. Recorded in `docs/DECISIONS.md`.

## Skipped

- None. No live model check is part of this step. With a key, `runModelSteps` builds the Anthropic model of `AI_MODEL` exactly as `liveTurn` does, and that path is unchanged.

## UI deferred

- None. This step has no screen.
