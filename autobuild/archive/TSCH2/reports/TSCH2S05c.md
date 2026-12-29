STATUS: DONE

# TSCH2S05c: booking part of the prompt, prompt-version rule, reply-job run of the tools

## Done when

Verify: exit 0 in 1682 s

1508 test files passed (28 skipped), 57771 tests passed (50 skipped). Run in the background to its end after the last code
change (`.tmp/tsch2-verify.log`); only this report and one line of `autobuild/FINDINGS.md` changed after it.

- `pnpm test packages/server/test/schedule packages/server/test/inbox/ai`: 32 files passed, 618 tests passed;
  `ai-prompt.test.ts` (7 tests) among them, TINB3's prompt tests unchanged.
- `pnpm check:no-crm-code`: `no-crm-code ok: 1438 files`.
- `node tools/verify.mjs --only lint`: `pnpm lint ok`. `--only check`: `check ok`. Typecheck: `pnpm typecheck` 39 of 39 tasks, and
  again inside the full verify.

New test time: 1.8 s

(vitest JSON reporter, `ai-prompt.test.ts`, its file span.)

## What was built

- `prompt/build.ts`: `PromptPart`, `RenderOptions.parts`; parts stand in name order after the core text, before the playbook
  and business blocks; a malformed or repeated name throws. `promptVersion` is `turnPromptVersion()` plus `:name.hash8` per part.
  Without parts the system text, messages and version are as before.
- `tools/providers.ts`: `TurnToolProvider.promptPart`; `providedForTurn` answers the tools and the parts of the providers that
  gave at least one tool; `providedTools` keeps its signature.
- `tools/schedule.ts`: the `schedule` part.
- `reply/generate.ts`: the tools are gathered before the prompt is built, which gets their parts. `reply/job.ts` and
  `reply/commit.ts` are unchanged.
- `test/schedule/ai-prompt.test.ts`: presence, position, the version rule, the 64-character bound over every listed provider,
  and the two-message booking conversation through `runReply`, with the tenant without `schedule.core` beside it.

Reuse: `buildTurnPrompt`, `turnPromptVersion`, `renderFingerprint` and the provider list are extended; no second builder or
version scheme. No registry search: this is platform code. No text ported (the source's core prompt has booking guidance only
in its routing paragraph), so no `THIRD_PARTY.md` row.

Deviations: none.

Skipped: none.

UI deferred: none.

Flakes and timings: `autobuild/FINDINGS.md` TSCH2-05c-1 (full verify 1682 s).
