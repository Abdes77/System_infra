# TSEC1S04 · TEMP on the app databases: decided, and revoked from PUBLIC if no role needs it

## Outcome

QSEC1.5 of `autobuild/SPEC.md` is decided from evidence and recorded. PostgreSQL grants `TEMP`
(the right to create temporary tables, types and functions) on every database to `PUBLIC`. The
attack of this track starts with a temporary type; TSEC1S02 made it harmless, and taking the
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

**2a. No role needs it (expected): revoke.** One additive file per kind,
`packages/db/migrations/platform/0095_revoke_temp_from_public.sql` and
`packages/db/migrations/tenant/0095_revoke_temp_from_public.sql`, with the same content: a `do`
block that runs `revoke temporary on database <current_database()> from public` through
`format('%I')`, and the same for every existing role named `erp_…` other than the one running
the file (read them from `pg_roles`; name no role that may not exist yet, a missing role would
stop every later migration). It grants nothing. Where the role that runs it does not own the
database (a hosted database: the owner is the host's own role), PostgreSQL only warns and the
file still succeeds; that case is the line for the owner below.

- Test `packages/db/test/security/temp-privilege.test.ts`, for the platform database and every
  `tenantDatabases()` target: `PUBLIC` holds no `TEMPORARY` in the database's privileges
  (`aclexplode(coalesce(datacl, acldefault('d', datdba)))`, grantee `0`);
  `has_database_privilege(<role>, current_database(), 'TEMP')` is false for every `erp_…` role
  that does not own the database; `create temp table` as `client` and as `admin`
  (`withConn`) fails with `42501`; `withTempObjects('client', …)` can still create one and the
  role holds no `TEMP` afterwards.
- `docs/HUMAN_TODO.md`, section 3, item 3.1: one new sub-line after the line that starts
  `- (T02A) Create a fourth role`, in the same form: `- (TSEC1) On each database (platform and
  tenant), connected as the role that owns the database (at Neon the project's owner role, not
  erp_migrator), run REVOKE TEMPORARY ON DATABASE <database name> FROM PUBLIC once, and again
  after a restore into a new database; migration 0095 does it only where erp_migrator owns the
  database. Confirm: connected as erp_client, select has_database_privilege(current_user,
  current_database(), 'TEMP') answers f.` (names and SQL in backticks, as the lines around it).
- `docs/DECISIONS.md`, at the very end (under `## Final build, track TSEC1`): one line that
  starts `- TSEC1S04: TEMP is revoked from PUBLIC`, with what was searched and what ran.

**2b. A role needs it: keep it.** No migration and no test file; `docs/DECISIONS.md` gets one
line that starts `- TSEC1S04: TEMP stays`, naming the role, the code that creates the temporary
object and why it cannot do without. Remove the local revoke again
(`grant temporary on database <name> to public` in each local database you changed).

Either way the report has a list "For the chain session": tests of other tracks that create
temporary objects as an app role (T14R's `packages/db/test/platform/fx-rates.test.ts` does, with
`withConn('client', …)`) must use `withTempObjects` after they merge `main`; a database made
by `create database … template …` or by a restore has `TEMP` for `PUBLIC` again until the
statement of the checklist is run (the migration is recorded as applied, and
`pnpm isolation:probe` does not look at this privilege); every place of the repository that
creates a database (`grep -rn "create database" tools`) and what holds there.

## Read

- `autobuild/SPEC.md` (QSEC1.5)
- `packages/db/src/testing.ts` (`withConn`, `withTempObjects`, `tenantDatabases`)
- `packages/db/test/security/with-temp-objects.test.ts` (the form of a test in this folder)
- `tools/db/setup.mjs` (who owns the local databases)
- `docs/HUMAN_TODO.md`, section 3 (lines 186 to 204); `docs/HOWTO.md`, "Add a migration"

Rule 14 of `autobuild/RULES.md`: nothing here calls for outside code; add no package.

## Owns

- The two `0095_revoke_temp_from_public.sql` files; `packages/db/test/security/temp-privilege.test.ts`
- `docs/HUMAN_TODO.md` (the one sub-line), `docs/DECISIONS.md` (new lines at the very end)
- `packages/db/src/testing.ts`: only `withTempObjects`, and only if it does not work once
  `TEMP` is revoked

## Do not change

- `packages/server/test/isolation/definer-temp-types.test.ts`: it must pass with and without
  the revoke. If it fails after the revoke, the repair belongs in `withTempObjects`; if only a
  change to the case would help, report `STATUS: BLOCKED` and say why.
- The `0090` and `0091` files and every older migration; `packages/db/test/security/definer-*`.
- `docs/contracts/**`, `packages/*/test/contract/**`, `tools/contract-frozen.json`.

## Interfaces

- Consumes: `withTempObjects` (TSEC1S01), which gives a test session `TEMP` inside one
  transaction that is rolled back, whatever the database grants.
- Provides: the decision line TSEC1S05 writes the documents from (it reads whether
  `0095_revoke_temp_from_public.sql` exists).

## Done when

`pg_ctlcluster 16 main start` first. If you change a `0095` file after it was applied locally,
clear its bookkeeping row in every local database and migrate again (the file can run twice):
`delete from meta.schema_migrations where name ~ '^0095_'`.

- `pnpm verify` exits 0
- `pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split` exits 0
- `docs/DECISIONS.md` holds one line starting `- TSEC1S04: TEMP is revoked from PUBLIC` or
  `- TSEC1S04: TEMP stays`
- If revoked: `pnpm test packages/db/test/security/temp-privilege.test.ts` and
  `pnpm test:split packages/db/test/security/temp-privilege.test.ts` pass;
  `PGPASSWORD=erp_client_local psql -X -h localhost -U erp_client -d erp_test -c 'create temp table t (a int)'`
  answers `permission denied to create temporary tables`; `docs/HUMAN_TODO.md` holds the
  `(TSEC1)` line with `REVOKE TEMPORARY ON DATABASE`
- `pnpm kpi:k1 --gate` exits 0 (0 leaks; the case
  `definer functions ignore the caller's temporary types` passes in the state you leave)
- The report holds the searches with their output, the decision and the list "For the chain
  session"; `git status --short` shows only paths under "Owns", `autobuild/kpi.json` and your
  report

## For the reviewer

You did not see the work. Check the decision against the code yourself (the search, and one
role you pick: does anything it runs create a temporary object?), that the migration names no
role that may be missing and cannot fail where the migrator does not own the database, that it
grants nothing, and that the test would fail if `PUBLIC` got the right back (grant it in
`erp_test`, see the test fail, revoke it again).

## Out of scope

- Changing `tools/backup/**`, `tools/rehearse/**` or `packages/db/src/isolation-probe.ts`: what
  a restore does to this privilege is written down, not built here.
- `USAGE` on language `plpgsql`, and any other privilege.
- The documents other than the two lines named above (TSEC1S05).
