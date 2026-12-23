# TS6BS09 · Every list of databases knows the registry: owner commands, online steps, fleet rules

**Needs TS6A in main and main merged into this branch.** If `packages/db/src/registry.ts` is absent, stop:
write `STATUS: BLOCKED` with that one reason and change nothing (`node autobuild/steps/ts6b-checks.mjs ready`
says it). Names below were read on TS6A's branch before it was merged; where the merged code differs, the
code wins and the difference goes under "Deviations".

## Outcome

Everything that runs as the migrator after a migration and goes through "the tenant databases" reaches the databases of the registry too, not only those the environment names. Track TS6A left this here on purpose (its docs/DECISIONS.md line of TS6AS11 on `records-split.ts`;
its merge of main left `logs-switch.ts` with the environment's list "until TS6B"). The other way round, the staff's fleet rules walk **every** row of `platform.databases`, whatever its state:
one `preparing` or `retired` row, or one without a dispatch URL, silences the critical alert `worker_down` for `main` too, or raises an isolation alert that never clears. That is repaired here as well. `forEachTenant` routes each tenant through `tenantDbFor(…, 'migrator')`, which reaches the registry, but only with the key: `runOnline` builds its environment with `commandEnv`, which drops `DATABASE_SECRET_KEYS` with `--target` and in a plain local run.

## Read

- packages/db/src/migrate-targets.ts (TS6BS07), packages/db/src/registry.ts, packages/db/src/online.ts
- packages/db/src/logs-switch.ts (`databasesOf`, its callers), packages/db/src/records-split.ts (`stepSplitOptions`, `recordStorageStatus`), packages/db/src/dated-parts.ts (`maintainDatedParts`), packages/db/src/storage.ts
- packages/db/online/0250_records_split.ts, 1150_logs_switch.ts; tools/db/parts.mjs, logs.mjs, storage.mjs; packages/db/test/records-split.test.ts lines 815 to 880; the result of `git grep -n "tenantUrls" packages/db/src tools`
- packages/server-admin/src/fleet/alert-rules.ts, isolation.ts, alerts.ts (the call at line 700 only if needed); packages/server-admin/src/lifecycle/parts-tick.ts (`platformDatabaseIds`), archive.ts (its caller), alert-rules.ts (`partsDatabasesOf`); packages/db/src/archive-drop.ts (`finishArchiveRuns`); packages/db/src/queue.ts (`dispatchDatabaseIds`)

## Owns

- packages/db/src/online.ts: the one line of `runOnline` that builds its environment, now `registryEnv(options.target, options.env)` (TS6BS07); packages/db/src/archive-drop.ts: where it chooses its databases and their URLs
- packages/db/src/{migrate-targets,logs-switch,records-split}.ts, packages/db/online/{0250_records_split,1150_logs_switch}.ts, tools/db/{parts,logs,storage}.mjs: only where they choose their list of databases
- packages/server-admin/src/fleet/{alert-rules,isolation}.ts, packages/server-admin/src/lifecycle/{parts-tick,alert-rules}.ts: only their list of databases; packages/server-admin/test/fleet/{alert-rules,isolation}.test.ts (added cases)
- packages/db/test/migrate/owner-lists.slow.test.ts (new), the test files of those commands (added cases); docs/DECISIONS.md (new lines at the end)

## Interfaces

- TS6A's `tenantDatabaseIds({ role: 'migrator', kinds, states })` already lists environment and registry ids. It leaves out, with a log line, a database whose credential is missing. For an online step that is wrong: the step would be marked done and the database never visited. So `migrate-targets.ts` gains
  `migratorDatabaseIds(env?): Promise<string[]>`: the ids of the tenant targets of `migrationTargets(env)` whose state is not `preparing`; a target with a `problem` throws a plain error naming the id. A `disabled` database is no target, so it is left out, but not in silence: one log line `db.owner_step_skipped` names the `disabled` ids. (A step is recorded as done for the whole platform; a database enabled later is not visited again, so the RUNBOOK, TS6BS16, tells what to run then.) Say this difference in its comment; where a skipped database is right, use `tenantDatabaseIds`.
- **Steps and changing commands** (they throw): `stepSplitOptions`, `stepLogsSwitchOptions` and `commandLogsSwitchOptions` stay synchronous with the environment's list, as existing tests call and spread them. The two step files and `pnpm db:logs switch` replace `databases` with `await migratorDatabaseIds(env)` before they start the engine. `pnpm db:parts` walks the tenant
  targets itself: a target with a `problem` is that database's error line, the others are done, exit 1. Track T11F made it finish the archive runs as well: `finishArchiveRuns` takes the ids and URLs of its databases from the same targets, no longer from `loadDbEnv` alone (`retryArchiveRun` only reads the platform database and stays), so an archived month of a registry database is dropped too.
- `online.ts`, `parts.mjs`, `logs.mjs` and `storage.mjs` take their variables from `registryEnv`, never from `commandEnv` alone.
- **Reading commands** (they never throw for a row without a URL): `recordStorageStatus` and `logsSwitchStatus` also show the registry databases that have a URL; one without is shown "not reached" only when a tenant names it, as today. The shared test database holds such rows (packages/server-admin/test/tenants/list.test.ts leaves one, `createTestTenant({ database })` too).
- What a database does once chosen is untouched: same statements, order and saved state. A state saved by a stopped step that knows fewer databases continues, and the added ones start from nothing.
- **Fleet rules**: `databasesOf` (alert-rules.ts) and the default list of `runIsolationCheck` read only rows in state `active` or `draining`. `worker_down` and `jobs_failing` leave out, with one log line per process and id (`fleet: <rule>.no_dispatch_url`), an id outside `dispatchDatabaseIds()`, unless `queueOf` is given (a seam).
  `isolation_defect` without a restriction ignores the last check of an id that is not `active` or `draining` any more, so the alert of a retired database clears. With a restriction or a seam everything is as today. `platformDatabaseIds` of parts-tick.ts (T11F's archive runs use it too) and `partsDatabasesOf` of lifecycle/alert-rules.ts leave out the other states as well. A list the caller gives is never filtered.
- With only the environment's databases, every output line and result is as before.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table", as track T11A did), so
  `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a
  fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

## Tests

`owner-lists.slow.test.ts` with a scratch platform database and one more database known only by its sealed migrator credential: the step file 1150 in both databases, `recordStorageStatus` lists both, `pnpm db:parts` (in process) prints both, a stopped `switchLogs` state without the second database continues, a row without a credential stops a step with its id and does not stop the reading commands, a `preparing` one is left out, a `disabled` one is left out with the log line; the step file 1150 and `pnpm db:parts` with `--target multi` and a sealed row whose key stands in the caller's environment only; an archive run of the registry database is finished. The existing tests of these files pass unchanged.
Fleet (ordinary tests, with the seams of these files): a `preparing` and a `retired` row (ids of the test's own, removed after it) are neither probed nor asked for a queue; an active row without a dispatch URL is left out and `worker_down` still opens for another database; an open isolation alert of a database set to `retired` clears.

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready` prints ok
- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/migrate/owner-lists.slow.test.ts:10 packages/db/test/logs-switch.slow.test.ts packages/db/test/records-split.test.ts packages/db/test/records-revert.test.ts tools/db/logs.test.ts tools/db/storage.test.ts packages/db/test/dated/parts-cli.test.ts packages/server-admin/test/fleet/alert-rules.test.ts packages/server-admin/test/fleet/isolation.test.ts packages/server-admin/test/cron/parts.test.ts packages/server-admin/test/lifecycle/alert-rules.test.ts packages/server-admin/test/lifecycle/archive.test.ts packages/db/test/lifecycle/archive-drop.slow.test.ts` prints ok
- `pnpm db:online --target multi` exits 0
- the report lists every hit of `git grep -n "tenantUrls" packages/db/src tools` with "registry", "environment on purpose" and why, or "changed"
- docs/DECISIONS.md has lines `- TS6BS09: …` for `migratorDatabaseIds` beside `tenantDatabaseIds`, and for the fleet rules repaired here because track TS6C's spec does not hold them

## For the reviewer

Which list can now skip a database in silence, and which can stop an alert or a release for a database that serves nobody?

## Out of scope

The worker, the queue, the feed's expiry and the nightly copies (track TS6C); `tools/isolation/probe.mjs` and `probeIsolation` (TS6A did them); `snapshot.ts` (TS6E). Rule 14: no search.
