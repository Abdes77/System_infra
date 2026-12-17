# TS6AS06 · The tenant transaction calls `hosting.enter`

## Outcome

Every tenant transaction of an app role is checked by the database it lands in, without one more
round trip, and a tenant that moved is found again once. In `inTenantTransaction`
(packages/db/src/tenant-db.ts), for every role but `migrator`:

- a **read** calls `hosting.enter($1::uuid, $2, false)` in its first statement, next to
  `set_config('app.tenant_id', $1, true)`;
- a **write** calls `hosting.enter($1::uuid, $2, true)` in its second statement, next to the
  shared records lock (`select hosting.enter(…), pg_advisory_xact_lock_shared(…)`), because on
  main the first statement of a write arms the statement timeout and the locks are taken in the
  second so that a lock wait runs under it (docs/DECISIONS.md, TS6A plan; design 2.4 said "first
  statement" before T02A's limits existed). The storage state is still read in the statement after.
- `$2` is the database id the transaction was routed by. The statement count per transaction
  stays exactly as before (KDB1: packages/db/test/hosting/round-trips.test.ts, frozen here).
- The four errors of design 2.4 are classes in packages/db/src/contract.ts, exported from
  index.ts: `TenantMovedError` (code `TENANT_MOVED`, `movedTo`), `TenantMovingError`
  (`TENANT_MOVING`), `TenantNotHostedError` (`TENANT_NOT_HOSTED`), `DatabaseMismatchError`
  (`DATABASE_MISMATCH`, the routed id and the database's own id; never retried). Only a `P0001`
  raised by the `enter` statement is mapped; the same text raised later by the caller's own SQL
  is not.
- On `TenantMovedError` or `TenantNotHostedError` the tenant's cached database id is dropped,
  `tenant_runtime` is read again, and the whole transaction runs once more on the new database if
  the id changed; otherwise the error is thrown. The caller's function runs at most once per
  attempt and never after a refusal; there is never a third attempt.
- The migrator skips the call (tools know which database they address; online steps and the
  future move tool write into an `incoming` copy).
- Frozen contract: tenancy §4.1, append after the description of `read` the sentence of design
  6.1, adapted to the statement placement above ("…the statement that sets the tenant of a read,
  and the statement that takes the records lock of a write, also call `hosting.enter(tenant,
  database id, write)`…"). `pnpm contract:record`, record line with `clause: tenancy.md §4.1 …`,
  a reason and `review: autobuild/reports/TS6AS06.review.md`.

## Read

- packages/db/src/testing.ts `createFromScratchTemplate`; packages/server-admin/test/staff-roles/scratch.ts
- docs/design/part-30.md 2.4 ("One round trip", "A refused tenant is retried once"), 5.1 cases 1 to 4, 6.1 (§4.1)
- packages/db/src/tenant-db.ts (whole; the comments on the first and second statement), packages/db/src/contract.ts (errors)
- packages/db/migrations/tenant/3001_hosting.sql (TS6AS05), packages/db/test/multi.ts (TS6AS05a), packages/db/src/registry.ts (TS6AS04a), the pools (TS6AS04b)
- packages/db/test/contract/tenant-context.test.ts (must pass unchanged), docs/contracts/tenancy.md §4.1
- docs/HOWTO.md "How to change a frozen contract"

## Owns

- packages/db/src/tenant-db.ts, packages/db/src/contract.ts, packages/db/src/index.ts
- packages/db/test/hosting/retry.test.ts (new), packages/db/test/hosting/transaction.test.ts (new)
- docs/contracts/tenancy.md §4.1, tools/contract-frozen.json, the record line

## Do not change

- packages/db/test/hosting/round-trips.test.ts (KDB1, written by TS6AS05a: the count must not grow)
- packages/db/test/hosting/enter.test.ts, catalog.test.ts (TS6AS05), packages/db/test/contract/** (frozen)
- packages/db/migrations/**

## Interfaces

- Provides the four error classes and the checked transaction. TS6AS07 maps the errors in the
  API; TS6D's move tool relies on `set_state`, the exclusive lock and the retry.

## Tests (fast; no sleeps)

- transaction.test.ts, on a tenant of the test target with rows set by `hosting.set_state` as the
  migrator for that tenant only (never `hosting.settings` of a shared database): `read_only`:
  `getTenantDb(...).read` passes, `commitChange` rejects with `TenantMovingError`; `incoming`
  and `restored`: both reject with `TenantNotHostedError`; `moved` with an unchanged platform
  route: `TenantMovedError` with `movedTo`; the caller's function was never called in any
  refusal; the migrator's transactions pass in every state; the lazy `active` row appears at the
  first write. `DatabaseMismatchError` (title prefix `hosting: 2.`): a platform database and a
  tenant database of the file's own, both copied once from the scratch template (the copy's own
  id is `main`); a registry row `x_<run>` in that platform with an `env` whose
  `TENANT_DATABASE_URL_X_<RUN>` points at the copied tenant database and a tenant placed on
  `x_<run>`; `tenantDbFor(id, role, env).read` rejects with `DatabaseMismatchError` (routed
  `x_<run>`, own `main`) before any row is read, and is never retried. Both copies are dropped in
  `afterAll`.
- retry.test.ts (title prefix `hosting: 1.`), on target `multi` (`multiEnv()`,
  `createMultiTenant`, `tenantDbFor(id, role, env)`): a tenant on `main` writes a row; then, as a
  move would, `set_state(tenant, 'moved', 'b')` in `erp_multi_a` and
  `platform.tenants.database_id = 'b'`; the next read and write as `client` and `admin` reach `b`
  after one refusal and see only `b`'s rows; without the platform update, the refusal is thrown
  after one lookup; the function ran once per transaction.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/db/test/hosting packages/db/test/tenant packages/db/test/registry packages/db/test/tx-limit.test.ts packages/db/test/write-path` passes, round-trips.test.ts unchanged, and `pnpm test:contract packages/db/test/contract` passes unchanged (the narrowest runs; the gate runs `pnpm verify`); report the wall time of your new files
- `node autobuild/steps/ts6a-checks.mjs contract TS6AS06` exits 0
- the gate runs the whole `pnpm test:split`, `pnpm kpi:k1 --gate` and `pnpm kpi:k4 --gate` (the transaction changed); run `pnpm test:split packages/db/test` and `pnpm kpi:k1 --gate` yourself in the background and say so

## Out of scope

The API's answer (TS6AS07); the move tool, notices and banners (TS6D).

## Review (independent, Opus at high; owed a Fable second look)

Read the whole route of a tenant transaction. Check: the hosting call precedes every read of
tenant rows and the caller's function in both modes; the database id passed is the one routed
by; the retry cannot loop, cannot run the caller's function twice, never retries
`DatabaseMismatchError` or `TenantMovingError`; only the `enter` statement's errors are mapped;
the migrator skips; the limits and the records lock behave as before; KDB1 unchanged; the
frozen §4.1 wording is accurate. Run the narrowest tests yourself and say which. A duplicate of existing code is a MUST finding. List each
changed frozen file by full path in the report.
