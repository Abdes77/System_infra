STATUS: DONE

# TS6AS04b · Pools by registry entry, eviction and the 28P01 refetch

## Done when

- `pnpm verify` exits 0
  - Ran the full command (in the background): `verify: pnpm test ok in 715.3 s` / `verify: ok in 715.4 s`, exit 0.
- `pnpm test packages/db/test/registry packages/db/test/tenant packages/db/test/tx-limit.test.ts packages/db/test/held-conn.test.ts packages/db/test/isolation-probe.test.ts`
  - `Test Files  15 passed (15)` / `Tests  124 passed (124)` (10.4 s).
- `pnpm test:contract packages/db/test/contract/tenant-context.test.ts packages/db/test/contract/write-path.test.ts` passes unchanged
  - `Test Files  2 passed (2)` / `Tests  25 passed (25)`; no file under packages/db/test/contract changed.
- `node autobuild/steps/ts6a-checks.mjs nosecret` exits 0
  - `ts6a-checks nosecret: ok`.

Wall time of packages/db/test/registry/pools.test.ts: 725 ms alone (10 tests, 2.3 s with the global setup); 778 ms inside `pnpm verify`.

## What was built

- packages/db/src/tenant-db.ts: the pool map is an LRU (`Map` re-inserted on use), at most `TENANT_POOL_MAX` pools (read at call time, default 50); an evicted pool ends with `sql.end({ timeout: 5 })`. Pool size by kind: shared 10, dedicated 3, restore 2; an id known only from the environment is shared.
  - `openTenantPool(databaseId, role, env?)` is internal and not exported from `@erp/db`. An environment id gets its pool at once with no registry call. Any other id goes through `databaseUrl`. A sealed URL's pool is handed out only after a `select 1` on it authenticated. On 28P01 the pool is ended, `forgetCredential` drops the credential, and the credential is fetched once more (one `db.credential_refetch {"databaseId","role"}` line). All of this happens before any statement of the caller.
  - `tenantPool` is still synchronous. It answers from the environment or the warm credential cache, else throws `UnknownDatabaseError`.
  - `inTenantTransaction` uses `openTenantPool`. If a warm sealed pool's new connection is refused with 28P01 before the transaction began (so `fn` has not run), the pool and the credential are dropped, the credential is fetched once, and the transaction runs once more.
  - `tenantAdminPool` and `purgeTenantData` use `openTenantPool`. A new internal `endTenantPools()` ends every pool.
- packages/db/src/registry.ts (needed to wire the pools in): `environmentUrl`, `cachedDatabaseUrl` (the settled credential while it is fresh) and `knownDatabaseKind` (each list read records the kinds). Cache entries keep their resolved value.
- Callers: storage.ts (`recordStorageDefault`, `setRecordStorageDefault`), isolation-probe.ts (`probeIsolation` opens each id through `openTenantPool`; its default id list is still the environment's) and testing.ts `poolProbe` use `openTenantPool`. restore.ts is unchanged: it goes through `tenantAdminPool`.
- tools/isolation/probe.mjs lists its databases with `tenantDatabaseIds({ role, env })` and ends its pools with `endTenantPools()`. It now exits as soon as its output is written. Without that, the registry's platform connection idled for 20 s before the process could exit. Checked with `pnpm isolation:probe --target test` (admin, client, migrator; 0.5 s).
- snapshot.ts is left as it is (brief).
- .env.example: `TENANT_POOL_MAX=` with its comment (default 50).
- packages/db/test/registry/pools.test.ts (new), 10 cases:
  - `TENANT_POOL_MAX=2`: a third pool ends the least recently used one (`CONNECTION_ENDED`), and the limit is read at call time.
  - An invalid limit falls back to 50.
  - Pool sizes by kind.
  - An environment id opens with the platform at `127.0.0.1:1?connect_timeout=2`, in under 1 s.
  - An unknown id is refused.
  - `tenantPool` throws `UnknownDatabaseError` before warming and is synchronous after `tenantDatabaseIds`.
  - 28P01 when the credential is still wrong: one refetch, a scrubbed error.
  - 28P01 with the row corrected: success after exactly one refetch, none after that.
  - A stale pool that `tenantPool` opened is dropped before it is handed out.
  - A rotated password on a warm pool in a read transaction: exactly one refetch, the function runs once (run here: fulfilled, 1 call).

  Registry rows live in a copy of the scratch template, and every sealed URL points at that database. Passwords are made at run time.

## Deviations

- registry.ts is outside "Owns". Three small synchronous lookups were added to it, and its cache entries keep their resolved value. A synchronous `tenantPool` cannot answer from the warm cache any other way. Recorded in docs/DECISIONS.md.
- The rotation case changes a password, but only that of a login role the test file creates for itself (`erp_ts6a_pools_<secs>_<hex>`, a member of erp_client), and it drops that role in `afterAll`. Roles a killed run left behind for over 15 min are dropped first. No shared role's password is changed.
- The rotation case uses one tenant read transaction, because the transaction-level retry has no other caller. TS6AS06 may refuse this tenant's database, so the case accepts either outcome:
  - the read succeeds and the function ran once;
  - the read is refused with a non-28P01 error and the function did not run.

  In both outcomes it asserts exactly one refetch. Everything else in the file uses `openTenantPool` and `select 1`.
- tools/isolation/probe.mjs calls `process.exit` once stdout has flushed, because there is no export that ends the platform pool. Recorded in docs/DECISIONS.md.
- Rule 14: no search. This is platform-specific pool code, and the brief says an LRU is a `Map` with no package. Nothing was copied.

## Skipped

None. No live account is involved, and docs/HUMAN_TODO.md is unchanged.

## UI deferred

None. This step has no screen.
