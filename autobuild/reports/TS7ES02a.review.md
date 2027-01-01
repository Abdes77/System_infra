No changes needed.

No file was changed by this review; only this report was written. The builder's run of the packages stands.

## Frozen files

- Changed by the step, as its brief names: `docs/contracts/tenancy.md` (full path `/home/user/System_infra/docs/contracts/tenancy.md`): §3, six new rows; §1.7, one sentence. Its `- CONTRACT` line is the last line of `docs/DECISIONS.md`, with sha256 `02681daf1f61b236a9a92df23c102434f8f988fc388489edeec7a7bab83904cf`, which is the file's (`sha256sum`) and the one in `tools/contract-frozen.json`. The rows were compared with the SQL sentence by sentence: they say what the functions do.
- Not changed (`git diff --stat 1fd039a99e 02531ee374`): `packages/db/test/contract/**`, `packages/server/test/contract/**`, `packages/db/migrations/platform/3120_region_sync.sql`, `autobuild/steps/ts7e-batch.mjs`, `autobuild/steps/ts7e-tests.json`. I changed none of them either.

## Commands run (on commit 02531ee374, nothing else running)

- `pnpm vitest run packages/db/test/regions/queue-functions.test.ts packages/db/test/regions/marks.test.ts packages/db/test/regions/triggers.test.ts`: exit 0, 3 files, 62 tests.
- `pnpm vitest run packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/client-role.test.ts packages/jobs/test/region-databases.test.ts packages/db/test/security`: exit 0, 10 files, 1,073 tests.
- `pnpm test:contract packages/db/test/contract`: exit 0, 7 files, 1,555 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (8.8 s, 22.6 s, 127.1 s).
- Not run, as the brief says: `ts7e-batch.mjs run`, any `kpi:` command, the full `pnpm verify`.

## What was looked for, and how

**A mark, a revocation or a `removed` deleted without being sent.** Read case by case, then tried: a database of my own copied from the run's template, four connections writing marks and ended sessions in transactions that stay open up to 40 ms after the mark (so a mark is older than its commit), two sweeping, two claiming single tenants; one delivery in five failed, one in eight "died" after its claim, leases and back-offs ended early. A delivery read a counter the writer raised in the mark's transaction, then called `region_pending_done` with the claimed `marked_at`; revocations went out three ids at a time. Three runs (25 s, 40 s, 40 s; about 15,500 changes and 5,100 ended sessions): after the queue was drained every counter had been delivered at its last value, every session id had been sent, `region_revocations`, `region_pending` and `region_marks` were empty. The database and the script are removed.
- Late commits: a mark no fold can see yet stays in `region_marks`; when the row still exists the fold moves `marked_at` on by a microsecond at least, when `done` deleted it the fold makes a new row. `done` deleting while a fold waits for the row: the upsert inserts anew (read committed). Both orders hold.
- Two claimers (a sweep and `claim_tenant`, or a lease that ran out): the second `done` finds no row and answers true, or finds another `marked_at` and answers false; for `revocations` each deletes only the ids it sent.
- A worker that dies between any two calls: after a claim the lease ends; after a delivery the same body goes again; after `region_reconcile_mark` the page is marked again and `on conflict do nothing` leaves what is there.
- Sessions that ended: `done` deletes by id and region, never by time; a tenant's deletion under way is skipped, the row stays and is due at once; null ids delete only for a tenant the region does not serve.

**Deadlocks.** Every function that writes more than one row of `region_pending` takes the lock of the queue first; `done` and `failed` hold one row and wait for nothing after it; the tenant trigger never touches `region_pending`. The three runs above had none. The first run had one, caused by my own script: it moved `next_at` of many rows in one statement outside the lock (see note 2).

**Security.** Six definer functions with `pg_catalog, platform, pg_temp`, no dynamic SQL, the two helpers and the trigger function are invoker functions of `platform` without a right for any application role (`the rights` in queue-functions.test.ts reads it from the catalog). `last_error` keeps a code only (a trailing line break does not match: tried). Null and `infinity` as `marked_at`, a null kind, a null region and an empty id list (through `PlatformApi`) delete nothing they should not. The client role can settle, hold or put off any tenant's row, a `removed` among them: the builder's report says so under `For THREAT_MODEL`, the comment in `SURFACE` says it (`recommended`), and the head of tenancy §3 says these functions trust the ids they are given.

**The brief, item by item.** Order of the claim, the fold (20,000 oldest for the sweep, all of one tenant, the nil uuid only with `databases`), `done` (marked again; revocations by id; null ids), back-off 1 to 300 s, the four numbers of `region_pending_oldest`, the pages and the databases of the round (`na`, never `ca` or `eu`), the grants by name, the three repairs of 3120 (`region_mark_tenants` is 3120's body plus the setup; `region_usage_seen` with its region and key, also in `schema/platform.ts`; `regions_serving_fixed`), `marked_at` as text in both directions: all as written.

**Honest tests.** Every "Done when" item has its case; expectations are exact lists and values; nothing is mocked in the database cases; the existing cases of marks.test.ts and triggers.test.ts only got stricter (one line more in an expected list, for the new "alias names no column" issue). The case of region-databases.test.ts first proves with a fit region that the recording hears the parameter, then that the unfit value is in none. The isolation case calls the three functions once as `erp_client` and does the rest in a transaction that is rolled back.

No stub, no TODO. Nothing copied: `THIRD_PARTY.md` needs no row.

## Notes for later steps (no defect of this step)

1. **`regions_serving_fixed` guards an update only, as the brief asks.** A row inserted into `platform.regions` for a region a tenant or database already names without a row (tried: `zz` with a database, then `('zz', 'na')`), or a row deleted (`ca`), changes who serves it with no refusal. Only the migrator writes the table and `signup_set_region` needs a row, so it takes a migration to do it. For TS7ES11 to write down.
2. **Nothing but these functions may write more than one row of `region_pending` in one statement** without `platform.region_queue_lock()` first: it can deadlock with a fold. For the tests of TS7ES04 that move clocks (the `later` of queue-functions.test.ts is safe only because nothing runs beside it).
3. **The lock of the queue is held to the end of the transaction.** The sender and `regionSyncNow` must call the claims as statements of their own (as `PlatformApi` does), never inside a longer transaction, or every other claim waits.
4. **One case is left to chance:** a lease runs out, a second worker settles and deletes the row, and a mark that commits late makes a new row with exactly the same microsecond as the old `marked_at`; the first worker's late `done` would then delete it. It needs two marks of one tenant and kind in the same microsecond from two transactions. The hourly round repairs `tenant`, `members` and `sessions`; rows of `region_revocations` keep their row of the queue by themselves.
5. The builder's own note stands: `region_pending_failed` has no `marked_at`, so a row marked again during a delivery that fails waits for its back-off.
