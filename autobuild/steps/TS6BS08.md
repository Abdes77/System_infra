# TS6BS08 · `pnpm db:versions`, its gate, and the release that waits for it

**Needs TS6A in main and main merged into this branch.** If `packages/db/src/registry.ts` is absent, stop:
write `STATUS: BLOCKED` with that one reason and change nothing (`node autobuild/steps/ts6b-checks.mjs ready`
says it). Names below were read on TS6A's branch before it was merged; where the merged code differs, the
code wins and the difference goes under "Deviations".

## Outcome

`pnpm db:versions` tells for every migration target whether it has exactly the files of this build, and `--gate` fails while one is behind, changed or unreachable, so a release can wait for the last database (Q30.23; design 2.9). CI uses it: the job `migrate` runs `pnpm db:migrate --all`, then `pnpm db:versions --gate`; job `deploy` already needs `migrate` (Q30.24).

## Read

- packages/db/src/migrate-targets.ts and packages/db/src/migrate.ts (TS6BS07: `migrationTargets`, `readMigrationFiles`, `connect`), packages/db/test/migrate/all.slow.test.ts (its helpers)
- .github/workflows/ci.yml (job `migrate`, about lines 105 to 150); tools/checks/ci-workflow.mjs (whole); one folder of tools/checks/fixtures/ci-workflow (its workflow is in the hidden folder `.github/`, its `expect.txt`)
- tools/db/databases.mjs (the shape of a command: `main(argv, io, env)`, one line on an error, scrubbing), tools/db/databases.test.ts lines 1 to 60

## Owns

- packages/db/src/versions.ts, tools/db/versions.mjs, packages/db/test/migrate/versions.slow.test.ts (new); packages/db/test/migrate/all.slow.test.ts (the second half of KDB3)
- .github/workflows/ci.yml: job `migrate` and the comment above it; tools/checks/ci-workflow.mjs; tools/checks/fixtures/ci-workflow/**
- package.json: the script `"db:versions": "tsx tools/db/versions.mjs"`; packages/db/test/write-path/exports.test.ts (own line); docs/DECISIONS.md (new lines at the end)

## Interfaces

`databaseVersions(env?, opts?: { migrationsDir?: string }): Promise<DatabaseVersion[]>` in the order of `migrationTargets`, four at a time, each
`{ id, kind, state, status: 'ok' | 'behind' | 'changed' | 'ahead' | 'unreachable', missing: string[], unknown: string[] }`. It reads the target's own `meta.schema_migrations` (the platform database: files of kind `platform`; a
tenant database: kind `tenant`), never `platform.database_versions`, and writes nothing. Per database, the first that holds:
`unreachable` (no URL, no connection within 10 s, a refused login), `changed` (a file of the build has another checksum; its name in `missing`), `behind` (a file of the build is missing, a database never migrated included), `ahead` (it has a file the build does not know; name in `unknown`), `ok`.
`unknown` is filled whatever the status. A build older than its databases is reported, not refused: a rollback must stay possible.

`tools/db/versions.mjs`: `pnpm db:versions [--gate] [--json] [--target <t>]`. One line per database (`<id> kind=<kind> state=<state> status=<status>`, then the missing and unknown names, at most ten and the count), or with `--json` the array alone on standard output.
Exit 0; with `--gate` 1 when any is `behind`, `changed` or `unreachable`, naming the ids on standard error; `ahead` prints a warning and passes. A bad option exits 1 with one line. The variables come from `registryEnv` (TS6BS07).

CI:
- In job `migrate`: `DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}` in its `env`; the step "Migrate the hosted database" runs `pnpm db:migrate --all`; a step after it, "Every database has this build's migrations", runs `pnpm db:versions --gate`; both under
  `if: steps.gate.outputs.run == 'true'`. The gate step, `needs`, `if`, `outputs` and `concurrency` stay: without `MIGRATOR_PLATFORM_DATABASE_URL` the job is skipped as today, and an empty `DATABASE_SECRET_KEYS` changes nothing while no credential is stored.
- `ci-workflow.mjs` requires a job `migrate` with both commands (its helper `runs`), the second after the first, and the `DATABASE_SECRET_KEYS` line; messages like its neighbours', such as `<file>: job migrate does not run "pnpm db:versions --gate"`.
- New fixtures `migrate-without-all`, `migrate-without-gate`, `migrate-gate-first`: each a copy of the real workflow with one fault and its `expect.txt`, failing with exactly one line. The existing fixtures get the new `migrate` job, so each still fails for its own reason only; their `expect.txt` stay.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table", as track T11A did), so
  `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a
  fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

## Tests

`versions.slow.test.ts`: each status on scratch databases (delete or change a row of `meta.schema_migrations`, add an unknown name, a wrong password), `ahead` together with `behind`, the platform row, `--target multi` with a sealed row and the key in the caller's environment only, the command in process with captured output: lines, `--json`, `--gate` exit codes, no URL or password anywhere.
`all.slow.test.ts`: after `--all` on the 12 databases all 13 answers are `ok` and `--gate` exits 0; one left behind (delete the last row of one database's `meta.schema_migrations`) makes `--gate` exit 1 naming only it.

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready` prints ok
- `pnpm verify` exits 0: one full run to its end (it can take 12 to 23 minutes: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/migrate/versions.slow.test.ts:10 packages/db/test/migrate/all.slow.test.ts:9` prints ok
- `pnpm db:migrate` then `pnpm db:versions --gate` exit 0 on the local `dev` databases
- `node autobuild/steps/ts6b-checks.mjs ci` prints ok (both commands and the secret in the job, the three fixtures); `pnpm check`, inside `pnpm verify`, runs the check and its self-test
- the report gives the wall time of `all.slow.test.ts` (KDB3) and says, from the workflow text, what the job does with no secret, with the migrator's URL only, and with both

## Out of scope

Setting the secret (HUMAN_TODO, TS6BS16), the other CI jobs, online steps in CI, the staff answer (TS6BS13), documents (TS6BS16).
