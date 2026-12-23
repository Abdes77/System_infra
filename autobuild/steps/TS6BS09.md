# TS6BS09 · Owner commands, online steps and archive runs reach the registry's databases

**Where this step stands.** Tracks TS6A and T11F are merged into this branch, and TS6BS01, 02, 06 and 07 are built; files, names and signatures below were read in this checkout at 702481b8f (23 December 2026). Where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

Everything that runs as the migrator after a migration and goes through "the tenant databases" reaches the databases of the registry too, not only those the environment names. Track TS6A left this here on purpose (docs/DECISIONS.md, the lines `- TS6AS11: records-split.ts keeps walking …` and `- TS6A merge of main (6befe96f): logs-switch.ts and tools/db/parts.mjs keep …`).
Since T11F is merged there is a gap that grows: its hourly tick copies the old audit months of every database with an admin credential into retained files, registry databases included, while `pnpm db:parts` drops only those of the environment. A copied month of a registry database would stay for ever; this step closes that.
`forEachTenant` routes each tenant through `tenantDbFor(…, 'migrator')`, which reaches the registry, but only with the key: `runOnline` builds its environment with `commandEnv`, which drops `DATABASE_SECRET_KEYS` with `--target` and in a plain local run. (The staff server's lists are TS6BS09a.)

## Read

- packages/db/src/migrate-targets.ts (whole), packages/db/src/registry.ts lines 230 to 280, packages/db/src/online.ts (`runOnline`); autobuild/reports/TS6BS07.md, "For the later steps"
- packages/db/src/logs-switch.ts lines 645 to 800 (`databasesOf`, `stepLogsSwitchOptions`, `commandLogsSwitchOptions`, `logsSwitchStatus`), packages/db/src/records-split.ts lines 860 to 950 (`stepSplitOptions`, `recordStorageStatus`)
- packages/db/src/archive-drop.ts (`FinishArchiveRunsOptions`, `ArchiveRunOutcome`, `finishArchiveRuns`, `retryArchiveRun`); tools/db/parts.mjs (whole), logs.mjs, storage.mjs; packages/db/online/0250_records_split.ts, 1150_logs_switch.ts
- packages/db/test/migrate/databases.ts (helpers); packages/db/test/records-split.test.ts lines 815 to 880; packages/db/test/lifecycle/archive-drop.slow.test.ts (how a run is staged); the result of `git grep -n "tenantUrls" packages/db/src tools`

## Owns

- packages/db/src/online.ts: the one line of `runOnline` that builds its environment, now `registryEnv(options.target, options.env)` (TS6BS07)
- packages/db/src/{migrate-targets,logs-switch,records-split,archive-drop}.ts, packages/db/online/{0250_records_split,1150_logs_switch}.ts, tools/db/{parts,logs,storage}.mjs: only where they choose their list of databases and its URLs (and the comment of `databasesOf` that says "comes with track TS6B")
- packages/db/test/migrate/owner-lists.slow.test.ts (new); the test files of those commands (added cases); docs/DECISIONS.md (new lines at the end)

## Interfaces

- TS6A's `tenantDatabaseIds({ role: 'migrator', kinds, states })` already lists environment and registry ids. It leaves out, with a log line, a database whose credential is missing. For an online step that is wrong: the step would be marked done and the database never visited. So `migrate-targets.ts` gains
  `migratorDatabaseIds(env?): Promise<string[]>`: the ids of the tenant targets of `migrationTargets(env)` whose state is not `preparing`; a target with a `problem` throws a plain error naming the id. A `disabled` database is no target, so it is left out, but not in silence: one log line `db.owner_step_skipped` names the `disabled` ids. (A step is recorded as done for the whole platform; a database enabled later
  is not visited again, so the RUNBOOK, TS6BS16, tells what to run then.) Say this difference in its comment; where a skipped database is right, use `tenantDatabaseIds`.
- **Steps and changing commands** (they throw): `stepSplitOptions`, `stepLogsSwitchOptions` and `commandLogsSwitchOptions` stay synchronous with the environment's list, as existing tests call and spread them. The two step files and `pnpm db:logs switch` replace `databases` with `await migratorDatabaseIds(env)` before they start the engine. `pnpm db:parts` walks the tenant
  targets of `migrationTargets` itself (never a `preparing` one): a target with a `problem` is that database's error line, the others are done, exit 1.
- **Archive runs**: `finishArchiveRuns` takes the ids and URLs of its databases from the tenant targets of `migrationTargets(options.env)`, no longer from `loadDbEnv` alone; its option `databaseIds` restricts them as before. A copied run of a database whose target has a `problem` is that run's `error` outcome with a fixed sentence, and the others are finished. `retryArchiveRun` only reads the platform database and stays.
  `pnpm db:parts` hands it the environment of `registryEnv` and keeps its lines and exit codes.
- `online.ts`, `parts.mjs`, `logs.mjs` and `storage.mjs` take their variables from `registryEnv`, never from `commandEnv` alone.
- **Reading commands** (they never throw for a row without a URL): `recordStorageStatus` and `logsSwitchStatus` also show the registry databases that have a URL; one without is shown "not reached" only when a tenant names it, as today.
- What a database does once chosen is untouched: same statements, order and saved state. A state saved by a stopped step that knows fewer databases continues, and the added ones start from nothing.
- With only the environment's databases, every output line and result is as before.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- No test of this step calls `migrate()` on a shared test database (`erp_test`, the databases of `split`) or runs the dated parts there: migrate.test.ts and extra.test.ts already collide on `erp_test` now and then (autobuild/FINDINGS.md, TS6B-F2). packages/db/test/migrate/databases.ts (TS6BS07) makes, registers and drops databases of your own.
- `createScratch(prefix)` of packages/db/test/registry/scratch.ts gives a file a platform database of its own that is also its tenant database `main`; `envFor(name)` gives its variables, `dropScratch(name)` drops it. It accepts only prefixes `erp_ts6a_<letters>_`: take one of your own (such as `erp_ts6a_ownerlists_`) and do not change the helper.
- The shared test database holds rows of other tests in `platform.databases` (`dbflt…`, `rgflt…`: up to 129, `active`, without a credential; autobuild/FINDINGS.md, TS6A-F6). Never assert on a whole list or a count there, and never run a command over every registry database there.
- A case with `--target multi` writes into `erp_multi_platform`, which the commands of the gate read as well. Its ids are `ts6b_<unix seconds>_<hex>`; the file deletes their rows (`database_versions`, `database_credentials`, `databases`) in `afterAll`, and when it starts those of that form older than an hour, so a killed run holds nothing back. Several files have such a case and each has a key ring of its own, so another file's row would not open: such a case holds the advisory lock `ts6b:multi` (`withAdvisoryLock` of migrate.ts, on a connection to `erp_multi_platform`) from before its first row until its rows are gone; it waits for the lock in a `beforeAll` hook, so no case waits and no case gets more time for it.

## Tests

`owner-lists.slow.test.ts` with a scratch platform database and one more database known only by its sealed migrator credential: the step file 1150 in both databases, `recordStorageStatus` lists both, `pnpm db:parts` (in process) prints both, a stopped `switchLogs` state without the second database continues, a row without a credential stops a step with its id and does not stop the reading commands,
a `preparing` one is left out, a `disabled` one is left out with the log line; the step file 1150 and `pnpm db:parts` with `--target multi` and a sealed row whose key stands in the caller's environment only; a copied archive run of the registry-only database is dropped by `pnpm db:parts` (the case that closes the gap: it fails without the change); a run of a database whose credential does not open is an
error line, the other run is finished, exit 1. The existing tests of these files pass unchanged.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/migrate/owner-lists.slow.test.ts:11 packages/db/test/logs-switch.slow.test.ts packages/db/test/records-split.test.ts packages/db/test/records-revert.test.ts packages/db/test/lifecycle/archive-drop.slow.test.ts tools/db/logs.test.ts tools/db/storage.test.ts packages/db/test/dated/parts-cli.test.ts packages/db/test/migrate/online.test.ts` prints ok
- `pnpm db:online --target multi` exits 0
- the report lists every hit of `git grep -n "tenantUrls" packages/db/src tools` with "registry", "environment on purpose" and why, or "changed"
- docs/DECISIONS.md has lines `- TS6BS09: …` for `migratorDatabaseIds` beside `tenantDatabaseIds`, and for the archive runs of registry databases

## For the reviewer

Which list can now skip a database in silence? Can a month be dropped on a database other than the one whose rows were copied?

## Out of scope

The staff server's lists (TS6BS09a); the worker, the queue, the feed's expiry and the nightly copies (track TS6C); `tools/isolation/probe.mjs`, `probeIsolation` and `datedPartsDatabaseIds` (TS6A did them); deleting the rows other tests leave (TS6A-F6). Rule 14: no search.
