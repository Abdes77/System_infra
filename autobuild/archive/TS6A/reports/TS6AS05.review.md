# TS6AS05 review · Hosting schema and the hosting check in SQL

No changes needed.

## Frozen files changed by the step

- /home/user/System_infra/docs/contracts/tenancy.md (§1.4: one sentence appended to the
  `erp_client` list, "`hosting`: `USAGE` on the schema and `EXECUTE` on `hosting.enter` (S6).").
  The wording is the same as design part 30, 6.1. The record line is at the end of
  docs/DECISIONS.md (`CONTRACT 2026-12-18 … clause: tenancy.md §1.4 … review:
  autobuild/reports/TS6AS05.review.md`). The hash in tools/contract-frozen.json was recorded
  again, and `node autobuild/steps/ts6a-checks.mjs contract TS6AS05` prints `ok`.
- Nothing under `packages/*/test/contract/**` changed.

## What I checked

- **`enter` checks the tenant it sets itself.** `enter` sets `app.tenant_id` to `p_tenant_id`
  for the transaction. Every read and insert of `hosting.tenants` is filtered by that same id.
  The forced RLS policy from `tenant_fn.protect` applies to the owner as well, because
  erp_migrator has no BYPASSRLS (`tools/test/sample.test.ts` checks this). So `enter` cannot
  read or insert another tenant's row, whatever `app.tenant_id` the caller set before. A test
  covers this case.
- **Order of the checks (design 2.4).**
  - The null-argument check runs first, then `set_config`, then the read of `settings`.
  - `DATABASE_MISMATCH` comes before the advisory lock and before any read of `tenants`. The
    detail is the database's own id. A null `p_database_id` also counts as a mismatch, through
    `is distinct from`.
  - The shared xact lock uses the key `'erp:hosting:' || tenant::text`.
  - The row is read in a separate statement after the lock. `enter` is VOLATILE, so under
    READ COMMITTED that statement takes a fresh snapshot and sees a flip that was committed
    while the write waited. A test proves this.
  - The outcome for each state matches the table in 2.4. `read_only` refuses only writes.
  - The lazy insert happens only for a write, only when the own id is set, and uses
    `on conflict do nothing`.
- **Privileges.**
  - Both tables have `revoke all` from `public`, erp_client and erp_admin.
  - `enter` is revoked from `public` and granted only to the two app roles.
  - `set_state` has no grant.
  - The catalog test checks the ACLs, `has_*_privilege`, the owner, the definer flag, the path
    and that there are no overloads.
- **Definer rules.** Both functions use `search_path = pg_catalog, hosting, pg_temp`. Every type
  is qualified (`pg_catalog.uuid/text/bool/void`, every `::` cast). Neither function uses
  dynamic SQL. `security definer` on `set_state` is a recorded deviation: it has no grant and
  restores the caller's `app.tenant_id` the way `purge_tenant` does. It adds no exposure.
- **Wire-up.**
  - client-role.extras.json gains `USAGE on schema hosting` and `EXECUTE on hosting.enter`.
  - The definer-functions.ts entry is a fresh tenant, `'main'`, a read. Its comment says that
    `DATABASE_MISMATCH` is accepted in database `b`.
  - `RESTORE_OUTSIDE` gets `'hosting.tenants': keep`. It gets no `TENANT_TABLES` entry.
  - Nothing is added to schema `tenant`.
- **Tests are honest.** The 24 cases of state × role × mode are covered, plus attack cases
  `hosting: 1.` to `hosting: 6.`. The tests run in a scratch database of their own, created and
  dropped by the file. They observe locks in `pg_locks` and never sleep. A lock-timeout control
  proves that the access-exclusive lock really blocks a matching id, so the claim that the
  mismatch path reads no row is actually tested. `set_state` replaces a lazy row and deletes the
  row on null. `purge_tenant` leaves the `moved` row in place.
- **No duplicates.** The tests reuse `createScratch` and `dropScratch` from
  packages/db/test/registry/scratch.ts and `tenant_fn.protect`. Nothing was copied, so no
  THIRD_PARTY.md row is due.
- **Commands I ran.**
  - `pnpm db:migrate`: exit 0.
  - `pnpm check:migrations`: ok, 96 files.
  - `node autobuild/steps/ts6a-checks.mjs contract TS6AS05`: ok.
  - The narrow test run named in the brief: 11 files and 174 tests passed.
  - `pnpm verify`: ok in 646 s (903 files passed, 17 skipped; 32609 tests passed), exit 0.
