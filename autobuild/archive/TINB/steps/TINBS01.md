# TINBS01 · Inbox tables and the platform route table

## Outcome

The inbox has its operational tables and the platform map from a provider's account id to one
tenant, so every later step writes against a fixed schema. Eight tenant tables and one platform
table, created by additive migrations that apply on an empty and on a filled database:

- tenant `3600_inbox_settings.sql` to `3605_inbox_message_parts.sql` exactly as
  `docs/design/part-36.md` 4.1 (columns, defaults, checks, unique and plain indexes, no foreign
  key, `select tenant_fn.protect('tenant.<name>')`), with two additions the ingest needs
  (plan review of 10 December 2026): `tenant.inbox_threads` gets the partial unique index
  `(tenant_id, channel_id, identity_id) where state = 'open' and external_thread_id is null` (one
  open conversation per identity and channel, so two parallel ingests cannot open two), and
  `tenant.inbox_messages` gets `conversation_command_id uuid` (the `commandId` of the
  conversation record the staged message creates; records.md §6.14 forbids one key for two
  creates);
- tenant `3606_inbox_leads.sql` exactly as design 13 L2 and L3 (QINB.91): `lead_id uuid` and
  `lead_type_id uuid` added to `tenant.inbox_identities` (an identity's lead can be repointed by
  TINB4's merge, so it is a plain column, not part of a key), plus `lead_command_id uuid` (the
  `commandId` of the lead record the identity creates, written before the create); `tenant.inbox_identity_keys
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
neither claimed, released nor found as A's). The client role's function surface is asserted in
`packages/server/test/isolation/client-functions.test.ts` (`SURFACE`, the exact list): add the
four functions under `CF-8`, and admit them in the CF-8 row of `docs/THREAT_MODEL.md` (added
words only): claim, release and `inbox_routes_of` are keyed by the tenant id the server passes
(tenancy.md §3); `inbox_route_find` is keyed by the provider's account id, read from an unproven
body only to find the route and the secret, like `email_send_find`. Deleting a tenant must not
break on the new foreign key: `packages/server-admin/src/procedures/delete.ts` deletes
`platform.inbox_routes` of the tenant beside the `email_*` deletes (a staff package, one of the
four), with a case in `packages/server-admin/test/export-delete/export-delete.test.ts`.

## Read

- `docs/design/part-36.md` sections 4.1, D4, 13 L2 and L3 (`autobuild/SPEC.md` QINB.1, QINB.91)
- `docs/HOWTO.md` "Add a migration", "How to add a definer function"
- `packages/db/migrations/tenant/0911_email.sql` (first 60 lines), `packages/db/migrations/platform/0910_email_domains.sql`, `0915_email_domain_add_no_backslash.sql`
- `packages/db/src/platform-api.ts` around `email_domain_add` (lines 400–460)
- `packages/server/test/isolation/client-functions.test.ts` lines 35–130 and 270–285; `docs/THREAT_MODEL.md` row `CF-8`
- `packages/server-admin/src/procedures/delete.ts` lines 35–60
- `packages/db/test/email-platform.test.ts`, `packages/db/test/email-tables.test.ts` (the test shapes to copy)
- `packages/server/test/isolation-inputs/platform-api.ts` around `email_domain_add`

## Owns

- `packages/db/migrations/tenant/3600_inbox_settings.sql` … `3606_inbox_leads.sql`, `packages/db/migrations/platform/3600_inbox_routes.sql`
- `packages/db/src/schema/tenant.ts`, `packages/db/src/schema/platform.ts` (additions), `packages/db/src/platform-api.ts` (additions)
- `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` (additions)
- `packages/db/test/inbox-tables.test.ts` (new), `packages/server/test/isolation-inputs/platform-api.ts` (additions)
- `packages/server/test/isolation/client-functions.test.ts` (`SURFACE` entries), `docs/THREAT_MODEL.md` (CF-8 row, added words)
- `packages/server-admin/src/procedures/delete.ts` (one delete), `packages/server-admin/test/export-delete/export-delete.test.ts` (one case)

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
  thread external id, the open thread per identity and channel, message dedupe, identity key),
  the identity key kind check and the
  `unread_count >= 0` check, the four functions claim / repeat-claim / `ROUTE_TAKEN` for
  another tenant / release only own / find / list, `TENANT_NOT_FOUND` for an unknown tenant
- `pnpm test packages/db/test/security packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete/export-delete.test.ts` passes, and `pnpm test:contract packages/db/test/contract/client-role.test.ts`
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
functions follow both definer rules, grants are by name; the CF-8 reasoning in
`docs/THREAT_MODEL.md` holds (what a client role holding these functions could do with any
tenant id or account id). Do not read `autobuild/reports/TINBS01.md` before you have formed your
own findings. Then append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINB | TINBS01 | independent review of the inbox tables and platform_api.inbox_route_* (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |`.
