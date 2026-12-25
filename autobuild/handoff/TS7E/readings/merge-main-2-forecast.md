# Forecast: merge of origin/main 6dac108cf into HEAD 782f41ec6 (base 8a8fd3a7b)

V = verified by reading, I = inference. No test, check or pnpm command was run. "m:" = line in the merged tree with
conflict markers, `git merge-tree --write-tree HEAD origin/main` = 989a3bb376fcbe27a53398db7797341297f4c586.
19 files conflict. Most are "keep both". The real work is packages/jobs (region isolation), point 1.4.

## 1. Textual conflicts

### 1.1 Documents: keep both, main's lines first (V; rule autobuild/CHAIN.md:90)
- autobuild/FINDINGS.md m:585-618; docs/ARCHITECTURE.md m:945-1059; docs/DECISIONS.md m:12963-13185;
  docs/KPI_LOG.md m:2719-2783; docs/THREAT_MODEL.md m:771-872.
- docs/ARCHITECTURE.md needs one true sentence afterwards: m:960 says a lane per database of `queueDatabases()`, m:5349
  says queues are walked with `localDispatchIds`. State that `queueDatabases` keeps to the region (1.4).

### 1.2 Frozen contract (V)
- docs/contracts/tenancy.md m:96-100: keep both rows (`sweep_region_tenants`, `database_tenants`). Order ours, then main
  gives sha256 06820b6125b1ccb13eecd95a3eadec441cdbb91ffc959d5181dcc0895ea281db; the other order gives another hash.
- tools/contract-frozen.json m:8-12: do not join by hand, `pnpm contract:record`.
- **Trap in docs/DECISIONS.md**: main's merge line (m:13175, 164b3f1a...) and ours (m:12994, 6b2ee369...) both name the parent
  8582b69c... `tools/checks/frozen.mjs:301-305` refuses a parent used twice. As in the two merges before: turn our line m:12994
  into a change record (same sha; clauses 3, 4.1, 6.3; reason; review autobuild/reports/TS7E-merge-main-1.review.md, which
  names the file), then add the new line
  `merge of: 6b2ee369589866f2021a80fb35133ac8f334607791f737146f04299bf2c06389, 164b3f1a6c125fa13f78cd44b2370719a240e3bfa5713224c0cfb67a07f859c2`.
  The two parents of the merge commit must hold these hashes; the record line may follow in a second commit.

### 1.3 Acceptance (V; sums computed from the files)
- Main changed neither tools/accept/ nor docs/acceptance/suites.json: the merged files are HEAD's.
- Core: main 12,594, HEAD and merged **12,590 of 12,600 s (10 s spare)**. All: main 15,849, merged **15,915 of 16,200 s**.
- Main names its own suites `portal:rate`, `sleep`, `worker-registry`, `backup-registry` as "not in the acceptance run yet"
  (origin/main docs/DECISIONS.md:12808, 12872, 12985). Add no entry and change no limit for them.
- autobuild/kpi.json: no conflict, merged = main's. Security line of docs/BUILD_REPORT.md:
  `node tools/checks/findings.mjs --report --write`. package.json, the lockfile and tools/checks: untouched by main.

### 1.4 Code
Keep both sides (V):
- packages/db/src/contract.ts m:501-510. packages/db/src/platform-api.ts m:891-901 and
  packages/server/test/isolation-inputs/platform-api.ts m:271-287: the shared closing lines must be written twice.
- packages/db/test/write-path/exports.test.ts m:225-232 (`withCrossRegion`, `withoutTouch`); tools/jobs/rebuild.ts m:11-15.
- packages/server/src/portal/app.ts m:176-182: main's `withRate(c, hostingRefusalResponse(...))`, then our `wrongRegionRefusal`.
- packages/server/src/feed/expire-job.ts m:25-36: our imports plus main's `databaseAsleep` from `@erp/jobs`. Drop
  `configuredDatabaseIds` and `tenantDatabaseIds` (unused in the joined body; region-sweeps refuses them). m:113-120: join the comment.

packages/db/src/registry.ts (V): m:80-106 both maps (`regions`, `unusable`), both cleared. m:169-206 main's
`maxAgeMs`/`older` version with our `listKey`, and it **must keep `regions.set(regionKey(...), entry.region)`** (m:175):
without it `databaseRegion` and the pool guard lose their filled list. m:434-489 main's un-nested form (with `dispatch`) and
our per-id `onUnopened`/`SealError` handling.

packages/db/src/queue.ts (V): m:18-43 both comments; m:173-191 union of the imports; m:766-850 keep `localDispatchIds`
(used by packages/server/src/health/facts.ts, `queueFacts`) **and** main's functions; m:1255-1264 main's line, with our
naming of `DISPATCH_URL` for `main` carried into `dispatchUrl` (m:1235). I: watch for an import cycle registry/region-sweep.

**packages/jobs: main's side alone breaks the region rule (V).** `queueDatabases` (queue.ts m:820-849) lists all regions and
opens their dispatch credentials, and `openQueue` has no region guard behind it. Resolution (proposal, I):
- `queueDatabases` takes `role` (default `currentDbRole()`). For every role but `admin` keep only databases with
  `servingRegion(entry.region) === appRegion(env)`, filtered **before** `credentialOpens` (m:846). An unfit `APP_REGION`
  gives `[]` and the one `regions.unfit` line. Admin keeps all regions (server-admin fleet/alert-rules.ts:124, procedures/jobs.ts:254).
- worker.ts: main's side of each hunk; our `RELIST_MS`/`relistMs`/`relist` go (main's `refreshLoop` replaces them). m:691
  opens lane `main` before any list: must not happen for a client role in a regional or unfit deployment.
- drain.ts: main's side; the fallback at m:262 (`[{ id: 'main' }]`) must be `[]` in a regional or unfit deployment.
- lane.ts:210-223 `namedDatabases`: databases given by the caller stay as given whatever their region (our tests), so it
  asks for the unfiltered list.
- schedules.ts m:115-136: main's `tenantPage` with `database_tenants`, but return no tenant for a database this deployment
  does not serve (`TenantRuntime` has no region: filter by database). The fallback for a missing function (m:101, 104) must
  be `sweepLocalTenants`, not `sweep_tenants`. Keep our `appRegionProblem()` refusal in `runSchedules` before the claim.

## 2. Conflicts of meaning git does not show
- **tools/checks/region-sweeps.mjs fails on the merged tree** (V by its rules, not run): lane.ts:28, 214; worker.ts:48, 471
  (`dispatchDatabaseIds`); schedules.ts:101, 104 (`sweep_tenants`, the string in the log line too); expire-job.ts imports. Its
  only exception is packages/jobs/src/testing.ts. Do not widen it: move the environment questions into a helper of `@erp/db/queue`.
- Migration 3120 is safe (V): main's 3020-3023 add three functions (`database_touch`, `database_tenants`, `dispatch_endpoint`)
  and one index; no table, column or trigger, nothing 3120 calls is replaced. No number clash; nothing above 3120 replaces
  what it relies on. Its `databases` trigger compares only kind, host and state, so the touches (up to one a minute per
  process and database) and the hourly size writes make no marks. I: triggers.test.ts and marks.test.ts stay green.
- New tenant tables: none (V). Nothing for world.ts, the restore manifest or the regions guard.
- `withCrossRegion`: main never calls it and needs no exception (V). The refusals to expect are the region-sweeps ones above.
- Exact-list tests extended by both, joined by git without conflict, to be read once (V): client-functions.test.ts,
  client-role.extras.json, grants.test.ts. Other silent joins: .env.example, docs/{BUILD_REPORT,HOWTO,HUMAN_TODO,RUNBOOK}.md,
  packages/db/src/{index,tenant-db}.ts, server-admin/src/fleet/locales/en.json.
- Tests whose expectation must be re-aimed, not weakened (V):
  - packages/jobs/test/region-databases.test.ts:141 uses `relistMs`; now `refreshMs`/`reopenMs`, and main's `worker.error`
    line with step `databases`.
  - origin/main packages/jobs/test/schedules.test.ts:474, 483 expects calls of `sweep_tenants` and the exact fallback line;
    with `sweepLocalTenants` both change. Note it in docs/DECISIONS.md.
  - Must stay true as written: packages/jobs/test/region-loops.test.ts (EU sends 0 jobs over `na1`);
    packages/server/test/regions/database-loops.test.ts:236-267 (list unreadable: EU drains `main`, NA `ran: false`).
- **`jobs.serves:<kind>` is one cursor per platform** (lane.ts:230; main's finding TS6C-L2-4) (V). Workers of two regions would
  overwrite each other's note. Repair: `regionCursor(servesCursor(kind))` at all readers, before a second region has workers.
- packages/db/test/regions/eu-statements.test.ts: `noteWrite` adds no statement once the list has said `shared`. I: numbers stay.

## 3. Step briefs to correct (autobuild/handoff/TS7E/planfix/steps/)
- **TS7ES07a.md:20**: add `database_tenants` beside `sweep_region_tenants`, or regional schedules stop when the platform is
  away. Decide where the cursors `jobs.serves:*`, `jobs.sleep`, `jobs.sleep:*` live ("every other cursor stays on the
  platform" covers them today). `database_touch` stays on the platform; its failure is one log line.
- **TS7ES03b.md:24** (and TS7ES03a.md:40): add `region.database_tenants`. `databases_list` with an empty `touched_at` means a
  sleeping dedicated database is not woken by a write (up to 60 min): keep a local touch, or say databases on copies never sleep.
- **TS7ES07c.md:19**: `dispatch_endpoint` is a fourth registry read, and the `databases` body carries only the `client`
  credential (TS7ES02b). Decide: the regional dispatch URL from the environment only, or carried in the copy.
- **TS7ES07c.md:35**: the test names `localDispatchIds`; worker and drain now use `queueDatabases`, so it must cover that too.
- **TS7ES02a.md:53** (`NOT_SENT`): give a reason for `touched_at`, `size_bytes`, `size_measured_at`, `accepts_new` and the other
  columns the trigger does not compare; `touched_at` and the sizes are now written regularly.
- **TS7ES09.md:8**: also read packages/jobs/src/lane.ts and sleep.ts. The drain now asks the platform for its list and cursors
  in each pass, with waits of its own, so a silent platform uses up part of the pass (I: the regional cron case depends on it).
- Still right (V): TS7ES12.md:7 and the notes' 12,590 / 15,915; ORCHESTRATOR_NOTES.md:5 (main took none of 3121-3129);
  TS7ES07a.md:35 and TS7ES08c.md:12, 21 on quota.ts; the names `CF-TS7E-1` and `9.TS7E-1` are free.
- HANDOVER.md step 5 names only PR 220; main now also has 138, 243 and 214.

## 4. Shortest proof before the full verify
1. `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`;
   `node tools/checks/frozen.mjs --reviewed`.
2. packages/jobs/test (whole folder).
3. packages/db/test/regions, packages/db/test/registry, packages/db/test/{database-tenants,queue-next-work}.test.ts,
   packages/db/test/write-path/exports.test.ts, packages/db/test/contract and the client-role tests (`pnpm test:contract`).
4. packages/server/test/{regions,isolation,portal,feed,health}, packages/server/test/background/schedules-may-wait.test.ts.
5. packages/server-admin/test/{databases,fleet,export-delete} and test/jobs.test.ts; tools/{jobs,backup,regions,accept}/test,
   tools/db/databases.test.ts.

The region filter in `queueDatabases`, worker, drain and schedules is tenant isolation: independent review needed. That
review also takes in the two handed-over points, fb1edec915 (export-delete case split) and 80e664de5e (check:selftest as extra).
