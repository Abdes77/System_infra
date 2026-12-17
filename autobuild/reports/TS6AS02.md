STATUS: DONE

# TS6AS02 · Placement trigger and the two guards

## Done when

- `pnpm verify` exits 0: ran in full (`pnpm verify > verify.log; echo exit $?`): `verify: pnpm typecheck ok in 52.7 s`,
  `verify: pnpm lint ok in 2.8 s`, `verify: pnpm check ok in 43.8 s`, `verify: pnpm test ok in 695.4 s`,
  `verify: ok in 695.5 s`, `exit 0`. In it: `packages/db/test/registry/placement.test.ts (16 tests) 803ms`,
  `packages/db/test/registry/functions.test.ts (7 tests)`, `packages/db/test/security/definer-functions.test.ts (3 tests)`,
  `packages/db/test/security/definer-rules.test.ts (48 tests)`,
  `packages/server/test/isolation/client-functions.test.ts (20 tests)` (CF-1: invoker),
  `packages/server/test/isolation/definer-temp-types.test.ts (6 tests)` all passed.
- `pg_ctlcluster 16 main start; pnpm db:migrate && pnpm db:migrate`: first run
  `migrate: applied platform/3002_database_placement.sql to erp_dev` / `migrate: ok, 1 file(s) applied`,
  second `migrate: ok, 0 file(s) applied` (again 0 at the end). `pnpm db:migrate --target split`:
  `migrate: ok, 1 file(s) applied`, then `ok, 0 file(s) applied`; exit 0. `pnpm check:migrations`: `migrations ok: 95 migration files`.
- `pnpm test packages/db/test/registry/placement.test.ts packages/db/test/platform`: `Test Files 4 passed (4)`, `Tests 94 passed (94)`.
- `pnpm test:contract packages/db/test/contract/platform-api.test.ts`: `Test Files 1 passed (1)`, `Tests 992 passed (992)`; no file under `packages/db/test/contract` changed.
- `node autobuild/steps/ts6a-checks.mjs contract TS6AS02`: `ts6a-checks contract: ok`, exit 0. `pnpm check:contract`: ok.
- `pnpm test:split packages/db/test` (run myself): `Test Files 74 passed (74)`, `Tests 2492 passed (2492)`, exit 0.

Wall time of placement.test.ts: 0.80 s in the verify run (0.3 s of cases alone; whole narrow run 2.5 s with the global setup); one scratch database, copied once from the template in `beforeAll`, dropped in `afterAll`.

## What was built

- `packages/db/migrations/platform/3002_database_placement.sql`:
  - `platform.tenants_place()` + trigger `tenants_place` (`BEFORE INSERT ON platform.tenants FOR EACH ROW`), design 2.6:
    `r := coalesce(new.region, d.region)`; rule 1 (shared, active, accepting, region r) locked `for share`; rule 2 (dedicated,
    active, region r) locked `for no key update`, then a separate statement checks that no tenant row (any status) is on it;
    rule 3: candidates (shared, active, accepting, region r) ordered by active-tenant count then id, each re-checked by a
    `for share` locking read with all its conditions (EvalPlanQual re-checks them after a wait), the first that holds wins;
    rule 4 `NO_DATABASE`. Sets `new.database_id` and `new.region`. Every state but `active` counts as not accepting.
  - `platform.databases_state_guard()` + trigger `databases_state_guard` (`BEFORE UPDATE OF state ON platform.databases`):
    `DATABASE_IN_USE` for `disabled`/`retired` while a tenant row points at the database (the update holds the row lock
    while the guard reads, so it sees an insert that held `for share`).
  - `platform.tenants_route_guard()` + trigger `tenants_route_guard` (`BEFORE UPDATE OF database_id ON platform.tenants`):
    only when the id changes; locks the target `for share` (`for no key update` when dedicated); `DATABASE_NOT_ACTIVE`
    unless `active`; `DATABASE_IN_USE` for a dedicated target that holds another tenant.
  - All invoker, `set search_path = pg_catalog, platform, pg_temp`, `returns pg_catalog.trigger`, every type qualified,
    no dynamic SQL, no grant. `provision_tenant`, `signup_insert`, `domain_request` not re-created.
- `DATABASE_NOT_ACTIVE` was already in `PlatformErrorCode` and `CODES` (TS6AS01): contract.ts and platform-api.ts unchanged.
- `docs/contracts/tenancy.md` §3, the `provision_tenant` row (frozen file changed:
  `/home/user/System_infra/docs/contracts/tenancy.md`), `tools/contract-frozen.json` rebuilt by `pnpm contract:record`,
  one `- CONTRACT` line at the end of `docs/DECISIONS.md` with `clause: tenancy.md §3 (provision_tenant row)`, a reason and
  `review: autobuild/reports/TS6AS02.review.md`.
- `packages/db/test/registry/placement.test.ts` (16 cases, ids and a region of their own per case): draining, disabled,
  preparing, retired, full, dedicated-draining, restore and other-region databases never get a tenant; a named accepting
  shared database is kept; fewest active tenants, ties by id, closed tenants not counted; a dedicated database holds one
  tenant (also a closed one; other region not kept; `accepts_new` irrelevant); two concurrent inserts on one empty dedicated
  database (first holds its transaction until `pg_locks` shows the second waiting): one keeps it, the other goes to the
  shared database, or `NO_DATABASE` without one; two concurrent inserts on a shared database do not wait (second connection
  `lock_timeout` 1 s, first transaction open); insert vs. state change to `disabled` in both orders; `NO_DATABASE`;
  `DATABASE_IN_USE` for `disabled` and `retired` (closed tenant), `draining` allowed, empty database disabled/retired;
  route guard refuses `draining`, `disabled`, `preparing` (`DATABASE_NOT_ACTIVE`) and an occupied dedicated database
  (`DATABASE_IN_USE`), allows an active shared one and an empty dedicated one; repoint vs. state change in both orders;
  `createTestTenant` lands on `main` with main's region; `provision_tenant` through `platformApi` lands on `main`, with
  `main` draining gives `PlatformApiError` `NO_DATABASE`, then lands on a second `eu` shared database (main restored in
  `finally`); a final check that no tenant of the scratch database is on a disabled/retired database or in another region.
  Every waiting connection has `lock_timeout` 5 s; every case a 30 s timeout.
- `packages/db/test/registry/scratch.ts` (new): the scratch helpers of functions.test.ts moved out so both files share them.

Rule 14 search: not a generic or standard piece (platform tenancy placement and locking); no search made, nothing copied.

## Deviations

- `packages/db/test/registry/functions.test.ts` (TS6AS01's test, not in Owns) now imports `platformUrlFor`,
  `superuserSql`, `createScratch(prefix)`, `envFor` and `dropScratch` from the new `scratch.ts` instead of defining them,
  so the placement test does not hold a second copy (rule 15 "never a duplicate"); its cases are unchanged and pass. DECISIONS line added.
- The route guard checks neither region nor `accepts_new`: a move sets `database_id` and `region` together and cross-region
  moves belong to TS6D/TS7B (design 2.21, 10.1); a move is not a new tenant. The state guard refuses `disabled`/`retired`
  whenever a tenant points at the database, also on an update that does not change the state. DECISIONS line added.
- Design 2.6 says the named database is locked `for update`; the brief (and the review-round-1 DECISIONS line) says
  `for share`/`for no key update`; the brief was followed.

Skipped: none.

UI deferred: none (no screen in this step).
