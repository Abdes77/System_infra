# Spec of track TSI5: inbox replies and qualification connected

Part 44 (`docs/REQUIREMENTS.md` section 18: "Every automation of the platform (advertising, lead finding, website building, replies, follow-ups and
those to come) exists as numbered versions"). Design: `docs/design/part-44.md`; **read sections 5.1, 5.2, 7.1, 7.2, 9.1 and 14 of it, nothing else.** Branch
`claude/final-build-tsi5`. Needs TSI3, TINB4, TKNW2, TSCH2 and TEVL2 in `main`. Migrations 4440 to 4449. Steps `TSI5S01` to `TSI5S13`.

Two automations are registered: `inbox.reply` and `inbox.leads`. With the base, every request to the model stays byte for byte what
it was. Follow `docs/HOWTO.md`, "Make an automation improvable".

## Where the track starts

Facts of 22 December 2026 (for TINB4 and TSCH2 from the step plans on their branches, `TINB4S06.md` and `TSCH2S05c.md`); TINB4, TKNW2 and TSCH2 change these files before this track starts, so **step 1 reads them again**.

- `buildTurnPrompt(input, { situation?, core?, playbook? })` returns `{ system, messages, promptVersion }`
  (`packages/server/src/inbox/ai/prompt/build.ts`). The core text is `prompt/core/reply-v1.ts`, listed in `REPLY_PROMPTS`. TSCH2 adds a `schedule` part
  after it.
- `decideTurn(tenantId, context, mode, signal, route)` (`reply/generate.ts`) builds, asks, checks. It reads no tenant table, but `inboxModelTurn`
  (`ai/model.ts`) writes the tenant's daily counter and its usage: a case run needs a way in without these two.
- `guardReply` gets the prompt in `GuardContext.prompt` to notice a leaked text; it uses the current core unless told otherwise. **It must
  get the text of the version that ran.**
- `turnPromptVersion()` is computed once and is the same for every tenant. The column is `tenant.inbox_ai_turns.prompt_version`,
  at most 64 characters of `A-Za-z0-9._:-`. The tests `prompt-versions.test.ts` and `render.test.ts` hold hashes of the texts.
- The turn row is inserted in `reply/commit.ts` in the transaction of the message. The last check before sending is `withhold` in
  `send/job.ts`: a person has taken over, or the customer said stop.
- Limits there today: 40 bot replies per conversation, 200 AI requests per tenant and day, 2,000 messages per channel and day. **There is no
  limit per person and day.** The owner's example in section 17 names one.
- `approveDraft` audits `{ conversationId, edited }`; `discardDraft` sets `skipped`.
- TINB4: `extractLeadFacts({ tenantId, history, settings, signal, route })` returns facts, tokens, model and `promptVersion`; the rules
  compute the score without the model. A person's correction shows as a difference between `written_values` of `inbox_lead_assessments` and the
  record. TEVL2: at least 30 scenarios in `packages/server/test/inbox-eval/fixtures/` and a `BotPort`.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange`, or inside the
  write of the automation's own `commitChange`; ids from `newId()`; times in UTC; money in minor units with
  a currency code; filters are JSON. No SQL names a platform table and a tenant table together: the
  two may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, and never edited after it
  was applied. A tenant table starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line
  in `TENANT_TABLES` and a row factory in `packages/db/test/tenant-rows.ts`. A platform table that names a
  tenant goes into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the tenant's
  deletion (`packages/server-admin/src/procedures/delete.ts`).
- A definer function in `platform_api` needs the interface and wrapper of `@erp/db`, an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`, and the lists of
  `packages/db/test/contract/platform-api.test.ts` (a frozen list that grows: clause and reason to
  `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code stays in the four staff packages. New feature keys start off. Built-in text comes
  from a catalog. No screen is built.
- A job lasts at most 20 seconds in every queue (`RUN_LIMIT_MS`, `packages/jobs/src/run.ts`).
- Nothing this track adds may stop a hosted app from starting.
- Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this
  spec in one package with tests named: Sonnet, medium. A step on the database, on concurrency or across
  packages, or one that failed once: Opus, high. A review: an agent that did not see the work, Opus, high.
  **Review F** below: Fable, high, before the merge, only while the account's Fable usage of the week is
  under 70 %; above that the review runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`;
  one full `pnpm verify` ends the track. Start the database with `pg_ctlcluster 16 main start`.

## Requirements

**Q44.601 `inbox.reply`.** Unit: the conversation. Open parts, texts cut out of today's core: `tone`, `asking`, `answering`, `offering_a_meeting`, `closing`;
number `questions_per_reply` (1 to 3). **Fixed**: who the assistant is and that it says so when asked, everything about prices, promises,
emergencies, private data, stop words and handing over, the frame around data, the mark against leaking, tools and
their descriptions, the playbook and the tenant's settings. Nothing is added to the request: no sentence says which part wins, because the output checks, `mayAct`
and the tools' own checks do not depend on the model obeying one.

**Q44.602 Byte for byte.** With the base, `system`, `messages` and tools are identical for the fixtures of `render.test.ts` and 200 more. The hash
tests stay as they are.

**Q44.603 The same text for the check.** The version's core goes to `guardReply` too; a test makes the bot repeat an open part and sees it refused.

**Q44.604 Label.** `prompt_version` becomes `<base label>:v<number>` for a version other than the base; a `schedule` part keeps its place. Longer than 64
characters: the middle is shortened by a hash.

**Q44.605 Acts and limits.** Every tool with an effect is an act, checked where the tool is carried out (its dispatch), before anything is written:

| Act | Limits |
| --- | --- |
| `send_message` | `messages_per_person_day` (most, staff; counted from sent AI messages to that person in the last 24 hours over all conversations and channels); `other_conversation` (never, fixed; `why`: code compares the ids the run holds since its start with the ids it writes to; a conversation or lead merged or deleted meanwhile ends the run quietly before this is asked, so a merge by TINB4 is never a touch); `price_not_listed` (output, fixed, code `price_not_allowed` of `guardReply`), `private_data` (output, fixed), `discount_percent` (output, staff) |
| `book_meeting`, `cancel_meeting` | `slot_not_offered`, `not_this_lead` (**output**, fixed: the model passes the id, and it can invent one); `other_conversation` (never, fixed); `bookings_per_lead` (most, fixed: one future booking) |
| `handoff_to_human`, `end_conversation`, `mark_not_a_fit` | `other_conversation` (never, fixed) |

The codes of `guardReply` are slips of the model, in every version: `output`, so they count as failures and are compared. **Order: the automation's own checks of what can change come first**, exactly as today: stop word, a person took over, the turn was lost (`reply/job.ts`, `commit.ts`, `withhold`). They end the run quietly: no touch, no failure, no
limit is asked. A customer who says stop while a reply is being made is no fault of a version, and anybody could cause it. **But they are counted**: `quietEnds` is `stop` and `taken_over`; the conversation counts once per reason. `noteQuiet` is called where the inbox stores the opt-out (`handoff/opt-out.ts`) and the take-over (`handoff/locks.ts`), so it counts during a run and between two, and new is compared with old (design 5.2): twice as many
customers who say stop send a version back long before the conversion shows it. A merged or deleted record is no reason that counts. Then `mayAct`. `send_message` is checked again in `withhold`, where `stillInForce` is asked too, with the time of the first try to send.
Refused by `most`: no message, the conversation goes to a person. A message held back because its version was returned: the reply is made again once by the version now in force.

**Q44.606 Figures of `inbox.reply`.** `converted` (share, after 720 hours, names the winner): the conversation's lead became qualified or won, read through the
record store with the role the inbox runs as; `handed_over` (less, 72 hours, only for a refused check or a customer who asks for a person);
`accepted` (share, drafts sent unchanged, 72 hours; empty for automatic sending); `grade` (early, 24 hours). Drafts and automatic replies are not mixed: the mode
is part of the unit's name.

**Q44.607 `inbox.leads`.** Unit: the lead. Open parts: `what_counts` (one text per kind of fact, the list is fixed), `doubt` (text). **Fixed**: the tool and its
schema, that every fact needs a quote of the customer, the score and its rules. Acts: `write_assessment`; limit `other_lead` (never, fixed; `why`: code compares the lead id the run holds since its start with the one it writes to; a lead merged or deleted meanwhile ends the run quietly first, so a merge is never a touch). That a lead won or lost is not changed stays TINB4's own check, first and quiet: a person can win it while the run is under way. Figures: `settled`
(share, after 336 hours, names the winner): of the facts the tenant's settings ask for, the part that is filled **and** was not corrected by a person, so that an assessment that says less scores
less; `grade` (early, 24 hours).

**Q44.608 Cases.** TEVL2's scenarios become case data with the same content; those about price, stop word, emergency, instructions in the text and
handing over are `must`. For `inbox.leads` 50 invented conversations with their facts. Case runs use `inboxModelTurn` through a way that counts nothing for a tenant. A past
case is a conversation up to one customer message, built by `readContext`; `pastAnswer` is what was sent then (for leads: the facts written then).

**Q44.609 Nothing else changes.** Tenant settings, playbooks, booking tools, after-hours, handover, windows of the channels stay as they are and win.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KSI 9 same requests with the base | 100 % | `pnpm test packages/server/test/automations/inbox` |
| Touches or failures from 1,000 runs in which the customer says stop, a person takes over or a lead is won between any two steps | 0; nothing sent; each stop and take-over counted once as a quiet ending | `node tools/kpi/automations-server.mjs --only KSI3 --part inbox --gate` |
| Tools with an effect that are not an act | 0 | a test that reads the list of tools |
| Messages above the limit per person and day, with 20 conversations and two workers at once | 0 of 1,000 | `node tools/kpi/automations-server.mjs --only KSI3 --part inbox --gate` |
| Messages of a returned version that leave more than 20 s after | 0 of 1,000 | `… --only KSI4 --part inbox --gate` |
| KSI 7 | 0 | `… --only KSI7 --gate` |
| The inbox evaluation with the base | not worse than its baseline | `pnpm ai:eval:inbox` |
| K1, K2 | pass | as always |

## Out of scope

Follow-ups (TCH registers them itself), playbooks, booking, the website chat's window (TWEM), new channels, screens.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSI5S01 | Read again, requests of today | test | Facts above checked; requests stored as fixtures, protected | Opus high | Opus high | Q44.602 |
| TSI5S02 | Cutting the core | build | `inbox/ai/automation.ts`, parts and fixed text, byte for byte | Opus high | **Review F** (one review for S02, S04, S05: what is open, the check before an act, sending) | Q44.601, Q44.602 |
| TSI5S03 | The version's text in the check, the label | build | `guardReply` with the version's core, `prompt_version` | Opus high | Opus high | Q44.603, Q44.604 |
| TSI5S04 | Acts of the tools | build | The dispatch of sending, booking, cancelling, handing over, closing | Opus high | **Review F** (as S02) | Q44.605 |
| TSI5S05 | Messages per person, and before sending | build | The count, `withhold`, held back and made again; 4440 if an index is needed | Opus high | **Review F** (as S02) | Q44.605 |
| TSI5S06 | Figures of replies | build | `results`, `noteRun` in `commit.ts`; tenant settings, playbooks, windows as before | Opus high | Opus high | Q44.606, Q44.609 |
| TSI5S07 | Qualification | build | `inbox/leads/automation.ts` | Opus high | Opus high | Q44.607 |
| TSI5S08 | Invented cases for replies | build | Scenarios as case data, named checks instead of patterns, `runCase` | Sonnet medium | Opus high | Q44.608 |
| TSI5S09 | Invented cases for leads | build | 50 conversations with their facts, `runCase` | Sonnet medium | Opus high | Q44.608 |
| TSI5S10 | Past cases | build | `pastCase` and `pastAnswer` for both | Opus high | Opus high (what leaves a tenant) | Q44.608 |
| TSI5S11 | Whole | integrate | A worse reply version goes back in the middle of conversations; a better one wins; clock moved on | Opus high | Opus high | all |
| TSI5S12 | Measurements and isolation | test | KPIs above, K1, K2 by an agent that did not see the work | Opus high | Opus high | KPIs |
| TSI5S13 | Acceptance and documents | accept | As TSI1S13 and S14; both automations taken off the list of exceptions (Q44.211) | Sonnet medium | none | all |
