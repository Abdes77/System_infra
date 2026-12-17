STATUS: DONE

TINB2S01: tables for widget sessions and WhatsApp templates, and the connector call source `inbox`.
Attempt 4 keeps the attempt 3 work, which was correct, and leaves `autobuild/plan.json` alone (it
was restored). Every check below was run again in this attempt.

## Done when

- `pnpm verify` exits 0. It took 934.6 s (`time pnpm verify`: `verify: ok in 934.6 s`, real
  15m34.9s, 889 files passed, 17 skipped, 32,445 tests passed, 30 skipped). That is **over the
  brief's 900 s** but under `verify_timeout_s: 1000` in `autobuild/plan.json`. The orchestrator's
  commit 6bbf4468 ("TINB2: step-gate verify_timeout_s 900 -> 1000 (owner, 17 December 2026)")
  raised it. See Deviations.
  - How long the new and changed test files took inside verify (from `.tmp/verify/vitest.json`):
    `packages/db/test/inbox-tables-2.test.ts` 0.58 s, `packages/db/test/inbox-tables.test.ts`
    1.47 s, `packages/db/test/tenant-tables.test.ts` 0.01 s.
  - Run alone, `inbox-tables-2.test.ts` takes 2.90 s with startup (23 tests).
- `pnpm db:migrate && pnpm db:migrate` exits 0, and so does
  `pnpm db:migrate --target test && pnpm db:migrate --target test`. The second run of each prints
  `migrate: ok, 0 file(s) applied`. `pnpm check:migrations` prints
  `migrations ok: 96 migration files` and exits 0.
- `pnpm test packages/db/test/inbox-tables-2.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/inbox-tables.test.ts packages/server/test/connectors/call.test.ts`
  gives `Test Files 4 passed (4)`, `Tests 89 passed (89)`.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts` gives
  `Test Files 1 passed (1)`, `Tests 26 passed (26)`.
- `pnpm kpi:k1 --gate` passes with both tables covered:
  `K1: 0 leaks (1505 cases, 0 failed; tenant tables covered 67 of 67; ...)`, exit 0.
- `K4_STEP=TINB2S01 pnpm kpi:k4 --gate` passes:
  `K4: 0 failed of 5108 requests ...; jobs: 1533 events counted, 0 lost, 0 run twice; ... target met`,
  exit 0. Both KPI commands ran one after the other in the background.

## What was built

- `packages/db/migrations/tenant/3610_inbox_widget_sessions.sql` creates
  `tenant.inbox_widget_sessions` with the columns exactly as the brief lists them.
  - Primary key `(tenant_id, id)`.
  - Checks: `visitor_id` 1 to 100 characters, `origin` 1 to 300, `profile` a JSON object of at
    most 1,024 bytes, `cardinality(pending_files) <= 3`.
  - Unique index `(tenant_id, channel_id, visitor_id)` and index
    `(tenant_id, channel_id, revoked_at)`. No foreign key. `tenant_fn.protect` is called.
- `3611_inbox_wa_templates.sql` creates `tenant.inbox_wa_templates` with the columns as listed.
  - Primary key `(tenant_id, channel_id, name, language)`.
  - Checks: name 1 to 512, language 2 to 15, status in the six values the brief lists,
    `components` a JSON array of at most 65,536 bytes.
  - No foreign key. `tenant_fn.protect` is called.
- `3612_connector_calls_source_inbox.sql` drops `connector_calls_source_check` and adds it again
  as `source in ('test','workflow','inbox')`. Both statements are in the migration file's one
  transaction, and old rows stay valid.
  - `ConnectorCallSource` in `packages/server/src/connectors/call.ts` gains `'inbox'`.
  - The Drizzle check in `packages/db/src/schema/tenant.ts` matches the new check.
- `packages/db/src/schema/tenant.ts` has Drizzle descriptions `inboxWidgetSessions` and
  `inboxWaTemplates`, placed beside the inbox tables.
- `packages/db/src/tenant-tables.ts` lists both tables as `keep`.
- `packages/db/test/tenant-rows.ts` has a row factory for each table.
- `packages/db/test/client-role.extras.json` has the two grant lines.
- `packages/db/test/inbox-tables-2.test.ts` covers:
  - every check refusing its bad value, plus the limit values accepted;
  - not-null columns and defaults;
  - the uniques, including that they hold per tenant;
  - the connector call source: `test`, `workflow` and `inbox` are accepted, other values are
    refused, existing rows are kept, and the check is validated;
  - isolation as the client role (tenant B sees nothing; a row carrying tenant A's id is refused
    with 42501);
  - isolation through `getTenantDb`.

## Deviations

- **Verify time:** the brief says 900 s, but `autobuild/plan.json` now says 1000 s (owner,
  commit 6bbf4468). This verify took 934.6 s.
  - This step adds about 0.6 s of tests inside verify.
  - The baseline is already near the limit: TVSP close measured 898.3 to 973.0 s on main
    (`docs/KPI_LOG.md`).
  - No limit was raised or changed by this step.
- **Two files outside Owns changed, because they list tables:**
  - `packages/db/test/tenant-tables.test.ts`: the keep count goes from 21 to 23.
  - `packages/db/test/inbox-tables.test.ts`: it lists every `tenant.inbox_%` table, so it now
    expects the two new tables and holds them to the same rules (`tenant_id`-first key, no
    foreign key).
  - Nothing was loosened. Both changes are recorded in `docs/DECISIONS.md` (line "TINB2S01: ...").
- **Reuse:** the existing `tenant.connector_calls` table is extended rather than adding a new
  inbox call table (DECISIONS line as above). Only the column lists were taken from the source
  repository.
- **Rule 14 search:** none. This step is platform tables, which are not generic code.
- **Rule 16:** no UI in this step; nothing deferred.

Skipped: none (no live check in this step).
