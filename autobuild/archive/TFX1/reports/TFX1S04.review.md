# TFX1S04 review

No changes needed.

What I checked:

- **The diff** (`packages/server/test/background/cron.test.ts`, one `docs/DECISIONS.md` line at the end, the builder's report). No file under `packages/server/src/**`, `packages/jobs/**`, `packages/db/**`, config, `tools/**` or the proof script changed. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.
- **The mock is correct.**
  - `platformApi` (`packages/db/src/platform-api.ts`) returns a plain object of closures, so `{ ...api }` keeps every other method working.
  - `newId()` gives lowercase canonical UUIDs. So JS string order equals PostgreSQL's byte-wise `uuid` order, and `id <= after` and `.sort()` match how `sweep_tenants` orders ids.
  - `below(id)` is the 128-bit predecessor. So `sweep_tenants(below(id), 1)` returns `id` exactly when that tenant is still active, which keeps the real status filter.
  - The route's paging, budget, `done` and cursor logic still run unmocked. The cursor functions and the commit and outbox path are the real ones.
- **The assertions are honest.**
  - "Two calls" still holds `<= 3` per call, `>= 2` calls, every own tenant visited once, and the cursor reset.
  - "Second call" adds `body.tenants === tenants.length`, which is valid because the injected clock `now: () => 0` never expires the budget.
  - No assertion was removed or loosened, and no timeout, sleep, retry or skip was added. The `kept` and `loosen` guards agree.
- **Reproduction on the old code** (per "For the reviewer"):
  - I put back the old file from `HEAD^`, added 50,000 extra active tenants to `erp_test` (the builder's SQL, with prefix `tfxrev-`) and ran `pnpm test packages/server/test/background/cron.test.ts`.
  - Result: "a second call delivers nothing twice" failed with `Test timed out in 5000ms`, `Tests 1 failed | 2 passed`.
  - The builder saw both route cases time out; I saw one. The size of the effect depends on load, but the cause shows.
  - With the new file and the same 50,000 tenants still present, all 3 cases passed (1.96 s). I then deleted the extra tenants and restored the working-tree file, which is unchanged against HEAD.
- **The 20-run proof:** `node autobuild/steps/tfx1-proof.mjs proof cron --load --exclude cron.test.ts -- pnpm test packages/server/test/background/cron.test.ts` printed `cron: 20 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): ... (64 s)`.
- **The guards:** `owned`, `loosen` and `kept` for TFX1S04 all passed, exit 0.
- **`pnpm verify`:** exit 0. `Test Files 474 passed | 10 skipped (484)`, `Tests 19000 passed | 19 skipped (19019)`, `verify: ok`.
- **Note, not a defect:** the report states honestly that the original failure output was not kept, so the named cause is the most likely reading, not a verified one. The brief allows a test-side repair when the route is correct, and I found no product bug in `routes/cron.ts`.
