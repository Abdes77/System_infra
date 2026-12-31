# TS7BS13 · Loops over databases stay in the deployment's region

**Needs tracks TS6A and TS7A, both merged into this branch** (97c0c027 and 3e2d258f), and TS7BS12 done. First run
`ls packages/db/src/region-scope.ts packages/db/src/region-sweep.ts packages/db/test/regions/two-regions.ts packages/db/src/role-safety.ts`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were compared with the merged code on 23 December 2026 (autobuild/reports/TS7B-name-check.md); where the code differs all the same, the code wins and the difference goes under "Deviations".
**Track TS6B is not in this branch and this step does not wait for it.** Build nothing its plan builds: `packages/db/src/{registry-write,migrate-targets,versions,create}.ts`, `packages/db/src/hosts/**`, `tools/db/{create,versions}.mjs`, `pnpm db:migrate --all`; TS7BS16b joins the two.

## Outcome

The drain pass, the worker, the feed's expiry and the readiness facts touch only databases of the regions the deployment serves: an EU cron makes 0 statements on a North American database, and the North American cron runs its own database's jobs without knowing a `main`. A regional deployment also checks its role on the databases it serves, as the EU checks `main` (Q31.44, database half; design 2.19).

## Read

- packages/db/src/region-sweep.ts, packages/db/src/regions.ts (`servedDatabaseRegions`), packages/db/src/registry.ts (`tenantDatabaseIds`: ids of the environment are always in its answer, whatever `region` says), packages/db/src/queue.ts (`dispatchDatabaseIds`, `openQueue`)
- packages/jobs/src/drain.ts lines 100 to 215, packages/jobs/src/worker.ts lines 195 to 215 and 345 to 370 (track TS6C is not in this branch: its list of lanes is joined when it comes), packages/server/src/feed/expire-job.ts, packages/server/src/health/facts.ts lines 150 to 185
- packages/db/src/role-safety.ts (`assertSafeDbRole`, and its private `check` and `unsafeReason`, which take URLs); packages/db/test/regions/two-regions.ts; packages/server/test/regions/loops.test.ts; tools/checks/region-sweeps.mjs

## Owns

- packages/db/src/region-sweep.ts, packages/db/src/role-safety.ts, packages/db/src/index.ts and exports.test.ts (own lines); the four loop files above
- packages/server/test/regions/database-loops.test.ts, packages/jobs/test/region-databases.test.ts, packages/db/test/regions/role-safety.test.ts (new); packages/server/test/isolation/regions.test.ts (one case); tools/checks/region-sweeps.mjs with two fixtures; docs/DECISIONS.md

## Do not change

- packages/server-admin/** (staff code reaches every region), `tenantDatabaseIds` itself, the existing cases of drain.test.ts, worker.test.ts, expire-job.test.ts

## Interfaces

- `localDatabaseIds(opts?: { role?: DbRole; env?: Env }): Promise<string[]>`: `tenantDatabaseIds({ region })` once per region of `servedDatabaseRegions(appRegion(env))`, joined, then without the ids of the environment whose listed region is not served (an id without a row stays in the control plane's deployment, as TS7BS12 says). Never unfiltered first: that opens the sealed credential of every database, and one that does not open would take the whole list down. Role `admin`: `tenantDatabaseIds` as it is.
- (The names: as `sweepLocalTenants`. Not `servedDatabaseIds`: TS6B's staff code gives that name to another list, the databases in state `active` or `draining`.)
- `localDispatchIds(env?): Promise<string[]>`: `dispatchDatabaseIds` filtered the same way; the registry is read as `client`, because `erp_dispatch` reaches no platform database.
- The list cannot be read: one log line `regions.list_failed` and the ids the environment names, as the feed's expiry does today. Those are this deployment's own databases by configuration (docs/RUNBOOK.md); the guard of TS7BS12 still refuses a tenant of another region.
- `drainOnce` and `startWorker`: default list `localDispatchIds()` for role `client`, all ids for `admin`; a given `databaseIds` stays as given. A deployment with no database yet answers `ran: false` or waits; it does not throw. With an `APP_REGION` that is unfit (`appRegionProblem`) the lists are empty and one log line gives that text, never the value: today such a worker drains whatever dispatch URLs it was given (review of TS7BS02).
- `feed-expire` and `queueFacts` use the local lists. Since TS6A `feed-expire` lists the registry's databases of **every** region (`tenantDatabaseIds({ role: 'client' })`), so a deployment that holds the credential expires another region's feed; this closes it. The header of expire-job.ts and the comment of its option `databaseIds` say "for the whole installation": correct them.
- `assertSafeDbRole('client')` in a regional deployment also checks the client credential (`databaseUrl(id, 'client')`) of each id of `localDatabaseIds()`, one by one, with the private `check` of the same file: such a deployment names no tenant URL, so today only the platform connection is looked at. An unsafe role refuses, as for `main`; a database or list that cannot be reached is one log line, not a refusal, so no app stays down for it.
  **In every deployment** `assertSafeDbRole('client')` also leaves out an id of the environment whose listed region is not served here: today an EU deployment whose environment names a North American database connects to it at start-up and from the health routes (role catalog only; autobuild/reports/TS7BS12.review.md, "assertSafeDbRole"). Such an id is one the guard refuses to the client anyway. Nothing else is left out: `main`, every id of a served region, an id without a row in the control plane's deployment, and all of them when the list cannot be read or `databases_list` does not exist yet, are checked and refuse as before; the platform connection always. `assertSafeDbRole('admin')` stays as it is. Put the code inside or right above `assertSafeDbRole` and export nothing new: TS6B appends an exported `assertSafeDbRoleAt` at the end of this file for its own commands (it is on its branch), and TS7BS16b looks that both use the one `check`.
- The check `region-sweeps` also fails on `tenantDatabaseIds(`, `configuredDatabaseIds(` and `dispatchDatabaseIds(` in its four folders (the fallback in expire-job.ts moves into region-sweep.ts). `packages/jobs/src/testing.ts` is a test helper and calls `dispatchDatabaseIds`: the check leaves out exactly that file, by name and with the reason. Fixtures `direct-databases`, `direct-dispatch`.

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
- `pnpm test packages/db/test/regions/role-safety.test.ts`: with `APP_REGION=na` a `na1` credential of a table owner or a role that bypasses row security is refused, a missing key or an unreachable `na1` is logged only; under `eu`, with a recording mock: an environment that names `na1` makes 0 connections to it, an unsafe role on `main`, on an `eu` id and on an id without a row is refused as before, and with an unreadable list every id is checked; `pnpm test packages/db/test/role-safety` passes unchanged
- `pnpm test packages/server/test/isolation/regions.test.ts`, a new case `regions: …`: `sweep_region_tenants('na', …)` names no `eu` tenant and the other way round; one whole `eu` cron run makes 0 statements on `na1`, one `na` run none on `main`'s tenant database; neither moves the other's cursors nor takes its billing notices
- `pnpm test packages/jobs/test/drain.test.ts packages/jobs/test/worker.test.ts` and `pnpm test packages/server/test/feed packages/server/test/health packages/server/test/background/cron-drain.test.ts` pass unchanged
- `pnpm check:selftest` proves the new fixtures; docs/DECISIONS.md: the fallback list; that a North American deployment without a worker runs its jobs through the drain of its own cron

## Out of scope

Queue credentials from the registry (track TS6C); staff loops. Rule 14: nothing generic.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Walk through one minute of the EU cron and one of the North American: name every statement that could reach the other region.
