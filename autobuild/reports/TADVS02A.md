STATUS: DONE

# TADVS02A: the database, a run may be started by an event

- **`workflow-tables.test.ts`** (three cases added): a row of kind `event` with an input of 65,536 bytes and `event` null is taken;
  the five kinds are taken, and `Event`, `events`, `created` and an empty text are refused by `workflow_runs_trigger_kind_check`
  (`email` was already a case); the check is one, `convalidated`, with exactly the five kinds. Passed.
- **`workflow-event-trigger-migration.test.ts`** (six cases, each under 0.3 s), in a scratch database with the check as 0820 wrote it
  and 20,001 runs. Passed:
  - 4190 open: it holds `AccessExclusiveLock`, and the writer fails with `55P03`. So the writer of the test does notice a lock.
  - 4190 applied by the migration runner: `event` is taken, an unknown kind refused, the check not yet validated.
  - 4191 open in one session: its only lock on the table is `ShareUpdateExclusiveLock`; another session, as the client role with a
    `lock_timeout` of one second, inserts a run and updates an old one, and commits.
  - The runner, stopped between the files, applies 4191 alone; the run after that applies nothing.
  - The 20,000 old runs are the same: count, and a digest of every row with its `ctid` and `xmin`. The one old run that the
    writer updates on purpose belongs to a tenant of its own and is not in the digest.
- `pnpm db:migrate`: first `migrate: ok, 148 file(s) applied` (the local dev database was behind), second `migrate: ok, 0 file(s) applied`.
  `pnpm db:migrate --target test`: first `applied tenant/4190…`, `applied tenant/4191…`, `ok, 2 file(s) applied`, second
  `migrate: ok, 0 file(s) applied`
- `K4_STEP=TADVS02A pnpm kpi:k4 --gate`: exit 0. "0 failed of 5110 requests […] 1534 events counted, 0 lost, 0 run twice […]
  migrations held to step 4 and applied under load: tenant/4190_workflow_event_trigger.sql,
  tenant/4191_workflow_event_trigger_valid.sql (release before: main at 7cdb254676b6); target met"
- `node autobuild/steps/tadv-checks.mjs tests packages/db/test/workflow-tables.test.ts
  packages/db/test/workflow-event-trigger-migration.test.ts packages/db`: 108 files, 2,981 tests passed; `tadv-checks tests: ok`
- `tadv-checks free: ok`; `tadv-checks scope: ok`
- `node tools/verify.mjs --only typecheck`: `verify: ok in 38.3 s`; `--only lint`: `verify: ok in 3.3 s`; `--only check`:
  `verify: ok in 66.1 s`
- `pnpm typecheck` does not read test folders, so `tsc` was also run on the two test files: no error in them.
- `node autobuild/steps/tadv-checks.mjs save TADVS02A`, the first and only run:

Verify: exit 0 in 1217 s (1552 test files, 59285 tests)

Of these tests 59,237 passed, none failed and 48 were skipped; none of the skipped ones is of this step.

Rule 14: nothing generic to search for (two migrations of our own table); the test uses `scratchDatabases`, `insertSql`, the row
factories and the migration runner that exist.

Targets: K4 met (0 failed of 5110; 0 jobs lost or run twice).

Deviations:
- None from the interfaces. The scratch database is a copy of the migrated template with the old check put back, and not a
  database migrated only up to 4190, which would be too slow for `pnpm verify` (line in `docs/DECISIONS.md`). The text of the old
  check is read from 0820 itself.
- In the test the open 4191 is rolled back after the writer committed, and the runner then applies the file for good.
- K4 loads an application whose `workflow_runs` is small; that a large table does not stop writers is proven by the test and the
  lock it reads, not by K4.
- `docs/ARCHITECTURE.md` is unchanged: TADVS09B writes it.

Provides:
- For TADVS05A: `tenant.workflow_runs` takes `trigger_kind = 'event'`; `input` keeps its limit of 65,536 bytes
  (`workflow_runs_input_size`), `trigger_key` its 200 characters; `event` stays null. The check in the drizzle table `workflowRuns`
  (`packages/db/src/schema/tenant.ts`) has the five kinds. No TypeScript type of the kinds was changed: the one in
  `packages/server/src/workflows/runs.ts` belongs to TADVS05A.
- Migrations `tenant/4190_workflow_event_trigger.sql`, `tenant/4191_workflow_event_trigger_valid.sql`. An old build runs beside
  them unchanged: it writes only the four old kinds.

Size: 20 + 273 lines (code: two migrations of 18 lines with comments, two lines of the schema)

Skipped: none; no live check belongs to this step.
