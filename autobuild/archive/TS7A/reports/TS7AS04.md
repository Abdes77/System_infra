STATUS: DONE

# TS7AS04 · Migrations reach the standby first

What was built:
- `tools/standby/migrate.mjs` (new): `standbyMigrate({ env, argv, migrateFn = migrate, log })`, returning
  the exit code. Without `STANDBY_URLS` it makes one `migrateFn({ env, target, extraFiles, log })`, the
  same thing `pnpm db:migrate` does. With pairs it runs, in this order: `loadStandbyConfig(env)`, one
  `migrateFn({ env: standbyEnv(config), extraFiles, log })` for the standbys, one
  `migrateFn({ env, target, extraFiles, log })` for the primaries, then `standbySync` for each pair.
  Any failure stops the run before the next stage, prints `standby:migrate failed at <stage>: <message>`
  through `standbyCleaner` and `cleanError`, and returns 1. Only the command line passes `process.env`.
  `package.json` has the new script `standby:migrate`.
- `packages/db/src/migrate.ts`: only the command entry changed. It adds the exported `STANDBY_REFUSAL`
  and `standbyRefusal(env)`, which reads `env.STANDBY_URLS` and counts it as set only when it is
  non-empty after trimming. The command calls `standbyRefusal(process.env)` before it reads any
  argument or makes any connection, prints `migrate: a standby is configured: run pnpm standby:migrate,
  which migrates it first` and exits 1. `migrate()` itself is unchanged.
- `.github/workflows/ci.yml`, job `migrate` only: the step now runs `pnpm standby:migrate`, and the job
  env adds `STANDBY_URLS` and `STANDBY_REPLICATOR_URLS` from secrets of the same name. The gate and the
  outputs are unchanged.
- `tools/checks/ci-workflow.mjs`: three new rules for job `migrate`:
  - it runs `pnpm standby:migrate`;
  - it runs `pnpm db:migrate` in no form (arguments, `pnpm run` and chained commands are caught, but
    `db:migrate-x` is allowed);
  - its job-level env has both secret lines.
  There are three new fixtures, one per rule.
- Tests:
  - `tools/standby/test/migrate.test.ts` (fast, 13 cases);
  - `tools/standby/test/migrate.slow.test.ts` (2 cases);
  - `packages/db/test/migrate/standby-refusal.test.ts` (3 cases);
  - 4 new cases in `tools/standby/test/no-leak.test.ts`;
  - 9 new cases in `tools/checks/test/ci-workflow/ci-workflow.test.ts`.

## Done when

1. `pnpm verify` exits 0. It ran in the background with output in `.tmp/verify.log`:
   ```
   Test Files  933 passed | 17 skipped (950)
   Tests  33592 passed | 30 skipped (33622)
   verify: pnpm test ok in 1020.6 s
   verify: ok in 1020.8 s
   VERIFY_EXIT 0
   ```
   - **Time this step added:** about 1.4 s of test time, measured in `.tmp/verify/vitest.json`:
     - `standby-refusal.test.ts` 679 ms;
     - the `ci-workflow.test.ts` file 2353 ms in total, of which the new cases are about 0.8 s;
     - `migrate.test.ts` 27 ms;
     - `no-leak.test.ts` 40 ms.
   - **Total verify time:** 1021 s, above the brief's "about 800 s of 1,000 s". Almost all of it is the
     rest of the suite. The brief says to prune near the limit, so I ran
     `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` after verify: `deleted 23, failed 0, left 0`.
2. `pnpm test tools/standby/test packages/db/test/migrate tools/checks/test/ci-workflow` gives
   `Test Files 13 passed (13)`, `Tests 164 passed (164)`.
3. `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/migrate.slow.test.ts` gives `Test Files 1 passed (1)`,
   `Tests 2 passed (2)`, Duration 7.31 s, **wall time 8 s**.
   - Afterwards `ls -A .tmp/standby` prints nothing and `pgrep -fa '[.]tmp/standby/'` prints nothing.
   - The slow file is not part of verify, so it adds 0 s there.
   - **Mutation check:** with the two migrate calls swapped (primaries first), the slow test fails. The
     subscription is disabled by `disable_on_error`, and the run ends with
     `standby:migrate failed at the sync of "main": ALTER SUBSCRIPTION ... REFRESH is not allowed for
     disabled subscriptions`. The code was then restored.
4. `STANDBY_URLS=main=postgres://u:p@127.0.0.1:1/d pnpm db:migrate --target test` exits 1 with:
   ```
   migrate: a standby is configured: run pnpm standby:migrate, which migrates it first
    ELIFECYCLE  Command failed with exit code 1.
   ```
   `grep -c "u:p@"` on the output gives `0`. The same check, plus no `postgres://` and no
   `migrate: ok|applied`, runs as a spawned command in `standby-refusal.test.ts`.
5. Both checks exit 0:
   - `pnpm check`: `check ok: layout, pins, ..., ci-workflow, ..., selftest`;
   - `pnpm check:selftest`: `selftest ok: 162 fixtures of 28 checks`.

   `pnpm typecheck` also exits 0.
6. `docs/DECISIONS.md` has the reuse line: `- TS7AS04: reuse existing migrate() of @erp/db instead of
   port (standby:migrate calls it once with standbyEnv(config) for the standbys and once with the
   environment for the primaries; no second migrator, ...)`.

## What the tests prove (brief "Tests")

- **`migrate.test.ts`**
  - Without pairs (STANDBY_URLS unset, `''` and blank): exactly one call with the `env` passed in (same
    object), `--target` and `--extra`, and no sync.
  - With pairs (platform, main, b): the order is standbys, primaries, then sync platform, main, b. The
    standby env is exactly `standbyEnv`'s three `MIGRATOR_*` variables. The primaries get the same `env`
    object.
  - A failing standby migration runs neither the primaries nor the sync. A failing primary migration
    runs no sync. A failing sync stops before the next pair.
  - A bad config or `--target` together with pairs is refused before any migration.
  - All messages are clean of secrets. `standbySync` is replaced with `vi.mock`, and `migrateFn` is
    injected.
- **`packages/db/test/migrate/standby-refusal.test.ts`**: there is a refusal when STANDBY_URLS is set
  and none when it is empty, blank or unset, or when only STANDBY_REPLICATOR_URLS is set. The spawned
  command exits 1 with the message and without the URL.
- **`migrate.slow.test.ts`**
  - Setup: an initialised pair (`standbyInit`). A writer inserts into `synth.notes` on the primary every
    few ms, and also into `synth.extra` once that table exists.
  - The run: `standbyMigrate` with `--extra tenant=<tmp>/9999_ts7as04_standby_first.sql` creates table
    `synth.extra` and adds column `tag` to `synth.notes`. It uses the real `migrate()`. The wrapper only
    records the order and asserts that the standby has the column while the primary does not yet.
  - A watcher polls `pg_subscription.subenabled` every 50 ms for the whole run: 0 disabled readings,
    0 failed polls. At the end the subscription is enabled and has an apply worker pid.
  - After the writer stops and the standby catches up (`waitFor` on equal digests):
    - `synth.extra` is in the publication and its rows were copied;
    - the column exists on both sides;
    - `tableDigests` are equal;
    - each side's `meta.schema_migrations` records the extra file once.
  - A second case checks that the `meta.schema_migrations` of every shared `erp_test` database does not
    hold the extra file.
- **`no-leak.test.ts`**: `standby:migrate` is run with the marker password in every variable and an
  injected migrator that prints and throws every URL it was given. Four cases are covered:
  - standbys, where the sync fails on unreachable pairs;
  - standbys, where the standby migration fails;
  - no standby, where the migration fails;
  - a refused configuration.

  In each case every line is clean and the exit code is 1.
- **`ci-workflow.test.ts`**
  - The three new fixtures each fail with exactly their one error.
  - The old step (`pnpm db:migrate`) gets both errors.
  - `&& pnpm db:migrate --target dev` and `; pnpm run db:migrate` are refused, and `pnpm db:migrate-report`
    is accepted.
  - The checker refuses STANDBY_URLS when it is missing, set only in a step env, or names another secret.
  - The repository's workflow still passes.

Deviations:
- **`--target` with STANDBY_URLS is refused** (exit 1, before any migration), instead of being passed to
  the primaries' `migrate()`. The reason: a target names local databases, while the standbys mirror the
  environment's primaries, so the standbys and the migrated primaries would not match. Without
  STANDBY_URLS, `--target` passes through exactly as for `pnpm db:migrate`. There is a DECISIONS line.
- **`standbyMigrate` returns the exit code (0 or 1)**, the way `runInit` and `runCheck` do, rather than
  throwing. It throws (a TypeError) only when it is called without an `env` object. Its `migrateFn` calls
  also pass a `log` (the cleaned logger) next to the keys in the brief.
- **Three new fixtures instead of two**, one per rule the check learned:
  - `migrate-runs-db-migrate`;
  - `migrate-without-standby-migrate`;
  - `migrate-without-standby-secret`.
- **Three existing fixtures changed.** `push-no-branch-filter`, `push-all-branches` and
  `pull-request-branch-filter` are copies of the repository workflow whose test demands exactly one
  error. They got the same two changes to the `migrate` job (the env lines and the run line), so they
  still fail for their one reason only. Their `expect.txt` files are unchanged. The other existing
  fixtures already differed from the current workflow and are left as they were; they still fail with
  their expected text (selftest passes).
- **`sync.mjs`, `setup.mjs` and `config.mjs` are unchanged.**
- **Open point, recorded in DECISIONS and not solved here: seed rows conflict on the standby.** A
  migration that inserts rows into a table that is already published (seed data, as in
  `platform/1400_money_fx_rates.sql`) runs on both sides. The primary's replicated insert then collides
  with the standby's own copy of the row, and `disable_on_error` stops the copy. A new table that is
  seeded collides in the same way at the refresh's `copy_data`. The order in design 2.4 does not prevent
  this, so a later TS7A step should handle it. Possible fixes are to truncate a new published table on
  the standby before the refresh, and to skip or delete seed rows of published tables on the standby.

Skipped:
- none. There is no live check: CI's `migrate` job runs on main only, and the STANDBY secrets are set by
  the owner later (design 2.4). `docs/HUMAN_TODO.md` was not changed because the brief names no line for
  it.

Searched / used (rule 14): nothing generic. This is platform-specific glue, so nothing was searched for.
It reuses `migrate()`, `extraFilesFromArgs` and `targetFromArgs` of `@erp/db`, plus `loadStandbyConfig`,
`standbyEnv`, `standbySync`, `standbyCleaner`, `cleanError` and `waitFor` of `tools/standby`.

UI deferred: none (no screen in this step).
