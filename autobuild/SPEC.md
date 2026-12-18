# Spec of track TINB4: lead matching across channels and AI lead qualification

Part 36 of `docs/plan/BUILD_ORDER.md` (the unified inbox, split from TCH by the owner on 10
December 2026). The design is `docs/design/part-36.md`, section "Unified inbox (TINB), 10 December
2026", with section 13 ("Lead-centred inbox", L1 to L7), which decides over D15 and 4.3 where they
differ; the port list, dependencies and conflicts are in `autobuild/designs/tinb.md`. Step ids
`TINB4S01` to `TINB4S11`. Migration: tenant `3630`, `3631`; numbers up to `3639` are this track's;
no platform migration, no online step. Branch `claude/final-build-tinb4`. Priority 2.

Needs: TINB3 merged (the model seam `inboxModelTurn` with the daily limit, the engine's tool hook
for `update_lead_fields`, `tenant.inbox_ai_turns`) and, through it, TINB (the `lead` record type
and its binding, `resolveLead`, `tenant.inbox_identities`, `inbox_identity_keys`,
`inbox_lead_state`, `inbox.leads.timeline`, `inboxRecords`, the event `inbox.message.stored`).
Through them: T02A, T03, T07A, T08A. TINB2 is not a need (the matching works on whatever channels
are merged).

Words: a *lead* is the person behind conversations on any platform (owner, 10 December 2026). A
*key* is an email address or phone number that a channel proved for an identity. A *merge
suggestion* says two leads may be one person. An *assessment* is what the qualifier concluded about
a lead: the facts found (name, phone, email, address, service asked, urgency, budget), a score from
0 to 100, qualified or not, the reasons and the facts still missing.

## Where the track starts

- TINB: `templates/crm/objects/lead.json` with `name`, `email`, `phone`, `channels`,
  `last_message_at`, `last_message_preview`, `last_channel`, `assignee`; every conversation has
  its `lead`; `resolveLead` attaches identities by proven keys and records `multiple_leads` cases
  only in its report; `inbox.leads.list`, `.timeline`, `.markRead`.
- TINB3: replies use the lead's cross-channel context; takeover holds per lead.
- T03: record history (`store.history`) tells which fields changed since a version.
- Source to port: `packages/leads/src/assess/*`, `packages/ai/src/lead-fields.ts`,
  `packages/leads/src/{handlers,jobs,observer}.ts`, `store/lead-store.ts`,
  `packages/settings/src/registry/{qualification,scoring}.ts`, `packages/core/src/contracts/lead.ts`
  at commit `5e75fe36b576617e6b0c1c77781239d5c18196c1` (builder rule 15).

## Requirements

- **QINB.60 Qualification fields (CRM template).** `lead.json` gains (ids `...0363NN` after
  TINB's): `address` text, `service` text, `urgency` choice (`low`, `normal`, `high`,
  `emergency`), `budget` money, `score` number, `qualified` boolean, `status` choice (`new`,
  `qualified`, `not_a_fit`, `won`, `lost`, `merged`; required, default `new` given by the inbox,
  indexed), `reasons` longText, `missing` longText, `assessed_at` dateTime (indexed), `merged_into`
  reference to `lead`. The template opens and an upgrade from TINB's version adds the fields
  without conflict (`crm-template.test.ts`).
- **QINB.61 Assessment map (CRM template, data).** `templates/crm/inbox/lead-map.json`: `{
  fields: { <assessment key>: <field key of lead> }, statusField, qualifiedValue, notAFitValue,
  mergedValue }`. The inbox reads it only as input to `inbox.settings.bindLeads`, never imports it
  (check `no-crm-code`).
- **QINB.62 Binding.** `inbox.settings.bindLeads({ map })` (`customize`): resolves the field keys
  on the bound lead type, checks each type against `LEAD_ASSESSMENT_KEYS`
  (`packages/server/src/inbox/leads/binding.ts`), stores ids in
  `tenant.inbox_settings.lead_binding`.
- **QINB.63 Tables.** `3630_inbox_leads_ai.sql`: `lead_binding` and `leads` `jsonb` columns on
  `tenant.inbox_settings`; `tenant.inbox_lead_assessments` and `tenant.inbox_merge_suggestions`
  as design 13 L7. `3631_inbox_identity_keys_source.sql`: `source text not null default
  'channel'` on `tenant.inbox_identity_keys` (`channel` or `conversation`). All protected, Drizzle,
  row factories, `client-role.extras.json`.
- **QINB.64 Settings.** Feature key `inbox.ai.leads` (off). The qualification settings
  (`tenant.inbox_settings.leads`, one zod schema in `inbox/leads/settings.ts` ported from the
  source's `qualification.ts` and `scoring.ts`): required facts, services offered, service area
  (postal codes or a radius; the source's `service-area.ts`), budget floor, scoring weights, the
  qualifying score; at most 16,384 bytes.
- **QINB.65 Matching and suggestions.** `inbox/leads/match.ts`: when `resolveLead` finds several
  leads for an identity's proven keys, and when an assessment finds in the conversation an email
  or phone that is a key of another lead, a row of `tenant.inbox_merge_suggestions` is written
  (once per pair and reason). Facts found in the conversation are stored as keys with source
  `conversation` and are never used by `resolveLead` to attach an identity by themselves.
- **QINB.66 Merging.** `inbox/leads/merge.ts`: `mergeLeads(db, actor, keepId, mergeId)` moves the
  merged lead's identities, keys, conversations (their `lead` field, through the store with
  `commandId`), assessments and unread state to the kept lead; fills the kept lead's empty fields;
  sets the merged lead's status `merged` and `merged_into`; never deletes a record. Resumable: the
  steps are recorded on the suggestion row (`state` `merging` with a cursor) so a crash continues.
  A suggestion whose two leads share a key proven by a channel on both sides is merged by job
  `inbox.leads.merge` without a member; every other suggestion waits for a member. A lead with
  status `won` or `lost` is never merged automatically.
- **QINB.67 Assessment.** Ported pure code: `inbox/leads/assess/{assess,criteria,merge,
  service-area,text}.ts`, `inbox/leads/contract.ts`; fact extraction `inbox/leads/fields.ts` (from
  `ai/src/lead-fields.ts`) through `inboxModelTurn({ task: 'inbox.leads' })` with one forced tool
  `record_lead_facts`; the input is the lead's whole history across its conversations (at most the
  last 200 messages, each marked with its platform), read through the system store; the rules turn
  facts and settings into score, qualified and reasons without the model. The source's
  `leads.test.ts`, `rules.test.ts`, `lead-fields.test.ts` pass.
- **QINB.68 The assess job.** Job `inbox.leads.assess` (queue `automation`, feature
  `inbox.ai.leads`), started by `inbox.message.stored` for inbound messages (at most once per lead
  per 60 seconds; later messages fold into the next run), by TINB3's `update_lead_fields` tool and
  after a merge: assesses the lead and writes the mapped fields through the system store. A field
  a member changed since the inbox last wrote it (record history against
  `inbox_lead_assessments.written_values`) is never overwritten (the source's `merge.ts` rule); a
  lead a member set to `won` or `lost` is not changed. The write carries a `commandId` made from the
  lead and `assessed_seq`, so a retry writes once; the assessment row is updated after the record
  write, and TINB's sweeper re-runs a row whose write is unknown.
- **QINB.69 Procedures.** `inbox.settings.bindLeads`, `inbox.leads.settings.get`, `.set`
  (`customize`); `inbox.leads.assessment.get({ leadId })` (the last assessment of a lead the caller
  can read; values only through `ctx.store.get`, hidden fields removed); `inbox.leads.assessNow({
  leadId })` (update right on the lead; at most 10 per lead per day);
  `inbox.leads.suggestions.list` (suggestions whose two leads the caller can read),
  `inbox.leads.suggestions.accept`, `.dismiss`, `inbox.leads.merge({ keepId, mergeId })` (update
  right on both leads). With `effect` and isolation inputs.
- **QINB.70 Isolation and permissions.** Attack cases: a merge or suggestion never involves a lead
  of another tenant; a merge needs the update right on both leads; a suggestion list never shows a
  lead the caller cannot read; assessments are written only into the bound lead type of the same
  tenant; hidden fields of the lead type are never sent to the model (the model sees the
  conversations only); a key found in conversation text never attaches an identity by itself;
  `inbox.leads.assess` and `inbox.leads.merge` of tenant A write nothing in B or C.
  `part-36.test.ts` extended.
- **QINB.71 No screen, no browser test; ported, recorded.** As TINB's QINB.18 and QINB.19.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 2 tables, 9 procedures, 2 jobs more | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3630`, `3631` | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| KINB10 qualification | on the source's labelled conversations (scripted model): qualified or not matches the label in at least 95 % | `pnpm test packages/server/test/inbox/leads/kpi.test.ts` |
| KINB11 member edits | 100 assessments after member edits: 0 member values overwritten, 0 duplicate leads | `pnpm test packages/server/test/inbox/leads/write.test.ts` |
| KINB14 merging | 200 people split over 2 to 4 leads each: after automatic merges every pair with channel-proven keys is one lead; 0 merges of pairs with only conversation keys; a merge interrupted at each step finishes with nothing lost | `pnpm test packages/server/test/inbox/leads/merge.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

With `inbox.ai.leads` on and the assessment map bound: each lead gets the customer's details, a
score and whether it qualifies, from everything the person said on every platform; leads that
are clearly one person are joined, and members confirm the others. Members' own changes to a lead
are kept. No new screen.

## Frozen clauses changed

None.

## Out of scope

Routing leads to members by rules (the source's `routing_decisions`), lead reports, CRM
connectors (the integrations tracks), un-merging (a merged lead keeps `merged_into`; undo is later
work), converting a lead into a deal or company (a workflow of T08E can do it). Every screen.

## Decisions taken by default

- Automatic merges only on keys proven by a channel on both sides; anything else is a suggestion.
- Facts the customer did not state are not guessed; the rules use only facts with a quote from
  the conversation.
- The assessment runs even when AI replies are off (it needs only `inbox.ai.leads`); matching and
  merging need only `inbox.core`.

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINB4 | TINB4S08 | Lead settings: bind the assessment map, required facts, services, service area, scoring, the qualifying score | `inbox.settings.bindLeads`, `inbox.leads.settings.get`, `.set` |
| TINB4 | TINB4S08 | In the lead view: the assessment (score, qualified, reasons, missing facts), "Assess now" | `inbox.leads.assessment.get`, `inbox.leads.assessNow` |
| TINB4 | TINB4S08 | Possible duplicates: the two leads side by side with the shared key and reason; merge (choose which to keep) or dismiss | `inbox.leads.suggestions.list`, `.accept`, `.dismiss`, `inbox.leads.merge` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TINB4S01 | Fields, map, tables | build | `lead.json` fields, `templates/crm/inbox/lead-map.json`; tenant `3630`, `3631`; Drizzle; row factories; `crm-template.test.ts` extended; `packages/db/test/inbox-tables-4.test.ts`. Proven by `pnpm db:migrate`, the tests, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | QINB.60, QINB.61, QINB.63 |
| TINB4S02 | Binding and settings | build | `inbox/leads/{binding,settings}.ts`; feature key; `packages/server/test/inbox/leads/{binding,settings}.test.ts`. Proven by the tests | opus, medium | opus, medium | QINB.62, QINB.64 |
| TINB4S03 | Matching and suggestions | build | `inbox/leads/match.ts`; the hook in `resolveLead`; `packages/server/test/inbox/leads/match.test.ts`. Proven by the test | opus, high | opus, medium | QINB.65 |
| TINB4S04 | Merging | build | `inbox/leads/merge.ts`, job `inbox.leads.merge`; `merge.test.ts` (KINB14); isolation-jobs entry. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (system store writes; Fable owed) | QINB.66 |
| TINB4S05 | Assessment | build | `inbox/leads/assess/*`, `inbox/leads/contract.ts` ported; tests ported. Proven by the tests | opus, medium | opus, medium | QINB.67 |
| TINB4S06 | Fact extraction over the lead's history | build | `inbox/leads/fields.ts` ported onto `inboxModelTurn`; the TINB3 tool hook `update_lead_fields`; `lead-fields.test.ts`; `kpi.test.ts` (KINB10). Proven by the tests | opus, high | opus, medium | QINB.67 |
| TINB4S07 | The assess job and lead writes | build | `inbox/leads/{job,write}.ts` (from `lead-store.ts`, `handlers.ts`, `jobs.ts`, `observer.ts`); job `inbox.leads.assess`; `write.test.ts` (KINB11); isolation-jobs entry. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (system store writes; Fable owed) | QINB.68 |
| TINB4S08 | Procedures | build | The procedures of QINB.69; isolation inputs; `effect`; `packages/server/test/procedures/inbox-leads.test.ts`. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (permissions; Fable owed) | QINB.69 |
| TINB4S09 | Hardening and independent review | harden | The attack cases of QINB.70; `part-36.test.ts` extended; then an agent on `opus` at `high` that saw none of the work reviews merges, suggestions, lead writes (bound type only, member edits kept, hidden fields never sent to the model, `commandId` repeat safety, conversation keys never attaching identities); findings into `autobuild/FINDINGS.md`; lines in `autobuild/FABLE_OWED.md`. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/findings.mjs --closed TINB4S09` | opus, high | opus, high, independent | QINB.70 |
| TINB4S10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; KINB10, KINB11, KINB14; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TINB4S11 | Documents | docs | Added lines: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Bind the assessment map"), `docs/RUNBOOK.md` (an interrupted merge), `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md` rows, `THIRD_PARTY.md` complete. Proven by `pnpm verify` | sonnet, medium | opus, medium | QINB.71 |

Order: TINB4S01, TINB4S02; TINB4S03 after TINB4S01; TINB4S04 after TINB4S03; TINB4S05 after
TINB4S01; TINB4S06 after TINB4S05; TINB4S07 after TINB4S02, TINB4S04 and TINB4S06; TINB4S08 after
TINB4S07; TINB4S09 to TINB4S11 last, in that order. Independent reviews run on `opus` at `high` by
an agent that did not see the work and add a line to `autobuild/FABLE_OWED.md`; no step runs on
`fable`.
