STATUS: DONE

# TS6AS01 · Registry columns, credentials table and the two registry functions

## Done when

- `pnpm verify` exits 0: ran in full (`pnpm verify > verify.log; echo exit $?`), last lines
  `verify: pnpm test ok in 767.9 s` / `verify: ok in 768.1 s` / `exit 0`. In it:
  `packages/db/test/registry/grants.test.ts (2 tests)`, `packages/db/test/registry/functions.test.ts (7 tests) 577ms`,
  `packages/server/test/isolation/client-functions.test.ts (20 tests)`, `packages/server/test/isolation/platform-api.test.ts (344 tests)` all passed.
- `pg_ctlcluster 16 main start; pnpm db:migrate && pnpm db:migrate`: first run
  `migrate: ok, 94 file(s) applied` (fresh dev databases after `pnpm db:setup`), second
  `migrate: ok, 0 file(s) applied`; run again at the end: `migrate: ok, 0 file(s) applied`.
  `pnpm db:migrate --target split`: `migrate: ok, 146 file(s) applied`, exit 0.
- `pnpm check:migrations`: `migrations ok: 94 migration files`.
- `pnpm test packages/db/test/registry`: `Test Files 1 passed`, 7 tests (functions) on the first
  run; with grants.test.ts in the combined run below, both files pass.
- `pnpm test:contract packages/db/test/contract`: `Test Files 7 passed (7)`, `Tests 1501 passed (1501)`; no file under `packages/db/test/contract` changed.
- `pnpm test packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/definer-temp-types.test.ts packages/db/test/jobs-roles.test.ts packages/db/test/security`
  (with `packages/db/test/registry` and `packages/server/test/isolation/platform-api.test.ts`
  added): `Test Files 11 passed (11)`, `Tests 474 passed (474)`.
- `node autobuild/steps/ts6a-checks.mjs contract TS6AS01`: `ts6a-checks contract: ok`, exit 0.

## What was built

- `packages/db/migrations/platform/3000_database_registry.sql`: the twelve columns of design 3.1
  with their defaults and six named checks (`databases_kind_check`, `databases_host_check`,
  `databases_state_check`, `databases_max_tenants_check`, `databases_max_bytes_check`,
  `databases_provider_ref_check`; every allowed value from the start);
  `platform.database_credentials` as in 3.1 with `revoke all … from erp_admin`;
  `platform_api.databases_list()` and `platform_api.database_endpoint(text)` (SQL, stable,
  security definer, `search_path = pg_catalog, platform, pg_temp`, qualified types, no dynamic SQL,
  owned by `erp_migrator`, `revoke all … from public`, `grant execute` to `erp_client`, `erp_admin`,
  and a `do` block granting `erp_ops` / `erp_backup` only if they exist; never `erp_dispatch`).
  `database_endpoint` maps `session_user` (not `current_user`): `left(session_user, 4) = 'erp_'`
  and `role = substr(session_user, 5)`; the role check `^[a-z]{2,16}$` means no other login name
  reaches a row.
- `packages/db/src/contract.ts`: `DatabaseKind`, `DatabaseHost`, `DatabaseState`, `DatabaseEntry`,
  `PlatformApi.databases_list()` / `database_endpoint(databaseId)`, and `NO_DATABASE`,
  `DATABASE_IN_USE`, `DATABASE_NOT_ACTIVE` in `PlatformErrorCode`; the same three in `CODES` of
  `packages/db/src/platform-api.ts`, which implements both methods.
- `packages/db/src/schema/platform.ts`: the new columns and checks of `databases`, and
  `databaseCredentials`.
- Tests: `packages/db/test/registry/functions.test.ts` (main's defaults; each check 23514 and every
  allowed value accepted; list order and the missing retired row as both roles and through
  `platformApi`; "hosting: 7." endpoint per role, null without a row and for a non-`erp_` login;
  "hosting: 7." 42501 for select/insert/update/delete as both roles in the shared and the scratch
  database; the Drizzle description equals the catalog for both tables). Rows are written in a
  copy of the scratch template (`createFromScratchTemplate`; a migrated database when the template
  is missing), ids unique per run, `main` only read; the scratch database is dropped in `afterAll`.
  `packages/db/test/registry/grants.test.ts` (every `erp_%` login role but `erp_migrator`,
  `erp_dispatch` holds EXECUTE on both, by `has_function_privilege`; no PUBLIC grant; erp_dispatch
  holds neither).
- `packages/db/test/client-role.extras.json`: the two EXECUTE lines.
- `packages/server/test/isolation/client-functions.test.ts`: `ThreatRow` `CF-10`, two `SURFACE`
  entries, and a "CF-10 admitted" case (a retired database of the run with a client and an admin
  sealed row, removed in `finally`: the list carries no credential and not the retired row; the
  client gets its own row only; the table is 42501).
  `packages/server/test/isolation-inputs/platform-api.ts`: entries for both functions.
- `docs/THREAT_MODEL.md`: row `CF-10 (TS6AS01)`, verdict admitted.
- `docs/contracts/tenancy.md` §1.7 and §3 with the wording of design 6.1 (the `provision_tenant`
  row is left for TS6AS02); `tools/contract-frozen.json` by `pnpm contract:record`; the
  `- CONTRACT` line at the end of `docs/DECISIONS.md`.

Changed frozen files (full paths, for the review):
- /home/user/System_infra/docs/contracts/tenancy.md (§1.7, §3)
- /home/user/System_infra/tools/contract-frozen.json (the manifest, rebuilt by `pnpm contract:record`)

## Deviations

- `packages/server/test/isolation/platform-api.test.ts` (not listed under Owns) changed to wire
  the new zero-argument function in: its rule "every entry swaps an id of B" cannot hold for
  `databases_list()`, which takes no argument. An entry with no arguments is exempt from that rule
  and gets a case of its own instead (called as `erp_client`, its answer holds nothing of B and
  nothing of B changes). Nothing was loosened for functions with arguments. DECISIONS line added.
- The `do` block grants `erp_ops` and `erp_backup` with two static `if exists … then grant … end if`
  branches rather than `execute format(…)`: no dynamic SQL is needed. DECISIONS line added.
- The scratch-database helper (psql as the local superuser, create from the template, migrate
  in-process when there is none) is written inside functions.test.ts rather than imported from
  packages/server-admin/test/staff-roles/scratch.ts, because packages/db cannot import a test file
  of a package that depends on it; it reuses `createFromScratchTemplate` and `migrate` of
  `@erp/db`.

Rule 14: the step implements no generic standard (platform registry, grants, tests), so no package
search was made; nothing was copied. No UI was in scope; no line for `autobuild/UI_DEFERRED.md`.

Skipped: none (no live account is needed).
