# TS7BS13 · Loops over databases stay in the deployment's region (needs main with TS6A, TS7A, TS6B)

**Needs TS6A, TS7A and TS6B in `main`, and `main` merged into this branch.** First run
`ls packages/db/src/registry.ts packages/db/src/registry-write.ts tools/db/create.mjs tools/deploy/regions.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were read on those tracks' branches (TS6B: partly in
its plan only) before the merge; where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

The drain pass, the worker, the feed's expiry and the readiness facts touch only databases of the regions the deployment serves: an EU cron makes 0 statements on a North American database, and the North American cron runs its own database's jobs without knowing a `main`. A regional deployment also checks its role on the databases it serves, as the EU checks `main` (Q31.44, database half; design 2.19).

## Read

- packages/db/src/region-sweep.ts, packages/db/src/regions.ts (`servedDatabaseRegions`), packages/db/src/registry.ts (`tenantDatabaseIds`: ids of the environment are always in its answer, whatever `region` says), packages/db/src/queue.ts (`dispatchDatabaseIds`, `openQueue`)
- packages/jobs/src/drain.ts lines 100 to 215, packages/jobs/src/worker.ts lines 195 to 215 and 345 to 370 (with track TS6C in main: its list of lanes instead), packages/server/src/feed/expire-job.ts, packages/server/src/health/facts.ts lines 150 to 185
- packages/db/src/role-safety.ts (`assertSafeDbRole`, `assertSafeDbRoleAt`); packages/db/test/regions/two-regions.ts; packages/server/test/regions/loops.test.ts; tools/checks/region-sweeps.mjs

## Owns

- packages/db/src/region-sweep.ts, packages/db/src/role-safety.ts, packages/db/src/index.ts and exports.test.ts (own lines); the four loop files above
- packages/server/test/regions/database-loops.test.ts, packages/jobs/test/region-databases.test.ts, packages/db/test/regions/role-safety.test.ts (new); packages/server/test/isolation/regions.test.ts (one case); tools/checks/region-sweeps.mjs with two fixtures; docs/DECISIONS.md

## Do not change

- packages/server-admin/** (staff code reaches every region), `tenantDatabaseIds` itself, the existing cases of drain.test.ts, worker.test.ts, expire-job.test.ts

## Interfaces

- `servedDatabaseIds(opts?: { role?: DbRole; env?: Env }): Promise<string[]>`: `tenantDatabaseIds({ region })` once per region of `servedDatabaseRegions(appRegion(env))`, joined, then without the ids of the environment whose listed region is not served (an id without a row stays in the control plane's deployment, as TS7BS12 says). Never unfiltered first: that opens the sealed credential of every database, and one that does not open would take the whole list down. Role `admin`: `tenantDatabaseIds` as it is.
- `servedDispatchIds(env?): Promise<string[]>`: `dispatchDatabaseIds` (or what replaced it) filtered the same way; the registry is read as `client`, because `erp_dispatch` reaches no platform database.
- The list cannot be read: one log line `regions.list_failed` and the ids the environment names, as the feed's expiry does today. Those are this deployment's own databases by configuration (docs/RUNBOOK.md); the guard of TS7BS12 still refuses a tenant of another region.
- `drainOnce` and `startWorker`: default list `servedDispatchIds()` for role `client`, all ids for `admin`; a given `databaseIds` stays as given. A deployment with no database yet answers `ran: false` or waits; it does not throw. `feed-expire` and `queueFacts` use the served lists.
- `assertSafeDbRole('client')` in a regional deployment also checks the opened credentials of `servedDatabaseIds()` with `assertSafeDbRoleAt`: such a deployment names no tenant URL, so today only the platform connection is looked at. An unsafe role refuses, as for `main`; a database or list that cannot be reached is one log line, not a refusal, so no app stays down for it. In the EU nothing changes.
- The check `region-sweeps` also fails on `tenantDatabaseIds(`, `configuredDatabaseIds(` and `dispatchDatabaseIds(` in its four folders (the fallback in expire-job.ts moves into region-sweep.ts). Fixtures `direct-databases`, `direct-dispatch`.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS13: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/server/test/regions/database-loops.test.ts`, with a recording mock of `postgres` and the whole cron route (drain on): the `eu` run makes 0 connections to `na1`, handles its own tenants, expires the feed of `main`; the `na` run makes 0 connections to `main`'s tenant database, runs a job queued for its tenant, expires the feed of `na1`, writes its own cursors; no database at all; an unreadable list; a `na1` credential that does not open leaves the `eu` run whole, and the `eu` run opens none of region `na`
- `pnpm test packages/jobs/test/region-databases.test.ts`: the worker opens only the served lanes; the admin role all
- `pnpm test packages/db/test/regions/role-safety.test.ts`: with `APP_REGION=na` a `na1` credential of a table owner or a role that bypasses row security is refused, a missing key or an unreachable `na1` is logged only; `eu` as before; `pnpm test packages/db/test/role-safety` passes unchanged
- `pnpm test packages/server/test/isolation/regions.test.ts`, a new case `regions: …`: `sweep_region_tenants('na', …)` names no `eu` tenant and the other way round; one whole `eu` cron run makes 0 statements on `na1`, one `na` run none on `main`'s tenant database; neither moves the other's cursors nor takes its billing notices
- `pnpm test packages/jobs/test/drain.test.ts packages/jobs/test/worker.test.ts` and `pnpm test packages/server/test/feed packages/server/test/health packages/server/test/background/cron-drain.test.ts` pass unchanged
- `pnpm check:selftest` proves the new fixtures; docs/DECISIONS.md: the fallback list; that a North American deployment without a worker runs its jobs through the drain of its own cron

## Out of scope

Queue credentials from the registry (track TS6C); staff loops. Rule 14: nothing generic.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Walk through one minute of the EU cron and one of the North American: name every statement that could reach the other region.
