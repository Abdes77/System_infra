# Inventory of track T12H: every use of `erp_admin` in a tenant database

Taken from the code at `b069e2035` (24 December 2026) and checked against an independent security
reading of the same code. Paths are relative to the repository; line numbers are those of that
commit. A step is written without the prefix `T12H`. Each builder searches again before editing
(`grep -rnE "getTenantDb\(|snapshotTenantDb\(|openTenantPool\(|'admin'"`): the code wins.

The spec's three ways cover part of the request paths: the rollout tick, `platform.tenant_config_state`
and the support sign-in. Exports, deletions and restore runs go through the queues they already have.
The rest goes through the **staff task** (S07a): the request writes one row in
`platform.staff_tenant_tasks`, a runner does a closed list of kinds through the reach of the database,
the request waits a few seconds for the answer. No new power for the staff API, no free text or SQL
in a task, one place that writes the tenant's log row first.

## Count

| Class | Lines |
| --- | --- |
| Request handler | 28 |
| Tick or worker (server-admin, apps/admin) | 29 |
| Shared packages used by ticks (`packages/db`, `packages/jobs`) | 13 |
| Grant, default privilege or policy | 9 |
| Tool or test | 14 |
| Looked at, stays | 4 |
| All | 97 |

## Request handler

| File:line | What | Who calls it | Where it goes | Step |
| --- | --- | --- | --- | --- |
| `packages/server-admin/src/procedures/tenants.ts:252` | `getPublished(getTenantDb(id,'admin'))`: version and pins of one tenant | `tenants.get` | state table | S06 |
| `packages/server-admin/src/procedures/templates.ts:165` | the same, per tenant of a page: pin counts | `templates.versions` | state table | S06 |
| `packages/server-admin/src/procedures/upgrades.ts:206` | the same, per tenant of a batch; an unreadable tenant is swallowed (`.catch(() => null)`) | `upgrades.candidates` | state table | S06 |
| `packages/server-admin/src/procedures/upgrades.ts:151` | `applyUpgrade` through the opener of :41 | `upgrades.apply` | rollout tick (one-off rollout) | S10 |
| `packages/server-admin/src/procedures/upgrades.ts:134` | `planUpgrade` through the opener of :41 | `upgrades.plan` | staff task `upgrades.plan` | S10 |
| `packages/server-admin/src/procedures/upgrades.ts:181` | `rollbackUpgrade` through the opener of :41 | `upgrades.rollback` | staff task `upgrades.rollback` | S10 |
| `packages/server-admin/src/procedures/rollouts.ts:335` | `rollbackRollout` (`fleet/rollouts/control.ts:317`): up to 100 tenants inside the request | `rollouts.rollback` | one staff task `rollouts.rollback` for each tenant | S10 |
| `packages/server-admin/src/procedures/tenant-config.ts:69` | opener of six procedures (:124, :131, :139, :152, :160, :167) | `tenantConfig.*` | refusing stubs; support sign-in | S11 |
| `packages/server-admin/src/procedures/audit.ts:95` | reads the tenant's audit log | `audit.list` | refusing stub; support sign-in | S11 |
| `packages/server-admin/src/procedures/jobs.ts:369` | event back to pending, `job.retry` change | `jobs.retry` | staff task `jobs.retry` | S07b |
| `packages/server-admin/src/procedures/jobs.ts:405` | `markEventDone` | `jobs.discard` | staff task `jobs.discard` | S07b |
| `packages/server-admin/src/procedures/record-storage.ts:42` | record storage state of a tenant | `recordStorage.tenant` | staff task `recordStorage.tenant` | S08 |
| `packages/server-admin/src/procedures/record-storage.ts:21` | `loadConfigInput(tenantId)`: bare `getTenantDb` in `packages/config/src/server/loader.ts` (:136, :179, :426) | `recordStorage.tenant` | same task, scoped role | S08 |
| `packages/server-admin/src/procedures/totals-rollups.ts:129` | reads stored totals | `totalsRollups.tenant` | staff task | S08 |
| `packages/server-admin/src/procedures/totals-rollups.ts:202, :296, :318` | writes stored totals | `totalsRollups.create`, `rebuild`, `setEnabled` | staff tasks | S08 |
| `packages/server-admin/src/procedures/totals-rollups.ts:79` | `publishedConfigOf` (`packages/server/src/usage-sweep.ts`, bare `getTenantDb`) | `totalsRollups.*` | same tasks, scoped role | S08 |
| `packages/server-admin/src/procedures/experiments.ts:116 (:125, :305, :348, :377)` | opener and `lookInto`: reads a tenant's own tests | `experiments.list`, `get`, `events` (tenant tests) | staff tasks | S08 |
| `packages/server-admin/src/procedures/experiments.ts:415, :436, :466, :504` | writes a tenant's own tests | `experiments.create`, `start`, `setShares`, `stop` (tenant tests) | staff tasks | S08 |
| `packages/server-admin/src/experiments/staff-read.ts:56` | `commitStaffRead`: the note of a look in the tenant | `lookInto` | inside those tasks | S08 |
| `packages/server-admin/src/procedures/lifecycle.ts:255` | `logLink`: the tenant's log row before a file link | `lifecycle.exportLink`, `lifecycle.archiveLink` | staff task `lifecycle.link`; the link is signed after the row exists | S08 |
| `packages/server-admin/src/procedures/export.ts:44` | the tenant's log row | `tenants.export` | first slice of the export operation | S09 |
| `packages/server-admin/src/procedures/export.ts:59` | `runOperationInline`: the export itself inside the request (allowed tick file, reached from a handler) | `tenants.export` | the operation's own queue: the runner pass takes it at once, the request polls its row for 8 s | S09 |
| `packages/server-admin/src/procedures/delete.ts:88` | `runOperationInline`: the purge inside the request | `tenants.delete` | the operation's own queue: the runner pass takes it at once, the request polls its row for 8 s | S09 |
| `packages/server-admin/src/procedures/tenants.ts:348` | `provision(signupId)`: `packages/server/src/provision.ts:171,195`, bare `getTenantDb`, WRITES roles, configuration, seed | `tenants.create` | staff task `tenants.provision` | S09 |
| `packages/server-admin/src/procedures/fleet.ts:236` | `runIsolationCheck` → `fleet/isolation.ts:85-102` | `isolation.run` | staff task `isolation.run` | S09 |
| `packages/server-admin/src/restore/engine.ts:266 (from requestRun :477, :499)` | `tenantEntry`: a tenant change of the request | `tenantRestore.preview`, `start` | the run row; the runner pass writes the entry | S09 |
| `packages/server-admin/src/restore/engine.ts:266 (from cancelRun :1041, finishCancel)` | the same at a cancel | `tenantRestore.cancel` | the run row; the runner pass ends it | S09 |
| `packages/server-admin/src/tenant-access.ts:142, :162` | `staffTenantDb` itself, `staffProcessRole()` :57 | every logged request path | the log row moves to the task runner (S07a); the helper is deleted with its last caller | S12 |

## Tick or worker (server-admin, apps/admin)

| File:line | What | Who calls it | Where it goes | Step |
| --- | --- | --- | --- | --- |
| `packages/server-admin/src/config/upgrade.ts:50` | default opener `getTenantDb(tenantId)` (process role) | rollout tick; `tools/seed/index.mjs` | scoped role inside the tick; the default stays for tools | S04a |
| `packages/server-admin/src/fleet/rollouts/waves.ts:196` | bare `getTenantDb` | rollout tick | the reach of the database | S04a |
| `packages/server-admin/src/fleet/rollouts/plan.ts:435` | bare `getTenantDb` | rollout tick (planning) | the reach of the database | S04a |
| `packages/server-admin/src/fleet/health.ts:225` | `getTenantDb(id,'admin')` | fleet tick | the reach of the database | S04a, S04c |
| `packages/server-admin/src/fleet/isolation.ts:87` | `probe({ role: 'admin' })` | fleet tick; after the revoke the old probe would see nothing and pass | the reach of the database | S04a, S04c |
| `packages/server-admin/src/lifecycle/export.ts:192` | tenant reader of an export | lifecycle tick | the reach of the database | S04a |
| `packages/server-admin/src/lifecycle/delete.ts:171` | `purgeTenantData` | lifecycle tick | the reach of the database | S04a |
| `packages/server-admin/src/lifecycle/delete.ts:657` | count read | lifecycle tick | the reach of the database | S04a |
| `packages/server-admin/src/lifecycle/delete.ts:702` | `purgeTenantBatch` | lifecycle tick | the reach of the database | S04a |
| `packages/server-admin/src/lifecycle/branch.ts:232` | live reader outside a branch state | lifecycle tick | the reach of the database | S04a |
| `packages/server-admin/src/lifecycle/branch.ts:239` | `snapshotTenantDb` on a Neon branch | lifecycle tick | the reach of the database | S04a |
| `packages/server-admin/src/lifecycle/archive.ts:266` | `getTenantDb(tenantId,'admin')` | archive runs | the reach of the database | S04a |
| `packages/server-admin/src/lifecycle/archive.ts:147, :305` | dated parts of tenant databases | archive runs | the reach of the database | S04a, S04c |
| `packages/server-admin/src/lifecycle/retained.ts:113` | retained rows of a tenant | lifecycle tick | the reach of the database | S04a |
| `packages/server-admin/src/lifecycle/parts-tick.ts:93` | `maintainDatedParts` | hourly parts tick | the reach of the database | S04a, S04c |
| `packages/server-admin/src/lifecycle/alert-rules.ts:157` | `datedPartsStatus` | fleet tick, rules | the reach of the database | S04a, S04c |
| `packages/server-admin/src/experiments/close.ts:32, :45` | stops and reads a tenant's test | experiments tick | the reach of the database | S04a |
| `packages/server-admin/src/experiments/steps/mend-index.ts:34` | reads tests | experiments tick | the reach of the database | S04a, S04c |
| `packages/server-admin/src/experiments/steps/upkeep.ts:24` | reads and writes tests | experiments tick | the reach of the database | S04a |
| `packages/server-admin/src/restore/engine.ts:266 (from the job), :563` | tenant entries and live reads of a run | job `staff.tenant_restore.run` | the reach of the database | S04a |
| `packages/server-admin/src/restore/engine.ts:602, :603` | `rebuildPointers` with role `client`, then `admin`; without a `CLIENT_` URL the first silently uses the plain URL, which is `erp_admin` | the same job | one tenant role, two topic sets | S04a |
| `packages/server-admin/src/restore/engine.ts:802` | `snapshotTenantDb` at a past moment | the same job | the snapshot's own catalog decides (S03) | S04a |
| `packages/server-admin/src/restore/swap.ts:526` | the swap | the same job | the reach of the database | S04a |
| `packages/server-admin/src/restore/stage.ts:237` | the staging | the same job | the reach of the database | S04a |
| `packages/server-admin/src/restore/count.ts:92 (and :587-588 on `meta`)` | counts; reads `schema_migrations`, `online_steps` | the same job | the reach of the database | S04a |
| `packages/server-admin/src/restore/replay.ts:195` | reads `online_steps` | the same job | the reach of the database | S04a |
| `packages/server-admin/src/restore/access.ts:48` | members of the live tenant | the same job | the reach of the database | S04a |
| `apps/admin/server/worker.ts:53-75` | starts the staff queue and the four loops as `erp_admin` | staff worker | platform `admin`, tenant by reach | S04a |
| `packages/server-admin/src/app.ts:380-440` | cron route: drain, parts, fleet, rollouts, lifecycle, in the staff API's process | hosted cron, every minute | the same; what a host says without `OPS_*`: S04b | S04a |

## Shared packages used by ticks (`packages/db`, `packages/jobs`)

| File:line | What | Who calls it | Where it goes | Step |
| --- | --- | --- | --- | --- |
| `packages/db/src/tenant-db.ts:475-479` | `tenantAdminPool` | `restore.ts:43,57` | the reach of the database | S03 |
| `packages/db/src/tenant-db.ts:1175-1181` | `purgeTenantData` | lifecycle tick, `deleteTenant` of tools | the reach of the database | S03 |
| `packages/db/src/purge.ts:25-27, :53-57` | `purgeOrder`, `purgeTenantBatch` | lifecycle tick | the reach of the database | S03 |
| `packages/db/src/dated-parts.ts:499-501, :510-514` | `maintainDatedParts`, `datedPartsStatus`; the databases without an `admin` credential are left out | parts tick, alert rules, archive | the reach of the database | S03 |
| `packages/db/src/isolation-probe.ts:55, :415-421` | default role `admin`; list of roles | fleet tick, `pnpm isolation:probe` | the reach of the database | S03 |
| `packages/db/src/snapshot.ts:128, :261` | hard-coded `erp_admin` for tenant and platform snapshot | export from a branch, restore | tenant side by the snapshot's own catalog, platform side stays `'admin'` | S03 |
| `packages/db/src/snapshot-fake.ts:138` | the same in the stand-in | tests | the reach of the database | S03 |
| `packages/db/src/restore.ts:43, :57` | `restoreStagePut`, `restoreStageClear` | restore job | the reach of the database | S03 |
| `packages/jobs/src/run.ts:309, :319, :428` | ONE role for `platformApi(role)` and the tenant database | staff worker, cron drain | `tenantRole` | S03 |
| `packages/jobs/src/dead.ts:104` | the tenant change of a dead job | staff worker | `tenantRole` | S03 |
| `packages/jobs/src/rebuild.ts:119` | pointers; the topic set hangs on the role | restore job, `pnpm jobs:rebuild` | `tenantRole` and topic set apart | S03 |
| `packages/jobs/src/worker.ts:55, drain.ts:42` | role typed `client \| admin` | staff worker, cron drain | `tenantRole` | S03 |
| `packages/jobs/src/enqueue.ts:24` | a `staff.*` job is refused unless the PROCESS role is `admin` | tick code that queues staff jobs | unchanged: the process role stays `admin`; a case proves it from a scoped tick | S03 |

## Grant, default privilege or policy

| File:line | What | Who calls it | Where it goes | Step |
| --- | --- | --- | --- | --- |
| `packages/db/migrations/tenant/0001_schemas_and_protect.sql:14-15` | default privileges `arwd` in schema `tenant` for `erp_admin` | every tenant table | copied to `erp_ops` in state A, gone after the flip | S02a, S02b |
| `packages/db/migrations/tenant/0201_jobs_tables.sql:36` | policy `due_insert_admin` on `jobs.due` | `commitChange` of staff code | the step after each migrate adds `erp_ops`, the flip takes `erp_admin` out | S02a, S02b |
| `packages/db/migrations/tenant/0600_change_feed.sql:85, :87` | policies `ticks_read`, `ticks_insert` on `feed.ticks` | `commitChange` | the same | S02a, S02b |
| schemas `jobs`, `feed`, `storage`, `hosting` (0201, 0600, 0250-0252, 3001) | usage, `jobs.due` insert, `feed.ticks` select and insert, `feed.expire`, `storage.defaults`, `hosting.enter`: named by neither the spec nor the design | `getTenantDb`, `commitChange` | the same | S02a, S02b |
| `packages/db/src/migrate.ts:315-319 (`ensureMetaTables`; also from online.ts:103, generated/apply.ts:1215, generated/replay.ts:290)` | grants `meta` to `erp_admin` at EVERY run | restore only | follows the state of the database, under the fixed lock `erp:staff-reach` | S02a |
| `packages/db/migrations/tenant/3001:24,146; 3200:105; 3810:366-370` | files that GRANT to `erp_admin` | every tenant database | run in state A everywhere, before the step after each migrate: unchanged | S02a |
| `packages/db/migrations/tenant/1300, 1320, 1330, 1410, 1420, 2100, 3810, 4301, 4305` | files that REVOKE from `erp_admin` only | every tenant database | the same: that step copies the narrowed rights | S02a |
| `packages/db/migrations/platform/3000_database_registry.sql:101-103` | grants `databases_list`, `database_endpoint` to `erp_ops` only if the role exists when it runs | migrated databases | the fixed platform list, at every run | S02a |
| migrations merged later by other tracks | may name `erp_admin` or `erp_ops` | every tenant database | `staff_reach.staff_role()`, the rule in `tools/checks/migrations.mjs`, state B moves a stray right inside the file's own transaction, the KS6 case | S02a, S02b, S05, S16b |

## Tool or test

| File:line | What | Who calls it | Where it goes | Step |
| --- | --- | --- | --- | --- |
| `tools/db/lib.mjs:12, tools/db/databases.mjs` | role list, passwords, registry credentials by role | `pnpm db:setup`, `pnpm db:databases` | add `erp_ops` | S01 |
| `tools/dev/lib.mjs:89, tools/kpi/{billing.mjs:261,feed.mjs:336,jobs.mjs:67}, tools/rehearse/{upgrade.mjs:217,recovery.mjs:38,restore.mjs:32}` | role to password maps | local stacks and suites | add `ops` | S01 |
| `tools/standby/{pg-local.mjs:43,594; switch.mjs:115-118; fence.mjs:12-14; rehearse/standby.mjs:85,460}` | roles of the standby; the opening check knows two roles | standby switch | add `erp_ops` | S01; `targets.json` (`OPS_*` after a switch): S15c |
| `tools/jobs/rebuild.ts:62` | `--staff` writes pointers as `admin` | operator | `tenantRole` | S03 |
| `tools/isolation/probe.mjs:10-15` | default role `admin` | operator | default `ops` | S03 |
| `tools/db/prune-test-tenants.mjs:294, :423, :468` | `withConn('admin')`, `deleteTenant` | tests | `ops` or `migrator` | S15 |
| `tools/kpi/{experiments-child.ts:829,limits-child.ts:151}` | `withConn('admin','tenant')` | KPI suites | `ops` | S15 |
| `tools/rehearse/upgrade.mjs:1500` | calls `/api/rpc/audit/list` in mode `--archive` | `pnpm rehearse:archive` (KL5) | the tenant's own `audit.list` | S11 |
| `tools/rehearse/{restore.mjs:344,tenant-restore.ts,overrides.ts:67}, tools/perf/{lifecycle-run,rollout-run,fleet-tick-run}.ts, tools/tenant-restore/cli.ts` | run ticks or the tenant default as `admin` | rehearsals, KPIs | `ops` for ticks | S04a, S15 |
| `packages/db/src/testing.ts:151, :365, :505` | `purgeTenant`, `reportingStandInEnv`, `TempRole` | tests | `ops` added; `purgeTenant` as `ops` | S01, S03 |
| 135 test files that name `erp_admin`, 277 that pass `'admin'` to a connection helper (some on the platform) | see the security reading; the true list is found by running the suites in state B | tests | `ops` or `migrator` where the connection is a tenant database | S15 |
| `packages/db/test/contract/{write-path.test.ts:113,218,221; tenant-context.test.ts:33}, packages/config/test/contract/{helpers.ts:102; lifecycle.test.ts:357}, packages/permissions/test/contract/{role-cache.test.ts:27; enforce-write.test.ts:70}, packages/records/test/contract/store-write.test.ts:106, packages/server/test/contract/auth-hooks.test.ts:28` | FROZEN; `admin` on a tenant database (none is in the spec's list) | contract | `ops`, one record line each | S16b |
| `packages/db/test/contract/platform-api.test.ts` | FROZEN; expects exactly `erp_admin, erp_client` as grantees | contract | `erp_ops` for the fixed platform list | S02a |
| `tools/accept/suites.json:82 (`staff-access-log`)` | names the folder `test/tenant-access`, which S12 deletes | acceptance | the folders `staff-tasks` and `reach`, same limit | S12 |

## Looked at, stays

| File:line | What | Who calls it | Where it goes | Step |
| --- | --- | --- | --- | --- |
| `packages/server-admin/src/procedures/jobs.ts:139, :268` | queue overview and failures of the tenant databases as `erp_dispatch` | `jobs.overview`, `jobs.failures` | stays: another role, holds no business table; stated in the threat model, finding T12H-F1 | S19 |
| `packages/server-admin/src/procedures/support.ts` | platform rows only; `tenant.staff_access` is written by the tenant's host as `erp_client` | `support.start` | stays | - |
| `packages/server-admin/src/procedures/fleet.ts:94 (`readTenantHealth`), `platform.tenant_health`` | a platform snapshot | `fleet.*` | stays; refreshed every 15 minutes, for active tenants only, blank when unreadable, so NOT equal to `tenant_config_state` | - |
| `packages/server/src/auth/instance.ts:872, :924` | sign-in hooks of the CLIENT app | client role | stays | - |

## Facts the plan rests on

- **No table of T11E equals `tenant_config_state`** (last table above), so Q12.94 is built.
- **Numbers.** Platform taken: 1200, 1201, 1204, 1205, 1206; 1203 is promised to T12I. This track:
  1202 (state table, evidence), 1207 (staff tasks), 1208, 1209, 1210 (one-off rollouts). Tenant taken: 1200, 1210, 1215, 1220; this track: `0000_staff_reach.sql` only, the one
  number outside its block, because a later file of any number may use its function (the spec's `1230` and `1231` are not written); T12I has 1240, 1241. Online step: 1200. Look again after each merge of main.
- **New tables** get their rights in three ways: the default privileges of schema `tenant`, explicit grants, and `tenant_fn.protect`, which makes the
  policy `tenant_isolation … to public` and grants nothing.
- **No new tenant table**, so the restore manifest `TENANT_TABLES` gets no entry. The new platform tables need one line each in
  `restore/outside.ts` and in the K1 fingerprint (`isolation/whole.ts`): S01b, S07a.

## The state of a database

- A record in each tenant database, `staff_reach.record`, that only the migrator writes. **State A:** the rights of `erp_admin` are the truth and `erp_ops` is made equal after every
  migrate run. **State B:** the list of rights in the record is the truth, `erp_ops` holds it, `erp_admin` holds nothing, also not through a membership: rights are always measured in effect, never by ACL entries. Schemas and policies are read from the catalog, not from a list. A database without the record has no state.
- **One lock.** Migration files, the pass after a run, the generated phase, `ensureMetaTables`, the flip and the way back begin with the fixed advisory lock `erp:staff-reach` and the record row `for update`. In state B the list changes in the transaction that changes the rights.
- **Lists of databases** for background work come from `staffDatabaseIds()` (S03), never from one role's credentials; a database that is left out is named in the answer. Whether some host reaches a database is read from `platform.staff_reach_use` (S04b, S07a), because the staff project loses `OPS_*` once a worker host has them.
- **Claims.** Work that opens tenant databases is claimed per database id by a host that reaches it; platform-only work keeps one claim (S04c). `off` is never kept.
- A hosted database goes from A to B only by `pnpm db:ops-reach --revoke`, and back by `--give-back` (S16a). Local targets flip in their migrate run from S16b on.
- `OPS_*` stay on every staff host until all databases are in B. A primary and its standby are always in the same state (S15c, S16a).
- Every file of today runs in state A, so fresh and migrated databases end alike.
- Hosted databases are migrated before the code is deployed (`.github/workflows/ci.yml:300-320`), and `erp_migrator` may make no role there: so no migration needs the role.
- `ci.yml` and `generated-migrations.yml` pass only the platform's and `main`'s address: a further database gets its grants when it is migrated with its own.

## Answer to each point of the security reading

| Point | Where |
| --- | --- |
| 1 File-name order | S01b (the role function in the first file by name), S02a (the step in each file, the pass at the end, `order.test.ts`), S02b (after the flip), S05 (rule for new files) |
| 2 `ensureMetaTables` | S02a: follows the state; where the database also has schema `platform`, `erp_admin` keeps `meta` |
| 3 Five more schemas | S02a: read from the catalog; today `tenant`, `tenant_fn`, `lifecycle`, `feed`, `jobs`, `storage`, `hosting`, `meta` |
| 4 Policies that name `erp_admin` | S02a adds `erp_ops` to the three, the flip (S02b) takes `erp_admin` out (two of them serve `erp_client` too, so none is dropped) |
| 5 1202 before 3000 on a fresh database | falls away: no migration grants to `erp_ops`; the fixed platform list at the end of each run does |
| 6 Fallback of a missing URL; the prefix `OPS_` | S01: `ops` never falls back; only the exact names `OPS_PLATFORM_DATABASE_URL` and `OPS_TENANT_DATABASE_URL[_<ID>]` are read |
| 7 `rebuildPointers` as `client` in the staff worker | S03 (role and topic set apart), S04a (the call) |
| 8 `enqueue`, `worker`, `drain`, `rebuild`, one role for two databases | S03: the process role stays `admin`, `tenantRole` is new |
| 9 Other credentials in the staff API's process | S12: a guard refuses every tenant opening inside a request, whatever addresses exist; the rest is written in S19; findings T12H-F1, T12H-F2 |
| 10 Neon points in time from before the grant and the flip | S03: the snapshot's own catalog decides; S19: until the history window has passed such a branch still carries the old reach |
| 11 `CONNECT` through `PUBLIC`; standby checks | S01 adds `erp_ops` to the standby lists; `CONNECT` stays (it gives no table; not separable where one database holds both schemas), S19 says so |
| 12 `assertSafeDbRole` reads environment addresses only; hosted never runs `start()` | S15b: also registry databases, by the record, in effective rights; hosted meaning defined there |
| 13 The probe as `erp_admin` would pass blind | S03, S04a: runs by reach; a planted leak proves it still sees, in both states |
| 14 Databases without an `ops` credential are skipped | S03 gives the one list (`staffDatabaseIds`), S04a uses it, S04b names them in the alert, S04c claims per database, so another host does them |
| 15 `erp_admin` can queue work and make a hand-off | not closed by this track; S07a keeps the kinds closed, the rights narrow and compares with the append-only audit row; S19 states it; finding T12H-F2 |
| 16 The role must exist before a migrate, a restore, a standby | falls away for a migrate in state A; in state B the migrate stops with one sentence (S02b); S17 (`Deploy:` line), S15c (a pair in two states), S19 (RUNBOOK recovery step 2, `docs/HUMAN_TODO.md` 3.1, 3.2) |
| 17 Memberships, FDW, `PUBLIC` table grants, partitions, definer functions | S01 (plain role); no other path; S01, S02b, S16a: a membership in `erp_ops` counts with inherit or set, an admin-only one of its creator is named; S02b refuses the flip while `erp_admin` is a member of any role; S16b's KS6 case reads them again |
| Handlers that run tick code inline | S07a to S10, S12: `reach/no-tenant-db.test.ts` calls every procedure with `setDbRole('admin')` and records every tenant opening, also swallowed ones |
| Restore opens the tenant as `client` from the staff worker | as point 7 |

## Findings for `autobuild/FINDINGS.md` (S19 adds them; not built here)

- **T12H-F1.** `jobs.overview` and `jobs.failures` read the queues of every tenant database as
  `erp_dispatch` in the staff API's own process. The queue holds ids and error texts, no records.
- **T12H-F2.** `erp_admin` can still act indirectly: it writes `platform.tenant_operations`,
  `platform.rollouts`, `platform.tenant_restore_runs`, `platform.staff_tenant_tasks`, `auth.*` and
  `staff.*`, and may execute `platform_api.handoff_create` and `signin_handoff_create`, so a taken
  over staff API could queue listed work or mint a hand-off for a user. Closing it needs signed
  requests or a narrower platform role.
- **T12H-F3.** `adminKeysProblem` refuses two keys on the staff project but not a `CLIENT_*` or
  `MIGRATOR_*` database URL.
- **T12H-F4.** While the cron route runs the ticks, `OPS_*`, the dispatch URL, `NEON_API_KEY` and
  `DATABASE_SECRET_KEYS` sit in the staff API's process: code execution there reaches tenant data.
  Ends when a staff worker host exists.
- **T12H-F5.** The six `tenantConfig.*` procedures and `audit.list` stay in the staff contract as stubs that answer one refusal, because `tools/checks/contract.mjs` allows no
  procedure to vanish within 30 days of an export that holds it. Remove them, and `config.edit` if nothing else names it, after that window.
- **T12H-F6.** The hosted revoke is not yet proven: KS6 reads local databases. Closed only with the output of `pnpm db:ops-reach --check` (exit 0) for every hosted database.

## Steps that share no files

`ab.mjs` runs one step at a time; a session may run these pairs side by side only in separate worktrees with separate local databases:

- S05 beside S06, or S05 beside S07a or S07b;
- S13 beside S10 or S11.

Each pair shares only `docs/DECISIONS.md` (added lines at the end): the session that merges the second worktree keeps both sides. S06 and S07a or S07b are **not** separate
(`test/tenant-access/logged.test.ts`), nor any others: S01 to S04c build on each other, S07a to S12 share `staff-tasks/` and `procedures/`, S14 to S16b share `packages/server/test/isolation` or `packages/db/test/ops-role`.

## Shared files that will conflict with other tracks

`packages/db/src/migrate.ts`, `packages/server/src/cron.ts` (`outboxHandlers`), `packages/server/test/isolation/{world,whole}.ts`, `packages/server-admin/src/restore/outside.ts`,
`packages/api-contract-admin/src/contract.ts`, `tools/checks/index.json`, `docs/contracts/tenancy.md` with `tools/contract-frozen.json`, `.env.example`, `docs/DECISIONS.md`. Add lines, keep both
sides, then `pnpm contract:record`.
