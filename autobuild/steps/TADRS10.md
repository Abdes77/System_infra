# TADRS10 · [after TADS] One place for each account: table and functions

Brief to be corrected from TADRS04.

## Outcome

The database gives out the places of a platform one at a time, to the oldest first, and a place nobody uses ends by itself.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.2210 Q41.2214`; `CT/cases.ts`, `CT/cases/places.json`
- `docs/HOWTO.md`: "Add a migration", "How to add a definer function", "Add a table that names a tenant outside schema tenant" (`grep -n "^## "`)
- `packages/db/migrations/platform/4100_ads_pace.sql` (style), the merged migration of `platform.ads_routes`; the ads parts of `packages/db/src/{contract,platform-api}.ts`, `packages/db/src/schema/platform.ts`, `packages/db/test/{ads-pace.test.ts,client-role.extras.json}`, `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/{whole,world}.ts` (`grep -n ads_pace`: every platform table with a `tenant_id` needs an entry), `packages/server-admin/src/lifecycle/delete.ts`, `packages/server-admin/src/restore/outside.ts`

## Owns

- `packages/db/migrations/platform/4196_ads_capacity.sql`
- `packages/db/src/contract.ts`, `packages/db/src/platform-api.ts`, `packages/db/src/schema/platform.ts`, `packages/db/test/client-role.extras.json`, `packages/db/test/ads-capacity.test.ts`
- `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts`, `packages/server/test/isolation/world.ts` (one entry for the table, as `platform.ads_pace_tenants` has)
- `packages/server-admin/src/lifecycle/delete.ts`, `packages/server-admin/src/restore/outside.ts`, `packages/server-admin/test/export-delete/export-delete.test.ts`
- `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Settled

- Table `platform.ads_capacity_places`: primary key `(platform, tenant_id, subject)`; `state` `waiting` or `taken`, `asked_at`, `seen_at`, `until`; checks on platform, state and the length of `subject` (1 to 100). No right for `erp_client`. `subject` is the external id for a connection, our account id for a managed request.
- `platform_api.ads_capacity_take(p_platform, p_tenant_id, p_subject, p_limit, p_passes, p_hold_minutes, p_now)` → `answer` (`taken`, `wait`), `waiting`. Under one advisory lock for each platform, with the three points of Q41.2210 word for word. `p_limit`, `p_passes` and `p_now` come from our server and never from a request of a tenant; the comment on the function says so. Null for any argument, a limit below 0 or a hold outside 1 to 2,880 minutes is refused.
- `platform_api.ads_capacity_free(p_platform, p_tenant_id, p_subject)`: removes only a row that is this tenant's.
- It answers a word and one number, never a tenant or an id. A route of another tenant for the same account is no answer of this function: it counts as used, and the caller's own claim of the route says `account_in_use`.
- Rows older than 30 days go with the next call, at most 100 at once, after the answer was worked out.
- `ads_routes` is read through its primary key or the index it has for `platform` and `kind`; when neither serves, a partial index on live routes is part of 4196 (that is allowed: additive, no other table's column changes).
- `RESTORE_OUTSIDE`: `keep`, because a restore must not give away a place that is taken today. `deleteTenant` removes the rows.
- Additive; no backfill; safe while the old code runs. Number 4196; 4197 stays free.
- From the review of TADRS01d (`autobuild/reports/TADRS01d.review.md`): no case answers two questions of turn order, two callers that ask at the same instant, and the turn of a caller whose hold ended. Settle both from Q41.2210, write each choice in `docs/DECISIONS.md`, and test it.

## Done when

- `ads-capacity.test.ts` plays every case of `places.json`; 50 callers at once for the last place, 20 rounds: exactly one gets it; the same call twice, one row; a deleted tenant leaves none; another tenant's row is neither freed nor told
- with 5,000 live routes the plan of the count uses an index (asserted), and the p95 of 200 calls is **printed, not asserted**: a limit of time in a shared test goes red on a busy machine. The 20 ms are KAD48's, run alone (TADRS12b)
- `pnpm db:migrate`, then `C apart packages/db packages/server/test/isolation packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete CT/` passes
- K1 and K4: `C start TADRS10 K1 K4`, recorded with this step's id (`C kpis TADRS10 K1 K4`)
- `C needs`, `C scope TADRS10` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Milliseconds:`

## Out of scope

- Who asks (TADRS11a, 11b). A clean-up job: there is none.

## Review

By an agent that did not see the work: two callers, a hold that ends between the count and the insert, a limit lowered meanwhile, a tenant that calls with another tenant's account id a thousand times (what does the number `waiting` tell it, and can it fill the queue?).
