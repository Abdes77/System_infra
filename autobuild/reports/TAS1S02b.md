STATUS: DONE

# TAS1S02b · The shapes of a turn

Built: `packages/api-contract/src/schemas/assistant.ts` (constants, `assistantSendSchema`, `assistantTurnIdSchema`, `assistantTurnSchema`, the four types), exported from `schemas/index.ts`. In `schemas/ai.ts` the part `page` and the proposal states `running` and `unknown` (last). `AskPart` in `packages/blocks/src/hooks.ts` mirrors both. No procedure, no feature key, no text, no change under `contract/`.

## Done when

1. `assistant-turn.test.ts` proves the limits, ranges, unknown members, `spoken`, the empty text, the `page` part and both new states.
   Command: `pnpm exec vitest run packages/api-contract/test packages/runtime/test/data/ask.test.tsx packages/blocks/test/chat packages/server/test/ai/parts.test.ts packages/server/test/ai/actions.test.ts packages/server/test/ai-eval`
   Output: `Test Files  22 passed (22)`, `Tests  613 passed (613)`
2. The named suites pass; no present test needed a change of what it expects. Same command. The only file changed under a present `test` folder is `packages/server/test/ai-eval/runner.ts`, a helper: `readAgain` reads nothing again for a `page` part. `ask.test.tsx`, unchanged, still holds `AskPart` and `AnswerPart` equal.
3. The commands pass:
   - `node tools/verify.mjs --only typecheck`: exit 0
   - `node tools/verify.mjs --only lint`: exit 0
   - `node tools/verify.mjs --only check`: exit 0
   - the full `pnpm verify`, log `.tmp/tas1/verify-TAS1S02b.log`, nothing edited after it started:

Verify: exit 0 in 2081 s

## What present answers hold

- `ComponentPart` leaves `page` out, so `checkDisplayCall` and `answerPartsOf` cannot make one. No code writes `running` or `unknown`.
- `ai/proposals.ts` and `packages/runtime/src/data` needed no edit: the types follow the schema. The chat block has no `switch` over the kinds or the states (it draws the answer's text), so it shows nothing for `page` and no case was added. The server refuses to confirm or dismiss a `running` or `unknown` proposal as `not_open`, with the code that was there.

Deviations:
- `text` is held to 8,000 UTF-16 units as well as Zod's `max`. The installed Zod 4.6.7 counts code points (8,000 emoji, 16,000 units, would pass), while `from` and `to` are units of at most 8,000: a longer text would have places no range can name. For text without characters outside the basic plane nothing differs. Line in `docs/DECISIONS.md`.
- The brief says "strict" of the send object only; its inner objects and `assistantTurnIdSchema` are strict too. The answer is not strict, like its neighbours. Line in `docs/DECISIONS.md`.
- `answerPagePartSchema` is exported beside the other part schemas; the brief names only the union's new member.
- The full run took 2,081 s, more than the 17 to 27 minutes the brief gives.

Skipped: none.

Rule 14: nothing searched and nothing copied, as the brief says; Zod schemas on the pattern of `schemas/ai.ts`.

Reuse: `answerPartSchema` is the part of a turn's answer, no second one. `message` repeats the four members of the inline output of `ai.converse`, because `contract/**` may not change in this step and exports no schema for it.
