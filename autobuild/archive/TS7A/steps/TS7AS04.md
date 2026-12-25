# TS7AS04 · Migrations reach the standby first

## Outcome

Logical replication does not copy changes of structure, so every migration must reach the standby
before its primary (design 2.4). After this step `pnpm standby:migrate` migrates the standbys, then the
primaries, then keeps them in step; `pnpm db:migrate` refuses to run while a standby is configured, so
the order cannot be skipped by habit; CI's `migrate` job runs `pnpm standby:migrate`, and the workflow
check enforces it. Without `STANDBY_URLS` nothing changes for anyone.

## Read

- `docs/design/part-31.md` sections 2.4, 2.5
- `packages/db/src/migrate.ts` (the command entry at the end; `migrate(options)`,
  `extraFilesFromArgs`, `targetFromArgs`)
- `tools/standby/config.mjs` (`loadStandbyConfig`, `standbyEnv`), `tools/standby/sync.mjs`
  (`standbySync`), `tools/standby/setup.mjs` (`standbyInit`, for the test), `tools/standby/test/support.ts`
- `.github/workflows/ci.yml` (job `migrate`), `tools/checks/ci-workflow.mjs`,
  `tools/checks/test/ci-workflow/ci-workflow.test.ts`, one folder of `tools/checks/fixtures/ci-workflow/`
  (each case is a folder holding `.github/workflows/ci.yml` and `expect.txt`), `tools/checks/selftest.mjs`

## Owns

- `tools/standby/migrate.mjs` (new); `package.json` script `standby:migrate`
- `packages/db/src/migrate.ts`: the command entry only (an exported `standbyRefusal(env)` used by it is
  fine); `migrate()` itself is unchanged (TS6B rewrites target selection there)
- `.github/workflows/ci.yml`: job `migrate` only
- `tools/checks/ci-workflow.mjs`, new fixture folders under `tools/checks/fixtures/ci-workflow/`, new
  cases in `tools/checks/test/ci-workflow/ci-workflow.test.ts`
- Tests: `tools/standby/test/migrate.test.ts` (fast), `tools/standby/test/migrate.slow.test.ts`, a fast
  case for the refusal under `packages/db/test/migrate/`; additions to `no-leak.test.ts`
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- Jobs `verify`, `e2e`, `deploy` of `ci.yml` and the existing fixtures' `expect.txt`.
- `tools/standby/sync.mjs`, `setup.mjs`, `config.mjs` (fix a defect only with a line under Deviations).

## Interfaces

- `standbyMigrate({ env, argv, migrateFn = migrate, log })`: without pairs (`STANDBY_URLS` unset or
  empty in `env`) exactly one `migrate({ env, target, extraFiles })` with the command's `--target` and
  `--extra` arguments, as `pnpm db:migrate`. With pairs: (1) one `migrate({ env: standbyEnv(config),
  extraFiles })` (the standbys, mirroring the primary layout); (2) one `migrate({ env, target,
  extraFiles })` with the `env` passed in (the primaries); (3) `standbySync` for each pair. Only the
  command line passes `process.env`; tests pass their own `env`, so nothing reaches the shared databases. Any failure stops before
  the next stage, cleaned of secrets, exit 1.
- The refusal: `pnpm db:migrate` exits 1 with the message of design 2.4, "a standby is configured: run
  pnpm standby:migrate, which migrates it first", whenever `STANDBY_URLS` is non-empty (an empty CI
  secret is unset), before any connection. Read it as `standbyRefusal(process.env)` with
  `env.STANDBY_URLS` inside, never a literal `process.env.STANDBY_URLS` in `packages/**`
  (`tools/checks/env-example.mjs` would then demand a `.env.example` line; TS7AS13 adds the commented
  variables).
- CI: the `migrate` job's step runs `pnpm standby:migrate` instead of `pnpm db:migrate`, and the job's
  `env` adds `STANDBY_URLS: ${{ secrets.STANDBY_URLS }}` and
  `STANDBY_REPLICATOR_URLS: ${{ secrets.STANDBY_REPLICATOR_URLS }}`. The gate on
  `MIGRATOR_PLATFORM_DATABASE_URL` and the job's outputs stay.
- `ci-workflow.mjs` learns: job `migrate` runs `pnpm standby:migrate`, runs no `pnpm db:migrate`, and
  its env names both secrets. Two new fixtures fail for each reason (`expect.txt` holds the message);
  the repository's workflow passes.

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- Every replication wait is a deadline-polled condition (`waitFor` of `pg-local.mjs`), never a fixed sleep.
- `pg_ctlcluster 16 main start` before any database command.
- Reuse before port: reuse `migrate()` with an environment, never a second migrator; DECISIONS line
  `- TS7AS04: reuse existing migrate() of @erp/db instead of port (<why>)`. A duplicate is a MUST
  finding for the reviewer.
- Cluster tests are `*.slow.test.ts` (acceptance suite `standby`); the fast tests inject `migrateFn`.
  Report the slow file's wall time and the seconds added to verify (about 800 s of 1,000 s; near it run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`). Never raise a limit or loosen a test.
- Parallel tracks: T01A changes `ci.yml` and `ci-workflow.mjs`, TS6B `migrate.ts`: change only the
  lines this step needs. No deploy, no hosted database, no credential value anywhere.
- Stop every cluster: `pgrep -fa '[.]tmp/standby/'` prints nothing and `.tmp/standby` holds nothing.

## Tests

- `migrate.test.ts` (fast): no pairs: one call with the process environment and the arguments; pairs:
  the order standbys, primaries, sync; a failing standby migration runs neither of the others.
- `packages/db/test/migrate/`: the refusal with a set `STANDBY_URLS`, none with an empty one.
- `migrate.slow.test.ts`: an initialised pair; a writer keeps inserting rows on the primary; an extra
  migration (`--extra`) that adds a table and a column to an existing table is applied by
  `standbyMigrate`; the subscription stays enabled and streaming (never `disabled`); after the writer
  stops and the standby caught up, the new table is published and copied, the column exists on both, and
  `tableDigests` are equal; the shared `erp_test`'s `meta.schema_migrations` does not hold the extra file.
  The fast and no-leak tests always inject `migrateFn`.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/standby/test packages/db/test/migrate tools/checks/test/ci-workflow` passes.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/migrate.slow.test.ts` passes; nothing left under
  `.tmp/standby`.
- `STANDBY_URLS=main=postgres://u:p@127.0.0.1:1/d pnpm db:migrate --target test` exits 1 with the
  message, and the output does not contain `u:p@`.
- `pnpm check` and `pnpm check:selftest` exit 0.
- `docs/DECISIONS.md` has the reuse line.

## Out of scope

The watcher's hourly sync (TS7AS05); `db:migrate --all` with standbys (TS7C).
