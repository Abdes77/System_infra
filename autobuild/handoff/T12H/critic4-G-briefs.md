Read-only reading of T12HS02a, 02b, 03, 04a, 04b, 07a, 16a against HEAD (`git show HEAD:`), plus catalog SELECTs on the local cluster. Nothing in the repository was changed, and no test, server, migration or build was run. One probe took an advisory lock on a scratch key in database `postgres` to check a timeout. PLAN_REVIEW.md was not read.

Ten findings, most serious first.

## 1. MUST — S02a points 4 and 5, S02b flip, S16a point 3: `meta` is on both sides of a combined database

- **Query result:** `meta` exists with usage for `erp_admin` in `erp_test_platform` (platform only), `erp_test_tenant` (tenant only), and `erp_dev` / `erp_test` (both sides in one database).
- **Brief:** S02a's catalog list excludes only `pg_*`, `information_schema`, `public`, `auth`, `staff`, `platform`, `platform_api`. Point 5 grants `meta` to `staff_role()` once the record exists. So in a combined database in state B `erp_admin` loses `meta`.
- **Code that breaks:** the restore reads it on the platform connection as `erp_admin`:
  - `packages/server-admin/src/restore/count.ts:587-600` (`authDb('admin')` reads `meta.schema_migrations` and `meta.online_steps`);
  - `restore/replay.ts:309-310` (`doneSteps` on `ctx.livePlatform` and the snapshot platform);
  - both swallow only `42P01`/`3F000` (`count.ts:64`, `replay.ts:191`), so `42501` throws.
- **Split behaves differently:** a platform-only database has no record, so `erp_admin` keeps `meta` there. Every local target and the scratch template are combined (`testing.ts:392-393`; `docs/ARCHITECTURE.md:214`), so this surfaces only at S16b.
- **Change:**
  - S02a point 5: `ensureMetaTables` grants the bookkeeping schema to `erp_admin` where the database has schema `platform`, and to `staff_role()` where it has the record (both in a combined database).
  - S02a point 4, the S02b flip and `--check`, and S16a's `tenant-privilege`: leave that schema out in a database that has schema `platform`.
  - Add a case to `flip.test.ts`: combined database in B, `erp_admin` still reads `meta.online_steps`.

## 2. MUST — S04a point 4, S03 point 3, S04b point 4: slots shared by all databases are taken by a host that reaches only some

- **Shared claims in the code:**
  - `fleet/isolation.ts:182` `claimSlot(name, hour)` and `:108` lease, then every id of `platform.databases` (`:116`);
  - `fleet/alert-rules.ts:326` `claimSlot('<prefix>.rule.<code>', slot)`;
  - `lifecycle/tick.ts:460` `<prefix>.hourly.<name>`.
- **What goes wrong:**
  - `fleet/alerts.ts:4-5`: a rule "resolves the rule's open alerts whose key it did not return". `lifecycle/alert-rules.ts:146-147` drops databases the evaluator cannot read, so their alerts are resolved.
  - `fleet/alert-rules.ts:226-236`: a database the probe could not check opens the **critical** `isolation_defect`. S03 point 3 makes `off` exactly that ("a defect, `ok` false").
- **Why S04b does not cover it:** point 4 stops only a host that reaches **no** database. With one database in B and one in A (S16a `all` "does the others"), the staff project without `OPS_*` reaches the A one, runs first each minute (`apps/admin/server/crons.json` `* * * * *`), and takes the hour. The B database is then not probed and gets a false critical alert, which the other host closes the next time it wins.
- **Change:**
  - S04b point 4: extend "reaches no database" to "does not reach every id of `staffDatabaseIds`" for every claim that covers all databases; or S04a makes those claims per database (`…isolation:<id>`, `…rule.<code>:<id>`, `…hourly.<name>:<id>`) and evaluates rules with `databaseIds` set to the reached ones (`alerts.ts:649-668` then reconciles only those).
  - S03 point 3: `off` in the probe is "left to another host", and a defect only when no host reaches it.
- **Same family:** `partsTick` runs only in the cron route (`app.ts:412`; `apps/admin/server/worker.ts` has no call) and sets the hour after a skip (`parts-tick.ts:151-154, 188-191`). S04a point 3 must add it to the worker and not set the hour on `off`.

## 3. MUST — S02a points 3 and 4, S03 point 1: in state A a tick can choose `erp_ops` while it holds less than `erp_admin`

- **Brief:** S03 answers `ops` on "usage on schema `tenant`" alone. S02a equalises only at the end of a run, and "not got → a warning, the next run repeats it".
- **Code:** `migrate.ts:536-563` runs files, then `writeDatabaseIdentity` (`:561`, throws `DatabaseIdentityError`), then `maintainParts` (`:563`, throws). A run that stops at any of these never reaches the pass.
- **Consequence:** a file that drops and recreates a function or policy and grants to `staff_role()` (= `erp_admin` in A) takes the right from `erp_ops` at its commit. S03 never retries a `42501` from `fn`, and `lifecycle/tick.ts:359-362` ends an operation `failed` after `LIFECYCLE_MAX_ATTEMPTS`. A pass that got everything but one `alter policy` gives the same result on every write (`feed.ticks` RLS).
- **Change:**
  - S02a: do the equalising step inside each file's transaction in state A too (S02b already does it for B).
  - S02a: the pass is all or nothing per database (a lock not got rolls it back).
  - S03 point 1: `ops` in state A requires no difference (the comparison of `--check`), else `admin` with `why: 'incomplete'`.

## 4. MUST — S02b point 2 (flip, give-back) and S02a point 4: `alter policy` against live writers

- **Query result:** three policies name `erp_admin`: `feed.ticks.ticks_insert`, `feed.ticks.ticks_read`, `jobs.due.due_insert_admin`.
- **Code:** every `commitChange` inserts into `jobs.due` and then `feed.ticks` in one transaction (`packages/db/src/write-path.ts:68, 270`). `alter policy` takes an access exclusive lock on the table.
- **Hazards:**
  - S02b names no `lock_timeout` for the flip. A flip waiting behind one long transaction queues every tenant write behind its request.
  - Holding `feed.ticks` while waiting for `jobs.due` is a cycle with any writer that holds `jobs.due` and waits for `feed.ticks`. `show deadlock_timeout` is `1s`, and the process that detects it may be the client's (K4: 0 failed requests; `tools/rehearse/upgrade.mjs:302-316` applies exactly these files under load).
- **Change:**
  - S02b: right after the record lock, flip and give-back run `lock table <every table whose policy names the role> in access exclusive mode nowait`, retried with a pause, before anything is revoked.
  - S02a: the pass alters each policy's table in a transaction of its own, or the same `nowait` form.

## 5. MUST — S03 point 4 against S04a point 4 and S04b `missing.test.ts`: nobody owns "a staff job of an `off` database is not taken"

- **Code:** the job is fetched before any tenant is opened: `packages/jobs/src/drain.ts:178` (`queue.fetch`) and the `queue.work` loop of `worker.ts` (`workHandler`, 163-190). An error in `decide` ends in `queue.fail` (`run.ts:404, 440`), which uses an attempt.
- **Brief:** S03 only adds `tenantRole: 'reach'`. S04a and S04b demand "keeps its attempts", but neither owns `packages/jobs/src`.
- **Change, S03 point 4:**
  - `TenantReachOffError` is answered as `TenantBusyError` is (`run.ts:399-403`: `again`, no attempt used); and
  - worker and drain ask the reach of a database before `queue.work` / `queue.fetch`, and write no `staff` heartbeat there while it is `off` (`drain.ts:136-140` would otherwise keep another host's drain away).
  - Add the case to S03's Done-when.

## 6. SHOULD — S16a points 1 to 3, S02a point 8: a standby made after the flip gives `erp_admin` its rights back at the switch

- **Code:** `pnpm standby:init` takes "an empty, migrated database" (`tools/standby/setup.mjs:1-2`). `0000` inserts `A`, and the existing files grant `erp_admin` by name (`tenant/0001:9-15`). `staff_reach.*` is in `STANDBY_SKIP`, so the record is never copied.
- **Consequence:** after `standby:switch` the primary is in state A. S16a point 3 calls state A safe, so only the alert says so.
- **Change, S16a:**
  - `--state` and `--check` read both sides when `STANDBY_URLS` is set and exit 1 on primary B with standby A.
  - `standby:init` and `standby:switch` refuse that pair, naming `--revoke`.
  - Add a case in `tools/standby/test`.

## 7. SHOULD — S04b point 4 against point 2: the hand-over is decided by "looked", not by "runs the tick"

- **Brief:** the look "does not hang on `FLEET_TICKS` or `LIFECYCLE_TICKS`", and a host that reaches nothing runs no tick while an `erp_ops` row is younger than 10 minutes.
- **Code:** a worker with `FLEET_TICKS=off` or `LIFECYCLE_TICKS=off` runs none of those loops (`apps/admin/server/worker.ts:52-75`; `docs/RUNBOOK.md:2228-2229` makes the cron route the runner then).
- **Consequence:** the worker's rows keep the cron host away for good. Platform-only parts stop too (`fleet/tick.ts:132` credits, `:204-206` sweep), and the alert "no host works here as `erp_ops`" stays closed.
- **Change:** `staff_reach_use` rows, or the question in point 4, say which loops the writer runs. A host steps back from a tick only for a host that runs that tick, and platform-only parts are never handed over.

## 8. SHOULD — S02a point 3: the wait for `erp:staff-reach` must not sit under `lock_timeout` nor inside one statement

- **Probe:** `begin; set local lock_timeout = 500; select pg_advisory_xact_lock(k)` against a held key gives `ERROR: canceling statement due to lock timeout`.
- **Code:**
  - `migrate.ts:410` sets the timeout as the first statement of a file's transaction, and `:549-550` counts `55P03` as a retry.
  - `ensureMetaTables` (`:531`) has no retry, so a timeout there ends the run.
  - `:129-132` and `:528-529` say why the runner never waits for a lock inside a statement (the snapshot holds up `create index concurrently`).
- **Tests affected:** the migrate tests run in `erp_test` under `meta_t_<tag>` (`packages/db/test/migrate/support.ts:9, 23`) and pin retries (`invalid-index.test.ts:263` `toBe(1)`; `migrate.test.ts:154`, `lockTimeoutMs: 50`).
- **Change:** take the lock with `pg_try_advisory_xact_lock` in a loop, before `set local lock_timeout` and before the pass's short timeout. A wait there is no retry. The pass skips an object that vanished since it read the catalog (other tests drop `t_<tag>` beside it).

## 9. SHOULD — S16a point 1 against S04b point 2 and `evidence.test.ts`: the revoke can never pass in the layout the track aims at

- **Brief:** in state A a host without `OPS_*` has reach `admin`, and each look calls `staff_reach_seen` as that role. The cron fires every minute (`crons.json`), and S07a's request-started pass does the same. S04b's own test says "both rows live".
- **Consequence:** "the row `erp_admin` is missing or older than 24 hours" never holds once `OPS_*` are taken off the staff project before the revoke.
- **Change, one of:**
  - S16a states the order (`OPS_*` stay on every staff host until all databases are B) and `--dry-run` prints "a host without `OPS_*` worked here N minutes ago"; or
  - S04b point 4 also holds in state A for a host whose reach is `admin` with `why: 'missing'`.

## 10. SHOULD — S03 point 1: reach does not check the database's own id, and the 60 s cache contradicts a Done-when line

- **Identity:**
  - `purgeTenantData` (`tenant-db.ts:1175-1183`), `purgeOrder` / `purgeTenantBatch` (`purge.ts:21-63`), the parts status and the probe run outside a tenant transaction. `tenant/0003` and `1135` hold no `hosting` check.
  - A wrong `OPS_TENANT_DATABASE_URL_<ID>` therefore deletes nothing and the deletion ends as done. S04b's look catches this for the evidence only.
  - Change: `ops` only when `staff_reach.state()` over that pool names this id, else `off` with `why: 'other database'`.
- **Cache:** "kept at most 60 s" contradicts "a flip or a give-back … is followed within one opening". A kept `off` opens nothing, so no `42501` ever asks again. Change: `off` is never kept, or the Done-when line says 60 s.

## Sound

- **`0000` fresh and late:** sound, apart from findings 1 and 8.
  - `migrate.ts:536-543` applies any unrecorded file in name order.
  - `tenant/0001:4-15` holds nothing `0000` needs once it revokes by name.
  - No tenant file loops over the catalog at migration time; `check:migrations` has no order rule.
  - The publication is a table list minus `STANDBY_SKIP` (`tools/standby/sync.mjs:99`).
  - Platform numbers 1202 and 1207 are free.
- **Order of the advisory locks:** sound. Every path takes `erp:migrate:<schema>` or `erp:online:<schema>` (session, polled), then `erp:staff-reach`, then the record row, then object locks. Flip takes `erp:migrate:meta` first and one database at a time. Replay takes source then target with a 60 s limit (`generated/replay.ts:332-343`).
- **The flip can end clean, and ACLs plus policies are the whole reach:**
  - No object in a tenant-side schema is granted to PUBLIC (0 rows), and `erp_admin` is a member of nothing.
  - Both roles connect through PUBLIC; neither has TEMP.
  - No tenant function tests a role name other than `erp_migrator`.
  - Only `ensureMetaTables` grants to `erp_admin` outside the migration files (`migrate.ts:315-320`).
- **Done twice, wrong tenant:** sound.
  - Claims stay one-statement leases (`lifecycle/tick.ts:179-204`, `fleet/cursors.ts`).
  - pg-boss `fetch` is exclusive.
  - `hosting.enter` guards every tenant transaction.
  - S07a's write-at-most-once holds.
- **Generated tables across a flip:** sound. They take their rights from the schema's defaults and are compared with `tenant.record_type_placements` (`generated/apply.ts:428-490`).