# TS6AS05 · Hosting schema and the hosting check in SQL

## Outcome

Every tenant database can refuse a request for a tenant it does not serve, so a stale route can
never write in the wrong place. Tenant migration
`packages/db/migrations/tenant/3001_hosting.sql` creates schema `hosting`, `hosting.settings`,
`hosting.tenants` (protected with `tenant_fn.protect`) exactly as design part 30, 3.2, and:

- `hosting.enter(p_tenant_id uuid, p_database_id text, p_write boolean) returns void`,
  `security definer`, owner `erp_migrator`, executable by `erp_client` and `erp_admin` only. It
  sets `app.tenant_id` to `p_tenant_id` (transaction-local), then in this order (design 2.4):
  1. `DATABASE_MISMATCH` when `hosting.settings` has a `database_id` row and it is not
     `p_database_id` (before any row of `hosting.tenants` is read; the own id goes into the
     error's `detail`);
  2. for a write: `pg_advisory_xact_lock_shared(hashtextextended('erp:hosting:' || <tenant id as
     text>, 0))`;
  3. the tenant's row, read in a statement after the lock: none: a write inserts `active`
     (`on conflict do nothing`) only when the own id is known; a read does nothing; `active`:
     nothing; `read_only`: `TENANT_MOVING` for a write; `incoming`, `restored`:
     `TENANT_NOT_HOSTED`; `moved`: `TENANT_MOVED` with `moved_to` as the `detail`.
  Errors: `raise exception '<CODE>'` (SQLSTATE `P0001`, the code as the whole message) as in
  `platform_api`.
- `hosting.set_state(p_tenant_id uuid, p_state text, p_moved_to text)`: no grant (owner only);
  an upsert (`insert … on conflict (tenant_id) do update set state, moved_to, changed_at =
  now()`), so it also overwrites a row the lazy rule created; a null `p_state` deletes the row.
- `grant usage on schema hosting to erp_client, erp_admin`; `grant execute` on `enter` only;
  an explicit `revoke all` on both tables from both app roles and from `public`.

Both functions: `set search_path = pg_catalog, hosting, pg_temp` (`pg_temp` last), every type
schema-qualified, no dynamic SQL (docs/HOWTO.md "How to add a definer function"). The
row-level security of `hosting.tenants` binds the owner too (forced), so the function can only
see and insert the row of the tenant it set. Nothing is added to schema `tenant`, so the frozen
catalog test and the purges are untouched, and `tenant_fn.purge_tenant` leaves `hosting` rows
(a `moved` row must outlive the purge of the old copy).

Wire-up that must land with the migration, or the suites fail:
- `packages/db/test/client-role.extras.json`: `USAGE on schema hosting`, `EXECUTE on hosting.enter`
  (this brief extends it as tenancy §1.2 requires);
- `packages/server/test/isolation-inputs/definer-functions.ts`: an entry `'hosting.enter'`: a
  fresh tenant id with no row, the database id `'main'`, a read (nothing is written). The case
  calls it in every tenant database of the run; in database `b` under `pnpm test:split` it ends
  with `DATABASE_MISMATCH` in the baseline and in the shadow sessions alike, which the case
  accepts (it compares outcomes; say so in a comment beside the entry);
- `packages/server-admin/src/restore/outside.ts`: `'hosting.tenants': { treatment: 'keep', reason:
  … }` (a restore never rewinds which database serves the tenant; docs/HOWTO.md "Add a table that
  names a tenant outside schema tenant"); it is outside schema `tenant`, so it gets no
  `TENANT_TABLES` entry (docs/DECISIONS.md, TS6A plan);
- docs/contracts/tenancy.md §1.4: append "`hosting`: `USAGE` on the schema and `EXECUTE` on
  `hosting.enter` (S6)." to the `erp_client` list (design 6.1), `pnpm contract:record`, and the
  record line (`clause: tenancy.md §1.4 …`, a reason, `review: autobuild/reports/TS6AS05.review.md`).
  This clause moved here from TS6AS06 so the grant and the clause land together.

## Read

- docs/design/part-30.md 2.4, 3.2, 5.1 (cases 1 to 6), 6.1 (§1.4)
- packages/db/migrations/tenant/0090_functions_search_path_pg_temp.sql lines 15-60 (`protect`, `purge_tenant` with qualified types)
- packages/db/migrations/tenant/3810_restore_stage.sql (a recent tenant migration with definer functions and grants)
- packages/server/test/isolation-inputs/definer-functions.ts lines 1-40; packages/server-admin/src/restore/outside.ts
- packages/db/src/testing.ts `withConn`, `createFromScratchTemplate`; packages/server-admin/test/staff-roles/scratch.ts (a database of one's own)
- docs/HOWTO.md "How to add a definer function", "How to change a frozen contract"

## Owns

- packages/db/migrations/tenant/3001_hosting.sql (new)
- packages/db/test/hosting/catalog.test.ts, packages/db/test/hosting/enter.test.ts (new)
- the four wire-up files above, docs/contracts/tenancy.md §1.4, tools/contract-frozen.json, the record line

## Do not change

- packages/db/test/contract/** (frozen; `rls-catalog`, `client-role`, `sql-isolation` pass unchanged)
- every applied migration; packages/db/src/tenant-db.ts (the app calls `enter` from TS6AS06)

## Tests (fast; every wait observed, never slept)

- catalog.test.ts, in every tenant database of the run (`tenantDatabases()`): schema `hosting`
  with exactly the two tables and two functions; forced row-level security and the one policy
  `tenant_isolation` on `hosting.tenants`; no table privilege for `erp_client`, `erp_admin` or
  `public`; `EXECUTE` on `enter` for exactly the two app roles, none on `set_state`; owner,
  definer, path and no overload.
- enter.test.ts (KDB2), in **one** tenant database of its own for the file, copied from the
  scratch template in `beforeAll` and dropped in `afterAll`, so the test can set, change and
  remove its own id freely: for every state (none, `active`,
  `read_only`, `incoming`, `moved`, `restored`) × `erp_client`, `erp_admin` × read, write, the
  outcome of the design 2.4 table, with titles of the attack cases starting `hosting: 1.` to
  `hosting: 6.` as design 5.1 numbers them; `DATABASE_MISMATCH` before any row is read; the lazy
  row: inserted by a write when the own id is set, never by a read, never without an own id,
  never over an existing row (`hosting: 5.`); `42501` for both app roles on `select`, `insert`,
  `update`, `delete` of both tables and on `set_state` (`hosting: 6.`); `enter` cannot touch
  another tenant's row; `set_state` over a row the lazy rule created replaces it; the lock case (`hosting: 4.`): a write transaction holds the shared lock,
  a second connection asks `pg_advisory_lock(hashtextextended('erp:hosting:' || tenant, 0))` and
  is granted only after the write ends (seen in `pg_locks`, with a short `lock_timeout` and test
  timeout).

## Done when

- `pnpm verify` exits 0
- `pg_ctlcluster 16 main start; pnpm db:migrate && pnpm db:migrate` exits 0 twice; `pnpm db:migrate --target split` exits 0
- `pnpm check:migrations` exits 0
- `pnpm test packages/db/test/hosting packages/db/test/security packages/server-admin/test/restore/outside.test.ts packages/server/test/isolation/definer-temp-types.test.ts packages/server/test/isolation/client-functions.test.ts packages/db/test/jobs-roles.test.ts` passes, and `pnpm test:contract packages/db/test/contract` unchanged (the narrowest runs; the gate runs `pnpm verify`, which runs every test and the checks); report the wall time of your new files
- `node autobuild/steps/ts6a-checks.mjs contract TS6AS05` exits 0

## Out of scope

Writing the own id at migration time and target `multi` (TS6AS05a); calling `enter` from
`inTenantTransaction` and the retry (TS6AS06); the API error (TS6AS07).

## Review (independent, Opus at high; owed a Fable second look)

Check: `enter` sets the very tenant it checks and cannot be made to insert or read for another;
the mismatch check comes before any row is read; the write lock is taken before the row is read
and the read sees a state committed while it waited; `read_only` refuses writes only; app roles
hold nothing on the tables nor on `set_state`; `pg_temp` last, qualified types; the frozen
wording equals design 6.1; `hosting.tenants` classified in `RESTORE_OUTSIDE`. A duplicate of
existing code is a MUST finding. List each changed frozen file by full path in the report.
