No changes needed.

Frozen contract files changed by the step: none (`packages/*/test/contract/**` and `docs/contracts/**` are untouched by diff 6d72e4c1..9b80a5ed).

What I checked:

- The brief, design part 30 sections 2.4 and 5.1, and the whole diff: the new file packages/server/test/isolation/hosting.test.ts, the helper `mainTenantAt` added to packages/db/test/registry/scratch.ts, the TS6AS10 line in docs/DECISIONS.md, and the step report.
- Each case against 5.1. All of them really attack:
  - 1, 3 and 4: every tenant-host procedure of the contract on A's host, with B's traces (tenant id, host, user id, notification id) searched for in every answer.
  - 2: a real `DatabaseMismatchError` from `hosting.enter`. The test routes `main` to a scratch copy whose own id is `elsewhere`. It checks the `db.mismatch` line holds ids only, that nothing is written there, and that no URL or database name is in the answer.
  - 5: no row after the reads; the first change inserts `active`; nothing changes over an existing row, for A or B.
  - 6: 42501 for both app roles, on every verb of both hosting tables and on `set_state`, in every tenant database. `hosting.enter` called with B's id from A's transaction inserts nothing on a read, gives DATABASE_MISMATCH for a wrong id before any row, and leaves B's rows unchanged in each refusing state.
  - 7: `database_endpoint` gives each role its own sealed row and null for another id; insert, update, delete and select on `platform.database_credentials` give 42501.
  - 8 to 10 remain at the SQL and migrator level in the earlier steps' tests, as the brief allows.
- Whether the tests would fail without the guard. Mutation run: I set the write flag of the `hosting.enter` call in packages/db/src/tenant-db.ts to false. Cases 4 and 5 then failed (2 failed, 7 passed). I put the file back byte for byte; `git diff` of it is empty. Cases 1 and 3 expect a 503 `TENANT_MOVING` from procedures that answer 200 while active. Case 2 expects a 500 from a route that would otherwise serve. So removing the guard turns each of them red.
- The shared world is left as found:
  - Only two tenants of the file's own (`seedTenant`/`signInAs`, no `createWorld`). Their rows go back to `active` after every case.
  - The registry row of case 7 is retired and deleted in `finally`. CF-10 of client-functions.test.ts already uses this pattern.
  - The env stubs stay in this worker and are undone in afterEach before `setState`.
  - The scratch pools are ended, then the scratch database is dropped.
  - `hosting.settings` of the shared databases is never written.
- Duplicates: none in the product. The test helpers (`call`, `inTenant`) are local glue. Case 7 overlaps CF-10 but adds the admin role and the write verbs. The relative import of `db/src/tenant-db.ts` resolves to the same module as `@erp/db` (its exports point at src); config-conversion.test.ts already imports it this way.
- Existing isolation cases: none changed. Licences: nothing copied, so no THIRD_PARTY.md row is needed.

Commands I ran:
- `pnpm test packages/server/test/isolation/hosting.test.ts`: 9 passed, 13.2 s.
- The narrow command from "Done when", `pnpm test packages/server/test/isolation/hosting.test.ts packages/db/test/hosting packages/db/test/registry packages/db/test/migrate/identity.test.ts --reporter=json --outputFile=.tmp/ts6a-cases.json`: exit 0, 169 passed, 0 failed, 0 pending.
- `node autobuild/steps/ts6a-checks.mjs cases .tmp/ts6a-cases.json`: ok, with all ten cases mapped.
- `node autobuild/steps/ts6a-checks.mjs testtime .tmp/ts6a-cases.json`: 14.8 s of 90 s, ok.
- `pnpm kpi:k1 --gate`: 0 leaks, 1513 cases, tables 65/65, procedures 131/131, jobs 32/32, exit 0. K1 runs packages/server/test/isolation, so it counts the new cases.
- `pnpm kpi:k2 --gate`: 100%, exit 0.
- `pnpm verify`: ok in 763.5 s, exit 0. After it, `ts6a-checks.mjs cases` on .tmp/verify/vitest.json is ok.
