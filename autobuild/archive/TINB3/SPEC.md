# Spec of track TINB3: AI reply and human takeover

Part 36 of `docs/plan/BUILD_ORDER.md` (the unified inbox, split from TCH by the owner on 10
December 2026). The design is `docs/design/part-36.md`, section "Unified inbox (TINB), 10 December
2026" (D12, D13, D14, 4.3, 5, 6, 11); the port list, dependencies and conflicts are in
`autobuild/designs/tinb.md`. Step ids `TINB3S01` to `TINB3S12`. Migrations: tenant `3620`,
`3621`; numbers up to `3629` are this track's; no platform migration, no online step. Branch
`claude/final-build-tinb3`. Priority 2.

Needs: TINB merged (`stageInbound`, `queueOutbound`, `inbox.send`, the event
`inbox.message.stored`, `tenant.inbox_settings`, `tenant.inbox_channels`, `tenant.inbox_threads`,
`inboxRecords`, the procedures file). Through TINB: T02A, T03, T07A, T08A. Not a need: T13C (the
AI adapter on `@anthropic-ai/sdk`, prepared); this track works on `askModel` as it is on `main`
and keeps working after T13C (design D12). May run beside TINB2.

Words: a *turn* is one run of the reply engine for a conversation: the prompt, up to six model
calls with tools, the guard, and a reply or an action. The *guard* checks a reply before it is
sent (no price the business did not give, no promise, no link that is not the business's, no
private data of another customer). *Takeover* is a member holding the conversation, so the AI
does not answer. A *draft* is an AI reply waiting for a member's approval.

## Where the track starts

- `packages/server/src/adapters/model.ts`: `askModel({ system, messages, tools })` → `{ text,
  toolCalls, tokens }`, the scripted stand-in without `ANTHROPIC_API_KEY`, `setMockFixtures`.
- `packages/server/src/procedures/ai.ts`: the daily limit `limits.aiRequests` (default 200) in the
  shared counters, `ai_requests` and `ai_tokens` usage.
- TINB as listed above; feature keys `inbox.core`, `inbox.email`, `inbox.test` (and TINB2's when
  merged; this track does not depend on them).
- Source to port: `packages/ai`, `packages/handoff` (takeover, opt-out), `packages/pipeline/src/
  reply`, at commit `5e75fe36b576617e6b0c1c77781239d5c18196c1` (builder rule 15).

## Requirements

- **QINB.40 Tables.** `3620_inbox_ai.sql` and `3621_inbox_ai_turns.sql` as design 4.3 (the
  added columns with defaults that keep every existing row valid; `tenant.inbox_ai_turns` with
  `tenant_fn.protect`, Drizzle, row factory, `client-role.extras.json`). `inbox_ai_turns` holds no
  conversation text.
- **QINB.41 Keys, settings, catalog.** Feature key `inbox.ai.reply` (off). The AI settings of a
  tenant (`tenant.inbox_settings.ai`) are one zod schema in `packages/server/src/inbox/ai/settings.ts`
  ported from the source's `settings/src/registry/{persona,hours,guardrails,conversation,handoff}.ts`
  (business name, what it does, tone, languages, opening hours and time zone, prices it may quote,
  topics to avoid, when to hand over), at most 16,384 bytes; the channel's `ai_mode` is `off`,
  `draft` or `auto`. The record type `inbox_conversation` gains field `ai_state` (`...036110`,
  choice `off`, `on`, `paused`). Catalog texts for the opt-out answers and the handoff notice.
- **QINB.42 Model seam (owner, 14 December 2026: no own AI harness).** The agent loop, tool
  calling, retries, streaming and structured output come from the AI SDK already on main (`ai` +
  `@ai-sdk/anthropic`, Apache-2.0; used by `packages/server/src/adapters/model.ts`): `generateText`
  with `tools` and multi-step stopping (`stopWhen: stepCountIs(6)`), through the platform's model
  adapter. `packages/server/src/inbox/ai/model.ts` is a thin wrapper `inboxModelTurn({ task,
  system, messages, tools })`; `task` is `inbox.reply` or `inbox.leads` and is passed on once
  `AI_TASKS` exists (T13C). Tests use the AI SDK's mock language model (`ai/test`), not a ported
  scripted model. Each call
  counts one `ai_requests` and its tokens (`writeUsage`) and is refused past `limits.aiRequests`
  for the tenant's UTC day, with the same counter key as `procedures/ai.ts`.
- **QINB.43 Prompt.** Ported from `ai/src/prompt/*` (`build`, `business-block`, `conversation`,
  `text`, `turn-context`, `fingerprint`, `playbook-block`, `placeholder-playbooks`, `core/index`,
  `core/reply-v1`): the system prompt from the settings, the conversation as data (customer text
  never becomes instructions; it is quoted and marked), the prompt version and fingerprint
  recorded in `inbox_ai_turns.prompt_version`. Knowledge and booking blocks are left out. The
  source's `render.test.ts`, `playbook-block.test.ts`, `prompt-versions.test.ts` pass.
- **QINB.44 Tools, no custom engine loop (owner, 14 December 2026).** Do NOT port the source's
  engine loop (`ai/src/engine/engine.ts` and its six-call loop): the turn is one `generateText` call
  with the tools below and a step limit of six (QINB.42). Port only what no library knows: the
  tool definitions (`ai/src/tools/definitions.ts`) as AI SDK `tool()`s with zod input schemas, the
  situation and hints text (`engine/{situation,hints}.ts`) as prompt parts. Tools kept:
  `handoff_to_human`, `end_conversation`, `mark_not_a_fit` (and the hook for TINB4's
  `update_lead_fields`); every other tool of the source is left out. Tools act only on the
  conversation of the turn (its id comes from the job, never from the model) and read through the
  record store. The source's `definitions.test.ts` cases that concern kept tools pass; engine-loop
  tests are replaced by a test that the step limit and tool results flow through the SDK.
- **QINB.45 Guard and hours.** Ported from `ai/src/guard/{guard,money,parse}.ts` and
  `ai/src/hours.ts`: a reply that fails the guard is not sent; the turn ends in a handoff with the
  guard's codes in `inbox_ai_turns.guard_codes`. The source's `guard.test.ts` and `hours.test.ts`
  pass.
- **QINB.46 Reply job.** Job `inbox.reply` (queue `interactive`, feature `inbox.ai.reply`),
  started by `inbox.message.stored` for an inbound message, ported from
  `pipeline/src/reply/{claim,generate,commit,job,presence}.ts`: it runs only when the tenant's AI is
  on, the channel's `ai_mode` is not `off`, the conversation is `open`, not paused and not opted
  out; it claims `reply_lease_until` (60 s), waits 5 seconds for more customer messages (the
  source's debounce), reads the conversation through the system store, runs the turn, and in one
  `commitChange` checks the pause and `handled_through_seq` again and either queues the reply with
  `queueOutbound` (`auto`; author `ai`) or stores it as a `draft` (`draft` mode), or applies the
  action. A turn that lost the race writes nothing. The model is never called inside a
  transaction.
- **QINB.47 Takeover.** Ported from `handoff/src/takeover/locks.ts` and the handoff parts of
  `domain.ts` and `service.ts`: a member's `inbox.messages.send`, `human_agent_replied` (staged by
  TINB2 when merged) and `inbox.conversations.takeOver` set `ai_paused_until` (24 hours by
  default; `null` with `until: 'released'`) and `ai_state` `paused`;
  `inbox.conversations.release` clears it and, if a customer message is unanswered, starts a turn.
  The handoff tool and a failed guard notify (`inbox.handoff`: the assignee, else the members
  with the update right on conversations, only those who can read it).
- **QINB.48 Opt-out.** Ported from `handoff/src/opt-out.ts`: `STOP` and its language variants
  mark the identity `opted_out_at`, answer once with the catalog confirmation, and stop every AI
  reply to that identity; `START` clears it. Members can still write.
- **QINB.49 Drafts.** `inbox.messages.approveDraft` (`{ messageId, text? }` → queued; edited text
  allowed; the member becomes the author of an edited draft) and `.discardDraft`; only for drafts
  the caller can read and whose conversation the caller can update.
- **QINB.50 Procedures.** `inbox.ai.settings.get`, `.set` (`customize`), channel `ai_mode` in
  `inbox.channels.update`, `inbox.conversations.takeOver`, `.release`, `approveDraft`,
  `discardDraft`, with `effect` and isolation inputs, in TINB's `inbox.ts` files.
- **QINB.51 Isolation, injection and permissions.** Attack cases: a customer message that asks
  the model to reveal other conversations, settings or members gets no tool that can; the model
  naming another conversation id in a tool call changes nothing outside the turn's conversation;
  `inbox.reply` of tenant A reads nothing of B or C; a member who cannot read a conversation
  cannot take it over or approve its draft. `packages/server/test/inbox/ai/injection.test.ts`
  replays the source's adversarial conversations (`ai/src/testing/conversations.ts`) through the
  scripted model.
- **QINB.53 Replies in the lead's context** (owner, 10 December 2026; design section 13 L6). The
  turn's context is the lead (name, channels used) and the last 30 messages of the lead across
  all its conversations, each marked with its platform and time, read through the system store
  (TINB's `inbox.leads.timeline` logic without a member's policy); the reply is written only in the
  conversation of the inbound message and sent only through its channel. A member's takeover
  (QINB.47) holds for the lead: a member who answers the lead on any platform pauses the AI on
  every conversation of that lead (`ai_paused_until` set on each open thread of the lead in the
  same change). Tests in `reply.test.ts` (a question asked on WhatsApp answered with a fact the
  customer gave by email) and `takeover.test.ts`. Steps TINB3S03, TINB3S06, TINB3S07.
- **QINB.52 No screen, no browser test; ported, recorded.** As TINB's QINB.18 and QINB.19.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 1 table, 6 procedures, 1 job more | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3620`, `3621` | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| KINB7 takeover | 200 races (member reply during a model turn): 0 AI replies sent after the member's | `pnpm test packages/server/test/inbox/ai/takeover.test.ts` |
| KINB8 guard | every guard case of the source's suite blocked; 0 blocked of its allowed cases | `pnpm test packages/server/test/inbox/ai/guard.test.ts` |
| KINB9 reply time | scripted model: inbound stored to reply queued p95 at most 8 s, debounce included | `pnpm test packages/server/test/inbox/ai/kpi.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

With `inbox.ai.reply` on and the AI switched on for a channel: new customer messages are answered
by the AI (or drafted for approval), within the tenant's daily AI allowance; a member who answers
takes the conversation over; customers can write STOP. No new screen.

## Frozen clauses changed

None. If T13C has merged when this track merges, adding `inbox.reply` and `inbox.leads` to
`AI_TASKS` is a normal change of T13C's file.

## Out of scope

Knowledge in replies, booking, photo requests and analysis, emergency escalation, follow-ups,
evaluations, the source's own model client and pricing, the EU route (T13C). Lead fields (TINB4).
Every screen.

## Decisions taken by default

- AI replies are off until both the tenant setting and the channel's mode say otherwise.
- `draft` is the suggested first mode in the documents; `auto` is allowed from the start.
- The prompt, guard and tools are English instructions; replies are in the customer's language.
- A turn stopped by the daily limit leaves the conversation to members and notifies once per day
  (`inbox.handoff` with reason `ai_limit`).
- A vendor detail written from memory (model behaviour, token counts) follows the platform
  adapter; nothing is tuned for a specific model id.

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINB3 | TINB3S08 | AI settings: on or off, persona, hours, prices, topics to avoid, handoff rules; mode per channel | `inbox.ai.settings.get`, `.set`, `inbox.channels.update` |
| TINB3 | TINB3S08 | In the conversation view: AI state, "Take over", "Give back", drafts with approve, edit and discard | `inbox.conversations.takeOver`, `.release`, `inbox.messages.approveDraft`, `.discardDraft` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TINB3S01 | Tables and settings | build | Tenant `3620`, `3621`; Drizzle; row factories; `inbox/ai/settings.ts` ported; field `ai_state` in `inbox_conversation.json`; feature key; catalog; `packages/server/test/inbox/ai/settings.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | QINB.40, QINB.41 |
| TINB3S02 | Model seam and tools on the AI SDK | build | `inbox/ai/model.ts` (thin wrapper over `generateText` with `stopWhen: stepCountIs(6)` via the model adapter); usage and daily limit; tool definitions as AI SDK `tool()`s; `packages/server/test/inbox/ai/{model,tools}.test.ts` with the SDK's mock model. Proven by the tests | opus, high | opus, high | QINB.42, QINB.44 |
| TINB3S03 | Prompt | build | `inbox/ai/prompt/*` ported; tests ported. Proven by the tests | opus, medium | opus, medium | QINB.43 |
| TINB3S05 | Guard and hours | build | `inbox/ai/guard/*`, `inbox/ai/hours.ts` ported; `guard.test.ts` (KINB8), `hours.test.ts`. Proven by the tests | opus, medium | opus, medium | QINB.45 |
| TINB3S06 | Reply job | build | `inbox/ai/reply/{claim,generate,commit,job,presence}.ts` ported; job `inbox.reply` with `onEvent('inbox.message.stored')`; `packages/server/test/inbox/ai/reply.test.ts`, `kpi.test.ts` (KINB9); isolation-jobs entry. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | opus, high | QINB.46 |
| TINB3S07 | Takeover, opt-out, handoff notice | build | `inbox/handoff/{locks,opt-out,facts,text}.ts` ported; kind `inbox.handoff`; `packages/server/test/inbox/ai/{takeover,opt-out}.test.ts` (KINB7). Proven by the tests | opus, high | opus, high, independent (permissions; Fable owed) | QINB.47, QINB.48 |
| TINB3S08 | Procedures | build | `inbox.ai.settings.*`, `takeOver`, `release`, `approveDraft`, `discardDraft`, `ai_mode`; isolation inputs; `effect`; `packages/server/test/procedures/inbox-ai.test.ts`. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (permissions; Fable owed) | QINB.49, QINB.50 |
| TINB3S09 | Hardening | harden | `injection.test.ts`; the attack cases of QINB.51; `part-36.test.ts` extended; repairs. Proven by the tests, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, medium | QINB.51 |
| TINB3S10 | Independent review | review | An agent on `opus` at `high` that saw none of the work reviews: the tools' reach (only the turn's conversation), customer text kept as data, the order "check pause, then queue" in one transaction, no model call inside a transaction, the daily limit, drafts' permissions; findings into `autobuild/FINDINGS.md`; lines in `autobuild/FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TINB3S10` | opus, high | — | QINB.51 |
| TINB3S11 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; KINB7–KINB9; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TINB3S12 | Documents | docs | Added lines: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Switch on AI replies for a channel"), `docs/RUNBOOK.md` (the AI limit, stuck leases), `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md` rows, `THIRD_PARTY.md` complete. Proven by `pnpm verify` | sonnet, medium | opus, medium | QINB.52 |

Order: TINB3S01, TINB3S02; TINB3S03 and TINB3S05 after TINB3S01 (may run at the same time);
TINB3S06 after TINB3S02, TINB3S03 and TINB3S05; TINB3S07 after
TINB3S06; TINB3S08 after TINB3S07; TINB3S09 to TINB3S12 last, in that order. Independent reviews
run on `opus` at `high` by an agent that did not see the work and add a line to
`autobuild/FABLE_OWED.md`; no step runs on `fable`.


## Change of 14 December 2026 (owner: no own AI harness)

The custom engine loop is not ported; the AI SDK on main does the loop, tool calls, retries and structured output (QINB.42, QINB.44). Step TINB3S04 is merged into TINB3S02; step ids are kept (TINB3S04 is unused). Estimate 12 → 11 steps.
