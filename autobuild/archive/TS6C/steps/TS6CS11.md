# TS6CS11 · The hourly capacity look (needs TS6A in main)

## Outcome

Once an hour the platform knows how large each shared and dedicated database is, and a shared one at 90 % of its
tenants or bytes takes no new tenants (TS6A's placement trigger then uses the next one). Only staff open it again.
It never closes the last one: then every sign-up would fail with `NO_DATABASE`.

1. `packages/server-admin/src/databases/capacity.ts`: `databaseCapacityTick(options)`, built like
   `lifecycle/parts-tick.ts` (seams for the clock, the list and the size read; never throws; errors through `throttledReport`):
   - runs when the job cursor `databases.capacity` holds an earlier UTC hour; sets it once every database of the
     hour was tried, so a call cut off by `deadline` goes on at the next call where it stopped: order `size_measured_at`
     oldest first (never measured before all), those already measured in this hour left out; up to 2 at once (a first look also reads a credential, and a process has 4 platform connections); at least
     one per call. One that failed in this hour is tried after all others in the hour's later calls (process memory is enough), so one that hangs never keeps the rest waiting;
   - a database without an admin credential is left out: one log line `db.capacity_skipped` with all their ids, nothing reported (other tracks' tests leave
     such rows, finding TS6A-F6). When the list cannot be read or `DATABASE_SECRET_KEYS` does not parse, that is reported **once**, not per database, and the hour stays open for what
     was not measured: so does the exemplar since TS6A's second head (a database skipped because the registry could not be read keeps its hour);
   - databases: state `active`, kind `shared` or `dedicated`. A dedicated one is skipped when it was measured before
     and `touched_at` is null or older than `size_measured_at` (it may be asleep, and nothing changed);
   - the size is `databaseSizeBytes` of `@erp/db` (TS6CS07) with a limit of 2 s, so a database that hangs cannot use up the route's time;
     `size_bytes` and `size_measured_at` (the read's time) are written as `erp_admin` on `platform.databases`;
   - tenants: rows of `platform.tenants` with that `database_id` and status not `closed`, one grouped query;
   - a **shared** database with tenants ≥ 90 % of `max_tenants` or bytes ≥ 90 % of `max_bytes`: `accepts_new = false`, but only while
     another active, accepting, shared database of the same region stays open. That condition and the update are one transaction that first
     locks the region's shared rows (`for update`, by id), so two looks can never close the last two. The line `db.capacity_full`
     (`databaseId`, `reason`: `tenants` or `bytes`, the two numbers) stands only when the update changed the row; for the last open one it has
     `lastOpen: true` and is also reported through `throttledReport`, once an hour. Nothing here ever sets `accepts_new` to true.
   This departs from design 2.12, which closes it always: write the line in docs/DECISIONS.md (Q30.43 has the reason).
2. The staff alert, so that this is never silent: a rule `database_last_open` in `packages/server-admin/src/fleet/alert-rules.ts`, built like
   its neighbours (severity `warning`, subject `database`, every 300 s, params `databaseId`, `reason` (`tenants` or `bytes`), `percent` as a count).
   It reads platform tables only and gives a condition for each active, accepting, shared database at 90 % or more of `max_tenants` or of
   `max_bytes` (`size_bytes`) while no other active, accepting, shared database of its region exists. It goes by itself when a second one
   accepts, or staff raise the limit or close it. "90 % full" and "last open one" are written once and shared with `capacity.ts`. Its text
   stands beside the texts of the other rules (packages/server-admin/src/fleet/locales; test/fleet/text.test.ts shows what is required).
3. `packages/server-admin/src/app.ts`: the call after `partsTick` in the cron route. Drain, parts and capacity share one deadline today, and a long
   drain leaves nothing for the other two: the drain gets `DRAIN_BUDGET_MS - TICKS_RESERVE_MS` (new constant, 3,000 ms), the `deadline` stays.
   Seam `capacityTick` in `AdminDeps`, `false` or a function, as `fleetTick` has. An app that was given a test's list of databases (`cronDrainSeams.databaseIds` or
   `cronPartsSeams.databaseIds`) and no `capacityTick` runs none: those tests share one platform, count what is reported, and must stay as they are.

## Read

- autobuild/steps/TS6C-common.md (all of it); docs/design/part-30.md 2.12; autobuild/SPEC.md Q30.43
- packages/server-admin/src/lifecycle/parts-tick.ts (the exemplar) and the helpers at the top of packages/server-admin/test/cron/parts.test.ts
- packages/server-admin/src/app.ts lines 80 to 120 (`AdminDeps`) and 315 to 375
- packages/server-admin/src/fleet/alert-rules.ts: the header and `TENANT_BAD_RULE`, and where the rules are listed (`grep -n _RULE`); how alert-rules.test.ts sets up a rule
- packages/db/migrations/platform/3000_database_registry.sql (columns); 3002_database_placement.sql lines 1 to 35 (its locks)

## Owns

- packages/server-admin/src/databases/capacity.ts, packages/server-admin/test/databases/capacity.test.ts (new); the call, its seam and the reserve in app.ts
- in packages/server-admin/src/fleet: the new rule in alert-rules.ts, its text; in test/fleet: its cases, and lists of rules that must now name it (add the name, loosen nothing)
- the option `capacityTick: false`, nothing else, where a test outside test/cron calls the cron route of an app without a list of databases (`grep -rln "internal/cron" packages/server-admin/test`)
- docs/DECISIONS.md (added lines)

## Do not change

- packages/db/**, packages/server/**, packages/server-admin/src/lifecycle/**, packages/server-admin/test/cron/**

## Tests

`accepts_new` of `main` on a shared test platform decides where other files' tenants go: never change it. Use a scratch
platform database of the file's own (packages/server-admin/test/staff-roles/scratch.ts).

## Tags

- `capacity-writes:` size and time stand in the row · `capacity-hourly:` a second call in the hour reads nothing
- `capacity-cut-off:` with the deadline spent, two calls reach every database once
- `capacity-reserve:` a drain that uses all its time leaves 3 s for parts and capacity
- `capacity-asleep:` a dedicated database untouched since its measure is not connected to; a touched one is
- `capacity-full-tenants:` 90 % closes, one below does not · `capacity-full-bytes:` the same for bytes
- `capacity-last-open:` the only accepting shared database of a region stays open, with `lastOpen` and one report; two full ones looked at by two calls at the same time: one stays open; another region's does not count
- `alert-last-open:` 90 % and alone: one condition for that database; with a second accepting one of the region, below 90 %, or closed: none
- `capacity-never-opens:` far below the limit a closed database stays closed · `capacity-dedicated:` a dedicated one is never closed
- `capacity-one-fails:` a database that fails or hangs is reported once, the others are measured, also when it comes first and the deadline is spent in every call
- `capacity-no-credential:` three databases without an admin credential: one line, no report; a key ring that does not parse: one report, and the next call tries again
- `s6c-4:` the statements sent to the tenant database, recorded, are the size read alone: no tenant is set, no table of schema `tenant` is named

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS11` passes (with all of packages/server-admin/test/cron, unchanged, and test/fleet)
- the report has the lines of the common file, `Verify: exit 0` among them

## Out of scope

- An alert for a database that was closed while others stay open (TS6D), the staff page that shows the size (TS6B).

## For the reviewer

- Staff opening a database, a new tenant being placed and the look in the same second: what stands in the row, and can they deadlock?
