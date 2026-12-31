# TINB4S07b · The assess job: events, the 60-second fold, the reply and merge hooks, isolation

**If you review this step: do not open `autobuild/reports/TINB4S07b.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Outcome

Every inbound message, every `update_lead_fields` or `mark_not_a_fit` of the AI and every merge
leads to one fresh assessment of the lead, at most once a minute (`autobuild/SPEC.md` QINB.68):

- `packages/server/src/inbox/leads/job.ts` (from the source's `handlers.ts`, `jobs.ts`,
  `observer.ts`; header names the source): the job `inbox.leads.assess` (queue `automation`,
  feature `inbox.ai.leads`), registered in `registerLeadJobs()` (`leads/jobs.ts`), on
  `inbox.message.stored` (inbound messages only) and on `job.inbox.leads.assess { leadId,
  conversationId?, notAFit? }`:
  - the lead comes from the stored message's thread and identity (`inbox_identities.lead_id`) in
    the run's tenant, or the event's `leadId` checked against this tenant's lead state (and its
    `conversationId` against that lead); nothing else of the payload is trusted (`notAFit` must be one
    of TINB3's `NOT_A_FIT_CATEGORIES`);
  - whose words count (`TINB4-common.md` section 5, 2), in one small function beside the job, with
    `leadPeople` and `leadScope`, before anything is written: on a lead with a proven identity
    an event of a conversation whose scope holds no proving channel (`scope.channels` all in
    `UNPROVEN_KEY_CHANNELS`: a website visitor who typed the person's address and whom no member's merge
    confirmed, TINB4S04) ends the run: no `requested_at`, no `not_a_fit_code`, no model call, no key; an event without a
    conversation takes the latest inbound conversation of a proven identity, or on a lead without one
    the latest inbound conversation. The row keeps no conversation: a folded run chooses again by the
    same rule. `contactFacts` of `writeAssessment` is true when the lead is proven or that visitor is
    alone on it (`identities === 1`);
  - the fold: the event sets `requested_at` (and `not_a_fit_code` when given); a run within 60 s
    of `last_run_at` answers `{ again: { afterSeconds } }`; a run whose request is older than the
    last run ends (folded); a run sets `last_run_at` before it reads the history;
  - the tenant's runtime row is read once, now (not from the 30 s cache), as the reply job does:
    export `activeRuntime` of `inbox/ai/reply/job.ts` and use it. No row or not `active`: the run
    ends. `route = routeOf(runtime.features)` (`packages/server/src/ai/route.ts`);
  - no model ready on that route (`stepsModelReady(route)` of `adapters/model.ts` false: no key and
    no test model, or an `ai.route_eu` tenant without the eu settings) or no stored lead binding:
    the run ends with no model call, no write and no turn row;
  - the run: `leadHistory` of that conversation and `extractLeadFacts` (TINB4S06, on that same `route`,
    with the conversation's `channelKind`, no transaction open); `assessLead`
    with `readLeadSettings` and the row's `not_a_fit_code`; `recordConversationKeys` (TINB4S03)
    for the email and phone facts, under the identity of that conversation;
    `writeAssessment` (TINB4S07a); one `tenant.inbox_ai_turns` row (task `inbox.leads`; outcome
    `assessed`, `limit` or `failed`; that conversation and its `message_seq`; tokens, model, prompt
    version; never text);
  - the daily AI limit: assessments share the `ai_requests` counter of `ai.ask` and the AI replies
    (`inboxModelTurn`; TINB3 built it for both tasks, `docs/ARCHITECTURE.md` "What TINB4 relies
    on"); past it the turn is `limit`, `error_code = 'ai_limit'`, nothing written. One `-
    TINB4S07b:` line in `docs/DECISIONS.md` records "shared, no headroom of its own" (assessments of
    website chats also count against the website chats' share, `WIDGET_AI_SHARE`, TINB2). The month's
    quota `ai.tokens_month` (T06C) is not checked by any AI job on main (`inbox.reply`, the workflow
    step `ai`: `autobuild/FINDINGS.md`, 22 December 2026); this job stays the same and one
    `FINDINGS:` line names it with them;
- The reply commit (`packages/server/src/inbox/ai/reply/commit.ts`): when `TurnDecision.leadFactsNoted`
  (TINB4S06) is set, or the turn's actions hold `mark_not_a_fit`, the reply's own change queues
  `job.inbox.leads.assess { leadId, conversationId }` (with `notAFit: <category>` for the latter). The
  conversation is what keeps a visitor's turn from marking the person whose address they typed.
- The merge (`leads/merge.ts`, TINB4S04): its last step queues `job.inbox.leads.assess { leadId:
  keepId }` in the change that marks the suggestion `merged` (this line is this step's).
- KINB1 (`TINB4-common.md` section 6): the job adds one more run per stored message, after it is
  stored. The tenants of `inbox/kpi.test.ts` have no `inbox.ai.leads`, so there the runner skips the
  handler; the report also has one reading of a scratch copy whose `grantFeatures` line has the key.
- The isolation entry `inbox.leads.assess` in `packages/server/test/isolation-jobs/inbox.ts`
  (events naming B's conversation or lead or C's tenant find nothing in A; nothing sent to a model
  for B or C; no row of B or C changed).
- Ported cases: those of the source's `packages/pipeline/src/composition/leads.db.test.ts` that
  apply (a scored lead for every conversation with messages; spam turned away) go into
  `job.test.ts`; each group left out (events `lead.qualified`, routing, reports) gets one `-
  TINB4S07b:` line in `docs/DECISIONS.md`.

**From the build of TINB4S04:** a merge that waits for a pending assessment answers `again` after 30 s. The line that queues the assessment after a merge goes into `finishMerge` of `leads/merge.ts`.

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.68; `docs/design/part-36.md` D12, D15; `docs/HOWTO.md` "Add a job", "React to an event"
- `packages/server/src/inbox/leads/{jobs,merge,match,fields,write,settings,binding}.ts`, `leads/assess/assess.ts`, `inbox/lead-scope.ts`; `packages/server/test/inbox/ai/lead-scope.test.ts` (visitors in a test)
- `packages/server/src/inbox/ai/reply/{commit,job,generate}.ts` (the `again` pattern, the decision), `ai/contract.ts` (`mark_not_a_fit`), `adapters/model.ts` (`stepsModelReady`, line 1087), `ai/route.ts`; `packages/server/test/inbox/ai/route.test.ts` from line 400 (the job on the eu route)
- `packages/server/test/isolation-jobs/inbox.ts`; source: `handlers.ts`, `observer.ts`, `pipeline/src/composition/leads.db.test.ts`

## Owns

- `packages/server/src/inbox/leads/job.ts` (new), `leads/jobs.ts` (registration), `leads/merge.ts` (the queue line)
- `packages/server/src/inbox/ai/reply/commit.ts` (the queue lines), `reply/job.ts` (the word `export` on `activeRuntime`); `packages/server/test/isolation-jobs/inbox.ts` (one entry)
- `packages/server/test/inbox/leads/job.test.ts` (new); `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- The tests of TINB4S01 to TINB4S07a; `packages/server/test/inbox/ai/**`, `inbox/sweep.test.ts`,
  `isolation/jobs.test.ts` keep passing as they are; every frozen file; `e2e/**`.

## Reuse and port (builder rules 14 and 15)

- Reuse before port: the job worker (`defineJob`, `onEvent`, `again`), the `commitChange` outbox,
  the event `inbox.message.stored`, `stepsModelReady`, the shared daily counter. Source, read-only:
  `/tmp/claude-0/s/147739543740/scratchpad/cs-src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`. `THIRD_PARTY.md` rows for `job.ts` and the ported
  cases (URL, branch `claude/autobuild`, paths, commit, "owner's own code", changes). Rename `contact`.
- Lines at the end of `docs/DECISIONS.md`: `- TINB4 (22 December 2026), TINB4S07b: reuse existing
  routeOf (ai/route.ts, T13C) and activeRuntime of the reply job instead of port of the source's
  model choice per business: ...` and `- TINB4 (18 December 2026), TINB4S07b: reuse existing @erp/jobs, the commitChange outbox and the event inbox.message.stored instead of port of the
  source's leads-outbox cron, store/outbox.ts and TurnObserver (observer.ts): ...`. Rule 14 does
  not apply. The reviewer treats any duplicate of main's code as a MUST.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line); in it `job.test.ts` passes
  (mock model through `modelHooks.languageModel`):
  the event path for an inbound message only; the 60-second fold (three messages, one model call);
  feature off, a tenant not `active`, no lead binding, or `stepsModelReady(route)` false (also an
  `ai.route_eu` tenant when only the default route is configured): no model call, no write, no turn;
  the limit: turn `limit`, nothing written; conversation keys stored and a `conversation_key`
  suggestion written; the reply commit queues the job for `leadFactsNoted` and for `mark_not_a_fit`,
  and the latter ends with status `not_a_fit` (for the category `other` see the end of TINB4S07a: `qualified` false, status as it was); a merge queues one assessment of the kept lead; the
  turn row holds no text; the ported cases pass
- in the same test, with a real website visitor who typed the address of V, whom the email channel
  proved: the visitor's message, their `leadFactsNoted` turn and their `mark_not_a_fit` turn start no
  assessment, change no field, status, fact, `not_a_fit_code` or key of V's lead and send nothing to the
  model; V's next message is assessed from V's messages only; a visitor alone on their lead is assessed,
  contact facts included; of two visitors on one lead each is assessed from their own chat, without
  contact facts
- KINB1 before and after, as `TINB4-common.md` section 6 says
- the new test file takes at most 20 s inside verify
- TINB3's reply tests and TINB4S04's merge test still pass in that run
- `pnpm kpi:k1 --gate` passes with `tenant jobs covered n of n` (run it in the background)
- `pnpm check:no-crm-code` passes

## Out of scope

- The procedures (TINB4S08); attack cases (TINB4S09); screens (rule 16).

## For the reviewer (independent: you did not see the work)

**After the build (orchestrator, 23 December). Repair the first two; check the others and do not undo them:**

1. **No model call for a lead that is won, lost or merged.** Nothing of the answer can be written, automatic merges never touch such a
   lead, and a customer who was won keeps writing for years: each message would use up the tenant's daily AI requests. The job
   stops before the model for a `closed` or merged lead (an open write is still settled first). When a member sets the lead back to
   an open status, the next message assesses it with its whole history. Test both. One line in `docs/DECISIONS.md`.
2. **The month's quota.** This job spends tokens by itself, so it respects `ai.tokens_month` (T06C), read the way main's own callers read it;
   no second counter. Past the quota it does what it does past the daily limit: no model call, the turn row says so, no error, and
   the next message after the month turns is assessed. If main has nothing a background job can call for this, say what is missing and leave it as finding
   F-TINB4-S07b-1. `inbox.reply` stays as it is (outside this step). Test it.
3. Registered under `inbox.core` with the check of `inbox.ai.leads` in the handler: accepted, because the two frozen KPI tests expect every run to
   end `done`. Check that a tenant without the feature pays only that early stop: one read, no turn row, no model.
4. `stayedSilent` reads `inbox.reply` turns only: right. Look for any other reader of `tenant.inbox_ai_turns` that takes an assessment's turn for a reply's.


This sends tenant data to a model and writes records as the system. Check: the lead comes only from
the run's tenant; no lead field or hidden field reaches the model; no model call inside a
transaction, without a ready model, or on another route than the tenant's; nothing a website visitor
does reaches the assessment of a proven person whose key they typed; the fold cannot drop a message for good; the reply and merge
hooks queue inside their own changes; no text in `inbox_ai_turns`. Do not read
`autobuild/reports/TINB4S07b.md` before you have formed your own findings.

## For the orchestrator

After this review, add to the track's `autobuild/FABLE_OWED.TINB4.md`: `| TINB4S07b | independent review of
the job inbox.leads.assess and its hooks (model input, system store writes) done on Opus at high;
Fable second look owed | git log --oneline --grep '^TINB4S07b' |`.

**From the build of TINB4S06:** `extractLeadFacts` throws `LeadFactsMissingError` when the model gives no usable `record_lead_facts` call. That is a failed run (the job's normal retry, then `error_code`), never an assessment without facts. One test case.

**From the review of TINB4S06:** without a live model key and without a scripted model `extractLeadFacts` always throws, so the job must stop at `stepsModelReady()` before it: no failed run, no `error_code`. One test case.

**From the review of TINB4S07a:**
- It added tenant migration `3633` (`assessed_at` on the assessment row, the exact time; the lead record's own value can be up to
  an hour old, because an equal assessment writes no record). Your gate runs the migration checks and K4 for it.
- The sweeper re-queues a stuck write every 5 minutes for as long as its job never runs, for example after `inbox.ai.leads` was
  switched off. Repair it here: it re-queues only while the feature is on for the tenant and a binding fits; otherwise the pending
  write is dropped (`writing_seq`, `pending_values` and what belongs to them cleared together), and the next assessment starts anew. Test both.
