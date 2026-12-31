STATUS: DONE

# TS6AS09 · Integrate: a tenant database reached only through sealed credentials

New file `packages/db/test/registry/sealed-path.test.ts` (wall time 0.4 to 0.5 s; the
`ts6a-checks testtime` total for the track's new files is 6.3 s of 90 s). It runs on
`multiEnv()` with every `*_TENANT_DATABASE_URL_B` variable removed from the environment the code
under test gets, and a key ring made with `randomBytes`. Its eight cases follow the brief's list in
order:
1. `b`'s `client`/`admin`/`migrator` credentials are sealed with `checkCredentialUrl` +
   `setCredential` of tools/db/databases.mjs.
2. The tenant is placed on `b` with `createMultiTenant(fixture, 'b')`.
3. Reads and `commitChange` writes as client and admin land in `erp_multi_b` (audit and outbox),
   and `erp_multi_a` holds nothing of the tenant.
4. An online step run by `runOnline` with schema `meta_t_<tag>` reaches the tenant on `b` through
   `forEachTenant` and acts only on this file's tenant. The real `meta.online_steps` is untouched.
5. `probeIsolation({ env, databaseIds: ['b'] })` reports no defect.
6. `purgeTenantData(id, env)` empties the tenant's `tenant.*` rows and keeps its `hosting.tenants`
   row.
7. `tenantDatabaseIds` gives `['b','main']`. After that call, the synchronous `tenantPool('b', role, env)`
   answers as `erp_<role>` on `erp_multi_b` for all three roles.
8. With no key list, or a ring without the key, every path fails with `SealError` (or
   `UnknownDatabaseError` for the synchronous `tenantPool`). This holds even with a warm cache. No
   error names a URL, a password or a key.

`afterAll` deletes `b`'s three credential rows, the job cursor, the scratch schema and the tenant,
so `multi` is left as found. `b`'s registry row stays, because `createMultiTenant` makes it for
every file that places a tenant on `b` (DECISIONS line).

## Repairs (each with a test)

1. **Cache warmed under one key and read under another** (the seam the brief names), in
   `packages/db/src/registry.ts`. The cache of opened credentials was keyed by platform URL,
   database id and role only. So a credential opened under one `DATABASE_SECRET_KEYS` was handed
   back by `databaseUrl`, `cachedDatabaseUrl` and therefore the synchronous `tenantPool` to a
   lookup with no key list, or with the key removed.
   - Fix: the key now also holds a SHA-256 digest of the ring text (never the text itself).
   - Tests: the new case `answers an opened credential only under the key ring that opened it (TS6AS09)` in
     `packages/db/test/registry/registry.test.ts`, and case 8 of sealed-path.test.ts (no cache reset
     before it).
2. **`purgeTenantData` took no `env`**, in `packages/db/src/tenant-db.ts`.
   - Fix: it now takes the smallest optional `env` (default the process environment, so the staff
     API's call is unchanged). The `env` is passed to `databaseIdOf`, `openTenantPool` and
     `tenantStatement`.
   - Tests: cases 6 and 8 of sealed-path.test.ts.

No SQL repair was needed, so there is no new migration. No earlier test was changed except for the
case added to registry.test.ts.

Other seams checked, none found:
- Error classes: `SealError` and `UnknownDatabaseError` are each mapped once.
- Names are the same across steps: `tenantDbFor`, `tenantDatabaseIds`, `tenantPool`,
  `forEachTenant`, `probeIsolation`, `setCredential`.
- The list and kind caches hold nothing sealed and stay keyed without the ring.
- Every finding in the reviews of TS6AS01 to TS6AS08 is marked fixed, or "no changes needed".

## Done when

- `pnpm verify` exits 0.
  - Run in this attempt: `verify: ok in 710.3 s` (Test Files 914 passed, 17 skipped; Tests 32693
    passed).
- `pnpm test packages/db/test/registry packages/db/test/hosting tools/db/databases.test.ts` passes.
  - Output: `Test Files 14 passed (14)`, `Tests 172 passed (172)`.
  - Vitest then printed a "close timed out / something prevents 4 Vite servers from exiting" note
    after the summary. That note is vitest's own and the run passed.
- `pnpm test:split packages/db/test packages/server/test/isolation` passes.
  - Output: exit 0, `Test Files 116 passed (116)`, `Tests 4141 passed (4141)`.
  - The orchestrator's run of attempt 1 failed once with two 5 s timeouts under load, in
    `part-03-tables.test.ts` and `registry/functions.test.ts`. Neither file is touched here. Its
    retry passed, and this attempt's run passed first time.
- `pnpm kpi:k1 --gate` exits 0 (run in the background, after verify).
  - Output: `K1: 0 leaks (1504 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures
    covered 131 of 131; tenant jobs covered 32 of 32)`, exit 0.
- `node autobuild/steps/ts6a-checks.mjs testtime` exits 0.
  - Output: `0.4 s packages/db/test/registry/sealed-path.test.ts`, `total 6.3 s of 90 s`,
    `ts6a-checks testtime: ok`.
- `node autobuild/steps/ts6a-checks.mjs nosecret` exits 0.
  - Output: `ts6a-checks nosecret: ok`.
- The report has the `Plan changes needed:` section: see below.

Deviations:
- The fixture uses the target's full environment, `_B` URLs included, for four things only:
  sealing the `_B` URLs, `createMultiTenant` and its `remove`, and the owner's row counts in
  `erp_multi_a`/`erp_multi_b`. `createMultiTenant` checks the target's databases by their URLs and
  `removeMultiTenant` cleans them the same way. The code under test never gets a `_B` variable.
  This is recorded in docs/DECISIONS.md.
- `b`'s registry row is not removed in `afterAll`, because other files placing tenants on `b`
  create and share it. Its credentials are removed. This is recorded in docs/DECISIONS.md.
- Attempt 1 left no report, which is why its gate failed. This attempt kept attempt 1's code
  unchanged, ran all checks again, and wrote this report.

Skipped: none (no live account is needed; everything runs on the local `multi` target).

Rule 14 search: none. This step is platform-specific integration (tenant isolation, the
registry), which rule 14 excludes from searching. Nothing was copied.

UI deferred: none (no screen in this step).

Plan changes needed:
- TS6AS10: none. `seedTenant`, `signInAs` and `testApp` exist in packages/server/src/testing.ts,
  and `hosting.set_state` is owned by `erp_migrator` as the brief assumes.
- TS6AS11: none. One addition for its walk: the opened-credential cache is now keyed by the
  key-ring digest too, so "a cached credential older than a rotation" only applies within one ring.
  `purgeTenantData` now takes `env`.
- TS6AS12: none. The `registry` suite command already covers
  `packages/db/test/registry/sealed-path.test.ts`, and the `"step": "TS6AS09"` the brief gives it
  is right.
- TS6AS13: none. One addition for its section 4 text: the credential cache key includes a digest
  of `DATABASE_SECRET_KEYS`, and `purgeTenantData(tenantId, env?)`.
