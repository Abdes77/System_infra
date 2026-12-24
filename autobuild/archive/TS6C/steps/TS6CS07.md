# TS6CS07 · The queue finds its databases and credentials in the registry (needs TS6A in main)

## Outcome

The process that runs the queue reaches a database of the registry as `erp_dispatch` although no environment
variable names it. TS6A left this open: `erp_dispatch` holds nothing on `platform_api` and has no platform
URL (tenancy §1.8, frozen), so it cannot read its own sealed credential. Decided in `autobuild/SPEC.md`
Q30.41: the process reads it with the role it already has on the platform. §1.8 stays as it is.

1. Platform migration `3023_dispatch_endpoint.sql`: `platform_api.dispatch_endpoint(p_database_id text) returns text`:
   the `sealed` of the row `(p_database_id, 'dispatch')` of a database whose kind is not `restore`, else null.
   The role is a constant in the body. Definer; `EXECUTE` for `erp_client` and `erp_admin` only.
2. `packages/db/src/registry.ts`, for the role `dispatch`: `databaseUrl`, `tenantDatabaseIds` and `forgetCredential`
   answer the environment first (`DISPATCH_TENANT_DATABASE_URL`, `…_<ID>`), then the credential from
   `dispatch_endpoint`, read with the process's own role (`currentDbRole()`) on its platform connection and opened with
   the additional data `erp-db-credential:v1:<id>:dispatch`. Same caches, same scrubbing, same key-ring rule as the
   other roles. `getTenantDb` and `platformApi` still refuse `dispatch`.
3. `packages/db/src/queue.ts`:
   - `openQueue({ databaseId, env })` takes its URL from `databaseUrl(id, 'dispatch', env)`. An id nobody knows is
     still a `DbEnvError` with today's text (`…_ZZ is not set`). A refused password (28P01) of a sealed credential
     drops it and is tried once more. No error holds the URL.
   - `queueDatabases({ env? }): Promise<{ id, kind, touchedAt }[]>`: what the worker serves. The environment's
     ids, unless the registry names them with kind `restore` or a state other than `active` and `draining`; plus the
     registry's `shared` and `dedicated` databases in state `active` or `draining` that have a `dispatch` credential
     that opens. `kind` of an environment id without a row is `shared`.
     *No credential* or *does not open* leaves out that database only (`db.credential_unusable`: id, role, code), is
     remembered for 60 s, and is logged when it changes, not at each call. An error of the **platform** while reading the
     list or any credential rejects the whole call: the caller keeps what it has, no lane closes for it. Credentials are read
     one at a time, as `tenantDatabaseIds` does and for the reason written there (4 platform connections per process).
   - `openQueue({ …, oneTenant: true })` for a dedicated database: a pool of 2 connections and, in `work`, as many loops
     per queue as one tenant can use (`perTenant` of `QUEUE_SETTINGS`), since the others could never run a job.
   - `dispatchConfigured`, `assertDispatchConfigured`, `dispatchDatabaseIds` stay as they are.
4. `packages/db/src/capacity.ts`: `databaseSizeBytes(databaseId, { env?, timeoutMs? }): Promise<number>`, exported from `@erp/db`: the one statement
   `select pg_database_size(current_database())` as `erp_admin` through `openTenantPool` and `tenantStatement`, for TS6CS11.
5. **A pool that is pushed out.** With the registry a process opens more pools than `TENANT_POOL_MAX` (50) allows, and `endPool` of
   packages/db/src/tenant-db.ts closes the connections of the oldest after 5 s, under a worker's 30 s transaction (finding TS6A-F3): the job
   fails and uses an attempt. `endPool` gives running transactions the limit of the process instead (`TENANT_TX_LIMIT_MS`, else what `setTransactionLimitMs` set), at
   least the 5 s of today, and 5 s when there is no limit. Nothing else in that file changes.
6. The operator command already seals for any role: `pnpm db:databases set-credential --id b --role dispatch`. Prove it.

## Read

- autobuild/steps/TS6C-common.md (all of it); autobuild/SPEC.md Q30.41 and "Decisions taken by default"
- packages/db/src/registry.ts and packages/db/src/seal.ts (all of both); in packages/db/src/tenant-db.ts `transactionLimitMs`, `endPool`, `keepPool`
- packages/db/src/queue.ts: the header, `QUEUE_SETTINGS`, `workOptionsFor`, around `dispatchConfigured`, `openQueue` up to `boss.start()`, `work`
- packages/db/migrations/platform/3000_database_registry.sql; docs/contracts/tenancy.md §1.7, §1.8 and the `database_endpoint` row of §3
- `grep -n "dispatch" packages/db/test/registry/registry.test.ts packages/db/test/registry/grants.test.ts packages/db/test/jobs-roles.test.ts` and those cases; the header and helpers of packages/db/test/registry/no-leak.test.ts and sealed-path.test.ts; `sed -n 635,665p packages/db/test/queue.test.ts`

## Owns

- the migration, the wiring of the common file section 1, packages/db/src/{registry,queue,capacity}.ts, `endPool` in packages/db/src/tenant-db.ts, the exports with their lines in packages/db/test/write-path/exports.test.ts
- packages/db/test/registry/dispatch.test.ts (new); in registry.test.ts only the case of `describe('dispatch')`, which says `dispatch` knows the environment alone (say it in the report); in grants.test.ts added cases only; one case in packages/server/test/isolation/registry-worker.test.ts
- docs/contracts/tenancy.md: §1.7, one added sentence (`erp_client` and `erp_admin` may read the sealed `dispatch` credential through `platform_api.dispatch_endpoint`, for the processes that run the queue; no other role's), and §3, one row; with the record line

## Do not change

- tenancy §1.8, packages/db/test/jobs-roles.test.ts, packages/db/test/contract/**, applied migrations, packages/jobs/**, packages/db/test/registry/{pools,hardening}.test.ts

## Interfaces

- Provides `queueDatabases`, the registry-aware `openQueue` with `oneTenant`, and `databaseSizeBytes` to TS6CS08 to TS6CS11.

## Tags

- `s6c-3:` with rows for client, admin, migrator, backup and dispatch only the dispatch one is ever answered, nothing for a `restore` database, and `erp_dispatch` and `PUBLIC` can run none of the registry's functions
- `dispatch-restore:` `queueDatabases` never names a `restore` database, also when the environment does
- `dispatch-sealed:` a queue opens on a database no variable names, claims and sends
- `dispatch-env-wins:` · `dispatch-bad-one:` one broken credential leaves out one database, the others stay, and it is read once in 60 s
- `dispatch-platform-down:` a platform error while reading one credential rejects, and does not answer a shorter list
- `dispatch-no-key:` without `DATABASE_SECRET_KEYS` the environment's databases are served, nothing throws
- `dispatch-rotated:` a changed password is picked up once · `dispatch-states:` disabled, retired, preparing are not served
- `dispatch-one-tenant:` 2 connections at most, and 2, 1, 1 and 1 loops for the four client queues
- `dispatch-no-leak:` no URL, password or sealed value in any error or log line of these cases · `database-size:` one statement, as `erp_admin`
- `pool-evicted:` with a process limit of 30,000 ms the pool pushed out is ended with 30 s, with the default with 5 s (look at what `end` is given; no real wait)

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS07`, `migrations TS6CS07` and `contract TS6CS07` pass
- `pnpm db:migrate` twice, and with `--target multi` and `--target split`, exits 0
- `pnpm test:contract packages/db/test/contract` passes
- the report has the lines of the common file, `K1 run:` (its section 1) and `Verify: exit 0` among them

The gate also runs `pnpm kpi:k1 --gate`.

## Out of scope

- Who calls `queueDatabases` (TS6CS08, TS6CS10).

## For the reviewer

- Which role can obtain which credential: try to get another role's row or a restore database's through it.
- What does an attacker with SQL as `erp_client` gain? Judge the new threat-model row.
