STATUS: DONE

# TSEC1S05 · TEMP on the app databases: decided, and revoked from PUBLIC

## Decision: no role needs TEMP, so it is revoked (2a)

Search of the product and its tools:

```
$ grep -rniE "temp(orary)? +(table|view|sequence)|create +(or replace +)?(type|function|domain) +pg_temp|on commit drop" packages apps tools templates e2e --include=*.ts --include=*.tsx --include=*.mjs --include=*.sql
packages/server/test/isolation/definer-temp-types.test.ts:307,308,312,325,328,369   (inside withTempObjects sessions)
packages/db/src/testing.ts:299,301   (withTempObjects' guard tables, created as the local superuser)
packages/db/test/security/with-temp-objects.test.ts:36,37,39,84,108,159   (withTempObjects)
packages/db/test/security/definer-rules.test.ts:532-544   (strings a lint rule reads; never executed)
```

Nothing an app role runs. The same pattern over the database libraries (`--include=*.js *.mjs *.cjs *.ts`, `-l`):
`node_modules/.pnpm/*/node_modules/{pg-boss,better-auth,drizzle-orm,postgres}` (every copy, 12 directories): no file matched.

With the revoke applied locally: `pnpm verify` exit 0 (10510 tests passed; `grep -c "permission denied to create temporary"` in its log: 0), `pnpm kpi:k1 --gate` 0 leaks. No 42501 anywhere.

## Done when

- `pnpm verify` → `verify: ok`, exit 0 (Test Files 359 passed | 7 skipped; Tests 10510 passed | 13 skipped).
- `pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split` → applied 0095 to erp_dev, erp_test, erp_test_tenant, erp_test_tenant_b; rerun exits 0 (`migrate 0`).
- `docs/DECISIONS.md` holds `- TSEC1S05: TEMP is revoked from PUBLIC. Searched: ...` and the `- CONTRACT ... clause: tenancy.md §1.1 ... review: autobuild/reports/TSEC1S05.review.md` line, both at the end.
- `pnpm test packages/db/test/security/temp-privilege.test.ts packages/db/test/security/with-temp-objects.test.ts` → Test Files 2 passed, Tests 28 passed. Under `pnpm test:split` → Test Files 2 passed, Tests 42 passed.
  Negative check: `grant temporary on database erp_test to public` → temp-privilege.test.ts: 8 failed of 8; then revoked again.
- `PGPASSWORD=erp_client_local psql -X -h localhost -U erp_client -d erp_test -c 'create temp table t (a int)'` → `ERROR:  permission denied to create temporary tables in database "erp_test"`.
- `docs/HUMAN_TODO.md` section 3, item 3.1 holds the `(TSEC1)` sub-line directly after the `(T02A) Create a fourth role` line.
- `docs/contracts/tenancy.md` §1.1 now ends "... holds `CREATE` on no database, nor `TEMP` (revoked from `PUBLIC` by migration `0095`; on a database `erp_migrator` does not own, its owner revokes it)."; `pnpm contract:record` rebuilt `tools/contract-frozen.json` (sha256 86d42bb6...), its line filled and appended.
- `pnpm test:contract packages/server/test/isolation/definer-temp-types.test.ts` → 1 file, 6 tests passed (with the revoke in place).
- `pnpm kpi:k1 --gate` → `K1: 0 leaks (400 cases, 0 failed; tenant tables covered 12 of 12; tenant procedures covered 35 of 35; tenant jobs covered 1 of 1)`, exit 0.
- `K4_STEP=TSEC1S05 pnpm kpi:k4 --gate` → exit 0: `K4: 0 failed of 5109 requests ... jobs: 1534 events counted, 0 lost, 0 run twice; target met`. A first run missed by one request (`update` 502 `proxy: B failed: read ECONNRESET`, no 42501 or "temporary" in its log; a load flake), the second run met the target.
- `git status --short` → only `docs/DECISIONS.md`, `docs/HUMAN_TODO.md`, `docs/contracts/tenancy.md`, `tools/contract-frozen.json`, the two 0095 files, the new test, `autobuild/kpi.json`, `docs/KPI_LOG.md`, this report, and `autobuild/state.json` (modified by the orchestrator before this step began).

## What was built

- `packages/db/migrations/platform/0095_revoke_temp_from_public.sql` and `packages/db/migrations/tenant/0095_revoke_temp_from_public.sql` (same content): a `do` block that runs `format('revoke temporary on database %I from public', current_database())` and the same for each `pg_roles` row `like 'erp\_%'` other than `current_user`. It grants nothing and names no role. A non-owner gets only a warning from REVOKE, so the file still succeeds. It can run twice.
- `packages/db/test/security/temp-privilege.test.ts`: for `platform` and every `tenantDatabases()` target, checks that PUBLIC (grantee 0) holds no TEMPORARY in `aclexplode(coalesce(datacl, acldefault('d', datdba)))`; that `has_database_privilege` TEMP is false for `erp_client`, `erp_admin` and `erp_dispatch`; that `create temp table` as client and as admin (`withConn`) fails with 42501; and that `withTempObjects('client', …)` still creates and uses one, after which the role holds no TEMP. The `withTempObjects` case is short and has a 30 s timeout.
- `withTempObjects` needed no change: it grants TEMP to the role inside its own transaction, which is never committed.

## For the chain session

- Tests of other tracks that create temporary objects as an app role must use `withTempObjects` after they merge `main`. T14R's `packages/db/test/platform/fx-rates.test.ts` does this with `withConn('client', …)` (that file is not on this branch). After the merge, run the search above again over `packages/**/test`.
- A database made by `create database … template …`, or by a restore, has `TEMP` for `PUBLIC` again: PostgreSQL does not copy database-level privileges from the template, and the copied `meta.schema_migrations` records 0095 as applied, so it is not re-run. This lasts until the statement in the HUMAN_TODO 3.1 checklist is run. `pnpm isolation:probe` does not read this privilege; TSEC1S06 records that as an open finding.
- Every `create database` in `tools` (`grep -rn "create database" tools`):
  - `tools/db/setup.mjs:28`: owner erp_migrator, then `pnpm db:migrate` runs 0095, so it is revoked.
  - `tools/e2e/reset.mjs:27`, `tools/kpi/jobs.mjs:315`, `tools/rehearse/upgrade.mjs:512`, `tools/perf/seed.ts:50`, `tools/perf/fleet-seed.ts:67`: owner erp_migrator, then migrated, so it is revoked by 0095.
  - `tools/rehearse/recovery.mjs:102,114` and `tools/rehearse/restore.mjs:150,159`: the source is migrated (revoked). The recovery or restore copy is filled from a dump and its migrations are recorded as applied, so TEMP is back for PUBLIC there. These are local rehearsals only.
  - `tools/kpi/k1-selftest.mjs:86`: `create database … template erp_test` gives a scratch copy with TEMP for PUBLIC again. It does not affect the outcome: the K1 self-test plants its objects through the superuser.
  - `tools/rehearse/test/hosted-restore.test.ts:43` (owner is the test's base role) and `tools/backup/test/support.ts:81` (scratch tables only): scratch databases with no app schema, where PUBLIC keeps TEMP.

## Rule 14

Nothing outside was needed and no package was added.

Deviations: none. The migration also revokes from existing `erp_…` roles other than the one running it, as the brief says. On a fresh setup this is a no-op, because no role holds a direct grant.

Skipped: none. The hosted-database case, where erp_migrator does not own the database, cannot be run here. It is the `(TSEC1)` line in `docs/HUMAN_TODO.md` item 3.1.
