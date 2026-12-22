# Review of TINB3S01: tables 3620 and 3621, the AI settings schema, `ai_state`, feature key and catalog

Independent review (the builder's report was not read before these findings were formed).

## Problems found and fixed

1. **Guard codes could hold a comma, so text could get past the check (medium; tenant data, the brief's "bare code" contract).**
   The check copied from the brief, `array_to_string(guard_codes, ',') ~ '^([a-z][a-z_]{0,39}(,|$))*$'`,
   passes a single element that contains a comma. `{'link,price'}` and one element of 81 characters
   (`aaa…,bbb…`) were accepted, which breaks "every element a bare code of at most 40 characters".
   Fix: `and position(',' in array_to_string(guard_codes, '')) = 0` added to
   `inbox_ai_turns_guard_codes_check` in `packages/db/migrations/tenant/3621_inbox_ai_turns.sql` (the
   step's own migration, not merged or released yet) and in the Drizzle check in
   `packages/db/src/schema/tenant.ts`. Two refusal cases added to
   `packages/db/test/inbox-ai-tables.test.ts`. The three local databases that had applied 3621
   (erp_dev, erp_test, erp_rehearsal) got the same constraint and the new checksum in
   `meta.schema_migrations`, so `pnpm db:migrate` reports 0 files and `check:migrations` passes. This
   is recorded in a `TINB3S01 review` line in `docs/DECISIONS.md`.
2. **`parseAiSettings` accepted values jsonb cannot store (low; correctness).** A NUL character or a
   lone surrogate in any text or list item passed the schema. `JSON.stringify` writes these as
   `\u0000` or `\ud800`, and PostgreSQL jsonb refuses both, so the write would fail with a database
   error rather than a `ValidationError` with a path. Fix: a `storable` string base in
   `packages/server/src/inbox/ai/settings.ts`, used by `text` and `stringList` items, refuses them
   with code `not_storable`. A test in `packages/server/test/inbox/ai/settings.test.ts` covers
   `business.name`, `prices.0.label`, `optOut.stopWords.1` and `hours.holidays.0.name`, and checks that a
   surrogate pair (emoji) is still accepted.

## Checked, no change needed

- Tenant isolation of 3621: the primary key is `(tenant_id, id)`, `tenant_fn.protect` is called, there
  is no foreign key, and the index is `(tenant_id, conversation_id, created_at desc)`. The
  client-role extras line is present and the restore kind is `keep` (the tenant-tables count moves
  from 21 to 22). The row factory is in place. A test shows a turn written in tenant A is invisible
  in tenant B, and B's write is refused with 42501.
- Nothing from the conversation can be stored in `inbox_ai_turns`. The only free-text-like columns
  are `model` and `prompt_version`, both limited to identifier patterns, plus `guard_codes`, now
  tight. `task`, `outcome`, `tokens` and `seq` have their checks.
- 3620 is additive: every new column has a default or is nullable. The `ai` checks are the object
  type and `octet_length(ai::text) <= 16384`. `ai_mode`, `ai_paused_reason` (a null value passes)
  and `handled_through_seq >= 0` are checked. The pause contract is commented in the SQL and
  recorded in DECISIONS.
- Settings against the source registry (`persona`, `hours`, `guardrails`, `conversation`, `handoff`,
  `follow-up` at commit 5e75fe36): the defaults, bounds and choices match. The brief's chosen
  deviations are present (one `replyWaitSeconds`, `historyMessages` 10 to 30 with default 30,
  `autoReleaseMinutes` default 1,440, `highValue` as money). The left-out keys are absent and
  `strictObject` refuses them. Every string and list is bounded. No dead key: each key maps to
  a reader the brief names.
- `jsonbTextBytes` matches PostgreSQL's `ai::text` spacing. A test measures both sides at 16,384
  and 16,385 bytes. `readAiSettings` answers the defaults with `enabled: false` and the issues for
  a bad stored value.
- Binding: `ai_state` is optional. `resolveBinding` binds it only when a choice field of that key
  exists. `parseStored` and `staleKeys` never report it missing or stale. `withoutGoneOptional` drops
  an id that is gone or retyped. Bindings stored before this change stay valid (tested through
  `readBinding`). The API contract's binding schema is a string record, so an absent key is valid.
- The feature key `inbox.ai.reply` comes right after `inbox.test` and starts off. The contract-test
  list and its title are updated. The template field id is `…036110`: a choice of off, on and
  paused with language-map labels, not required. The three catalog keys are present, and
  `ai.optOut.confirmed` is the source's text.
- `THIRD_PARTY.md` has the row for `settings.ts` (owner's own code, that commit). Nothing is copied
  from n8n or from the projects in SPEC section 4. `@erp/money` is reused, so no second copy
  exists.
- No frozen contract file was changed by the step.
- Appended the owed row to `autobuild/FABLE_OWED.md` as the brief asks.

## Commands run after the fixes

- `pnpm db:migrate`, `pnpm db:migrate --target test`: 0 files applied. `pnpm check:migrations`: "migrations ok: 95 migration files".
- `pnpm test packages/db/test/inbox-ai-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/inbox-tables.test.ts packages/server/test/inbox/ai/settings.test.ts packages/server/test/inbox/binding.test.ts packages/config/test/templates packages/api-contract/test/contract.test.ts`: 8 files, 218 tests passed.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts`: 26 passed.
- `pnpm verify`: "verify: ok in 739.7 s", exit 0.
- `pnpm kpi:k1 --gate`: 0 leaks, "tenant tables covered 66 of 66", exit 0.
- `K4_STEP=TINB3S01 pnpm kpi:k4 --gate`: 0 failed of 5103 requests, target met, exit 0.
