# Review of TSEC1S05: TEMP on the app databases, decided, and revoked from PUBLIC

No changes needed.

I did not see the work being built. I read the brief, the diff `dd5f6ba..649b260`, `packages/db/src/testing.ts`, `packages/db/src/migrate.ts`, `tools/db/setup.mjs` and the tests beside the new one, and ran every "Done when" command myself.

## Frozen contract files changed by this step

- `docs/contracts/tenancy.md` (§1.1: "… holds `CREATE` on no database, nor `TEMP` (revoked from `PUBLIC` by migration `0095`; on a database `erp_migrator` does not own, its owner revokes it).")

The sentence matches the brief word for word and nothing else in the file changed. Its hash (`86d42bb6…8cb4`) is the one in `tools/contract-frozen.json` and in the `- CONTRACT` line at the very end of `docs/DECISIONS.md`, which names clause `tenancy.md §1.1`, a reason and this report. I did not edit the file, so `pnpm contract:record` was not run again.

## The decision, checked against the code

- **The brief's search**, run again over `packages apps tools templates e2e`: it finds only the tests of this track (through `withTempObjects`), `withTempObjects` itself (its guard tables, created as the local superuser), strings that `definer-rules.test.ts` feeds to a lint rule, and comments in the new files.
- **A wider search** for forms the brief's pattern misses (`select … into temp`, `create … pg_temp.<name>` for tables, `unlogged`, materialized views): nothing in product code. The only hits are the CTE keyword `as materialized` in `packages/records/src/store/index-plan.ts` and a label in `isolation-probe.ts`. There is no materialized view, so nothing runs `refresh materialized view concurrently`, the one statement that creates a temporary table without saying so.
- **The libraries** (`pg-boss`, `better-auth`, `postgres`, every copy under `node_modules/.pnpm`): no match. `drizzle-orm` matches my wider pattern only in its SQL builder for materialized views, which the product does not use.
- **One role, `erp_dispatch`:** it runs pg-boss statements and the `jobs` schema only; pg-boss 12.41.0 creates no temporary object.
- **The hosted case.** There `erp_migrator` is not the owner and loses `TEMP` too once the owner runs the statement of the checklist. No migration and no tool that runs as `erp_migrator` creates a temporary object, so that is safe.
- With the revoke in place, `pnpm verify` passes and its log holds no `permission denied to create temporary`.

The decision to revoke is right.

## The migration

Both `0095` files are byte-identical. I ran the file with `psql` as `erp_migrator` on scratch databases (dropped afterwards):

| Case | Result |
| --- | --- |
| Database owned by another role, default privileges | One warning per statement (`no privileges could be revoked`), exit 0, privileges unchanged |
| Owner had revoked everything from `PUBLIC` and granted `erp_migrator` only `CONNECT` | Warnings, exit 0 |
| `erp_migrator` is a member of the owning role | `TEMP` revoked from `PUBLIC`, exit 0 |
| `erp_migrator` owns it; `PUBLIC`, `erp_dispatch` and `erp_client` each hold a direct `TEMP` grant, `erp_client` also `CONNECT` | All three `TEMP` grants gone, `CONNECT` kept; a second run changes nothing |

- It cannot fail where the migrator is not the owner: PostgreSQL raises a hard error only when the role holds no privilege at all on the database, and a role that connected holds `CONNECT`.
- It names no role: the list comes from `pg_roles` (`like 'erp\_%'`, not the running role). It contains no `grant`.
- `packages/db/src/migrate.ts` runs each file in one transaction, so a partial revoke is not possible.

Two things I looked at and left alone:

- **Low, not changed.** A role named `erp_…` that is dropped between the loop's read of `pg_roles` and its own `revoke` would fail the file with "role does not exist". Only tests drop such roles (`tools/backup/test/restore.test.ts` makes and drops `erp_gone_owner_restore` and `erp_gone_grantee_restore`), and only `tools/rehearse/test/hosted-restore.test.ts` applies the real files at the same time. The window is about a millisecond and a second run succeeds. A guard would change the checksum of a file already applied in every local database, and no honest test can hit the window on purpose.
- **Informational.** If the owner of a hosted database gave `erp_migrator` every privilege `with grant option` but not ownership, the file revokes nothing and prints no warning. The confirm query of the `docs/HUMAN_TODO.md` line (`has_database_privilege … 'TEMP'` answers `f`) shows it.

## The test is honest

`packages/db/test/security/temp-privilege.test.ts` covers what the brief lists, for `platform` and every `tenantDatabases()` target, with the three role names spelled out and a 30 s timeout on the `withTempObjects` case.

- `grant temporary on database erp_test to public`: 8 of 8 fail. Revoked again.
- `grant temporary on database erp_test to erp_admin` (a direct grant, `PUBLIC` clean): 6 of 8 fail; the two "PUBLIC holds no TEMPORARY" cases pass, as they should. Revoked again.
- Nothing is mocked. `withTempObjects` needed no change and `packages/db/src/testing.ts` is untouched.

## Documents, scope, copies

- `docs/HUMAN_TODO.md`: the `(TSEC1)` sub-line sits directly after the `(T02A) Create a fourth role` line of item 3.1, in the same form, with the brief's wording.
- `docs/DECISIONS.md` ends with the `- TSEC1S05: TEMP is revoked from PUBLIC` line (what was searched, what ran) and then the `- CONTRACT` line.
- The builder's list "For the chain session" covers all 13 `create database` lines under `tools`; I found no other place that creates or copies a database (`createdb`, `template`, `pg_restore --create`). PostgreSQL does not copy database privileges from a template, as the list says.
- The commit holds only owned paths, `autobuild/kpi.json`, `docs/KPI_LOG.md` and the builder's report. No protected file changed. Nothing was copied from outside and no package was added, so `THIRD_PARTY.md` needs no row.

## Commands run (on the committed tree, no edits by me)

- `pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split`: exit 0, 0 files applied (already applied).
- `pnpm verify`: 359 files passed, 7 skipped; 10510 tests passed, 13 skipped; `verify: ok`.
- `pnpm test packages/db/test/security/temp-privilege.test.ts packages/db/test/security/with-temp-objects.test.ts`: 2 files, 28 tests passed. Under `pnpm test:split`: 2 files, 42 tests passed.
- `PGPASSWORD=erp_client_local psql -X -h localhost -U erp_client -d erp_test -c 'create temp table t (a int)'`: `ERROR:  permission denied to create temporary tables in database "erp_test"`.
- `pnpm test:contract packages/server/test/isolation/definer-temp-types.test.ts`: 1 file, 6 tests passed.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (400 cases, 0 failed; …)`, exit 0.
- `K4_STEP=TSEC1S05 pnpm kpi:k4 --gate`: `0 failed of 7390 requests … jobs: 2218 events counted, 0 lost, 0 run twice; target met`, exit 0. This run wrote `autobuild/kpi.json` and added one row to `docs/KPI_LOG.md`.

State I leave: the local databases have `TEMP` revoked from `PUBLIC` (`{=c/erp_migrator,erp_migrator=CTc/erp_migrator}` on all six `erp_…` databases), my scratch database and role are dropped, no server is running. `git status --short` shows `autobuild/kpi.json` and `docs/KPI_LOG.md` (the K4 run), `autobuild/state.json` (the orchestrator's) and this report.
