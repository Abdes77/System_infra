STATUS: DONE

Step TINB2S15a: three route fixes, one per TINB item. A suspended or closed tenant is refused (item 3), a route is released only while it still names the channel (item 4), and the `command_id` index is added (item 6). Requirements QINB.37 and QINB.38.

## Done when

1. **`pnpm verify` exits 0 within the limit.**
   - `time pnpm verify`: `verify: ok in 969.3 s`, exit 0. The test run took 969.1 s: 890 files passed, 17 skipped; 32,466 tests passed, 30 skipped.
   - An earlier run also exited 0, but took 1042.3 s. The machine was under load then (load average 3.4).
   - 969 s is under `verify_timeout_s: 1000` in `autobuild/plan.json`, but over the brief's 900 s. See Deviations.
   - New and changed test files, as timed inside verify:

     | File | Tests | Time |
     |---|---|---|
     | `packages/db/test/inbox-routes-2.test.ts` (new) | 6 | 547 ms |
     | `packages/server/test/inbox/reconcile.test.ts` | 8 | 2,422 ms |
     | `packages/server/test/inbox/hooks-test.test.ts` | 11 | 4,241 ms |
     | `packages/db/test/inbox-tables.test.ts` | 37 | 1,671 ms |

   - The three new cases add about 1.5 s to verify.

2. **Migrations.** I ran `pnpm db:migrate` and `pnpm db:migrate --target test` twice each.
   - The first pair applied `platform/3610_inbox_routes_safety.sql` and `tenant/3613_inbox_messages_command_idx.sql`: "ok, 2 file(s) applied".
   - The second pair answered "ok, 0 file(s) applied".
   - `pnpm check:migrations`: "migrations ok: 98 migration files".

3. **The step's tests pass.**
   - `pnpm test packages/db/test/inbox-routes-2.test.ts packages/db/test/inbox-tables.test.ts packages/db/test/security`: 7 files, 127 tests passed.
   - `pnpm test packages/server/test/inbox/hooks-test.test.ts packages/server/test/inbox/reconcile.test.ts packages/server/test/procedures/inbox-admin.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server/test/inbox/outbound.test.ts`: 6 files, 411 tests passed.
   - Together these cover routes, hook, reconcile, outbound, admin procedures, client functions and platform API.

4. **KPI gates** (run in the background):
   - `pnpm kpi:k1 --gate`: "K1: 0 leaks (1517 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)", exit 0.
   - `K4_STEP=TINB2S15a pnpm kpi:k4 --gate`: "K4: 0 failed of 5115 requests … target met", exit 0.

5. **The test that fails without each change.** For each item I undid only the guarded line and ran the tests:
   - **Item 3** (suspended or closed tenant). I put the 3600 body of `inbox_route_find` back in `erp_test`. Three tests failed:
     - `inbox-routes-2.test.ts` › "answers nothing for a closed tenant, and its route again once it is active"
     - `inbox-routes-2.test.ts` › "answers nothing past the shut date, answers while past due or restricted, and again once the payment is cleared"
     - `hooks-test.test.ts` › "a shut tenant's account answers 401 like an unknown one and stages nothing; once paid, 204". Without the change it got 204 and staged the message.

     I then restored the 3610 body.
   - **Item 4** (release only while the route names the channel). I changed `reconcileRoutes` back to `inbox_route_release(tenantId, kind, externalId)`. This test failed:
     - `reconcile.test.ts` › "two overlapping runs with a new claim for a new channel between them leave the new route in place (TINB2S15a)"

     The function itself has its own test: `inbox-routes-2.test.ts` › "releases the tenant's own route only while it names the channel". I then restored the file.
   - **Item 6** (the index). I ran `drop index tenant.inbox_messages_command_idx` in `erp_test`. Two tests failed:
     - `inbox-routes-2.test.ts` › "exists in every tenant database, partial on outbound messages"
     - `inbox-routes-2.test.ts` › "serves the lookup of earlierOf on a filled table": the `explain` plan no longer names `inbox_messages_command_idx`.

     I then recreated the index from the migration file.

## What was built

- **`packages/db/migrations/platform/3610_inbox_routes_safety.sql`**
  - `create or replace function platform_api.inbox_route_find` keeps the 3600 signature, `returns table (tenant_id, channel_id)`, `stable security definer`, `search_path = pg_catalog, platform, pg_temp`, and the revoke and grants by name.
  - It now joins `platform.tenants` with `status = 'active'` and requires `(select s.stage from platform_api.billing_stage(r.tenant_id) s) <> 'shut'`.
  - The existing stage function is reused; there is no second stage computation, and only the platform schema is read.
  - New definer `platform_api.inbox_route_release_channel(uuid, text, text, uuid) returns bool`. It deletes only where kind, account, `tenant_id` and `channel_id` all match. Its revoke and grants follow `inbox_route_release`.
- **`packages/db/migrations/tenant/3613_inbox_messages_command_idx.sql`**: `-- erp:no-transaction`, then `create index concurrently if not exists inbox_messages_command_idx on tenant.inbox_messages (tenant_id, command_id) where direction = 'out'`.
- **`packages/db/src/platform-api.ts` and `contract.ts`**: the new `inbox_route_release_channel` method, and documentation of the refusal in `inbox_route_find`.
- **`packages/server/src/inbox/routes.ts`**: `reconcileRoutes` releases an orphan with the channel id it read.
- **`packages/server/src/inbox/channels/store.ts`**: `removeChannel` calls `inbox_route_release_channel(db.tenantId, kind, externalId, id)` instead of find-then-release. A failure is logged, as before.
- **Wiring:**
  - `client-role.extras.json` line
  - `SURFACE` entry `at('CF-8')`
  - isolation input: tenant id, account and channel id each swapped for B's
  - CF-8 row of `docs/THREAT_MODEL.md`
  - two lines at the end of `docs/DECISIONS.md`, including the required reuse line
- **Tests:**
  - new `packages/db/test/inbox-routes-2.test.ts`
  - the overlapping-runs case in `reconcile.test.ts`, which delays run 1's channel read through a `Proxy` over `ctx.db.read` while run 2 releases the orphan and a new channel claims the account
  - two cases in `hooks-test.test.ts`: a shut tenant gets 401 identical to the unknown path, stages nothing, and gets 204 once the payment is cleared; a closed tenant gets 401 and stages nothing

## Deviations

- **Verify time.** The brief says 900 s. The current `verify_timeout_s` in `autobuild/plan.json` is 1000 (owner, commit 6bbf4468). This step's verify took 969.3 s, and an earlier run under load took 1042.3 s. The baseline was already 934–973 s (TINB2S01 report), and this step adds about 1.5 s of tests. I did not raise any limit.
- **`packages/db/test/inbox-tables.test.ts`** is outside Owns. Its definer-rules case lists every `platform_api.inbox\_route%` function by name, so it would fail on the new function. I added `inbox_route_release_channel` to its `NAMES` list, held to the same rules. Nothing was loosened, and the change is recorded in `docs/DECISIONS.md`.
- **`packages/db/src/contract.ts`** (the `PlatformApi` interface) is outside Owns. The new method had to be declared there to wire it in.
- **Drizzle schema.** I did not add the new index to `packages/db/src/schema/tenant.ts` (not owned). The platform index `tenants_created_idx` of 1100 is not declared in Drizzle either.
- **Search (rules 14 and 15).** Nothing generic was built, so there was no search. Nothing was ported: this extends TINB's functions, `billing_stage` and the reconcile.

## Skipped

- None. No live check, account or key was needed.

## UI deferred

- None. This step builds no screen.
