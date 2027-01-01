# TEVL2S06 · Needs TINB4's code in this branch: the lead assessment in the bot port

## Check first

This step calls the lead code of track TINB4. The orchestrator merges it before this step (last section); you merge
nothing. Before anything else, from the repository root:

```bash
m=0; L=packages/server/src/inbox/leads; R=packages/server/src/inbox/ai/reply
for f in $L/fields.ts $L/contract.ts $L/settings.ts $L/job.ts $L/assess/assess.ts $L/assess/merge.ts \
  $R/generate.ts $R/cannot-answer.ts; do
  test -f "$f" || { echo "missing: $f"; m=1; }; done
grep -q leadFactsNoted $R/generate.ts || { echo "generate.ts knows no lead facts"; m=1; }
test $m = 0 && echo ok
```

Without `ok`, change nothing and report `STATUS: BLOCKED` with what is missing.

TINB4's reports are in `autobuild/archive/TINB4/reports/` when TINB4 came through `main`; else:
`git fetch -q origin claude/final-build-tinb4-e; git show origin/claude/final-build-tinb4-e:autobuild/reports/<file>`.

**Then compare the names.** This table was read from TINB4's unfinished branch on 24 December 2026 (head `7c77e4878`, 14
of 18 steps). Compare it with the code as merged and put it in your report (name here, name in the code, file):

| Name as built | In (`packages/server/`) | Still open in TINB4 |
| --- | --- | --- |
| `extractLeadFacts({ tenantId, history, settings, signal, route, channelKind })` → `ExtractedLeadFacts { facts, keys, tokens, modelId, promptVersion }`. One forced step; its tool is named `record_lead_facts`, input `{ facts: [{ key, value: string or null, confidence, quote }] }`. The tool's name and schema are not exported | `src/inbox/leads/fields.ts` | S09 (repairs) |
| `LeadFactsMissingError` (no usable call); `LEAD_HISTORY_MAX` (200 messages), `LEAD_HISTORY_MAX_CHARACTERS` (400,000) | `src/inbox/leads/fields.ts` | S09 |
| `assessLead({ facts, settings, notAFit? })` → `LeadAssessment { facts, score, qualified, status, reasons, missing, disqualifyCode, area }`; `status` is `qualified`, `not_a_fit` or null; `missing` holds catalog labels, not keys | `src/inbox/leads/assess/assess.ts`, `leads/contract.ts` | S09 |
| `LeadFact { key, value, confidence, quote }`; `LEAD_FACT_KEYS`: `name`, `phone`, `email`, `address`, `service`, `urgency`, `budget`, `decisionMaker`; `MAX_QUOTE_CHARACTERS` (300) | `src/inbox/leads/contract.ts` | S09 |
| `parseLeadSettings(value)`, `InboxLeadSettings`, `assessedFacts(settings)` (the facts this business uses), `URGENCY_LEVELS`, `DECISION_ROLES` | `src/inbox/leads/settings.ts` | S09 |
| `decideTurn(tenantId, context, mode, signal, route, reach, run?)`, `run: TurnRun { leads?, lastAttempt?, asked?, onEmergency? }`; the tool `update_lead_fields` is offered when `run.leads` holds the settings; `TurnDecision` has also `leadFactsNoted`, `notAFit`, `cannotAnswer`, `safetyNotice` | `src/inbox/ai/reply/generate.ts` | S09 |
| `ReplyContext { input, situation?, conversationId, lead, toldWithTools?, leadKeys, playbook? }`. `bot.ts` builds it by hand and **no typecheck covers the tests** (`packages/server/tsconfig.json` includes `src` only): compare every member, and what `readContext` puts into it, with `bot.ts` | `src/inbox/ai/reply/generate.ts` | S08d changes the contact details in it (`leadKeys`, `lead`: none that nobody confirmed); S09 |
| `REPLY_MODEL_BUDGET_MS`: the budget of the extraction too; `assess` in `leads/job.ts`: the order of the steps, read and never called; `runModelSteps`: what every model call runs through | `src/inbox/ai/reply/job.ts`, `leads/job.ts`, `src/adapters/model.ts` | S08d (what the job writes to the record), S09 (repairs, `runModelSteps` too) |
| What TEVL2S07a and S07b rely on: the default weights (service 20, address 15, urgency 15, budget 10, others 0), `qualifyingScore` 70, `outOfAreaAction` and `services.notOfferedAction` `disqualify`, `budgetFloorAction` `lower_score`; `UNKNOWN_CREDIT` 0.5; `mentions`; `checkServiceArea`; `discloseAfterSafety`; an emergency after hours is `handoff_to_human` with urgency `high` | `src/inbox/leads/settings.ts`; `leads/assess/{criteria,text,service-area}.ts`; `ai/guard/guard.ts`; `ai/reply/generate.ts` | may change in S09 |

Where the code differs, the code is right: build against it, and write the correction for the briefs of TEVL2S07a and S07b
under `Plan changes needed:`. The outcome below does not change.

## Outcome

`createInboxBot` also assesses the lead (Q37.115, second half), as the job `inbox.leads.assess` would, without the job,
the record or the 60-second fold:

- A new option `leads?: { settingsOf(scenario): InboxLeadSettings }`. Without it the turn runs as before: `decideTurn`
  without its last argument, no second model call, no `facts` and no `outcome`.
- With it the label is `inbox.leads`. The reply turn runs with `{ leads: settingsOf(scenario) }` as its `run` (the extra
  tool offered; `decision.leadFactsNoted` gives the action `lead_facts_noted`). Then one extraction over the whole
  conversation so far (not cut to `historyMessages`, only to the two limits of the table), oldest first, as
  `TurnHistoryItem`s, with the scenario's channel as `channelKind` and the bot's `route`; then `assessLead` with the facts
  and `decision.notAFit`. That field, not the tool calls of the turn store: a mark made in a turn after hours counts for
  nothing. No rule, prompt or merge is written here.
- `BotReply.facts`: each fact the assessment kept, by key (a budget as its amount in minor units and currency); `outcome`:
  the assessment's `status`; an action `assessed` whose detail says score and missing facts. `tokens` and `usage` add both
  calls. The extraction's signal is the caller's with a fresh `REPLY_MODEL_BUDGET_MS` of its own, as the job gives it.
- The turn also assesses when the reply is empty or made without the model (opt-out, spam, silent, after hours), as
  production does for every inbound message. While the customer is quiet nothing is assessed. When no customer message
  holds a word, the rules run on no facts, without a call.
- `InboxAiLimitError` in the extraction gives the action `limit` (one per turn, also when the reply's call met the limit
  too) and keeps the facts of the turn before: the reply then has neither `facts` nor `outcome`, and `runConversation`
  keeps the last ones. Every other error, `LeadFactsMissingError` too, passes up as the bot's failure: it never means "no
  facts".
- The port keeps no state between turns: the same conversation gives the same answer.
- `stand-in.ts`: in the extraction the scripted model answers the forced tool with the facts of the scenario's truth that
  the customer has already written word for word, each with that line as its quote (over 300 characters: whole words
  around the value); only keys in `assessedFacts(settings)`. `urgency` and `decisionMaker` are recorded as a level or a
  role, which nobody writes: one exported pure function gives the value for the customer's words ("this week if possible"
  is `high`, "we own the house" is `homeowner`) and throws for words it does not know; TEVL2S07a uses it too. A script may
  give its own answer for a turn (a guessed fact without a quote, for example). The turn store says whether a step belongs
  to the reply or to the extraction. The refusal
  of a declined model (TEVL2S05b) is read from the steps of the reply only.

### What TINB4 changed in the turn, and the port respects

- **The reach of the turn.** `bot.ts` already gives `decideTurn` the tenant's connection and `EVAL_FEATURES`, with
  `lead: null`: no booking tool and no core facts. That stays. `update_lead_fields` depends on `run.leads` only, so no
  feature is added.
- **Proven senders (S08c).** Whose words count is decided in `readContext`, `wordsThatCount` and `leadHistory`, on stored
  rows. The port calls none of them: its one customer is the proven writer of every message. Say so in the header of
  `bot.ts`; imitate nothing.
- **After hours (S06b).** `decideTurn` now asks the model after hours too, to find an emergency (a `handoff_to_human` with
  urgency `high`), which is answered as in office hours; else the business's own message or silence stands, now with
  tokens. Leave `run.asked` and `run.lastAttempt` out: every turn of the port is a new message, and a failed call is the
  bot's failure. In an emergency the guard puts the safety sentence before the disclosure.
- **When the AI cannot answer (S06d).** Past the limit the decision has `author: 'system'` and `cannotAnswer: 'limit'`. So
  the action `notice` is given only when `cannotAnswer` is null. In office hours the answer past the limit stays
  `{ text: '', actions: [limit] }`, as `bot.test.ts` says; after hours the decision is the business's own closing message,
  with the actions `after_hours` and `limit` (`silent` and `limit` where it is silent). The safety notice itself is added
  by the job (`withNotice`), which reads the stored conversation: for the port's it finds none and would take the closing
  message away. Do not call it and do not write its text; name it in the header among what is left out.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it); the files of the table above; TINB4's reports `TINB4S06.md`,
  `TINB4S06b.md`, `TINB4S06d.md`, `TINB4S07b.md` (where: "Check first")
- `packages/server/src/inbox/leads/job.ts` (its head and `assess`: the order of the steps, what goes to the model)
- `packages/server/test/inbox-eval/{bot,turn-store,stand-in,seed,run}.ts`, `bot.test.ts`;
  `packages/ai-evals/src/simulate/conversation.ts` (`botTurn`); `packages/server/test/inbox/leads/lead-fields.test.ts`
  (test names)

## Owns

- `packages/server/test/inbox-eval/{bot,turn-store,stand-in,seed}.ts`; `run.ts` only where the option passes through;
  `leads.test.ts` (new); `docs/DECISIONS.md` (lines at the end)
- `bot.test.ts`: an import or a call TINB4 renamed, and one case, red since the merge because it says that the model is
  not asked after hours: "after hours: auto_reply sends the message once, silent sends nothing". Its texts and actions
  stay exactly; the replies now carry tokens, usage and model, and the model is asked once in each of the three turns
  instead of never. Nothing else in it changes; name the old and new assertions in the report.

## Do not change

- `packages/server/src/**` (a missing export or a function that cannot be called this way is reported, not changed),
  `packages/server/test/inbox/**`, `packages/ai-evals/**`, `inbox-eval.test.ts`, `cli.test.ts`, `checks.test.ts`,
  `world.test.ts`, `scenarios.test.ts`, `e2e/`, and every other case and assertion of `bot.test.ts`.

## Interfaces

- Provides the option `leads`, facts, outcome and the stand-in's extraction to TEVL2S07a and S07b.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- the check of "Check first" prints `ok`; the report holds the table of names, names the merged TINB4 commit and says
  which of TINB4S08d, S09, S10 and S11 it holds. If S08d or S09 is missing, a line under `Plan changes needed:` says that
  the checks of TEVL2S06, S07a and S07b run again after TINB4's last merge
- `pnpm test packages/server/test/inbox-eval/leads.test.ts` passes: a customer who states every required fact ends
  `qualified` with those facts; one with a missing fact ends without a decision and names it; one outside the area, and
  one the model marked not a fit (a category the rules decide, such as `solicitation`; `other` gives no decision), end
  `not_a_fit`; a fact whose quote the customer never wrote is not recorded; a role is recorded only for a business that
  uses `decisionMaker`; STOP is still assessed and still not answered; the limit, in office hours and after them; two
  conversations at once keep their facts apart; exactly one extraction per turn, with only message texts and platforms in
  its input
- `pnpm test packages/server/test/inbox-eval` passes in under 60 s, with `inbox-eval.test.ts` as it was and `bot.test.ts`
  as it was but for what "Owns" allows
- `docs/DECISIONS.md` ends with
  `- TEVL2S06: reuse existing extractLeadFacts and assessLead of inbox/leads (TINB4) instead of port …`

## Out of scope

- The qualification scenarios, the task in the command and in CI, an emergency scenario after hours (TEVL2S07a, S07b);
  writing leads (TINB4).

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before database commands, every
server stopped, no `e2e/` change, no screen, existing code first, nothing from n8n, no model identifier in comments.

## For the orchestrator

- Pause before the gate of TEVL2S05b's review, as points 1 and 2 of TEVL2S05's brief say for its own gate. Then merge as
  its point 3, but either source will do: `main` with TINB4 in it, or TINB4's reviewed branch head without its run files.
- A repair of the merge goes **into the merge commit itself**: the scope checks of TEVL2S06, S07a and S07b count from the
  last merge, and TEVL2S08 counts every later commit as this track's own.
- If this step reports BLOCKED only because the code is missing: `node autobuild/ab.mjs pause "waits for TINB4's code"`,
  never `block` (it would skip every later step). Once merged and committed: `replan` with the plan unchanged (a fresh
  issue; `retry` would keep the old base), then `resume` and `next`.
