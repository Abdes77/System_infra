STATUS: DONE

# TINB3S01 · Tables 3620 and 3621, the AI settings schema, `ai_state`, feature key and catalog

Attempt 3. The work of the earlier attempts was kept: it met the brief. This attempt checked it,
ran every check again, and edited no frozen or protected file. `git status` shows only the
step's own paths, plus `docs/KPI_LOG.md` (K4 rows) and the `autobuild/` files the orchestrator and
KPI tooling write.

## Done when

- `pnpm verify` exits 0. I ran it in the background:
  `verify: pnpm test ok in 720.5 s` / `verify: ok in 720.6 s` / exit 0
  (Test Files 890 passed | 17 skipped (907); Tests 32544 passed | 30 skipped).
- `pnpm db:migrate && pnpm db:migrate` and the same with `--target test`: each run printed
  `migrate: ok, 0 file(s) applied` (3620 and 3621 were already applied on both databases, and a
  repeat run is a no-op). `pnpm check:migrations`: `migrations ok: 95 migration files`.
- `pnpm test packages/db/test/inbox-ai-tables.test.ts packages/db/test/tenant-tables.test.ts`
  (run together with inbox-tables, settings, binding, config templates and api-contract):
  `Test Files 8 passed (8)`, `Tests 215 passed (215)`. inbox-ai-tables shows that each check
  refuses its bad value: `ai` not an object and over 16,384 bytes, `ai_mode`, `ai_paused_reason`,
  `handled_through_seq < 0`, `seq < 0`, `task`, `outcome`, `tokens < 0`, and guard codes holding
  `@`, a digit or a space. It also shows that values at their limits are accepted, that rows
  from before 3620 keep their values and get the defaults, that `'infinity'` round-trips, and it
  checks the table's shape (primary key starts with `tenant_id`, the index, no foreign key,
  protected) and isolation between tenants.
- `pnpm test packages/server/test/inbox/ai/settings.test.ts` passes (it is in the 215 above). It
  covers: the defaults of `{}` (AI off), each section's bounds, a bad time zone and a bad currency
  refused with their codes, 16,384 bytes accepted and 16,385 refused (measured as PostgreSQL
  measures `ai::text`), the left-out keys absent, and `readAiSettings` on a bad stored value
  answering `enabled: false` with the issues and never throwing.
- `pnpm test packages/server/test/inbox/binding.test.ts packages/config/test/templates packages/api-contract/test/contract.test.ts`
  passes (in the 215 above). Covered: `ai_state` bound when it is a choice field; left unbound with
  no issue when missing or of another type; a binding stored before `ai_state` stays valid; a gone
  or retyped `ai_state` is unbound, not stale. Also the template field (id ...036110, choices
  off/on/paused, not required) and `inbox.ai.reply` in the feature list right after `inbox.test`.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts`: `Test Files 1 passed (1)`,
  `Tests 26 passed (26)`.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (1501 cases, 0 failed; tenant tables covered 66 of 66;
  tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`, exit 0.
- `K4_STEP=TINB3S01 pnpm kpi:k4 --gate`: `K4: 0 failed of 5113 requests ... jobs: 1534 events
  counted, 0 lost, 0 run twice ... target met`, exit 0. The tool added its row to
  `docs/KPI_LOG.md`; rows from the earlier attempts are there too.

## Reuse and port (rules 14 and 15)

- Reused from main: `isTimeZone` and `isCurrency` of `@erp/money` (added as a workspace
  dependency of `@erp/server`), `opted_out_at` of `tenant.inbox_identities` (no new opt-out
  column), `ValidationError` of `@erp/db`, and the installed `zod`. No registry search: the step
  is platform-specific schema and settings work.
- Ported from the owner's Customer-Support repository (commit 5e75fe36,
  `packages/settings/src/registry/{persona,hours,guardrails,conversation,handoff,follow-up}.ts`):
  the settings, defaults, bounds and choices, rewritten as one zod schema with camelCase keys. The
  registry DSL is not ported. `THIRD_PARTY.md` has its row.

## Deviations

- Beyond the brief, the `inbox_ai_turns` checks also bound `guard_codes` (no null or empty
  element, at most 64 codes), `model` and `prompt_version` (identifiers without spaces, at most
  100 and 64 characters). This keeps conversation text out of the table. Recorded in
  `docs/DECISIONS.md`.
- The settings are strict objects (an unknown key is refused), so a left-out setting cannot be
  stored. Sizes are measured as PostgreSQL prints jsonb, so a value `parseAiSettings` accepts
  always passes the 3620 check.
- The source's opt-out words have no language variants at that commit (English defaults only).
  `optOut.stopWords` and `startWords` keep those defaults and accept words in any language
  (`docs/DECISIONS.md`).
- `packages/db/test/inbox-tables.test.ts` (not in "Owns") lists `inbox_ai_turns` among the inbox
  tables it checks. `packages/db/test/tenant-tables.test.ts` counts 22 `keep` tables (was 21),
  because the brief's restore entry adds one. Both were needed to wire the new table in; neither
  test was loosened.

Skipped: none. No live account is needed.

UI deferred: none. The step builds no screen (rule 16). The AI settings form and the per-channel
`ai_mode` control belong to later TINB3 steps.
