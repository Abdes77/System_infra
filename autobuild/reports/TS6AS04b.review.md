# TS6AS04b review

Reviewed `git diff 5f34ccbe..46ceed67` against the brief (two review passes: the first pass made the fixes below, and the second repaired the gate check the first had broken).

## Problems found

1. **A rotated password of a warm sealed pool reached only one of the concurrent callers. (SHOULD, correctness)**
   When a proven sealed pool lost its password, each concurrent `inTenantTransaction` got 28P01 before its transaction began. Only the caller that still found the pool in the map dropped the pool and read the credential again. The other callers threw the 28P01, so `fn` had not run but the call failed.
   Fix (first pass): sealed pools are remembered in a `WeakSet` (`sealedPools`). `poolAfterAuthFailure` drops the pool and forgets the credential once, and logs one `db.credential_refetch` line. Every caller refused on a sealed pool gets the pool of the current credential, and each caller's `fn` still runs at most once.
   Test: `pools.test.ts` "lets every concurrent transaction refused with 28P01 run once on the refetched credential".

2. **Single-statement pool callers kept a stale pool after a 28P01. (SHOULD, correctness)**
   `purgeTenantData`, `recordStorageDefault`, `setRecordStorageDefault` and `poolProbe` ran `.unsafe` directly on the pool from `openTenantPool`. On 28P01 from a warm proven pool, that pool stayed in the map as proven. Every later `openTenantPool` then handed it out again until the credential cache expired, so the DECISIONS line "the next `openTenantPool` refetches" did not hold.
   Fix (first pass): a new internal `tenantStatement` in `tenant-db.ts`. On 28P01 it drops the pool and the credential and runs the statement once more on the refetched pool. The refused statement never reached the server, so it is never run twice.
   Test: "drops the pool and refetches for a single statement on it (tenantStatement)".
   `packages/db/test/write-path/exports.test.ts`: `storage.ts` was taken off the list of files that call `.unsafe(`, because it no longer does. The test checks what it checked before against the code as it now is.
   DECISIONS line added: "TS6AS04b (review): ...".

3. **The first pass broke the gate check `grep -q openTenantPool packages/db/src/storage.ts`. (MUST, brief)**
   The brief requires `recordStorageDefault` and `setRecordStorageDefault` to use `openTenantPool`. The first pass routed them through `tenantStatement(databaseId, ...)`, which opened the pool itself, so `storage.ts` no longer called `openTenantPool`.
   Repair (this pass): `tenantStatement` now takes the pool that `openTenantPool(databaseId, role, env)` answered as its first argument: `tenantStatement(sql, databaseId, role, env, text, params)`. All its callers open that pool themselves:
   - `storage.ts` (both functions);
   - `poolProbe` in `testing.ts`;
   - `purgeTenantData`;
   - the test.

   The 28P01 drop-and-retry behaviour is unchanged, so the first pass's fix is kept. Formatting follows biome.

## Checked without change

- Environment ids get their pool at once from `envUrlOf`, without a registry call.
- `tenantPool` stays synchronous and throws `UnknownDatabaseError` when nothing is cached.
- LRU eviction ends a pool with `end({ timeout: 5 })`.
- Pool sizes by kind are 10 / 3 / 2.
- The refetch log line carries only the database id and role. Sealed-URL errors go through `scrubUrlError`.
- `isolation-probe.ts` opens each id through `openTenantPool`.
- `tools/isolation/probe.mjs` uses `tenantDatabaseIds` and ends its pools.
- `snapshot.ts` is left as it is, as the brief says.
- `restore.ts` uses `openTenantPool`.
- No duplicate implementation was found.
- No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- No frozen contract file was changed.

## Commands run (all pass)

- The gate's grep command: exit 0.
- `node autobuild/steps/ts6a-checks.mjs nosecret`: ok.
- `pnpm test packages/db/test/registry packages/db/test/tenant packages/db/test/tx-limit.test.ts packages/db/test/held-conn.test.ts packages/db/test/isolation-probe.test.ts packages/db/test/write-path/exports.test.ts`: 16 files, 132 tests passed.
- `pnpm test:contract packages/db/test/contract/tenant-context.test.ts packages/db/test/contract/write-path.test.ts`: 25 tests passed. These files are unchanged.
- `pnpm verify`: "verify: ok in 667.9 s", exit 0.
