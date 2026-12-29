STATUS: DONE

# TS6AS11 · Harden: the route of a tenant transaction and the credential path

## Repairs (product files, each with a test that fails without it)

1. **A malformed DATABASE_SECRET_KEYS is read before the platform is asked** (`packages/db/src/registry.ts`, `credentialOf`).
   - Before: the platform call came first. So with the platform unreachable the error was the connection error, and a database with no credential row gave `UnknownDatabaseError`. The ring fault stayed hidden in both cases.
   - Now: every sealed lookup fails with the same `DbEnvError("DATABASE_SECRET_KEYS entry 2 is not <kid>:<base64 of 32 bytes>")`, before any platform call. Databases named by the environment keep serving.
   - Test: hardening.test.ts "a malformed DATABASE_SECRET_KEYS" (2 cases). With the old registry.ts the first case fails (`UnknownDatabaseError` instead of `DbEnvError`); I checked this by mutation.
2. **A `DATABASE_MISMATCH` drops the cached credential of the routed id** (`packages/db/src/tenant-db.ts`, `entering` in `transactionOn`).
   - Before: after an operator corrected a wrong registry URL, every process kept the wrong URL for up to the 5 minutes of the credential cache.
   - Now: the next transaction reads the credential again. The refused transaction is still never retried.
   - Test: hardening.test.ts "a wrong URL in the registry". With the line removed it fails; I checked this by mutation.
3. **`probeIsolation`'s default list is now `tenantDatabaseIds({ role, env })`** instead of the environment's ids only (`packages/db/src/isolation-probe.ts`).
   - Test: sealed-path.test.ts new case "5a. probeIsolation without a list probes every database the role reaches: main and b". Before the change the default gave `['main']` only.

No SQL repair was needed, so there is no new migration. No earlier test was changed. One case was added to sealed-path.test.ts, and the file packages/db/test/registry/hardening.test.ts is new (6 cases, 0.3 s).

## Concurrency and failure cases (brief item 3)

- **A write racing the flip to `read_only`:** already covered by enter.test.ts "hosting: 4. a write that began before the flip ends before the mover's exclusive lock is granted; a write that waited reads the flip". The write path takes the hosting lock in its second statement and reads the row after that wait. Nothing to change.
- **A placement racing a state change:** already covered by placement.test.ts:
  - the two "an insert racing a state change to disabled" cases;
  - "repointing racing a state change…";
  - "two concurrent inserts naming one empty dedicated database".
- **`reseal` racing a reader:** new test, hardening.test.ts "reseal racing a reader". The reseal is held after its updates and before its commit.
  - The reader (`database_endpoint` as erp_client) does not wait and opens the same URL with both rings.
  - After the commit, a reader with k2,k1 opens the new value, and an old-ring process keeps its warm credential.
  - A fresh lookup without k2 fails with `SealError`. That is the operating rule: deploy the new key before `reseal`, remove the old one after it.
- **The platform unreachable while the environment names the tenant database:** new test, hardening.test.ts "the platform database unreachable…".
  - The tenant's database id is cached, then the platform database gets `allow_connections false` and its backends are ended.
  - Reads and a `commitChange` still succeed. A tenant not yet looked up fails, and its error holds no URL or password.
  - pools.test.ts already covered `openTenantPool` alone.
- **`DATABASE_SECRET_KEYS` malformed at start:** repair 1. The API and worker entries do not parse the ring when they start: hosted functions have no start step, and a process whose databases are all named by the environment never needs the ring (DECISIONS line).
- **A pool evicted while its transactions run:** new test, hardening.test.ts "a pool evicted while its transactions run (TENANT_POOL_MAX)". With `TENANT_POOL_MAX=1`, ten transactions hold every connection, an eleventh waits for one, and another database's pool evicts this one. All eleven end, and each function ran once. postgres.js `end({ timeout: 5 })` finishes queued and running queries.
  - I also swept 0 to 39 microtask turns between the start of a read and an eviction, in a throwaway test I deleted afterwards. All 40 succeeded with the function run once, so I made no retry change.

## Route walk (brief item 2): the five points of 5.1 at each point

Route: `getTenantDb` → `databaseIdOf` → `openTenantPool` → `databaseUrl` → pool → `inTenantTransaction` → retry → API answer.

- **`session_user` in `database_endpoint`:** migration 3000 compares `left(session_user, 4) = 'erp_'` and `role = substr(session_user, 5)`, never `current_user`.
  - erp_admin has every privilege on `platform.database_credentials` revoked, and erp_client has none.
  - The credential is opened with `credentialAad(id, role)` of the calling role only.
- **`hosting.enter` cannot act for another tenant:** it sets `app.tenant_id` to `p_tenant_id` and then checks and writes only that tenant's row under the forced policy, in this order: own id, then lock, then row.
  - The caller's SQL could already set `app.tenant_id` itself, so `enter` adds no capability.
  - `set_state` has no grant.
- **The retry cannot loop or run the caller twice:**
  - Only the refusal of the attempt's own `enter` statement is retried (`failure === entered.refusal`).
  - There is one lookup after `forgetDatabaseId`, and the second attempt is never retried.
  - The 28P01 retry happens only before `begin` (`attempt.started`).
  - `TenantMovingError` and `DatabaseMismatchError` are never retried.
- **No URL or password reaches a log line, an error or an answer:**
  - Registry errors and a sealed pool's first-connection errors go through `scrubUrlError`.
  - The log lines `db.registry_skipped`, `db.credential_refetch`, `db.mismatch`, `tx.slow` and `tx.timeout` hold ids, role and times only.
  - The error classes hold ids only.
  - rpc.ts turns a refusal into `TENANT_MOVING` `{ retryAfterSeconds }` before it reports anything. Anything else is oRPC's generic 500.
  - The driver's own errors on an already proven pool name the host and user, never the password. This is a residual risk (THREAT_MODEL HS-6).
- **The lazy rule holds for every stale route:**
  - A cached id older than a move: the `moved` row refuses it, then one retry on the new id (retry.test.ts).
  - A cached credential older than a rotation: 28P01, the pool and credential are dropped and fetched once (pools.test.ts). Since TS6AS09 this only matters within one ring: another ring always opens the value itself.
  - A credential older than a URL correction: repair 2.
  - A pool evicted mid-transaction: it ends once (new test).
  - A cached id naming a database that is gone or has no credential: it fails closed (an error, never a write elsewhere) until the 60 s cache expires. This is a residual risk in HS-3.
- **Pool callers outside the route:**
  - storage.ts (`openTenantPool` + `tenantStatement`), isolation-probe.ts (`openTenantPool`, now with the registry list by default), tools/isolation/probe.mjs (`tenantDatabaseIds` + `openTenantPool` + `endTenantPools`), restore.ts `tenantAdminPool` (`databaseIdOf` + `openTenantPool`) and `purgeTenantData` (with `env`): each reaches sealed databases.
  - snapshot.ts keeps the environment's admin URL.
- **Loops from the TS6AS09 notes:**
  - `probeIsolation` default: moved to `tenantDatabaseIds` (repair 3).
  - `snapshot.ts`: the existing DECISIONS line "TS6A plan (review round 1)" defers it to TS6E. Confirmed.
  - `records-split.ts`: deferred to TS6B, new DECISIONS line. It is an online step of the migration run, and `pnpm db:migrate` migrates only the environment's databases until design 2.9.
  - `queue.ts`: deferred to TS6C, new DECISIONS line. `dispatch` has no platform connection (tenancy §1.8), so `tenantDatabaseIds({ role: 'dispatch' })` is the same list today. Design 2.14 is TS6C's.

## Every open point of the earlier reports, with its outcome

- **TS6AS01 review:** no findings.
- **TS6AS02 review, "Minor, not changed":** `platform.tenants` has no index on `database_id`. Not a defect: correctness does not depend on it, and the scans are cheap at today's sizes. TS6C's capacity tick, which counts tenants per database, can add the index in its own migration.
  - The review's note for TS6D (the switch writes `region` with `database_id`) belongs to TS6D.
- **TS6AS03 review:** no findings.
- **TS6AS04a review:**
  - Finding 1 (MUST, duplicate scrubbing) was fixed in that review.
  - Note 2: tools of other tracks keep their own URL scrubbers. Not a defect of this track's route: none of them is on the credential path. Written as a residual risk in THREAT_MODEL HS-6.
- **TS6AS04b review:** findings 1 and 2 (SHOULD) and 3 (MUST) were fixed in that review, and their tests pass (pools.test.ts).
- **TS6AS05 review:** no findings.
- **TS6AS05a review:** finding 1 (Minor) was fixed in that review (identity.test.ts).
- **TS6AS06 review:**
  - Finding 1 (SHOULD) was fixed in that review (retry.test.ts).
  - Finding 2 was gate timeouts in unrelated files. Not a defect; this run's verify passed.
- **TS6AS07:** replaced by TS6AS07a. No findings of its own.
- **TS6AS07a review:**
  - Finding 1 (MUST, duplicate) was fixed.
  - Finding 2 (Minor, no change): `Retry-After` is matched by request id. Not a defect: two concurrent calls that choose the same `x-request-id` can only move a header between that caller's own two answers. No body and no data change, and the set cannot grow.
- **TS6AS08 review:** finding 1 (MUST, copied scrubbing rule) was fixed (no-leak.test.ts).
- **TS6AS09 (builder notes for this step):**
  - The ring-digest cache key and `purgeTenantData(tenantId, env?)` were both walked above. A test for the ring change exists (registry.test.ts), and HS-5 covers it.
  - The loops are listed above.
  - The review had no findings.
- **TS6AS10 review:** no findings.
- **Builder deviations of TS6AS01 to TS6AS10:** every one is recorded in DECISIONS and none is left open.

## Done when

- `pnpm verify` exits 0. I ran it in full in the background: `Test Files 916 passed | 17 skipped (933)`, `Tests 32709 passed | 30 skipped`, `verify: pnpm test ok in 821.2 s`, `verify: ok in 821.4 s`, `exit 0`. After it:
  - `node autobuild/steps/ts6a-checks.mjs cases`: `ts6a-checks cases: ok`, all ten cases mapped.
  - `testtime`: `total 20.2 s of 90 s`, `ts6a-checks testtime: ok`.
  - `nosecret`: `ts6a-checks nosecret: ok`.
- `pnpm kpi:k1 --gate` exits 0. I ran it in the background after verify: `K1: 0 leaks (1513 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`, `exit 0`.
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 52 frozen files match the manifest and are reviewed`, exit 0. No frozen file changed.
- `pnpm test packages/db/test/hosting packages/db/test/registry packages/server/test/isolation/hosting.test.ts packages/server/test/request-path/tenant-moving.test.ts tools/db/databases.test.ts` (with a JSON reporter): exit 0, 194 passed, 0 failed, 0 pending. `testtime` on that report: 17.0 s of 90 s.
- The report lists every open point of the earlier reports with its outcome: see the section above.
- `docs/THREAT_MODEL.md`: 21 lines added, none removed. The new section "Several databases: sealed credentials and the hosting check (track TS6A)" has rows HS-1 to HS-6:
  - HS-1: a stolen platform backup;
  - HS-2: an app role reading another role's credential;
  - HS-3: a stale route after a move;
  - HS-4: a wrong URL in the registry;
  - HS-5: a key lost or leaked;
  - HS-6: a credential in a log.

  Each row gives its control, its residual risk and the tests that prove it.

Deviations:
- The new test file is packages/db/test/registry/hardening.test.ts, inside a track test folder the brief owns. It imports `resealCredentials` from tools/db/databases.mjs, as sealed-path.test.ts imports that module's functions.
- "Malformed at start" is handled at the first sealed lookup, not with a start-up check in apps/* (DECISIONS line). The hosted functions have no start step, and the entry files are not this track's.
- No retry was added for a pool ended before `begin`. The sweep above found no such failure, so I made no speculative change.

Skipped: none (no live account is needed; everything runs on local scratch databases and the `multi` target).

Rule 14 search: none. This is platform-specific hardening (tenant isolation, registry, pools), which rule 14 excludes. Nothing was copied, so no THIRD_PARTY.md row is needed.

UI deferred: none (no screen in this step).

Plan changes needed: none. Notes for later steps:
- TS6AS13 (docs): the credential of an id is dropped on `DATABASE_MISMATCH`, and `probeIsolation` defaults to `tenantDatabaseIds`.
- TS6B: records-split.ts walks only the environment's ids.
- TS6C: queue.ts walks only the environment's ids; the `platform.tenants(database_id)` index belongs here.
