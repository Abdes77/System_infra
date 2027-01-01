STATUS: DONE

Verify: exit 0 in 2893 s

The local target `regions` reaches `na1` through its sealed credential, as production does. The role check was already one after the merge. No client path of a deployed process reaches another region, so item 3 needed no repair. The seven `deploy-*` fixtures are the reviewed ci.yml outside job `deploy`. Four lines in `docs/DECISIONS.md`.

## Items: what the merge had brought, what this step did

1. **The target `regions`.** The merge had TS7B's detour (the URL of `na1` as the migrator in a variable). `prepareTarget` (tools/db/regions-target.mjs) now migrates the platform and `main`, stores the row and three credentials (`sealRegionDatabase`), migrates `na1` by `migrate({ databaseId: 'na1' })` with the local key, reads `result.failed`, runs the phase of the generated tables, then activates `na1` (`activateRegionDatabase`) and opens `na`. `registerRegionDatabase` calls the two halves, so `two-regions.ts` is unchanged. A failure of `na1` alone rejects with `DbEnvError` and opens nothing; a missing database has the same sentence for all three.
2. **One role check.** The merge had it right; nothing changed. The SQL (`CHECK`) and `reasonOver` stand once, in packages/db/src/role-check.ts. role-safety.ts has one loop over URLs (`check`), used by `checkClient`, `assertSafeDbRole` and `assertSafeDbRoleAt`, the last without a limit; it re-exports `unsafeReason` and `unsafeRoleReason`, and its imports are all used. The connection has `types: JSON_TYPES`. Other files that read `rolbypassrls` (hosts/roles.ts, isolation-probe.ts, tools/backup, tools/finder, tools/standby/roles.mjs) ask other questions.
3. **The connections.** Read as listed under "Connections"; no path breaks the rule, nothing was repaired.
4. **The lists.** The merge had them apart, and none calls one of another group. Added: the comment at `servedDatabaseIds`. Track TS6C: `git ls-tree origin/main autobuild/archive/TS6C` prints nothing and GitHub answers 404 for that folder on `main` (25 December 2026), so nothing was joined.
5. **The CI fixtures.** The merge had the old job `migrate` and the old database image in all seven. Each now differs from the reviewed copy in job `deploy` only. No `expect.txt` changed.
6. **The isolation suite.** K1 has 0 leaks and K2 is 100 %; no repair was needed. Both took longer than their limit, see below.

## Connections

The 27 files the brief's search finds, tests aside. "Every region" means that the code can reach a database of any region. "Guarded" means `guardRegion` / `assertServedRegion` of tenant-db.ts, which refuses `client` a database of another region before a pool is opened.

- packages/db/src/archive-drop.ts: `partExists`, `finishRun`, `finishArchiveRuns`, `unreachedArchiveRuns`, `retryArchiveRun`; migrator; owner command (`pnpm db:parts`). Every region: owner code, over `ownerTargets`.
- packages/db/src/change-feed.ts: `readFeedHeads`, `expireFeed`; client; client API and worker. Own region only: `openTenantPool` is guarded, and the expiry walks `localDatabaseIds`.
- packages/db/src/create.ts: `readStored`, `refuseUsedServer`, `makeRoles`, the platform connection of a run, `databasesInUse`, `requireSameAtHost`, `requireUnused`, `lookBeforeDrop`; migrator, and the owner of the server; owner command (`pnpm db:create`). Every region: owner code. `readStored` opens the stored credentials of every role, the client's too, but connects with none of them. Stage `safe` logs in as `client` and `admin` through `requireSafeRoles` (registry-write.ts), looks at the role and reads no tenant: allowed.
- packages/db/src/dated-parts.ts: `maintainDatedParts`, migrator, owner commands; `datedPartsStatus`, admin, staff server. Every region: owner and staff code.
- packages/db/src/generated/apply.ts: `applyDatabase`, `applyGeneratedMigrations`; migrator; owner command (`pnpm db:migrate`, the hourly workflow). Every region: owner code, over `ownerTargets`.
- packages/db/src/generated/replay.ts: `tenantDatabaseUrl`, `replayGeneratedMigrations`; migrator; no caller in the product or the tools today, tests only. Every region the given environment or URL names: owner code. It is exported from the package entry, but needs a migrator URL, which no app process has.
- packages/db/src/hosts/local.ts: `connectTo` (an option object); local superuser; owner command. This machine's server only; refused in production.
- packages/db/src/hosts/postgres.ts: `create` of `postgresHost` (an option object); the owner whose URL the operator gives; owner command (`pnpm db:create`). Every region: owner code, before the database holds a tenant.
- packages/db/src/isolation-probe.ts: `probeIsolation`; admin by default; staff server (the hourly isolation check) and `tools/isolation/probe.mjs`. Every region as admin: staff code. Asked as `client` it is guarded, because it opens by `openTenantPool`.
- packages/db/src/logs-switch.ts: `readFlag`, `switchLogs`, `listLogsTenants`; migrator; owner command (`pnpm db:logs`, online step 1150). Every region: owner code.
- packages/db/src/migrate-targets.ts: `readTargets` (platform connection, `migrator` credentials); migrator; owner commands. Every region: owner code. It opens credentials, not the tenant databases.
- packages/db/src/migrate.ts: `connect` (the wrapper), `migrateDatabase`, `recordVersion`; migrator; owner commands. Every region: owner code.
- packages/db/src/online.ts: `runOnline`; migrator; owner command (`pnpm db:online`). Its own connection is to the platform; the steps reach the tenants of every region by `tenantDbFor(id, 'migrator')`: owner code.
- packages/db/src/platform-api.ts: `poolOf`; the role asked for (client, admin, migrator; never dispatch); every process. The platform database, which all regions share; no tenant database.
- packages/db/src/purge.ts: `purgeOrder`, `purgeTenantBatch`; admin; staff server and worker (the deletion of a tenant). Every region: staff code.
- packages/db/src/queue.ts: `openQueue` (`new PgBoss`); dispatch, from the environment's `DISPATCH_…` URLs only; client and staff processes. It has no guard of its own, so its callers decide: the client worker, the client drain and the readiness facts take their ids from `localDispatchIds` as `client`, own region only; the staff worker, the staff drain and the staff procedures take every one: staff code. `databaseIds` of `drainOnce` and `startWorker` passes over the region; only the staff API's test seam sets it.
- packages/db/src/registry-write.ts: `migratorUrl`, `requireMigrated`, migrator; `requireSafeRoles`, the stored `client` and `admin` credentials; `openCredential`; owner commands (`pnpm db:databases`, `pnpm db:create`, the target `regions`). Every region: owner code. The login as `client` looks at the role and reads no tenant: allowed.
- packages/db/src/registry.ts: `databaseUrl`; client, admin, migrator; every process. It answers a URL and opens no database. For `client` its callers are `sealedPool` (guarded before and after) and `checkClient` (ids of `localDatabaseIds`).
- packages/db/src/role-check.ts: `unsafeReason`; client or admin; start-up and health of every app process, the check of a reporting copy, owner commands. It looks at the login role and reads no tenant. In a client process its URLs are those of the region served (`checkClient`) or of a copy behind `guardRegion` (reporting.ts).
- packages/db/src/role-safety.ts: `checkClient` (`databaseUrl`), `assertSafeDbRole`, `assertSafeDbRoleAt`; client, admin; app processes, and owner commands for the last. As `client`: own region only. Two exceptions look at the role alone, over URLs of the process's own environment: with an unfit `APP_REGION` all of them, because nothing tells whose they are, and in the control plane one whose region is unknown while the list cannot be read.
- packages/db/src/snapshot-fake.ts: `asSuperuser` (an option object); local superuser; the staff server's fake restore source. Loopback servers only; refused in production.
- packages/db/src/snapshot.ts: `poolFor`; admin, read only; staff server (restore of a tenant, the lifecycle's branches). Every region its environment names: staff code.
- packages/db/src/storage.ts: `recordStorageDefault`, `setRecordStorageDefault`; migrator; owner command (`pnpm db:storage`) and tests. Every region: owner code.
- packages/db/src/tenant-db.ts: `newPool`, `tenantPool`, `openTenantPool`, `sealedPool`, `reportingPool`, `reportingStatement`, `copyRouteOf`, `onDatabase`, `tenantAdminPool`, `purgeTenantData`; client, admin, migrator; every process. The guard itself. As `client` own region only, but inside `withCrossRegion('provision', …)`, which packages/server/src/provision.ts alone enters; `tenantAdminPool` (restore.ts) and `purgeTenantData` are admin, staff code. The reporting pools ask the guard before the variable of the copy is read.
- packages/db/src/testing.ts: `withConn`, `withTempObjects`, `scratchQueue`, `poolProbe`; any role; tests only. `withConn` opens the environment's URL without the guard, so it can reach every database of a test's environment. No server entry imports it: only the two `testing.ts` files of packages/server and packages/jobs do.
- packages/db/src/versions.ts: `recordedFiles`; migrator, read only; owner command (`pnpm db:versions`). Every region: owner code.
- packages/server/src/advertising/transport/managers.ts: `openCredential` is a function of its own that opens the sealed token of an advertising manager. No database.

Looked for beyond the search: a pool handed on (`tenantStatement`, `restore.ts`, `maintainDatedPartsOn`, `dropArchivedPartOn`, `ensureDatabaseRoles`: each gets a pool or connection opened in a file above); an option object (hosts/local.ts, hosts/postgres.ts, snapshot-fake.ts, queue.ts); a child process (packages/script-sandbox/src/local.ts starts with an empty environment). Not searched: `tools/**`, which holds owner commands and tests.

## Done when

- `node autobuild/steps/ts6b-checks.mjs join TS6BS13a`: `ok, na1 is migrated through its credential, each fixture is broken in one place, every opener is listed`.
- `pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target multi --all`: exit 0 (`db:setup ok: 6 roles, 13 databases`, `migrate: ok, 0 file(s) applied` twice). `ts6b-checks.mjs frozen`: `ok, every frozen contract file is reviewed`.
- The two test lists of autobuild/plan.json by `ts6b-checks.mjs tests <files>`, slow files included: `ok, 833 test(s) of 46 file(s) passed, none skipped` (96 s) and `ok, 509 test(s) of 46 file(s) passed, none skipped` (137 s). No assertion was changed.
- `node tools/checks/ci-workflow.mjs`: exit 0. `node tools/checks/region-sweeps.mjs`: `ok: 799 files`. `pnpm check:selftest`: `ok: 234 fixtures of 42 checks`.
- `pnpm kpi:k1 --gate`: exit 0, 3873 cases, 0 failed, 0 leaks, 355 s; the limit in tools/accept/suites.json is 240 s: missed on time, complete run passed.
- `pnpm kpi:k2 --gate`: exit 0, 23830 of 23830 cases, 100 %, 104 s; the limit is 100 s: missed on time, complete run passed.
- `pnpm verify`: exit 0 in 2893 s, one full run (2407 test files and 97502 tests passed; 35 files and 64 tests were skipped; I did not look at which, and the slow files of this step ran in the lists above).

Tests added to tools/db/test/regions-target.slow.test.ts (three cases; the six from before pass unchanged, and `command()` may now remove a variable):

- `--all` with the key takes `na1`, `versions --gate` shows `main` and `na1` as `ok`, and without the key the run names `na1` and exits 1;
- a run that fails at `na1` alone (another database's id, then no database) says why and opens nothing, and the next run makes it good. It fails when `result.failed` is ignored, and when the phase runs inside the first `migrate`; both were tried;
- a missing platform or `main` has the same sentence.

Rule 14: nothing here is generic, so no search was made.

Deviations:

- **The phase of the generated tables runs once, after the files of `na1`.** The brief's order has `migrate({ env: vars, log })` first, which ends with that phase and has no key. From the second run on it logged `generated na1 failed: database_not_reached`, and a pending table of a tenant in `na1` would never have been made, which the old detour did. So the first call has `generated: 'skip'`, and `migrate({ env: <with the key>, generated: 'only', log })` follows the migration of `na1`. The order is otherwise the brief's.
- The sentence of a missing `na1` is recognised by the code `(3D000)` at the end of its entry in `result.failed`, because `migrate` hands on no error object.

For the trunk: nothing found in TS7B's design.

Skipped: none.

Plan changes needed: none. I searched the briefs of TS6BS13b and later for the files, functions and fixtures this step touched, and none of what they say about them has become wrong; TS6BS16 can take the order of the target from item 1 and the first deviation.
