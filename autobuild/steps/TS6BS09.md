# TS6BS09 · Every list of databases knows the registry: owner commands, online steps, fleet rules

**Where this step stands.** Track TS6A is merged into this branch (`node autobuild/steps/ts6b-checks.mjs ready` prints ok); its files, names and signatures below were read in this checkout on 23 December 2026.
Tracks T11F (Neon's stand-in, archive runs) and TS7A (the standby) are not merged: read nothing of them and build nothing that needs them. Where the code differs from this brief all the same, the code wins and the difference goes under "Deviations".

## Outcome

Everything that runs as the migrator after a migration and goes through "the tenant databases" reaches the databases of the registry too, not only those the environment names. Track TS6A left this here on purpose (docs/DECISIONS.md, the lines `- TS6AS11: records-split.ts keeps walking …` and `- TS6A merge of main (6befe96f): logs-switch.ts and tools/db/parts.mjs keep …`).
The other way round, the staff's fleet rules walk **every** row of `platform.databases`, whatever its state: one `preparing` or `retired` row, or one without a dispatch URL, silences the critical alert `worker_down` for `main` too (`queueOf` throws), or raises an isolation alert that never clears. That is repaired here as well.
`forEachTenant` routes each tenant through `tenantDbFor(…, 'migrator')`, which reaches the registry, but only with the key: `runOnline` builds its environment with `commandEnv`, which drops `DATABASE_SECRET_KEYS` with `--target` and in a plain local run.

## Read

- packages/db/src/migrate-targets.ts (TS6BS07), packages/db/src/registry.ts lines 230 to 280, packages/db/src/online.ts (`runOnline`)
- packages/db/src/logs-switch.ts lines 645 to 800 (`databasesOf`, `stepLogsSwitchOptions`, `commandLogsSwitchOptions`, `logsSwitchStatus`), packages/db/src/records-split.ts lines 860 to 950 (`stepSplitOptions`, `recordStorageStatus`)
- packages/db/online/0250_records_split.ts, 1150_logs_switch.ts; tools/db/parts.mjs, logs.mjs, storage.mjs; packages/db/test/records-split.test.ts lines 815 to 880; the result of `git grep -n "tenantUrls" packages/db/src tools`
- packages/server-admin/src/fleet/alert-rules.ts lines 60 to 270, isolation.ts lines 55 to 160; packages/server-admin/src/lifecycle/parts-tick.ts; packages/db/src/queue.ts lines 600 to 616 (`dispatchDatabaseIds`); packages/server-admin/test/staff-roles/scratch.ts (`createScratchPlatform`)

## Owns

- packages/db/src/online.ts: the one line of `runOnline` that builds its environment, now `registryEnv(options.target, options.env)` (TS6BS07)
- packages/db/src/{migrate-targets,logs-switch,records-split}.ts, packages/db/online/{0250_records_split,1150_logs_switch}.ts, tools/db/{parts,logs,storage}.mjs: only where they choose their list of databases (and the comment of `databasesOf` that says "comes with track TS6B")
- packages/server-admin/src/fleet/databases.ts (new), packages/server-admin/src/fleet/{alert-rules,isolation}.ts, packages/server-admin/src/lifecycle/parts-tick.ts: only their list of databases
- packages/db/test/migrate/owner-lists.slow.test.ts, packages/server-admin/test/fleet/databases.test.ts, packages/server-admin/test/fleet/registry-rows.slow.test.ts (new); the test files of the commands and rules (added cases); docs/DECISIONS.md (new lines at the end)

## Interfaces

- TS6A's `tenantDatabaseIds({ role: 'migrator', kinds, states })` already lists environment and registry ids. It leaves out, with a log line, a database whose credential is missing. For an online step that is wrong: the step would be marked done and the database never visited. So `migrate-targets.ts` gains
  `migratorDatabaseIds(env?): Promise<string[]>`: the ids of the tenant targets of `migrationTargets(env)` whose state is not `preparing`; a target with a `problem` throws a plain error naming the id. A `disabled` database is no target, so it is left out, but not in silence: one log line `db.owner_step_skipped` names the `disabled` ids. (A step is recorded as done for the whole platform; a database enabled later
  is not visited again, so the RUNBOOK, TS6BS16, tells what to run then.) Say this difference in its comment; where a skipped database is right, use `tenantDatabaseIds`.
- **Steps and changing commands** (they throw): `stepSplitOptions`, `stepLogsSwitchOptions` and `commandLogsSwitchOptions` stay synchronous with the environment's list, as existing tests call and spread them. The two step files and `pnpm db:logs switch` replace `databases` with `await migratorDatabaseIds(env)` before they start the engine. `pnpm db:parts` walks the tenant
  targets of `migrationTargets` itself (never a `preparing` one): a target with a `problem` is that database's error line, the others are done, exit 1.
- `online.ts`, `parts.mjs`, `logs.mjs` and `storage.mjs` take their variables from `registryEnv`, never from `commandEnv` alone.
- **Reading commands** (they never throw for a row without a URL): `recordStorageStatus` and `logsSwitchStatus` also show the registry databases that have a URL; one without is shown "not reached" only when a tenant names it, as today.
- What a database does once chosen is untouched: same statements, order and saved state. A state saved by a stopped step that knows fewer databases continues, and the added ones start from nothing.
- **Fleet rules**: one list for all of them, `servedDatabaseIds(db = authDb('admin')): Promise<string[]>` in `packages/server-admin/src/fleet/databases.ts`: the ids of `platform.databases` in state `active` or `draining`, by id. `databasesOf` (alert-rules.ts), the default list of `runIsolationCheck` and `platformDatabaseIds` (parts-tick.ts) call it; none keeps a query of its own (track T11F's rules join in TS6BS09a).
  `worker_down` and `jobs_failing` leave out, with one log line per process and id (`fleet: <rule>.no_dispatch_url`), an id outside `dispatchDatabaseIds()`, unless `queueOf` is given (a seam).
  `isolation_defect` without a restriction ignores the last check of an id that is not served any more, so the alert of a retired database clears. With a restriction or a seam everything is as today. A list the caller gives is never filtered.
- With only the environment's databases, every output line and result is as before.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- `createScratch(prefix)` of packages/db/test/registry/scratch.ts gives a file a platform database of its own that is also its tenant database `main`; `envFor(name)` gives its variables, `dropScratch(name)` drops it. It accepts only prefixes `erp_ts6a_<letters>_`: take one of your own (such as `erp_ts6a_ownerlists_`) and do not change the helper.
- The shared test database holds rows of other tests in `platform.databases` (`dbflt…`, `rgflt…`: up to 129, `active`, without a credential; autobuild/FINDINGS.md, TS6A-F6). Never assert on a whole list or a count there, and never run a command over every registry database there.
- A case with `--target multi` writes into `erp_multi_platform`, which the commands of the gate read as well. Its ids are `ts6b_<unix seconds>_<hex>`; the file deletes their rows (`database_versions`, `database_credentials`, `databases`) in `afterAll`, and when it starts those of that form older than an hour, so a killed run holds nothing back. Several files have such a case and each has a key ring of its own, so another file's row would not open: such a case holds the advisory lock `ts6b:multi` (`withAdvisoryLock` of migrate.ts, on a connection to `erp_multi_platform`) from before its first row until its rows are gone; it waits for the lock in a `beforeAll` hook, so no case waits and no case gets more time for it.

## Tests

`owner-lists.slow.test.ts` with a scratch platform database and one more database known only by its sealed migrator credential: the step file 1150 in both databases, `recordStorageStatus` lists both, `pnpm db:parts` (in process) prints both, a stopped `switchLogs` state without the second database continues, a row without a credential stops a step with its id and does not stop the reading commands,
a `preparing` one is left out, a `disabled` one is left out with the log line; the step file 1150 and `pnpm db:parts` with `--target multi` and a sealed row whose key stands in the caller's environment only. The existing tests of these files pass unchanged.
`databases.test.ts` (ordinary, shared database, rows of the file's own, removed after it): `servedDatabaseIds` holds the file's `active` and `draining` ids and none of its `preparing`, `disabled` and `retired` ones; a rule given a list uses it as it is.
`registry-rows.slow.test.ts`: the whole rules without a restriction, on a platform database of the file's own (`createScratchPlatform`, its variables set with `vi.stubEnv` before the first query), because on the shared one they would open and clear other files' alerts: a `preparing` and a `retired` row are neither probed nor asked for a queue; an `active` row without a dispatch URL is left out with
its log line and `worker_down` still opens for `main`; an open isolation alert of a database set to `retired` clears; the hourly look at the parts skips both rows.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/migrate/owner-lists.slow.test.ts:9 packages/server-admin/test/fleet/databases.test.ts:2 packages/server-admin/test/fleet/registry-rows.slow.test.ts:4 packages/db/test/logs-switch.slow.test.ts packages/db/test/records-split.test.ts packages/db/test/records-revert.test.ts tools/db/logs.test.ts tools/db/storage.test.ts packages/db/test/dated/parts-cli.test.ts packages/db/test/migrate/online.test.ts packages/server-admin/test/fleet/alert-rules.test.ts packages/server-admin/test/fleet/isolation.test.ts packages/server-admin/test/cron/parts.test.ts` prints ok
- `pnpm db:online --target multi` exits 0
- the report lists every hit of `git grep -n "tenantUrls" packages/db/src tools` with "registry", "environment on purpose" and why, or "changed"
- docs/DECISIONS.md has lines `- TS6BS09: …` for `migratorDatabaseIds` beside `tenantDatabaseIds`, and for the fleet rules repaired here because track TS6C's spec does not hold them

## For the reviewer

Which list can now skip a database in silence, and which can stop an alert or a release for a database that serves nobody?

## Out of scope

Track T11F's archive runs and parts rules (TS6BS09a); the worker, the queue, the feed's expiry and the nightly copies (track TS6C); `tools/isolation/probe.mjs`, `probeIsolation` and `datedPartsDatabaseIds` (TS6A did them); `snapshot.ts` (TS6E); deleting the rows other tests leave (TS6A-F6). Rule 14: no search.
