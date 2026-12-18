# TSCHS03b · Platform route table and its definer functions

## Outcome

The platform maps a Calendly route key to exactly one tenant, so an open webhook route can find
its tenant without trusting the request (design `docs/design/part-37.md` 3, 5;
`autobuild/SPEC.md` Q37.32). The table is its own and is not `platform.inbox_routes`
(`docs/DECISIONS.md`, "…`platform.inbox_routes` is not reused…"). It is built on that table's
pattern.

- platform `3722_schedule_hook_routes.sql`: `platform.schedule_hook_routes (kind text,
  external_id text, tenant_id uuid not null references platform.tenants (id), connection_id uuid
  not null, created_at timestamptz not null default now(), primary key (kind, external_id))`.
  Checks as `platform.inbox_routes`; an index on `tenant_id`.
- Three definer functions; copy the semantics and the exact definer form of
  `packages/db/migrations/platform/3600_inbox_routes.sql`:
  - `platform_api.schedule_route_claim(p_tenant_id, p_kind, p_external_id, p_connection_id)`
    (`ROUTE_TAKEN`, `TENANT_NOT_FOUND`);
  - `schedule_route_release(p_tenant_id, p_kind, p_external_id) → bool`, which deletes only the
    tenant's own row;
  - `schedule_route_find(p_kind, p_external_id) → (tenant_id, connection_id)`.
- Drizzle in `packages/db/src/schema/platform.ts`.
- The TypeScript side in `packages/db/src/contract.ts` and `packages/db/src/platform-api.ts`:
  `schedule_route_claim`, `schedule_route_release`, `schedule_route_find(kind, externalId) → {
  tenantId, connectionId } | null`, beside `inbox_route_*`.
- `EXECUTE on platform_api.schedule_route_*` lines in `packages/db/test/client-role.extras.json`.
- Isolation:
  - each function's arguments go in `functions` of
    `packages/server/test/isolation-inputs/platform-api.ts`: B's route is neither claimed,
    released nor found as A's;
  - the three functions go in `SURFACE` of
    `packages/server/test/isolation/client-functions.test.ts` under `CF-8`;
  - they are admitted in the CF-8 row of `docs/THREAT_MODEL.md` (added words only, as the inbox
    routes are).
- Deleting a tenant: `packages/server-admin/src/procedures/delete.ts` deletes the tenant's rows
  beside `platform.inbox_routes`, with a case in
  `packages/server-admin/test/export-delete/export-delete.test.ts`.
- Restore: `'platform.schedule_hook_routes': { treatment: 'keep', reason: … }` in
  `packages/server-admin/src/restore/outside.ts`.
- Tests: `packages/db/test/schedule-routes.test.ts` (new, the route part of `inbox-tables.test.ts`
  as the model).

Reuse before port (builder rule 15): anything you drop because main has it gets a line
`TSCHS03b: reuse existing <thing> instead of port` in `docs/DECISIONS.md`.

## Read

- `docs/HOWTO.md` "How to add a definer function", "Add a table that names a tenant outside schema tenant"
- `packages/db/migrations/platform/3600_inbox_routes.sql`; `packages/db/test/inbox-tables.test.ts` (its route cases)
- `packages/db/src/platform-api.ts` lines 455–500; `packages/db/src/contract.ts` lines 265–300; `packages/db/src/schema/platform.ts` lines 220–245
- `packages/server/test/isolation/client-functions.test.ts` lines 90–130; `docs/THREAT_MODEL.md` row CF-8; `packages/server/test/isolation-inputs/platform-api.ts` around `inbox_route_claim`
- `packages/server-admin/src/procedures/delete.ts` lines 50–65; `packages/server-admin/src/restore/outside.ts` lines 50–60

## Owns

- `packages/db/migrations/platform/3722_*.sql`; `packages/db/src/schema/platform.ts`, `contract.ts`, `platform-api.ts` (additions)
- `packages/db/test/client-role.extras.json` (additions), `packages/db/test/schedule-routes.test.ts` (new)
- `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts` (entries), `docs/THREAT_MODEL.md` (CF-8, added words)
- `packages/server-admin/src/procedures/delete.ts` (one delete), `restore/outside.ts` (one entry), `packages/server-admin/test/export-delete/export-delete.test.ts` (one case)
- Measurement output as the tools write it: `autobuild/kpi.json`, `docs/acceptance/suites.json`, `docs/KPI_LOG.md`

## Do not change

- Every frozen file (the frozen `packages/db/test/contract/platform-api.test.ts` filters by its own list and needs no entry); applied migrations; TSCHS03a's tests; `e2e/**`.

## Interfaces

- Provides `platformApi().schedule_route_*` to TSCHS07a, TSCHS07b and TSCHS11.

## Done when

- `pnpm verify` exits 0
- `pnpm db:migrate` twice on both targets; `pnpm check:migrations` passes
- `pnpm test packages/db/test/schedule-routes.test.ts` passes. It covers: claim, repeat claim,
  `ROUTE_TAKEN` for another tenant or connection, release of only its own row, find, and
  `TENANT_NOT_FOUND`.
- `pnpm test packages/db/test/security packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server-admin/test/export-delete/export-delete.test.ts packages/server-admin/test/restore/outside.test.ts` passes, and `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts`
- `pnpm kpi:k1 --gate` and `K4_STEP=TSCHS03b pnpm kpi:k4 --gate` pass (run both in the background)

## Out of scope

- Using the functions (TSCHS07a, TSCHS07b).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation: a platform table reached from an open route, and definer
functions the client role may call. Check that:

- a claim cannot be taken over or released by another tenant;
- `find` reveals only the pair;
- both definer rules hold and the grants are by name;
- the CF-8 reasoning and the restore and delete entries hold.

A duplicate of existing code is a MUST finding. Do not read `autobuild/reports/TSCHS03b.md` before
you have formed your own findings. Then append one row to the table of `autobuild/FABLE_OWED.md`,
in its format:
`| TSCH | TSCHS03b | independent review of platform.schedule_hook_routes and platform_api.schedule_route_* (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.
