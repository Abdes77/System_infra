STATUS: DONE

# TS7BS13 · Loops over databases stay in the deployment's region

- Lists: `localDatabaseIds` (`packages/db/src/region-sweep.ts`, exported by `@erp/db`) and `localDispatchIds` (`packages/db/src/queue.ts`, exported by `@erp/db/queue`). The drain, the worker, `feed-expire` and `queueFacts` use them.
- Role check: `assertSafeDbRole('client')` leaves out a named database whose listed region is served elsewhere, and in a regional deployment also checks the client's sealed credential of every database it serves. Its one `check` got an optional third parameter, the connect limit in seconds.
- Check `region-sweeps`: also the three database lists, except `dispatchDatabaseIds` in `packages/jobs/src/testing.ts`.
- New tests: `packages/db/test/regions/{role-safety,local-databases}.test.ts`, `packages/jobs/test/region-databases.test.ts`, `packages/server/test/regions/database-loops.test.ts`; helpers `packages/db/test/regions/recording.ts` (records the clients of `postgres`, their statements, and `openQueue`) and `packages/server/test/regions/cron-run.ts` (one whole cron call).

Verify: exit 0 in 1278 s

## Done when

1. `pnpm verify`: one full run in the background, nothing beside it, on the final code: "Test Files 1626 passed | 26 skipped", "Tests 66365 passed | 48 skipped", `verify: ok in 1277.9 s`.
2. `pnpm test packages/server/test/regions/database-loops.test.ts`: exit 0, 5 passed. The whole cron route, own jobs and own drain. `eu`: no client, statement or queue on `na1`, its own tenants visited, its job run, the feed of `main` expired, no sealed credential asked for. `na`: no tenant pool and no queue on `main`, its queued job run, the feed of `na1` expired, cursors `cron.sweep.na` and `feed.expire.na` written and those of `eu` unchanged. Also: no database at all, an unreadable list, a `na1` credential that does not open, the readiness facts.
3. `pnpm test packages/jobs/test/region-databases.test.ts`: exit 0, 7 passed. Worker and drain open `main` in `eu`, `na1` and `ca1` in `na`, all three as admin, although each environment names all three dispatch URLs. Without a database the worker waits and the drain answers `ran: false`; an unfit `APP_REGION` opens nothing, with one line that does not hold the value.
4. `pnpm test packages/db/test/regions/role-safety.test.ts`: exit 0, 12 passed: every case the brief names. "Unreachable" is tested with a port that refuses and with one that takes the connection and never answers. `pnpm test packages/db/test/role-safety`: exit 0, 11 passed, file unchanged.
5. `pnpm test packages/server/test/isolation/regions.test.ts`: exit 0, 6 passed, 1 of them new (`regions: a sweep names no tenant of the other region, ...`).
6. `pnpm test packages/jobs/test/drain.test.ts packages/jobs/test/worker.test.ts`: exit 0, 16 passed. `pnpm test packages/server/test/feed packages/server/test/health packages/server/test/background/cron-drain.test.ts`: exit 0, 102 passed. None of these files changed.
7. `pnpm check:selftest`: exit 0, "region-sweeps/direct-databases fails as expected", "region-sweeps/direct-dispatch fails as expected", 214 fixtures. docs/DECISIONS.md has the `- TS7BS13: ` lines, among them the fallback list and the North American drain without a worker.

Also run:
- With the region filter taken out on purpose, 17 of the 30 tests in the four files of items 2 to 5 failed; the code was then restored, before the full verify.
- `packages/db/test/regions/local-databases.test.ts`: exit 0, 6 passed.
- `ERP_TEST_ENV=split` over the changed test folders: exit 1, 522 passed, 3 failed, all in `packages/server/test/health/ready-route.test.ts` ("a queue whose reads never answer...", "lag is the oldest wait...", "a rejected queue read..."). They expect one queue and the split run has two. The same three fail there with `facts.ts` as it was before this step, so I left that file, which this step may not change. The full verify does not use the split databases.
- Not run: the slow tests, `test:contract` on its own, `kpi:*`.

Flaky: none

Deviations:
1. `localDispatchIds` is in `queue.ts`, not `region-sweep.ts`: it filters `dispatchDatabaseIds`, and the main entry of `@erp/db` never loads pg-boss. It has a second parameter, the role (default the process role): the check closes `dispatchDatabaseIds` to the drain and the worker, which also run as admin.
2. Files outside "Owns": `queue.ts` (above, and item 3), `change-feed.ts` (`configuredDatabaseIds` takes a role, default `client`).
3. `assertDispatchConfigured` no longer refuses a regional deployment without a dispatch URL, else the drain, the worker and `apps/worker` would throw where the brief says they answer `ran: false` or wait. The control plane is refused as before.
4. The control plane's deployment whose environment names only `main` reads no list for the drain, the readiness queues and the role check: `main` is its own database.
5. In a regional deployment the role check also leaves out a named `main` (listed region `eu`) and an id without a row, as the guard does. The brief's "nothing else is left out: `main`" I read as the `eu` deployment. Under an unfit `APP_REGION` every named database is checked.
6. A registry database gets 3 seconds to connect in the role check; the driver's 30 would outlast the 5 seconds of the readiness route and take the app down. Several databases that do not answer at once can still outlast it.
7. The check looks for the names, not only for calls, so an alias or a function handed on is found.
8. The exports test is `packages/db/test/write-path/exports.test.ts` (one entry added).

For the reviewer, one minute of each cron:
- EU: the drain opens only served dispatch ids; the sweep takes `sweep_region_tenants('eu')`; `feed-expire` asks for the databases of `eu` only, so no credential of `na` is opened. Every client tenant pool passes the guard of TS7BS12.
- North American: the same with `na` and `ca`. It does reach the platform database in the EU (list, cursors, sweep, billing), by design until TS7E.
- What is left: with an unreadable list the dispatcher opens every dispatch URL the environment names, and it has no guard. An environment that names another region's dispatch URL would reach that database then. The brief accepts this; it is in docs/DECISIONS.md.
- The worker reads its list once, at the start. If a named dispatch id gets its registry row later, a regional worker must be restarted; the drain sees it within a minute or so.

Skipped: none. Rule 14: no search, nothing generic was written. No screen, so nothing for `autobuild/UI_DEFERRED.md`.

For docs: ARCHITECTURE: client code loops over `localDatabaseIds({ role, env })` of `@erp/db` and `localDispatchIds(env, role)` of `@erp/db/queue`; `assertSafeDbRole('client')` checks the databases its region serves, in a regional deployment through the registry. HOWTO, "Loop over tenants or databases in client code": those two, `sweepLocalTenants`, `regionCursor` and the check `region-sweeps` (names `tenantDatabaseIds`, `configuredDatabaseIds`, `dispatchDatabaseIds`). RUNBOOK: log lines `regions.list_failed {role, code, message}` (the ids of the environment are used), `regions.unfit` (no database is served), `db.role_unchecked {id, code, message}` (the role of that database was not checked); a regional environment must name only dispatch URLs of its own databases; restart a regional worker after a database is added; a regional deployment without a worker runs its jobs through its own cron. The header of `apps/worker/src/main.ts` still says the worker refuses to start without the queue's URL; in a regional deployment it now waits.
For HUMAN_TODO: none
For THREAT_MODEL: scheduled work of one region opens no connection to another region's tenant database and no sealed credential of it. What remains: when the registry's list cannot be read, the dispatcher uses every dispatch URL of its environment, unguarded, so an environment must not name another region's; and a regional database whose role could not be checked is logged, not refused.
