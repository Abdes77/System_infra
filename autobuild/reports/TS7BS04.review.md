# TS7BS04 review · Loops over tenants stay in the deployment's region

One problem fixed, one statement of the builder's report corrected. No frozen contract file changed.

## Fixed

1. **SHOULD. A worker with an unfit `APP_REGION` (`ca`, a typing mistake) lost every schedule without an error.** The client API answers 503 with such a value, but
   `apps/worker` starts. `runSchedules` claimed each due schedule, found no tenant and queued it for nobody, while the worker's heartbeat kept the cron's
   drain away. Before this step the same worker served its tenants.
   Now `runSchedules` (`packages/jobs/src/schedules.ts`) throws the text of `appRegionProblem()` before it claims, so the schedule stays due and the worker logs
   the reason, never the value. Test: `packages/jobs/test/region-loops.test.ts`, "a process whose APP_REGION is unfit claims no schedule". One line in
   `docs/DECISIONS.md`.

## Corrected for TS7BS19 (`For THREAT_MODEL:` of the builder's report)

The builder wrote that an unfit `APP_REGION` becomes part of a cursor name in `platform.job_cursors`. Through the cron route it does not: `settingsRefusalStage` answers
503 before the route runs, and all three region cursors are written only from there. I added a test that proves it for the route's own cursor
(`packages/server/test/regions/loops.test.ts`, "answers 503, visits nobody and stores no cursor"). The line should read: a deployment with an unfit `APP_REGION`
answers 503, runs no scheduled work and claims no schedule. What the builder says of a fit but wrong region stands.

## Checked, no change

- `cron.test.ts` and `advance-support.ts`: only the new functions are narrowed; no assertion or case changed.
- Other walks in `packages/server/src`, `packages/jobs/src` and `apps/worker`: the remaining `platformApi()` and `tenant_runtime` calls act on one given tenant, user or
  key. `processOutbox` has one caller there, which passes a tenant.
- Once for everybody: `money.rates.fetch` keeps one cursor; `billing_advance` changes platform rows only and may run in each region. Once per region: `cron.sweep`,
  `billing.advance`, `feed.expire`. `usage.sweep:<tenant>` is per tenant.
- Fallback: only on `42883`, only in the control plane's deployment, one log line per process. Staff restore passes a tenant id to `rebuildPointers` and is untouched.
- `region-sweeps`: finds the names in code and in SQL strings, and does not confuse them with the region functions. No second implementation found.

## Known, not changed

- A schedule is claimed before its tenants are read, as before this step. When that read fails (a regional worker released before migration 3110, for example), that
  one turn is lost. The migration has to run first.
- The loops over databases are TS7BS13's.

## Commands run after the changes

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The full `pnpm verify` was not run, as the brief says.
- The test files of "Done when" in one command: exit 0, 24 files, 286 passed, 1 skipped. The two region files also under `ERP_TEST_ENV=split`: exit 0.
- `packages/jobs`, `packages/server/test/regions`, `packages/server/test/background`, `isolation/queue.test.ts`, `record-jobs/commands-sweep.test.ts`: exit 0,
  346 passed, 3 skipped.
- `node tools/checks/region-sweeps.mjs`: exit 0 (513 files; run before the changes, and again inside `--only check`). `pnpm check:selftest`: the three fixtures fail as expected.
