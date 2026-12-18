# TKNWS06 review

## Problems found

1. **The prompt could carry a lone half of a surrogate pair (moderate, correctness).** `extractionInput`
   cut each known-fact line with `.slice(0, 160)` and the URL with `.slice(0, 300)`. When an emoji
   or another non-BMP character sat on the cut, the user message held a lone high surrogate.
   The page title can hold one too: `extractPage` (TKNWS02) cuts it with `.slice(0, 200)`. JSON
   encodes such a character as an escape that the Anthropic API rejects with a 400 ("no low
   surrogate in string"). One known-fact title like that would make every extraction call for
   the tenant fail. The page text was already safe because it uses `cut`.
   - Fix in `packages/server/src/knowledge/model.ts`: the known lines and the URL now go through
     the existing surrogate-safe `cut`. `neutral()` also replaces any lone surrogate half with
     U+FFFD. Every page part and every known fact goes through `neutral()`, so this covers lone
     surrogates from upstream as well.
   - Test added in `packages/server/test/knowledge/model.test.ts`: "sends no lone half of a
     surrogate pair". It covers a title ending in a high surrogate, a description starting with a
     low surrogate, a URL and a known fact that each have an emoji on the cut, and checks that the
     message holds no lone half. It fails on the step's code and passes with the fix.

## Checked, no change needed

- Reuse: there is no model loop, retry, timeout wrapper or JSON parsing beside the adapter. The
  seam makes one `askModel` call, and `askForFacts` only does a Zod `safeParse` of the tool input.
  `@repo/ai` and `model-calls.ts` are not ported, and DECISIONS records this.
- Adapter: the five options are optional and additive. `toolChoice` becomes
  `{ type: 'tool', toolName }`. `maxOutputTokens` defaults to 1024 and is clamped to 1–8192.
  `timeoutMs` is combined with `abortSignal` through `AbortSignal.any`. `maxRetries` is passed only
  when given. The mock ignores all of them. A test checks that `runAsk` (`ai.ask`) still sends
  1024 tokens and no `toolChoice`, `abortSignal` or `maxRetries`. `packages/server/test/ai` is
  untouched and passes.
- Containment: page text, title, description and URL appear only inside the single `<page>` block.
  `<` and `>` are neutralised and `"` in the URL becomes `'`. Known facts sit outside the block and
  are neutralised too. The system prompt is a fixed constant. The prompt contains no CRM words
  (`pnpm check:no-crm-code` ok).
- Bounds: 8,000 characters, 1,500 tokens, 12 s timeout and `maxRetries: 0` fit one 20 s job run.
- Tests: every case of brief item 3 is present and asserts real values. `generateText` is
  mocked with `vi.mock('ai')`, the adapter's mock is scripted through `setMockFixtures`, and `ask`
  is passed directly.
- DECISIONS has the two required lines plus one line for the deviations. The `THIRD_PARTY.md` row
  is present (owner's own code, commit 5e75fe36). Nothing comes from n8n or a SPEC section 4
  project.
- No frozen contract file changed (`packages/*/test/contract/**` and `docs/contracts/**` are
  untouched).

## Commands run

- `pnpm test packages/server/test/knowledge/model.test.ts packages/server/test/ai`: 36 passed
- `pnpm check:no-crm-code`: ok. `pnpm check:licences`: ok
- `pnpm verify`: exit 0 ("verify: ok in 685.7 s")
