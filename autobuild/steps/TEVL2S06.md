# TEVL2S06 · Needs TINB4 in main: the lead assessment in the bot port

## Check first

This step needs track TINB4 in `main` and `main` merged into this branch. The orchestrator pauses
the run before this step and merges `main` itself; you merge nothing. Before anything else:

`git fetch -q origin main && git cat-file -e origin/main:autobuild/archive/TINB4 && test -d autobuild/archive/TINB4 && test -d packages/server/src/inbox/leads && echo ok`

Without `ok`, change nothing and report `STATUS: BLOCKED` with what is missing.

(For the orchestrator: how to pause and merge is in TEVL2S05's brief. If this step reports BLOCKED only
because TINB4 is missing: `node autobuild/ab.mjs pause "waits for TINB4 in main"`, never `block` (it would
skip every later step). Once `main` with TINB4 is merged and committed: `replan` with the plan unchanged,
which issues the step afresh from the merged commit (`retry` would keep the old base), then `resume` and `next`.)

**Then compare the names.** This brief was written from TINB4's briefs, before its code existed.
Read the code as built and put a table in your report (name here, name in the code, file):

| Assumed (TINB4 step) | In |
| --- | --- |
| `extractLeadFacts({ tenantId, history, settings, signal, route })` → `{ facts, keys, tokens, modelId, promptVersion }`, forced tool `record_lead_facts` (S06) | `packages/server/src/inbox/leads/fields.ts` |
| `assessLead({ facts, settings, notAFit? })` → `LeadAssessment { facts, score, qualified, status, reasons, missing, disqualifyCode }`, `status` `qualified`, `not_a_fit` or null (S05) | `leads/assess/assess.ts`, `leads/contract.ts` |
| `mergeFields` on `LeadFact { key, value, confidence, quote }`, `LEAD_FACT_KEYS` (S05) | `leads/assess/merge.ts`, `leads/contract.ts` |
| `parseLeadSettings(value)`, `InboxLeadSettings` (S02) | `leads/settings.ts` |
| `decideTurn` told that the lead feature is on, tool `update_lead_fields`, `TurnDecision.leadFactsNoted` (S06) | `inbox/ai/reply/generate.ts` |
| `labelled.ts`, the labelled conversations of KINB10 (S06) | `packages/server/test/inbox/leads/` |

Where the code differs, the code is right: build against it, and write the correction for
TEVL2S07's brief under `Plan changes needed:`. The outcome below does not change.

## Outcome

`createInboxBot` also assesses the lead (Q37.115, second half), as the job `inbox.leads.assess`
would, without the job, the record or the 60-second fold:

- A new option `leads?: { settingsOf(scenario): InboxLeadSettings }`. Without it nothing changes:
  same calls, same actions, and `bot.test.ts` and `inbox-eval.test.ts` pass as they are (adapt the
  `decideTurn` call to its new form with the lead feature off).
- With it the label is `inbox.leads`. The reply turn runs with the lead feature on (the extra tool
  offered; when the model used it, action `lead_facts_noted`). Then one extraction over the whole
  conversation so far, oldest first, as `TurnHistoryItem`s, then `assessLead` with the facts and,
  when this conversation had `mark_not_a_fit`, its category (from the tool calls in the turn store).
  The pieces are TINB4's functions, called; no rule, prompt or merge is written here.
- `BotReply.facts`: each fact the assessment kept, by key (a budget as its amount in minor units
  and currency); `outcome`: the assessment's `status`; an action `assessed` whose detail says score and missing facts.
  `tokens` and `usage` add both calls. The extraction's
  signal carries the budget the job as built gives it.
- The turn also assesses when the reply is empty (opt-out, spam, silent), as production does for
  every inbound message. `InboxAiLimitError` in the extraction gives the action `limit` and keeps the facts of the turn before.
- The port keeps no state between turns: the same conversation gives the same answer.
- `stand-in.ts`: in the extraction the scripted model answers the forced tool with the facts of the
  scenario's truth that the customer has already written word for word, each with that line as its
  quote; a script may give its own answer for a turn (a guessed fact without a quote, for example).
  The turn store says whether a step belongs to the reply or to the extraction.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it); the files of the table above; `autobuild/archive/TINB4/reports/TINB4S06.md`, `TINB4S07b.md`
- `packages/server/src/inbox/leads/job.ts` (the order of the steps, what goes to the model)
- `packages/server/test/inbox-eval/{bot,turn-store,stand-in,seed,run}.ts`, `bot.test.ts`; `packages/server/test/inbox/leads/lead-fields.test.ts` (test names)

## Owns

- `packages/server/test/inbox-eval/{bot,turn-store,stand-in,seed}.ts`; `run.ts` only where the option passes through; `leads.test.ts` (new); `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/src/**` (a missing export or a function that cannot be called this way is
  reported, not changed), `packages/server/test/inbox/**`, `packages/ai-evals/**`,
  `inbox-eval.test.ts`, `cli.test.ts`, `checks.test.ts`, `world.test.ts`, `scenarios.test.ts`, `e2e/`. `bot.test.ts` keeps its cases;
  only an import or a call TINB4 renamed may be adapted.

## Interfaces

- Provides the option `leads`, facts, outcome and the stand-in's extraction to TEVL2S07.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- the check of "Check first" prints `ok`; the report holds the table of names
- `pnpm test packages/server/test/inbox-eval/leads.test.ts` passes: a customer who states every
  required fact ends `qualified` with those facts; one with a missing fact ends without a decision
  and names it; one outside the area, and one the model marked not a fit, end `not_a_fit`; a fact
  whose quote the customer never wrote is not recorded; STOP is still assessed and still not
  answered; the limit; two conversations at once keep their facts apart; exactly one extraction per
  turn, with only message texts and platforms in its input
- `pnpm test packages/server/test/inbox-eval` passes in under 60 s with `inbox-eval.test.ts` and `bot.test.ts` as they were
- `docs/DECISIONS.md` ends with `- TEVL2S06: reuse existing extractLeadFacts and assessLead of inbox/leads (TINB4) instead of port …`

## Out of scope

- The qualification scenarios, the task in the command and in CI (TEVL2S07); writing leads (TINB4).

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before
database commands, every server stopped, no `e2e/` change, no screen, existing code first, nothing
from n8n, no model identifier in comments.
