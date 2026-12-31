# Spec of track TS6A: database registry, sealed credentials, connections, the hosting check

Part 30 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S6 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-30.md`; it holds the exact names
(columns, functions, files, errors) and the wording of the frozen clauses, and this spec points
at its sections. Step ids `TS6AS01` to `TS6AS13`. Migrations: platform `3000` and `3002`, tenant
`3001`; no online step. Branch `claude/final-build-ts6a`.

Words: the *registry* is `platform.databases` with its new columns; a *sealed* credential is a
database URL encrypted under `DATABASE_SECRET_KEYS`; the *hosting row* is a tenant's row of
`hosting.tenants` in a tenant database; *own id* is the row `database_id` of
`hosting.settings`.

## Where the track starts

Needs nothing that is not merged: `main` holds the MVP and track T00. From T00 it uses the
frozen-contract guard (`pnpm contract:record`, `- CONTRACT` lines in `docs/DECISIONS.md`,
`node tools/checks/frozen.mjs --reviewed`), `--gate` on the KPI commands, `pnpm accept:run`.

The code today: `packages/db/src/tenant-db.ts` keeps one pool per URL forever and routes a
tenant by `platform.tenants.database_id` (through `tenant_runtime`, cached 60 s);
`packages/db/src/env.ts` reads the URLs from `TENANT_DATABASE_URL` and
`TENANT_DATABASE_URL_<ID>` (role-prefixed forms win); `platform.databases` has `id`, `region`,
`note` and the row `main`; `provision_tenant` inserts `database_id = 'main'`;
`createTestTenant` inserts a `platform.databases` row for a further id; `pnpm test:split` runs
with three databases (`.env.test.split`). There is no schema `hosting`.

Tracks running beside it change some of the same files: T02A adds the role `'dispatch'` to
`DbRole` and a transaction deadline to `inTenantTransaction`; T01A replaces the body of
`provision_tenant` (platform `0105`). Whichever merges second keeps both changes (design
section 10.3). The planner compares the files named here with `main` at the start.

## Requirements

- **Q30.1 Registry columns.** Platform migration `3000_database_registry.sql` adds to
  `platform.databases` exactly the columns, defaults and checks of design 3.1; platform
  migration `3002_database_placement.sql` adds the trigger `databases_state_guard`
  (`DATABASE_IN_USE` when state becomes `disabled` or `retired` while a tenant points at the
  database). `main` reads `shared`, `postgres`, `active`, accepting.
  `pnpm db:migrate` passes twice; `pnpm check:migrations` passes; Drizzle's description in
  `packages/db/src/schema/platform.ts` matches.
- **Q30.2 Credentials table and functions.** `platform.database_credentials` as in 3.1;
  `erp_admin` and `erp_client` get `42501` on any statement against it.
  `platform_api.databases_list()` returns the non-retired rows by id;
  `platform_api.database_endpoint(id)` returns the sealed value of the row whose `role` is the
  name of `session_user` without `erp_`, or null. Both executable by `erp_client`, `erp_admin`
  and every existing `erp_*` login role except the migrator; `client-role.extras.json` lists
  them. A test (`packages/db/test/registry/grants.test.ts`) fails for an `erp_*` login role (not
  the migrator) without `EXECUTE` on both.
- **Q30.3 Sealing.** `packages/db/src/seal.ts`: AES-256-GCM, key list `DATABASE_SECRET_KEYS`
  (`<id>:<base64 of 32 bytes>`, comma-separated, first seals, all open), text
  `v1.<key id>.<iv>.<ciphertext>.<tag>` in base64url, AAD
  `erp-db-credential:v1:<database id>:<role>`. A value moved to another row, a changed byte, or a
  key that is gone fails to open with `SealError` (no partial text). A malformed key list is a
  `DbEnvError` naming the variable, never its value.
- **Q30.4 Registry and pools.** `packages/db/src/registry.ts` with `listDatabases`,
  `tenantDatabaseIds`, `databaseUrl`, `openTenantPool` (signatures in design 4.1): the
  environment wins, then the sealed credential, else `UnknownDatabaseError`. The list is cached
  60 s, an opened credential 5 min; an authentication failure (`28P01`) refetches once.
  `tenantPool` stays synchronous and answers from the environment or the warm cache. Pools:
  `TENANT_POOL_MAX` (default 50) with least-recently-used eviction that ends the evicted pool;
  size 10 for `shared`, 3 for `dedicated`, 2 for `restore`. `purgeTenantData` and `poolProbe` use
  `openTenantPool`. A test proves a database reached only through a sealed credential (target
  `multi`, database `b`, without any `_B` variable) for client, admin and migrator.
- **Q30.5 Placement.** The trigger `platform.tenants_place` (`BEFORE INSERT ON
  platform.tenants`) applies the rule of design 2.6 and sets `database_id` and `region`;
  `NO_DATABASE` when nothing fits. With only `main` accepting, every path that creates a tenant
  today lands on `main` (the frozen `platform-api.test.ts` passes unchanged). Tests: a
  `draining`, `disabled`, full (`accepts_new` false) or other-region database never gets a new
  tenant; a dedicated database gets one tenant only, also under two concurrent inserts;
  fewest active tenants wins, ties by id.
- **Q30.6 Hosting schema.** Tenant migration `3001_hosting.sql` creates schema `hosting`,
  `hosting.settings`, `hosting.tenants` (protected with `tenant_fn.protect`), `hosting.enter`
  and `hosting.set_state` exactly as design 2.4 and 3.2. App roles hold `USAGE` on the schema and
  `EXECUTE` on `enter` only (`42501` on every table statement and on `set_state`). A test
  (`packages/db/test/hosting/catalog.test.ts`) checks the catalog of `hosting` in every tenant
  database: forced row-level security and the one policy on `hosting.tenants`, no table
  privilege for any app role.
- **Q30.7 `hosting.enter` behaves as the table of design 2.4**, for every state, read and write,
  as `erp_client` and `erp_admin`: `DATABASE_MISMATCH` before any row is read; the shared
  advisory lock for a write; lazy `active` row on a write only when the own id is set and no
  row exists; `TENANT_MOVING`, `TENANT_NOT_HOSTED`, `TENANT_MOVED` (detail = `moved_to`). A
  write that began before a flip to `read_only` ends before an exclusive
  `pg_advisory_lock(hashtextextended('erp:hosting:' || tenant, 0))` is granted
  (`packages/db/test/hosting/enter.test.ts`, KDB2).
- **Q30.8 The tenant transaction calls it.** For every role but `migrator`, the first statement
  of `inTenantTransaction` is `select set_config('app.tenant_id', $1, true),
  hosting.enter($1::uuid, $2, $3)`; no extra round trip (KDB1: a test counts statements per
  transaction before and after). `TENANT_MOVED` and `TENANT_NOT_HOSTED` drop the tenant's cached
  database id, look it up again, and run the transaction once more when it changed; the
  caller's function runs at most once per attempt and never after a refusal. The four error
  classes of design 2.4 are in `contract.ts` and exported. The frozen `tenant-context.test.ts`
  passes unchanged.
- **Q30.9 The API says "being moved".** `packages/api-contract/src/errors.ts` gains
  `TENANT_MOVING` (503, data `{ retryAfterSeconds }`); the client API maps `TenantMovedError`,
  `TenantNotHostedError` and `TenantMovingError` to it with header `Retry-After: 30`, and
  `DatabaseMismatchError` to the internal error with log line `db.mismatch` (database ids only).
  The client shows the catalog text for `TENANT_MOVING` where it shows other error codes. A
  server test drives each mapping through a procedure.
- **Q30.10 Each database knows its id.** `pnpm db:migrate` writes `hosting.settings.database_id`
  after the tenant migrations of each database (the id it knows the URL by) and stops with
  `DatabaseIdentityError` when the stored value differs; the message names host, database name
  and both ids, never a password. A test points two ids at one database and expects the stop.
  Local target `multi` (`erp_multi_platform`, `erp_multi_a` as `main`, `erp_multi_b` as `b`) in
  `localDbEnv`, `dbTargets` and `tools/db/lib.mjs`; `pnpm db:setup` creates it.
- **Q30.11 Operator command.** `pnpm db:databases` (`tools/db/databases.mjs`) with `list`, `add`,
  `set`, `set-credential` (URL from standard input only), `reseal`, as design 2.11, run as the
  migrator. No output, log line or error carries a URL or password (KDB10:
  `packages/db/test/registry/no-leak.test.ts` runs every command and the registry functions with
  a marker password and scans stdout, stderr and thrown messages).
- **Q30.12 Isolation cases.** The ten cases of design 5.1 exist and pass; those that go through
  the API are in `packages/server/test/isolation/hosting.test.ts` with titles starting
  `hosting:`. K1 0 leaks, every tenant table and procedure covered.
- **Q30.13 Documents.** Added lines only: `docs/ARCHITECTURE.md` (section 3: the registry, the
  credentials, schema `hosting`, the placement trigger; section 4: the hosting call and the
  retry; section 18: `DATABASE_SECRET_KEYS`, `TENANT_POOL_MAX`; the names of
  `docs/plan/DATA_MODEL.md` that differ, design section 11), `docs/HOWTO.md` ("Register a
  database and its credentials"), `docs/RUNBOOK.md` (rotating `DATABASE_SECRET_KEYS`; what
  `TENANT_MOVING` and `db.mismatch` mean), `docs/THREAT_MODEL.md` (sealed credentials, the
  hosting check), `docs/HUMAN_TODO.md` (the lines of design section 8 for the key and for
  `main`'s host), `.env.example` (`DATABASE_SECRET_KEYS`, `TENANT_POOL_MAX`, which project needs
  each).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; every tenant table and procedure covered; the ten cases of design 5.1 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (no case added) | `pnpm kpi:k2 --gate` |
| K3 list page | not worse than at the start | `pnpm kpi:k3` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (two migrations) | `pnpm kpi:k4 --gate` |
| K5, K6, K7 | not worse than at the start | `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KDB1 statements per tenant transaction | 0 more than at the start | `pnpm test packages/db/test/hosting/round-trips.test.ts` |
| KDB2 hosting matrix | 100 % of states × roles × read/write | `pnpm test packages/db/test/hosting` |
| KDB10 credentials in output | 0 | `pnpm test packages/db/test/registry/no-leak.test.ts` |
| Split run | passes | `pnpm test:split` |

## What changes for people using the app

Nothing. No screen changes; nobody is signed out; every tenant stays where it is. The error
"the workspace is being moved" cannot appear until a move exists (track TS6D).

## Frozen clauses changed

Each with a `- CONTRACT` line and the review report of its step; the wording is design 6.1.

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.7 (admin holds nothing on `platform.database_credentials`), §3 (`platform.databases` holds further rows; `provision_tenant` placement; two function rows) | TS6AS01, TS6AS02 |
| `docs/contracts/tenancy.md` | §1.4 (`USAGE` on `hosting`, `EXECUTE` on `hosting.enter`), §4.1 (pool from the registry; the hosting call; the retry; four errors) | TS6AS06 |

Expected to pass unchanged: `rls-catalog.test.ts`, `client-role.test.ts` (with the extras file),
`sql-isolation.test.ts`, `tenant-context.test.ts`, `resolve-tenant.test.ts`,
`write-path.test.ts`, `platform-api.test.ts`. A needed change is recorded the same way and named
in the step report.

## Out of scope

- Migrating registry databases (`--all`), versions, the release gate, creating databases, the
  staff page: TS6B.
- The worker per registry database, sleeping databases, backups from the registry, capacity:
  TS6C.
- Moving a tenant, the notice, the banner: TS6D. Restores: TS6E.
- Putting real credentials into the registry, hosted databases: none exists, none is created.

## Decisions taken by default

- The registry is `platform.databases` extended, not a new table (design 2.1).
- Credentials sealed in the platform database, environment variables still win (2.2).
- `tenantPool` stays synchronous; `openTenantPool` is the async form (2.3).
- Hosting state in schema `hosting`, outside `tenant`, so purges keep the `moved` row (2.4).
- A missing hosting row is served for reads and becomes `active` at the first write (2.4).
- The hosting call rides the existing first statement; the migrator skips it (2.4).
- Placement is a trigger, not a fourth body of `provision_tenant` (2.6).
- One new API error, `TENANT_MOVING` (503); no feature key (2.7).
- A separate local target `multi` for tests that need two tenant databases (2.8).

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that
did not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS6AS01 | Registry columns, credentials table, functions | build | Platform `3000`: columns, `database_credentials`, `databases_list`, `database_endpoint`, grants; `platform-api.ts` methods and `contract.ts` types; Drizzle schema; `client-role.extras.json`; `packages/db/test/registry/functions.test.ts`, `grants.test.ts`; tenancy §1.7 and §3 (function rows, `platform.databases` sentence) with record lines. Proven by `pnpm db:migrate` twice, `pnpm test packages/db/test`, `pnpm test:contract`, `pnpm kpi:k4 --gate` | opus, high | fable, high | Q30.1, Q30.2 |
| TS6AS02 | Placement trigger and state guard | build | Platform `3002_database_placement.sql`: `platform.tenants_place`, `platform.databases_state_guard` and their triggers; tenancy §3 `provision_tenant` row with a record line; `packages/db/test/registry/placement.test.ts` (concurrency case with two connections). Proven by that test, `pnpm test:contract packages/db/test/contract/platform-api.test.ts`, `pnpm test:split` | opus, high | fable, high | Q30.5 |
| TS6AS03 | Sealing | build | `packages/db/src/seal.ts`, `SealError`; `packages/db/test/registry/seal.test.ts` (round trip, AAD swap, tamper, removed key, malformed list). Proven by the test | opus, medium | opus, high | Q30.3 |
| TS6AS04 | Registry lookups and pools | build | `packages/db/src/registry.ts`; pools with `TENANT_POOL_MAX` and sizes by kind in `tenant-db.ts`; `openTenantPool`; `purgeTenantData` and `poolProbe` on it; `packages/db/test/registry/registry.test.ts`, `pools.test.ts` (eviction ends the pool; 28P01 refetch with a rotated password). Proven by those tests and `pnpm test packages/db/test/tenant` | opus, high | fable, high | Q30.4 |
| TS6AS05 | Hosting schema, own id, target `multi` | build | Tenant `3001_hosting.sql`; `hosting.settings` write and `DatabaseIdentityError` in `migrate.ts`; target `multi` in `env.ts` and `tools/db/lib.mjs`; `packages/db/test/hosting/catalog.test.ts`, `enter.test.ts` (SQL level, every state, both roles, the lock case), `packages/db/test/migrate/identity.test.ts`. Proven by `pnpm db:setup`, `pnpm db:migrate --target multi` twice, those tests, `pnpm kpi:k4 --gate` | opus, high | fable, high | Q30.6, Q30.7, Q30.10 |
| TS6AS06 | The tenant transaction calls `hosting.enter` | build | `inTenantTransaction` (first statement, migrator exempt, retry once); the four error classes; `packages/db/test/hosting/round-trips.test.ts` (KDB1), `retry.test.ts` (a move simulated with `set_state` and a platform update on `multi`); tenancy §1.4 and §4.1 with a record line. Proven by those tests, `pnpm test:contract`, `pnpm test:split` | opus, high | fable, high | Q30.7, Q30.8 |
| TS6AS07 | `TENANT_MOVING` in the API and the client | build | `errors.ts` entry; the mapping in `packages/server`; `Retry-After`; catalog text; `packages/server/test/request-path/tenant-moving.test.ts`. Proven by the test, `pnpm check` | sonnet, high | opus, medium | Q30.9 |
| TS6AS08 | Operator command | build | `tools/db/databases.mjs`, script `db:databases`; `tools/db/test/databases.test.ts`; `packages/db/test/registry/no-leak.test.ts` (KDB10). Proven by those tests | sonnet, high | opus, high | Q30.11 |
| TS6AS09 | Sealed path end to end | test | A test on target `multi` with `b` reached only through sealed credentials for client, admin, migrator: reads, writes through `commitChange`, an online step's `forEachTenant`, `purgeTenantData`; repairs where it fails. Proven by `pnpm test packages/db/test/registry`, `pnpm test:split` | opus, medium | opus, medium | Q30.4 |
| TS6AS10 | Isolation cases | test | The ten cases of design 5.1 (`packages/server/test/isolation/hosting.test.ts` for the API-level ones, titles `hosting: …`); repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q30.12 |
| TS6AS11 | Harden | harden | Every case of design 5.1 present and passing; what the reviews of TS6AS01 to TS6AS06 left open; `docs/THREAT_MODEL.md` lines. The review reads the whole route of a tenant transaction and the credential path end to end, with the points of design 5.1. Proven by `pnpm kpi:k1 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q30.2 to Q30.8, Q30.12 |
| TS6AS12 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table above through `pnpm accept:run` with the suites this track adds to `tools/accept/suites.json` (`hosting`, `registry`, `split`); K3, K5, K6, K7 read once | sonnet, medium | none | all |
| TS6AS13 | Documents | docs | The added lines of Q30.13 | sonnet, medium | sonnet, medium | Q30.13 |

Order: TS6AS01, then TS6AS02 and TS6AS03 (independent), TS6AS04 after TS6AS01 and TS6AS03,
TS6AS05 after TS6AS01, TS6AS06 after TS6AS04 and TS6AS05, TS6AS07 after TS6AS06, TS6AS08 after
TS6AS04, TS6AS09 after TS6AS06 and TS6AS08, TS6AS10 after TS6AS06 and TS6AS02, then TS6AS11,
TS6AS12, TS6AS13. `docs/contracts/tenancy.md` is changed in TS6AS01, TS6AS02 and TS6AS06, each
with its own record line.

## Rule from track T01A (9 December 2026)

Migration `0126` (track T01A) restores `provision_tenant`, `signup_insert` and `domain_request`
with the safe search path (ending in `pg_temp`) after TSEC1's `0090`. A track that changes any of
these three functions re-creates it in a migration numbered after `0126` within its own block,
keeps finding F-02 closed (its test stays green) and keeps the `pg_temp` rule of TSEC1's catalog
check. Do not reuse migration number `1499` (T01A used it inside part 14's block).
