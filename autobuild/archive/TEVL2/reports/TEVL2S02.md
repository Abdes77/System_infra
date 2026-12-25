STATUS: DONE

# TEVL2S02: the inbox's reply turn on an in-memory conversation (`inbox.reply`)

Files: `packages/server/test/inbox-eval/{bot,turn-store,stand-in,seed}.ts`, `bot.test.ts`; `@erp/ai-evals` as development dependency of `@erp/server` (`packages/server/package.json`, `pnpm-lock.yaml`); three lines at the end of `docs/DECISIONS.md`. Nothing under `packages/server/src`, `packages/ai-evals`, `test/inbox` or `e2e/` changed.

## Done when

1. Full verify: see the `Verify:` line at the end (detached, common file section 1, log `.tmp/tevl2-verify-TEVL2S02.log`). Before it, side by side: `pnpm typecheck` 0, `pnpm lint` 0, `pnpm check` 0.
2. `pnpm test packages/server/test/inbox-eval/bot.test.ts`: `Tests 25 passed (25)`. Where each case is:
   - plain answer with tokens, usage and model; own system text and customer lines as data; no fact of the persona's truth in the prompt; history cut; unknown channel (`EvalConfigError`): "the turn of the inbox"
   - the three kept tools; a price not listed, a prompt dump and a stranger's address (notice text, `handoff`, `notice`, guard code); `<no_reply/>`; the daily limit: "the actions of a turn"
   - STOP, a later message, START, then a question answered with the disclosure (played through `runConversation`); after hours with `auto_reply` and `silent`; a follow-up turn: "without a model call"
   - a model slower than the budget: "the time of the model" (transcript ends `error`, `TimeoutError`)
3. Two conversations at once: "never see each other's script, tools or usage" holds every model step until the other conversation reached the same step. Checked by mutation: with one shared variable instead of the `AsyncLocalStorage` store the case fails (1 failed, 24 passed); restored, it passes. Seams back after `withInboxEval`, also when `run` throws: "sets the seams for the run and puts every one back, also when the run throws".
4. No key: "with no key a live run is refused and nothing is asked" (`EvalConfigError`, `run` never called, also with a model left in the seam).
5. `docs/DECISIONS.md` ends with the line `- TEVL2S02: reuse existing decideTurn of inbox/ai/reply/generate.ts instead of port of the source's sandbox engine and dry run: ...`.
6. Under 20 s: vitest `Duration 7.89s`, global setup included (15.79 s in an earlier run whose setup closed 2,473 old test tenants).

Also checked: the four non-test files load under `tsx` without `vitest`; a one-off `tsc` over the folder shows no error in it (one missing test field was found this way and repaired; two errors remain in the untyped template import of `test/inbox/support.ts`, not of this step).

## Existing code used

`decideTurn`, `optOutWordOf`, `CHANNEL_CAPABILITIES`, `inboxText`, `findTurnTool`, `REPLY_MODEL_BUDGET_MS`, `stepsModelReady`; the test helpers `callTools`, `say`, `settingsWith`, `inboxTenant`, `grantFeatures`; `@erp/ai-evals`. Nothing was ported or copied, so there is no `THIRD_PARTY.md` row. No search for outside code: platform-specific glue (rule 14).

Deviations:
- START and more text in one customer turn: the brief does not name this case. The reply holds the confirmation, a blank line and the model's answer to what follows the word, because the inbox sends both; read back, it counts as a `system` and an `ai` message. Recorded in `docs/DECISIONS.md`.
- `withInboxEval` takes an optional `route` (default `default`), needed for `stepsModelReady(route)`. It refuses a second run beside it, and the bot refuses to answer outside it. Recorded in `docs/DECISIONS.md`.
- The step listener of the adapter cannot be read, only set. After `withInboxEval` none is installed, which is the state before it unless a caller had set its own.
- The budget test shortens `AbortSignal.timeout` for the value `REPLY_MODEL_BUDGET_MS` to 50 ms by a spy, and checks that this value was asked for; a real wait takes 15 s.
- Different from production by the brief's own definition of `unanswered` (last customer turn only), and named in the header of `bot.ts`: a message the inbox stayed silent on after hours is history on the next turn here, while the reply job still counts it as unanswered.

Skipped: none in this step. No live model call was made, as the track asks; the live command is TEVL2S05's.

Verify: exit 0 in 1384 s
