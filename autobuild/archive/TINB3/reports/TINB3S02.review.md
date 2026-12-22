# TINB3S02 review

Reviewed: `git diff 446835756e15698c9ec8f701938d1345f5474921 6725c451c66135ef955517b416e536bb996cde0c`, measured against the brief `autobuild/steps/TINB3S02.md`. I also read the surrounding code: `auth/rate-limit.ts` (`countRequest`), `usage.ts` (`writeUsage` catches writer errors), `middleware/tenant-state.ts`, the `ai` 7.1.1 typings (`instructions`, `onStepEnd`, `prepareStep`, `toolChoice`), how `@ai-sdk/anthropic` 4.0.115 handles `toolChoice: 'none'` (it keeps the tools declared and sends Anthropic's native `none`, so history that holds tool_use blocks stays valid), and the source files `packages/ai/src/tools/definitions.ts`, `definitions.test.ts` and `packages/core/src/contracts/engine.ts` at commit 5e75fe36.

## Problems found

1. **Missing test for a claimed behaviour (minor).** The step's DECISIONS line and the `spent` deviation say that a turn whose model fails part-way through still writes the tokens it spent. No test covered this: the existing failure case fails on step 1, so it writes zero tokens. I added `a model that fails after a step still writes the tokens of the steps it ran` to `packages/server/test/inbox/ai/model.test.ts`. In it, step 1 makes a tool call, step 2 throws, and the test asserts the writer got `{ ai_requests: 1, ai_tokens: 15 }`. It passes, and the code did not need to change.

## Checked, no change needed

- **`runModelSteps`:**
  - It makes one `generateText` call with `stopWhen: stepCountIs(maxSteps)`, the adapter's `MAX_OUTPUT_TOKENS`, and the caller's tools, which carry their own `execute`.
  - `prepareStep` sets `toolChoice: 'none'` and adds the last-step note on the step at index `maxSteps - 1`, which is the sixth step.
  - The model is chosen in this order: the test seam, then the Anthropic model (`anthropicModel` is shared with `liveTurn`), then the `MockLanguageModelV4` stand-in.
  - `askModel` and its mock are unchanged.
- **The move:** `countDaily` and `DEFAULT_DAILY_REQUESTS` were moved unchanged to `ai-limit.ts` and are re-exported from `procedures/ai.ts`. `packages/server/test/ai/**` is untouched and passes.
- **`inboxModelTurn`:**
  - The limit is checked before the model is asked.
  - `InboxAiLimitError` has the code `ai_limit`.
  - Usage is written in `finally`. A failing writer cannot hide the model's error, because `writeUsage` catches its own errors.
  - The file documents that the function is never called inside a transaction.
- **Tools:**
  - The tools are faithful to the source: same descriptions, same schemas (`text` is trimmed with min 1), and the same result texts.
  - No schema has an id field, and extra keys are stripped.
  - Bad input never records an action. The SDK turns it into a tool-error result, and the test proves this end to end.
  - Each tool records once per turn, and parallel calls are safe because nothing is awaited between the check and the push.
  - `extra` cannot replace a kept tool.
- **Contract:** the types match the brief, and the model never sees or returns a record id.
- **Tests:** every test is honest. They use the SDK's real loop with `MockLanguageModelV4`, and nothing that is being proven is mocked away. The two test files together ran in about 6 s.
- **Licences:** `THIRD_PARTY.md` has rows for `contract.ts`, `tools/definitions.ts` and `tools.test.ts`, with the source URL, branch, commit and "owner's own code". `model.test.ts` and the other new files are new code. Nothing was copied from n8n or the SPEC section 4 projects.
- **No duplicates:** the step reuses the existing AI SDK, `countDaily`, `UsageCounters`/`writeUsage` and `runtimeReader`, and does not port the source's engine loop.
- **No frozen contract file** (`packages/*/test/contract/**`, `docs/contracts/**`) was changed.

## Notes for later steps (no change made)

- When `runtimeReader().get` returns null (no `tenant_runtime` row), `inboxModelTurn` falls back to the default limit of 200 and runs anyway. The reply job (TINB3S06) should refuse a missing or inactive tenant before it calls the model.
- With no key, the stand-in answers "Thank you for your message." when no fixture matches, as the brief requires. A deployment without `ANTHROPIC_API_KEY` would send that text to customers once TINB3S06 wires up sending.

## Commands run

- `pnpm test packages/server/test/inbox/ai/model.test.ts packages/server/test/inbox/ai/tools.test.ts packages/server/test/ai`: 4 files, 40 tests passed.
- `pnpm check:licences`: `licences ok: 770 packages`. `pnpm check:no-crm-code`: `no-crm-code ok: 949 files`.
- `pnpm verify`: exit 0, `Test Files 892 passed | 17 skipped (909)`, `Tests 32566 passed | 30 skipped (32596)`.
