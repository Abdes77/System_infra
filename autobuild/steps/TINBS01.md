# TINBS01 · Inbox tables and the platform route table

## Outcome

The inbox has its operational tables and the platform map from a provider's account id to one
tenant, so every later step writes against a fixed schema. Eight tenant tables and one platform
table, created by additive migrations that apply on an empty and on a filled database:

- tenant `3600_inbox_settings.sql` to `3605_inbox_message_parts.sql` exactly as
  `docs/design/part-36.md` 4.1 (columns, defaults, checks, unique and plain indexes, no foreign
  key, `select tenant_fn.protect('tenant.<name>')`);
- tenant `3606_inbox_leads.sql` exactly as design 13 L2 and L3 (QINB.91): `lead_id uuid` and
  `lead_type_id uuid` added to `tenant.inbox_identities` (an identity's lead can be repointed by
  TINB4's merge, so it is a plain column, not part of a key); `tenant.inbox_identity_keys
  (tenant_id, kind, value, identity_id, lead_id, primary key (tenant_id, kind, value,
  identity_id))`, check `kind in ('email', 'phone')`, index `(tenant_id, kind, value)`;
  `tenant.inbox_lead_state (tenant_id, lead_id, type_id, unread_count int not null default 0,
  last_inbound_at, last_message_at, last_read_at, last_read_by uuid, updated_at, primary key
  (tenant_id, lead_id))`, check `unread_count >= 0`, index `(tenant_id, last_message_at desc)`.
  Both new tables protected. (3606 adds columns to a table 3602 creates in the same release; it
  is still additive.)
- platform `3600_inbox_routes.sql`: `platform.inbox_routes` and the four definer functions
  `platform_api.inbox_route_claim`, `inbox_route_release`, `inbox_route_find`,
  `inbox_routes_of` with the semantics of design 4.1 (`ROUTE_TAKEN`, `TENANT_NOT_FOUND`; release
  deletes only the tenant's own row). Follow `docs/HOWTO.md` "How to add a definer function"
  exactly (it is stricter than the design's text): `set search_path = pg_catalog, platform,
  pg_temp`, every type schema-qualified, granted by name to `erp_client, erp_admin` as T09C's
  `email_*` functions (`packages/db/migrations/platform/0910_email_domains.sql`, then `0914`,
  `0915` for the rules applied later).

Each table has its Drizzle description in `packages/db/src/schema/tenant.ts` (platform table in
`packages/db/src/schema/platform.ts`), its row factory in `packages/db/test/tenant-rows.ts`, and
its `SELECT, INSERT, UPDATE, DELETE on tenant.inbox_*` line in
`packages/db/test/client-role.extras.json` (the default grants of migration 0001 apply, as for
`tenant.email_*`), plus the four `EXECUTE on platform_api.inbox_route_*` lines. The TypeScript side
`inbox_route_claim(tenantId, kind, externalId, channelId)`, `inbox_route_release(tenantId, kind,
externalId)`, `inbox_route_find(kind, externalId) → { tenantId, channelId } | null`,
`inbox_routes_of(tenantId)` lives in `packages/db/src/platform-api.ts` beside `email_domain_add`.
The isolation suite gets each function's arguments in `functions` of
`packages/server/test/isolation-inputs/platform-api.ts` (tenant id swapped to B's: B's route is
neither claimed, released nor found as A's).

## Read

- `docs/design/part-36.md` sections 4.1, D4, 13 L2 and L3 (`autobuild/SPEC.md` QINB.1, QINB.91)
- `docs/HOWTO.md` "Add a migration", "How to add a definer function"
- `packages/db/migrations/tenant/0911_email.sql` (first 60 lines), `packages/db/migrations/platform/0910_email_domains.sql`, `0915_email_domain_add_no_backslash.sql`
- `packages/db/src/platform-api.ts` around `email_domain_add` (lines 400–460)
- `packages/db/test/email-platform.test.ts`, `packages/db/test/email-tables.test.ts` (the test shapes to copy)
- `packages/server/test/isolation-inputs/platform-api.ts` around `email_domain_add`

## Owns

- `packages/db/migrations/tenant/3600_inbox_settings.sql` … `3606_inbox_leads.sql`, `packages/db/migrations/platform/3600_inbox_routes.sql`
- `packages/db/src/schema/tenant.ts`, `packages/db/src/schema/platform.ts` (additions), `packages/db/src/platform-api.ts` (additions)
- `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` (additions)
- `packages/db/test/inbox-tables.test.ts` (new), `packages/server/test/isolation-inputs/platform-api.ts` (additions)

## Do not change

- Every frozen file (`packages/*/test/contract/**`, `docs/contracts/**`). The frozen
  `packages/db/test/contract/platform-api.test.ts` filters the catalog by its own `FUNCTIONS`
  list and needs no entry for the new functions, so it stays as it is.
- Applied migrations; `e2e/**`.

## Interfaces

- Provides the tables of design 4.1 and 13 L2/L3 to every later step and
  the four `platformApi().inbox_route_*` methods to TINBS10, TINBS11, TINBS12.

## Done when

- `pnpm verify` exits 0
- `pnpm db:migrate && pnpm db:migrate` and the same with `--target test` succeed; `pnpm check:migrations` passes
- `pnpm test packages/db/test/inbox-tables.test.ts` passes: every check constraint refuses a bad
  value (kind, status, state, direction, payload not null outside `staged`/`draft`, settings over
  8,192 bytes, name length), every unique index refuses a duplicate (channel external id, identity,
  thread external id, message dedupe, identity key), the identity key kind check and the
  `unread_count >= 0` check, the four functions claim / repeat-claim / `ROUTE_TAKEN` for
  another tenant / release only own / find / list, `TENANT_NOT_FOUND` for an unknown tenant
- `pnpm test packages/db/test/security packages/db/test/contract/client-role.test.ts` passes
- `pnpm kpi:k1 --gate` passes with `tenant tables covered n of n`, the eight inbox tables among
  them (run it in the background)
- `pnpm kpi:k4 --gate` passes (run it in the background)

## Out of scope

- Any code that reads or writes these tables (later steps). TINB2–TINB4's tables (3610 and up).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation (new tenant tables, a platform table reached by an open route,
definer functions the client role may call). Check: every tenant table's primary key starts with
`tenant_id` and is protected; no foreign key; `payload` null rule enforced by a check; the claim
cannot be taken over or released by another tenant, `find` reveals nothing but the pair, the
functions follow both definer rules, grants are by name. Then add one line at the end of
`autobuild/FABLE_OWED.md`: `- [ ] TINBS01: independent review of the inbox tables and
platform_api.inbox_route_* (tenant isolation) done on Opus at high; Fable second look owed`.
