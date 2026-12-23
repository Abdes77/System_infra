# TINB3S01 · Tables 3620 and 3621, the AI settings schema, `ai_state`, feature key and catalog

## Outcome

Everything later steps of the AI reply store or read has a fixed shape (`autobuild/SPEC.md`
QINB.40, QINB.41; `docs/design/part-36.md` 4.3):

- Tenant migration `packages/db/migrations/tenant/3620_inbox_ai.sql`, additive, every existing
  row valid: `tenant.inbox_settings.ai jsonb not null default '{}'` (check: an object of at most
  16,384 bytes of `ai::text`); `tenant.inbox_channels.ai_mode text not null default 'off'` (check
  `in ('off', 'draft', 'auto')`); on `tenant.inbox_threads`: `ai_paused_until timestamptz`,
  `ai_paused_by uuid`, `ai_paused_reason text` (check `in ('member', 'provider', 'ai')`),
  `reply_lease_until timestamptz`, `handled_through_seq int not null default 0` (check `>= 0`).
  Contract for every later step (comment it in the SQL): `ai_paused_until` null means not paused,
  a future time paused until then, `'infinity'` paused until released; `ai_paused_reason` says who
  paused (a member, a reply from the provider's own app, or the AI handing over) and `ai_paused_by`
  the member, null otherwise.
- Tenant migration `3621_inbox_ai_turns.sql`: `tenant.inbox_ai_turns (tenant_id uuid, id uuid,
  conversation_id uuid not null, seq int not null, task text not null, outcome text not null,
  tokens int not null default 0, model text, prompt_version text, guard_codes text[] not null
  default '{}', message_id uuid, created_at timestamptz not null default now(), primary key
  (tenant_id, id))`. `seq` is the thread's `message_seq` the turn answered; `message_id` the
  outbound message it queued or drafted (null when none). Checks: `task in ('inbox.reply',
  'inbox.leads')`; `outcome in ('replied', 'drafted', 'after_hours', 'handoff', 'ended',
  'not_a_fit', 'silent', 'limit', 'opted_out', 'failed')`; `tokens >= 0`, `seq >= 0`; every element
  of `guard_codes` a bare code (`array_to_string(guard_codes, ',') ~ '^([a-z][a-z_]{0,39}(,|$))*$'`:
  no address, number, price or text can be stored there). Index `(tenant_id, conversation_id,
  created_at desc)`; no foreign key; `select tenant_fn.protect('tenant.inbox_ai_turns')`. No text of
  the conversation. `seq`, `message_id` and `ai_paused_reason` are columns beyond design 4.3: record
  them, and the pause encoding, as one `- TINB3S01:` line at the end of `docs/DECISIONS.md`.
- Drizzle descriptions in `packages/db/src/schema/tenant.ts` (inbox section near line 1057); a row
  factory `inbox_ai_turns` in `packages/db/test/tenant-rows.ts`; the line `"SELECT, INSERT, UPDATE,
  DELETE on tenant.inbox_ai_turns"` in `packages/db/test/client-role.extras.json`; the restore entry
  `inbox_ai_turns: { restore: 'keep' }` in `packages/db/src/tenant-tables.ts` (a record of model calls
  already made and paid, like `inbox_messages`; `docs/HOWTO.md` "Add a tenant table").
- `packages/server/src/inbox/ai/settings.ts`: one zod schema `inboxAiSettingsSchema` / type
  `InboxAiSettings` for `tenant.inbox_settings.ai`, ported from the source's
  `packages/settings/src/registry/{persona,hours,guardrails,conversation,handoff}.ts` as camelCase
  keys with the source's defaults, bounds and choices (labels and help text not ported), plus:
  `enabled` (default `false`); `business` (`name`, `description`, `languages`, `timeZone` checked by
  `isTimeZone` of `@erp/money`); `prices` (at most 50 `{ label, amountMinor, currency }`, the code
  checked by `isCurrency`); `optOut` (`stopWords`, `startWords` from `follow-up.ts`
  `follow_up.opt_out_keywords`, `opt_in_keywords`, with their defaults and language variants). No
  dead setting: each key is read by a later step, as follows, or is left out:
  - prompt (TINB3S03, TINB3S04): `persona.*`, `guardrails.*`, `hours.weekly`, `holidays`,
    `usFederalHolidays`, `afterHoursMode`, `afterHoursMessage`, `conversation.offTopic`, `spam`,
    `existingCustomerRequests`, `otherLanguage`, `profanity`, `handoff.triggers`, `personRequest`,
    `stuckAfterTurns`, `calmAttempts`, `highValue` (`{ amountMinor, currency }` or null; the source's `high_value_usd`),
    `message`, `afterHoursMessage`; the guard (TINB3S05) reads `guardrails.allowedLinkDomains` and
    the disclosure keys;
  - the reply job (TINB3S06): `conversation.replyWaitSeconds` (one value, default 5, the spec's
    debounce; 0 to 900), `maxWaitSeconds`, `historyMessages` (default 30, 10 to 30: QINB.53's 30),
    `maxBotReplies`, `typingIndicator`, `markAsRead`;
  - takeover (TINB3S07): `handoff.autoReleaseMinutes` (default 1,440, the spec's 24 hours; null:
    until released), `providerInboxTakeover`;
  - left out, each with its line in `docs/DECISIONS.md` already: `conversation.idle_close_hours`,
    `hours.quiet_hours`, `quiet_hours_cover_replies`, `customer_time_zone`, `handoff.on_release`.
  Exports: `parseAiSettings(value)` (defaults filled; `ValidationError` with paths; refuses more than
  `AI_SETTINGS_MAX_BYTES = 16_384`), `readAiSettings(db)` (never throws for a bad stored value:
  defaults with `enabled: false` and the issues), `AI_SETTINGS_MAX_BYTES`. Later steps may add
  optional keys with defaults; nothing is removed.
- Field `ai_state` on `templates/crm/objects/inbox_conversation.json`: id
  `0190f200-0000-7000-8000-000000036110`, choice `off`, `on`, `paused` (labels as language maps),
  not required. The binding (`packages/server/src/inbox/binding.ts`) learns it as an optional field:
  bound when the type has a choice field of that key; missing or of another type it is left unbound
  with no issue, and a binding stored before this change stays valid (no `inbox_binding_stale`).
- Feature key `inbox.ai.reply` (starts off) in `packages/config/src/features.ts`, right after
  `inbox.test`, and the same place in the list and title of the feature-keys case of
  `packages/api-contract/test/contract.test.ts` (lines 129–175; TINB2 edits the same lines: keep
  both on a merge). Catalog keys in `packages/server/src/inbox/locales/en.json`:
  `ai.optOut.confirmed`, `ai.optOut.lifted`, `ai.handoff.customerNotice` (what the customer is told
  when a reply is held back and a member takes over).

## Read

- `autobuild/SPEC.md` (QINB.40, QINB.41); `docs/design/part-36.md` sections 4.3 and D13
- `docs/HOWTO.md` "Add a migration", "Add a tenant table", "Add a feature key"; `packages/db/migrations/tenant/36{00,01,03,06}_*.sql`
- `packages/db/src/schema/tenant.ts` lines 1050–1250; `packages/db/test/tenant-rows.ts` lines 355–430; `packages/db/test/inbox-tables.test.ts` (shape of the new test)
- `packages/server/src/inbox/binding.ts`, `packages/server/test/inbox/binding.test.ts`, `packages/config/test/templates/crm-inbox-upgrade.test.ts`; source: `packages/settings/src/registry/{persona,hours,guardrails,conversation,handoff,follow-up}.ts`

## Owns

- `packages/db/migrations/tenant/3620_inbox_ai.sql`, `3621_inbox_ai_turns.sql`; `packages/db/test/inbox-ai-tables.test.ts` (new)
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` (additions)
- `packages/server/src/inbox/ai/settings.ts`, `packages/server/test/inbox/ai/settings.test.ts` (new)
- `packages/server/src/inbox/binding.ts`, `packages/server/test/inbox/binding.test.ts`, `templates/crm/objects/inbox_conversation.json`, `packages/config/test/templates/crm-inbox-upgrade.test.ts`
- `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` (the feature list), `packages/server/src/inbox/locales/en.json`, `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file (`packages/*/test/contract/**`, `docs/contracts/**`); applied migrations; `e2e/**`.

## Interfaces

- Provides the tables, `InboxAiSettings`, `parseAiSettings`, `readAiSettings`, and the optional
  `bindings.inbox_conversation.fields.ai_state` (may be undefined).
- Reuses (rule 15; `docs/DECISIONS.md` lines "TINB3 (15 December 2026)"): `opted_out_at` of
  `tenant.inbox_identities` (3602), so 3620 adds no opt-out column; `isTimeZone`, `isCurrency` of
  `@erp/money`. Do not port the source's registry DSL (`defineCategory`, `setting`, `f.*`).

## Reuse and port (builder rules 14 and 15)

- Reuse before port (rule 15, owner, 15 December 2026): use or extend what main has (named under
  Interfaces), never a second copy; port from Customer-Support only what main lacks. Source,
  read-only: `/tmp/claude-0/s/440333273814/scratchpad/cs/src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if gone, `gh api
  'repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1' --jq
  .content | base64 -d`. Each copied or adapted file gets a `THIRD_PARTY.md` row (file,
  `https://github.com/Abdes77/customer-support` branch `claude/autobuild` and path, that commit,
  licence "owner's own code", changes). Rename `contact` to `customer` or `identity`
  (`pnpm check:no-crm-code` also refuses `deal` and `company`). Rule 14: installed packages, then
  npm, then GitHub; MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; nothing from n8n
  or `docs/SPEC.md` section 4. The reviewer treats a duplicate of main's code as a MUST fix.

## Done when

- `pnpm verify` exits 0 (start the database first: `pg_ctlcluster 16 main start`)
- `pnpm db:migrate && pnpm db:migrate` and the same with `--target test` succeed; `pnpm check:migrations` passes
- `pnpm test packages/db/test/inbox-ai-tables.test.ts packages/db/test/tenant-tables.test.ts` passes: every new check refuses a bad value (`ai` size and type, `ai_mode`, `ai_paused_reason`, negative `handled_through_seq` and `seq`, `task`, `outcome`, `tokens`, a guard code holding `@`, a digit or a space); existing rows keep their values and get the defaults; `'infinity'` round-trips
- `pnpm test packages/server/test/inbox/ai/settings.test.ts` passes: defaults of `{}`, each section's bounds, bad time zone and currency refused, 16,385 bytes refused, the left-out keys absent, `readAiSettings` on a bad stored value answers `enabled: false` with issues
- `pnpm test packages/server/test/inbox/binding.test.ts packages/config/test/templates packages/api-contract/test/contract.test.ts` passes, with: `ai_state` bound when present; a binding without it stays valid; a field of another type left unbound
- `pnpm test:contract packages/db/test/contract/client-role.test.ts` passes
- `pnpm kpi:k1 --gate` passes with `tenant tables covered n of n` (run it in the background)
- `K4_STEP=TINB3S01 pnpm kpi:k4 --gate` passes (run it in the background)

## Out of scope

- Code that uses the settings or columns; procedures; no screen and no browser test (rule 16).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation (a new tenant table and new columns). Check: primary key starts with
`tenant_id`, `tenant_fn.protect`, no foreign key, the client-role line, the restore kind; no
conversation text or value can land in `inbox_ai_turns`; defaults keep every row valid; the optional
binding cannot make a bound tenant stale; every string and list of the settings is bounded; no
setting is dead. Do not read `autobuild/reports/TINB3S01.md` before you have formed your own
findings. Then append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINB3 | TINB3S01 | independent review of tables 3620 and 3621 and the AI settings schema (tenant
isolation) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |`.
