# TINB3S01 · Tables 3620 and 3621, the AI settings schema, `ai_state`, feature key and catalog

## Outcome

Everything later steps of the AI reply store or read has a fixed shape (`autobuild/SPEC.md`
QINB.40, QINB.41; `docs/design/part-36.md` 4.3):

- Tenant migration `packages/db/migrations/tenant/3620_inbox_ai.sql`, additive, every existing
  row valid: `tenant.inbox_settings.ai jsonb not null default '{}'` (check: an object of at most
  16,384 bytes of `ai::text`); `tenant.inbox_channels.ai_mode text not null default 'off'` (check
  `in ('off', 'draft', 'auto')`); on `tenant.inbox_threads`: `ai_paused_until timestamptz`,
  `ai_paused_by uuid`, `reply_lease_until timestamptz`, `handled_through_seq int not null default
  0` (check `>= 0`). Contract for every later step (comment it in the SQL): `ai_paused_until` null
  means not paused; a time in the future means paused until then; `'infinity'` means paused until
  a member releases it; `ai_paused_by` is the member who paused, null when the AI handed over.
- Tenant migration `3621_inbox_ai_turns.sql`: `tenant.inbox_ai_turns (tenant_id uuid, id uuid,
  conversation_id uuid not null, task text not null, outcome text not null, tokens int not null
  default 0, model text, prompt_version text, guard_codes text[] not null default '{}', message_id
  uuid, created_at timestamptz not null default now(), primary key (tenant_id, id))`
  (`message_id`: the outbound message the turn queued or drafted, null when none; one column more
  than design 4.3, recorded in `docs/DECISIONS.md` as a TINB3S01 line); checks `task in
  ('inbox.reply', 'inbox.leads')`, `outcome in ('replied', 'drafted', 'handoff', 'ended',
  'not_a_fit', 'silent', 'limit', 'opted_out', 'failed')`, `tokens >= 0`; index
  `(tenant_id, conversation_id, created_at desc)`; no foreign key; `select
  tenant_fn.protect('tenant.inbox_ai_turns')`. It holds no text of the conversation.
- Drizzle descriptions of the new columns and table in `packages/db/src/schema/tenant.ts` (the
  inbox section near line 1057); a row factory `inbox_ai_turns` in `packages/db/test/tenant-rows.ts`
  (and the new thread columns where its factory needs them); the line `"SELECT, INSERT, UPDATE,
  DELETE on tenant.inbox_ai_turns"` in `packages/db/test/client-role.extras.json` (default grants,
  as the other inbox tables); the restore manifest entry `inbox_ai_turns: { restore: 'keep' }` in
  `packages/db/src/tenant-tables.ts` (a record of model calls already made and paid, like
  `inbox_messages`; `docs/HOWTO.md` "Add a tenant table").
- `packages/server/src/inbox/ai/settings.ts`: one zod schema `inboxAiSettingsSchema` and type
  `InboxAiSettings` for `tenant.inbox_settings.ai`, ported from the source's
  `packages/settings/src/registry/{persona,hours,guardrails,conversation,handoff}.ts` (each
  setting becomes a camelCase key with the source's default, bounds and choices; labels and help
  text are not ported), plus what those files do not hold: `enabled` (default `false`),
  `business` (`name`, `description` of what it does, `languages`, `timeZone` checked with
  `isTimeZone` of `@erp/money`), `prices` (at most 50 items `{ label, amountMinor, currency }`,
  money in minor units with a code checked by `isCurrency` of `@erp/money`; CLAUDE.md), and
  `optOut` (`stopWords`, `startWords`, from `follow-up.ts` `follow_up.opt_out_keywords` and
  `opt_in_keywords`, with their defaults and language variants). Exports: `parseAiSettings(value)`
  (defaults filled; `ValidationError` with paths; refuses more than `AI_SETTINGS_MAX_BYTES =
  16_384`), `readAiSettings(db)` (never throws for a bad stored value: it answers the defaults with
  `enabled: false` and the issues), `AI_SETTINGS_MAX_BYTES`. Later steps may add optional keys
  with defaults; nothing is removed.
- Field `ai_state` on `templates/crm/objects/inbox_conversation.json`: id
  `0190f200-0000-7000-8000-000000036110`, choice with options `off`, `on`, `paused` (labels as
  language maps), not required. The binding (`packages/server/src/inbox/binding.ts`) learns it as
  an optional field: bound when the type has a choice field of that key; missing or of another type
  it is left unbound with no issue, and a binding stored before this change stays valid (no
  `inbox_binding_stale`). Later steps write `ai_state` only when it is bound.
- Feature key `inbox.ai.reply` (starts off) in `packages/config/src/features.ts`; catalog keys in
  `packages/server/src/inbox/locales/en.json`: `ai.optOut.confirmed` (the one answer to STOP),
  `ai.optOut.lifted` (the answer to START), `ai.handoff.customerNotice` (what the customer is told
  when a reply is held back and a member takes over).

## Read

- `autobuild/SPEC.md` (QINB.40, QINB.41); `docs/design/part-36.md` sections 4.3 and D13
- `docs/HOWTO.md` "Add a migration", "Add a tenant table", "Add a feature key"
- `packages/db/migrations/tenant/3600_inbox_settings.sql`, `3601_inbox_channels.sql`, `3603_inbox_threads.sql`, `3606_inbox_leads.sql`
- `packages/db/src/schema/tenant.ts` lines 1050–1250; `packages/db/test/tenant-rows.ts` lines 355–430; `packages/db/test/inbox-tables.test.ts` (shape of the new test)
- `packages/server/src/inbox/binding.ts`; `packages/server/test/inbox/binding.test.ts`; `packages/config/test/templates/crm-inbox-upgrade.test.ts`
- Source: `packages/settings/src/registry/{persona,hours,guardrails,conversation,handoff,follow-up}.ts`

## Owns

- `packages/db/migrations/tenant/3620_inbox_ai.sql`, `3621_inbox_ai_turns.sql`
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` (additions)
- `packages/db/test/inbox-ai-tables.test.ts` (new)
- `packages/server/src/inbox/ai/settings.ts`, `packages/server/test/inbox/ai/settings.test.ts` (new)
- `packages/server/src/inbox/binding.ts`, `packages/server/test/inbox/binding.test.ts`, `templates/crm/objects/inbox_conversation.json`, `packages/config/test/templates/crm-inbox-upgrade.test.ts` (the optional field)
- `packages/config/src/features.ts`, `packages/server/src/inbox/locales/en.json`, `THIRD_PARTY.md` (additions)
- `docs/DECISIONS.md` (new lines at its end only: the `message_id` column and the pause encoding)

## Do not change

- Every frozen file (`packages/*/test/contract/**`, `docs/contracts/**`); applied migrations; `e2e/**`.

## Interfaces

- Provides the columns and table above to TINB3S02 to TINB3S08, `InboxAiSettings`,
  `parseAiSettings`, `readAiSettings` to TINB3S03, TINB3S05, TINB3S06 and TINB3S08, and the
  optional binding `bindings.inbox_conversation.fields.ai_state` (may be undefined).
- Reuses (rule 15; `docs/DECISIONS.md` lines "TINB3 (15 December 2026)"): `opted_out_at` of
  `tenant.inbox_identities` (3602) for the opt-out, so 3620 adds no opt-out column;
  `isTimeZone`, `isCurrency` of `@erp/money`. No settings machinery exists on main; do not port the
  source's registry DSL (`defineCategory`, `setting`, `f.*`).

## Reuse and port (builder rules 14 and 15)

- Reuse before port (rule 15, owner, 15 December 2026): use or extend what main has (named under
  Interfaces), never write a second copy; port from the owner's Customer-Support code only what main
  lacks. Source, read-only: `/tmp/claude-0/s/440333273814/scratchpad/cs/src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if that folder is gone, read a file with `gh api
  'repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1' --jq
  .content | base64 -d`. Each copied or adapted file gets a `THIRD_PARTY.md` row: file,
  `https://github.com/Abdes77/customer-support` branch `claude/autobuild` and the source path, that
  commit, licence "owner's own code", changes made. Rename the source's `contact` to `customer` or
  `identity` (`pnpm check:no-crm-code` also refuses `deal` and `company`).
- Existing code (rule 14): for a generic piece, installed packages first, then the npm registry,
  then GitHub; MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL only; nothing from n8n or
  the projects of `docs/SPEC.md` section 4. Say in your report what you searched and used.
- The reviewer treats a duplicate of something main already has as a MUST fix.

## Done when

- `pnpm verify` exits 0 (start the database first: `pg_ctlcluster 16 main start`)
- `pnpm db:migrate && pnpm db:migrate` and the same with `--target test` succeed; `pnpm check:migrations` passes
- `pnpm test packages/db/test/inbox-ai-tables.test.ts packages/db/test/tenant-tables.test.ts` passes: every new check refuses a bad value (`ai` not an object or over 16,384 bytes, `ai_mode`, `handled_through_seq < 0`, `task`, `outcome`, `tokens < 0`); an existing settings, channel and thread row keeps its values and gets the defaults; `'infinity'` is stored and read back in `ai_paused_until`
- `pnpm test packages/server/test/inbox/ai/settings.test.ts` passes: defaults of `{}`, every section's bounds, a bad time zone and currency refused, 16,385 bytes refused, `readAiSettings` on a bad stored value answers `enabled: false` with issues
- `pnpm test packages/server/test/inbox/binding.test.ts packages/config/test/templates` passes, with cases: `ai_state` bound when present; a binding without it stays valid; a field of another type is left unbound
- `pnpm test:contract packages/db/test/contract/client-role.test.ts` passes
- `pnpm kpi:k1 --gate` passes with `tenant tables covered n of n` (run it in the background)
- `K4_STEP=TINB3S01 pnpm kpi:k4 --gate` passes (run it in the background)

## Out of scope

- Any code that uses the settings or the new columns (later steps); procedures (TINB3S08); no
  screen and no browser test (rule 16).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation (a new tenant table and new columns). Check: primary key starts with
`tenant_id`, `tenant_fn.protect`, no foreign key, the client-role line, the restore kind; no
conversation text can land in `inbox_ai_turns`; defaults keep every existing row valid; the
optional binding cannot make a bound tenant stale; the settings schema bounds every string and list
(no unbounded text reaches a prompt). Do not read `autobuild/reports/TINB3S01.md` before you have
formed your own findings. Then append one row to the table of `autobuild/FABLE_OWED.md`, in its
format: `| TINB3 | TINB3S01 | independent review of tables 3620 and 3621 and the AI settings
schema (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |`.
