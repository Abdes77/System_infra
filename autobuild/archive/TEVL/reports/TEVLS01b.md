STATUS: DONE

Done when:
- `pnpm verify`: exit 0 ("verify: ok in 869.9 s"; the first run failed on a biome import order and on the ai-evals "node environment first line" check for the new test; both fixed, then re-run green).
- `pnpm test packages/server/test/ai/model.test.ts packages/server/test/ai/ai.test.ts`: passes; existing cases unchanged, 4 new cases (mock fixture `object`/`usage`/`model: 'mock'`; live `output` returns `object`, `usage` {21,9}, `model`; `maxOutputTokens` 77 reaches `max_tokens` and `signal` reaches the fetch request; non-matching reply rejects with `NoObjectGeneratedError`; default limit 1024 with no `object`).
- `pnpm test packages/ai-evals/test/ask-model-binding.test.ts`: passes (typed `const port: ModelPort = { label: 'askModel', turn: askModel }`, runtime turn with `output` returns the fixture `object`, ANTHROPIC_API_KEY stubbed empty).
- `pnpm --filter @erp/server typecheck` and `pnpm --filter @erp/ai-evals typecheck`: clean.
- `git diff -U0 HEAD -- packages/server/src/adapters/model.ts`: the removed lines are only the import list (adds `Output`), the `spent` computation (split into input/output parts, same sum) and `maxOutputTokens: MAX_OUTPUT_TOKENS` (now `input.maxOutputTokens ?? MAX_OUTPUT_TOKENS`); no behaviour removed.
- `grep -q '^- TEVLS01b:.*reuse existing askModel' docs/DECISIONS.md`: ok.

Searched/used: no new package; AI SDK `Output.object` and `result.output` (throws NoObjectGeneratedError) used as the brief says.

Deviations: the mock's `tokens` also counts the estimate of a fixture `object` (only when `output` is given), so `usage.input + usage.output === tokens`; existing calls are unchanged. Biome reformatted the import order in the two touched files.

Skipped: none (no live key needed).
