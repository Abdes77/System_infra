# TS6CS12 · Nightly copies of every database of the registry (needs TS6A in main)

## Outcome

With `BACKUP_DATABASES=registry` the nightly job copies the platform database and every tenant database there
is, without a list somebody must remember to extend; `pnpm backup:verify --registry` says which one has no copy, every day.

1. `backupSources` (TS6CS04) understands `BACKUP_DATABASES=registry`. It needs `BACKUP_PLATFORM_URL` (role
   `erp_backup`; missing: a clear error, exit 1) and reads there, in one statement, `platform.databases` of kind `shared` or
   `dedicated` in state `active` or `draining`, joined with the `backup` row of `platform.database_credentials`. It reads the
   tables, not `database_endpoint`: `erp_backup` is made by hand and holds `pg_read_all_data` by need, no `EXECUTE`.
   Sources: `platform` (the platform URL), then each database by id. The copy's name is the id with `_` as `-` (names in
   the store allow no `_`, ids no `-`); an id that gives `platform` is an error of that entry.
   Address of a database: `BACKUP_DATABASE_URL_<ID>`, else the sealed credential opened with `DATABASE_SECRET_KEYS`
   (`openSecret`, `credentialAad(id, 'backup')`), else `{ name, error }`: that database fails, the others are copied, exit 1, no heartbeat.
   **Loading `seal.ts`** (settled by trying it): plain `node` cannot (`contract.ts` uses parameter properties), so load it only in registry
   mode with `tsImport` of `tsx/esm/api`, as packages/db/src/online.ts does. The commands stay plain `node`; package.json does not change.
2. `pnpm backup:verify --registry`: `staleCopies` for `platform` and every registry database, whatever `BACKUP_DATABASES` holds;
   exit 1 naming each without a copy younger than 26 hours and the time of its newest; ask `staleCopies` for one name at a time, since it rejects when a
   sidecar is no JSON: that database is named as one whose copy cannot be read, the others are still judged, exit 1. It restores nothing and needs
   neither a scratch database nor a database's credential. All fresh: it requests `BACKUP_HEARTBEAT_URL`, as the nightly run does
   (it can pass only when that run succeeded). The usage line becomes `usage: pnpm backup:verify [--log] [--registry]`. Without the option
   the monthly restore check works for both forms.
3. `pnpm backup:restore` with `registry` set still refuses a target that is a source. When the platform cannot be read (the
   very case a restore is for) it needs `--name`, says that sources could not be checked, checks the platform URL only, and goes on.
4. `tools/backup/aws/backup.yml`, additive; nothing is deployed, and with the new parameters empty (their default) the stack is the same as
   before: optional parameters `PlatformSecretArn` (`BACKUP_PLATFORM_URL`) and `DatabaseKeysSecretArn` (`DATABASE_SECRET_KEYS`), a `Conditions:` block, the two
   secrets and the execution role's right to read them only under their condition (`Fn::If` with `AWS::NoValue`), and a schedule
   `erp-backup-fresh-daily` (`pnpm backup:verify --registry`, at noon UTC) that exists only when `PlatformSecretArn` is set. Long forms only.
5. `.env.example`: new lines for `BACKUP_PLATFORM_URL`, `BACKUP_DATABASE_URL_<ID>` (a comment) and the word `registry`. The list form needs no new variable.

## Read

- autobuild/steps/TS6C-common.md (all of it); autobuild/SPEC.md Q30.44
- tools/backup/{databases,fresh,verify}.mjs; tools/backup/run.mjs from `runBackup` on; tools/backup/restore.mjs lines 1 to 110 and 440 to 510; tools/backup/test/support.ts
- tools/backup/aws/backup.yml: its header, `Parameters`, `ExecutionRole`, `ContainerDefinitions`, `MonthlyVerifySchedule`; tools/backup/test/aws-files.test.ts lines 95 to 125
- exports of packages/db/src/seal.ts and url-scrub.ts; packages/db/src/online.ts lines 45 to 60; `setCredential` in tools/db/databases.mjs
- the backup lines of .env.example and package.json; docs/RUNBOOK.md lines 725 to 735

## Owns

- tools/backup/{databases,run,verify,restore}.mjs, tools/backup/aws/backup.yml, tools/backup/test/registry.test.ts (new), .env.example (new lines)
- tools/backup/test/aws-files.test.ts: the number of schedules (2 becomes 3, since one more exists) and added cases; nothing else in it

## Do not change

- every other existing test under tools/backup/**, tools/backup/{store,s3,live,pg}.mjs, tools/backup/Dockerfile, package.json, packages/**

## Tests

The `file` store and scratch databases of the file's own (support.ts); the registry is a scratch platform database copied from
the template (`createFromScratchTemplate`), never `b` of target `multi`. Never create a role `erp_backup`: roles are shared by the whole server.

## Tags

- `registry-copies:` platform and two tenant databases get their dump and sidecar, one address from a variable, one sealed
- `registry-kinds:` restore, preparing, disabled and retired databases are not copied
- `registry-env-wins:` · `registry-one-fails:` no credential for one: the others are copied, exit 1, no heartbeat, the name in the output
- `registry-verify:` all fresh: 0 and the heartbeat; one 27 h old, one never copied and one with a broken sidecar: 1, all three named, no heartbeat
- `registry-missing-url:` a clear message that names the variable · `registry-list-form:` works without any new variable, and loads no TypeScript
- `registry-restore-down:` a restore by name works while the platform is unreachable
- `registry-template:` every new secret, right and schedule stands under a condition that is false when its parameter is empty
- `registry-no-leak:` no address, password, sealed value or key in any output of these cases

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS12` passes (all of tools/backup)
- `node tools/backup/verify.mjs --nonsense` exits 2 with the usage line, which names `--registry`
- the report has the lines of the common file, `Verify: exit 0` among them

## Out of scope

- Switching the hosted job over or deploying the template (owner lines, TS6CS15). Copying several databases at once.

## For the reviewer

- This tool holds an address that reads everything. Look for any path that prints or throws one, also from pg_dump and the driver.
- Can a database be left out silently? Every row that is not copied must be a named failure or outside the kinds and states above.
