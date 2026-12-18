# TEVLS01b review

## Problems found

1. **Correctness, medium: a turn that combined `output` and `tools` threw instead of returning its tool calls.**
   `liveTurn` read `result.output` whenever `input.output` was set. In AI SDK 7.1.1, `generateText`
   resolves the structured output only when the last step did not end in tool calls. So when the
   model called a tool, `result.output` threw `NoOutputGeneratedError` and the tool calls were lost.
   That breaks the port's contract ("a text, tool calls or a structured answer") for any eval model
   that is given both tools and a schema. The step's comment also had the mechanism wrong: a reply
   that does not match the schema makes `generateText` itself reject with `NoObjectGeneratedError`,
   not the later read of `result.output`.
   Fix in `packages/server/src/adapters/model.ts`: read `result.output` only when the turn made no
   tool calls, and correct the comment. Only lines this step added were touched, and existing
   callers (which pass no `output`) behave exactly as before.
   New test in `packages/server/test/ai/model.test.ts`: "live: with output and tools, a turn that
   calls a tool returns its tool calls and no object". Against the step's original code it fails
   with `AI_NoOutputGeneratedError`. With the fix it passes.

2. **Honest tests, low: the `signal` assertion was weak.**
   The test only checked that the fetch got some `AbortSignal`. The same test now also aborts the
   caller's controller and asserts that the request's signal becomes aborted, which proves the
   caller's signal reaches the request.

## Checked, no change needed

- Additivity: the mock's `tokens` total is the same for existing calls (it is split into input and output parts with the same sum). The default limit stays 1,024. `procedures/ai.ts` reads only `text`, `toolCalls` and `tokens`, so the extra `usage` and `model` fields have no effect on it.
- `ModelPort` binding: the test file contains a typed `const port: ModelPort = { label: 'askModel', turn: askModel }` and makes a runtime mock turn that returns the fixture `object`. `src` does not import across the package boundary.
- The `docs/DECISIONS.md` line is present and matches the grep.
- Security: nothing is copied, so `THIRD_PARTY.md` needs no row. No secrets were found. The step does not touch tenant isolation, sign-in or permissions. No frozen contract file changed.

## Commands run

- `pnpm test packages/server/test/ai/model.test.ts packages/server/test/ai/ai.test.ts packages/ai-evals/test/ask-model-binding.test.ts`: 27 tests passed.
- `pnpm --filter @erp/server typecheck` and `pnpm --filter @erp/ai-evals typecheck`: clean.
- `pnpm verify`: exit 0 ("verify: ok in 1074.1 s").
