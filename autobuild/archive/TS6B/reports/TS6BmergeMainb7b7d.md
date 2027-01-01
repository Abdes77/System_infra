# TS6B: merge of main b7b7de539b (TSI1, TIP1, TVSP2)

Merge commit 6a8f2d763d, parents 90a40cdd16 and b7b7de539b; the repair and this report are the commit after it. Not pushed, `ab.mjs` did not run, no full `pnpm verify`. No independent review yet.

## Joined

Looked at main's changes since e7da8fba17 in `packages`, `tools`, `apps`: by search for tenant connections, lists of databases, sweeps, the login of the queue and platform functions; read whole: the tick, the automations' queue pass, results job and migrations 4400 to 4402. Not read line by line: the screens, `industry-packs`, the KPI scripts, the test-time changes. `.github` did not change on main's side.

## Repaired

**The hourly pass of `automations.results`** (`packages/server-admin/src/automations/queue-results.ts`), the only place that did not fit. It opened the queue through `jobsQueueOf` and sent the job itself, behind `dispatchConfigured()`. On this branch `jobsQueueOf` only reads figures, and the staff project has no login of the queue.

- It now writes the event `job.automations.results` in the tenant's own database, as `erp_admin` through `commitChange`; the worker of the tenant's region dispatches it.
- It no longer asks `dispatchConfigured()`, so it also works in a staff project without that variable.
- While such an event waits, no second one is written, for a day at most. The queue's own key did this before.
- Its own touch of the database is gone: every write touches.
- An error that concerns one tenant (`TENANT_*`: gone, being moved) no longer stops the others of the same database for that pass.

Also: an entry in the source guard `logged.test.ts`, a sentence in `docs/ARCHITECTURE.md`, a line in `docs/DECISIONS.md`.

Nothing else needed a repair. `automation_units` is in `TENANT_TABLES`, the export columns and the restore list; the two platform tables that name a tenant are in the deletion and in `RESTORE_OUTSIDE`; the three functions are in `client-role.extras.json` and the isolation inputs. No frozen file changed on both sides, so no merge record line.

## For the reviewer

1. Isolation: a new direct `getTenantDb(tenantId, 'admin')` in the fleet tick, no staff request, exempt in `logged.test.ts` like the experiments part. It reads whether an event waits and writes one audit row (`automations.results.queue`) and one event. It reaches tenants of every region, as staff code does; nothing about the client's region guard changed.
2. Each queued job now leaves an audit row without a user in the tenant's own log, at most one an hour while a unit of a trial is due. Before, there was none.
3. An event whose job failed for good stays open and holds back the hourly pass for that tenant for up to a day; the daily schedule still runs.
4. Permissions (main's, unchanged): `automations.read` and `automations.manage`, seeded for `owner` only. Three new functions of `platform_api` for `erp_client`: `automation_state`, `automation_content`, `automation_totals_put`; they trust the caller with the tenant id, as the older ones do.

## Checks

`pnpm typecheck`, `pnpm lint`, `pnpm check`, `ts6b-checks.mjs frozen`, `ci` and `hourly`: exit 0.

| Tests (none failed) | Files | Tests | Skipped |
| --- | --- | --- | --- |
| automations (packages, server, staff, screens, KPI, check); server-admin fleet, jobs, databases, cron, tenant-access, coverage, gate, overrides, export-delete, playbooks, rollouts; packages/jobs; db regions, registry, security, platform, queue; api-contract-admin; tools/seed; server jobs, knowledge, lifecycle-sweep | 230 | 4526 | 1 file, 3 tests in all |
| server isolation and regions; the whole of packages/db/test; server-admin automations, lifecycle, experiments, revenue, payments-cancel, tenant-access; tools/test | 399 | 11765 | 1 file, 1 test |

I did not look up which tests were skipped; I skipped none. New cases, in `queue-results.test.ts`: without any login of the queue, once while it waits, dispatched and queued again after it ended, one tenant being moved. New file `queue-results-region.test.ts`: event and pointer land in the right database, on two real databases of `eu` and `na`. Main's cases "touches each database" and "does nothing without the dispatch URL" are gone with what they tested.

Not run: the slow files, split mode, the browser suites. `db:migrate` on the test target names six generated databases without a credential (`dbflt…`, `rgflt…`): rows of the local registry that I did not trace; no test failed because of them.
