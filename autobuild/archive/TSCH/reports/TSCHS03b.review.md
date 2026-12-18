No changes needed.

Independent review of TSCHS03b (diff d158fd10..7e432834). I formed these findings before reading the builder's report.

What I checked:

- Migration `packages/db/migrations/platform/3722_schedule_hook_routes.sql` against `3600_inbox_routes.sql`, line by line. The table, its checks, the `tenant_id` index and the three functions are the same as the inbox route versions, with `channel` renamed to `connection`.
  - Both definer rules hold: `security definer`, `set search_path = pg_catalog, platform, pg_temp` with `pg_temp` last, and every argument and return type schema-qualified.
  - Each function is revoked from public, then granted to erp_client and erp_admin by name with its full signature.
- A claim cannot be taken over by another tenant.
  - `on conflict do nothing` followed by an exact match on tenant and connection gives `ROUTE_TAKEN` to another tenant, or to another connection of the same tenant.
  - The tenant row is locked `for no key update`, and an unknown or non-active tenant gets `TENANT_NOT_FOUND`.
  - Deleted tenants are never active (`deleteTenant` is only reached for closed tenants), so a claim cannot race a deletion into an FK failure.
- A release deletes only the named tenant's row: its `where` clause includes `tenant_id`.
- `find` returns only `(tenant_id, connection_id)`. The test checks the raw column list.
- TypeScript side: `contract.ts`, `platform-api.ts` and the Drizzle `scheduleHookRoutes` match the SQL. The `ROUTE_TAKEN` and `TENANT_NOT_FOUND` errors reach callers as `PlatformApiError` through the existing mapping.
- Isolation inputs (`packages/server/test/isolation-inputs/platform-api.ts`) and the `world.ts` wiring:
  - each tenant gets a real route planted, and B's rows are in the fingerprint;
  - a release or claim that ignored `tenant_id` would therefore change B's fingerprint and be caught;
  - `find` is `trusted: ['tenantId']`, exactly as `inbox_route_find` is.
- The `CF-8` entries in `client-functions.test.ts` are present. The CF-8 row of `docs/THREAT_MODEL.md` only gained words; the existing text is unchanged.
- Tenant deletion (`delete.ts`) removes the tenant's routes before the tenant row, and the new export-delete case proves B's rows stay. `tools/db/prune-test-tenants.mjs` finds the table from the catalog, so it needs no edit.
- Restore: the `keep` entry in `outside.ts` has a valid reason and matches TSCHS03a's `keep` for `tenant.schedule_calendly`.
- Duplicate check: the separate table is required by the plan line in `docs/DECISIONS.md`. The reason is that `inbox.routes.reconcile` would release Calendly routes kept in `platform.inbox_routes`. It is not a duplicate implementation, so there is no MUST.
- Tests are honest: no weakened or skipped test. The race case uses a 300 ms wait copied from `inbox-tables.test.ts`; it cannot flake, because a late second call still ends in `ROUTE_TAKEN`.
- Scope and files:
  - `world.ts` lies outside Owns, but the change is wiring and is reported under Deviations;
  - no frozen contract file changed (nothing under `packages/*/test/contract/**` or `docs/contracts/**`);
  - nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row;
  - no UI.

Commands I ran:

| Command | Result |
| --- | --- |
| `pnpm db:migrate` | ok, 0 applied |
| `pnpm check:migrations` | 98 files ok |
| `pnpm test` on schedule-routes, client-functions, isolation/platform-api, export-delete and restore/outside | 5 files, 402 tests passed |
| `pnpm test packages/db/test/security` | 84 tests passed |
| `pnpm test:contract` on client-role and platform-api | 1018 tests passed |
| `pnpm verify` | exit 0 (`verify: ok in 824.8 s`) |

I did not re-run the K1 and K4 gates: I changed no code, and the builder's report shows both passing.

As the brief asks, I appended one row for TSCHS03b to `autobuild/FABLE_OWED.md` (Fable second look owed).
