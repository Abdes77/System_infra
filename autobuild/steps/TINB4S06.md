# TINB4S06 · Fact extraction over the lead's history on `inboxModelTurn`; the `update_lead_fields` hook (KINB10)

**If you review this step: do not open `autobuild/reports/TINB4S06.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Outcome

The model reads everything a person wrote on every platform and records the facts it can quote;
nothing else of the lead reaches it (`autobuild/SPEC.md` QINB.67, QINB.70, KINB10; design D12, 13 L5):

- `packages/server/src/inbox/leads/fields.ts`, ported from the source's `packages/ai/src/lead-fields.ts`
  (catalogue of the facts from the settings, `normalizeLeadValue`; header names the source):
  - `leadHistory(db, records, { leadId, conversationId }, max = 200)`: the last 200 messages of the
    person of `conversationId` on that lead: `leadScope(db, conversationId, leadId)` of
    `inbox/lead-scope.ts` gives the conversations, `leadTimeline` (`inbox/leads.ts`) reads them (`among:
    scope.conversationIds`) through `inboxRecords` in pages of `TIMELINE_LIMIT_MAX`; no scope, no
    history. So a website visitor on a proven person's lead is left out of that person's history, and
    that person out of the visitor's (`TINB4-common.md` section 5, 2; one line in
    `docs/DECISIONS.md`: this narrows "the lead's whole history" of QINB.67). It
    answers TINB3's `TurnHistoryItem`s marked with their platform. Message bodies and platforms only: no field of the lead record (hidden or not) goes to the model.
  - `extractLeadFacts({ tenantId, history, settings, signal, route, channelKind })`: one
    `inboxModelTurn` (task `inbox.leads`, on the tenant's `route`, which the caller read from the
    runtime row: TINB4S07b; `channelKind` that of the conversation the assessment is for, so that what
    website visitors cause counts against their share of the day, `WIDGET_AI_SHARE` of `inbox/limits.ts`)
    with the history rendered as data by TINB3's `inbox/ai/prompt/conversation.ts`
    (customer text quoted and marked, never in the system text), English instructions in the
    system text, a `PROMPT_VERSION` id, and one forced tool `record_lead_facts` (AI SDK `tool()`,
    zod input: at most 32 facts `{ key` of `LEAD_FACT_KEYS`, `value`, `confidence`, `quote }`,
    strings bounded). Each fact is normalized; its quote must be in a customer message of the
    history, checked with `quoteIsOnPage` of `@erp/knowledge` (extend it there with an optional
    minimum word count, default unchanged, so a one-word email or phone quote can pass; a case in
    its own test), else the fact is dropped; email and phone with `normalizeEmailKey` /
    `normalizePhoneKey`; a budget with `moneyAmounts` of `@erp/knowledge` on its quote, converted
    once to integer minor units in the currency TINB4S05 names: `toMinor` of `@erp/formula/eval` with
    `currencyDigits` of `@erp/money` (no own `10 **` rounding; no float stored or compared); facts
    combined with `mergeFields`. Answers `{ facts, keys, tokens, modelId, promptVersion }`, `keys` the email and phone facts as `LeadKey`s. Never
    inside a transaction; `InboxAiLimitError` passes up.
- The forced tool through main's seam, no new client, no loop: `InboxModelTurnInput`
  (`inbox/ai/model.ts`) gains optional `toolChoice: { tool }`, `maxSteps` and `maxOutputTokens`;
  `runModelSteps` (`adapters/model.ts`) gains optional `toolChoice: { tool }` (as `askModel` takes
  it). With `toolChoice` the turn is one step (`maxSteps: 1`), that step carries `{ type: 'tool',
  toolName }`, and the last-step override of `prepareStep` in `stepsRun` (`toolChoice: 'none'` with
  `LAST_STEP_NOTE` or the caller's `lastStepNote`) is skipped. The extraction passes
  `maxOutputTokens: 4096`: a run without a task is cut at 1,024 tokens, too few for 32 facts with
  their quotes. Without the new options nothing changes, for the inbox's replies, for builder help
  (T13E, `packages/server/src/ai/builder-help.ts`, which now shares `runModelSteps` with a `task`,
  `stopWhen` and a refusal fallback) and on the eu route. The daily limit and usage counting of
  `inboxModelTurn` apply unchanged.
- `inbox.leads` stays a task of the inbox only (`INBOX_AI_TASKS`), not of `AI_TASKS`
  (`packages/server/src/ai/tasks.ts`, T13C), exactly as `inbox.reply` on main: the run uses the
  default model as every other. One `- TINB4S06:` line in `docs/DECISIONS.md` and one `FINDINGS:`
  line say that both inbox tasks still wait for a row there and live evaluation cases.
- TINB3's tool hook: `updateLeadFieldsTool(noted)` in `fields.ts`, an AI SDK tool
  `update_lead_fields` (input: the fact keys the customer just gave, at most 7; `execute` only sets
  `noted.value = true` and answers a short status). `inbox/ai/reply/generate.ts` passes it as the
  `extra` of `turnTools(actions, extra)` only when the tenant has `inbox.ai.leads` and a stored lead
  binding. The features come from the runtime row the reply job already read (`activeRuntime` in
  `inbox/ai/reply/job.ts`, which passes `route` to `decideTurn` the same way), not from a second,
  cached read; `TurnDecision` gains `leadFactsNoted: boolean`. The system prompt does not change (TINB3's prompt tests forbid naming the tool there).
- Tests (the AI SDK's `MockLanguageModelV4` through `modelHooks.languageModel`, with the helpers
  `say` and `callTools` of `packages/server/test/inbox/ai/conversations.ts` and the business of
  `test/inbox/ai/fixtures.ts`, reused, not ported again):
  - `packages/server/test/inbox/leads/lead-fields.test.ts`: the source's `lead-fields.test.ts`
    cases for the kept facts, plus: exactly one `doGenerate`, its options carry `{ type: 'tool',
    toolName: 'record_lead_facts' }` and no `LAST_STEP_NOTE`; a quote not in the history drops its
    fact; a one-word email quote passes; a budget "$4,999.99" is 499999 minor units, a budget in
    another currency dropped; 250 messages give the last 200 marked with platforms; a website visitor
    who typed V's address (a real one, `TINB4-common.md` section 5, 6) is not in V's history, nor V in
    theirs, and V's two proven channels are in one history; past the website chats' share of the day a
    visitor's extraction makes no call while one of another channel still does; a lead with a
    hidden field holding a marker and filled fields: no lead field value reaches the mock model;
    one `ai_requests`; past the limit no call; an `ai.route_eu` tenant's turn asks for the eu route;
    with the feature off or no binding no extra tool.
  - `packages/server/test/inbox/leads/kpi.test.ts` (KINB10) over `labelled.ts`: the source's
    labelled conversations: from `packages/ai/src/testing/scripts.ts` `ROOFING_SCRIPT`,
    `HVAC_SCRIPT`, `ELECTRICAL_SCRIPT` (`qualified`), `REMODELING_SCRIPT` (`meeting_booked`:
    qualified), `SPAM_SCRIPT` (`disqualified`: not); `ANGRY_SCRIPT` (`handed_off`) and the scripts
    without a lead status are left out (their label says who handled it, not whether it
    qualifies). To reach n ≥ 20, add the lead cases with a stated status of
    `packages/pipeline/src/composition/leads.db.test.ts` and the persona and profile scenarios of
    `packages/evals/src/scenarios/{personas,profiles}.ts` labelled by their expected routing in
    `scenarios.test.ts` (corrected, see "For the reviewer": by the source's own lead status, not by the route). Key mapping: `contact_name` → name,
    `contact_phone` → phone, `contact_email` → email, `job_address` / `service_area` → address,
    `service_type` / `job_type` → service, `timeline` → urgency (`emergency` → emergency,
    `this_week` → high, `this_month` → normal, later ones → low), `budget` / `budget_usd` →
    budget; other keys dropped. Each fact's quote is the script field's `evidence`, else the
    customer line containing its value, else the fact is dropped. The scripted model answers with
    that `record_lead_facts` call; each case runs `extractLeadFacts` then `assessLead`. The test
    asserts n and prints n and the agreement; `pnpm test` runs 5 cases, `INBOX_KPI=1` all and
    fails under 95 %.

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.67, KINB10; `docs/ARCHITECTURE.md` "AI replies and takeover in the inbox (track TINB3)"
- `packages/server/src/inbox/ai/model.ts`; `packages/server/src/adapters/model.ts` lines 97-125, 818-902, 1140-1267; `packages/server/test/ai/model-steps.test.ts` (test names)
- `inbox/lead-scope.ts`; `inbox/ai/reply/generate.ts` (`readContext`, `TurnDecision`, `decideTurn`), `inbox/ai/reply/job.ts` (`runReply`, `activeRuntime`), `ai/tools/definitions.ts` (`turnTools`), `ai/prompt/conversation.ts`; `packages/server/test/inbox/ai/lead-scope.test.ts` (visitors in a test)
- `packages/knowledge/src/extract.ts` lines 20-75 and 150-200; `packages/server/test/inbox/ai/{conversations,fixtures}.ts`
- Source: `packages/ai/src/lead-fields.ts`, `lead-fields.test.ts`, `testing/scripts.ts`; the two files named for KINB10

## Owns

- `packages/server/src/inbox/leads/fields.ts` (new); `packages/server/test/inbox/leads/lead-fields.test.ts`, `kpi.test.ts`, `labelled.ts` (new)
- The optional options of `inbox/ai/model.ts` and `adapters/model.ts`; the `extra` and flag of `inbox/ai/reply/generate.ts` and the features passed to it in `reply/job.ts`; the option of `quoteIsOnPage` and its test in `packages/knowledge`
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- The tests of TINB4S01, S02, S05; `packages/server/test/inbox/ai/**` and `packages/server/test/ai/**`
  keep passing as they are; every frozen file; `e2e/**`.

## Reuse and port (builder rules 14 and 15)

- No own AI harness (owner, 14 December 2026): model calls only through `inboxModelTurn` and
  `runModelSteps`. Source, read-only: `/tmp/claude-0/s/147739543740/scratchpad/cs-src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1` (or `gh api 'repos/Abdes77/customer-support/contents/<path>?ref=<commit>' --jq .content | base64 -d`).
  Ported files and tests: `THIRD_PARTY.md` rows (URL, branch `claude/autobuild`, path, commit,
  "owner's own code", changes). Rename `contact`. Both evaluation tools of main were checked:
  `@erp/ai-evals` has no labelled lead conversation and uses a model judge; `packages/server/test/ai-eval`
  (T13C, `pnpm ai:eval`, `pnpm kpi:ai`) has cases only for the tasks of `AI_TASKS`. KINB10 stays a
  vitest, no second evaluation harness.
- Lines at the end of `docs/DECISIONS.md`, each `- TINB4 (18 December 2026), TINB4S06: reuse
  existing … instead of port …`: `inboxModelTurn and runModelSteps (AI SDK)` instead of the source's
  model client and engine loop; `leadTimeline and prompt/conversation.ts` instead of its history
  loader; `the turnTools extra hook` instead of its engine handling of `update_lead_fields`; `the AI
  SDK MockLanguageModelV4 and TINB3's test helpers` instead of its scripted client and fixtures;
  `quoteIsOnPage and moneyAmounts of @erp/knowledge` instead of a new quote check and money parser.
  Also one `- TINB4S06:` line on the KINB10 set (n, sources, left-out scripts).
- The reviewer treats any duplicate of main's code, and any model call outside `inboxModelTurn`, as a MUST.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line); in it `lead-fields.test.ts`
  passes with the cases above, `kpi.test.ts` runs its short form, and TINB3's AI tests (with
  `inbox/ai/route.test.ts`), the adapter's, builder help's and `@erp/knowledge`'s still pass
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/kpi.test.ts` passes (about 1 minute; the gate runs it too): n ≥ 20 (or every
  labelled case the sources hold, named in the report) and agreement at least 95 % (KINB10)
- `pnpm kpi:ai --gate` still passes (the adapter it measures is changed here)
- the new test files take at most 20 s together inside verify
- `grep -rnE "generateText\(|streamText\(|from '@anthropic-ai" packages/server/src/inbox` prints nothing
- `pnpm check:no-crm-code` passes

## Out of scope

- Writing the lead, the job and the reply commit's queueing (TINB4S07a, S07b); screens (rule 16).

## For the reviewer (independent: you did not see the work)

**KINB10 after the first review (23 December):** the review put all labelled cases in (n = 35) and measured 94.3 %, an honest miss: two businesses ask who can approve the work, a rule TINB4S02 left out. TINB4S06c ports that rule and must bring KINB10 to at least 95 % with these labels; the full form is therefore that step's check (and S10's), not this one's. Here the test stays as the review left it, red in its full form.

**KINB10, the seven left-out cases (decided by the orchestrator, 23 December):** this brief labelled every routing but `book_meeting` "not". That was a mistake in the brief: in the source, `contact_later` leaves the lead with status `qualified` (`packages/leads/src/assess/assess.ts`, the `status` at the end of `assessLead`; `HVAC_SCRIPT` is such a case). The route says who follows up, not whether the lead qualifies. The builder then left the seven cases out. That is not accepted either: they have an answer, and a target means nothing when the cases that fail it can be dropped.

1. Put all seven back (the renter at six businesses, ready to book under `contact_only`), so n is 32.
2. Take the label of every case built from the persona scenarios from the source itself, not from this brief, the builder or our own code: run the source's own `assessLead` on the scenario's reference record in the scratchpad clone (`scenarios.test.ts` does it: "is the production assessment"). Status `qualified`, `meeting_requested` or `meeting_booked` is "qualified"; every other status is "not". Write the labels into `labelled.ts` with that origin. A case our rules then get wrong stays in and counts as wrong.
3. If agreement is under 95 %, find the fault in our code. If there is none, leave KINB10 red and say so: it is then an honest miss.
4. The test prints, and `docs/KPI_LOG.md`, the `docs/DECISIONS.md` line and your report name, both readings: by the source's lead status, and by its routing (`book_meeting` only), with the reason why the first one counts.
5. Name every other labelled case of the source that is not in the set, with the reason. "The source allows several outcomes" or "there is no label" is a reason; "our result differs" is not.

KINB10 runs on a scripted model, so it proves the plumbing and the rules, not the prompt: judge the
extraction prompt's quality yourself (would a real model record only stated facts, with exact
quotes, in the right keys?). Check: only message bodies and platforms reach the model; customer
text is data; one forced step through main's seam; quotes verified; budgets in integer minor units;
TINB3's tests untouched; no second harness (a MUST). Do not read `autobuild/reports/TINB4S06.md`
before you have formed your own findings.

## For the orchestrator

After this review, add to the track's `autobuild/FABLE_OWED.TINB4.md`: `| TINB4S06 | independent review of
the lead fact extraction (model input, prompt, forced tool) done on Opus at high; Fable second look
owed | git log --oneline --grep '^TINB4S06' |`.
