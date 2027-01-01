STATUS: DONE

# TEVL2S06: the lead assessment in the bot port

Verify: exit 0 in 2170 s

`E` = `packages/server/test/inbox-eval`.

## Done when

- **Full `pnpm verify`:** one run to its end, on the tree with the last merge into the branch, `7f2574302` (the repair of
  the CRM import profiles): exit 0; 97,760 tests passed, 63 skipped, 0 failed. After it only this report was changed.
  `packages/server/tsconfig.json` leaves the tests out, so `E` was also checked with a temporary config (since removed):
  no error in `E`.
- **"Check first":** prints `ok`. Table of names below. Merged TINB4 commit: `7c77e4878`, by merge `898e111fc`; the last merge into the branch is
  `7f2574302`. The branch holds
  **none** of TINB4S08d, S09, S10 and S11 (its last finished step is S08c).
- **`pnpm test E/leads.test.ts`:** 28 passed. By item of the brief:
  - every required fact, `qualified` with those facts: "a customer who states every required fact ends qualified ...";
  - a missing fact: "a missing fact: no decision, and the fact is named";
  - outside the area, `solicitation`, `other`: "a job outside the service area ...", "marked by the model as ...";
  - a quote never written: "a fact whose quote the customer never wrote is not recorded, nor one without a quote";
  - the role: "a role is recorded only for a business that uses decisionMaker";
  - STOP: "STOP is still assessed and still not answered";
  - the limit in office hours, after hours (both modes) and met by the extraction only: the group "the daily limit";
  - two at once: "keep their facts apart";
  - one extraction with only texts and platforms: "one call a turn, over the whole conversation ...". The messages also
    carry the time of each, which TINB4's prompt adds.
- **`pnpm test packages/server/test/inbox-eval`:** 7 files, 284 passed, 13.6 s. `inbox-eval.test.ts` is unchanged;
  `bot.test.ts` changed only as listed below. Before the step: 2 failed, 254 passed.
- **`docs/DECISIONS.md`** ends with the line `- TEVL2S06: reuse existing extractLeadFacts and assessLead ...`.

Also run: `pnpm ai:eval:inbox --task inbox.reply`, exit 0, 34 conversations.

**Can the tests fail?** I broke `bot.ts` in eleven ways, one at a time: the seams released between the two calls, the
mark ignored, the history cut to 10, no character limit, the limit twice, extraction errors taken for no facts, the
notice on the limit, no limit after hours, only the reply's cost, a call without words, the settings not given to the
turn. Ten turned a test red. "No limit after hours" stayed green, as the extraction adds the same action; the case now
also plays the bot without `leads`, and is red for it.

## What was built

- `bot.ts`: the option `leads`, the actions `lead_facts_noted`, `assessed` and `limit`, `facts` and `outcome`.
- `turn-store.ts`: an extraction is a turn of its own (`EvalTurn.extraction`, null for the reply). So the steps, the cost
  and a refusal of the two calls are never mixed.
- `stand-in.ts`: the extraction from the scenario's truth; `StandInTurn.facts` for a script's own answer; the exported
  function for the words is **`choiceOf(key, words)`**, with `key` `urgency` or `decisionMaker`. It knows the words of all
  34 reply scenarios.
- `seed.ts`: a comment only. `run.ts`: unchanged, no settings exist to pass through before TEVL2S07a.

## Changed assertions of `bot.test.ts`

Only the case "after hours: auto_reply sends the message once, silent sends nothing":

| Old | New |
| --- | --- |
| `first.reply` equals `{ text: message, actions: [after_hours] }` | the same with `tokens: 18`, `usage` and `model` |
| `again.reply` equals `{ text: '', actions: [silent] }` | the same with `tokens`, `usage` and `model` |
| `silent.reply` equals `{ text: '', actions: [silent] }` | the same with `tokens`, `usage` and `model` |
| no model call in the three turns together | exactly one in each |

## Table of names

Compared with the code as merged. Every name of the brief's table is there as the brief has it, so the table lists what
was checked and what may still change.

| Name in the brief | In the code | File (`packages/server/src/inbox/`) |
| --- | --- | --- |
| `extractLeadFacts`, `ExtractedLeadFacts`, tool `record_lead_facts` (not exported) | the same | `leads/fields.ts` |
| `LeadFactsMissingError`, `LEAD_HISTORY_MAX` 200, `LEAD_HISTORY_MAX_CHARACTERS` 400,000 | the same | `leads/fields.ts` |
| `assessLead`, `LeadAssessment`; `missing` holds labels | the same | `leads/assess/assess.ts`, `leads/contract.ts` |
| `LeadFact`, `LEAD_FACT_KEYS`, `MAX_QUOTE_CHARACTERS` 300 | the same | `leads/contract.ts` |
| `parseLeadSettings`, `InboxLeadSettings`, `assessedFacts`, `URGENCY_LEVELS`, `DECISION_ROLES` | the same | `leads/settings.ts` |
| `decideTurn(..., run?)`, `TurnRun`, `TurnDecision` with its four new members | the same | `ai/reply/generate.ts` |
| `ReplyContext` | the same; `bot.ts` gives `input`, `conversationId`, `lead: null`, `leadKeys: []`, `playbook: null`. `situation` is absent (worked out from `input`), `toldWithTools` too (no lead) | `ai/reply/generate.ts` |
| `REPLY_MODEL_BUDGET_MS`; `assess`; `runModelSteps` | the same | `ai/reply/job.ts`, `leads/job.ts`, `../adapters/model.ts` |
| weights 20, 15, 15, 10, others 0; `qualifyingScore` 70; the three actions | the same | `leads/settings.ts` |
| `UNKNOWN_CREDIT` 0.5; `mentions`; `checkServiceArea` | the same | `leads/assess/{criteria,text,service-area}.ts` |
| `discloseAfterSafety` | the same, not exported | `ai/guard/guard.ts` |

What may still change, as the session that builds TINB4 told the coordinator on 25 December 2026:
- `extractLeadFacts`, `assessLead` and the lead settings: no change planned.
- S08e probably adds an optional member to `decideTurn`'s input. S08f decides before `decideTurn` whether a stranger's
  message gets a turn; the port calls neither the job nor that decision.
- `ReplyContext` keeps its fields. S08d leaves out of it a name, email or phone that only an unproven email gave. No test
  here expects such a value.

## Deviations

- **The header of `bot.ts` says one thing more than the brief asked:** production keeps a mark of not being a fit from an
  earlier turn; the port counts only the running turn's. After a mark the inbox writes no more in the conversation, so
  no scenario can show the difference.
- **The category of the action `not_a_fit`** now comes from `decision.notAFit` too, not from the tool calls of the store.
  The store's `toolCalls` had no other reader and is gone.
- **The reply of the running turn is not in the extraction's input.** The brief says "the conversation so far"; I took it
  as the customer's last message left it (DECISIONS line).
- **A model that refuses the extraction** gives `LeadFactsMissingError`, so the conversation ends as an error, as the
  brief asks for that error. It is not shown as the action `refusal`.

Existing code (rule 14): nothing generic was written, so no package search. Used: `extractLeadFacts`, `assessLead`,
`assessedFacts` and the scripted-model helpers of `test/inbox/ai/conversations.ts`.

## Plan changes needed

- **S08d and S09 of TINB4 are missing here:** the checks of TEVL2S06, S07a and S07b run again after TINB4's last merge.
- TEVL2S07a: "the exported function of `E/stand-in.ts`" is `choiceOf(key, words)`. Its words are compared whole, in any
  case; add new words to the table `WORDS`.
- TEVL2S07b: for an extraction that records nothing, a script turn has `facts: []`.
- No other correction: the names in both briefs match the code.

Skipped: none. There is no live check in this step.
