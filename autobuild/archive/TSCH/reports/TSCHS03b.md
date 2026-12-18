STATUS: DONE

TSCHS03b: platform route table 3722 with the schedule_route_* definer functions.

## Done when

- `pnpm verify` exits 0. I ran it once in the background: `verify: pnpm test ok in 828.8 s`, `verify: ok in 828.9 s`, exit 0 (893 test files passed, 17 skipped; 32515 tests passed).
- `pnpm db:migrate` twice on both targets; `pnpm check:migrations` passes:
  - `pnpm db:migrate` → `applied platform/3722_schedule_hook_routes.sql to erp_dev`, then `ok, 0 file(s) applied`
  - `pnpm db:migrate --target test` → `applied platform/3722_schedule_hook_routes.sql to erp_test`, then `ok, 0 file(s) applied`
  - `pnpm check:migrations` → `migrations ok: 98 migration files`
- `pnpm test packages/db/test/schedule-routes.test.ts` passes (run together with `inbox-tables.test.ts`: 2 files, 43 tests passed). It has six cases:
  - the definer form (definer, owner erp_migrator, `search_path=pg_catalog, platform, pg_temp`, execute granted to erp_client and erp_admin, none to public);
  - erp_client gets 42501 on the table for every verb;
  - claim, a repeated claim that changes nothing, and `ROUTE_TAKEN` for another tenant (including one that names A's connection) or for another connection of A. `find` answers only `{tenantId, connectionId}`, and the raw function returns only those two columns;
  - release deletes only the tenant's own row (B's id with A's key, A's id with B's key, the wrong kind and an unknown key all give false and change nothing);
  - `TENANT_NOT_FOUND` for an unknown or a closed tenant, plus the check and not-null refusals;
  - two claims of the same key at the same time: the second ends in `ROUTE_TAKEN`.
- `pnpm test packages/db/test/security packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server-admin/test/export-delete/export-delete.test.ts packages/server-admin/test/restore/outside.test.ts` → 9 files passed, 480 tests passed.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts` → 2 files passed, 1018 tests passed.
- `pnpm kpi:k1 --gate` → `K1: 0 leaks (1530 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`, exit 0. `K4_STEP=TSCHS03b pnpm kpi:k4 --gate` → `K4: 0 failed of 5109 requests … target met`, exit 0. Both ran one after the other in the background.

## What was built

- `packages/db/migrations/platform/3722_schedule_hook_routes.sql`: the table, its two checks (the same as `inbox_routes`), the index on `tenant_id`, and `schedule_route_claim`, `schedule_route_release` and `schedule_route_find`. They follow the form of 3600 exactly: pg_temp last, schema-qualified types, revoked from public and granted by name to erp_client and erp_admin.
- The Drizzle table `scheduleHookRoutes` in `packages/db/src/schema/platform.ts`.
- `PlatformApi.schedule_route_*` and `ScheduleRouteTarget` in `packages/db/src/contract.ts`, implemented in `packages/db/src/platform-api.ts`.
- Grants: the three `EXECUTE` lines in `packages/db/test/client-role.extras.json`.
- Isolation:
  - the inputs are in `packages/server/test/isolation-inputs/platform-api.ts`; `find` is `trusted: ['tenantId']`, as `inbox_route_find` is;
  - the CF-8 entries are in `client-functions.test.ts`;
  - the CF-8 row of `docs/THREAT_MODEL.md` only gained words.
- Tenant deletion: `packages/server-admin/src/procedures/delete.ts` deletes the tenant's routes. There is a matching case in `export-delete.test.ts` ("deletes the Calendly routes of the tenant (TSCHS03b) and keeps those of B").
- Restore: `'platform.schedule_hook_routes': { treatment: 'keep', … }` in `restore/outside.ts`. The reason given is that the webhook subscription at Calendly is a fact outside the database, which matches the `keep` of `tenant.schedule_calendly` chosen in TSCHS03a.

## Deviations

- I changed `packages/server/test/isolation/world.ts`, which is not under "Owns", as wiring. It now plants one route per tenant (`test` / `k1-sroute-<tenant id>`, connection = the tenant's record id) and adds `platform.schedule_hook_routes` to B's platform fingerprint. Without this the swap inputs would reach no real row of B's, and K1 would not see a change to B's routes. `inbox_routes` is set up the same way.
- There is no `schedule_routes_of`; the brief names only three functions. This is recorded in `docs/DECISIONS.md`.
- Rule 14/15 search: none was done. This is platform-specific code (tenant isolation, platform table, definer functions), which rule 14 exempts. Reuse: the plan line in `docs/DECISIONS.md` already rules out reusing `platform.inbox_routes`. The new code copies its pattern rather than adding a second inbox route table, so there is no `reuse existing … instead of port` line.

## Skipped

- none

## UI deferred

- none (data and database functions only)
