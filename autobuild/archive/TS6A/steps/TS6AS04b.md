# TS6AS04b · Pools by registry entry, eviction and the 28P01 refetch

## Outcome

The running app opens pools for registered databases by itself, keeps a bounded number of them,
and survives a rotated password. In `packages/db/src/tenant-db.ts` (design part 30, 2.3):

- one pool per URL as today, at most `TENANT_POOL_MAX` pools (read at call time, default 50) with
  least-recently-used eviction; an evicted pool ends with `sql.end({ timeout: 5 })`;
- pool size by the registry kind: shared 10 (today's `POOL_SIZE`), dedicated 3, restore 2; a
  database known only from the environment is shared;
- `openTenantPool(databaseId, role, env?): Promise<Sql>` (internal to the package, not exported
  from `@erp/db`): an id the environment names gets its pool at once, **without waiting on the
  registry**; any other id goes through `databaseUrl` (TS6AS04a);
- `tenantPool` stays **synchronous** and answers from the environment or the warm credential
  cache, else throws `UnknownDatabaseError`;
- an authentication failure (SQLSTATE `28P01`) on a pool whose URL came from a sealed credential
  drops that credential (`forgetCredential`) and the pool and fetches once more; it happens
  before any statement of the caller, so the caller's function never runs twice.

**Every pool caller outside `getTenantDb`**, with its decision (docs/DECISIONS.md, TS6A plan):
`inTenantTransaction`, `purgeTenantData`, `tenantAdminPool` (restore.ts) and `poolProbe`
(testing.ts) use `openTenantPool`; `recordStorageDefault` and `setRecordStorageDefault`
(storage.ts) use `openTenantPool`; `probeIsolation` (isolation-probe.ts) opens each id through
`openTenantPool` (its default id list stays the environment's); tools/isolation/probe.mjs lists
its databases with `tenantDatabaseIds({ role, env })` and ends the pools it opened; snapshot.ts is
left as it is (it rewrites the environment's admin URL; a sealed-only snapshot is TS6E's).

Builder rule 14 of autobuild/RULES.md: an LRU is a `Map` re-inserted on use; no package.

## Read

- docs/design/part-30.md 2.3
- packages/db/src/tenant-db.ts (whole), packages/db/src/registry.ts (TS6AS04a)
- packages/db/src/storage.ts lines 45-80, packages/db/src/isolation-probe.ts lines 385-410, tools/isolation/probe.mjs, packages/db/src/restore.ts, packages/db/src/testing.ts lines 190-205
- docs/HOWTO.md "Write a test that runs beside the whole suite"

## Owns

- packages/db/src/tenant-db.ts, packages/db/src/storage.ts, packages/db/src/isolation-probe.ts, packages/db/src/testing.ts (`poolProbe` only), tools/isolation/probe.mjs
- packages/db/test/registry/pools.test.ts (new)
- .env.example: `TENANT_POOL_MAX=` with a comment (default 50)

## Do not change

- packages/db/test/contract/**, packages/db/test/registry/seal.test.ts, packages/db/test/registry/registry.test.ts, packages/db/migrations/**

## Tests (pools.test.ts; fast, no sleeps)

Pools and the refetch are proven with `openTenantPool` and a raw `select 1` (or `poolProbe`), not
with tenant transactions: TS6AS06 will make a tenant transaction refuse any id that is not the
database's own. Registry rows live in one platform database of its own for the file (copied from
the scratch template in `beforeAll`, dropped in `afterAll`); the sealed URLs point at existing
local databases. Passwords are built at run time; nosecret accepts only the local passwords and
placeholders (see TS6AS04a). Cases: `TENANT_POOL_MAX=2` and a third pool ends the least recently
used; sizes by kind; an environment id opens with the platform unreachable; `tenantPool` unknown
before warming, synchronous after; 28P01: a sealed URL with a wrong password, the row corrected,
the next `openTenantPool` + `select 1` succeeds after exactly one refetch (no role's password is
ever changed: other files use the same roles); an unreachable host is `127.0.0.1:1` with
`connect_timeout` 2 s. Report the file's wall time.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/db/test/registry packages/db/test/tenant packages/db/test/tx-limit.test.ts packages/db/test/held-conn.test.ts packages/db/test/isolation-probe.test.ts` passes (the narrowest run; the gate runs `pnpm verify`)
- `pnpm test:contract packages/db/test/contract/tenant-context.test.ts packages/db/test/contract/write-path.test.ts` passes unchanged
- `node autobuild/steps/ts6a-checks.mjs nosecret` exits 0

## Out of scope

The hosting call and the retry on a refused tenant (TS6AS06); the worker per registry database
(TS6C); sealed snapshots (TS6E).

## Review (independent, Opus at high; owed a Fable second look)

Check: eviction cannot end a pool a running transaction holds without that transaction failing
cleanly; the 28P01 refetch is once and never reruns a caller's function; environment ids never
wait on the registry; every caller of the inventory moved or is left with its reason; no URL or
password in any message or log line; `tenantPool` stays synchronous. A duplicate of existing code
is a MUST finding.
