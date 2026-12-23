Mark: **after TADS, TADM (with TADH)**. Needs `platform.ads_due`, `ads_routes`, `ads_exposure` (TADS), `ads_slots` (TADM). Merged
code wins over the names here and in the spec (contract section 3).

# TADOS08 · The pass

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1905 Q41.1908 Q41.1909 Q41.1912 Q41.1907`
- After: TADOS04, TADOS05, TADOS07

## Outcome

The overview of every advertising tenant is renewed about every 15 minutes, a page at a time; a slow or broken tenant holds up
nobody, two passes at once do no harm, and staff can switch it off without a deployment.

## Read

- `autobuild/steps/TADO-contract.md`
- `packages/server-admin/src/fleet/{health,cursors,tick}.ts`
- `packages/server-admin/src/advertising/{read-tenant,health}.ts`
- `packages/server-admin/test/fleet/health.test.ts` (how a pass is tested)
- `platform_api.tenant_runtime` as the list of restores uses it (`grep -rn tenant_runtime packages/server-admin/src`)

## Owns

- `packages/server-admin/src/fleet/ads-overview.ts`, `packages/server-admin/src/advertising/write-tenant.ts`
- `packages/server-admin/test/advertising/overview/pass.test.ts`
- added lines: `packages/server-admin/src/fleet/tick.ts` (the name `adsOverview`, last), the lists of parts in
  `packages/server-admin/test/fleet/**`

## Do not change

- `cursors.ts`, `health.ts` of the fleet: use them as they are.

## Interfaces and what is settled

- Provides `adsOverviewPart(deps?): FleetPart`; `writeAdsTenant(tenantId, reading)` (the four points of Q41.1908 in one transaction,
  with a place for the index of TADOS09); `renewTenant(tenantId)` (Q41.1913: 1.5 seconds, never fails its caller, does nothing while
  the pass is off). TADOS14 calls `renewTenant`; TADOS11 puts the walk of a stop in front of walk 1.
- The budget: Q41.1905, "Order in a tick". Until TADOS11 the half for the stop's walk is not used.
- The wrapped `TenantDb` sets `statement_timeout` before each transaction, those inside `adsReport` and `summary` too; a timed-out
  reading keeps its place among the 8 until its transaction has ended.
- The ports (`startFundsPort`, `startBudgetShare`) are started by the part itself where they are in `main`; what is not there gets
  its `Hand-over:` line.

## Done when

- both walks find whom they should, and a tenant without `ads_settings` gets no overview row but its row in `ads_stop_checks`
- two passes at once, a kill after the claim, a kill inside the write: rows whole, the newer reading wins, the next pass completes
- one hanging tenant and 20 of them: the others are renewed, the tick stays inside its budget, the hanging ones are `unreadable` and
  keep their values; an unreadable tenant's bad alarm still makes it bad
- a tenant that could never be read has an overview row with a null `refreshed_at` and the reasons of its platform tables, and loses
  it when it turns out to have no settings; `quiet_since` starts, stays and ends as Q41.1922 says
- a tenant deleted or closed between reading and writing: nothing written, nothing fails (but for point 4)
- off for all: 0 tenant databases opened from the next tick on, and `last_walk_began_at` as Q41.1905 says; off for one tenant; on
  again
- without `createAdminApp` the same rows as with it; pages of two ticks mixed: a row of A only from A's database
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS08`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- The change index (TADOS09), the walk of a stop (TADOS11), the procedure `overview.switch` (TADOS14), 5,000 tenants (TADOS17).

## Review

By an agent that did not see the work, on Opus at high. Look for a lost page, a write of an old reading over a new one, a tick that
passes its budget, and a pool of connections eaten by hanging tenants. No full `pnpm verify` unless you changed product code.
