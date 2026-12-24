STATUS: DONE

# TADMS05a · Tasks

Built in lane 6: no `save` and no line about the full run; both are the orchestrator's (`/var/tmp/tadm-lanes/RULES.md`). The work is uncommitted.

## Done when

- **Both `db:migrate` commands twice without a change.** 4122 was applied to lane 6's two databases when the lane was brought back up (20:46 UTC); the review then changed it and applied it again (sha256 `956b0b54…`, the same as in both `meta.schema_migrations`). After that `pnpm db:migrate` and `pnpm db:migrate --target test`, twice each: `migrate: ok, 0 file(s) applied`. The file also applies to a database at 4121: run in a rolled-back transaction after dropping what 4122 made, exit 0; and in every scratch template.
- **`packages/db/test/ads-tasks.test.ts`**, in a scratch database, as `erp_client`, time only by `p_now`:
  - 20 puts at once: one row, `count` 20, the params of one of them, `last_at` the latest instant given.
  - A put with null keeps the params that stand; a new task then has `{}`. Two subjects are two tasks.
  - The end of a task and a new put make a new row, also when the put meets the open transaction of the end and waits for it.
  - The open task is unique with a null tenant and a null platform, through the function and for direct writes.
  - Cases M1-8 and M7-2. Every check of the table refuses a bad row by its name.
  - `erp_client` gets 42501 on the table for all four verbs.
- **Deletion of A leaves B's rows and tasks without a tenant**: `export-delete.test.ts`, the test of TADMS05a, with the real `deleteTenant`; A's tasks go, open and done, and its id is `TENANT_NOT_FOUND` afterwards.
- `tadm-checks.mjs tests` on the five files of the plan: 678 passed, exit 0. `attacks --step TADMS05a`, `free`, `contract`: exit 0.
- `pnpm test packages/db`: 110 files, 3098 tests passed, exit 0 (third run, see "Red runs").
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2569 cases, 0 failed; …)` (second whole run, see "Red runs").
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code. `scope TADMS05a`: run after this report.
- Besides: `packages/server-admin/test/restore` and `test/export-delete`: 146 passed.

## Red runs

- `pnpm test packages/db`, first run (typecheck beside it, load about 20): four files failed on time limits only: `resolve-tenant-domain`, `storage-default`, `contract/sql-isolation`, `migrate/online`. The four files alone: passed.
- Second run: 13 tests failed, among them 5 of `ads-slots.test.ts`. The server ran out of connections (263 refusals in its log at 21:27). **My test had a part in it**: it opened 20 connections and kept them to the end of the file, beside the 50 of `ads-slots.test.ts`, with a limit of 100. Mended: 8 connections, closed at once, all 20 puts sent before the first answer. Third run green. `ads-slots.test.ts` still takes half of the server's connections for a moment.
- `pnpm kpi:k1 --gate`, first run (two folders of `server-admin` beside it, high load): 1 of 2569 cases failed. **Which case is not known**: the command deletes its report (the review found it: `TADMS05a.review.md`, "K1"). Afterwards the same suite passed twice whole (2569 of 2569): once by `pnpm test:contract packages/server/test/isolation`, once by the gate command. The cause is not proven. A lead: at 21:24:48 UTC, inside that run, the server's log (which all lanes share) has a deadlock in an `erp_test` between `tenant_fn.purge_tenant` (at `tenant.config_state`) and `delete from tenant.config_draft_entries where tenant_id = $1::uuid`. Neither statement is of this step or touches `platform.ads_tasks`.

Rule 14: nothing generic to look for (one row per task, tenant isolation). Used what exists: the pattern of 4121, `platformApi`, `packages/db/test/dated/scratch.ts` (the scratch template), `managedCase`, the world and registry of the isolation suite.

Provides: `platform.ads_tasks` (Drizzle `adsTasks`), the types `AdsTask` (`{ code, platform, params }`), `AdsTaskFor` (`'staff' | 'tenant'`) and `AdsTaskAnswer` (`'allow' | 'refuse' | 'again' | 'give_up'`), exported by `packages/db/src/contract.ts`, and three methods of `platformApi()`, `now` an ISO text:
- `ads_task_put(platform | null, tenantId | null, forWhom, code, params | null, subject, now): Promise<void>`; throws `TENANT_NOT_FOUND`
- `ads_task_end(platform | null, tenantId | null, code, how | null, subject, now): Promise<boolean>`
- `ads_tasks_of(tenantId): Promise<AdsTask[]>`, the oldest first
- For whoever writes the table directly (TADMS23b, TADMS26, `ads_look_end` of TADMS05b): `done` needs `done_at`; `done_by`, `answer` and `note` stand only on a done task; the open one is unique by `ads_tasks_open_key`, an index on expressions, so `on conflict` must name `(coalesce(tenant_id, zero uuid), coalesce(platform, ''), code, subject) where state = 'open'`.

Deviations:
- `done_by` (design 7) is there; no function sets it, only staff's direct writes do.
- An index on `tenant_id` besides the one Q41.1202 names: the unique index stands on `coalesce(tenant_id, …)` and does not serve the deletion, the foreign key or `ads_tasks_of`.

Also changed: `packages/server-admin/test/export-delete/ads-tasks-races.test.ts` (new, by the review: the real `deleteTenant` against `ads_task_put` and `ads_task_end`). `autobuild/kpi.json` was written by `pnpm kpi:k1`.

Skipped: none.

Lines for docs/DECISIONS.md:
- TADMS05a: `p_how` of `ads_task_end` is stored as `answer`; null means the task ended by itself. `done_by` and `note` are written by the staff app, which reaches the table directly.
- TADMS05a: `ads_task_put` refuses (23514) an open task that is for somebody else: whom a task is for is not part of its key, and params written for staff would otherwise appear in the tenant's list.
- TADMS05a: `ads_task_put` takes a closed tenant (work is left after it closed) and answers `TENANT_NOT_FOUND` only for one that is not there. Like `ads_task_end` it locks the tenant's row (`for key share`) before the task, the order of `deleteTenant` (corrected by the review; without the lock two calls in one transaction could deadlock with the deletion).
- TADMS05a: no row of `platform.ads_tasks` may have the zero uuid as its tenant: it stands for "no tenant" in the unique index. A put with it is answered `TENANT_NOT_FOUND`.

Lines for autobuild/FINDINGS.md:
- TADM-F9: see `TADMS05a.review.md`, which found the cause and has the line to copy.

Verify: exit 0 in 1626 s (1565 test files, 59914 tests)
