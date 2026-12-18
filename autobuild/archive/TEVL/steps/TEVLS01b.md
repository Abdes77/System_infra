# TEVLS01b · askModel: optional structured output, output-token limit, usage and model (additive)

## Outcome

The platform model adapter `askModel` (`packages/server/src/adapters/model.ts`) can serve the
evaluation toolkit's simulated customer and judge, so `@erp/ai-evals` needs no model adapter of
its own (owner's decision of 17 December 2026: reuse the platform adapter, design part 37 M4,
builder rule 14). The change is **additive only**: every existing call (`procedures/ai.ts`, the
read-only chat) behaves exactly as before, and every existing test passes unchanged.

Add to `AskModelInput`, all optional:
- `output?: z.ZodType` — the live path passes `output: Output.object({ schema: output })` to
  `generateText` (AI SDK structured output, no parsing of our own) and returns the parsed value as
  `object`; a `NoObjectGeneratedError` propagates. The mock path returns the matching fixture
  step's new optional `object` (add `object?: unknown` to `MockStep`), or no `object`.
- `maxOutputTokens?: number` — default stays `MAX_OUTPUT_TOKENS` (1,024).
- `signal?: AbortSignal` — passed to `generateText` as `abortSignal`.

Add to `ModelTurn`, all optional: `object?: unknown`; `usage?: { input: number; output: number }`
(live: `result.usage.inputTokens`/`outputTokens`; mock: the estimate split by side); `model?:
string` (live: `result.response.modelId`; mock: `'mock'`).

Then `askModel` is assignable to `ModelPort['turn']` of `packages/ai-evals/src/ports.ts` (TEVLS01):
prove it in `packages/ai-evals/test/ask-model-binding.test.ts` with a type-only and a runtime use
of `import { askModel, setMockFixtures } from '../../server/src/adapters/model.ts'` (a test may
cross the package boundary; `src` never does): `const port: ModelPort = { label: 'askModel', turn:
askModel }` typechecks (the package's tsconfig includes `test`), and with `ANTHROPIC_API_KEY`
stubbed empty a turn with `output` returns the fixture's `object`.

Write one line at the end of `docs/DECISIONS.md`: `- TEVLS01b: reuse existing askModel …` saying
what was added and that nothing existing changed.

## Read

- `packages/server/src/adapters/model.ts`; `packages/server/test/ai/model.test.ts` (the pattern:
  the live path against a stubbed `fetch` that answers like the Anthropic API, no network)
- `packages/ai-evals/src/ports.ts` (TEVLS01)
- `packages/server/node_modules/ai/docs/03-ai-sdk-core/10-generating-structured-data.mdx`
  (`Output.object`, `NoObjectGeneratedError`)

## Owns

- `packages/server/src/adapters/model.ts` (additions only), `packages/server/test/ai/model.test.ts`
  (new cases only), `packages/ai-evals/test/ask-model-binding.test.ts`, one `docs/DECISIONS.md` line

## Do not change

- `packages/ai-evals/src/ports.ts` (if `askModel` cannot be made assignable additively, say why under
  Deviations instead of changing the port); `packages/server/src/procedures/ai.ts`; existing test
  cases; `vitest.config.ts`; frozen contract files; `e2e/**`.

## Done when

While working, run the two test files below and `pnpm --filter @erp/server typecheck`,
`pnpm --filter @erp/ai-evals typecheck`; run `pnpm verify` once, last.

- `pnpm verify` exits 0
- `pnpm test packages/server/test/ai/model.test.ts packages/server/test/ai/ai.test.ts` passes: every
  existing case unchanged, plus new cases: live path with `output` (stubbed fetch) returns `object`,
  `usage`, `model`; a reply that does not match the schema rejects with `NoObjectGeneratedError`;
  `maxOutputTokens` and `signal` reach the request; the mock returns a fixture `object`
- `pnpm test packages/ai-evals/test/ask-model-binding.test.ts` passes
- `git diff -U0 HEAD -- packages/server/src/adapters/model.ts` removes no existing behaviour (lines
  changed only to add the optional parameters)
- `grep -q '^- TEVLS01b:.*reuse existing askModel' docs/DECISIONS.md`

## Out of scope

- Any other server file; a provider other than Anthropic; streaming. No live key: tests use the
  stubbed fetch and the mock only. This step touches the platform model adapter only, not tenant
  isolation, sign-in or permissions.
