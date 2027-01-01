# TS6BS09a · The staff server's lists of databases: fleet rules, archive tick, exports

**Where this step stands.** `main` (b97228fce, with TS6A, TS7A, TS10A and T12G) and track T11F are merged into this branch, and TS6BS01, 02, 06, 07 and 08 are built; files, names and signatures below were checked in this checkout at a909c34c5 (23 December 2026). Where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

Two faults of the staff server (package server-admin) with databases that only the registry knows are gone.
1. The fleet rules and the archive tick walk **every** row of `platform.databases`, whatever its state: one `preparing` or `retired` row, or one without a dispatch URL, silences the critical alert `worker_down` for `main` too (`queueOf` throws), or raises an isolation alert that never clears.
2. **An export never branches or reads a project that is not its database's.** With `NEON_API_KEY` set, `exportProjectIdFor` falls back to `NEON_PROJECT_ID`, the platform's project, for a database without a `NEON_PROJECT_ID_<ID>` of its own. For a database that only the registry knows the export would branch the platform's project, and `snapshotTenantDb`, which knows the environment's URLs only, then throws `snapshot_no_database`; for one the environment names at another project it would ask the wrong
   project for the tenant's rows. Such an export reads the live database, as T11F does for every database without a branch; `getTenantDb` reaches a registry database through its sealed credential and passes the hosting check.

## Read

- packages/server-admin/src/fleet/alert-rules.ts lines 60 to 270, isolation.ts lines 55 to 160; packages/db/src/queue.ts lines 636 to 655 (`dispatchDatabaseIds`)
- packages/server-admin/src/lifecycle/parts-tick.ts, alert-rules.ts lines 135 to 200 (`partsDatabasesOf`), archive.ts lines 78 to 145
- packages/server-admin/src/lifecycle/branch.ts lines 1 to 110 and 150 to 220; packages/server-admin/src/restore/neon.ts lines 605 to 630 (`neonProjectIdFromEnv`); packages/db/src/snapshot.ts lines 120 to 150 and 250 to 285; packages/db/src/dated-parts.ts (`datedPartsDatabaseIds`); packages/server-admin/test/lifecycle/branch.test.ts lines 60 to 135 and 435 to 470
- packages/server-admin/test/tenant-access/logged.test.ts, the source guard (`ENTRIES` for `lifecycle/branch.ts` and `lifecycle/archive.ts`)
- packages/server-admin/test/staff-roles/scratch.ts (`createScratchPlatform`); packages/server-admin/test/fleet/isolation-seam.ts

## Owns

- packages/server-admin/src/fleet/databases.ts (new), packages/server-admin/src/fleet/{alert-rules,isolation}.ts, packages/server-admin/src/lifecycle/{alert-rules,archive,parts-tick}.ts: only their list of databases
- packages/server-admin/src/lifecycle/branch.ts: only the choice of the source and its comments; `.env.example`: the comment of `NEON_PROJECT_ID` ("an export falls back to this one" no longer holds)
- packages/server-admin/test/fleet/databases.test.ts, packages/server-admin/test/fleet/registry-rows.slow.test.ts (new); packages/server-admin/test/fleet/{alert-rules,isolation}.test.ts and packages/server-admin/test/lifecycle/{alert-rules,archive,branch}.test.ts (added cases, and the one changed expectation below); packages/server-admin/test/tenant-access/logged.test.ts (only the text of an entry whose line changed); docs/DECISIONS.md (new lines at the end)

## Interfaces

- **One list**: `servedDatabaseIds(db = authDb('admin')): Promise<string[]>` in `packages/server-admin/src/fleet/databases.ts`: the ids of `platform.databases` in state `active` or `draining`, by id. `databasesOf` (fleet/alert-rules.ts), the default list of `runIsolationCheck`, `partsDatabasesOf` (lifecycle/alert-rules.ts) and `platformDatabaseIds` (parts-tick.ts) call it; none keeps a query of its own.
  `platformDatabaseIds` stays exported under its name: archive.ts imports it for the archive runs. `partsDatabasesOf` and `configuredOf` already await `datedPartsDatabaseIds()`; leave that.
  `worker_down` and `jobs_failing` leave out, with one log line per process and id (`fleet: <rule>.no_dispatch_url`), an id outside `dispatchDatabaseIds()`, unless `queueOf` is given (a seam).
  `isolation_defect` without a restriction ignores the last check of an id that is not served any more, so the alert of a retired database clears. With a restriction or a seam everything is as today. A list the caller gives is never filtered.
- **The export's project** is that of `neonProjectIdFromEnv` and nothing else: `NEON_PROJECT_ID` for the platform and `main`, `NEON_PROJECT_ID_<ID>` for any other id. The fallback goes. An operator whose second environment database lives in the platform's project names that project in its own variable; the comment in `.env.example` says so.
- **The export's source** is a branch only when that project is known **and** the environment names the database's admin connection, because `snapshotTenantDb` can reach no other; otherwise `live`. The environment's ids are `datedPartsDatabaseIds({ env, registry: false })` (no database is opened). One function decides, and `open` of the source uses it; `exportSourceFor(databaseId, env)` keeps its name and what it answers for `main`.
- One expectation of branch.test.ts changes, because the behaviour does: `exportSourceFor('b', { NEON_API_KEY, NEON_PROJECT_ID })` is `live`. No other existing assertion changes; docs/DECISIONS.md says why.
- **Track T12G's rule**: a staff request that opens a tenant database first writes a row in that tenant's log. `tenants.export` does so before it creates the operation, so this step adds no row. The guard of logged.test.ts names each line of branch.ts and archive.ts that opens a tenant by its exact text: keep those lines, comments too, as they are; where one has to change, change the entry's text with it, never its verdict. `fleet/databases.ts` names no opener.
- With only the environment's databases and `main` as the one with a project, every result is as before. A list the caller gives is never filtered.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- No test of this step calls `migrate()` on a shared test database (`erp_test`, the databases of `split`) or runs the dated parts there: migrate.test.ts and extra.test.ts already collide on `erp_test` now and then (autobuild/FINDINGS.md, TS6B-F2). packages/db/test/migrate/databases.ts (TS6BS07) makes, registers and drops databases of your own.
- The shared test database holds rows of other tests in `platform.databases` (`dbflt…`, `rgflt…`: up to 129, `active`, without a credential; autobuild/FINDINGS.md, TS6A-F6). Never assert on a whole list or a count there, and never run a command over every registry database there.

## Tests

`databases.test.ts` (ordinary, shared database, rows of the file's own, removed after it): `servedDatabaseIds` holds the file's `active` and `draining` ids and none of its `preparing`, `disabled` and `retired` ones; a rule given a list uses it as it is.
`registry-rows.slow.test.ts`: the whole rules without a restriction, on a platform database of the file's own (`createScratchPlatform`, its variables set with `vi.stubEnv` before the first query), because on the shared one they would open and clear other files' alerts: a `preparing` and a `retired` row are neither probed nor asked for a queue; an `active` row without a dispatch URL is left out with
its log line and `worker_down` still opens for `main`; an open isolation alert of a database set to `retired` clears; the hourly look at the parts, `partitions_short` and the archive tick skip both rows.
The same file, against T11F's stand-in with the calls it records: an export of a tenant on a database that only the registry knows (its own id set, its `admin` credential sealed, as packages/db/test/registry/sealed-path.test.ts stages one) reads live, makes no call to Neon and holds that database's rows, with `NEON_PROJECT_ID` set, and also with a `NEON_PROJECT_ID_<ID>` of its own set.
`branch.test.ts` (ordinary): an environment database without a project of its own reads live; with one, the export asks that project for its rows and the platform's project for the platform only; `main` as before.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/server-admin/test/fleet/databases.test.ts:2 packages/server-admin/test/fleet/registry-rows.slow.test.ts:7 packages/server-admin/test/lifecycle/branch.test.ts:9 packages/server-admin/test/lifecycle/alert-rules.test.ts packages/server-admin/test/lifecycle/archive.test.ts packages/server-admin/test/lifecycle/stack.slow.test.ts packages/server-admin/test/fleet/alert-rules.test.ts packages/server-admin/test/fleet/isolation.test.ts packages/server-admin/test/cron/parts.test.ts packages/server-admin/test/tenant-access/logged.test.ts packages/server/test/isolation/lifecycle.test.ts` prints ok
- the report lists every hit of `git grep -n "platform.databases" -- packages/server-admin/src` with "served", "every state on purpose" and why, or "changed"
- docs/DECISIONS.md has lines `- TS6BS09a: …` for the one list (repaired here because track TS6C's spec does not hold the fleet rules), for the export without a fallback (deviates from T11FS08), and for what stays with TS6E

## For the reviewer

Can one row stop an alert, or keep one open, for a database that serves nobody? Is there any path left on which an export asks a Neon project for the rows of a database that is not there?

## Out of scope

**For track TS6E**: branches of a registry database's own project (its `provider_ref`), snapshot reads through a sealed credential, a check of the database's own id inside a snapshot (a wrong `NEON_PROJECT_ID_<ID>` is not noticed today), and what happens to an export when its tenant moves (TS6D). The owner's commands (TS6BS09), the generated tables (TS6BS09b); a tenant restore, which already refuses a database without a project of its own. Rule 14: no search.
