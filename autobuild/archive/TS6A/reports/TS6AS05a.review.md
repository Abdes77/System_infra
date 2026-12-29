# Review of TS6AS05a: each database knows its id; the local target `multi`; KDB1 pinned

## Problems found

1. **Minor (correctness, a false refusal):** `assertOneIdPerUrl` in `packages/db/src/migrate.ts`
   built its key from the URL path only. A URL with no database name (`postgres://user@host:5432`)
   connects to the database named like its user. So two such URLs for different users, which are
   two different databases, were refused as one database.
   - Fix: when the path is empty, the key now uses the user name as the database name. The error
     message is unchanged.
   - Test: a new case in `packages/db/test/migrate/identity.test.ts`
     ("two URLs without a database name reach the databases of their users: not one"). It checks
     that two users' databases with no path pass, and that a path-less URL and an explicit path
     naming the same database are refused.

## Checked, no change needed

- **When the own id is written.** `writeDatabaseIdentity` runs only after the tenant files of a
  database, still under the migration advisory lock. It uses `insert … on conflict do nothing`
  and reads the row back, so the row is never overwritten. The identity tests confirm that
  `value` and `updated_at` are unchanged after a second run and after a refused run with a wrong id.
- **The platform database.** A database that serves only the platform gets no id.
- **Two ids on one database cannot pass.** The same URL, or the same host, port and database
  name, is refused before any connection (the test uses a host that does not resolve). Two
  different forms (`localhost` and `127.0.0.1`) are refused by the read-back after `main` is written.
- **No password in errors.** Both messages carry only `host[:port]/database`.
- **Ids on existing databases.** No target or migrate caller in the repository gives one
  database two ids. I checked `localDbEnv`, scratch copies, `resplit`, `hosted-restore`,
  `for-each-tenant` and `storage-default`. After the runs, `erp_test`, `erp_test_tenant` and
  `erp_multi_a` read `main`; `erp_test_tenant_b` and `erp_multi_b` read `b`.
- **`readDatabaseIdentity`.** It matches the brief's signature. TS6AS08 calls it as the migrator,
  which can read `hosting.settings`.
- **Target `multi`.** It has three databases of its own, and `pnpm db:setup` and `ensure.mjs`
  create them. `.env.test`, `.env.test.split` and `tenantDatabases()` are unchanged. The global
  setup migrates it once per run, and the DECISIONS line is present.
- **Cleanup.** After the narrow runs, `erp_multi_platform` has 0 `Multi test %` tenants left and
  there are no `erp_ts6a_identity_%` scratch databases.
- **prune-test-tenants.** It deletes only `active` hosting rows. The superuser is not subject to
  forced row-level security, so the delete reaches every row. The new test checks that a `moved`
  row survives, and its `afterAll` removes that row.
- **KDB1 (round-trips) is honest.**
  - `tenant-db.ts` sends every statement of a transaction through `tx.unsafe`, and the mock
    counts only `unsafe` calls on the transaction that `sql.begin` hands out.
  - Each test asserts exactly one transaction, on the tenant's database, so other connections
    are not counted.
  - The pins are read 2 and write 3, compared with exact `toHaveLength`. The control case shows
    that one extra statement adds one to the count.
- **Duplicates.** The step reuses the scratch helpers of `registry/scratch.ts`. `multi.ts` deletes
  a tenant across all of `multi`, which the guarded test-target prune tool cannot do, so it is not
  a second copy of an existing helper.
- **Frozen files and licences.** No frozen contract file changed. Nothing was copied, so no
  `THIRD_PARTY.md` row is owed.

## Commands run (after the fix)

- `pnpm test packages/db/test/migrate packages/db/test/hosting tools/db`: 14 files, 166 tests passed.
- `pnpm test:split packages/db/test/migrate packages/db/test/hosting`: 10 files, 101 tests passed.
- `pnpm db:setup && pnpm db:migrate --target multi` (run twice), `pnpm db:migrate`,
  `pnpm db:migrate --target split`: all exit 0. The own ids read as listed above.
- `node autobuild/steps/ts6a-checks.mjs nosecret`: ok.
- `pnpm verify`: exit 0 (`verify: ok in 643.7 s`).
- `pnpm kpi:k4 --gate`: 0 failed of 5111 requests, target met, exit 0.
