# TS6BS12 · A created database is like `main`

**Needs TS6A in main and main merged into this branch.** If `packages/db/src/registry.ts` is absent, stop:
write `STATUS: BLOCKED` with that one reason and change nothing (`node autobuild/steps/ts6b-checks.mjs ready`
says it). Names below were read on TS6A's branch before it was merged; where the merged code differs, the
code wins and the difference goes under "Deviations".

## Outcome

It is proven, and repaired where it is not so, that a database made by `createDatabase` gives every role exactly what it has on an ordinary tenant database, refuses a wrong routing, and that none of the new commands lets a credential out (Q30.29, KDB10; design 5.2).

## Read

- docs/contracts/tenancy.md sections 1.1, 1.2, 1.4 to 1.8; packages/db/test/contract/client-role.test.ts (its `PRIVILEGES` and `ROLE` queries, `REFUSED`), packages/server/test/isolation/privileges.ts; packages/db/test/multi.ts
- packages/db/src/create.ts, packages/db/test/hosts/create.slow.test.ts (helpers); packages/db/test/registry/no-leak.test.ts (whole); packages/db/test/hosting/enter.test.ts lines 1 to 80
- tools/db/create.mjs, tools/db/versions.mjs, packages/db/src/migrate.ts (what they print)

## Owns

- packages/db/test/hosts/like-main.slow.test.ts, packages/db/test/registry/no-leak-commands.slow.test.ts (new); repairs in packages/db/src/{create,migrate,migrate-targets,versions}.ts, packages/db/src/hosts/** and tools/db/{create,versions}.mjs that a test shows; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/db/test/contract/**, docs/contracts/** (frozen; none expected to change), packages/db/test/client-role.extras.json, packages/db/test/registry/no-leak.test.ts (TS6A's)

## Interfaces

Compare with `erp_multi_a` (`main` of target `multi`): like a created database it holds tenant files only, which `erp_test` does not. Create one database with host `local` and one through the Neon stand-in, and assert for each:
- for `erp_client`, `erp_admin` and `erp_dispatch`: the set of privileges read by the contract test's query (with the role name as a parameter; default grants, columns and functions included) is equal in both databases, missing and extra ones named; also the grants on the database itself (`CREATE`, `TEMPORARY`, `CONNECT`), the default privileges (`pg_default_acl`) and the owners of every schema, table and function;
- tenancy 1.1 for every role of `DATABASE_ROLES` that exists: attributes, member of no role beyond its line, owns nothing but `erp_migrator`; each statement of the contract's `REFUSED` list is refused with 42501 as `erp_client`;
- `storage.defaults` `records` is `split` and `lifecycle.settings` `logs` is `v2` (a new database starts on today's layouts, since the online steps that switched the old ones are done);
- `hosting.settings.database_id` is its id, and `hosting.enter` with another id fails with `DATABASE_MISMATCH` as client and admin, before any row is read; through `tenantDbFor` a tenant placed there by its registry row can write and read, and with a credential that points at the other database gets `DatabaseMismatchError`.

KDB10: `no-leak-commands.slow.test.ts`, built like `no-leak.test.ts` (that test stays as it is; the capture and marker helpers of the new file may follow it), runs `db:create` (create, resume, refuse, remove, a failing host, a wrong key), `db:migrate --all` (one database failing) and `db:versions` (one unreachable, `--json`), with its own capture and marker, plus the owner URL, every password in a credential and the Neon key; and the message, stack and enumerable properties of every thrown error.

- Roles belong to the local server, not to one database, and every test of the run connects with them: never
  create, alter or drop an `erp_*` role on it. Tests that make roles use scratch names (below).
- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table", as track T11A did), so
  `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a
  fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready` prints ok
- `pnpm verify` exits 0: one full run to its end (it can take 12 to 23 minutes: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/like-main.slow.test.ts:12 packages/db/test/registry/no-leak-commands.slow.test.ts:8 packages/db/test/registry/no-leak.test.ts packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts` prints ok
- `pnpm kpi:k1 --gate` exits 0 (the gate runs it too)
- `node autobuild/steps/ts6b-checks.mjs frozen` prints ok (`tools/checks/frozen.mjs --reviewed`, after fetching the full history where the clone is shallow)
- the report lists every difference found between a created database and `main`, and what was done with it, or "none"; docs/DECISIONS.md has a line `- TS6BS12: …` that KDB10 stands in two files, TS6A's and the slow one of the new commands

## Out of scope

The staff procedures (TS6BS13). A difference that only a hosted database could show (Neon's or RDS's own roles and extensions) goes into the report for HUMAN_TODO (TS6BS16). Rule 14: no search.
