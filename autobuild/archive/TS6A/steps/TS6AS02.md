# TS6AS02 · Placement trigger and the two guards

## Outcome

A new tenant lands in a database chosen by one rule, whatever path inserts it (`provision_tenant`,
the staff console, `createTestTenant`, the seeds); a database that still serves a tenant cannot be
disabled or retired; and no tenant can be repointed at a database that may not hold it. Platform
migration `packages/db/migrations/platform/3002_database_placement.sql` creates:

- `platform.tenants_place()`, trigger `tenants_place` `BEFORE INSERT ON platform.tenants FOR EACH
  ROW`, design 2.6 with `d` the row of `new.database_id` and `r := coalesce(new.region, d.region)`:
  1. `d.kind = 'shared'`, `d.state = 'active'`, `d.accepts_new`, `d.region = r`: keep;
  2. `d.kind = 'dedicated'`, `d.state = 'active'`, `d.region = r`, and no `platform.tenants` row
     (any status) has `database_id = d.id`: keep;
  3. otherwise the database of kind `shared`, state `active`, `accepts_new`, region `r` with the
     fewest tenants of status `active`, ties by id, its conditions re-checked after its lock;
  4. none: `raise exception 'NO_DATABASE'`.
  It sets `new.database_id` and `new.region`. `draining` counts as not accepting.
  **Locks:** a shared database (rules 1 and 3) is locked `for share`, so concurrent inserts on
  `main` never wait on each other, while a state change (which takes the row for update) waits
  for them and they for it; a dedicated database (rule 2) is locked `for no key update` (it does
  not conflict with the foreign key's key-share lock), so two inserts on one empty dedicated
  database serialize, and the "no tenant row" check is a statement after the lock (READ
  COMMITTED: it then sees what the other committed).
- `platform.databases_state_guard()`, trigger `databases_state_guard` `BEFORE UPDATE OF state ON
  platform.databases`: `DATABASE_IN_USE` when the new state is `disabled` or `retired` and a
  `platform.tenants` row points at the database.
- `platform.tenants_route_guard()`, trigger `tenants_route_guard` `BEFORE UPDATE OF database_id ON
  platform.tenants` (when the id changes): locks the target database (`for share`; `for no key
  update` when dedicated) and refuses a target whose state is not `active`
  (`DATABASE_NOT_ACTIVE`) or a dedicated target that holds another tenant (`DATABASE_IN_USE`), so
  the state guard cannot be bypassed by repointing a tenant (TS6D's switch uses this path).
  `DATABASE_NOT_ACTIVE` joins `PlatformErrorCode` and `CODES` if TS6AS01 has not added it.

All three are **invoker** functions (client-functions.test.ts CF-1: every function of schema
`platform` is invoker), `set search_path = pg_catalog, platform, pg_temp`, every type
schema-qualified, no dynamic SQL, no grant. With only `main` accepting, every path that creates a
tenant lands on `main` with `main`'s region: the frozen `platform-api.test.ts` passes unchanged.
`provision_tenant`, `signup_insert` and `domain_request` are not re-created (T01A's `0126` rule
does not apply).

## Read

- docs/design/part-30.md: 2.6, 3.1 (the `3002` paragraph), 5.1 case 9, 6.1 (§3 `provision_tenant` row)
- docs/DECISIONS.md, the "TS6A plan (review round 1)" lines on locking and the route guard
- packages/db/migrations/platform/0126_launch_definer_types.sql lines 690-750 (`provision_tenant` today), packages/db/migrations/platform/3000_database_registry.sql (TS6AS01)
- packages/db/src/testing.ts lines 140-195 (`createTestTenant`) and `createFromScratchTemplate`; packages/server-admin/test/staff-roles/scratch.ts
- docs/HOWTO.md "How to add a definer function" (rules 2 to 4 hold for a trigger function), "How to change a frozen contract"; docs/contracts/tenancy.md §3

## Owns

- packages/db/migrations/platform/3002_database_placement.sql (new), packages/db/test/registry/placement.test.ts (new)
- packages/db/src/contract.ts, packages/db/src/platform-api.ts (only `DATABASE_NOT_ACTIVE`, if missing)
- docs/contracts/tenancy.md §3, the `provision_tenant` row only, with `tools/contract-frozen.json` and one `- CONTRACT` line at the end of docs/DECISIONS.md

## Do not change

- packages/db/test/contract/** (frozen; `platform-api.test.ts` passes unchanged)
- packages/db/migrations/platform/3000_database_registry.sql and every other applied migration

## Frozen contract (tenancy.md §3)

The `provision_tenant` row: "`database_id = 'main'` and that database's region" becomes
"`database_id` from the placement rule of the trigger `platform.tenants_place` (with only `main`
accepting, `main`) and that database's region" (design 6.1). `pnpm contract:record`, then the
record line with `clause: tenancy.md §3 (provision_tenant row)`, a reason and
`review: autobuild/reports/TS6AS02.review.md`.

## Tests (packages/db/test/registry/placement.test.ts)

**One** platform database of its own for the whole file, copied once from the scratch template in
`beforeAll` and dropped in `afterAll` (never one per case: `pnpm verify` is near its 1000 s
limit), because the cases change `accepts_new` and `state`, which would move other files' tenants
on the shared database. Each case uses database ids of its own inside it. Cases (attack cases
titled `hosting: 9. …`): a `draining`, `disabled`, full or other-region database never gets a new
tenant; fewest active tenants wins, ties by id; a dedicated database gets one tenant only; two
concurrent inserts on one empty dedicated database (two connections; the first holds its
transaction open until `pg_locks` shows the second waiting, never a sleep): one keeps it, the other
is placed elsewhere or refused; two concurrent inserts on a shared database do **not** wait on each
other; an insert racing a state change to `disabled` (either order) never leaves a tenant on a
disabled database; `NO_DATABASE`; `DATABASE_IN_USE` for `disabled` and `retired`; the route guard
refuses repointing a tenant at a `draining`, `disabled` or occupied dedicated database and allows
an active shared one; with only `main` accepting, `createTestTenant` and `provision_tenant` land on
`main`. Every waiting connection has a `lock_timeout` of a few seconds and every test an explicit
timeout. Report the file's wall time.

## Done when

- `pnpm verify` exits 0
- `pg_ctlcluster 16 main start; pnpm db:migrate && pnpm db:migrate` exits 0 twice; `pnpm db:migrate --target split` exits 0
- `pnpm test packages/db/test/registry/placement.test.ts packages/db/test/platform` passes (the narrowest run; the gate runs `pnpm verify`, which runs every test and the checks)
- `pnpm test:contract packages/db/test/contract/platform-api.test.ts` passes unchanged
- `node autobuild/steps/ts6a-checks.mjs contract TS6AS02` exits 0
- the gate runs the whole `pnpm test:split`; run the split tests of `packages/db/test` yourself (`pnpm test:split packages/db/test`) and say so

## Out of scope

Capacity and `accepts_new` changes by a tick (TS6C), the staff page (TS6B), the move itself
(TS6D), any change of `provision_tenant`'s body.

## Review (independent, Opus at high; owed a Fable second look)

Check the rule against design 2.6 line by line; the locks (shared `for share`, dedicated `for no
key update`); the races (two inserts on one dedicated database, insert against state change,
repointing against state change); that no tenant can end on a database of another region or not
active; invoker, `pg_temp` last, qualified types. Run the narrowest tests yourself and say which.
A duplicate of existing code is a MUST finding. List each changed frozen file by full path.
