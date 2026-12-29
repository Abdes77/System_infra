STATUS: DONE

Verify: exit 0
Rule 14: nothing generic in this step
Decided: (the same as the lines in `docs/DECISIONS.md`, "Final build, track TS6C")
- `database_tenants` compares the id with `coalesce(p_after, <all-zero id>)`, not `p_after is null or ...` as `sweep_tenants`, so the id stays part of the index scan in a generic plan too. No tenant has the all-zero id.
- `tenantsOf` asks for `database_tenants` on every pass and falls back page by page on SQLSTATE `42883` only; "logs it once" is once per process (`schedules.fallback`, `console.warn`). Any other error is thrown as before.
- Test cases that need an active tenant of a second database write it in a transaction that is rolled back: committed, it could fail the files that walk every active tenant.

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS01`: `ts6c-checks cases TS6CS01: ok` (new test files 0.2 s by its own count, limit 10 s; one vitest run of `database-tenants.test.ts` alone lasts about 5 s with start-up). `migrations TS6CS01: ok`. `contract TS6CS01: ok`.
- `pnpm db:migrate` twice: exit 0, exit 0 (the first run applied `3021` and `3022` to `erp_dev`). `pnpm db:migrate --target split`: exit 0 (applied both to `erp_test_platform`).
- `pnpm test:contract packages/db/test/contract`: exit 0, 7 files, 1520 tests passed, folder unchanged.
- `pnpm test packages/server/test/isolation/client-functions.test.ts packages/db/test/security packages/db/test/jobs-roles.test.ts tools/kpi/test/fleet.test.ts`: exit 0, 9 files, 139 tests passed.
- Full `pnpm verify`: one run, `verify: ok in 1550.8 s`, `TS6C-EXIT 0`, 57,584 tests passed, 48 skipped. No code or test changed after it.

Also run: `packages/server/test/isolation/platform-api.test.ts` (564 passed), and the three changed or new test files (`database-tenants`, `schedules`, `registry-worker`) with `ERP_TEST_ENV=split` (17 passed, the case with two real tenant databases among them).

## What was built

- `3021_tenants_database_idx.sql` and `3022_database_tenants.sql`; `platformApi().database_tenants`; `tenantsOf` in `packages/jobs/src/schedules.ts` with the fallback.
- Wiring: `client-role.extras.json`, `SURFACE` and `ThreatRow`, the isolation input, THREAT_MODEL row `CF-TS6C-1`, tenancy.md §3 row.
- Changed frozen contract file: `docs/contracts/tenancy.md` (one new row), with `tools/contract-frozen.json` and the `- CONTRACT` line in `docs/DECISIONS.md`.

For the reviewer:
- The error code is the server's own: before the migration was applied, `platformApi('client').database_tenants(...)` failed with `42883`, unchanged by the API layer. In `schedule-before-migration:` a mock makes `database_tenants` call a function that does not exist, so that error is also PostgreSQL's.
- In `schedule-own-database:` the usual run has one tenant database, so the "other lane" is the real queue under another database id (nothing queued, no tenant looked at). Two real databases are covered by the split case, which `pnpm verify` skips.
- With 5,000 extra tenants in 100 databases (rolled back) the generic plan was an index-only scan of `tenants_database_idx` with all three columns in the condition. `tenants-index:` also switches off `enable_bitmapscan` and adds 2,000 rolled-back rows, because in a tiny table the choice between indexes is chance.

Deviations:
- `packages/db/test/superuser.ts` (outside "Owns") got one helper, `superuserOnPlatform`: only a superuser session can write rows that are rolled back and call the function as `erp_client` in the same transaction.
- `pnpm db:migrate --target e2e` (common file, not a "Done when" item) was not possible: `erp_e2e` does not exist on this machine and `db:setup` does not create it. No migration was edited after it was applied, so no database was rebuilt.

Skipped: none. `pnpm kpi:k1 --gate` was not run here; the brief leaves it to the gate.
