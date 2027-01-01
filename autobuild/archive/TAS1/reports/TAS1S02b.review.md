# TAS1S02b · Review

One small thing found and changed; no MUST.

## Found

1. **Low, changed.** `packages/api-contract/src/schemas/assistant.ts`, the comment of `code` in `assistantTurnSchema` said "Why the turn ended as it did". A turn that is still `working` can carry the code `declined` (the check `assistant_turns_code_check` of migration 4610, TAS1S02e, TAS1S03b), so a screen that took any `code` for an end would be wrong. The comment now says so. No shape changed, so no new test.

## Seen, left as it is

- `docs/ARCHITECTURE.md`, "Answer parts", still says an `AnswerPart` is `text`, `record`, `table` or `chart`. It lacked `proposal` before this step and now lacks `page` too. Still right for `page` in what `ai.converse` answers today; the step that first writes a `page` part should correct it.
- `partKinds` of `packages/server/test/ai-eval/case.ts` does not name `page`, so an evaluation case cannot ask for one yet. The file is not among the step's paths and nothing makes the part; the step that adds the display tool adds it (`docs/HOWTO.md`, "Add a component to answers").
- `isBegun` in `packages/server/src/ai/proposals.ts` does not count `running`. No code writes that state yet; TAS1S06a owns the change.
- A text over 8,000 plain characters gives two issues at `text` (`too_big` and `too_long`). Harmless: both refuse.
- The step's commit also holds `autobuild/archive/TAS1/wip/TAS1-draft-s02c/**` and `autobuild/archive/TAS1/wip/TAS1-next-briefs/**`, drafts for later steps. They are not in the builder's report and not part of this step's code; not touched and not reviewed.

## Checked

- Names, order and limits of `assistant.ts` against the block in the brief, one by one: all equal, all exported through `schemas/index.ts`.
- The reason given for the extra length check: with the installed Zod 4.6.7, `max(8)` accepts 8 emoji (16 units). True. The column's `char_length(text) <= 8000` takes every text the schema takes.
- States against the checks of migrations 4610 and 4611: the same sets.
- Present answers: nothing makes a `page` part or writes `running` or `unknown`; `checkDisplayCall` cannot return a `page`. The chat block and the runtime use only text parts, so today's answers are taken as before. A stored `running` or `unknown` proposal would be refused `not_open` at confirm and dismiss.
- `AskPart` and `AnswerPart` are held equal by the unchanged type test in `packages/runtime/test/data/ask.test.tsx`.
- Tests: each "Done when" limit is asserted on both sides of its edge; the only present test file changed is the helper `ai-eval/runner.ts`, which reads nothing again for a `page`.
- No second implementation, no procedure, no feature key, no protected path changed, nothing copied (no `THIRD_PARTY.md` row needed), no frozen contract file changed.

## Run

- Before the change: `packages/api-contract/test`, `ask.test.tsx`, `packages/blocks/test/chat`, `ai/parts.test.ts`, `ai-eval`: 21 files, 539 tests passed.
- After the change: `assistant-turn.test.ts`, `ask.test.tsx`, `ai/actions.test.ts`, `ai/parts.test.ts`: 4 files, 125 tests passed.
- After the change: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify`, as the brief says. The builder's log ends with `VERIFY-END exit 0 in 2081 s`; it is older than the changed comment.
