# TINB4S01 · Qualification fields, the lead map, tenant migrations 3630 and 3631

## Outcome

What lead qualification and merging store gets a fixed shape (`autobuild/SPEC.md` QINB.60, QINB.61, QINB.63; `docs/design/part-36.md` 13 L5, L7):
- `templates/crm/objects/lead.json` (TINB's type `0190f200-0000-7000-8000-000000036003`, fields
  `...036301` to `...036308` today) gains, with labels as language maps and option ids equal to
  their keys: `address` text (`...036309`), `service` text (`...036310`), `urgency` choice `low`,
  `normal`, `high`, `emergency` (`...036311`), `budget` money (`...036312`), `score` number
  (`...036313`), `qualified` boolean (`...036314`), `status` choice `new`, `qualified`,
  `not_a_fit`, `won`, `lost`, `merged` (`...036315`; required, indexed, `defaultValue: { formula:
  '"new"' }` so every lead the ingest already creates gets `new` without any inbox code knowing the
  field), `reasons` longText (`...036316`), `missing` longText (`...036317`), `assessed_at`
  dateTime (`...036318`, indexed), `merged_into` reference to `lead` (`...036319`, `onDelete:
  clear`). Roles are unchanged (the lead type already has the `deal` rights).
- `templates/crm/inbox/lead-map.json` (data, never imported; outside `objects/`, so the seed does
  not load it): `{ "fields": { "name": "name",
  "email": "email", "phone": "phone", "address": "address", "service": "service", "urgency":
  "urgency", "budget": "budget", "score": "score", "qualified": "qualified", "reasons": "reasons",
  "missing": "missing", "assessedAt": "assessed_at", "mergedInto": "merged_into" }, "statusField":
  "status", "qualifiedValue": "qualified", "notAFitValue": "not_a_fit", "mergedValue": "merged",
  "closedValues": ["won", "lost"] }`. `closedValues` is beyond the spec's map (won and lost leads
  stay untouched, QINB.66, QINB.68): one `- TINB4S01:` line at the end of `docs/DECISIONS.md`.
- Tenant migration `packages/db/migrations/tenant/3630_inbox_leads_ai.sql`, additive:
  - `tenant.inbox_settings` gains `lead_binding jsonb not null default '{}'` (an object, at most
    8,192 bytes of its text) and `leads jsonb not null default '{}'` (an object, at most 16,384).
  - `tenant.inbox_lead_assessments (tenant_id uuid not null, lead_id uuid not null, type_id uuid
    not null, assessed_seq int not null default 0, writing_seq int, command_id uuid,
    pending_values jsonb, pending_base_version int, written_values jsonb not null default '{}',
    written_version int, assessment_hash text, not_a_fit_code text, requested_at timestamptz,
    last_run_at timestamptz, error_code text, updated_at timestamptz not null default now(),
    primary key (tenant_id, lead_id))`. Comment the contract in the SQL: `assessed_seq` is the
    last assessment whose record write is confirmed; `writing_seq` (> `assessed_seq`, null when
    none) one whose write started, with its `command_id` (made by `newId()` before the write),
    `pending_values` (field id → value) and `pending_base_version` (the record version the write
    expects, passed as `expectedVersion`); `not_a_fit_code` the category of TINB3's
    `mark_not_a_fit` kept as a disqualifying signal (TINB4S07b); `written_values` / `written_version`
    what the inbox last wrote and the record version after it (record data: read only after the
    lead was read through the store); `requested_at` / `last_run_at` the 60-second fold. Checks: `assessed_seq >= 0`;
    `writing_seq is null or writing_seq > assessed_seq`; `(writing_seq is null) = (command_id is
    null)`, the same for `pending_base_version`; both jsonb objects (pending one null or object), each
    at most 65,536 bytes; `assessment_hash ~ '^[0-9a-f]{64}$'`; `error_code`, `not_a_fit_code ~
    '^[a-z][a-z_]{0,39}$'`. Index `(tenant_id, updated_at) where writing_seq is not null`.
  - `tenant.inbox_merge_suggestions (tenant_id uuid not null, id uuid not null, type_id uuid not
    null, lead_id uuid not null, other_lead_id uuid not null, reason text not null, key_kind text,
    state text not null default 'open', keep_lead_id uuid, merge_cursor jsonb not null default
    '{}', decided_by uuid, decided_at timestamptz, created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(), primary key (tenant_id, id))`. The pair is
    stored ordered (`lead_id < other_lead_id`). Checks: `reason in ('shared_channel_key',
    'unverified_channel_key', 'conversation_key', 'member')` (only `shared_channel_key`, a key
    verified by a channel on both sides, merges automatically; TINB4S03); `key_kind in ('email',
    'phone')`, null only for `member`; `state in ('open', 'merging', 'merged', 'dismissed')`; `keep_lead_id` null or one of the pair,
    and not null when `state` is `merging` or `merged`; `merge_cursor` an object of at most 16,384
    bytes. Unique `(tenant_id, lead_id, other_lead_id, reason)` (once per pair and reason); index
    `(tenant_id, state, updated_at)`; index `(tenant_id, other_lead_id)`. No key value is stored
    (personal data; the list shows reason and key kind only).
  - `tenant.inbox_ai_turns`: the outcome check re-created with `assessed` added (drop and add, `not
    valid` then `validate`, as `3723_…` does); task `inbox.leads` is already allowed.
  - Both new tables: no foreign key; `select tenant_fn.protect('tenant.<name>')`.
- `3631_inbox_identity_keys_source.sql`: `tenant.inbox_identity_keys` gains `source text not null
  default 'channel'`, check `in ('channel', 'conversation')`. Every existing key stays `channel`.
- Drizzle descriptions in `packages/db/src/schema/tenant.ts` (beside `inboxLeadState`,
  `inboxAiTurns`, lines 1206-1490; `inboxSettings` gains the two columns, `inboxIdentityKeys`
  `source`); row factories `inbox_lead_assessments`, `inbox_merge_suggestions` in
  `packages/db/test/tenant-rows.ts`; `"SELECT, INSERT, UPDATE, DELETE on tenant.<name>"` lines in
  `packages/db/test/client-role.extras.json`; `TENANT_TABLES` in `packages/db/src/tenant-tables.ts`:
  both `restore` (derived from the lead records, as `inbox_lead_state`), and the count and title of
  the case "has 53 restore, 36 keep, …" of `packages/db/test/tenant-tables.test.ts` updated (53
  becomes 55; the 38 `keep` tables stay).
- First, on the untouched branch, run one full `pnpm verify` (background, 1,000 to 1,900 s; common
  file section 1) as the baseline: report its wall time, how it ended,
  `node tools/test/count.mjs --slowest 15 .tmp/verify`, and the seconds of
  `packages/server/test/isolation/inbox.test.ts` and
  `packages/permissions/test/matrix/part-36.test.ts` (TINB4S09 compares with them), all read before
  another `tools/verify.mjs` run empties `.tmp/verify/`. This step's new test files take at most 20 s
  together inside the full verify.

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.60, QINB.61, QINB.63; `docs/design/part-36.md` 4.2, 13 L2, L5, L7
- `docs/HOWTO.md` "Add a migration", "Add a tenant table"; migrations `tenant/3606_inbox_leads.sql`, `3621_inbox_ai_turns.sql`, `3723_schedule_connector_calls_source.sql`
- `packages/db/test/inbox-ai-tables.test.ts` (test shape), `packages/db/test/tenant-rows.ts` lines 477-555 (the inbox factories)
- `templates/crm/objects/lead.json`; `packages/config/test/templates/crm-inbox-upgrade.test.ts` (pattern; `docs/HOWTO.md` "Add a record type to the CRM template": an upgrade test of your own, with its own list of removed objects)

## Owns

- `packages/db/migrations/tenant/3630_inbox_leads_ai.sql`, `3631_inbox_identity_keys_source.sql`; `packages/db/test/inbox-leads-tables.test.ts` (new)
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json`, `packages/db/test/tenant-tables.test.ts` (additions)
- `templates/crm/objects/lead.json`, `templates/crm/inbox/lead-map.json` (new); `packages/config/test/templates/crm-leads-upgrade.test.ts` (new), `crm-inbox-upgrade.test.ts` (the lead field list);
  `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file (`packages/*/test/contract/**`, `docs/contracts/**`); applied migrations; `e2e/**`.

## Interfaces

- Provides the tables, columns, fields and map to TINB4S02 on. Spec names corrected to the code:
  `crm-template.test.ts` is the new `crm-leads-upgrade.test.ts`, `inbox-tables-4.test.ts` is
  `inbox-leads-tables.test.ts` (the folders' naming).

## Reuse and port (builder rules 14 and 15)

- Reuse before port (nothing is ported here). Write at the end of `docs/DECISIONS.md`: `- TINB4 (18 December 2026), TINB4S01: reuse existing
  lead record type of TINB (templates/crm/objects/lead.json) instead of port of the source's leads
  table and lead-store schema: the qualification fields are added to it.` and `- TINB4 (18 December
  2026), TINB4S01: reuse existing tenant.inbox_ai_turns (TINB3) instead of port of the source's
  model-call log: its task already allows inbox.leads; 3630 adds only the outcome assessed.`
- Rule 14 does not apply. The reviewer treats any duplicate of main's code as a MUST.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line); in it,
  `packages/db/test/inbox-leads-tables.test.ts` passes: every new check refuses a bad value (sizes,
  `writing_seq` not above `assessed_seq`, a command id or base version without a writing seq,
  hash, codes, reason, key kind null for a non-member reason, state, `keep_lead_id` outside the
  pair, unordered pair, a second row of the same pair and reason, `source`); `assessed` is
  accepted as an outcome; existing rows get the defaults; both tables isolated per tenant
- in the same run `crm-leads-upgrade.test.ts` passes (the upgrade from TINB's lead type plans
  without an issue and adds the eleven fields), TINB's inbox tests still pass (the ingest creates
  leads with status `new`), as do the CRM template tests main gained since the plan
  (`packages/server/test/crm-template.test.ts`, `crm-template-reach.test.ts`,
  `packages/server-admin/test/crm-upgrade.test.ts`, `tools/seed/crm-seed.test.ts`: T10D's quotes and
  interactions), and the new files take at most 20 s together
- `pnpm db:migrate && pnpm db:migrate` and the same with `--target test` succeed; `pnpm check:migrations` passes
- `pnpm test:contract packages/db/test/contract/client-role.test.ts` and `pnpm check:no-crm-code` pass
- `pnpm kpi:k1 --gate` passes with `tenant tables covered n of n` (run it in the background)
- `K4_STEP=TINB4S01 pnpm kpi:k4 --gate` passes (run it in the background); since the merge the
  rehearsal holds back migrations main does not have and applies them in its step 4 under load, so
  its line "migrations held to step 4" names `tenant/3630_…` and `tenant/3631_…`
- the report holds the baseline verify time and slowest files

## Out of scope

- Code that uses these tables or the map (TINB4S02 on); no screen, no browser test (rule 16).

## For the reviewer (independent: you did not see the work)

Tenant isolation: primary keys from `tenant_id`, `tenant_fn.protect`, no foreign key, client-role
lines, restore kinds; no key value or text in the suggestion table; defaults keep rows valid;
jsonb bounded; field ids `...036309`-`...036319`; the `status` default reaches ingested leads. Do
not read `autobuild/reports/TINB4S01.md` before you have formed your own findings.

## For the orchestrator

After this review, add to the track's `autobuild/FABLE_OWED.TINB4.md`: `| TINB4S01 | independent
review of tenant 3630, 3631 and the lead fields (tenant isolation) done on Opus at high; Fable
second look owed | git log --oneline --grep '^TINB4S01' |`.

**Reviewer, the diff of this step:** the range in your prompt starts at 196b224c (18 December), before main was merged, so it also shows main's changes. The step's own changes are only the commit named "built" in that range (`git show <built>`); review that.
