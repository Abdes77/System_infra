# TINBS01 review (independent; I formed these findings before reading the builder's report)

No changes needed.

## What was checked

- **Tenant tables, 3600 to 3606, against design 4.1 and 13 L2/L3.** I compared every column,
  default, check, unique index and plain index. Every primary key starts with `tenant_id`, no
  table has a foreign key, and each table is protected with `select tenant_fn.protect(...)`. The
  two plan-review additions are present: the partial unique index `inbox_threads_open_idx`
  (`where state = 'open' and external_thread_id is null`) and
  `inbox_messages.conversation_command_id`. The payload rule is a check constraint:
  `payload is null or state in ('staged', 'draft')`. The 3606 columns are nullable, so the change
  stays additive. The Drizzle descriptions match the SQL. The not-null choices are recorded in
  `docs/DECISIONS.md` and are reasonable.
- **Platform 3600 and the definer rules (HOWTO).**
  - Every function has `security definer` and `set search_path = pg_catalog, platform, pg_temp`.
  - Every type is schema-qualified, there is no backslash, and every table is schema-qualified.
  - `revoke ... from public` is followed by grants by name to `erp_client, erp_admin`.
  - `erp_client` has no privilege on the table: the test gets 42501 for every verb.
- **The claim cannot be taken over or released by another tenant.**
  - The claim uses `on conflict do nothing` and then re-reads the row for the same tenant and
    channel. A row held by another tenant or another channel answers `ROUTE_TAKEN`. Two claims
    at once are settled by the primary key, which the concurrency test proves.
  - Release deletes only where `tenant_id = p_tenant_id`.
  - Find returns only `(tenant_id, channel_id)`.
  - The claim locks the tenant row and accepts only `status = 'active'`. `deleteTenant` runs
    only on closed tenants, so a claim cannot race a deletion into a foreign-key failure.
  - `deleteTenant` deletes the tenant's routes before the tenant row, and the new case proves
    that B's routes are untouched.
  - The other `delete from platform.tenants` paths (`tools/kpi/fleet.mjs`,
    `tools/perf/seed.ts`) touch only tenants that never hold routes.
- **The CF-8 reasoning.** The added words are accurate. With any tenant id, SQL run as the
  client role can:
  - claim a free account for that tenant, which holds a name the way `email_domain_add` does;
  - release that tenant's own route;
  - list that tenant's routes.

  With any account id it can read that account's tenant and channel. It cannot take over or
  release another tenant's held route. That is listed under "what an attacker gains", and it is
  of the same class as the email functions the row already admits.
- **Isolation wiring.**
  - The world plants one route per tenant and fingerprints `platform.inbox_routes`.
  - The swapped calls in `isolation-inputs/platform-api.ts` target B's route by tenant id and
    by account id.
  - `SURFACE` lists the four functions under CF-8, and `client-role.extras.json` has the eight
    table lines and the four EXECUTE lines.
- **Tests are honest.** `inbox-tables.test.ts` asserts real codes (23514, 23505, 42501,
  `ROUTE_TAKEN`, `TENANT_NOT_FOUND`) on both tenant databases. It tests the values at each limit,
  the defaults, the index definitions, the key and foreign-key shape from the catalog, and the
  concurrency case. Nothing is mocked, and no test or check was weakened.
- **Frozen files.** No frozen contract file was changed (`packages/*/test/contract/**` and
  `docs/contracts/**` are not in the diff). Nothing was copied from elsewhere, so
  `THIRD_PARTY.md` needs no row.

## Commands run (all passed)

- `pnpm db:migrate` and `pnpm db:migrate --target test`: `0 file(s) applied`. The migrations
  were already applied by the step.
- `pnpm check:migrations`: `migrations ok: 76 migration files`.
- `pnpm test packages/db/test/inbox-tables.test.ts packages/db/test/security packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete/export-delete.test.ts`:
  8 files, 148 tests passed.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts`: 26 passed.
- `pnpm kpi:k1 --gate`: 0 leaks, 1160 cases, `tenant tables covered 47 of 47`, exit 0.
- `pnpm kpi:k4 --gate`: 0 failed of 5115 requests, target met, exit 0.
- `pnpm verify`: 659 files passed (14 skipped), 25336 tests passed, `verify: ok`, exit 0.

## Other changes

- I appended the row the brief's "For the reviewer" section asks for to
  `autobuild/FABLE_OWED.md`.
- The KPI runs updated `autobuild/kpi.json` and added one line to `docs/KPI_LOG.md`.
