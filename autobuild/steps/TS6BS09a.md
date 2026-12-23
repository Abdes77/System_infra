# TS6BS09a · Track T11F's archive runs and parts rules know the registry

**Needs track T11F merged into this branch** (stop A). If `node autobuild/steps/ts6b-checks.mjs ready-t11f` fails, stop: write `STATUS: BLOCKED` with that one reason and change nothing. T11F's names below were read on its branch at b230194b2 (23 December 2026); where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

Track T11F added three lists of databases that know only the environment, or every registry row: the owner's archive runs, the archive tick and the rules `partitions_short` and `default_rows`. They now follow TS6BS09: an archived audit month of a registry database is dropped, and a `preparing`, `disabled` or `retired` row disturbs no rule.

## Read

- packages/db/src/archive-drop.ts (`FinishArchiveRunsOptions`, `finishArchiveRuns`, `finishRun`, `retryArchiveRun`), tools/db/parts.mjs (whole, as merged), packages/db/src/migrate-targets.ts (`migrationTargets`, `migratorDatabaseIds`, `registryEnv`)
- packages/server-admin/src/lifecycle/alert-rules.ts lines 135 to 200 (`partsDatabasesOf`), parts-tick.ts (`platformDatabaseIds`), archive.ts lines 40 to 130; packages/server-admin/src/fleet/databases.ts (`servedDatabaseIds`); packages/db/src/dated-parts.ts (`datedPartsDatabaseIds`)
- packages/db/test/migrate/owner-lists.slow.test.ts (its helpers), packages/db/test/lifecycle/archive-drop.slow.test.ts and packages/server-admin/test/lifecycle/alert-rules.test.ts (how a run and a rule are staged)

## Owns

- packages/db/src/archive-drop.ts and tools/db/parts.mjs: only where they choose their databases and URLs; packages/server-admin/src/lifecycle/{alert-rules,archive,parts-tick}.ts: only their list of databases
- packages/db/test/migrate/owner-lists.slow.test.ts, packages/server-admin/test/lifecycle/{alert-rules,archive}.test.ts, packages/server-admin/test/fleet/registry-rows.slow.test.ts (added cases; no existing case is changed); docs/DECISIONS.md (new lines at the end)

## Interfaces

- `finishArchiveRuns` takes the ids and URLs of its databases from the tenant targets of `migrationTargets(options.env)`, no longer from `loadDbEnv` alone; its option `databaseIds` restricts them as before. A copied run of a database whose target has a `problem` is that run's `error` outcome with a fixed sentence, and the others are finished. `retryArchiveRun` only reads the platform database and stays.
- `pnpm db:parts` hands it the environment of `registryEnv`, reads the targets once for both halves, and keeps its lines and exit codes.
- `partsDatabasesOf` uses the caller's list, else `servedDatabaseIds()`, and **awaits** `datedPartsDatabaseIds()`: track TS6A made that function asynchronous after T11F was written (`new Set(<promise>)` throws). `platformDatabaseIds`, which T11F's `archive.ts` imports from parts-tick.ts, is `servedDatabaseIds`.
- Then look once more: `git grep -n "platform.databases" -- packages tools ':!*/test/*' ':!*/migrations/*'` and `git grep -n "tenantUrls" packages/db/src tools`. A further list that T11F brought gets the same treatment; each hit of T11F's files stands in the report with "registry", "environment on purpose" and why, or "changed".
- With only the environment's databases, every output line and result is as before.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- The shared test database holds rows of other tests in `platform.databases` (`dbflt…`, `rgflt…`: up to 129, `active`, without a credential; autobuild/FINDINGS.md, TS6A-F6). Never assert on a whole list or a count there, and never run a command over every registry database there.

## Tests

`owner-lists.slow.test.ts`: a copied archive run of the registry-only database is finished by `pnpm db:parts` in process; a run of a database whose credential does not open is an error line, the other run is finished, exit 1. `lifecycle/alert-rules.test.ts`: the rules with the default list neither throw nor name a `retired` row. `registry-rows.slow.test.ts`: the archive tick leaves a `preparing` row alone.

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready-t11f` prints ok
- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/migrate/owner-lists.slow.test.ts:11 packages/server-admin/test/fleet/registry-rows.slow.test.ts:5 packages/server-admin/test/lifecycle/alert-rules.test.ts packages/server-admin/test/lifecycle/archive.test.ts packages/server-admin/test/cron/parts.test.ts packages/db/test/lifecycle/archive-drop.slow.test.ts packages/db/test/dated/parts-cli.test.ts` prints ok
- docs/DECISIONS.md has a line `- TS6BS09a: …` that T11F's lists were joined after its merge, and what became of each

## Out of scope

What an archive run does, its states and its files; Neon (TS6BS03 to TS6BS05a). Rule 14: no search.
