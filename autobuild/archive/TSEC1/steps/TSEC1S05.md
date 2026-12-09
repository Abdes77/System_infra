# TSEC1S05 · TEMP on the app databases: decided, and revoked from PUBLIC if no role needs it

## Outcome

QSEC1.5 of `autobuild/SPEC.md` is decided from evidence and recorded. PostgreSQL grants `TEMP`
(the right to create temporary tables, types and functions) on every database to `PUBLIC`. The
attack of this track starts with a temporary type; TSEC1S04 made it harmless, and taking the
right away is the second lock. The first lock holds either way: this step never weakens it.

**1. Decide.** Does any role but the owner (`erp_client`, `erp_admin`, `erp_dispatch`) create a
temporary object anywhere?

- Search the product and its tools:
  `grep -rniE "temp(orary)? +(table|view|sequence)|create +(or replace +)?(type|function|domain) +pg_temp|on commit drop" packages apps tools templates e2e --include=*.ts --include=*.tsx --include=*.mjs --include=*.sql`
  and the database libraries the roles use (`pg-boss`, `better-auth`, `drizzle-orm`, `postgres`
  under `node_modules/.pnpm/*/node_modules/<name>`). When the plan was written this found
  nothing an app role runs (only tests of this track, through `withTempObjects`).
- Apply the revoke (below) locally and run `pnpm verify` and `pnpm kpi:k1 --gate`. A failure
  with `permission denied to create temporary tables` (SQLSTATE `42501`) names a role that
  needs it.

**2a. No role needs it (expected): revoke.**

- One additive file per kind, `packages/db/migrations/platform/0095_revoke_temp_from_public.sql`
  and `packages/db/migrations/tenant/0095_revoke_temp_from_public.sql`, with the same content:
  a `do` block that runs `revoke temporary on database <current_database()> from public`
  through `format('%I')`, and the same for every existing role named `erp_…` other than the
  one running the file (read them from `pg_roles`; name no role that may not exist yet, a
  missing role would stop every later migration). It grants nothing. Where the role that runs
  it does not own the database (a hosted database: the owner is the host's own role),
  PostgreSQL only warns and the file still succeeds; that case is the line for the owner below.
- Test `packages/db/test/security/temp-privilege.test.ts`, for the platform database and every
  `tenantDatabases()` target: `PUBLIC` holds no `TEMPORARY` in the database's privileges
  (`aclexplode(coalesce(datacl, acldefault('d', datdba)))`, grantee `0`);
  `has_database_privilege(<role>, current_database(), 'TEMP')` is false for `erp_client`,
  `erp_admin` and `erp_dispatch` (these three names, not a pattern: other tests make scratch
  roles); `create temp table` as `client` and as `admin` (`withConn`) fails with `42501`;
  `withTempObjects('client', …)` can still create one and the role holds no `TEMP` afterwards.
  Where it uses `withTempObjects`: short sessions and an explicit Vitest timeout per case
  (`autobuild/steps/TSEC1S01.md`, "The cost").
- The frozen clause `docs/contracts/tenancy.md` §1.1: "… owns no object and holds `CREATE` on
  no database." becomes "… owns no object and holds `CREATE` on no database, nor `TEMP`
  (revoked from `PUBLIC` by migration `0095`; on a database `erp_migrator` does not own, its
  owner revokes it)." Then `pnpm contract:record`; fill `clause` (`tenancy.md §1.1`), `reason`
  and `review` (`autobuild/reports/TSEC1S05.review.md`) and append the line at the very end of
  `docs/DECISIONS.md` (`docs/HOWTO.md`, "How to change a frozen contract").
- `docs/HUMAN_TODO.md`, section 3, item 3.1: one new sub-line after the line that starts
  `- (T02A) Create a fourth role`, in the same form: `- (TSEC1) On each database (platform and
  tenant), connected as the role that owns the database (at Neon the project's owner role, not
  erp_migrator), run REVOKE TEMPORARY ON DATABASE <database name> FROM PUBLIC once, and again
  after a restore into a new database; migration 0095 does it only where erp_migrator owns the
  database. Confirm: connected as erp_client, select has_database_privilege(current_user,
  current_database(), 'TEMP') answers f.` (names and SQL in backticks, as the lines around it).
- `docs/DECISIONS.md`, at the very end: one line that starts
  `- TSEC1S05: TEMP is revoked from PUBLIC`, with what was searched and what ran.

**2b. A role needs it: keep it.** No migration, no test file, no change to the contract;
`docs/DECISIONS.md` gets one line that starts `- TSEC1S05: TEMP stays`, naming the role, the
code that creates the temporary object and why it cannot do without. Remove the local revoke
again (`grant temporary on database <name> to public` in each local database you changed).

Either way the report has a list "For the chain session": tests of other tracks that create
temporary objects as an app role (T14R's `packages/db/test/platform/fx-rates.test.ts` does, with
`withConn('client', …)`) must use `withTempObjects` after they merge `main`; a database made
by `create database … template …` or by a restore has `TEMP` for `PUBLIC` again until the
statement of the checklist is run (the migration is recorded as applied, and
`pnpm isolation:probe` does not read this privilege; TSEC1S06 records that as an open finding);
every place of the repository that creates a database (`grep -rn "create database" tools`) and
what holds there.

## Read

- `autobuild/SPEC.md` (QSEC1.5); `autobuild/PLAN_REVIEW.md` ("Deviations", 8)
- `packages/db/src/testing.ts` (`withConn`, `withTempObjects`, `tenantDatabases`)
- `packages/db/test/security/with-temp-objects.test.ts` (the form of a test in this folder)
- `tools/db/setup.mjs` (who owns the local databases)
- `docs/contracts/tenancy.md` §1.1 (line 9); `docs/HUMAN_TODO.md`, section 3 (lines 186 to
  204); `docs/HOWTO.md`, "Add a migration" and "How to change a frozen contract"

Rule 14 of `autobuild/RULES.md`: nothing here calls for outside code; add no package.

## Owns

- The two `0095_revoke_temp_from_public.sql` files; `packages/db/test/security/temp-privilege.test.ts`
- `docs/contracts/tenancy.md` (§1.1 as above), `tools/contract-frozen.json`
- `docs/HUMAN_TODO.md` (the one sub-line), `docs/DECISIONS.md` (new lines at the very end)
- `packages/db/src/testing.ts`: only `withTempObjects`, and only if it does not work once
  `TEMP` is revoked

## Do not change

- `packages/server/test/isolation/definer-temp-types.test.ts` and its registry files: the case
  must pass with and without the revoke. If it fails after the revoke, the repair belongs in
  `withTempObjects`; if only a change to the case would help, report `STATUS: BLOCKED`.
- The `0090` files and every older migration; `packages/db/test/security/definer-*` and
  `with-temp-objects.test.ts`; every other frozen file; `packages/db/src/isolation-probe.ts`.

## Interfaces

- Consumes: `withTempObjects` (TSEC1S01). Provides: the decision line and, if revoked, the
  `0095` files (TSEC1S06 and TSEC1S07 read whether they exist).

## Done when

`pg_ctlcluster 16 main start` first. If you change a `0095` file after it was applied locally,
clear its bookkeeping row in every local database and migrate again (the file can run twice):
`delete from meta.schema_migrations where name ~ '^0095_'`.

- `pnpm verify` exits 0; `pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate
  --target split` exits 0
- `docs/DECISIONS.md` holds one line starting `- TSEC1S05: TEMP is revoked from PUBLIC` or
  `- TSEC1S05: TEMP stays`
- If revoked: `pnpm test packages/db/test/security/temp-privilege.test.ts packages/db/test/security/with-temp-objects.test.ts`
  passes in one run, and under `pnpm test:split`;
  `PGPASSWORD=erp_client_local psql -X -h localhost -U erp_client -d erp_test -c 'create temp table t (a int)'`
  answers `permission denied to create temporary tables`; `docs/HUMAN_TODO.md` holds the
  `(TSEC1)` line; `docs/contracts/tenancy.md` §1.1 says `nor `TEMP``, with its `- CONTRACT`
  line naming `autobuild/reports/TSEC1S05.review.md`
- `pnpm test:contract packages/server/test/isolation/definer-temp-types.test.ts` passes and
  `pnpm kpi:k1 --gate` exits 0 (0 leaks) in the state you leave
- `K4_STEP=TSEC1S05 pnpm kpi:k4 --gate` exits 0 (in the background; several minutes)
- The report holds the searches with their output, the decision and the list "For the chain
  session"; `git status --short` shows only paths under "Owns", `autobuild/kpi.json`,
  `docs/KPI_LOG.md` and your report

## For the reviewer

You did not see the work. Check the decision against the code yourself (the search, and one
role you pick: does anything it runs create a temporary object?), that the migration names no
role that may be missing and cannot fail where the migrator does not own the database, that it
grants nothing, and that the test would fail if `PUBLIC` got the right back (grant it in
`erp_test`, see the test fail, revoke it again). If `docs/contracts/tenancy.md` changed, your
report lists it by its full path; after changing it yourself run `pnpm contract:record` again
and append the line it prints.

## Out of scope

- `tools/backup/**`, `tools/rehearse/**`, `packages/db/src/isolation-probe.ts`: what a restore
  does to this privilege is written down (TSEC1S06, TSEC1S07), not built. Any other privilege.
