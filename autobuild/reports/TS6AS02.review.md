No changes needed.

# TS6AS02 review · Placement trigger and the two guards

Frozen contract files changed by the step:
- /home/user/System_infra/docs/contracts/tenancy.md (§3, the `provision_tenant` row only; the text matches the brief and design 6.1 word for word; sha256 f5e166eb… matches `tools/contract-frozen.json` and the `- CONTRACT` line at the end of docs/DECISIONS.md, whose clause, reason and `review:` field are as the brief asks)

No file under `packages/*/test/contract/**` changed.

## What I checked

- **Rule against design 2.6, line by line** (migration 3002 `platform.tenants_place`): `r := coalesce(new.region, d.region)`; rule 1 (shared, active, accepts_new, region r) keeps; rule 2 (dedicated, active, region r, no tenant row of any status) keeps; rule 3 picks the shared, active, accepting database of region r with the fewest `active` tenants, ties by id, re-checking every condition in the locking read (EvalPlanQual re-evaluates the WHERE on the newest row version after a wait); rule 4 `NO_DATABASE`. `new.database_id` and `new.region` are set on every keep path. An unknown or null `database_id` falls to rule 3 in `new.region` (no region: `NO_DATABASE`). Every state except `active` counts as not accepting.
- **Locks:** rules 1 and 3 take `for share` (no conflict between inserts; conflicts with the `for no key update` of an update of `state`/`accepts_new`); rule 2 takes `for no key update` (no conflict with the FK's key-share, conflicts with itself), and the "no tenant row" check is a separate statement after the lock, so under READ COMMITTED it sees the other insert once committed. The design's "locked `for update`" is superseded by the brief and the review-round-1 DECISIONS line; the builder followed the brief and said so.
- **Races:** two inserts on one empty dedicated database serialize (second goes to rule 3 or `NO_DATABASE`); insert vs. state change in both orders (the BEFORE UPDATE trigger runs after the update has the row lock, and its query takes a fresh snapshot, so it sees a committed insert); repoint vs. state change in both orders (route guard's locking read returns the newest version, so it sees `disabled`); two repoints or a repoint and an insert onto one empty dedicated database serialize on `for no key update`. A repoint *away* from a database while it is being disabled is refused conservatively (`DATABASE_IN_USE`), which is safe.
- **State guard:** `DATABASE_IN_USE` for `disabled`/`retired` while any tenant row (any status) points at the database; other states and other columns are free.
- **Route guard:** only when `database_id` changes; `DATABASE_NOT_ACTIVE` unless `active`; `DATABASE_IN_USE` for an occupied dedicated target (excluding the tenant itself). It does not check the region (DECISIONS line by the builder): the design's switch (2.21, 10.1) writes `database_id` and `region` together and the brief lists only state and occupancy; a region check would also need a new error code outside this step's Owns. Note for TS6D: the switch must write `region` with `database_id`, as 2.21 says; nothing in the database enforces it on update.
- **Function hygiene:** all three are invoker, `set search_path = pg_catalog, platform, pg_temp`, `returns pg_catalog.trigger`, types qualified (`pg_catalog.text`, `pg_catalog.count`), no dynamic SQL, no grant. `provision_tenant`, `signup_insert`, `domain_request` not re-created. Roles that insert or repoint tenants (`erp_migrator`, `erp_admin`, definer functions owned by the migrator) hold UPDATE on `platform.databases`, which the locking reads need; `erp_client` inserts only through definer functions.
- **Every insert path** (`provision_tenant`, `createTestTenant`, for-each-tenant test, perf and fleet seeds, hosted-restore test, e2e tenants list, prune tool's repoint to `main`) names an active, accepting shared database (registry defaults are shared/active/accepting), so each keeps its database; none uses an upsert on `platform.tenants`.
- **Error codes:** `NO_DATABASE`, `DATABASE_IN_USE`, `DATABASE_NOT_ACTIVE` already in `PlatformErrorCode` and `CODES` (TS6AS01); contract.ts and platform-api.ts unchanged.
- **Tests (placement.test.ts):** one scratch database per file (beforeAll/afterAll), ids and region per case, every brief case present with `hosting: 9.` titles; races use two connections and `pg_locks` (no sleep), waiting connections have `lock_timeout` (5 s, 1 s for the no-wait case so a wait fails), every case a 30 s timeout; assertions are specific (database id, region, error message, counts). The shared-database no-wait case would fail with 55P03 if inserts waited. Wall time 0.75 s in my verify run.
- **Refactor:** the scratch helpers moved from functions.test.ts to packages/db/test/registry/scratch.ts (reuse, not a duplicate); functions.test.ts cases unchanged and passing; stale-database cleanup still scoped to each file's prefix.
- **Duplicates / third-party:** no duplicate of existing code; nothing copied, no THIRD_PARTY.md row needed.
- **Minor, not changed:** `platform.tenants` has no index on `database_id`, so rule 2's check, rule 3's counts and the state guard scan the table; rule 1 (the common path, `main` named) does not. Cheap at today's sizes; worth an index when TS6C's capacity tick counts tenants per database. Adding it here would mean editing an already applied migration.

## Commands I ran

- `pg_ctlcluster 16 main start; pnpm db:migrate` twice: `ok, 0 file(s) applied` both times; `pnpm db:migrate --target split`: `ok, 0 file(s) applied`.
- `pnpm test packages/db/test/registry packages/db/test/platform`: 6 files, 103 tests passed (placement and functions included).
- `pnpm test:contract packages/db/test/contract/platform-api.test.ts`: 992 tests passed.
- `node autobuild/steps/ts6a-checks.mjs contract TS6AS02`: `ts6a-checks contract: ok`, exit 0.
- `pnpm verify`: `verify: ok in 661.1 s`, exit 0 (898 files passed, 17 skipped).
- I did not run `pnpm test:split packages/db/test` again; the builder reports it passing and I changed nothing.
