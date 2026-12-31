# Independent review: TS6B merge of main 25691b4a5 (track TS6C)

Merge commit d23073fd1, parents a9fb2fa15 (TS6B, with TS7B) and 25691b4a5 (main, with TS6C), base b069e2035.
Reviewed read-only in `/tmp/claude-0/s/824115402959/scratchpad/merge-wt` on 25 December 2026 by a session that did not make the merge (docs/REQUIREMENTS.md section 12). The merger's report was read last.

## Verdict: changes needed

One change is needed before the merge is joined: **F1**, a test the merger wrote that cannot pass. It is a one-line repair in a test file.

Apart from F1 I found no defect in tenant isolation, roles, credentials or contracts. Nothing of either parent is lost or doubled. The low findings F2 to F4 can follow in the same step or the next.

**No test ran, in the merge or in this review** (the task forbade suites, servers and databases). Everything below about tests is from reading. The list at the end must run green before the join counts as proven.

## What I ran

| Check | Result |
| --- | --- |
| `git show --remerge-diff d23073fd1` (2258 lines) | read in full |
| Lines either parent added (against the base), looked up in the merged file | 29 silently joined files: none missing. 30 conflicted files: only the deliberate replacements listed under (1) |
| `node tools/checks/region-sweeps.mjs` | `region-sweeps ok: 828 files`, exit 0 |
| sha256 of the 54 files of `tools/contract-frozen.json`, computed myself | 0 mismatches |
| `node tools/checks/frozen.mjs` and `--reviewed` | both exit 0 |
| `tools/accept/suites.json`, three-way by entry | 112 entries, none differs from both parents, none missing; core 12,596 of 12,600 s, all 15,851 of 16,200 s |
| `docs/acceptance/suites.json`, three-way by entry | 101 entries clean |
| JSON files both sides changed | all parse, no doubled key, no doubled suite id |
| `git status --short` in the worktree afterwards | clean |

## Findings

### F1. A test asserts two opposite things (blocking; no effect on isolation)

- **Where**: `packages/jobs/test/schedules.test.ts:481-483`, case "schedule-before-migration: without the function the claimed schedule still queues its jobs, and one line is logged". The three lines are in neither parent.
- **Sequence**: line 481 expects `callsOf('sweep_region_tenants').length` to be greater than 0. Line 483 expects `callsOf('sweep_region_tenants')` to equal `[]`. `callsOf` (line 89) only filters `platform.calls`, and nothing runs between the two lines. One of them fails on every run, so `pnpm verify` cannot exit 0.
- **Repair**: delete line 483. Lines 481 and 482 say what the merge intends: the fallback walks the region's list and never `sweep_tenants`. The same pair at lines 445-446, 457-458 and 502-503 is right, because no fallback runs there.
- **Proof**: that case itself, `pnpm test packages/jobs/test/schedules.test.ts`.

### F2. The repair of TS6C-L2-4 has no test, and the finding is still listed as open (low)

- **Where**: `packages/jobs/src/lane.ts:236` (`servesCursor` now goes through `regionCursor`, a line of neither parent); `autobuild/FINDINGS.md:619`.
- **Sequence**: the merge keys the note `jobs.serves:<kind>` by region, which is the repair TS6C-L2-4 asks for. Every test that reads the note uses the EU name (`registry-databases.test.ts:139`, `sleep-others.test.ts:666`). If someone takes `regionCursor` out again, nothing fails, and the workers of two regions overwrite each other's note.
- **Repair**: one case in `packages/jobs/test/region-databases.test.ts`: a worker deployed as `na` writes `jobs.serves:worker.na` with `ca1` and `na1` and leaves `jobs.serves:worker` alone, and an EU drain pass does not skip `main` because of the North American note. Then close the line in `autobuild/FINDINGS.md`.
- **Proof**: that case.

### F3. The opening steps do not say what the joined code now needs for a hosted database (low, documents)

- **Where**: `docs/RUNBOOK.md:3443` and `:3450` (steps 3 and 6 of "Open the North American region"), `:3485` ("Environment rules").
- **Sequence**: order 615 forbids a sealed `dispatch` credential for a hosted database until the queue has a key ring of its own. So hosted `na1` is reached only through `DISPATCH_TENANT_DATABASE_URL_NA1`. The runbook asks for that variable on the North American client project alone. After this merge the staff side needs it too. `queueDatabases({ role: 'admin' })` leaves out a database without usable access, so the staff worker and the admin cron run no staff job there, and `packages/server-admin/src/fleet/alert-rules.ts` opens the critical alert `worker_down:na1:worker`.
- **Repair**: add the variable for the admin project and the staff worker to step 6. Name `BACKUP_DATABASES=registry` with a `backup` credential or `BACKUP_DATABASE_URL_NA1` for the copy job. In line 3485, "Restart a regional worker after a database is added" is no longer true (TS6C's refresh finds it within a minute), and an environment id without a registry row is now logged as `queue.database_unlisted`.
- **Proof**: `packages/server-admin/test/fleet/registry-rows.slow.test.ts` (row `nourl`) already shows the alert; the rest is text.

### F4. The check `region-sweeps` cannot tell these two calls from a loop over every region (low, already in the TS6B parent)

- **Where**: `packages/jobs/src/worker.ts:387`, `packages/jobs/src/lane.ts:216`: `localDispatchIds(undefined, 'admin')` in code the client worker runs.
- **Sequence**: main wrote `dispatchDatabaseIds()` there, which `tools/checks/region-sweeps.mjs` forbids in `packages/jobs`. The merger wrote the allowed name with the role `admin`, which switches the region filter off. Both uses are harmless: they read the environment only, to ask whether an id has a URL there, and open nothing. TS7B's own worker did the same at a9fb2fa15 (`worker.ts:218`, `:394`). But the check now passes the same spelling in a loop that would open the queues of every region.
- **Repair**: a small function in `@erp/db/queue` that only answers whether the environment names a dispatch URL for one id, used in both places. Then let `region-sweeps` refuse a literal `'admin'` in `localDispatchIds(`, `localDatabaseIds(` and `queueDatabases(` under `apps/client`, `apps/worker` and `packages/server`.
- **Proof**: a fixture of `pnpm check:selftest` with such a call that fails; the cases of `region-databases.test.ts` unchanged.

## The five checks

### (1) Resolutions and lines of neither parent

Nothing is lost, doubled or weakened, apart from F1. Documents and lists hold both sides' lines. Deliberate replacements, each recorded in `docs/DECISIONS.md:13094`:

- **TS7B's `relistMs` and `RELIST_MS` are gone**; TS6C's refresh loop does the work. The case "started while the list cannot be read…" keeps its assertions and uses `reopenMs: 20`. By reading, the code meets it: the EU opens `main` at once (`servesMainUnlisted`), North America nothing, and both ask again every 20 ms.
- **TS6B's log line `no_dispatch_url` is gone**; main's rule stands. `registry-rows.slow.test.ts` now expects `worker_down:nourl:worker` and the line `db.credential_unusable … NO_CREDENTIAL`. That is a changed assertion, in the stricter direction (one more alert).
- **`tools/dev/stack.mjs`** keeps TS6B's process group with main's `secretsEnv(name)`. Main's own stop code is dropped; `tools/dev/processes.mjs:9` has the same 30 s grace. `secrets-env.test.ts` follows: I evaluated its static expectations against the merged file with node, and all hold.
- **`packages/db/test/registry/dispatch.test.ts:284-291`** switches the trigger `databases_id_fixed` off and on inside one transaction to rename `main` in its scratch database. Acceptable: migration 3114 forbids the rename, and the case needs a registry without that row.
- **`autobuild/kpi.json` is main's file.** The K1 reading there (3979 cases, 133 tables, 316 procedures) was measured on main, not on the joined tree. K1 and K2 are owed on the joined code (TS7B-JOIN.md, section 9, Q31.49).

### (2) Files both sides changed that git joined silently (29)

`.env.example`, `docs/BUILD_REPORT.md`, `docs/HOWTO.md`, `docs/HUMAN_TODO.md`, `docs/acceptance/suites.json`, `packages/api-contract-admin/src/contract.ts`, `packages/api-contract-admin/src/roles.ts`, `packages/db/src/index.ts`, `packages/db/src/schema/platform.ts`, `packages/db/src/tenant-db.ts`, `packages/db/test/client-role.extras.json`, `packages/db/test/registry/grants.test.ts`, `packages/i18n/locales/ar-XB.json`, `packages/i18n/locales/en.json`, `packages/server-admin/src/app.ts`, `packages/server-admin/src/audit.ts`, `packages/server-admin/src/lifecycle/delete.ts`, `packages/server-admin/src/procedures/index.ts`, `packages/server-admin/test/coverage.test.ts`, `packages/server-admin/test/export-delete/export-delete.test.ts`, `packages/server-admin/test/gate/gate.test.ts`, `packages/server-admin/test/lifecycle/alert-rules.test.ts`, `packages/server-admin/test/overrides/no-record-data.test.ts`, `packages/server/src/index.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/isolation/client-functions.test.ts`, `tools/accept/suites.json`, `tools/checks/egress-allow.json`, `tools/db/databases.test.ts`.

Read for meaning, no defect:

- **`tenant-db.ts`**: main adds only the touch of a dedicated database and the end of a pool. The region guard (`assertServedRegion`, `guardRegion`, `tenantPool`) is untouched.
- **`lifecycle/delete.ts`** (purge): the refusal `other_region` (line 665) and main's `lockTenant` and `leaveShelf` (lines 240, 280) are both there. The refusal comes before anything is written, as its case in `export-delete.test.ts` asks.
- **`server-admin/src/app.ts`**: main's hourly capacity look is staff code as `erp_admin`, every region, and never closes the last open database of a region.
- **`grants.test.ts`, `client-role.extras.json`, `client-functions.test.ts`**: both sides' functions are listed. `dispatch_endpoint` is executable by exactly `erp_admin`, `erp_client` and `erp_migrator`.
- **`roles.ts`**: `databases.read`, `databases.manage` (owner only) and main's `intake.profiles` are all there.
- **`schema/platform.ts`, `db/src/index.ts`, `server/src/index.ts`**: both export blocks and tables, nothing doubled.

### (3) Isolation in the joined code

**No path of a client-role process to another region's tenant or database found.**

- **`queueDatabases`** (`packages/db/src/queue.ts:844`): any role but `admin` keeps only entries whose serving region is the deployment's, both among the environment's ids and the registry's. It reads a sealed credential only after that filter, so a client process never reads another region's. An unfit `APP_REGION` gives an empty list.
- **`main` without a registry row** is served only by the control plane (`servesMainUnlisted`), at the worker's start and in the drain's fallback.
- **Worker and drain**: both take their list with their role. The drain's remembered list is kept per role, so a staff list is never reused by a client pass. The note `jobs.serves:<kind>` is per region (F2).
- **Schedules**: `tenantsOf` returns nothing for a database another region serves (`servesTenantsOf`). The fallback walks `sweepLocalTenants`, and the caller drops tenants of other databases. `region-loops.test.ts` covers both directions.
- **`sweepLocalTenants`, `localDispatchIds`, `assertServedRegion`**: unchanged from the TS6B parent. The health probe asks `localDispatchIds(env, 'client')`.
- **`openQueue({ databaseId })` has no region guard of its own.** Every client caller I found takes its ids from a filtered list; no path leads from a tenant id or a request. The worker's `databaseIds` option opens what it is given, as TS7B's own case expects, and no deployed process sets it.
- **Staff code** (`role: 'admin'`: staff worker, admin cron, alert rules, `procedures/jobs.ts`) sees every region, as designed.

**A database only the registry knows** is neither skipped nor visited twice:

| Loop | By reading |
| --- | --- |
| Dispatch and lanes | environment ids first, then listed ids not named there; the worker lower-cases ids, so one lane each |
| Schedules | one walk per lane, by `database_tenants(<id>)` |
| Sleep | notes keyed by database id, written by the lane's owner |
| Alerts | every active or draining row once; one without usable dispatch access raises `worker_down` |
| Nightly copy | `BACKUP_DATABASES=registry` reads every `shared` or `dedicated` row that is `active` or `draining`, ordered by id, in every region |

Such a database is skipped only when its region's deployment has neither a dispatch URL nor a usable sealed credential; then one line `db.credential_unusable` is logged.

**Migration 3023** hands the sealed `dispatch` credential to `erp_client` and `erp_admin`, for every database but a restored copy, with no condition on state or region. That is exactly what order 615 accepts. The merge adds no grant and no caller beyond it: no later migration regrants it, and TS6B's `DATABASE_ROLES` and migration 3010 touch other objects. The known gap F29 (`pnpm db:create` stores a `dispatch` credential for every server, `packages/db/src/create.ts:513-521`) is open as stated and is not a finding here.

### (4) Frozen contracts, record lines, migration numbers, suites

- **Contract files that differ from the TS6B parent**:
  - `docs/contracts/tenancy.md`: both sides' clauses, sha256 `06820b6125b1ccb13eecd95a3eadec441cdbb91ffc959d5181dcc0895ea281db`.
  - `docs/contracts/configuration.md`: main's §7.15, taken unchanged.
  - `docs/contracts/records.md`: main's §6.4, taken unchanged.
  - No file under `packages/*/test/contract` changed.
- **`docs/contracts/tenancy.md`** is the union: TS6C's §1.7 sentence and §3 rows `database_tenants`, `database_touch`, `dispatch_endpoint`, main's `tenant.tax_vat_checks`, and TS7B's region rows, §4.1 sentence and §6.3. No clause of either side is missing or reworded.
- **Record lines**: the merge line `docs/DECISIONS.md:13093` names both parents' hashes. TS6B's earlier merge line (`:12020`, d99ee7a6…) is rewritten into a change record, because main's line also names 3c8c2417… and a hash can be a merge parent once (docs/HOWTO.md:430). The review it cites exists and covers that file. The same was done about ten times before in this file.
- **Migration numbers**: platform 3000, 3002, 3010, 3020 to 3023, 3100, 3110 to 3115, 4030 to 4034; tenant 1500 to 1502. No number twice, no file of either parent changed.
- **`tools/accept/suites.json`**: union of both sides. TS6B's lowered limits and its two region suites stay; main's `minPassed` 199 and 30 are in; no limit is new. Only 4 s of the core cap are free. The suite `registry` (36 s) now also runs TS6C's `dispatch.test.ts` and `touch.test.ts` and may not fit; measure it.

### (5) May `'TS6C'` leave `OPENING_WAITS_FOR`?

**Yes, but not in this commit, and only together with the runbook lines of F3.** The merger rightly left it in.

- **The code condition is met in the joined tree** (TS7B-JOIN.md section 5, item 6): jobs, staff jobs and the nightly copy follow the registry, and the region rules hold over them (check 3).
- **It is not proven yet**: no test ran. Take the name out only after F1 is repaired and `packages/jobs/test/region-databases.test.ts` (with the new case), `packages/jobs/test/region-loops.test.ts`, `tools/backup/test/registry.test.ts` and `packages/server-admin/test/fleet` pass on the joined tree.
- **Section 8 asks for "in use", which is operations**: a hosted `na1` gets no sealed `dispatch` credential (order 615), so its jobs and staff jobs depend on the variable in three places, and the copy job must run in registry mode. Those belong in the opening steps (F3) in the same change.
- **Nothing opens by it**: `TS7B-F2`, `TS7B-F4`, `TS6B-F6` and `TS6B-F7` stay, so `pnpm regions:set --id na --open true` still refuses on a hosted platform database.
- **The same change touches** `tools/regions/set.mjs:38` and its comment, the sentence in `tools/regions/test/set.test.ts`, `docs/RUNBOOK.md:3431` and `:3433`, `docs/ARCHITECTURE.md:51` and the line in `docs/THREAT_MODEL.md`.

## Observations, no change asked

- **One store for every region's copies.** In registry mode the copies of North American and Canadian databases go to the one `BACKUP_STORE`. docs/design/part-31.md does not say where a region's copies may rest. Worth a line when the opening is planned.
- **Migration 3115 and TS6C's frequent updates.** The id rule is `not valid` and is checked on every update. TS6C now updates `platform.databases` often (`database_touch`, the capacity look). A hosted row whose id breaks the rule would fail each of them. TS7B-JOIN.md section 5, item 5 already asks to look at the hosted rows first; I could not.
- **`queueDatabases` reads the list with the process role**, not with `options.role` (`queue.ts:855`). Harmless: both roles read the same list.

## The merger's report against the code

Its table of resolutions matches what I found. Three remarks:

- It says of `schedules.test.ts` "the fallback must walk the region's list and never `sweep_tenants`". The intent is right, the lines are not (F1).
- "`autobuild/kpi.json`: this branch had no reading there that main lacks" is true for the keys. TS6B's own values of K1, KSB1 to KSB3, KL1 and KL2 are replaced by main's.
- Its notes on the join with TS6BS14 (migrations 3012 and 3013 against TS6C's test fixtures, `alert-rules.ts`) concern code that is not in this commit. I did not review them.

## Owed before the join counts as proven

1. Repair F1.
2. `pnpm db:migrate` on the test databases, then: `packages/jobs/test` whole; `packages/db/test/registry`, `packages/db/test/regions`; `packages/server/test/isolation`, `packages/server/test/regions`; `packages/server-admin/test/fleet`, `test/export-delete`, `test/databases`; `tools/dev/secrets-env.test.ts`, `tools/backup/test`, `tools/regions/test`; with `ERP_SLOW_TESTS=1` `packages/server-admin/test/fleet/registry-rows.slow.test.ts`.
3. `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` on the joined tree; the timed suites `registry` and `regions-guard`.
4. `pnpm verify`, exit 0; then `pnpm contract:record` and `node tools/checks/frozen.mjs --reviewed` again, since the merge line holds only while d23073fd1 stays a parent in the history.
