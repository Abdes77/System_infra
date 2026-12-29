# TS6CS04 · The copy tools: one source of databases, and how old a copy is

Built on `main` without TS6A.

## Outcome

`backup:run`, `backup:verify` and `backup:restore` each parse `BACKUP_DATABASES` and build their list of
secrets themselves. They now take both from one place, so TS6CS12 can add the form `registry` once instead of
three times; and the tools can say which database has no recent copy. No command behaves differently after
this step.

1. `tools/backup/databases.mjs`: `parseDatabases` moves here (still exported from `run.mjs`, tests import it
   there); `backupSecrets(env)`, synchronous, never throws: the texts of `BACKUP_DATABASES` no output may hold, also
   when the list is malformed, so each command builds its cleaner before anything is parsed, as today; and
   `backupSources(env, { optional? }): Promise<{ databases, secrets }>`: `databases` is a list of `{ name, url }`, or
   `{ name, error }` for a database whose address could not be found; `secrets` are further texts learned on the way. It
   rejects like `parseDatabases` for a malformed list and for an unset variable; with `optional` (only `backup:restore`,
   which accepts that today) an unset one gives `[]`. The three commands use it. An entry with
   `error` counts as that database failed: the others are still copied or restored, the exit code is 1 and no
   heartbeat is requested. `backup:restore` cannot compare its target with such a source: it says so by name. The
   list form never makes one.
2. `tools/backup/fresh.mjs`: `staleCopies({ store, names, now, maxAgeMs = 26 h }): Promise<{ name, takenAt }[]>`:
   the names without a complete copy (dump **and** sidecar) whose `takenAt` in the sidecar is younger than
   `maxAgeMs`; `takenAt` is the newest complete one, null when there is none. It reads sidecars only and
   uses `latestCopy` of `store.mjs` where that fits. TS6CS12 gives it its command.

## Read

- autobuild/steps/TS6C-common.md (all of it)
- tools/backup/run.mjs, tools/backup/verify.mjs, tools/backup/restore.mjs lines 1 to 110 and 440 to 510
- tools/backup/store.mjs: the header, `latestCopy`, `sidecarKey`
- tools/backup/test/heartbeat.test.ts, tools/backup/test/support.ts, tools/backup/cli.test.ts

## Owns

- tools/backup/databases.mjs, tools/backup/fresh.mjs (new), tools/backup/{run,verify,restore}.mjs
- tools/backup/test/databases.test.ts, tools/backup/test/fresh.test.ts (new)

## Do not change

- every existing test under tools/backup/** (they pass as they are), tools/backup/{store,s3,live,pg,args}.mjs, tools/backup/aws/**, package.json, .env.example

## Tags

- `sources-list:` the list form gives the names, addresses and secrets it gave before
- `sources-malformed:` a malformed list with a password in it: refused, and no output holds any part of it
- `sources-unset:` unset: `run` and `verify` refuse, `restore --name` goes on
- `sources-one-place:` `parseDatabases` is called in `databases.mjs` only (read the three files as text)
- `sources-one-fails:` with a source that answers one `{ name, error }`: the other database is copied, exit 1, no heartbeat
- `fresh-young:` 25 h 59 min old is fresh · `fresh-old:` 26 h 1 min is named with its time
- `fresh-none:` no copy at all is named with null · `fresh-half:` a dump without its sidecar does not count

Tests inject the clock and use the `file` store.

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS04` passes (all of tools/backup)
- `git diff --stat -- tools/backup/test tools/backup/cli.test.ts` shows no changed existing test
- the report has the lines of the common file, `Verify: exit 0` among them

## Out of scope

- The form `registry`, the option `--registry`, any new variable (TS6CS12).

## For the reviewer

- Every text that reaches `log` still passes a cleaner that knows all secrets, also when the list itself is malformed.
