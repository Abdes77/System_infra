# TS6BS09b · Generated tables of moved record types reach the registry's databases

**Where this step stands.** `main` (b97228fce, with TS6A, TS7A, TS10A and T12G) and track T11F are merged into this branch, and TS6BS01, 02, 06, 07 and 08 are built; files, names and signatures below were checked in this checkout at a909c34c5 (23 December 2026). Where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

Track TS10A moves a very large record type into a table of its own: the tenant's side writes a plan and a row in `platform.record_type_moves` with `ddl_pending`, and the migrator makes the table (`applyGeneratedMigrations`, after the files of `pnpm db:migrate`, and every hour in `.github/workflows/generated-migrations.yml`). That phase knows the databases of the environment only. For a tenant on a database that only the registry knows it logs one line, leaves the row pending and ends well: the hourly job is green and nobody learns that the table never came.
After this step the phase visits every tenant database a release migrates, and **a move it cannot reach is a failed item**: `pnpm db:migrate --generated`, and with it the hourly job, exits 1 until it is made. The same holds for the parity of the generated tables with the columns the records table gains.

## Read

- packages/db/src/generated/apply.ts lines 1 to 120 and 1140 to 1349; packages/db/src/migrate.ts lines 845 to 960 (`migrate`, `migrateGenerated`, `migrateExitCode`); packages/db/src/migrate-targets.ts (whole); autobuild/reports/TS6BS09.md
- docs/contracts/tenancy.md §8.4
- tools/db/typemoves.mjs, tools/db/typemoves.test.ts; .github/workflows/generated-migrations.yml; tools/checks/ci-workflow.mjs lines 1 to 26 and 311 to 452; tools/checks/fixtures/ci-workflow/generated-other-secret, generated-install-secret, generated-no-step-env; tools/checks/test/ (the test of ci-workflow)
- packages/db/test/generated/support.ts (`scratchTenantDatabase`, the drops and why), apply.test.ts lines 60 to 330, 735 to 830 and 1178 to 1262; packages/db/test/migrate/databases.ts and all.slow.test.ts (its case on a pending type move); docs/DECISIONS.md, the lines of the merge of b97228fce that name the generated-migrations phase

## Owns

- packages/db/src/generated/apply.ts: only the choice of its databases, their URLs and the items that say one was not reached; packages/db/src/migrate.ts: only the environment `migrateGenerated` gets
- tools/db/typemoves.mjs (its list and its error texts), tools/db/typemoves.test.ts (added cases)
- .github/workflows/generated-migrations.yml, tools/checks/ci-workflow.mjs (the rules on that file), tools/checks/fixtures/ci-workflow/**, `.env.example` (the comment of `DATABASE_SECRET_KEYS` also names this job)
- packages/db/test/generated/registry.slow.test.ts (new); one expectation each in packages/db/test/generated/apply.test.ts and packages/db/test/migrate/all.slow.test.ts (below); docs/DECISIONS.md (new lines at the end)

## Do not change

- docs/contracts/**, packages/*/test/contract/** (frozen; no change is needed)

## Interfaces

- **The list.** The phase takes its databases from the tenant targets of `migrationTargets`, never a `preparing` one, with the variables of `registryEnv(options.target, options.env)`, so that the keys of the caller's environment count with `--target` and in the plain command too. `migrate` hands them over in all three forms (`also`, `--generated`, `--all`); which files are applied where does not change. The databases of the environment come first, then the registry's by id; `assertDirectUrl` holds for all of them before the first connection, as today.
- **Not reached.** A pending row whose database is no target, or a target with a `problem`, gives `failed` an item `{ name: '<tenant>/<type>', error: 'database_not_reached' }` and one log line with the ids; the platform row stays as it is. A target with a `problem` that no pending row names gives one item with the database's id as its name, because its tables were not compared. With `tenantIds`, only the databases of those tenants count, as today.
- **A lost or refused connection** ends the phase and fails the command in every form, as docs/contracts/tenancy.md §8.4 says (frozen, not changed by this step: read it first; the items above are its "failed item"). For a database only the registry knows the error is a fixed sentence with its id and an error code, never what the driver said.
- `migrateExitCode` stays as it is: a failed item makes `--generated` exit 1 and never blocks a release (TS10AS06). A release with `--all` has already failed when a database could not be reached.
- `pnpm db:typemoves status` reads the same list: a line per database, and `database <id>: not read: <fixed sentence>` for one with a `problem` or that does not answer (an error code at most, nothing a driver said). It still exits 0.
- **The hourly workflow** gets `DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}` in the `env:` of the step that runs the phase, and nowhere else. Without that secret a sealed database is not reached and the job is red, which is right.
  tools/checks/ci-workflow.mjs changes with it and gets no weaker: exactly these two names are allowed; the key is **required** in the step that runs the phase and refused everywhere else, the gate step included; every other rule stays. Each `generated-*` fixture gets the new line, so that it still fails for its own reason with one line; `generated-other-secret/expect.txt` names both secrets. Two new fixtures: `generated-without-keys` and `generated-keys-in-install`.
- Two expectations change, because the behaviour does. apply.test.ts, "leaves the row of a tenant whose database id is a member of every object, and goes on": the row is left, the run goes on, and the item is in `failed`. all.slow.test.ts, the pending type move of a tenant in a registry database: the database is reached, the row has no placement and is cleared, as on any other database. No other existing assertion changes.
- With only the environment's databases every line and result is as before.

What stays with the environment, and why that is safe (say it in docs/DECISIONS.md): `generated/replay.ts` copies one tenant's tables when it moves to another database (track TS6D gives it the URLs); with an environment it throws `database_unknown` for a registry database, so it cannot pass in silence. The reporting copies (`REPORTING_TENANT_DATABASE_URL_<ID>`) exist per variable; a database without one is read itself. `tools/standby/**` refuses a registry database by name until track TS7C.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- No test makes a generated table on `erp_test`, the databases of `split` or `erp_multi_*`, and none calls `migrate()` there for this step: the catalog tests read every table of schema `tenant` (support.ts says why). Use databases of your own: `createScratch(prefix)` of packages/db/test/registry/scratch.ts (prefixes `erp_ts6a_<letters>_` only, such as `erp_ts6a_genmoves_`) for the platform database with its `main`, and packages/db/test/migrate/databases.ts for the ones only the registry knows.
- The shared test database holds registry rows of other tests without a credential (autobuild/FINDINGS.md, TS6A-F6). A test there gives `tenantIds`; never assert on a whole `failed` list there.

## Tests

`registry.slow.test.ts`: the pending move of a tenant on a database known only by its sealed migrator credential is made there, with its ledger row there, the platform row cleared and nothing made in `main` (**it fails without the change**); the same through `migrate({ generated: 'only' })` and after `--all`; the keys taken from the caller's environment with a target; no credential, and one that does not open: the item fails, the row stays pending, the move of a tenant in `main` is made in the same run, `migrateExitCode` 1 for `only` and 0 for `also`; a registry database that refuses the connection: the phase throws the fixed sentence with its id, after the databases of the environment are done; a target with a `problem` and no pending row; parity adds a missing column on the registry database; a `preparing` one is left out;
`db:typemoves status` in process lists both databases and says "not read" for one without a credential; every line, error and output searched for the URLs, passwords and keys used.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/generated/registry.slow.test.ts:10 packages/db/test/generated/apply.test.ts packages/db/test/generated/parity.test.ts packages/db/test/generated/replay.test.ts packages/db/test/migrate/all.slow.test.ts packages/server/test/isolation/record-type-moves.test.ts tools/db/typemoves.test.ts` prints ok
- `node autobuild/steps/ts6b-checks.mjs hourly` prints ok, and `pnpm test tools/checks/test/ci-workflow` exits 0
- docs/DECISIONS.md has lines `- TS6BS09b: …` for the list, for the failed item in place of a logged skip, for the second secret of the hourly job, and for the lists that stay

## For the reviewer

Can a pending move, or a generated table that lacks a column, still go unnoticed on any database that serves tenants? Can the phase make a table in another database than its tenant's? Does the check refuse everything it refused before?

## Out of scope

What moves the rows and switches a type (track TS10B); the job worker on registry databases (track TS6C); generated tables on a standby (track TS7C; see your report's line `For the trunk:`: with a standby, `pnpm standby:migrate` leaves this phase out, but the hourly job does not know `STANDBY_URLS` and runs it on the primary); documents (TS6BS16). Rule 14: no search.
