# TS6AS09 · Integrate: a tenant database reached only through sealed credentials

## Outcome

The pieces of TS6AS01 to TS6AS08 work together: on target `multi`, database `b` is reached with no
`_B` variable at all, only through its registry row and sealed credentials, for the client, the
admin and the migrator, along every path the app and the tools use. This step proves it and
repairs the seams where it fails (in the files of the earlier steps; each repair with a test).

`packages/db/test/registry/sealed-path.test.ts`, on `multiEnv()` (packages/db/test/multi.ts) with
every `*_TENANT_DATABASE_URL_B` variable removed from the environment and a key list built in the
test (`randomBytes`; `ts6a-checks nosecret` accepts in a committed URL only the local passwords
and placeholders such as `<…>` and `${…}`):

1. `b`'s credentials for `client`, `admin`, `migrator` set with the functions of
   tools/db/databases.mjs, sealed from the URLs of `localDbEnv('multi')`'s `_B` variables (`b`'s
   row may already exist from `createMultiTenant`);
2. a tenant placed on `b` (`createMultiTenant(env, 'b')`; the placement trigger keeps it);
3. as `client` and `admin`: `tenantDbFor(id, role, env).read` sees the tenant's rows of `b`; a
   `commitChange` write lands in `b` (audit row and outbox entry in `b`), and `erp_multi_a` holds
   nothing of the tenant;
4. as `migrator`: a fixture online step's `forEachTenant` reaches the tenant on `b`, acting only on
   this file's tenant id, with its bookkeeping in a scratch schema (as packages/db/test/migrate
   does with `meta_t_<tag>`), never the real `meta.online_steps`;
5. `probeIsolation({ env, databaseIds: ['b'] })` reaches `b` through the credential and reports
   no defect;
6. `purgeTenantData` (as admin) empties the tenant's rows on `b` and leaves its `hosting.tenants`
   row;
7. `tenantDatabaseIds({ env })` lists `main` and `b`; after it `tenantPool('b', role, env)` answers
   synchronously for each role;
8. with the key list missing or the key removed, `b` fails with `UnknownDatabaseError` or
   `SealError` whose messages hold no URL or password.

This file is the only one in the track that writes `b`'s credentials on `multi`; it removes them
and its tenant in `afterAll`. If `purgeTenantData` takes no `env` today, give it the smallest
`env` parameter needed (the default stays the process environment) and say so. Report the file's
wall time; the gate checks that the track's new test files take at most 90 s together
(`ts6a-checks.mjs testtime`), so make slow files of earlier steps faster here if needed.

As the `integrate` step: run the track's tests together, look for seams in the combined diff of
TS6AS01 to TS6AS08 (names that differ between steps, a cache warmed under one key and read under
another, an error class mapped twice), bring nothing in `docs/` up to date (TS6AS13 does), and
list under `Plan changes needed:` in the report each later brief (TS6AS10 to TS6AS13) that no
longer matches the code, with the correction, or "none". A SQL repair is a new additive migration
numbered 3003 to 3009 (3010, 3020, 3030, 3040 belong to TS6B to TS6E).

## Read

- docs/design/part-30.md 2.3, 2.8, 2.11, 5.1
- autobuild/reports/TS6AS01*.review.md to TS6AS08*.review.md, and in the builder reports only the items marked open, deferred, skipped or "later" (not the whole reports)
- packages/db/src/registry.ts, packages/db/src/tenant-db.ts, packages/db/src/online.ts (`forEachTenant`), packages/db/src/isolation-probe.ts, packages/db/src/write-path.ts (`commitChange` signature)
- packages/db/test/multi.ts, tools/db/databases.mjs, packages/db/test/migrate/support.ts (scratch schemas)

## Owns

- packages/db/test/registry/sealed-path.test.ts (new)
- repairs in the files TS6AS01 to TS6AS08 own, each with a test, each named in the report

## Do not change

- packages/db/test/hosting/round-trips.test.ts (KDB1), packages/db/test/contract/** (frozen)
- applied migrations

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/db/test/registry packages/db/test/hosting tools/db/databases.test.ts` passes (the narrowest run; the gate runs `pnpm verify`)
- `pnpm test:split packages/db/test packages/server/test/isolation` passes (the gate runs it too)
- `pnpm kpi:k1 --gate` exits 0 (in the background; the gate runs it too)
- `node autobuild/steps/ts6a-checks.mjs testtime` and `nosecret` exit 0
- the report has the `Plan changes needed:` section

## Out of scope

The isolation cases (TS6AS10), the hardening pass (TS6AS11), documents (TS6AS13).

## Review (Opus at high)

Check the test really runs without any `_B` variable and through sealed credentials for all three
roles; each repair has a test and does not weaken an earlier test; the fixture touches only its
own tenant and schema; no credential written to the repository; `multi` is left as found. Run the
narrowest tests yourself and say which. A duplicate of existing code is a MUST finding.
