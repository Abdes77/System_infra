# TS6AS11 · Harden: the route of a tenant transaction and the credential path

## Outcome

The track's security and reliability pass. One agent reads the whole route of a tenant
transaction and the whole credential path end to end, against design part 30, 5.1, and closes
what the reviews of TS6AS01 to TS6AS10 left open; `docs/THREAT_MODEL.md` gains the track's rows.

1. Read `autobuild/reports/TS6AS01*.md` to `TS6AS10*.md` (builder and review reports): every
   finding marked open, deferred or "later" is either repaired here (with a test) or written in
   the report with the reason it is not a defect.
2. Walk the route, and the pool callers outside it (storage.ts, isolation-probe.ts,
   tools/isolation/probe.mjs, restore.ts `tenantAdminPool`, snapshot.ts as left for TS6E):
   `getTenantDb` → `databaseIdOf` (cache) → `openTenantPool` → `databaseUrl`
   (environment, else `database_endpoint` + `openSecret`) → pool (limit, eviction, 28P01) →
   `inTenantTransaction` (limits, `hosting.enter`, records lock, storage state, the caller's
   function) → the retry → the API answer. At each point, check the five points of 5.1's last
   paragraph: `session_user` in `database_endpoint`; `hosting.enter` cannot act for another
   tenant; the retry cannot loop or run the caller twice; no URL or password reaches a log line,
   an error message or an API answer; the lazy rule of 2.4 holds for every route a stale cache
   can produce (a cached id older than a move, a cached credential older than a rotation, a pool
   evicted mid-transaction).
3. Concurrency and failure: a write racing the flip to `read_only`; a placement racing a state
   change; `reseal` racing a reader; the platform database unreachable while the environment
   still names the tenant database (must still serve); `DATABASE_SECRET_KEYS` malformed at start
   (one clean error naming the variable).
4. Add a test for every behaviour you change and for any of the above that no test covers yet;
   keep each fast (observed waits, short `lock_timeout`, no sleeps; the track's new test files
   have 90 s together). Passwords and keys in tests are built at run time; nosecret accepts in a
   committed URL only the local passwords and placeholders (`<…>`, `${…}`, `***`, `marker…`).
5. `docs/THREAT_MODEL.md`, added lines only: a section "Several databases: sealed credentials and
   the hosting check (track TS6A)" with one row per threat (a stolen platform backup, an app role
   reading another role's credential, a stale route after a move, a wrong URL in the registry, a
   key lost or leaked, a credential in a log), each with its control, the residual risk and the
   test that proves it.

## Notes from the TS6AS09 integration

- The opened-credential cache in packages/db/src/registry.ts is keyed by a SHA-256 digest of
  `DATABASE_SECRET_KEYS` too, so a cached credential survives only within one key ring.
- `purgeTenantData(tenantId, env?)` now takes an optional `env`.
- Loops that still walk only the environment's databases (found in TS6AS09): `probeIsolation`'s
  default list (its one caller passes the registry list), `snapshot.ts`, `records-split.ts` and
  `queue.ts`. Include them in the route walk: for each, either move it to `tenantDatabaseIds` or
  confirm the DECISIONS line that defers it (TS6C/TS6E), and say which in the report.

## Read

- docs/design/part-30.md 2.2 to 2.6, 5.1
- autobuild/reports/TS6AS01*.md to TS6AS10*.md
- packages/db/src/registry.ts, seal.ts, tenant-db.ts, migrate.ts (identity), packages/db/migrations/platform/3000_database_registry.sql, 3002_database_placement.sql, packages/db/migrations/tenant/3001_hosting.sql
- packages/server/src/middleware/rpc.ts (the mapping), tools/db/databases.mjs
- docs/THREAT_MODEL.md (its table format; rows CF-1 to CF-10)

## Owns

- repairs in the product files of the track, each with a test, each named in the report
- new test cases in the track's test files (packages/db/test/hosting, packages/db/test/registry, packages/server/test/isolation/hosting.test.ts)
- docs/THREAT_MODEL.md (added lines only)

## Do not change

- packages/db/test/contract/**, docs/contracts/** (a needed contract change is reported, not made here), packages/db/test/hosting/round-trips.test.ts
- applied migrations (a SQL repair is a new additive migration numbered 3003 to 3009; 3010, 3020, 3030, 3040 belong to TS6B to TS6E)

## Done when

- `pnpm verify` exits 0
- `pnpm kpi:k1 --gate` exits 0 (in the background)
- `node tools/checks/frozen.mjs --reviewed` exits 0 (every changed frozen file has its record line and its review report)
- `pnpm test packages/db/test/hosting packages/db/test/registry packages/server/test/isolation/hosting.test.ts packages/server/test/request-path/tenant-moving.test.ts tools/db/databases.test.ts` passes (the narrowest run; the gate runs `pnpm verify` and then the probes `cases`, `testtime` and `nosecret` on its report)
- the report lists every open point of the earlier reports with its outcome

## Out of scope

New features; TS6B to TS6E; the client's notice (deferred UI).

## Review (independent, Opus at high; owed a Fable second look)

Read the whole route of a tenant transaction and the credential path end to end yourself, with
the five points of 5.1, not only the diff. Run the narrowest tests yourself and say which. A repair that weakens an earlier test, or a threat
row without a test, is a MUST finding; so is a duplicate of existing code.
