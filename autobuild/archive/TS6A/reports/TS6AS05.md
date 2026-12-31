STATUS: DONE

# TS6AS05 · Hosting schema and the hosting check in SQL

Built: tenant migration `packages/db/migrations/tenant/3001_hosting.sql` (schema `hosting`,
`hosting.settings`, `hosting.tenants` as design 3.2, protected by `tenant_fn.protect`;
`hosting.enter` and `hosting.set_state`, both `security definer`, owner erp_migrator,
`set search_path = pg_catalog, hosting, pg_temp`, every type qualified, no dynamic SQL; `revoke all`
on both tables from `public, erp_client, erp_admin`; `EXECUTE` on `enter` for erp_client and
erp_admin only, `set_state` revoked from public with no grant), the tests
`packages/db/test/hosting/catalog.test.ts` and `packages/db/test/hosting/enter.test.ts`, and the
four wire-ups.

## Done when

- `pnpm verify` exits 0: ran it in full (in the background, waited for it):
  `verify: pnpm typecheck ok in 49.8 s`, `lint ok in 3.6 s`, `check ok in 42.2 s`,
  `pnpm test ok in 682.5 s`, `Test Files 903 passed | 17 skipped (920)`,
  `Tests 32609 passed | 30 skipped`, `verify: ok in 682.6 s`, exit 0.
- `pg_ctlcluster 16 main start; pnpm db:migrate && pnpm db:migrate`: first run
  `migrate: applied tenant/3001_hosting.sql to erp_dev` / `ok, 1 file(s) applied`, second run
  `migrate: ok, 0 file(s) applied`, both exit 0. `pnpm db:migrate --target split`:
  `applied tenant/3001_hosting.sql to erp_test_tenant`, `... to erp_test_tenant_b`,
  `ok, 2 file(s) applied`, exit 0.
- `pnpm check:migrations`: `migrations ok: 96 migration files`, exit 0.
- `pnpm test packages/db/test/hosting packages/db/test/security packages/server-admin/test/restore/outside.test.ts packages/server/test/isolation/definer-temp-types.test.ts packages/server/test/isolation/client-functions.test.ts packages/db/test/jobs-roles.test.ts`:
  `Test Files 11 passed (11)`, `Tests 174 passed (174)`, 9.0 s.
  `pnpm test:contract packages/db/test/contract`: `Test Files 7 passed (7)`,
  `Tests 1501 passed (1501)`; no file under `packages/db/test/contract/` changed.
  Also under `pnpm test:split` (main and b): the hosting files, definer-temp-types and the
  client-role contract test pass (`Tests 83 passed`).
  Wall time of the new files (from `.tmp/verify/vitest.json` of the verify run):
  `catalog.test.ts` 0.05 s (6 tests), `enter.test.ts` 0.67 s (39 tests; the scratch database
  copy and drop run in the hooks); `node autobuild/steps/ts6a-checks.mjs testtime`:
  `total 1.9 s of 90 s`, ok.
- `node autobuild/steps/ts6a-checks.mjs contract TS6AS05`: `ts6a-checks contract: ok`, exit 0.

What the tests prove:
- catalog.test.ts, per tenant database of the run: schema and both tables owned by erp_migrator,
  exactly `settings` and `tenants`; `hosting.tenants` keyed by `tenant_id`, forced RLS, the one
  policy `tenant_isolation` (for all, to public, on `app.tenant_id`); no table or column privilege
  for erp_client, erp_admin or PUBLIC, the ACL of both tables only erp_migrator; schema `USAGE`
  for both app roles, `CREATE` for neither, nothing for PUBLIC; exactly `enter(uuid, text,
  boolean)` and `set_state(uuid, text, text)`, owner, definer, path `pg_catalog, hosting,
  pg_temp`, no overload; `EXECUTE` on `enter` for exactly erp_admin and erp_client, on
  `set_state` for no app role and not PUBLIC.
- enter.test.ts, in a database of its own (`erp_ts6a_hosting_*`, a copy of the scratch
  template, dropped in `afterAll`): the 2.4 table for every state (none, active, read_only,
  incoming, moved, restored) × erp_client, erp_admin × read, write (24 cases); `hosting: 1.`
  moved refused with `moved_to` as detail; `hosting: 2.` DATABASE_MISMATCH with the own id as
  detail for every state, role, mode and wrong id (`main`, other, `''`, null), and before any
  row is read: with `hosting.tenants` locked access-exclusive by the owner, a matching id waits
  (`55P03` under a 100 ms `lock_timeout`) while a wrong id is refused at once; a write with a
  wrong id is refused at once while a mover holds the tenant's exclusive lock; a refused write
  leaves no lazy row; `hosting: 3.` incoming and restored; `hosting: 4.` read_only refuses
  writes, allows reads; the lock case (writer's shared lock seen granted in `pg_locks`, the
  mover's `pg_advisory_lock` seen waiting and granted only after the write ends; a write that
  waited behind the mover reads the `read_only` flip committed while it waited; a read passes
  while the mover holds the lock); `hosting: 5.` no row by a read, none without an own id, none
  over an existing row; `hosting: 6.` 42501 for both app roles on select/insert/update/delete of
  both tables and on `set_state`; `enter` sets `app.tenant_id` to its own argument whatever the
  caller set, and cannot check or write another tenant's row; the lazy row is inserted by a write
  with the own id known; `set_state` replaces a lazy row, deletes on null, keeps the checks
  (23514), touches only its tenant and restores the caller's `app.tenant_id`;
  `tenant_fn.purge_tenant` leaves a `moved` row.

## Frozen files changed

- /home/user/System_infra/docs/contracts/tenancy.md (§1.4, one sentence appended:
  "`hosting`: `USAGE` on the schema and `EXECUTE` on `hosting.enter` (S6)."), with
  /home/user/System_infra/tools/contract-frozen.json rebuilt by `pnpm contract:record` and the
  `- CONTRACT 2026-12-18` record line at the end of docs/DECISIONS.md
  (review: autobuild/reports/TS6AS05.review.md).

## Search (rule 14)

Not a generic or standard piece (tenant isolation and platform-specific SQL), so no package
search. Reused existing code: `tenant_fn.protect`, `createScratch`/`dropScratch`/`platformUrlFor`
of `packages/db/test/registry/scratch.ts` (no second scratch helper).

Deviations:
- `hosting.set_state` is `security definer` too (the brief's "both functions … owner, definer"
  read that way): with no grant, only the owner (and a superuser) can call it, and a superuser
  caller still runs as erp_migrator under the forced policy. DECISIONS line added.
- Both functions refuse a null tenant (and `enter` a null write flag) with `invalid_argument`
  (P0001), which design 2.4 does not name. DECISIONS line added.
- The `hosting.enter` entry of definer-functions.ts says DATABASE_MISMATCH in database `b`
  happens once the own id is written (TS6AS05a); in this step no own id is written anywhere, so
  the valid call passes everywhere today.
- The comment at the top of `outside.ts` names `hosting` among the tenant-database schemas.

Skipped: none (no live check; no HUMAN_TODO entry).

UI deferred: none (no screen in this step).
