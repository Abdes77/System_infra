# Spec of track TINB4: AI lead qualification into CRM leads

Part 36 of `docs/plan/BUILD_ORDER.md` (the unified inbox, split from TCH by the owner on 10
December 2026). The design is `docs/design/part-36.md`, section "Unified inbox (TINB), 10 December
2026" (D15, 4.2, 4.3, 5, 6); the port list, dependencies and conflicts are in
`autobuild/designs/tinb.md`. Step ids `TINB4S01` to `TINB4S09`. Migration: tenant `3630`; numbers
up to `3639` are this track's; no platform migration, no online step. Branch
`claude/final-build-tinb4`. Priority 2.

Needs: TINB3 merged (the model seam `inboxModelTurn` with the daily limit, the engine's tool hook
for `update_lead_fields`, `tenant.inbox_ai_turns`) and, through it, TINB (`inboxRecords`, the
binding, `inbox.message.stored`, `tenant.inbox_settings`). Through them: T02A, T03, T07A, T08A.

Words: an *assessment* is what the qualifier concluded about a conversation: the facts found
(name, phone, email, address, service asked, urgency, budget), a score from 0 to 100, qualified
or not, the reasons and the facts still missing. The *lead map* says which lead record type and
which of its fields receive each part of the assessment.

## Where the track starts

- TINB and TINB3 as listed above. The CRM template has `inbox_conversation` and `inbox_message`;
  the deal type's `stage` has an option `lead`, and there is no lead record type.
- T03: record history (`store.history`) tells which fields changed since a version.
- Source to port: `packages/leads/src/assess/*`, `packages/ai/src/lead-fields.ts`,
  `packages/leads/src/{handlers,jobs,observer}.ts`, `store/lead-store.ts`,
  `packages/settings/src/registry/{qualification,scoring}.ts`, `packages/core/src/contracts/lead.ts`
  at commit `5e75fe36b576617e6b0c1c77781239d5c18196c1` (builder rule 15).

## Requirements

- **QINB.60 Lead record type (CRM template).** `templates/crm/objects/lead.json` (type id
  `0190f200-0000-7000-8000-000000036003`, key `lead`, storage `json`, fields `...0363NN`):
  `name` text (label, required), `email` email, `phone` phone, `address` text, `service` text,
  `urgency` choice (`low`, `normal`, `high`, `emergency`), `budget` money, `score` number,
  `qualified` boolean, `status` choice (`new`, `qualified`, `not_a_fit`, `won`, `lost`; required,
  indexed), `channel` choice (the channel kinds), `reasons` longText, `missing` longText,
  `assessed_at` dateTime (indexed), `owner` user; rights in `roles.json` as `deal`'s;
  `inbox_conversation.json` gains `lead` (reference to `lead`, `...036111`). The template opens
  and an upgrade adds the type without conflict (`crm-template.test.ts`).
- **QINB.61 Lead map (CRM template, data).** `templates/crm/inbox/lead-map.json`: `{ typeKey:
  "lead", fields: { <assessment key>: <field key> }, statusField, qualifiedValue,
  notAFitValue }`. The inbox code reads it only as input to `inbox.settings.bindLeads`, never
  imports it; CRM words stay in `templates/crm` (check `no-crm-code`).
- **QINB.62 Binding of leads.** `inbox.settings.bindLeads({ map })` (`customize`): resolves the
  type and field keys in the published configuration, checks each field's type against
  `LEAD_ASSESSMENT_KEYS` (`packages/server/src/inbox/leads/binding.ts`), stores the ids in
  `tenant.inbox_settings.lead_binding`. `inboxRecords` allows the bound lead type from then on.
- **QINB.63 Tables.** `3630_inbox_leads.sql` as design 4.3: the two `jsonb` columns on
  `tenant.inbox_settings` and `tenant.inbox_lead_links` (protected, Drizzle, row factory,
  `client-role.extras.json`).
- **QINB.64 Settings.** Feature key `inbox.ai.leads` (off). The qualification settings
  (`tenant.inbox_settings.leads`, one zod schema in `inbox/leads/settings.ts` ported from the
  source's `qualification.ts` and `scoring.ts`): required facts, services offered, service area
  (postal codes or a radius from a point; the source's `service-area.ts`), budget floor, scoring
  weights, the score that makes a lead qualified; at most 16,384 bytes.
- **QINB.65 Assessment.** Ported pure code: `inbox/leads/assess/{assess,criteria,merge,
  service-area,text}.ts`, `inbox/leads/contract.ts`; the fact extraction `inbox/leads/fields.ts`
  (from `ai/src/lead-fields.ts`) through `inboxModelTurn({ task: 'inbox.leads' })` with one forced
  tool `record_lead_facts` whose input schema is the facts' schema; the rules turn facts and
  settings into score, qualified and reasons without the model. The source's `leads.test.ts`,
  `rules.test.ts`, `lead-fields.test.ts` pass.
- **QINB.66 The assess job.** Job `inbox.leads.assess` (queue `automation`, feature
  `inbox.ai.leads`), started by `inbox.message.stored` for inbound messages (at most once per
  conversation per 60 seconds; the rest are folded into the next run) and by TINB3's
  `update_lead_fields` tool: reads the conversation and its last 50 messages through the system
  store, runs the assessment, and writes through the lead map: creates the lead (owner = the
  conversation's assignee) and sets the conversation's `lead`, or updates the linked lead. A field
  a member changed since the inbox last wrote it (the record's history against
  `inbox_lead_links.written_values`) is never overwritten (the source's `merge.ts` rule). A lead
  whose status a member set to `won` or `lost` is not changed. Each write is one record store
  call with `commandId` made from the conversation and `assessed_seq`, so a retry writes once.
  `inbox_lead_links` is updated after the record write; the sweeper of TINB re-runs a link whose
  write is unknown.
- **QINB.67 Procedures.** `inbox.settings.bindLeads`, `inbox.leads.settings.get`, `.set`
  (`customize`); `inbox.leads.assessment.get({ conversationId })` (the last assessment of a
  conversation the caller can read, the lead returned only through `ctx.store.get`, hidden fields
  removed); `inbox.leads.assessNow({ conversationId })` (the update right on conversations; at
  most 10 per conversation per day). With `effect` and isolation inputs.
- **QINB.68 Isolation and permissions.** Attack cases: the lead is written only into the bound
  type of the same tenant; a lead map naming another tenant's ids is refused at bind; a member who
  cannot read the lead sees the assessment without the lead's values; hidden fields of the lead
  type are never sent to the model (the model sees only the conversation); `inbox.leads.assess` of
  tenant A writes nothing in B or C. `part-36.test.ts` extended with the lead type.
- **QINB.69 No screen, no browser test; ported, recorded.** As TINB's QINB.18 and QINB.19.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 1 table, 5 procedures, 1 job more | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3630` | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| KINB10 qualification | on the source's labelled conversations (scripted model): the qualified or not answer matches the label in at least 95 % | `pnpm test packages/server/test/inbox/leads/kpi.test.ts` |
| KINB11 member edits | 100 assessments after member edits: 0 member values overwritten, 0 duplicate leads | `pnpm test packages/server/test/inbox/leads/write.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

With `inbox.ai.leads` on and the lead map bound: conversations create and keep up to date a lead
in the CRM with the customer's details, a score and whether it qualifies; members see and change
leads in the generic record screens; their changes are kept. No new screen.

## Frozen clauses changed

None.

## Out of scope

Routing leads to members by rules (the source's `routing_decisions`), lead reports, CRM
connectors (HubSpot and the others stay in TCH), deduplication of leads across conversations
beyond the same identity, converting a lead into a deal or company (a workflow of T08E can do
it). Every screen.

## Decisions taken by default

- One lead per identity: a second conversation of the same customer updates the same lead while
  it is `new` or `qualified`; after `won`, `lost` or `not_a_fit` a new conversation creates a new
  lead.
- Facts the customer did not state are not guessed; the model's input says so, and the rules use
  only facts with a quote from the conversation.
- The assessment runs even when AI replies are off (it needs only `inbox.ai.leads`).

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINB4 | TINB4S06 | Lead settings: bind the lead map, required facts, services, service area, scoring, the qualified threshold | `inbox.settings.bindLeads`, `inbox.leads.settings.get`, `.set` |
| TINB4 | TINB4S06 | In the conversation view: the assessment (score, qualified, reasons, missing facts), a link to the lead, "Assess now" | `inbox.leads.assessment.get`, `inbox.leads.assessNow` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TINB4S01 | Lead type, lead map, table | build | `templates/crm/objects/lead.json`, `roles.json` lines, the `lead` field on `inbox_conversation.json`, `templates/crm/inbox/lead-map.json`; tenant `3630`; Drizzle; row factory; `crm-template.test.ts` extended; `packages/db/test/inbox-tables-4.test.ts`. Proven by `pnpm db:migrate`, the tests, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | QINB.60, QINB.61, QINB.63 |
| TINB4S02 | Binding and settings | build | `inbox/leads/{binding,settings}.ts`; feature key; `packages/server/test/inbox/leads/{binding,settings}.test.ts`. Proven by the tests | opus, medium | opus, medium | QINB.62, QINB.64 |
| TINB4S03 | Assessment | build | `inbox/leads/assess/*`, `inbox/leads/contract.ts` ported; tests ported. Proven by the tests | opus, medium | opus, medium | QINB.65 |
| TINB4S04 | Fact extraction | build | `inbox/leads/fields.ts` ported onto `inboxModelTurn`; the TINB3 tool hook `update_lead_fields`; `lead-fields.test.ts`; `kpi.test.ts` (KINB10). Proven by the tests | opus, high | opus, medium | QINB.65 |
| TINB4S05 | The assess job and lead writes | build | `inbox/leads/{job,write}.ts` (from `lead-store.ts`, `handlers.ts`, `jobs.ts`, `observer.ts`); job `inbox.leads.assess`; `write.test.ts` (KINB11); isolation-jobs entry. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (system store writes; Fable owed) | QINB.66 |
| TINB4S06 | Procedures | build | `bindLeads`, `inbox.leads.settings.*`, `assessment.get`, `assessNow`; isolation inputs; `effect`; `packages/server/test/procedures/inbox-leads.test.ts`. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (permissions; Fable owed) | QINB.67 |
| TINB4S07 | Hardening and independent review | harden | The attack cases of QINB.68; `part-36.test.ts` extended; then an agent on `opus` at `high` that saw none of the work reviews the lead writes (bound type only, member edits kept, hidden fields never sent to the model, `commandId` repeat safety); findings into `autobuild/FINDINGS.md`; lines in `autobuild/FABLE_OWED.md`. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/findings.mjs --closed TINB4S07` | opus, high | opus, high, independent | QINB.68 |
| TINB4S08 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; KINB10, KINB11; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TINB4S09 | Documents | docs | Added lines: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Bind the lead map"), `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md` rows, `THIRD_PARTY.md` complete. Proven by `pnpm verify` | sonnet, medium | opus, medium | QINB.69 |

Order: TINB4S01, TINB4S02; TINB4S03 after TINB4S01; TINB4S04 after TINB4S03; TINB4S05 after
TINB4S02 and TINB4S04; TINB4S06 after TINB4S05; TINB4S07 to TINB4S09 last, in that order.
Independent reviews run on `opus` at `high` by an agent that did not see the work and add a line to
`autobuild/FABLE_OWED.md`; no step runs on `fable`.
