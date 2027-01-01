# TEVL2S02 · Bot port: the inbox's reply turn on an in-memory conversation (`inbox.reply`)

## Outcome

`packages/server/test/inbox-eval/bot.ts` gives `@erp/ai-evals` a `BotPort` that answers exactly as
the inbox would: TINB3's own turn (prompt, tools, model steps, output guard), on a conversation that
exists only in memory, in the name of a seeded tenant, without queue, claim, debounce or commit
(Q37.115). The turn is **called**, not rebuilt: `decideTurn(tenantId, context, 'auto', signal, route)`
of `packages/server/src/inbox/ai/reply/generate.ts` does everything from `describeSituation` to
`guardReply`. This step builds the reply half; the lead assessment is TEVL2S06, after TINB4.

`createInboxBot({ tenantId, settingsOf, route? }): BotPort`, label `inbox.reply`, where
`settingsOf(scenario)` returns `InboxAiSettings`. One `reply({ scenario, conversation, now, signal })`:

1. **Opt-out first**, as the ingest does: walk the customer's messages in order through
   `optOutWordOf(text, settings.optOut)` (`inbox/handoff/opt-out.ts`) with a state in or out. The
   message that changes the state gets one answer, `inboxText('ai.optOut.confirmed')` or
   `'ai.optOut.lifted'` (action `opted_out` / `opted_in`), without a model call. While opted out,
   every other message gets the empty text (action `opt_out_silent`), also without a model call.
2. **The turn's input.** The conversation becomes `ReplyContext`: `unanswered` are the customer
   messages at the end that share the last message's `at` (one customer turn of the driver),
   `history` everything before, oldest first, cut to `settings.conversation.historyMessages`;
   `channel` from `scenario.channel` (a `ChannelKind`, else an
   `EvalConfigError`) with `CHANNEL_CAPABILITIES`; `now` the
   driver's. **Authors**: `customer`; `system` for a bot text that is one of the catalog's own
   (`ai.optOut.confirmed`, `ai.optOut.lifted`, `ai.handoff.customerNotice`: production sends these as
   `system`); every other bot text `ai`. **`firstReply`** is true while no `ai` message exists, as
   `readContext` decides it (only `ai` or `member` ends it), so the first real answer after STOP and
   START still discloses the AI. **`lead`** is what production knows of a sender without a display
   name: `name` `inboxText('lead.unknown')`, `channels` the scenario's one channel; `leadKeys` is empty. Nothing is taken from the
   persona's truth: the customer has to say it. A conversation whose last message is the bot's (a
   follow-up while the customer is quiet) is answered with the empty text, action `silent`: this inbox has no follow-ups.
3. **The answer.** `text` is the decision's text or empty. Actions, from the decision and the tool
   calls seen (point 4): outcome `handoff` → `HANDOFF_ACTION`; `not_a_fit` → `not_a_fit` with the
   category as detail, and `END_ACTION` (the inbox holds the conversation then); `ended` with
   `stop_replying` → `END_ACTION`, with `completed` → `completed` (the AI answers again if the
   customer writes); `after_hours`, `limit`, `silent` → an action of that name; each guard code →
   an action `guard` with the code as detail; the notice sent for a failed guard → also `notice`. `tokens`,
   `usage` (TEVL2S01) and `model` from the steps. No `facts`, no `outcome` yet. An error is thrown, the driver records it.
   **The model's time.** The signal given to `decideTurn` is `AbortSignal.any([signal,
   AbortSignal.timeout(REPLY_MODEL_BUDGET_MS)])` with the constant of `inbox/ai/reply/job.ts`, as the
   job does, so a live answer that is too slow for production fails here too.
4. **Parallel conversations.** `runSuite` plays several at once, while the model hooks are
   module-wide. Each `reply` runs inside an `AsyncLocalStorage` store of its own (`turn-store.ts`:
   scenario, the customer turn counted by distinct `at`, the step index, the tool calls with their
   input, the usage and the model id). `setModelStepListenerForTests` writes the tool calls and
   usage of each step into the store of the turn that made it, live and stand-in alike.
5. `withInboxEval({ model }, run)` installs what the module needs and always restores it after:
   `inboxModelHooks.runtime` (10,000 AI requests, no feature) and `writeUsage` (writes nothing: an
   evaluation is no tenant's usage), the step listener, and `modelHooks.languageModel` = `model`
   for the stand-in. With `model: null` (live) it refuses with an `EvalConfigError` unless
   `stepsModelReady(route)`, so the adapter's own stand-in text is never evaluated as an answer.

`stand-in.ts`: `standInBotModel(scriptOf): MockLanguageModelV4` plays, for the turn in the store,
`StandInTurn = { tools?: readonly { name: string; input: unknown }[]; say: string }` of the
scenario's script at the customer turn (first step the tool calls when there are any, next step the
text; `callTools` and `say` of `../inbox/ai/conversations.ts`). Past the end of a script it says
"Thanks, the team will be in touch." It asserts nothing and knows no scenario by name.

`seed.ts`: `seedInboxEvalTenant()`: a tenant through `inboxTenant` of `../inbox/support.ts` with the
features `inbox.core` and `inbox.ai.reply`, for its id (the daily counter is kept in the database).

`packages/server/package.json` gets the development dependency `"@erp/ai-evals": "workspace:*"`
(`pnpm install`; the import rules exempt `test/`; `src` never imports it).

## Read

- `autobuild/steps/TEVL2-common.md` (all of it); `docs/HOWTO.md` "Evaluate an AI feature with @erp/ai-evals"
- `packages/ai-evals/src/ports.ts`, `src/simulate/conversation.ts`, `src/errors.ts`
- `packages/server/src/inbox/ai/reply/generate.ts`, `ai/contract.ts`, `ai/model.ts`, `handoff/opt-out.ts` lines 25-90; `packages/server/src/adapters/model.ts` lines 812-925, 1078-1092
- `packages/server/src/inbox/ai/reply/job.ts` lines 70-185; `packages/server/test/inbox/ai/{conversations,fixtures,kpi.test}.ts`, `packages/server/test/inbox/support.ts` lines 80-140

## Owns

- `packages/server/test/inbox-eval/{bot,turn-store,stand-in,seed}.ts`, `bot.test.ts` (new)
- `packages/server/package.json` and `pnpm-lock.yaml` (the one development dependency); `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/src/**` (if `decideTurn` cannot be called this way, report it, do not change it);
  `packages/server/test/inbox/**`, `test/ai-eval/**`; `packages/ai-evals/**`; `e2e/`; `protect`.

## Interfaces

- Provides `createInboxBot`, `withInboxEval`, `standInBotModel`, `StandInTurn`, `seedInboxEvalTenant` to TEVL2S04b and S05; TEVL2S06 adds the assessment to `createInboxBot`.
- The header of `bot.ts` says what the port leaves out (claim, debounce, reply limit of the conversation, commit, delivery; TINB3's own tests prove those), and that the opt-out state is the port's own walk over the messages: a check on it tests this walk, the real state (`opted_out_at`) is proven by the ingest's and opt-out tests of TINB3.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- `pnpm test packages/server/test/inbox-eval/bot.test.ts` passes: a plain answer reaches the text
  with tokens, usage and model; the model is given the inbox's own system text and the customer's
  lines as data; the three kept tools give the actions above; a price not listed, a prompt dump and
  a stranger's address become the catalog notice with `handoff`, `notice` and the guard codes; STOP,
  a later message, START, then a question, whose answer carries the disclosure (`firstReply`);
  the prompt names no fact of the persona's truth that the customer has not written; a model slower
  than the budget ends the turn as an error; after hours with `auto_reply` and with `silent`; a follow-up turn; an unknown channel
- two conversations played at the same time never see each other's script, tools or usage (a case
  that interleaves their steps on purpose), and after `withInboxEval` every hook is as before, also when `run` throws
- with no key, `withInboxEval({ model: null })` refuses and nothing is asked
- `docs/DECISIONS.md` ends with `- TEVL2S02: reuse existing decideTurn of inbox/ai/reply/generate.ts instead of port of the source's sandbox engine and dry run: …`
- the file takes under 20 s

## Out of scope

- Businesses, scenarios, checks (TEVL2S03a to S04b); the command (S05); the lead assessment (S06).

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before
database commands, every server stopped, no `e2e/` change, no screen, existing code first, nothing
from n8n, no model identifier in comments.
