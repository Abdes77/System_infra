# TS6BS08 · `pnpm db:versions`, its gate, and the release that waits for it

**Where this step stands.** Tracks TS6A and T11F are merged into this branch, and TS6BS01, 02, 06 and 07 are built; files, names and signatures below were read in this checkout at 702481b8f (23 December 2026). Where the code differs all the same, the code wins and the difference goes under "Deviations". Track TS7A (a standby copy) was not merged on that day: look first whether `tools/standby/migrate.mjs` exists (next section).

## Outcome

`pnpm db:versions` tells for every migration target whether it has exactly the files of this build, and `--gate` fails while one is behind, changed or unreachable, so a release can wait for the last database (Q30.23; design 2.9). CI uses it: the job `migrate` runs `pnpm db:migrate --all`, then `pnpm db:versions --gate`; job `deploy` already needs `migrate` (Q30.24).
That answers finding **TS6A-F2** of autobuild/FINDINGS.md: the job knows only the platform URL and `main`'s, so a second database was served by new code without its migrations. From now on a registered database in use is migrated through its sealed credential, and one the job cannot reach (no credential, no URL in the job) makes it red.

**When `tools/standby/migrate.mjs` exists** (TS7A came with a merge): `pnpm standby:migrate` is then the command of that job and `tools/checks/ci-workflow.mjs` forbids `pnpm db:migrate` there with any option, because a standby must be migrated before its primary. The job then runs `pnpm standby:migrate --all`, then `pnpm db:versions --gate`, and `standby:migrate` learns `--all`:
build the section "standby:migrate" too, and in the section "CI" its variant. This differs from Q30.24, which names `pnpm db:migrate --all`; without a standby it does the same.
**When it does not exist**: leave the section "standby:migrate" out and write under `Plan changes needed:` in the report: "TS7A came after this step: job migrate, ci-workflow.mjs and `standby:migrate --all` are still to be joined" (the orchestrator has a stop for it).

## Read

- packages/db/src/migrate-targets.ts and packages/db/src/migrate.ts (TS6BS07: `migrationTargets`, `registryEnv`, `codeSuffix`, `migrateFlagsFromArgs`; `readMigrationFiles`, `connect`), packages/db/test/migrate/all.slow.test.ts and its helper databases.ts; autobuild/reports/TS6BS07.md, "For the later steps"
- .github/workflows/ci.yml, job `migrate` (about lines 104 to 145); tools/checks/ci-workflow.mjs (whole); tools/checks/test/ci-workflow/ci-workflow.test.ts lines 1 to 60; one folder of tools/checks/fixtures/ci-workflow (its workflow is in the hidden folder `.github/`, its `expect.txt` holds a part of the message)
- tools/db/databases.mjs from `main` to the end (the shape of a command: `main(argv, io, env)`, one line on an error, scrubbing), tools/db/databases.test.ts lines 1 to 60
- only where they exist: tools/standby/migrate.mjs (whole), tools/standby/test/migrate.test.ts lines 1 to 130, `standbyRefusal` in packages/db/src/migrate.ts

## Owns

- packages/db/src/versions.ts, tools/db/versions.mjs, packages/db/test/migrate/versions.slow.test.ts (new); packages/db/test/migrate/all.slow.test.ts (the second half of KDB3)
- .github/workflows/ci.yml: job `migrate` and the comment above it; tools/checks/ci-workflow.mjs; tools/checks/fixtures/ci-workflow/**, tools/checks/test/ci-workflow/ci-workflow.test.ts
- package.json: the script `"db:versions": "tsx tools/db/versions.mjs"`; packages/db/test/write-path/exports.test.ts (own line); docs/DECISIONS.md (new lines at the end)
- where they exist: tools/standby/migrate.mjs, tools/standby/test/migrate.test.ts (added cases; an existing case is not changed)

## Interfaces

`databaseVersions(env?, opts?: { migrationsDir?: string }): Promise<DatabaseVersion[]>` in the order of `migrationTargets`, four at a time, each
`{ id, kind, state, status: 'ok' | 'behind' | 'changed' | 'ahead' | 'unreachable', missing: string[], unknown: string[] }`. It reads the target's own `meta.schema_migrations` (the platform database: files of kind `platform`; a
tenant database: kind `tenant`), never `platform.database_versions`, and writes nothing. Per database, the first that holds:
`unreachable` (no URL, whatever the reason; no connection within 10 s; a refused login; a URL that `connect` refuses as malformed or pooled, which must not stop the look at the others), `changed` (a file of the build has another checksum; its name in `missing`), `behind` (a file of the build is missing, a database never migrated included), `ahead` (it has a file the build does not know; name in `unknown`), `ok`.
`unknown` is filled whatever the status. A build older than its databases is reported, not refused: a rollback must stay possible.

`tools/db/versions.mjs`: `pnpm db:versions [--gate] [--json] [--target <t>]`. One line per database (`<id> kind=<kind> state=<state> status=<status>`, then the missing and unknown names, at most ten and the count), or with `--json` the array alone on standard output.
Exit 0; with `--gate` 1 when any is `behind`, `changed` or `unreachable`, naming the ids on standard error; `ahead` prints a warning and passes. A bad option exits 1 with one line. The variables come from `registryEnv` (TS6BS07).

**CI**
- In job `migrate`: `DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}` in the job's `env`; the step "Migrate the hosted database" runs exactly `pnpm db:migrate --all`; a step after it, "Every database has this build's migrations", runs exactly `pnpm db:versions --gate`; both under `if: steps.gate.outputs.run == 'true'`.
  The gate step, `needs`, `if`, `outputs` and `concurrency` stay: without `MIGRATOR_PLATFORM_DATABASE_URL` the job is skipped as today, and an empty `DATABASE_SECRET_KEYS` changes nothing while no credential is stored. The comment above the job says what it now does.
- `ci-workflow.mjs` says nothing about the commands of job `migrate` today. New: there is a job `migrate` (`<file> has no job "migrate"`); it runs `pnpm db:migrate --all` (its helper `runs`, so the bare `pnpm db:migrate` does not satisfy it) and `pnpm db:versions --gate`, the second after the first; and its job-level `env` (the lines of six spaces under `    env:`) holds the
  `DATABASE_SECRET_KEYS` line. One message per fault, like its neighbours': `<file>: job migrate does not run "pnpm db:versions --gate"`. Nothing it guards today is loosened; its header names the new rules.
- ci-workflow.test.ts builds its cases from the repository's own workflow: added cases for the bare command, the missing gate, the gate first, the missing key secret and the missing job; every existing case stays.
- New fixtures `migrate-without-all`, `migrate-without-gate`, `migrate-gate-first`: each a copy of the real workflow with one fault and its `expect.txt`, failing with exactly one line. The 19 existing fixtures get the new job `migrate` (`missing-verify` has none today and gets it too), so each still fails for its own reason only; no `expect.txt` of theirs changes.
- **With TS7A**: the run line is `pnpm standby:migrate --all` in the workflow, the check and the fixtures. `DATABASE_SECRET_KEYS` stands beside TS7A's three secrets under the same rule; any form of `pnpm db:migrate` in the job stays forbidden and the three secrets stay required. In the test only the constants that hold the run line and its message, and the commands of the cases that start with
  `pnpm standby:migrate`, get ` --all`; every case stays. TS7A's own fixtures get the new job too; an `expect.txt` changes only where the message it expects names the run line.

**standby:migrate** (only with TS7A; `standbyMigrate` in tools/standby/migrate.mjs). It passes the arguments on by name, so today `--all` would be dropped without a word.
- It reads `migrateFlagsFromArgs` (TS6BS07). `--database` is refused ("standby:migrate takes no --database"). Any other argument is treated as today.
- Without a standby (`STANDBY_URLS` unset or blank): the one `migrateFn` call gets `all` and `parallel` too, only when given, so a call without flags stays byte for byte today's.
- With a standby and `--all`: before any stage it looks whether the registry holds a database the environment does not name (`migrationTargets(env)`: a registered tenant target whose id is not in `loadDbEnv('migrator', env).tenantUrls`; injectable as `registryIdsFn` for tests). If so it stops with exit 1 and "standby:migrate: the registry holds databases without a standby (<ids>): STANDBY_URLS
  covers the databases of the environment only; every registry database needs its own standby first (track TS7C)". If not, the standbys are migrated as today, and the primaries' call gets `all` and `parallel`, so that their versions rows are written; order, marks, seeds and sync stay.
- With a standby and no `--all`: today's behaviour, unchanged.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- No test of this step calls `migrate()` on a shared test database (`erp_test`, the databases of `split`) or runs the dated parts there: migrate.test.ts and extra.test.ts already collide on `erp_test` now and then (autobuild/FINDINGS.md, TS6B-F2). packages/db/test/migrate/databases.ts (TS6BS07) makes, registers and drops databases of your own.
- `createScratch(prefix)` of packages/db/test/registry/scratch.ts gives a file a platform database of its own that is also its tenant database `main`; `envFor(name)` gives its variables, `dropScratch(name)` drops it. It accepts only prefixes `erp_ts6a_<letters>_`: take one of your own (such as `erp_ts6a_versions_`) and do not change the helper.
- The shared test database holds rows of other tests in `platform.databases` (`dbflt…`, `rgflt…`: up to 129, `active`, without a credential; autobuild/FINDINGS.md, TS6A-F6). Never assert on a whole list or a count there, and never run a command over every registry database there.
- A case with `--target multi` writes into `erp_multi_platform`, which the commands of the gate read as well. Its ids are `ts6b_<unix seconds>_<hex>`; the file deletes their rows (`database_versions`, `database_credentials`, `databases`) in `afterAll`, and when it starts those of that form older than an hour, so a killed run holds nothing back. Several files have such a case and each has a key ring of its own, so another file's row would not open: such a case holds the advisory lock `ts6b:multi` (`withAdvisoryLock` of migrate.ts, on a connection to `erp_multi_platform`) from before its first row until its rows are gone; it waits for the lock in a `beforeAll` hook, so no case waits and no case gets more time for it.

## Tests

`versions.slow.test.ts`: each status on scratch databases (delete or change a row of `meta.schema_migrations`, add an unknown name, a wrong password), an `active` row without a credential and without a URL is `unreachable` and `--gate` exits 1 naming it (TS6A-F2) while a `preparing` one is not listed, `ahead` together with `behind`, the platform row, `--target multi` with a sealed row and the key in the
caller's environment only, the command in process with captured output: lines, `--json`, `--gate` exit codes, no URL or password anywhere.
`all.slow.test.ts`: after `--all` on the 12 databases all 13 answers are `ok` and `--gate` exits 0; one left behind (delete the last row of one database's `meta.schema_migrations`) makes `--gate` exit 1 naming only it.
With TS7A, tools/standby/test/migrate.test.ts, added cases with the injected migrator: `--all` and `--parallel 2` reach the one call without a standby and its absence adds no key; `--database` refused; with standbys and `--all`, a registry id not in the environment stops before the first stage and names it, none lets the known order run with `all` on the primaries only; no secret in any line.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/migrate/versions.slow.test.ts:11 packages/db/test/migrate/all.slow.test.ts:9` prints ok
- `pnpm db:migrate` then `pnpm db:versions --gate` exit 0 on the local `dev` databases
- `node autobuild/steps/ts6b-checks.mjs ci` prints ok and `pnpm test tools/checks/test/ci-workflow` exits 0 (with TS7A also `tools/standby/test/migrate.test.ts` and `packages/db/test/migrate/standby-refusal.test.ts`); `pnpm check`, inside `pnpm verify`, runs the check and its self-test
- the report gives the wall time of `all.slow.test.ts` (KDB3) and says, from the workflow text, what the job does with no secret, with the migrator's URL only, with the key too, and (with TS7A) with `STANDBY_URLS` set
- docs/DECISIONS.md has a line `- TS6BS08: …` that TS6A-F2 is answered by the two commands (a registered database in use that the job cannot reach holds the release); with TS7A one more for the deviation from Q30.24 and the refusal until TS7C

## Out of scope

Setting the secret (HUMAN_TODO, TS6BS16), the other CI jobs, online steps in CI, the staff answer (TS6BS13), documents (TS6BS16).
