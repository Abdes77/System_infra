STATUS: DONE

# TFX1S04: background/cron.test.ts made deterministic

## For TFX1S08 (one sentence)

The route cases of `cron.test.ts` walked every active tenant of the shared `erp_test`, so their run time grew with what other files left there and could cross the 5 s test limit. The test now scopes the walk to its own four tenants: a `vi.mock` of `@erp/db` makes `sweep_tenants` answer from the file's ids, each one read through the real function. The outbox case also runs on an injected clock. No product bug.

## What `main` did (TK4 first)

`git fetch origin main`, then `git log --oneline HEAD..origin/main -- packages/server/test/background packages/server/src/cron.ts packages/server/src/routes/cron.ts packages/jobs`: `main` changed these paths through T01A (T01AS15), TOBS02 to TOBS04 and TK4S02a.
- `src/cron.ts`: `outboxJob(handlers, batchSize = 50)` now loops batch after batch while each batch comes back full and the budget lasts. There are new outbox handlers and `emailDailyJob`.
- `src/routes/cron.ts`: a `report` option. Drain and sweep failures are reported (throttled), and `settleReports()` runs before the answer. The walk itself did not change.
- `cron.test.ts` on `main` (T01A's version, the one that failed at T01A closing) adds a describe "the outbox job" with three cases. Those cases call `outboxJob(...).run` directly on their own tenant and never use the route's walk.
- `packages/jobs`: the reporter (TOBS02) and the tenant-drain fixtures and test (TK4S02a).

None of this touches the walk this step repairs, so I built nothing on it and did not merge `main`. When the track merges `main`, the only overlap is the header comment of `cron.test.ts`. The mock and owned-id lines merge alongside `main`'s extra describe, which does not depend on them.

## Done when

1. **`pnpm verify` exits 0.** I ran it once on the final tree. Output: `Test Files 474 passed | 10 skipped (484)`, `Tests 19000 passed | 19 skipped (19019)`, `verify: ok`, `exit 0`.

2. **The failure was made to show on the old code.**
   - **Natural reproduction (as the brief prescribes), old code:**
     - `node autobuild/steps/tfx1-proof.mjs proof cron-old --runs 50 --load --exclude cron.test.ts -- pnpm test packages/server/test/background/cron.test.ts`
       Result: `cron-old: 50 runs in a row passed under load (2 background runs of pnpm test packages/server/test packages/db/test) ... (195 s)`. 50 runs, 0 failures.
     - A heavier variant ran at the same time as a loop of the full `pnpm test` (all packages, minus cron.test.ts): `node autobuild/steps/tfx1-proof.mjs proof cron-old-full --runs 80 --load --exclude cron.test.ts -- pnpm test packages/server/test/background/cron.test.ts --reporter=verbose`
       Result: `80 runs in a row passed under load (418 s)`. 80 runs, 0 failures. The slowest outbox case took 138 ms. That full-suite run itself had 2 unrelated timeouts: `server-admin/.../no-record-data.test.ts` hit 5008 ms, and the `search.test.ts` hook hit 10000 ms.
   - **Forced reproduction, old code.** The old cases read every active tenant of the shared database, so I left other active tenants there, as other files do:
     ```
     P=postgres://erp_migrator:erp_migrator_local@localhost:5432/erp_test
     psql $P -c "insert into platform.tenants (id,name,subdomain,status,region,database_id,plan_key) select gen_random_uuid(), 'scale', 'tfxscale-'||g, 'active', d.region, d.id, 'testing' from platform.databases d, generate_series(1,50000) g where d.id='main'"
     pnpm test packages/server/test/background/cron.test.ts --reporter=verbose
     psql $P -c "delete from platform.tenants where subdomain like 'tfxscale-%'"
     ```
     Run: 1 run, both route cases failed, exit 1:
     ```
     × ... two calls with a small budget together process every tenant once 5006ms
       → Test timed out in 5000ms.
     × ... a second call delivers nothing twice 5002ms
       → Test timed out in 5000ms.
     Tests  2 failed | 1 passed (3)
     ```
     The run time follows the number of foreign active tenants:

     | Old code, extra active tenants | "two calls" case | "second call" case |
     | --- | --- | --- |
     | 0 (about 300 active) | 59 ms | 51 ms |
     | 10,000, under `--load` (20 runs, all passed) | 165 ms | 320 ms |
     | 30,000 | 1434 ms | 3408 ms |
     | 50,000 | timed out (5000 ms) | timed out (5000 ms) |

     The same 50,000 tenants on the new code: `exit 0`, the two cases took 48 ms and 99 ms.

3. **The 20-run proof under load prints the summary line.** Command: `node autobuild/steps/tfx1-proof.mjs proof cron --load --exclude cron.test.ts -- pnpm test packages/server/test/background/cron.test.ts`
   Output: `cron: 20 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test packages/server/test/background/cron.test.ts (79 s)`, exit 0.

4. **The three guards exit 0.** Command: `node autobuild/steps/tfx1-proof.mjs owned TFX1S04 && node autobuild/steps/tfx1-proof.mjs loosen TFX1S04 && node autobuild/steps/tfx1-proof.mjs kept TFX1S04`
   Output:
   - `owned: every changed file of TFX1S04 is within its paths (3 files)`
   - `loosen: no added line waits a fixed time, waits longer, retries or skips (TFX1S04)`
   - `kept: every case, title and expect call of packages/server/test/background/cron.test.ts is still there`
   - exit 0

5. **What the report must contain:**
   - **What `main` did:** see the section above.
   - **The reproduction:** see item 2.
   - **The cause:** covered by the next three points.
     - The route's walk (`sweep_tenants` pages of 100) visits every active tenant of the shared `erp_test`, and the old test let it.
     - Other files create tenants all the time. `purgeTenant` does not close a tenant's platform row, and the global setup closes only tenants older than 5 minutes. So the length of each walk, and so the run time of both route cases, is set by other files rather than by the test. There are 2 to 3 walks in "two calls" and 2 in "second call".
     - The outbox case also used the real clock for its 20 s budget, so whether the walk reached `done` depended on the machine's speed.

     The leads I checked and ruled out:
     - Own tenants visited twice or missed: each file has its own cursor, and own ids are reached by `id > after` whatever else is created or purged.
     - The budget arithmetic: the clock is injected, and only own tenants advance it.
     - Delivery twice through other files' dispatchers or outbox processors: every dispatcher, drain, `runJobsUntilIdle` and `processOutbox` call in the suites is scoped to its own tenants or uses a scratch queue.
   - **The change** (only `packages/server/test/background/cron.test.ts`):
     - `owned` (`vi.hoisted`) holds the file's tenant ids. It is set in `beforeAll` and cleared in `afterAll`.
     - `vi.mock('@erp/db')` wraps `platformApi` so `sweep_tenants(after, limit)` returns the file's ids above `after`, in order, up to `limit`. Each id is confirmed through the real `sweep_tenants(<the uuid just below it>, 1)`, so an inactive one is left out. The route still pages through the platform API and the real cursor functions, but never reads another file's tenant.
     - The outbox case runs the route with `now: () => 0`, so its walk always fits the budget.
     - It also asserts a new fact: `body.tenants` equals the file's tenant count. That is 1 expect call added and none removed.
     - No limit, sleep, retry or skip was added.
   - **Product bug:** no. `packages/server/src/**` and `packages/jobs/**` are unchanged.
   - **The proof's summary line:** `cron: 20 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test packages/server/test/background/cron.test.ts (79 s)`

## Deviations

- The brief's reproduction command did not show the failure: 0 of 50 runs failed, and 0 of 80 with the full suite beside it. I showed it with an aid instead: 50,000 extra active tenants in the shared database. The aid enlarges what the old test reads from other files, and both route cases then time out at 5000 ms. No output was kept from T01A closing, so I cannot verify that this was the cause of that failure. It is the one dependence on other files I found in the old file. Recorded in `docs/DECISIONS.md` (`- TFX1S04: …`).
- The repair is a test-side `vi.mock` of `@erp/db`, not a new route option like T02A's `cursor`. `src` was open to this step only for a product bug, and the walk itself is correct. The same pattern is already used by `cron-drain.test.ts`, which mocks `@erp/db/queue`.

## Skipped

- None. No live check belongs to this step.

## Rule 14 (existing code)

No generic code was needed; the step is a change to one test. Nothing was searched for and nothing was copied, and no dependency was added.

## Other flaky tests seen (for the chain session, not repaired)

- `packages/server-admin/test/overrides/no-record-data.test.ts` > "every staff procedure but the export answers without the sentinel": timed out at 5008 ms.
- `packages/server/test/search/search.test.ts`: `beforeAll` hook timed out at 10000 ms.

Both happened in one full `pnpm test` run under extra load (my reproduction run). The final `pnpm verify` passed.
