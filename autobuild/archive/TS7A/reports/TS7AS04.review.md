# TS7AS04 review

What I checked: I read the brief and the whole diff (81327fbd..424a7d00). I also read `migrate()`, `commandEnv` and
`loadDbEnv` of `@erp/db`, `loadStandbyConfig`, `standbyEnv`, `standbySync` and the cleaner. Points checked:

- The fast tests, the slow test and the no-leak tests.
- The `ci-workflow` rules and fixtures.
- The CI job, the DECISIONS lines and the step report.

What I found holds:

- `standbyMigrate` reuses `migrate()` with another environment. There is no second migrator.
- The order is standbys, then primaries, then `standbySync` for each pair, and each failure stops the run before the next stage.
- Every output line passes through `standbyCleaner`.
- The primaries get the same `env` object as the caller. The standbys get `standbyEnv(config)`.
- The refusal runs before any argument is read or any connection is made, and it never reads `process.env.STANDBY_URLS` literally.
- The CI job changes only the run line and the two env lines; the gate and the outputs are unchanged.
- No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`).

Problems found:

1. Minor (the check can be bypassed; fixed). The `ci-workflow` rule "job migrate runs no `pnpm db:migrate`" missed two forms:
   - a quoted command, such as `bash -c "pnpm db:migrate"`;
   - pnpm options before the script, such as `pnpm --silent run --if-present db:migrate`.

   The step's own DECISIONS line says "in any form". In `tools/checks/ci-workflow.mjs` the prefix now also accepts quotes and backticks, and options of pnpm or `run` are allowed before `db:migrate`. `db:migrate-x` and `db:migrate:x` are still allowed. Two new cases in `tools/checks/test/ci-workflow/ci-workflow.test.ts` fail with the old pattern and pass with the new one. The runtime refusal of `db:migrate` already covered these forms in practice.

2. Serious, but a design gap outside this step (not changed; flag for the orchestrator). The builder already recorded it as an open point in `docs/DECISIONS.md`. A migration that inserts rows into a published table runs on both sides: seed data such as `platform/1400_money_fx_rates.sql`, of which 27 migration files contain an `insert into`. The primary's replicated insert then collides with the standby's own row, and `disable_on_error` stops the copy. A new table that is seeded collides in the same way at the refresh's `copy_data`. Design 2.4 does not solve this, and no later TS7A brief (TS7AS05 to TS7AS13) mentions it. The fix belongs in `sync.mjs` or the design, which this step may not change, so a later step or a plan change has to handle it before standbys are configured in production.

Commands run after the fix:

- `pnpm test tools/standby/test packages/db/test/migrate tools/checks/test/ci-workflow`: 13 files, 166 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/migrate.slow.test.ts`: 2 passed. Afterwards `.tmp/standby` is empty and `pgrep -fa '[.]tmp/standby/'` prints nothing.
- `STANDBY_URLS=main=postgres://u:p@127.0.0.1:1/d pnpm db:migrate --target test`: exit 1 with the message; `u:p@` does not appear in the output.
- `pnpm check` and `pnpm check:selftest`: ok (162 fixtures of 28 checks).
- `pnpm verify`, run in the background into `.tmp/verify.log`: `verify: ok in 938.3 s`, exit 0.
