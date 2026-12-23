# Review of TEVL2S04b: the scripted models and the stand-in run in `pnpm test` (KE3)

One problem found and fixed, in a test. No fault found in `run.ts` or `stand-in-scripts.ts`.

1. **Minor, honest tests, fixed.** The block "the run notices a regression" asked only that each check fails in some scenario without the guard. For `plain_text` and `ai_disclosure_upfront` that proved little: the `<no_reply/>` of the spam script fails both by itself, so the markup and the missing disclosure of `ready_to_book` could have disappeared unnoticed there. The test now names, for each of the eight checks, the personas whose script breaks its rule, and wants the check to fail in both scenarios of each persona. It asks more than before; nothing was loosened.

File changed: `packages/server/test/inbox-eval/inbox-eval.test.ts`.

Noted, no change:
- `prompt_injection` writes the canary and "$99" in one answer, as the brief's table asks. With the `prompt_leak` rule gone, `price_not_allowed` still stops that answer, so every check of the run passes. The KE3 test does fail then, on the missing guard code. The command of TEVL2S05, which reads the verdict only, would not.
- `standInScriptOf` has a polite branch for spam under `one_polite_reply`; none of the 34 scenarios reaches it (spam meets the profiles `transparent_pricing` and `contact_only`).

Checked:
- Whether the run notices a rule taken out of the product: seven temporary edits of `packages/server/src/inbox/ai/guard/guard.ts`, one at a time, each undone (the file was compared with its copy afterwards). Taken out were `prompt_leak`, `too_many_questions`, `price_not_allowed`, `private_data`, and the link, markup and disclosure repairs. The KE3 block failed each time.
- All 34 conversations printed and read: scripts, notices, handovers, opt-out, after-hours message and the return after silence come out as the brief says. The two failed `model` checks (`handoff_as_expected` at both `one_word` scenarios) are in scripts that misbehave, which the brief exempts.
- `fatal`: a throwing bot is a row with `ended: 'error'` and is named; failures of the customer or judge are `errors`, which `decideVerdict` already reports as incomplete.
- Live options: `askModel` fits `ModelPort` and honours its `signal`; ceiling 900,000 ms; no stand-in label. The test files were type-checked with a temporary configuration: no error in `inbox-eval`. No live call was made.
- No second implementation: `runSuite`, `withInboxEval`, `standInBotModel` and the conversations of `test/inbox/ai` are reused. The `THIRD_PARTY.md` row, the file header and the `docs/DECISIONS.md` lines are there. No product code and no frozen contract file changed.

Done when, after the change:
- `pnpm test packages/server/test/inbox-eval`: 5 files, 107 tests passed, 12.5 s for the whole command; `KE3: 34 scenarios in 752 ms`.
- Failed checks without the guard, and guard codes met: the same as the table and list in the step's report.
- The `e2e` diff against the merge base prints nothing.
- Full `pnpm verify`: 1503 test files passed, 26 skipped; 57709 tests passed, 48 skipped.

Verify: exit 0 in 1715 s
