VERDICT: APPROVED WITH FIXES

# TS6A: independent review of the track and of its merge of main (6ce81225, main 6befe96f)

Reviewer: an agent that did not see the work. Reviewed: everything the track adds to main
(`git diff 6befe96f 6ce81225 -- packages tools apps docs/contracts docs/THREAT_MODEL.md .env.example package.json`)
and how the merge was resolved (`git show --remerge-diff 6ce81225 -- packages tools docs/contracts`).
The repairs below are in the working tree, not committed.

## Frozen files this review covers

- `docs/contracts/tenancy.md` (sha256 56d8b22091f598c9c73a180d6c9d8ade67792d85b9d9736fc2180b0ee19bb3f7,
  the `merge of:` line 6012 of docs/DECISIONS.md). Its wording matches the code, clause by clause:
  §1.4 (`hosting`: `USAGE` and `EXECUTE` on `hosting.enter`: read from the catalog of a migrated
  database), §1.7 (`erp_admin` holds nothing on `platform.database_credentials`: 42501 on every
  verb, read through `database_endpoint` only), §3 (the two function rows and the placement
  sentence: run by hand as each role), §4.1 (the pool by `platform.tenants.database_id`, the URL
  from the environment else the sealed credential, `hosting.enter` in the statement that sets the
  tenant of a read and in the lock statement of a write, the four errors, one retry, the migrator
  skips it: read in packages/db/src/tenant-db.ts 562-588 and 782-828).
  One sentence is not true yet: §3 says `platform.databases` has "the columns of
  `docs/ARCHITECTURE.md` section 3 (S6)", and that section does not name them (finding 7).
- `tools/contract-frozen.json`: the manifest holds that hash; `node tools/checks/frozen.mjs` passes.
- No file under `packages/*/test/contract/**` changed, and this review changed no frozen file.

## Findings

Severity: MUST (wrong behaviour or an owner's rule broken), SHOULD (a defect that does not break
isolation), NOTE.

1. **MUST, repaired. The portal API answered a hosting refusal with a 500 and reported it.**
   packages/server/src/portal/app.ts (its `onError`) and packages/server/src/portal/rpc.ts (its
   oRPC interceptor) came from main with track T20 and map `TenantBusyError` only. The merge mapped
   the refusal in the client and staff APIs; its list "New callers on main" does not name the
   portal. Proof: the new packages/server/test/portal/tenant-moving.test.ts failed 4 of 4 before
   the repair (`{"code":"INTERNAL_SERVER_ERROR","status":500}` for a refused session read, a
   sign-in start in the read-only window and a handler; no `db.mismatch` line for a wrong route).
   Repair: both places call `hostingRefusal`, `hostingRefusalError`, `hostingRefusalResponse`,
   `withRetryAfter` and `logDatabaseMismatch` of packages/server/src/middleware/hosting.ts (app.ts
   149-150, rpc.ts 69-71 and 142). The test passes 4 of 4; the other 140 portal tests pass.
2. **SHOULD, repaired. One registry fault stopped the hourly look at the dated parts for every
   database.** The merge changed `datedPartsDatabaseIds` from the environment's list (main, cannot
   fail) to `tenantDatabaseIds({ role: 'admin' })`, which rejects as a whole on a key ring that
   does not parse, a credential that does not open, or platform migration 3000 not applied; then
   packages/server-admin/src/lifecycle/parts-tick.ts returned without looking at any database.
   The feed's expiry got a fallback in the merge, this did not. Proof: two tests that failed
   before (the tick read 0 databases; the list rejected with `DbEnvError`). Repair:
   `datedPartsDatabaseIds({ registry: false })` answers the environment's ids alone
   (packages/db/src/dated-parts.ts 451-468), and the tick falls back to it and reports the
   registry's failure under its own key (parts-tick.ts 104-121). `tenantDatabaseIds` itself stays
   loud (TS6AS04a). Tests: packages/server-admin/test/cron/parts.test.ts ("still looks at the
   databases of the environment ..."), packages/db/test/registry/hardening.test.ts.
3. **SHOULD, repaired. A pin lost sight of two files.** packages/db/test/write-path/exports.test.ts
   lists the files that open a transaction or reach a pool directly. Its pattern knows `.unsafe(`;
   storage.ts (on the track) and change-feed.ts (in the merge) left the list because they now call
   `tenantStatement`, which runs the same statements on a role's pool outside any tenant
   transaction, so without `hosting.enter`. The merge report says change-feed.ts "no longer does";
   it does. Repair: the pattern also matches `openTenantPool`, `tenantPool`, `tenantAdminPool` and
   `tenantStatement`, and both files are on the list again. No other test was weakened: every
   conflict in a test took both sides, and for the no-argument case main's stricter form.
4. **MUST by the owner's rule on duplicates, repaired in part.** packages/db/test/registry/scratch.ts
   (track, used by 12 test files) held a second psql runner beside `psql` of
   packages/db/test/dated/scratch.ts, which main brought with T11A after the track branched.
   Repair: `superuserSql` calls main's `psql`. What stays: `createScratch`, which like main's
   `createMigrated` copies the scratch template or migrates, with its own names and its cleanup of
   killed runs; main's helper registers its `afterAll` when a file is collected and cannot be
   called from the `beforeAll` these files use. Both stand on `createFromScratchTemplate`. No
   duplicate of product code was found: one key-ring parser, one URL scrubbing rule, one refusal
   mapping, one `databaseKeyOf`.
5. **NOTE, tests added. Three claims of the merge had no test.** That the place of the tenant's cap
   (T06C) is held once over both attempts, that each attempt has its own storage scope, and that the
   log flag's database key (T11A) is the running attempt's. New packages/db/test/hosting/attempts.test.ts
   (4 cases, cap of one place): one place over both attempts, lent to a nested transaction, given
   back after a success, after a refusal with and without a retry and after a write in the
   read-only window; a second transaction is refused as busy while the first is retried;
   `currentTenantStorage()` and `transactionDatabaseKey` name database `b`; the rows land in `b`
   only. All four passed without a change to the code: the claims hold.
6. **Reported finding, acceptable. `records.exportCsv` answers `TENANT_MOVING` in a read-only
   window.** It is `effect: 'read'` (packages/api-contract/src/contract/records.ts 120) and writes
   one audit row through `commitChange` after it built the file (packages/server/src/procedures/csv.ts
   217-219). In the window that write is refused, the file is thrown away, nothing is written and
   nothing leaks; the client is told to retry in 30 s. The other two choices are worse: an export
   without its audit row, or a write let through the window. Left as it is. TS6D must name it where
   it says what people notice, and give it a case of its own: case 4 of hosting.test.ts calls it
   with `{}`, which is refused before the write, so the suite does not show this.
7. **SHOULD, not repaired (TS6AS13). A sentence of the frozen contract points at text that is not
   written.** docs/contracts/tenancy.md §3 names "the columns of `docs/ARCHITECTURE.md` section 3
   (S6)"; that section has no word of the registry. The documents step is still open and must add
   them before the pull request.
8. **SHOULD, not repaired (TS6B). The start-up role check does not reach a database known only by
   a sealed credential.** `assertSafeDbRole` checks the URLs of the environment
   (packages/db/src/role-safety.ts 71), and the gate of `pnpm db:databases set --state active`
   (tools/db/databases.mjs 291-318) checks the own id and the migrations as the migrator, not
   whether `erp_client` there is a superuser, has `BYPASSRLS` or owns a tenant table. Design 2.10
   gives that check to TS6B's `db:create` (stage 6); a database registered by hand has it only
   from `pnpm isolation:probe` and the fleet's probe, which do reach it.
9. **SHOULD, not repaired (TS6D, TS6C): what a move will meet.** Read, not run. (a) The sign-in
   library's `after` hooks write the tenant's audit row after the platform change
   (packages/server/src/auth/instance.ts 635, 704-790): in a read-only window the member change is
   made, the audit row and the roles are not, and the library answers its own 500. (b)
   `purgeTenantData` and the restore stage (packages/db/src/tenant-db.ts 901-910, restore.ts 43, 57)
   run on the admin pool by the cached route (60 s) without `hosting.enter`; a purge on a stale
   route empties the old copy and reports done. (c) A job whose transaction is refused uses an
   attempt (packages/jobs/src/run.ts 389-397 treats only `TenantBusyError` as "again"). (d) The
   worker reaches only the environment's databases until TS6C, so a tenant placed on a database
   known by its credential alone gets no background work. (e) With more live databases than
   `TENANT_POOL_MAX` an evicted pool ends after 5 s, under a worker's 30 s transaction.
10. **NOTE. Case 4 of hosting.test.ts is narrow.** Measured: of 214 procedures called with `{}` in
    the read-only window, 2 changes reach their write and answer `TENANT_MOVING`; 121 changes are
    refused before it (85 `FORBIDDEN`, 36 `BAD_REQUEST`). That was so before the merge (TS6AS10).
    What proves "every write" is in packages/db: one writable transaction (`runWriteTransaction`,
    pinned), which always calls `hosting.enter(..., true)`.
11. **NOTE. `Retry-After` is tracked by request id** (packages/server/src/middleware/hosting.ts 69),
    and the client API takes a sent `x-request-id` (middleware/common.ts 18-21): two requests with
    one id at one moment can swap the header. No data crosses; not changed.
12. **NOTE. The merge report is out of date in two places.** It says `pnpm verify` fails on the
    acceptance time limits and that no limit was changed; the commit lowers the seven `S09x:check`
    limits from 200 s to 180 s (DECISIONS line 6027) and verify passes. Its status line `BLOCKED`
    no longer holds for that reason.
13. **NOTE.** A row of `platform.databases` inserted without the new columns is `active`, shared and
    accepting by default (131 such rows left by other tracks' tests in `erp_test`); in production
    rows come from the command (`preparing`, not accepting). Registry ids are lower case by the
    command only: an upper-case id would always end in `DATABASE_MISMATCH` (it fails closed).
    A rotated password seen by many requests at once makes each of them read the credential and
    write one `db.credential_refetch` line.

## Checked and found sound

1. **No tenant row without `hosting.enter`.** Every `.begin(` and driver import of packages and apps
   listed: tenant transactions open only in tenant-db.ts; every write (`commitChange`, the outbox
   transactions, the restore swap, portal, scripts, sign-in policy) goes through
   `runWriteTransaction`. The statements outside it name no tenant or are owner functions keyed by
   the tenant (feed heads and expiry, dated-parts status, purge, restore stage, the read-only
   probe, the snapshot reads). The state machine walked by hand as `erp_client` and `erp_admin` on
   a copy of `erp_multi_b`: no row, `active`, `read_only`, `moved`, `incoming`, a wrong and a null
   database id, the lazy insert, 42501 on both tables and on `set_state`.
2. **The retry.** Read: one retry, only for the refusal object of the attempt's own `enter`
   statement; the function runs after `enter` and the storage read, so never before a retry; a
   28P01 retry only before `begin`. At most four transactions, the function once. Proven by
   retry.test.ts, pools.test.ts and the new attempts.test.ts.
3. **Registry and credentials.** As each role on a copy of the platform database: `erp_admin` and
   `erp_client` read only their own sealed row, neither reads the table, `set role` is refused, a
   temporary table and temporary `left`/`substr` functions do not change the answer (`pg_temp` is
   last), `erp_dispatch` holds nothing. Sealing by script: a fresh IV each time, wrong additional
   data, another row, a removed key, an empty ring, each changed part and a short tag all end in the
   one `SealError`; five malformed rings name the variable and the entry only. The caches are keyed
   by platform URL, id, role and a digest of the ring. The leak detector of no-leak.test.ts now
   also reads every field of an error; no leak found (the driver, postgres 4.2.0, never hands a
   URL's user and password to `new URL`).
4. **Placement, guards, purge, prune, restore.** Read 3002 and the 15 cases of placement.test.ts
   (both orders of an insert against a state change, two inserts on one dedicated database,
   repointing). `purge_tenant` leaves the hosting row; the prune deletes `active` rows only; a
   restore keeps the row.
5. **The API.** All 214 tenant procedures answer `503 TENANT_MOVING` under `moved`, `incoming` and
   `restored` (measured); routes outside the procedures rethrow to `onError`; a mismatch is a 500
   with one log line of ids and a report, never retried. Three apps exist (client, staff, portal);
   all three map it now.
6. **Deployment.** The release order is verify, e2e, migrate, deploy (docs/RUNBOOK.md 189-207), so
   old code meets a migrated database: the migrations add only, the placement trigger keeps `main`,
   old code calls nothing new, `assertSafeDbRole` is unaffected by the new grants. New code needs
   tenant migration 3001 on every database it serves and fails closed without it. Without 3000 the
   pool size falls back to shared, the feed's expiry and (now) the parts look fall back to the
   environment. A missing or malformed `DATABASE_SECRET_KEYS` is read only when a sealed credential
   is looked up; a database the environment names is served (hardening.test.ts).
7. **Tests.** Every existing test the track or the merge changed compared with both parents: none
   skipped or loosened except finding 3. Eight calls at a time: every procedure is still called
   once and each answer asserted; no call was answered 429 (measured), and a guard now fails the
   suite if one ever is.
8. **Duplicates.** Finding 4.

## Not checked

- `pnpm test:e2e`, `pnpm test:a11y`, `pnpm accept:run`, K2 to K7, and a whole `pnpm test:split`
  (only the changed files ran under it).
- Old code against a migrated database by running it; reasoned from the migrations only.
- A pooler in front of `hosting.enter`, a hosted database, a live key rotation.
- The worker, the change feed and the sign-in library during a move (finding 9, read only).
- `autobuild/`, the reports of the track's steps, and the documents outside the diff named above.

## Commands

| Command | Result |
| --- | --- |
| `pnpm test packages/db/test/hosting packages/db/test/registry packages/db/test/migrate` on 6ce81225, untouched | 21 files, 209 passed |
| `pnpm exec vitest run packages/server/test/portal/tenant-moving.test.ts` before the repair | 4 of 4 failed (500) |
| the same, with packages/server/test/portal and request-path/tenant-moving.test.ts, after | 12 files, 144 passed |
| parts.test.ts and hardening.test.ts before the repair of finding 2 | 2 new cases failed |
| `pnpm exec vitest run packages/db/test/hosting/attempts.test.ts` | 4 passed |
| `pnpm exec vitest run packages/server/test/isolation/hosting.test.ts` | 9 passed, 17 s |
| the tests around the changes (hosting, registry, migrate, write-path, tenant-work, isolation-probe, databases, request-path, portal, feed, cron, hosting-refusal) | 63 files, 628 passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, side by side, on the final tree | ok (61.8 s, 8.6 s, 100.5 s) |
| `pnpm kpi:k1 --gate`, twice | 0 leaks, 2526 cases, 0 failed (it wrote the K1 line of autobuild/kpi.json: 2510 to 2526 cases) |
| `pnpm verify`, to its end, on the repaired tree | exit 0 after 1,776.4 s: 1,520 files, 57,804 passed, 48 skipped |
| the changed test files under `ERP_TEST_ENV=split` | 1 new case failed (it expected `main` alone); corrected after the full verify to this run's own databases; then 7 of 7 in hardening.test.ts both ways, the other six files passed |
| `node tools/checks/frozen.mjs` | ok, 53 frozen files match the manifest |
| `node tools/checks/frozen.mjs --reviewed`, after this report was written | exit 0: `frozen ok: 53 frozen files match the manifest and are reviewed` |

One test file, packages/db/test/registry/hardening.test.ts, changed after the full verify (the
expected ids of one new case); it ran alone in both modes, and typecheck, lint and check ran after
it. Two scratch databases made for the SQL checks are dropped; nothing I started is running.
