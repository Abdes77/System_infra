# TS6AS01 · Registry columns, credentials table and the two registry functions

## Outcome

The platform database can describe any number of tenant databases and hold the connection URL of
each role sealed, without any app role being able to read another role's credential. Platform
migration `packages/db/migrations/platform/3000_database_registry.sql` adds to `platform.databases`
exactly the columns, defaults and checks of design part 30, 3.1 (`kind`, `host`, `state`,
`accepts_new`, `max_tenants`, `max_bytes`, `provider_ref`, `size_bytes`, `size_measured_at`,
`touched_at`, `created_at`, `updated_at`; every allowed value from the start), creates
`platform.database_credentials` as in 3.1 with `revoke all … from erp_admin`, and two functions:

- `platform_api.databases_list()` returns `table (id text, kind text, host text, region text,
  state text, accepts_new boolean, touched_at timestamptz)`: every row whose state is not
  `retired`, ordered by id.
- `platform_api.database_endpoint(p_database_id text)` returns `text`: the `sealed` of the row
  `(p_database_id, <role>)` where `<role>` is the name of **`session_user`** (never
  `current_user`, which is the owner inside a definer function) without its `erp_` prefix
  (`erp_client` → `client`, `erp_admin` → `admin`, `erp_<name>` → `<name>`); any other login
  name, or no row: null.

Both are `security definer`, `set search_path = pg_catalog, platform, pg_temp` (`pg_temp` last:
client-functions.test.ts CF-1 and definer-functions.test.ts require it; design 3.1 omitted it),
every type schema-qualified (`pg_catalog.text`, …; docs/HOWTO.md "How to add a definer
function"), owned by `erp_migrator`, never overloaded, no dynamic SQL, `revoke all … from public`,
`grant execute` to `erp_client` and `erp_admin`, plus a `do` block that grants to `erp_ops` and
`erp_backup` only if they exist. Never to `erp_dispatch` (tenancy §1.8, frozen: it holds nothing
on `platform_api`; packages/db/test/jobs-roles.test.ts checks it) and never needed for the
migrator (owner). `main` reads `shared`, `postgres`, `active`, accepting.

TypeScript: `contract.ts` gains `DatabaseKind`, `DatabaseHost`, `DatabaseState`, `DatabaseEntry
{ id, kind, host, region, state, acceptsNew, touchedAt }` and the `PlatformApi` methods
`databases_list(): Promise<DatabaseEntry[]>` and `database_endpoint(databaseId):
Promise<string | null>` (SQL names, as tenancy §3 says every method is named; the design's
camelCase names are corrected, docs/DECISIONS.md); `PlatformErrorCode` and the `CODES` set of
platform-api.ts gain `NO_DATABASE`, `DATABASE_IN_USE` and `DATABASE_NOT_ACTIVE` (used from
TS6AS02). The Drizzle
description in `packages/db/src/schema/platform.ts` gets the new columns and a
`databaseCredentials` table.

## Read

- docs/design/part-30.md: 2.1, 2.2, 3.1, 5.1 (cases 7), 6.1 (§1.7 and §3 wording), 10.3 (T02A)
- packages/db/migrations/platform/0002_platform_tables.sql (lines 1-12), 0001_schemas_and_grants.sql (default privileges)
- packages/db/migrations/platform/3600_inbox_routes.sql (a recent definer function with grants, as a model)
- packages/db/src/contract.ts (`PlatformApi`, `PlatformErrorCode`), packages/db/src/platform-api.ts (`CODES`, `inbox_routes_of` as a model)
- packages/db/src/schema/platform.ts; packages/db/test/tenant/base-tables.test.ts lines 255-315 (Drizzle-vs-catalog comparison to reuse)
- packages/server/test/isolation/client-functions.test.ts lines 20-140 (`ThreatRow`, `SURFACE`), packages/server/test/isolation-inputs/platform-api.ts (one entry as a model)
- docs/THREAT_MODEL.md lines 185-198 (rows CF-1 to CF-9); docs/contracts/tenancy.md §1.2, §1.7, §3
- docs/HOWTO.md "How to add a definer function" and "How to change a frozen contract"

## Owns

- packages/db/migrations/platform/3000_database_registry.sql (new)
- packages/db/src/contract.ts, packages/db/src/platform-api.ts, packages/db/src/schema/platform.ts (the additions above)
- packages/db/test/registry/functions.test.ts, packages/db/test/registry/grants.test.ts (new)
- packages/db/test/client-role.extras.json (two lines: `EXECUTE on platform_api.databases_list`, `EXECUTE on platform_api.database_endpoint`; this brief extends it as tenancy §1.2 requires)
- packages/server/test/isolation/client-functions.test.ts (`SURFACE` entries and a new `ThreatRow` `CF-10`), packages/server/test/isolation-inputs/platform-api.ts (valid calls of both functions)
- docs/THREAT_MODEL.md: one added row `CF-10 (TS6AS01)` in the CF table (the registry list and the caller's own sealed credential: readable by `erp_client` for any database id; useless without `DATABASE_SECRET_KEYS`; verdict admitted)
- docs/contracts/tenancy.md §1.7 and §3 only, with `tools/contract-frozen.json` (by `pnpm contract:record`) and one `- CONTRACT` line at the end of docs/DECISIONS.md

## Do not change

- packages/db/test/contract/** (frozen tests: `platform-api.test.ts`, `client-role.test.ts` and the rest must pass unchanged)
- every applied migration (files numbered below 3000, and 3600 to 3810)

## Interfaces

- Provides `platform_api.databases_list()`, `platform_api.database_endpoint(text)`,
  `platformApi(role, env).databases_list()` / `.database_endpoint(id)`, the types above. TS6AS02
  (placement) reads the new columns; TS6AS04a (registry.ts) calls both methods; TS6AS08 writes
  `platform.database_credentials` as the migrator.

## Frozen contract (tenancy.md)

Exactly the wording of design 6.1: §1.7 appended sentence ("`erp_admin` holds no privilege on
`platform.database_credentials`; it reads its own credential through
`platform_api.database_endpoint` like every role (S6)."); §3 the `platform.databases` sentence
becomes "… holds the row `main` and any further tenant databases, with the columns of
`docs/ARCHITECTURE.md` section 3 (S6)", and two rows are added to the §3 table for
`databases_list()` and `database_endpoint(database_id text)` (what each returns, from 3.1). The
`provision_tenant` row is TS6AS02's: leave it. Then `pnpm contract:record`, and append the
printed line to docs/DECISIONS.md with `clause: tenancy.md §1.7, §3 (…)`, a `reason`, and
`review: autobuild/reports/TS6AS01.review.md`.

## Tests (keep them fast: no sleeps)

- functions.test.ts: `main`'s defaults; each check refuses a value outside its list (`23514`);
  `databases_list` order and the missing `retired` row; `database_endpoint` as `erp_client`
  returns only the `client` row, as `erp_admin` only the `admin` row, null without a row;
  `erp_client` and `erp_admin` get `42501` on `select`, `insert`, `update`, `delete` of
  `platform.database_credentials` (case 7 of design 5.1: give its test the title prefix
  `hosting: 7.`); the Drizzle description of both tables equals the catalog (columns, types, not
  null, defaults, primary key, check names).
- Rows that `databases_list` must see (non-retired) are written in a database copied from the
  scratch template (`createFromScratchTemplate` of `@erp/db/testing`; the pattern is in
  packages/server-admin/test/staff-roles/scratch.ts), never as new non-retired rows of the shared
  test platform database, and `main` is never changed: other test files place tenants there at
  the same time. Every id a test writes is unique to the run.
- grants.test.ts: lists the login roles named `erp_%` except `erp_migrator` and `erp_dispatch`
  and fails for one without `EXECUTE` on both functions (`has_function_privilege`).

## Done when

- `pnpm verify` exits 0
- `pg_ctlcluster 16 main start; pnpm db:migrate && pnpm db:migrate` exits 0 twice (dev), and `pnpm db:migrate --target split` exits 0
- `pnpm check:migrations` exits 0
- `pnpm test packages/db/test/registry` passes
- `pnpm test:contract packages/db/test/contract` passes (every frozen test unchanged)
- `pnpm test packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/definer-temp-types.test.ts packages/db/test/jobs-roles.test.ts packages/db/test/security` passes
- `node autobuild/steps/ts6a-checks.mjs contract TS6AS01` exits 0

The gate runs `pnpm verify` (every test, the checks), the migration runs and the contract probe;
run the narrowest tests that cover your change yourself and say which in the report. K4 is
measured after TS6AS05a and TS6AS06.

## Out of scope

The placement trigger and the state guards (TS6AS02), sealing (TS6AS03), registry.ts (TS6AS04a),
pools (TS6AS04b), the operator command (TS6AS08). No credential value is ever written to the repository.

## Review (independent, Opus at high; owed a Fable second look)

Read the brief, the diff and the surrounding code. Check: `session_user` (not `current_user`) in
`database_endpoint`; no app role can read another role's row (also through `databases_list`);
`erp_admin` holds nothing on the credentials table; the grants match tenancy §1 and the extras;
`pg_temp` last and qualified types; the frozen clause wording equals design 6.1. A duplicate of
existing code is a MUST finding. List each changed frozen file by full path in the report.
