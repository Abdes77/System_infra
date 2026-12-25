No changes needed.

Changed frozen contract file: `docs/contracts/tenancy.md` (§3, one new row after `sweep_tenants`: `database_tenants(database_id text, after uuid, lim int)`; no other line changed). The row matches the function in `3022_database_tenants.sql`, and its sha256 `60653110…30f3` is the one in `tools/contract-frozen.json` and in the `- CONTRACT` line of `docs/DECISIONS.md`.

## What I checked

By reading:

- **A tenant missed between two pages:** no. Ids are ascending, `after` is exclusive and is the last id of the page before, and a page shorter than 500 ends the walk. If the function appears or fails between two pages, the walk goes on correctly: both functions page by the same id order. A tenant created or moved into the database below the current position during a pass is picked up at the next run of the schedule; `sweep_tenants` had the same limit for new tenants.
- **A closed or moved tenant getting a job:** `tenantsOf` still reads `tenant_runtime` for each id and requires `active` and the queue's own `databaseId`. The moved case has a test.
- **Fallback:** only SQLSTATE `42883` leads to `sweep_tenants`; every other error is thrown as before. `toPlatformError` in `packages/db/src/platform-api.ts` changes only `P0001` errors, so the code arrives unchanged. The log line holds a database id and two function names, nothing secret.
- **Function:** definer, `pg_temp` last, qualified types, revoked from `public`, granted by name to `erp_client` and `erp_admin` only. `INVALID_LIMIT` for null and outside 1 to 1000. A null or unknown database id gives no row. The all-zero id as "from the start" is sound, because ids come from `newId()`.
- **Index:** one statement, no transaction, the columns the brief names, same form as `1100`.
- **Wiring:** contract type, API, `client-role.extras.json`, `SURFACE`, isolation input and THREAT_MODEL row `CF-TS6C-1` are all there. Shared documents only gained lines.
- **Tests:** each tag has a test that proves its sentence. The database cases run against real PostgreSQL. `schedule-before-migration:` gets a real `42883` from the server through a mock that calls a missing function, so it does not show the API layer passing the code on; I checked that by reading (above).
- **Scope:** `packages/db/test/superuser.ts` is outside "Owns"; the added helper is test-only and needed for the rolled-back cases. No duplicate implementation, no stub.

By running (all exit 0):

- `ts6c-checks.mjs cases`, `migrations` and `contract` for TS6CS01.
- `pnpm db:migrate` twice, `pnpm db:migrate --target split` once. Both migrations had been applied before by the builder, so this shows that a repeat is safe, not a first application.
- `pnpm test:contract packages/db/test/contract`: 1520 passed.
- The "Done when" test files plus `packages/server/test/isolation/platform-api.test.ts`: 703 passed.
- The three new or changed test files with `ERP_TEST_ENV=split`: 17 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

Not run: the full `pnpm verify` (section 4 of `TS6C-common.md` tells reviewers not to) and `pnpm kpi:k1 --gate` (the gate runs it).

## Notes, no change made

- Low, for TS6CS15: `docs/ARCHITECTURE.md` section 20.8 still says the schedules walk `sweep_tenants` in pages, and its function table has no `database_tenants`. Existing lines may not be changed in this track, and TS6CS15 writes the architecture section; it should name both.
