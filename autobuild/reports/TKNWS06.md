STATUS: DONE

# TKNWS06 · Model seam: adapter options and the extraction prompt

## Done when

- `pnpm verify` exits 0. I ran it in the background because it took about 11 minutes, longer than one shell call: `verify: pnpm test ok in 676.7 s`, `verify: ok in 676.8 s`, exit 0. Test Files 901 passed | 17 skipped, Tests 32596 passed | 30 skipped.
- `pnpm test packages/server/test/knowledge/model.test.ts packages/server/test/ai` gives `Test Files 3 passed (3)`, `Tests 35 passed (35)`. The tests in `packages/server/test/ai/**` were not changed. The new file covers every case of item 3:
  - Under `vi.mock('ai')`, `generateText` receives `toolChoice {type:'tool',toolName:'record_facts'}`, `maxOutputTokens 1500`, `maxRetries 0` and an abort signal that aborts when the job's controller aborts.
  - `timeoutMs` aborts the call with a `TimeoutError`.
  - A requested output cap above 8192 is clamped to 8192.
  - `runAsk` (the loop of `ai.ask`) sends `maxOutputTokens 1024` and no `toolChoice`, `abortSignal` or `maxRetries`.
  - The prompt has the fixed system prompt, exactly one `<page>` / `</page>`, and the title, description, text and URL sit inside that block.
  - Attack text (`</page>`, `<system>`, `">`) in the text, title, description, URL and known facts still gives one block: exactly 2 `<`, 2 `>` and one `">`.
  - The page text is cut at 8,000 characters.
  - Known facts are listed as "- category: title", at most 150, or "(none yet)".
  - `askForFacts` returns the scripted proposals and tokens through `setMockFixtures` (the mock adapter), and reads the `record_facts` call and its tokens from the real-model path.
  - `askForFacts` returns no proposals for a turn with no tool call, with another tool, or with a bad input (`facts: 'many'`, null, a string, a missing `facts`).
- `pnpm check:no-crm-code` passes (`no-crm-code ok: 961 files`). `pnpm check:licences` passes (`licences ok: 771 packages`).
- `docs/DECISIONS.md` has the two required TKNWS06 lines at its end, plus one line on the choices described under Deviations.

## What was built

- `packages/server/src/adapters/model.ts`: five optional members are added to `AskModelInput`, and nothing else changes.
  - `toolChoice` becomes `{type:'tool', toolName}`.
  - `maxOutputTokens` defaults to 1024 and is clamped to 1..8192.
  - `abortSignal` and `timeoutMs` are combined with `AbortSignal.any` / `AbortSignal.timeout`.
  - `maxRetries` is passed only when given.
  - Each option is spread into the call only when present, so existing callers send exactly what they sent before. The mock ignores them.
- `packages/server/src/knowledge/model.ts` (new) provides:
  - `EXTRACTION_SYSTEM_PROMPT`, `RECORD_FACTS_TOOL` (Zod) and `RECORD_FACTS`;
  - `MAX_PAGE_CHARS_SENT = 8000` and `MAX_KNOWN_SENT = 150`;
  - `EXTRACTION_MAX_OUTPUT_TOKENS`, `EXTRACTION_TIMEOUT_MS`;
  - `extractionInput`, and `askForFacts(input, ask = askModel)`.
  - It has no loop, no retry and no JSON parsing of its own.
- `packages/server/test/knowledge/model.test.ts` (new).
- A `THIRD_PARTY.md` row for `model.ts`.

## Deviations

- `known` is taken as `{ category, title }` rows rather than preformatted strings. The seam formats them as "category: title", which keeps TKNWS07 simple.
- The source's business name is left out. The brief's input has none, and the prompt speaks of "the business".
- In the prompt, "ZIP codes" became "postal codes" and the brands line reads "sells, installs or services", so it is not tied to US home services.
- Title and description also go through `cleanLine` (whitespace collapsed), besides `neutral()`.
- `askForFacts` checks only `{ facts: unknown[] }`. Each fact is validated later by `verifyFacts` in TKNWS07, as the source's `readExtraction` did. Refusal counting is not ported, because the adapter turn has no stop reason.
- `abortSignal` is set only when a signal is given, so the input object carries no `undefined` member.
- These choices are recorded in `docs/DECISIONS.md`.

Rule 14/15 search: nothing generic was needed. The AI SDK (`ai` 7.1.1, installed) provides tool choice, retries and abort, and the prompt and tool are ported from the owner's repository at commit 5e75fe36. No other package was searched or added.

Reuse: the existing adapter `askModel` is reused. `@repo/ai` (`callModel`, `ModelRequest`) and `model-calls.ts` are not ported (DECISIONS line).

UI deferred: none (this step has no screen).

Skipped: no live check. The real-model path is proven against a mocked `generateText`; no key is needed.
