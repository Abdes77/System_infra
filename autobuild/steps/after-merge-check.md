# After the merge: check the names in the later briefs

A prompt, not a step. Started by the orchestrator after `main` (with TS6A and T11F) was merged into `claude/final-build-ts6d`,
while the run is paused and before `ab.mjs resume`. Agent: one, `sonnet` at `medium`, read only (it changes no file).
The orchestrator then has the corrections made (`opus`, `high`) in the briefs and runs `node autobuild/ab.mjs replan`.

---

You check names, you change nothing. Repository: /home/user/System_infra. Read the briefs `autobuild/steps/TS6DS01a.md`,
`TS6DS01b.md`, `TS6DS07*.md`, `TS6DS08b.md`, `TS6DS09.md`, `TS6DS10b.md`, `TS6DS10c.md`, `TS6DS11*.md`, `TS6DS12.md`,
`TS6DS13*.md`, `TS6DS14.md`. For every file path, function, type, table, SQL function, script and test helper they expect to
exist already (not what an earlier TS6D step creates), find it in the code and compare name, path and signature.

Confirm first, and quote the file and line of each:

| Name | Expected |
| --- | --- |
| `hosting.enter(uuid, text, bool)`, `hosting.set_state(uuid, text, text)` | tenant `3001`; a null state deletes the row; lock key `erp:hosting:<tenant>` |
| `TenantMovedError`, `TenantMovingError`, `TenantNotHostedError`, `DatabaseMismatchError`, `DatabaseEntry` | `packages/db/src/contract.ts` |
| `listDatabases`, `databaseUrl(id, role, env)`, `tenantDatabaseIds(opts)` (a promise) | `packages/db/src/registry.ts`; `databaseUrl` not exported from `@erp/db` |
| the environment's own list of ids | `configuredDatabaseIds` (was `tenantDatabaseIds` in `change-feed.ts`) |
| `openTenantPool`, `endTenantPools` | `packages/db/src/tenant-db.ts` |
| triggers `tenants_place`, `tenants_route_guard` | platform `3002`; the second raises `DATABASE_NOT_ACTIVE`, `DATABASE_IN_USE` |
| target `multi`, `multiEnv()`, `createMultiTenant(env, id)`, `createScratch`, `mainTenantAt` | `packages/db/test/multi.ts`, `packages/db/test/registry/scratch.ts` |
| `hostingRefusal`, `TENANT_MOVING_RETRY_SECONDS` | `packages/server/src/middleware/hosting.ts` |
| `purgeOrder`, `purgeTenantBatch(tenantId, table, limit)` | `packages/db/src/purge.ts`; the second acts in the tenant's current database |
| `tenant_fn.purge_order()`, `tenant_fn.purge_tenant_batch(uuid, text, int4)` | tenant `1135` |
| `platform.tenant_operations`, `platform.archive_runs` | platform `1130` |
| `hasOpenRestoreRun`, `deleteTenant` | `packages/server-admin/src/lifecycle/delete.ts` |
| the archive's tenant list by `database_id`; `finishArchiveRuns`; `deletionsOf` | `packages/server-admin/src/lifecycle/archive.ts`, `packages/db/src/archive-drop.ts` |
| `defineAlertRule`, `LIFECYCLE_RULES`, `rulesPart([...])` | `packages/server-admin/src/fleet/`, `lifecycle/alert-rules.ts` |
| `rebuildPointers({ tenantId, role })`, `rebuildEnv` | `packages/jobs/src/rebuild.ts`, `tools/jobs/rebuild.ts` |
| `jobs.workers` (`kind`, `seen_at`) | tenant `0201`; owner `erp_migrator`, no row-level security |
| lock name `erp:online:meta` | `packages/db/src/online.ts` |

Answer with one table: brief, line, name as written, "as expected" or the right name with file and line. List only rows that
differ after the table above, then the count of names checked. No advice, no other findings.
