STATUS: DONE

# TS6AS10 · Isolation cases of the hosting check and the registry

New file `packages/server/test/isolation/hosting.test.ts` (K1 suite): two light tenants of its
own (`seedTenant`, `signInAs`, `testApp()`; never `createWorld`), each with one notification
row only it may see. It attacks through every procedure of the tenant contract (the
`app`-scope ones excepted: they answer only on the app host) and through SQL as `erp_client` /
`erp_admin`. No case failed against the product, so no product repair was needed.

## Done when

1. `pnpm verify` exits 0
   - Ran `pnpm verify` (background): `verify: pnpm test ok in 751.2 s` / `verify: ok in 751.3 s`, exit 0.
     (A first run failed `pnpm check` db-access: the new file imported `postgres` and named the
     `*_TENANT_DATABASE_URL` variables. Fixed by the helper `mainTenantAt` in
     packages/db/test/registry/scratch.ts and `withConn`; second run green.)
   - On its report: `node autobuild/steps/ts6a-checks.mjs cases` -> `ts6a-checks cases: ok`;
     `testtime` -> `total 18.2 s of 90 s`, `ts6a-checks testtime: ok`.
2. `pnpm test packages/server/test/isolation/hosting.test.ts packages/db/test/hosting packages/db/test/registry packages/db/test/migrate/identity.test.ts --reporter=json --outputFile=.tmp/ts6a-cases.json`
   -> exit 0, `169 passed 0 failed 0 pending`;
   `node autobuild/steps/ts6a-checks.mjs cases .tmp/ts6a-cases.json` -> exit 0:
   ```
   case 1: enter.test.ts, retry.test.ts, isolation/hosting.test.ts
   case 2: enter.test.ts, transaction.test.ts, isolation/hosting.test.ts
   case 3: enter.test.ts, transaction.test.ts, isolation/hosting.test.ts
   case 4: enter.test.ts, transaction.test.ts, isolation/hosting.test.ts
   case 5: enter.test.ts, isolation/hosting.test.ts
   case 6: enter.test.ts, isolation/hosting.test.ts
   case 7: registry/functions.test.ts, isolation/hosting.test.ts
   case 8: registry/no-leak.test.ts, registry/seal.test.ts
   case 9: registry/placement.test.ts
   case 10: migrate/identity.test.ts
   ts6a-checks cases: ok
   ```
   Wall time of the new file: 9.0 s in this run (11.6 s in the full verify run); the track's files
   together 14.3 s of 90 s (`testtime .tmp/ts6a-cases.json`: ok). The file also passes under
   `pnpm test:split` (9 passed).
3. `pnpm kpi:k1 --gate` (background) -> `K1: 0 leaks (1513 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`, exit 0.
   `pnpm kpi:k2 --gate` -> `K2: 100% (12134 of 12134 matrix cases pass, 0 fail ...)`, exit 0.
   K1 runs `packages/server/test/isolation`, so the nine new cases are counted.
4. The table of the ten cases is below.

## The ten cases of design part 30, 5.1 (all passed in .tmp/ts6a-cases.json)

| Case | File | Title |
|---|---|---|
| 1 | packages/db/test/hosting/enter.test.ts | hosting: 1. a moved tenant is refused for erp_client and erp_admin, read and write, moved_to as the detail |
| 1 | packages/db/test/hosting/retry.test.ts | hosting: 1. a write of admin and a read of client reach b after one refusal and see only its rows |
| 1 | packages/db/test/hosting/retry.test.ts | hosting: 1. a write of client and a read of admin reach b after one refusal and see only its rows |
| 1 | packages/db/test/hosting/retry.test.ts | hosting: 1. without the platform update the refusal is thrown after one lookup |
| 1 | packages/server/test/isolation/hosting.test.ts | hosting: 1. a moved tenant is refused for every read and write procedure (TENANT_MOVING, 503), and nothing of tenant B is in any answer |
| 2 | packages/db/test/hosting/enter.test.ts | hosting: 2. DATABASE_MISMATCH comes before any row of hosting.tenants is read and before the write lock |
| 2 | packages/db/test/hosting/enter.test.ts | hosting: 2. a database id that is not the own one is refused (DATABASE_MISMATCH, the own id as the detail) whatever the row |
| 2 | packages/db/test/hosting/transaction.test.ts | hosting: 2. tenantDbFor(id, admin, env) rejects with DatabaseMismatchError before any row is read, never retried |
| 2 | packages/db/test/hosting/transaction.test.ts | hosting: 2. tenantDbFor(id, client, env) rejects with DatabaseMismatchError before any row is read, never retried |
| 2 | packages/server/test/isolation/hosting.test.ts | hosting: 2. a routed id that is not the database's own answers the internal error, reported, logs db.mismatch with ids only and writes nothing |
| 3 | packages/db/test/hosting/enter.test.ts | hosting: 3. incoming and restored refuse every app-role transaction |
| 3 | packages/db/test/hosting/transaction.test.ts | hosting: 3. incoming: reads and writes reject with TenantNotHostedError after one lookup |
| 3 | packages/db/test/hosting/transaction.test.ts | hosting: 3. restored: reads and writes reject with TenantNotHostedError after one lookup |
| 3 | packages/server/test/isolation/hosting.test.ts | hosting: 3. incoming refuses every procedure of the tenant and writes nothing |
| 3 | packages/server/test/isolation/hosting.test.ts | hosting: 3. restored refuses every procedure of the tenant and writes nothing |
| 4 | packages/db/test/hosting/enter.test.ts | hosting: 4. a write that began before the flip ends before the mover's exclusive lock is granted; a write that waited reads the flip |
| 4 | packages/db/test/hosting/enter.test.ts | hosting: 4. read_only refuses every write and allows every read |
| 4 | packages/db/test/hosting/transaction.test.ts | hosting: 4. read_only: reads pass, writes reject with TenantMovingError, never retried |
| 4 | packages/server/test/isolation/hosting.test.ts | hosting: 4. read_only refuses every change procedure and serves every read procedure as an active tenant is served |
| 5 | packages/db/test/hosting/enter.test.ts | hosting: 5. no row is inserted by a read, nor while the own id is unknown, nor over an existing row |
| 5 | packages/server/test/isolation/hosting.test.ts | hosting: 5. no read procedure inserts a row for a tenant without one; the first change inserts active |
| 6 | packages/db/test/hosting/enter.test.ts | hosting: 6. erp_client and erp_admin get 42501 on select, insert, update, delete of both tables and on set_state |
| 6 | packages/server/test/isolation/hosting.test.ts | hosting: 6. erp_client and erp_admin get 42501 on every verb of hosting.tenants and hosting.settings and on hosting.set_state, in every tenant database |
| 6 | packages/server/test/isolation/hosting.test.ts | hosting: 6. hosting.enter called with tenant B's id from A's session changes nothing B can see |
| 7 | packages/db/test/registry/functions.test.ts | hosting: 7. as erp_client returns the client row only, as erp_admin the admin row only, null without a row |
| 7 | packages/db/test/registry/functions.test.ts | hosting: 7. erp_client and erp_admin get 42501 on select, insert, update and delete of platform.database_credentials |
| 7 | packages/server/test/isolation/hosting.test.ts | hosting: 7. database_endpoint gives erp_client its own row only and erp_admin its own; neither reads platform.database_credentials |
| 8 | packages/db/test/registry/no-leak.test.ts | hosting: 8. writes no credential when the migrator credential does not open, refuses the password or cannot be reached |
| 8 | packages/db/test/registry/seal.test.ts | hosting: 8. a value sealed for (b, client) does not open for (b, admin) or (c, client) |
| 8 | packages/db/test/registry/seal.test.ts | hosting: 8. a value sealed under a key removed from the list does not open |
| 9 | packages/db/test/registry/placement.test.ts | hosting: 9. DATABASE_IN_USE for disabled and retired while a tenant row points at it |
| 9 | packages/db/test/registry/placement.test.ts | hosting: 9. a dedicated database gets one tenant only, whatever the status of the first |
| 9 | packages/db/test/registry/placement.test.ts | hosting: 9. a draining, disabled, full or other-region database never gets a new tenant |
| 9 | packages/db/test/registry/placement.test.ts | hosting: 9. an insert racing a state change to disabled: the change first, the tenant goes elsewhere |
| 9 | packages/db/test/registry/placement.test.ts | hosting: 9. an insert racing a state change to disabled: the insert first, the change is refused |
| 9 | packages/db/test/registry/placement.test.ts | hosting: 9. refuses repointing a tenant at a draining, disabled or occupied dedicated database and allows an active shared one |
| 9 | packages/db/test/registry/placement.test.ts | hosting: 9. repointing racing a state change to disabled never leaves a tenant on a disabled database |
| 9 | packages/db/test/registry/placement.test.ts | hosting: 9. two concurrent inserts naming one empty dedicated database: one keeps it, the other is placed elsewhere |
| 9 | packages/db/test/registry/placement.test.ts | hosting: 9. two concurrent inserts naming one empty dedicated database: one keeps it, the other is refused (NO_DATABASE) |
| 10 | packages/db/test/migrate/identity.test.ts | hosting: 10. a second run with the right ids leaves the row as it is; a wrong id never overwrites it |
| 10 | packages/db/test/migrate/identity.test.ts | hosting: 10. one database named by two URLs that differ in the case of the host, the default port, the user or a parameter counts as one |
| 10 | packages/db/test/migrate/identity.test.ts | hosting: 10. readDatabaseIdentity gives the own id and the tenant files not yet applied |
| 10 | packages/db/test/migrate/identity.test.ts | hosting: 10. two URLs without a database name reach the databases of their users: not one |
| 10 | packages/db/test/migrate/identity.test.ts | hosting: 10. two ids naming one URL stop the run before any connection |
| 10 | packages/db/test/migrate/identity.test.ts | hosting: 10. two ids naming one database through two URL forms stop the run after the first id is written |

What the new API-level cases attack, and how removing the guard would show:

- 1: A gets a `moved` row. Each of the 129 tenant-host procedures, plus a real read and a real write with valid input, must answer 503 `TENANT_MOVING` with `Retry-After: 30`. No answer may hold B's tenant id, host, user id or notification id. A's audit, outbox and unread rows must not change, and B is still served with its own row unchanged. Without the row check, `me.get` and `notifications.list` would answer 200.
- 2: the URL of `main` is stubbed in this worker only to point at a scratch copy whose own id is `elsewhere` (a wrong registry URL). Three procedures (a read and two writes) must each answer 500, be reported once as `DatabaseMismatchError` and log exactly `db.mismatch {"routed":"main","own":"elsewhere"}`. No answer may hold a URL, the database name or ids, and the wrong database must get no hosting, audit or outbox row. With the stub removed, A is served again. The mismatch comes from the real `hosting.enter`, not from a handler stand-in.
- 3: under `incoming` and under `restored`, every procedure must answer 503 `TENANT_MOVING` and nothing is written. Once the row is `active`, `me.get` answers 200.
- 4: under `read_only`, each read procedure must give the same status as while the tenant is active, and never `TENANT_MOVING`. Each change must answer either 503 `TENANT_MOVING` (it reached its write) or a refusal raised before any write. `notifications.prefsSet` and `notifications.markRead` must be among the 503s. Nothing is written, and once active the same two changes answer 200.
- 5: with A's row removed, every read procedure runs and no row appears. The first change inserts `active`, and a second change leaves A's and B's rows as they were.
- 6: as `erp_client` and `erp_admin`, in every tenant database of the run, all verbs on `hosting.tenants` and `hosting.settings` and both `hosting.set_state` calls must fail with 42501. In a transaction set to A, `hosting.enter` called with B's id must:
  - insert no row on a read (also in autocommit);
  - give `DATABASE_MISMATCH` for a wrong database id;
  - leave B's `read_only`, `incoming`, `moved` and `restored` rows unchanged (each gives its refusal).
- 7: a retired registry row, written for this case and removed after it, holds a sealed value for each of client, admin and migrator. `database_endpoint` must answer the client and the admin their own value, and null for another id. Select, insert, update and delete on `platform.database_credentials` must fail with 42501 for both roles.
- Cases 8 to 10 have nothing that goes through the client API: sealing, placement and `pnpm db:migrate` are covered at the level of `@erp/db` and the migrator by the earlier steps' tests listed above.

State left as found: A's and B's hosting rows go back to `active` after every case. The registry row of case 7 is deleted in `finally`. The scratch database of case 2 is dropped in `afterAll` (pools ended first), and the env stubs are undone after each case.

Deviations:
- packages/db/test/registry/scratch.ts (TS6AS01's test helper) gets one exported helper, `mainTenantAt(db, roles)`. It returns the `<ROLE>_TENANT_DATABASE_URL` values that route `main` to a scratch database, for `vi.stubEnv`. A server test may not import a driver or name those variables (`pnpm check` db-access); packages/db may. This is wiring only, and no existing case changed.
- The new file imports `endTenantPools` from `packages/db/src/tenant-db.ts` by relative path, because `@erp/db` does not export it. It ends the scratch pools before the drop, as transaction.test.ts does.
- How "every procedure" is read for cases 1, 3 and 4 (inputs `{}`, `app` scope left out, what counts as a refusal before a write) is one line in docs/DECISIONS.md (TS6AS10).
- Product repairs: none needed. Every case passed against the code of TS6AS01 to TS6AS08.

Skipped: none (no live check in this step).

Searched (rule 14): nothing generic in this step (isolation tests of the platform's own hosting check). No search was made and nothing was copied.

UI deferred: none (no screen in this step).
