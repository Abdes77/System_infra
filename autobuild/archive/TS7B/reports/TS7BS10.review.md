# Review of TS7BS10 · Two regions for tests and for a local run

One problem found and fixed. No frozen contract file changed.

## Found and fixed

1. **Medium (local tool only): two first runs of `ensureRegionsTarget` at once deadlocked.** The code said the second run waits, but its lock covered only the registration, not the migration before it. On empty databases one of two commands ended with `regions-target: deadlock detected`: `migrate()` waits for its advisory lock inside the database being migrated, and `create index concurrently` there waits for every older snapshot of that database, the waiting session's included.
   - Fix in `tools/db/regions-target.mjs`: one lock around the whole run, held in the database `postgres`, which no migration touches.
   - Test in `tools/db/test/regions-target.slow.test.ts`: "two first runs at once". On the old code the slow test file did not pass: the server log shows the deadlock in this case, the next case then hung, and I stopped the run. On the new code it passed in all four runs of the file.
   - One line in `docs/DECISIONS.md`.

## Noted, not changed

- **`migrate()` itself has the same deadlock** (`packages/db/src/migrate.ts`, `migrateDatabase`; its comment says a second runner waits). Two `pnpm db:migrate` at once on a database with a pending `create index concurrently` can end with `deadlock detected`. It is older than this step and outside its files; a step that owns migrate.ts (TS6B's `--all`, or TS7BS16b) should poll with `pg_try_advisory_lock` instead.
- **Public local key on a hosted environment**: nothing refuses `DATABASE_SECRET_KEYS` set to `LOCAL_DATABASE_SECRET_KEYS`. The builder's `For THREAT_MODEL:` line covers it.

## Checked

- Hosted use: `localUrl` takes its URL from `localDbEnv` only. With platform URLs, `PGHOST`, `PGPORT` and a bad key ring of another host in the environment, the command still worked on `localhost`. Other targets and `production` are refused before a connection.
- Fixture isolation: own database names and own key per fixture; `drop()` leaves the other fixture usable; no `erp_tworeg_*` database left afterwards. It changes no row of the shared test database.
- Registration uses the functions of `tools/db/databases.mjs`; no second implementation. A missing database gives "run pnpm db:setup"; a retired `na1` is put back.
- The tests assert the database reached, the login role, the rows in each database, and the absence of URLs, passwords and keys in errors.

## Commands, after the fix

- `ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts`: exit 0, 6 passed.
- `pnpm test packages/db/test/regions tools/db/local-env.test.ts packages/db/test/migrate/env.test.ts`: exit 0, 95 passed; `two-regions.test.ts` also with `ERP_TEST_ENV=split`: exit 0, 8 passed.
- `pnpm db:setup` twice and `pnpm db:migrate --target regions`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The full `pnpm verify` was not run, as the brief says; the gate runs it.
