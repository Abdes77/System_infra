# Review of T13FS02aa (re-applies T13FS02a: the AI step's call)

No changes needed.

What I checked (diff cd895ccf..5614e509: `packages/server/src/workflows/ai-step.ts` new,
`packages/server/src/adapters/model.ts` +18 lines, `packages/server/test/workflows/ai-step-call.test.ts`
new, `packages/server/test/ai/model.test.ts` cases added, the step report, `autobuild/state.json`):

- Correctness of `ai-step.ts` against the brief: the system text per kind (frame, data-not-rules,
  no tools, answer only; every option listed for `choice`; digits/`-`/`.` for `number`; the limit
  for `text`, its own or `AI_STEP_LIMITS.defaultMaxChars`). The tag regex `<(\s*\/?\s*instruction)\b`
  (case-insensitive, global) neutralises every listed variant (`</ INSTRUCTION >`,
  `<instruction x="1">`, `</Instruction\n>`, an unclosed `</instruction`) by escaping the `<`, and
  leaves `<instructions>` alone. `aiStepAnswerOf`: `max_tokens` invalid for every kind; exact,
  case-sensitive option after trim; `^-?\d+(\.\d+)?$` (ASCII digits, no `u` flag) and finite, `-0`
  kept as 0; text trimmed, non-empty, cut by code points (no surrogate split).
  `askAiStep`: input cap counted in code points, `too_large` with no call and zero spend; one
  `aiStepHooks.ask` call, task `workflow.step`, `maxOutputTokens` only for `text`
  (task's + ceil(maxChars/2); the adapter's `MAX_OUTPUT_TOKENS_CAP` of 16,000 applies); refusal ->
  `ai_declined`; invalid -> `ai_invalid_output`; `APICallError` 4xx except 408/409/429 ->
  `ai_request_refused`; everything else (429, 5xx, `ModelUnavailableError`, abort) propagates; the
  raw `text` is in both arms.
- Adapter additions are additive only: `AskTextInput.abortSignal` passed to `runTurn` exactly as
  `askModel` does (combined by `callSignal`); `textModelReady` is false on the stand-in
  (`liveMode()` false), `euConfigured()` on `eu`, and on `default` the key plus `AI_MODEL` or the
  task row's own model (`turnSettings`). The stand-in's echo cannot be reported as ready.
- Interfaces exported as the brief lists for T13FS02b/T13FS03 (`askAiStep`, `aiStepSystem`,
  `aiStepUser`, `aiStepAnswerOf`, `aiStepHooks` with `ask/ready/writeUsage/now`, `AiStepResult`,
  `textModelReady`).
- Tests are honest: they assert exact results and call arguments, cover every "Done when" edge
  (surrounding spaces, case-different option, `1,000`, `-3.5`, empty text, cut at maxChars and at
  2,000, surrogate pair at the cut, `max_tokens` per kind, `too_large` without a call, refusal, 400,
  429 and both `ModelUnavailableError` reasons, `maxOutputTokens` for text and not choice/number);
  the abort test uses a stubbed fetch through the live adapter path, not a mock of `askText`.
- Scope: nothing changed under "Do not change" (engine steps, `codes.ts`, `packages/workflow/**`,
  `packages/config/**`, `test/ai-eval/**`, frozen contract files, `e2e/**`, `tools/**`). No frozen
  contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed. The six `T13FS02a:`
  DECISIONS lines exist (docs/DECISIONS.md lines 4079 to 4084). No own AI harness (the call is the
  adapter's `askText`, AI SDK inside). No new UI. No secrets.
- Licences: nothing copied from elsewhere; no `THIRD_PARTY.md` row needed.

Commands run:
- `pnpm test packages/server/test/workflows/ai-step-call.test.ts packages/server/test/ai/model.test.ts`:
  `Test Files 2 passed (2)`, `Tests 86 passed (86)`.
- `npx tsc --noEmit -p packages/server`: no errors.
- `npx biome check` on the four changed source and test files: `No fixes applied.`
- `pnpm check`: `check ok: ... ai-tasks, selftest`.
- The full `pnpm verify` was not run: the brief marks this step `skip_verify` (it runs at T13FS04
  and at the track's closing).
