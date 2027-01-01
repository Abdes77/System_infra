# TS6BS12 · A created database is like `main`

**Where this step stands.** `main` (b97228fce, with TS6A, TS7A, TS10A and T12G) and track T11F are merged into this branch, and TS6BS01, 02, 06, 07 and 08 are built; files, names and signatures below were checked in this checkout at a909c34c5 (23 December 2026). Where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

It is proven, and repaired where it is not so, that a database made by `createDatabase` gives every role exactly what it has on an ordinary tenant database, refuses a wrong routing, and that none of the new commands lets a credential out (Q30.29, KDB10; design 5.2).

## Read

- docs/contracts/tenancy.md sections 1.1, 1.2, 1.4 to 1.8; packages/db/test/contract/client-role.test.ts lines 1 to 150 (its `PRIVILEGES` and `ROLE` queries, `REFUSED`), packages/server/test/isolation/privileges.ts; packages/db/migrations/tenant/3101_standby.sql, `ensureMetaTables` of packages/db/src/migrate.ts; packages/db/test/multi.ts
- packages/db/src/create.ts, packages/db/test/hosts/support.ts and create.slow.test.ts (helpers); packages/db/test/registry/no-leak.test.ts (whole); packages/db/test/hosting/enter.test.ts lines 1 to 80; packages/db/test/registry/sealed-path.test.ts lines 1 to 80 (a tenant on a sealed database)
- tools/db/create.mjs, tools/db/versions.mjs, packages/db/src/migrate.ts (what they print)

## Owns

- packages/db/test/hosts/like-main.slow.test.ts, packages/db/test/registry/no-leak-commands.slow.test.ts (new); repairs in packages/db/src/{create,migrate,migrate-targets,registry-write,versions}.ts, packages/db/src/hosts/** and tools/db/{create,versions}.mjs that a test shows; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/db/test/contract/**, docs/contracts/** (frozen; none expected to change), packages/db/test/client-role.extras.json, packages/db/test/registry/no-leak.test.ts (TS6A's)

## Interfaces

Compare with `erp_multi_a` (`main` of target `multi`): like a created database it holds tenant files only (98 at a909c34c5, no platform file; compare the two lists, not a number), which `erp_test` does not. The assertions are one function over a created database, run for one of host `local` and for one made through the Neon stand-in. For each:
- for `erp_client`, `erp_admin` and `erp_dispatch`: the set of privileges read by the contract test's query (with the role name as a parameter; default grants, columns and functions included) is equal in both databases, missing and extra ones named; also the grants on the database itself (`CREATE`, `TEMPORARY`, `CONNECT`), the default privileges (`pg_default_acl`) and the owners of every schema, table and function;
- tenancy 1.1 for every role of `DATABASE_ROLES` that exists: attributes, member of no role beyond its line, owns nothing but `erp_migrator`; each statement of the contract's `REFUSED` list is refused with 42501 as `erp_client`;
- the schemas `standby` (tenant/3101_standby.sql) and `meta` belong to the comparison like the others, `erp_backup` included where it exists: the tables `standby.heartbeat` and `standby.state`, `standby.beat()` (no right for `public`, an app role or `erp_admin`; `erp_replicator` gets its right only from `pnpm standby:init`), and in `meta` the tables `schema_migrations`, `online_steps` and `generated_migrations`, with the columns, constraints and grants of each. The two databases also have the same schemas and the same tables in each;
- what is in them: `standby.state` has its one row with role `none` and no pair, `standby.heartbeat` its one row, `meta.generated_migrations` none, and no table `tenant.rt_m_…` exists; `meta.schema_migrations` has the same names and checksums as `erp_multi_a`;
- `storage.defaults` `records` is `split` and `lifecycle.settings` `logs` is `v2` (a new database starts on today's layouts, since the online steps that switched the old ones are done);
- `hosting.settings.database_id` is its id, and `hosting.enter` with another id fails with `DATABASE_MISMATCH` as client and admin, before any row is read; through `tenantDbFor` a tenant placed there by its registry row can write and read, and with a credential that points at the other database gets `DatabaseMismatchError`.

KDB10: `no-leak-commands.slow.test.ts`, built like `no-leak.test.ts` (that test stays as it is; the capture and marker helpers of the new file may follow it), runs `db:create` (with `local` and with `neon`: create, resume, refuse, remove, a failing host, a missing and a wrong key ring, a wrong Neon key), `db:migrate --all` (one database failing) and `db:versions` (one unreachable, `--json`), with its own capture and marker, plus the owner URL, every password in a credential and the Neon key, each in every encoding the file uses; and the message, stack and enumerable properties of every thrown error.

- Roles belong to the local server, not to one database, and every test of the run connects with them: never create, alter or drop an `erp_*` role on it. Tests that make roles use scratch names (`ts6b_…`, as packages/db/test/hosts/roles.slow.test.ts).
- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- No test of this step calls `migrate()` on a shared test database (`erp_test`, the databases of `split`) or runs the dated parts there: migrate.test.ts and extra.test.ts already collide on `erp_test` now and then (autobuild/FINDINGS.md, TS6B-F2). packages/db/test/migrate/databases.ts (TS6BS07) makes, registers and drops databases of your own.
- `createScratch(prefix)` of packages/db/test/registry/scratch.ts gives a file a platform database of its own that is also its tenant database `main`; `envFor(name)` gives its variables, `dropScratch(name)` drops it. It accepts only prefixes `erp_ts6a_<letters>_`: take one of your own (such as `erp_ts6a_likemain_`) and do not change the helper.
- A case with `--target multi` writes into `erp_multi_platform`, which other files and the commands of the gate read as well. It uses `holdMulti()` of packages/db/test/migrate/databases.ts (TS6BS08) and no copy of it: called in `beforeAll` it takes the lock `ts6b:multi`, gives the file its id and deletes the rows a killed run left; its `release()` in `afterAll` deletes the file's rows and gives the lock back. No case waits, and no case gets more time for it.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/like-main.slow.test.ts:14 packages/db/test/registry/no-leak-commands.slow.test.ts:9 packages/db/test/registry/no-leak.test.ts packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts` prints ok
- `pnpm kpi:k1 --gate` exits 0 (the gate runs it too)
- `node autobuild/steps/ts6b-checks.mjs frozen` prints ok (`tools/checks/frozen.mjs --reviewed`, after fetching the full history where the clone is shallow)
- the report lists every difference found between a created database and `main`, and what was done with it, or "none"; docs/DECISIONS.md has a line `- TS6BS12: …` that KDB10 stands in two files, TS6A's and the slow one of the new commands

## Out of scope

The staff procedures (TS6BS13). A difference that only a hosted database could show (Neon's or RDS's own roles and extensions) goes into the report for HUMAN_TODO (TS6BS16). Rule 14: no search.
