# TSCHS03 · Schedule tables and the platform route table

## Outcome

The schedule has its machinery tables and the platform map from a Calendly route key to one
tenant, so every later step writes against a fixed schema (design `docs/design/part-37.md` M3, 3,
5; `autobuild/SPEC.md` Q37.32). All migrations are additive, in the block `3720`–`3729`, and apply
on an empty and on a filled database:

- tenant `3720_schedule_settings.sql`: `tenant.schedule_settings (tenant_id uuid primary key,
  bindings jsonb not null default '{}', rules jsonb not null default '{}', calendly_connection_id
  uuid, calendly_route_key text, calendly_subscription_uri text, calendly_signing_box jsonb,
  calendly_synced_at timestamptz, calendly_error_code text, version int not null default 1,
  updated_at timestamptz not null default now(), updated_by uuid)`; checks: `bindings` and
  `rules` are objects of at most 8,192 and 16,384 bytes, `calendly_route_key` 43 characters of
  `[A-Za-z0-9_-]`, `calendly_subscription_uri` at most 500, `calendly_error_code` at most 64.
- tenant `3721_schedule_holds.sql`: `create extension if not exists btree_gist;` then
  `tenant.schedule_holds (tenant_id uuid, booking_id uuid, type_id uuid, starts_at timestamptz,
  ends_at timestamptz, state text, source text, external_id text, calendar_event_id text,
  command_id uuid, created_by uuid, created_at timestamptz default now(), updated_at timestamptz
  default now(), primary key (tenant_id, booking_id))`, all `not null` but `external_id`,
  `calendar_event_id`, `command_id`, `created_by`; checks `ends_at > starts_at`, `state in
  ('held', 'confirmed', 'cancelled')`, `source in ('manual', 'ai', 'calendly')`, lengths (500);
  the exclusion constraint `schedule_holds_no_overlap exclude using gist (tenant_id with =,
  tstzrange(starts_at, ends_at, '[)') with &&) where (state <> 'cancelled' and source <>
  'calendly')` (the predicate is decided: `docs/DECISIONS.md`, "TSCH (plan): the exclusion
  constraint…"); unique `(tenant_id, external_id) where external_id is not null`; unique
  `(tenant_id, created_by, command_id) where command_id is not null`; index `(tenant_id, state,
  created_at)`. If the migrator role cannot create `btree_gist` in a target, stop and report
  `STATUS: BLOCKED` with the error: do not replace the constraint by something weaker.
- tenant `3723_schedule_connector_calls_source.sql`: re-creates `connector_calls_source_check`
  of `tenant.connector_calls` (`0801_connector_calls.sql`) with every value on `main` plus
  `schedule` (`drop constraint …, add constraint … not valid`, then `validate constraint`).
- platform `3722_schedule_hook_routes.sql`: `platform.schedule_hook_routes (kind text, external_id
  text, tenant_id uuid not null references platform.tenants (id), connection_id uuid not null,
  created_at timestamptz not null default now(), primary key (kind, external_id))`, checks as
  `platform.inbox_routes`, index on `tenant_id`; the definer functions
  `platform_api.schedule_route_claim(p_tenant_id, p_kind, p_external_id, p_connection_id)`
  (`ROUTE_TAKEN`, `TENANT_NOT_FOUND`), `schedule_route_release(p_tenant_id, p_kind,
  p_external_id) → bool` (only the tenant's own row) and `schedule_route_find(p_kind,
  p_external_id) → (tenant_id, connection_id)`: copy the semantics and the exact definer form of
  `packages/db/migrations/platform/3600_inbox_routes.sql`. Do not reuse `platform.inbox_routes`
  (`docs/DECISIONS.md`, "TSCH (plan): `platform.inbox_routes` is not reused…").

Wire them in as TINB did for its tables:

- Drizzle: `packages/db/src/schema/tenant.ts` and `platform.ts` (as `inbox_settings`,
  `inbox_routes`; the exclusion constraint as a comment if Drizzle cannot state it).
- `packages/db/src/contract.ts` and `packages/db/src/platform-api.ts`: `schedule_route_claim`,
  `schedule_route_release`, `schedule_route_find(kind, externalId) → { tenantId, connectionId } |
  null`, beside the `inbox_route_*` methods.
- Row factories in `packages/db/test/tenant-rows.ts`; `SELECT, INSERT, UPDATE, DELETE on
  tenant.schedule_*` and `EXECUTE on platform_api.schedule_route_*` lines in
  `packages/db/test/client-role.extras.json`.
- Restore manifest (`docs/HOWTO.md` "Add a tenant table", "Add a table that names a tenant outside
  schema tenant"): `TENANT_TABLES` in `packages/db/src/tenant-tables.ts`: `schedule_settings`
  `keep` (it holds a sealed signing key and the live route key, which a rewind must not undo),
  `schedule_holds` `restore` (machinery of the booking records, restored with them); and
  `'platform.schedule_hook_routes': { treatment: 'keep', reason: … }` in
  `packages/server-admin/src/restore/outside.ts`.
- Isolation: each function's arguments in `functions` of
  `packages/server/test/isolation-inputs/platform-api.ts` (B's route neither claimed, released nor
  found as A's); the three functions in `SURFACE` of
  `packages/server/test/isolation/client-functions.test.ts` under `CF-8`, and admitted in the CF-8
  row of `docs/THREAT_MODEL.md` (added words only, as the inbox routes are).
- Deleting a tenant: `packages/server-admin/src/procedures/delete.ts` deletes the tenant's
  `platform.schedule_hook_routes` beside `platform.inbox_routes`, with a case in
  `packages/server-admin/test/export-delete/export-delete.test.ts`.
- Tests: `packages/db/test/schedule-tables.test.ts` (new, shaped as `inbox-tables.test.ts`).

## Reuse before port

Owner rule of 15 December 2026 (builder rule 15, `autobuild/CHAIN.md` "Reuse before port"):
before writing anything, look on main (this branch) for what already does it and reuse or extend
it; port from the source only what is missing; never write a second copy. A piece you drop or
shrink because main has it gets a line at the end of `docs/DECISIONS.md`:
`TSCHS03: reuse existing <thing> instead of port` (short reason). Reviewers treat a duplicate of
existing code as a MUST finding.

## Read

- `autobuild/SPEC.md` Q37.32; `docs/design/part-37.md` 3, 5
- `docs/HOWTO.md` "Add a migration", "How to add a definer function", "Add a tenant table", "Add a table that names a tenant outside schema tenant"
- `packages/db/migrations/platform/3600_inbox_routes.sql`, `packages/db/migrations/tenant/3600_inbox_settings.sql`, `0801_connector_calls.sql`
- `packages/db/test/inbox-tables.test.ts` lines 1–120; `packages/db/src/platform-api.ts` lines 455–500; `packages/db/src/contract.ts` lines 265–300
- `packages/server/test/isolation/client-functions.test.ts` lines 90–130; `docs/THREAT_MODEL.md` row CF-8
- `packages/server-admin/src/procedures/delete.ts` lines 50–65; `packages/server-admin/src/restore/outside.ts` lines 50–60

## Owns

- `packages/db/migrations/tenant/3720_*.sql`, `3721_*.sql`, `3723_*.sql`, `packages/db/migrations/platform/3722_*.sql`
- `packages/db/src/schema/tenant.ts`, `schema/platform.ts`, `contract.ts`, `platform-api.ts`, `tenant-tables.ts` (additions)
- `packages/db/test/tenant-rows.ts`, `client-role.extras.json` (additions), `packages/db/test/schedule-tables.test.ts` (new)
- `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts` (entries), `docs/THREAT_MODEL.md` (CF-8, added words)
- `packages/server-admin/src/procedures/delete.ts` (one delete), `packages/server-admin/src/restore/outside.ts` (one entry), `packages/server-admin/test/export-delete/export-delete.test.ts` (one case)

## Do not change

- Every frozen file (the frozen `packages/db/test/contract/platform-api.test.ts` filters the
  catalog by its own list and needs no entry); applied migrations; `e2e/**`.

## Interfaces

- Provides the tables and `platformApi().schedule_route_*` to TSCHS04–TSCHS09.

## Done when

- `pnpm verify` exits 0
- `pnpm db:migrate` twice and `pnpm db:migrate --target test` twice succeed; `pnpm check:migrations` passes
- `pnpm test packages/db/test/schedule-tables.test.ts` passes: each check refuses a bad value;
  two overlapping non-cancelled manual holds of one tenant are refused (`23P01`), the same span
  in two tenants is accepted, a cancelled or a `calendly` hold does not block, touching spans
  (`[)`) are accepted; each unique index refuses a duplicate; the three functions claim, repeat a
  claim, refuse another tenant (`ROUTE_TAKEN`), release only their own row, find, and refuse an
  unknown tenant; `connector_calls` accepts `schedule`
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/security packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete/export-delete.test.ts packages/server-admin/test/restore/outside.test.ts` passes, and `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts`
- `pnpm kpi:k1 --gate` passes with the two schedule tables covered, and `K4_STEP=TSCHS03 pnpm kpi:k4 --gate` passes (run both in the background)

## Out of scope

- Code that reads or writes these tables (TSCHS04 onwards); the TypeScript `ConnectorCallSource` (TSCHS06).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation (new tenant tables, a platform table reached from an open route,
definer functions the client role may call). Check: every tenant table's primary key starts with
`tenant_id` and is protected; no foreign key in schema `tenant`; the exclusion constraint is per
tenant and cannot make one tenant's booking refuse another's; a claim cannot be taken over or
released by another tenant; `find` reveals only the pair; both definer rules hold and grants are
by name; the restore kinds and the CF-8 reasoning hold. A duplicate of existing code (for example
a second route table helper where the inbox's pattern fits) is a MUST finding. Do not read
`autobuild/reports/TSCHS03.md` before you have formed your own findings. Then append one row to
the table of `autobuild/FABLE_OWED.md`, in its format:
`| TSCH | TSCHS03 | independent review of the schedule tables and platform_api.schedule_route_* (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.
