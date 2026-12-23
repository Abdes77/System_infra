# TS6BS07 · Platform 3010, the ordered targets and `pnpm db:migrate --all`

**Needs TS6A in main and main merged into this branch.** If `packages/db/src/registry.ts` is absent, stop:
write `STATUS: BLOCKED` with that one reason and change nothing (`node autobuild/steps/ts6b-checks.mjs ready`
says it). Names below were read on TS6A's branch before it was merged; where the merged code differs, the
code wins and the difference goes under "Deviations".

## Outcome

One function decides which databases are migrated and in what order, `pnpm db:migrate --all` migrates every one of them, four at a time, and records what each has.
Plain `pnpm db:migrate` does exactly what it does today (requirements Q30.20, Q30.21, Q30.22; design 2.9, 3.3).

## Read

- packages/db/src/migrate.ts (whole), packages/db/src/registry.ts (`databaseUrl`, `environmentUrl`), packages/db/src/registry-write.ts, packages/db/src/env.ts, packages/db/src/url-scrub.ts
- packages/db/migrations/platform/3000_database_registry.sql; packages/db/test/registry/scratch.ts; packages/db/test/migrate/identity.test.ts, support.ts
- docs/HOWTO.md "Add a migration" and "Write a test that runs beside the whole suite"; packages/db/src/schema/platform.ts (the table definitions beside `databases`)

## Owns

- packages/db/migrations/platform/3010_database_versions.sql, packages/db/src/migrate-targets.ts, packages/db/test/migrate/targets.slow.test.ts, packages/db/test/migrate/all.slow.test.ts (new)
- packages/db/src/migrate.ts, packages/db/src/schema/platform.ts, packages/db/test/write-path/exports.test.ts (own line), docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/db/test/migrate/{migrate,identity,env,extra,multi}.test.ts (today's behaviour), packages/db/test/contract/**, any applied migration

## Interfaces

The migration, additive, exactly:

```sql
create table platform.database_versions (
  database_id text primary key references platform.databases (id),
  applied int not null,
  latest text not null,
  files_sha256 text not null,
  migrated_at timestamptz not null default now()
);
```

`erp_admin` reads it through its default table privileges; it gets no write: `revoke insert, update, delete, truncate on platform.database_versions from erp_admin` in the same file.
Written by the migrator only.

`migrate-targets.ts`: `migrationTargets(env?): Promise<MigrationTarget[]>`,
`MigrationTarget = { id: string; kind: 'platform' | DatabaseKind; state: DatabaseState | null; url: string | null; registered: boolean; problem?: 'no_credential' | 'credential_not_opened' }`.
Order: the platform database (`id: 'platform'`), the tenant databases of `loadDbEnv('migrator', env)` in its order, then every registry row of kind `shared`, `dedicated` or `restore` in state
`preparing`, `active` or `draining` that the environment does not name, by id, with the migrator's URL (`databaseUrl(id, 'migrator', env)`). The rows are read from `platform.databases` on a migrator
connection, not through the 60-second list cache. A platform database without the columns of 3000 has no registry rows. A `preparing` row without a migrator credential is not a
database yet: left out, with one log line `db.migrate_skipped` naming the ids. Any other row without a URL stays in the list with `url: null` and its `problem`. Nothing else in the code decides the order; the header says that
part 31's standby adds its databases here.

**Keys come from the caller's environment.** `commandEnv` answers only a target's URLs with `--target`, and also in a plain local run, so `DATABASE_SECRET_KEYS` would be lost and no sealed credential would open.
`registryEnv(target: string | undefined, env: Env = process.env): Env`, exported from `migrate-targets.ts`, is `commandEnv(target, env)` with the caller's `DATABASE_SECRET_KEYS`, `NEON_API_KEY` and `NEON_API_URL` added when they are set (the last two for `hostFor`, TS6BS10); the new flags and every command of this track (TS6BS08 to TS6BS11) use it.

`migrate.ts`: options `all`, `databaseId`, `parallel` (default 4, 1 to 16) and the flags `--all`, `--database <id>`, `--parallel <n>` (each as `--flag value` or `--flag=value`; `--parallel` only with `--all`; `--all` with `--database` is refused). They are read by one exported function, `migrateFlagsFromArgs(argv): { all?: true; databaseId?: string; parallel?: number }`
  (a flag that is not given gives no key), because `pnpm standby:migrate` (track TS7A) reads them too in TS6BS08. Where TS7A is merged, `pnpm db:migrate` refuses first while `STANDBY_URLS` is set (`standbyRefusal`), also with the new flags: leave that as it is.
- `--all`: the platform database first; if it fails, the run stops. Then `migrationTargets`, `assertDirectUrl` and `assertOneIdPerUrl` over all of them, then the tenant databases, `parallel` at a time, one database never twice at once (a URL
  shared with the platform is one database, as today). A failed database does not stop the others; at the end the command names every failed id with its reason and exits 1. `url: null` is such a failure.
- `--database <id>`: that tenant database only (environment or registry, any state but `retired`; unknown: a plain error).
- With `--all` and `--database`, after each registered tenant database, its row of `platform.database_versions` is upserted: count of its applied files of kind `tenant`, the last name, and
  `filesDigest(rows)`: SHA-256 (hex) over the sorted `<name>:<checksum>` lines joined with a newline (exported; TS6BS13 compares it). An unregistered id gets no row; a plain run writes none (its behaviour is exactly today's).
- `MigrateResult` keeps its fields and gains `failed: { databaseId: string; message: string }[]`. Lines say `<id>` where two databases can have one name. Without the new flags no log line changes.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table", as track T11A did), so
  `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a
  fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- A missing or malformed `DATABASE_SECRET_KEYS` matters only when a sealed credential must be opened: with no such row `--all` works without it.

## Tests

On platform databases of the file's own (`createScratch`), registry rows and sealed credentials made with `registry-write.ts` and a key generated in the test, tenant databases `erp_ts6b_<unix seconds>_<hex>` dropped in `afterAll`.
`targets.slow.test.ts`: the order; `registryEnv` with a target, without URLs and with URLs; environment wins; each state and kind in or out; skipped `preparing`; both problems; no registry columns. `all.slow.test.ts` (KDB3, first half; it takes the place of `all.test.ts` in autobuild/SPEC.md, so that `pnpm verify` does not migrate 12 databases): 12 empty databases registered on host `local`, `--all` with the real tenant files
(about 1 to 3 s each) leaves each with every file, its own id and a right versions row; at most 4 at once (count the running ones); a second run applies nothing; one database that fails (a wrong password) leaves the other 11 done, is named, and exit code 1; `--database`; the flag refusals; nothing printed or thrown holds a URL or a password.

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready` prints ok
- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/migrate/targets.slow.test.ts:8 packages/db/test/migrate/all.slow.test.ts:7 packages/db/test/migrate/migrate.test.ts packages/db/test/migrate/identity.test.ts packages/db/test/migrate/env.test.ts packages/db/test/migrate/extra.test.ts packages/db/test/migrate/multi.test.ts` prints ok
- `pnpm db:migrate` twice, then `pnpm db:migrate --target multi --all`, each exit 0
- `K4_STEP=TS6BS07 pnpm kpi:k4 --gate` exits 0 (about 5 minutes; the gate runs it too)
- docs/DECISIONS.md has lines `- TS6BS07: …` for the skipped `preparing` row the stop on a failed platform database, KDB3 in a slow test file, and what `registryEnv` carries

## Out of scope

Comparing versions and CI (TS6BS08), online steps (TS6BS09). Rule 14: a pool of four needs no package.
