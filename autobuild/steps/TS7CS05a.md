# TS7CS05a · Each standby before its primary: `migrationTargets` and `pnpm db:migrate --all`

**Needs TS6A, TS6B and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready all`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing).

The names of TS6B below come from its briefs `TS6BS07` and `TS6BS09` (autobuild/archive/TS6B/steps/), corrected by TS7CS02b; the merged code wins.

## Outcome

One command, `pnpm db:migrate --all`, migrates every database of the platform, each standby before its primary, and brings each pair in step (Q31.32; design 2.4, 2.13). Logical replication copies no structure: a primary migrated before its standby stops the copy. TS7CS05b shows the standbys in `pnpm db:versions` and puts the command into the release.

## Read

- autobuild/steps/TS7C-common.md; tools/standby/migrate.mjs, seeds.mjs (header and `openSeeds`), sync.mjs (`standbySync`), registry.mjs (`commandConfig`)
- packages/db/src/migrate-targets.ts, migrate.ts from `writeDatabaseIdentity` to the end; the result of `git grep -n "migrationTargets\|migratorDatabaseIds" -- packages tools`
- packages/db/test/migrate/all.slow.test.ts lines 1 to 80, packages/db/test/migrate/standby-refusal.test.ts; tools/standby/test/migrate.slow.test.ts lines 1 to 80

## Owns

- packages/db/src/{migrate-targets,migrate}.ts; tools/standby/migrate.mjs; tools/standby/setup.mjs (only the call in `runInit` named below); package.json (the script `db:migrate`)
- tools/db/migrate.mjs, tools/db/migrate.test.ts, packages/db/test/migrate/standby-order.slow.test.ts, packages/db/test/migrate/standby-lost.slow.test.ts (new); other callers of `migrationTargets`, only to leave standbys out; docs/DECISIONS.md (new lines at the end)

## Do not change

- what `pnpm db:migrate` without the new flags does and prints; .github/** and tools/checks/** (TS7CS05b); the frozen test folders; tools/standby/seeds.mjs and sync.mjs (use them)

## Interfaces

- `MigrationTarget` gains `standbyOf?: string`. **A standby target has the `id` of its primary**, because `migrate()` writes and checks `hosting.settings.database_id` and a standby holds its primary's id through the copy; an id of its own would fail on every streaming standby. Labels, `failed` and every map of results are keyed by id and side (`b (standby)`). `assertOneIdPerUrl` runs over both sides as two different databases. No row of `platform.database_versions` is written for a standby.
- `migrationTargets(env, { environmentStandbys }?)` puts a standby right before its primary: a registered one from `platform.database_standbys` (state `copying`, `streaming` or `disabled`) with its `migrator` credential, an environment one from the map the caller passes (`loadStandbyConfig` reads `STANDBY_URLS`; the package parses no such variable). `STANDBY_URLS` set and no map given: a plain error, so no caller leaves them out unseen.
- **A side that is no standby now**: `switched` or `retired` in `platform.database_standbys` counts for environment pairs too (rows `platform` and `main`, TS7CS04), whatever `STANDBY_URLS` says. Such a primary is migrated alone, with the line `<id>: no standby until pnpm standby:init --registry --rebuild`. So a lost region holds back no release once the switch is done. The platform database itself is read by the side rule of TS7CS03.
- **Every other caller of the list leaves standbys out**: online steps, `migratorDatabaseIds`, parts, logs and storage commands, `removeDatabase`. A standby gets those rows by the copy. The report lists each caller.
- `migrate({ all, databaseId, … , standbySteps })`: a pair is one unit of work. Order in a unit: mark the standby, migrate it, delete its own seed rows, migrate the primary; `standbySync` and the end of the seed step for every pair after the primaries. The platform's pair first and alone, then the other units `parallel` at a time.
  A standby that fails or cannot be reached while its row says it is one: its primary is **not** migrated, both are named in `failed`, the other units go on, exit 1. `--database <id>` does the pair of that id. Targets with a standby and no `standbySteps`: refused ("run pnpm db:migrate --all"), so nobody skips the order by starting the file directly.
- `migrate({ databaseId, standbyOnly: true })`: the registered standby of that id alone, in any state but `retired` (TS7CS07 migrates a new one before its first copy). `standby.state.role` there must be `none`, or `standby` without a subscription. An old side may lack migrations made after the switch, which `standby:init` refuses: so `standby:init --registry --rebuild` first runs this on a cleaned old side; init empties its tables afterwards anyway.
- The package may not import `tools/`. So `tools/db/migrate.mjs` is the command (`"db:migrate": "tsx tools/db/migrate.mjs"`): with `--all` or `--database` it passes the steps of tools/standby in; every other call goes to the present command of `migrate.ts` unchanged, `--target` and `--extra` included. `packages/db/src/migrate.ts` exports its command as a function for it; there is no second parser.
- `pnpm db:migrate` **without** `--all` or `--database` keeps TS7A's refusal while `STANDBY_URLS` is set, and refuses with the same sentence, naming `pnpm db:migrate --all`, while a database it would migrate has a registered standby that is not `retired`.
- **The generated-migrations phase** (TS10A: `generated` of `migrate()`, `--generated`, `--no-generated`) makes tables from rows, and a standby gets those rows but not the tables. Its order on a pair is TS7CS05c, the next step. Here nothing gets ahead of it: with `--all` or `--database` the phase runs for the databases without a standby as the merged code does, and is left out for each database that has one, on both sides, with the line `<id>: generated migrations wait, it has a standby`; `--generated` stays refused while a standby is configured or registered, also through tools/db/migrate.mjs. `standby:migrate` keeps main's `generated: 'skip'` and its refusal, with their two tests.
- `pnpm standby:migrate` without the options stays as it is. `standby:migrate --registry` is `pnpm db:migrate --all`; `--region <r>` the pairs of that region only. The interim `standby:migrate --all` of TS6BS08 (see TS7CS05b) is the same call from now on; its refusal "the registry holds databases without a standby" goes with its seam `registryIdsFn`: a database without a standby is migrated alone. Its other tests stay.

## Tests

`standby-order.slow.test.ts` on two private clusters, A with platform, `main` and `b`, B with their standbys (environment pairs `platform` and `main`, registry pair `b`): the order of the first statement of a new migration file (`--extra`) on each database, read from the servers' own logs (`log_statement = ddl`, `log_line_prefix` with a time in milliseconds and the database) and not from our lines; a second run applies nothing; a file that seeds rows leaves the pairs streaming and equal (`tableDigests`);
`hosting.settings` says `b` on both sides and `platform.database_versions` has no row for a standby; `--database b`; the refusals of the plain command by variable and by registry row; `migrationTargets` with `STANDBY_URLS` and no map; `migratorDatabaseIds` without standbys; a pending generated table of a tenant in `b` is made on neither side and `b` still streams, one in a database without a standby is made.
`standby-lost.slow.test.ts`: the standby of `b` stopped: `b` is not migrated, `main` is, exit 1; after a switch, the old cluster stopped and the rows of `platform`, `main` and `b` `switched`: every primary is migrated, exit 0, with the old variables and with the new, and no wait over 10 seconds; the old side back, lacking two migrations: cleaned, then `standby:init --registry --rebuild` streams. `tools/db/migrate.test.ts` (ordinary): which call goes where, options passed on, no secret printed.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/migrate/standby-order.slow.test.ts:10 packages/db/test/migrate/standby-lost.slow.test.ts:4 tools/db/migrate.test.ts:6 packages/db/test/migrate/migrate.test.ts packages/db/test/migrate/standby-refusal.test.ts packages/db/test/migrate/all.slow.test.ts packages/db/test/migrate/owner-lists.slow.test.ts tools/standby/test/migrate.test.ts tools/standby/test/migrate.slow.test.ts tools/standby/test/migrate-seeds.slow.test.ts` prints ok
- `pnpm db:migrate && pnpm db:migrate --all && pnpm db:migrate --all` exits 0
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`, and lists every caller of `migrationTargets`
- docs/DECISIONS.md has lines `- TS7CS05a: ...` for: the pair as one unit, a standby target with its primary's id, the command file in tools, the refusal by registry row, a `switched` side left out until its rebuild, environment pairs included, the generated phase left out for a pair until TS7CS05c

## Out of scope

`pnpm db:versions`, CI (TS7CS05b), generated migrations on a pair (TS7CS05c), making a standby (TS7CS07), online steps. Rule 14: no search.
