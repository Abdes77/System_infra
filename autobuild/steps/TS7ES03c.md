# TS7ES03c · regionStore: the home database from TypeScript

## Outcome
Code reaches the regional copies through one typed object, on the region's home database, without asking the platform database for anything (Q31.62; design 4.5).

## Read
- autobuild/SPEC.md "Corrections" C2, C5; packages/db/migrations/tenant/{3121_region_store,3125_region_store_functions}.sql
- packages/db/src/{platform-api,registry,env,regions,region-sweep,tenant-db}.ts; docs/HOWTO.md "Loop over tenants or databases in client code"
- packages/db/test/regions/two-regions.ts, tools/db/regions-target.mjs (`regionVars`); packages/db/test/write-path/exports.test.ts; tools/checks/env-example.mjs

## Owns
- packages/db/src/region-store.ts (new), index.ts, contract.ts (added lines), tenant-db.ts (the one export below); packages/db/test/regions/region-store.test.ts; packages/db/test/write-path/exports.test.ts
- packages/db/test/regions/two-regions.ts (added: a deployment `na` with a home database); .env.example

## Do not change
- packages/db/src/{platform-api,registry}.ts (TS7ES07a, TS7ES07c); `getTenantDb`, `openTenantPool`, `tenantPool` and `guardRegion` of tenant-db.ts; packages/db/migrations/**

## Interfaces
- `regionHome(env?): { databaseId, url, source: 'environment' | 'registry' } | null`: `REGION_HOME_DATABASE` (an id such as `na1`) in a regional deployment only; `main` is unfit, it would be the EU's. Its URL comes from the environment (`environmentUrl`: `TENANT_DATABASE_URL_NA1`), else from the sealed credential through the registry, with one log line `region.home_by_registry` per process, because then the platform is needed again every 5 minutes; copies are never read on the request path that way (TS7ES07a). A missing or unfit variable gives null and one log line, never a throw at start.
- `regionStore(env?): RegionStore`: one method per function of 3121 and 3125 (items of `push_take` go back to `push_done` as they came), each with a statement limit of `TENANT_STATEMENT_TIMEOUT_MS` and scrubbed URLs. The connection stays inside tenant-db.ts, whose guard would ask the platform: it exports `homeDatabaseCall(name, args, env?)`, which reads `REGION_HOME_DATABASE` and its URL itself, runs one function of schema `region` from a fixed list of names, client role and regional deployment only, on that file's own pool of this URL (`endTenantPools` closes it), and hands out no pool, connection or other SQL: there is no second way to tenant rows beside `getTenantDb`. index.ts does not export it. By the registry's credential it goes through `openTenantPool`, guard and all. A pool's first use asks the database for its own id: `hosting.enter` with the nil uuid, not for writing, and an id no database has; its refusal names the own id (`detail`), and no refusal means that the database does not know it. Unknown, or another one than `REGION_HOME_DATABASE`, is `RegionStoreError` `DATABASE_MISMATCH`, and nothing of `region` is called; throws `RegionStoreMissingError` when `regionHome` is null. Errors of the functions become `RegionStoreError` with the code; a lost or refused connection is passed on as it is, so that `isDbUnavailable` knows it (`503`, never `401`); the results of `apply` are returned, not thrown. A wrong `REGION_HOME_DATABASE` with its own URL knows its own id, so `apply` of the store also wants the platform's word: a `databases` body (its list for this region) without `REGION_HOME_DATABASE` is `HOME_WRONG_REGION`, nothing written, log line `region.home_wrong_region`, and so is every other kind until the store holds that entry (`database_region`; once seen, not asked again in the process).
- `billingAt(copy, now): BillingState` and `lockedAt(copy, now): boolean`: state and stage at this moment from the dates of the copied row, by the rules of `billing_state` (0641), since time alone changes them and marks nothing.
- `twoRegions()` gains `stubCopies()`: the variables of `na` with `REGION_HOME_DATABASE=na1`, its URL, `REGION_READS=copies`, and `region.state` key `reads` = `{"all":"copies","tenants":{}}` (TS7ES07a reads it).

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES03c: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/db/test packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm kpi:k1 --gate` (the isolation suite, all of it), `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch C and proven by TS7ESVC: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch C` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- region-store.test.ts: each method against a real home database; a touch and a count taken and settled through it are gone; with the platform URL pointing at a closed port every method still answers; missing, unknown and EU settings, and `main`; a URL of `na1` that leads to another database: `DATABASE_MISMATCH`, no row written, and the same for a database without an own id in `hosting.settings`; another database set as home with its own URL: `apply` of `tenant`, `removed` and a `databases` body for `na` is refused and every table of its `region` stays empty; in the right one a `tenant` before the first `databases` is refused and after it `applied`; `endTenantPools` closes the pool; a name outside the list and the role `admin` are refused by `homeDatabaseCall`; the home database at a closed port: `isDbUnavailable` is true for the error of each method; no URL or sealed value in any error or log line
- a search in the same test: no source file of packages or apps but region-store.ts and tenant-db.ts names `homeDatabaseCall`, and none but tenant-db.ts calls a function of schema `region`, so none runs inside a tenant's transaction
- `billingAt` and `lockedAt` equal `platform_api.billing_state` and `tenant_runtime` for past due, grace, shut, trial, trial over, closed and active, each at 5 moments before, at and after its dates (the SQL asked with moved dates, so both see the same distance)
- `pnpm test packages/db/test/regions packages/db/test/write-path` and `pnpm kpi:k1 --gate` exit 0

## Out of scope
Using the store on the request path (TS7ES07a), the receiver (TS7ES05).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Can the store be opened in an EU deployment, or on a database of another region? Is there any path that logs a URL? Compare `billingAt` with 0641 line by line.
