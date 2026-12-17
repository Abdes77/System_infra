No changes needed.

I made no change to the step's code or tests. The brief asks for one row in `autobuild/FABLE_OWED.md`, and that row is my only edit:
`| TINB2 | TINB2S01 | independent review ... Fable second look owed | ... 562503ac |`. The TINB reviews (TINBS01, TINBS02) set the precedent for this.

I reviewed the step commit 562503ac. The rest of `7ad437f0..562503ac` is the TVSP merge of main plus orchestrator commits, so it is not this step's work.

## What I checked (tenant isolation, `docs/REQUIREMENTS.md` section 12)

- **`3610_inbox_widget_sessions.sql`**
  - The columns, types, defaults and not-nulls match the brief exactly.
  - The primary key is `(tenant_id, id)`, so `tenant_id` comes first.
  - The checks are: `visitor_id` 1 to 100 characters, `origin` 1 to 300, `profile` a JSON object of at most 1,024 bytes (`jsonb_typeof`, `octet_length(profile::text)`), and `cardinality(pending_files) <= 3`.
  - It has the unique index `(tenant_id, channel_id, visitor_id)` and the index `(tenant_id, channel_id, revoked_at)`.
  - It has no foreign key, and it calls `tenant_fn.protect`.
  - The column list matches the source `widgetSessions` (read-only). The owner's adaptations are kept: `channel_id`, `identity_id`, and `origin`/`expires_at` not null.
- **`3611_inbox_wa_templates.sql`**
  - The primary key is `(tenant_id, channel_id, name, language)`.
  - The checks are: name 1 to 512, language 2 to 15, status in the six values of the source's `MESSAGE_TEMPLATE_STATUSES`, and `components` an array of at most 65,536 bytes.
  - It has no foreign key, and it calls `tenant_fn.protect`.
- **`3612_connector_calls_source_inbox.sql`**
  - It drops the check and adds it again in one file. `packages/db/src/migrate.ts` runs each file in one transaction, and there is no `erp:no-transaction` marker.
  - The new check allows a superset of the old one (`test`, `workflow`, `inbox`) and is validated, so every old row stays valid.
  - The Drizzle check and `ConnectorCallSource` follow it.
  - No other code lists the sources (no zod enum or API schema), so nothing that reads calls breaks on an `inbox` row.
- **Duplicates:** neither table copies an existing one. The `connector_calls` table is reused rather than adding an inbox call table, and DECISIONS records this.
- **Wiring**
  - Drizzle descriptions sit beside the inbox tables.
  - `TENANT_TABLES` lists both tables as `keep`.
  - Row factories exist in `tenant-rows.ts`, which the K1 registry picks up.
  - Both grant lines are in `client-role.extras.json`.
- **Tests outside the step's Owns:** `tenant-tables.test.ts` (keep count 21 to 23) and `inbox-tables.test.ts` (which lists every `tenant.inbox_%` table) were extended, not loosened. DECISIONS explains why.
- **`inbox-tables-2.test.ts` makes real assertions**
  - Each check is refused at one step past its limit and accepted at the limit.
  - Not-nulls and defaults are tested.
  - Each unique holds within a tenant and not across tenants.
  - Old sources are accepted, `inbox` is accepted, and others (`email`, `Inbox`, `''`, null) are refused. The check is confirmed to be validated.
  - A row written in tenant A shows count 0 in B's context, an insert with A's id from B's context is refused with 42501, and `getTenantDb` of B reads none of A's rows.
- **Frozen files and copying:** no frozen contract file changed, and nothing was copied (only column lists, as the brief allows), so no `THIRD_PARTY.md` row is needed.

## Commands run

| Command | Result |
|---|---|
| `pnpm db:migrate` twice, `pnpm db:migrate --target test` twice | exit 0 (`0 file(s) applied`) |
| `pnpm check:migrations` | `migrations ok: 96 migration files` |
| The four "Done when" test files | 89 passed in 7.0 s |
| `pnpm test:contract packages/db/test/contract/client-role.test.ts` | 26 passed |
| `pnpm verify` | exit 0, `verify: ok in 989.5 s` |

`pnpm verify` finished under the gate's `verify_timeout_s` of 1,000 s, which the owner raised from 900 in commit 6bbf4468 (DECISIONS). It is over the brief's 900 s, but this step adds only about 0.6 s of tests.

I did not run the KPI gates (`kpi:k1`, `kpi:k4`) again, because I changed no code. The builder's report and `docs/KPI_LOG.md` record that both passed, with K1 covering 67 of 67 tenant tables.

**Minor, no change made:** the "old row stays valid" case inserts rows after 3612 and checks `convalidated`, not rows written before 3612. Because the new check accepts everything the old one did, this proves the same thing. The upgrade rehearsal (K4) covers migrating with real data.
