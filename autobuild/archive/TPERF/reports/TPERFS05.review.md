# TPERFS05 review

## Problems found

1. **Tests deleted and counted the whole shared database (medium: flaky and unbounded).**
   Most cases in `tools/db/prune-test-tenants.test.ts` called `deleteClosedTestTenants()` with the
   default 5-minute cutoff and no time limit, then asserted exact counts (`{ deleted: 1, failed: 0,
   left: 0 }`, `left: 0`). Every such call deleted every closed tenant of the shared `erp_test`
   (other files' tenants, earlier runs' leftovers) inside a 60 to 120 s test timeout. Its counts
   also depended on rows the file does not own, which goes against `docs/HOWTO.md` "Write a test
   that runs beside the whole suite". On a database that still holds a backlog (the 74,209-tenant
   case of `autobuild/FINDINGS.md`) or the previous run's leftovers, the `beforeAll` and the
   exact counts would time out or fail.
   Fix: the file's tenants are moved ten years back, and those cases run with
   `OWN = { closedMinutes: 5 * YEARS }`, which reaches only the file's own tenants. Their
   assertions are the same or stricter: `deleted` is now exactly 1 where it was `>= 1`, and
   `stopped.left` is exactly 1. Only the case of the setup's cutoffs and `--all`'s 5-minute
   cutoff (test d) still uses those cutoffs, as the brief requires.
2. **The guard let a hosted host through a `PGHOST` list (low: guard gap).** libpq reads
   `PGHOST`/`PGHOSTADDR` as a comma-separated list and moves on to the next host when one fails.
   `/var/run/postgresql,db.example.invalid` passed because the value starts with `/`.
   Fix: `assertLocalTestDatabases` now requires every entry of the list to be local. Two new
   refusal cases cover this (`PGHOST` list, `PGHOSTADDR` list) and also run through
   `deleteClosedTestTenants`. Checked by hand: the command refuses with exit 1.

## Checked, no change needed

- Delete order (purge_tenant in every tenant database, then job rows, then `deleteTenant`) and
  that failures are counted per tenant with no double count. The cursor `(closed_at, id)` always
  moves forward. The time limit is checked between tenants. `left` is counted with the same
  cutoffs.
- The guard runs on the environment as received, fills only unset variables from `localDbEnv`,
  runs again, and checks the target's platform database, all before the first statement.
  `tenantDatabases()` and `psql` only reach names the guard checked. The setup catches a refusal
  or failure and logs it. Filling `process.env` in the setup adds nothing beyond `.env.test` /
  `.env.test.split`.
- The ids passed into SQL are UUID-checked and quoted with `literal`. Nothing changed under
  `packages/`, `apps/`, frozen contract files or `THIRD_PARTY.md`, and nothing was copied.
- The builder's extra guard rules (NODE_ENV, FILES_S3_BUCKET, URL parameters) and the extra path
  steps (moving unconfigured database ids to `main`, `platform.service_credits`) are recorded in
  `docs/DECISIONS.md` and confined to local test databases.

## Commands run after the fixes

- `pnpm test tools/db`: 4 files, 58 tests passed.
- `pnpm test:split tools/db/prune-test-tenants.test.ts`: 35 passed.
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`: exit 0,
  `deleted 380, failed 0, left 0 closed tenants past the cutoff`.
- `pnpm verify`: `verify: ok` (782 files, 30,745 tests passed).

Frozen contract files changed by the step: none.
