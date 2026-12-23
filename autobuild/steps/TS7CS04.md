# TS7CS04 · Every standby command over the registry: `--registry` and `--region`

**Needs TS6A and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready early`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing). Track TS6B is not here yet: import nothing of it (`registry-write.ts`, `migrate-targets.ts`, `versions.ts`, `create.ts`, `hosts/`), and change none of the files it is moving or rewriting: `tools/db/databases.mjs`, `packages/db/src/migrate.ts`, `.github/**`, `tools/checks/ci-workflow.mjs`. The names below were read on 23 December 2026 in the finished code of TS6A (1d8fa6c3a) and TS7A (3e2d258fb).

## Outcome

`pnpm standby:check`, `standby:init`, `standby:status`, `standby:watch`, `standby:resume` and `standby:cleanup` take `--registry` (every pair) and `--region <serving region>` (that region's pairs; it means `--registry` too), and what they learn stands in `platform.database_standbys` (Q31.31). Without the two options each command does exactly what it does today.
`standby:switch` gets them in TS7CS09b, `standby:migrate` in TS7CS05a.

## Read

- autobuild/steps/TS7C-common.md; tools/standby/registry.mjs (TS7CS03)
- tools/standby/roles.mjs (`runCheck`), setup.mjs (`standbyInit`, `runInit`, `parseInitArgs`, `selectPairs`), status.mjs (`parseStandbyArgs`, `runStatus`, `STATES`), watch.mjs (whole), cleanup.mjs (whole), switch.mjs (`cleanupDecision`, `cleanOldPrimary`, `dropOldSlot`), secrets.mjs
- tools/standby/test/status.test.ts, cleanup.test.ts, watch.slow.test.ts lines 1 to 80 (how the commands are run in tests)

## Owns

- packages/db/src/standby-registry.ts (`recordStandbyStatus(sql, rows)`: the watcher's one statement); tools/standby/{roles,setup,status,watch,cleanup,registry}.mjs; tools/standby/test/support.ts (the fixture below); tools/standby/switch.mjs only to export `dropOldSlot` or split what the retirement shares; tools/standby/Dockerfile (comment)
- tools/standby/test/registry-commands.test.ts, tools/standby/test/registry-commands.slow.test.ts (new); docs/DECISIONS.md (new lines at the end)

## Interfaces

- Fixture of the slow test: the registry database `b` is migrated on both clusters with an environment that names it (`MIGRATOR_TENANT_DATABASE_URL_B`), so that it holds its own id; then the variable goes, and only its row and its sealed credentials (`addDatabase`, `setCredential` of tools/db/databases.mjs) lead to it. Put this into tools/standby/test/support.ts for TS7CS09b.
- One helper in `registry.mjs`, `commandConfig(env, { registry, region, disaster })`: `loadStandbyConfig(env)` without the options, else `loadRegistryConfig`. Every command calls it, and from then on prints through **the configuration's** `clean`, not `standbyCleaner(env)`: an opened registry URL is unknown to the environment's cleaner. `--region` takes `^[a-z][a-z0-9-]{1,15}$`; a region without a pair is refused naming the regions that have one. `--names` selects among the pairs as today.
- **`standby:status --registry`** also prints one line `<id>: no standby` for each `unprotected` database and then exits 1 (`--json`: `unprotected`).
- **`standby:init --registry`**: afterwards the row says `streaming`, `lag_seconds` 0, `checked_at` now, `error` null. An environment pair has no row yet: init makes it, `host` `local` for a loopback address, else `postgres`, `region` `environment`.
- **`standby:watch --registry`** writes the row of each pair at each check, as `erp_migrator` on the side of the platform database `registry.mjs` read, one statement for all pairs. Mapping of TS7A's state: `streaming`, `copying`, `disabled` as they are; `broken` is `disabled` with `error` `broken`; `unreachable` keeps the state, sets `lag_seconds` null and `error` `unreachable`; `streaming` over the lag limit keeps `streaming`. The error text is the clean reason, at most 500 characters.
  It never changes a row that says `switched`, `preparing` or `retired`; `standby:init --rebuild` takes `switched` back to `streaming`. A failed write is one line `standby.record_failed` and never stops the watch or the heartbeat.
  The list of pairs is read again before each hourly sync, so a new database is watched without a restart; when that fails the known list stays, with a line `standby.registry_failed`. The heartbeat is sent only when every pair streams within the limit **and** nothing is `unprotected`.
- **`standby:cleanup --registry --old-primary <name>`**: after the swap of TS7CS09b the registry's own credentials reach the *new* primary, so for a registered pair whose row says `switched` (loaded with `purpose: 'rebuild'`) the two sides change places: the database to clean is the one the standby credentials reach (its slot through the standby's `replicator`), the other side is the registry's. `cleanupDecision` still decides from the databases themselves and refuses the wrong way round.
- **`standby:cleanup --registry --retire <name> --confirm <name>`** (new: the state `retired` of design 3.2 had no command): for a registered pair whose standby is given up or lost. On the primary: drops the slot `erp_standby_<name>` (a slot nobody reads keeps every write-ahead file until the disk is full) and the publication, sets `standby.state.role` to `none`; then deletes the pair's rows of `platform.standby_credentials` and sets the row to `retired`; `provider_ref` stays, so the operator can remove the database at its host. The standby itself need not answer.
  Refused for an environment pair, without the right `--confirm`, and while the row says `switched` (that "standby" is the old primary: clean it up first). Repeat-safe.
- **`standby:check --registry`** also proves the sealed `client` and `admin` of each standby by a login, exported as `checkStandbyLogins(pair)` for TS7CS07 and TS7CS09b. A standby is closed to both roles, but PostgreSQL checks the password first: FATAL `42501` means the password, host and database are right, `28P01`, `3D000` or no answer means they are not. On a side that is open the login itself, and `hosting.settings.database_id` is the pair's id. A wrong one is an item like a missing role. `disaster` checks nothing here.
- `standby:resume`: the two options, nothing else new.

## Tests

`registry-commands.test.ts` (ordinary, no database): option parsing of each command, `--region` alone, unknown region, the mapping table (pure function), the watch with injected `statusFn`, `beatFn`, clock and writer: the row writes, a failing write, the list read again, the heartbeat withheld for an unprotected database; every printed line free of a marker password that stands only in registry credentials.
`registry-commands.slow.test.ts` (clusters A and B, pairs `main` of the environment holding the platform, and `b` of the registry): `check`, `init`, `status`, `watch --once` over both, the rows written; `resume` of a disabled copy; an unprotected third row; `check` with a wrong `client` password in the standby's table; `cleanup --old-primary b` with the row `switched` and both credentials changed over by hand in the fixture (the old side is cleaned, the new one untouched) and refused the wrong way round; `retire`: slot and publication gone, credentials gone, `status` then says `no standby`, a second run; the commands without the options behave as before with a registry present.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests tools/standby/test/registry-commands.test.ts:14 tools/standby/test/registry-commands.slow.test.ts:11 tools/standby/test/status.test.ts tools/standby/test/cleanup.test.ts tools/standby/test/watch.slow.test.ts tools/standby/test/setup.slow.test.ts` prints ok
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`
- docs/DECISIONS.md has lines `- TS7CS04: ...` for: the mapping of the states, the rows of environment pairs, the heartbeat and an unprotected database, `--retire`, a login proves a closed standby's credential, the watcher needing `DATABASE_SECRET_KEYS` with `--registry`

## Out of scope

The switch (TS7CS09b), migrations (TS7CS05a), making a standby (TS7CS07), documents (TS7CS14).
