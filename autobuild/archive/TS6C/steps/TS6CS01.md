# TS6CS01 · The tenants of one database: index, function, and the schedules that use it

Built on `main` without TS6A (nothing here needs the registry).

## Outcome

A schedule finds the tenants of its own database without walking every tenant of the platform. Today
`tenantsOf` in `packages/jobs/src/schedules.ts` pages `sweep_tenants` over all active tenants and calls
`tenant_runtime` for each, once per claimed schedule pass **per database**; with one worker lane per
registry database (later steps) 300 databases and 5,000 tenants would be 1.5 million calls a minute.
After this step it asks only for the tenants whose `database_id` is the lane's.

1. Platform migration `3021_tenants_database_idx.sql`: `-- erp:no-transaction`, one statement, `create index
   concurrently tenants_database_idx on platform.tenants (database_id, status, id)` (model:
   `1100_fleet_tenants_created_idx.sql`). It also serves TS6A's placement counts and state guard and the
   capacity count of TS6CS11: TS6A handed the index over to this track.
2. Platform migration `3022_database_tenants.sql`: `platform_api.database_tenants(p_database_id text,
   p_after uuid, p_lim int) returns setof uuid`: ids of `active` tenants with that `database_id` greater
   than `p_after` (null: from the start), ascending, at most `p_lim`; `INVALID_LIMIT` outside 1 to 1000 and
   for null, as `sweep_tenants` (body in `0090_functions_search_path_pg_temp.sql`). Definer, granted to
   `erp_client` and `erp_admin`. Never to `erp_dispatch`.
3. `platformApi().database_tenants(databaseId, after, limit): Promise<string[]>`; `tenantsOf` pages it by 500
   and reads `tenant_runtime` only for those ids, still leaving out a tenant that is not `active` or whose
   `databaseId` is another by then. `tenantIds` (the tests' seam) works as before.
4. New code may run before migration `3022` is applied (the workers are deployed outside the job that migrates first), and
   `runSchedules` moves `next_run_at` before it asks for tenants: a daily schedule would lose a whole day. So when the
   function does not exist (SQLSTATE `42883`), `tenantsOf` falls back to the walk with `sweep_tenants` and logs it once.

## Read

- autobuild/steps/TS6C-common.md (all of it)
- packages/jobs/src/schedules.ts; packages/jobs/test/schedules.test.ts
- docs/HOWTO.md "How to add a definer function", "How to change a frozen contract"
- packages/db/migrations/platform/1100_fleet_tenants_created_idx.sql; `sweep_tenants` in 0090_functions_search_path_pg_temp.sql
- `sweep_tenants` in packages/db/src/contract.ts, packages/db/src/platform-api.ts, packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/client-functions.test.ts (its `SURFACE` entry and the `ThreatRow` type)
- docs/contracts/tenancy.md: the `sweep_tenants` row of §3; docs/THREAT_MODEL.md row CF-2

## Owns

- the two migrations; the wiring of the common file, section 1; packages/jobs/src/schedules.ts
- packages/db/test/database-tenants.test.ts, packages/server/test/isolation/registry-worker.test.ts (new; later steps add their `s6c-` cases to the second), packages/jobs/test/schedules.test.ts (added cases)
- docs/contracts/tenancy.md §3, one row `database_tenants(database_id text, after uuid, lim int)`, with its record line

## Do not change

- packages/db/test/contract/** (must pass unchanged), every existing migration, other uses of `sweep_tenants`

## Interfaces

- Provides `database_tenants` to TS6CS03 (which schedules would run for a database) and the index to TS6CS11.

## Tags

- `s6c-1:` (isolation file) as `erp_client` and `erp_admin`, `database_tenants` names active tenants of that database only: none of another id, no closed one, none for an unknown id; and `erp_dispatch` cannot call it
- `tenants-pages:` ascending, `after` exclusive, at most `lim`
- `tenants-limit:` 0, 1001 and null raise `INVALID_LIMIT`
- `tenants-index:` the index exists and is valid; the function's query can be answered from it (`enable_seqscan` off in the test's own transaction)
- `schedule-own-database:` a due schedule queues jobs for the lane's tenants only and never calls `sweep_tenants`
- `schedule-before-migration:` with the function missing, the claimed schedule still queues its jobs, and one line is logged

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS01`, `migrations TS6CS01` and `contract TS6CS01` pass
- `pnpm db:migrate` exits 0 twice in a row, and `pnpm db:migrate --target split` once
- `pnpm test:contract packages/db/test/contract` and `pnpm test packages/server/test/isolation/client-functions.test.ts packages/db/test/security packages/db/test/jobs-roles.test.ts tools/kpi/test/fleet.test.ts` pass
- the report has the lines of the common file, `Verify: exit 0` among them

The gate also runs `pnpm kpi:k1 --gate`.

## Out of scope

- The registry, lanes and sleep. Other walks over all tenants (the cron sweep needs all of them).

## For the reviewer

- A new function the client role may call. It answers tenant ids, a class CF-2 already admits.
- Can a tenant be missed between two pages, or a closed one get a job? Is the frozen row exact?
