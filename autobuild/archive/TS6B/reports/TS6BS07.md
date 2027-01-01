STATUS: DONE

# TS6BS07: platform 3010, the ordered targets and `pnpm db:migrate --all`

Built: `packages/db/migrations/platform/3010_database_versions.sql`, `packages/db/src/migrate-targets.ts` (`migrationTargets`,
`migrationTarget`, `registryEnv`), the options and flags in `packages/db/src/migrate.ts` (`migrateFlagsFromArgs`, `filesDigest`),
the table in `packages/db/src/schema/platform.ts`, two slow test files and their helper `packages/db/test/migrate/databases.ts`.

## Done when

- `pnpm verify`, full, in the background, `NEON_API_KEY` unset. It took two runs of the same code:
  - Run 1 (`.tmp/ts6bs07-verify-1.log`) exited 1 after 1,615 s: 1 failed file of 1,524, `tools/kpi/test/kpi.test.ts`, `runSuite`,
    `Hook timed out in 10000ms`; 57,854 tests passed. See "The failed first run".
  - Run 2 (`.tmp/ts6bs07-verify.log`): `Test Files 1524 passed | 26 skipped`, `Tests 57858 passed | 48 skipped`, `verify: ok in 1620.7 s`.

Verify: exit 0 in 1621 s

- `node autobuild/steps/ts6b-checks.mjs tests …` (the whole command of the brief), run before the two verify runs and with no code
  changed since: `ts6b tests: ok, 62 test(s) of 7 file(s) passed, none skipped`. `targets.slow.test.ts` has 11 cases, `all.slow.test.ts` 14.
- `pnpm db:migrate`: `applied platform/3010_database_versions.sql to erp_dev`, exit 0; again: `ok, 0 file(s) applied`, exit 0;
  `pnpm db:migrate --target multi --all`: `ok, 0 file(s) applied`, exit 0, with a versions row (82 files) for `main` and for `b`.
- `K4_STEP=TS6BS07 pnpm kpi:k4 --gate`: exit 0, `K4: 0 failed of 5113 requests`. It wrote `autobuild/kpi.json` and `docs/KPI_LOG.md`.
- `docs/DECISIONS.md` ends with five `- TS6BS07:` lines: the four of the brief and the wording of failures.

## The failed first run

The hook starts a nested Vitest with its global setup. On the idle machine that takes 6.7 to 6.9 s of the hook's 10 s. The file
passed three times alone (22 of 22) and took 7.6 s in run 2. `docs/DECISIONS.md` (T15VS08) records a lock hook timeout of the same
file. I take it for machine load, not for an effect of this step: loading `migrate.ts` alone took 551 to 596 ms, against 522 to
560 ms for `dated-parts.ts`, which loads it too. I did not time the hook without this step's code. The file is outside this step and
was not changed, so it can fail again under load.

## For the later steps and the reviewer

- `migrate({ all })` and `migrate({ databaseId })` resolve when a tenant database fails: the caller must look at `result.failed`
  (TS6BS10, stage `migrated`). They reject for a failed platform database, an unknown id, a pooled or malformed URL, or two ids of one URL.
- A failure under the new flags is a fixed sentence with the file and an error code. PostgreSQL's own message is left out, because it
  can repeat a value of a row. Plain `pnpm db:migrate` shows it as before.
- One pooled URL, malformed URL or doubled URL in the registry stops the whole `--all` run before any tenant database, as the brief says.
- `assertOneIdPerUrl` still names host, port and database name in its error (no user, no password): existing code, unchanged.
- The versions row is written only after a database succeeded, so after a failure it keeps what the last good run recorded.
- `--database` does not migrate the platform. On a platform database without 3010 the files of a registered database are applied and
  the run then fails with `its versions could not be recorded (42P01)`; running it again after the platform is migrated repairs it. Not tested.
- The environment wins also over a `retired` row: such an id is migrated by `--all`, as by a plain run, and by `--database`.
- The comment of `DATABASE_SECRET_KEYS` in `.env.example` does not name `pnpm db:migrate --all` yet.

Deviations:
- Where platform and `main` share one URL, `--all` opens that database twice in turn (platform files, then tenant files as `main`), not
  once as a plain run does. It is never open twice at once, and a failing tenant file of `main` then stops no other database.
- `migrationTarget(id, env)` is an extra export: `--database` takes `disabled` rows too, which `migrationTargets` leaves out.
- `packages/db/test/migrate/databases.ts` is a new helper outside "Owns", shared by the two test files.
- `applied` of the result keeps the database name; only the lines say the id.

Rule 14: no search, as the brief says. Rule 16: no screen left out.

Skipped: none. No live check belongs to this step; nothing was created at a real host.
