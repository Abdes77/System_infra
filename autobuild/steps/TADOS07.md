Mark: **after TADS, TADM (with TADH)**. Needs the tenant tables `ads_*` of TADS, `adsReport`, `fundsPort`, `platform.ads_alarms`
(TADH), `platform.ads_tasks` (TADM). Merged code wins over the names here and in the spec (contract section 3).

# TADOS07 · Reading one tenant

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1902 Q41.1904 Q41.1906 Q41.1907 Q41.1911`
- After: TADOS01, TADOS03, TADOS04

## Outcome

One function reads what the overview says about one tenant: the same money the tenant sees, in few statements, without standing in
the way of a claim or a pause.

## Read

- `autobuild/steps/TADO-contract.md`
- merged code of TADS: the migrations `411x` of both folders, `report/report.ts` (`adsReport`), `stopIn` and its condition for a
  campaign that may be active, `BudgetSharePort` (`limits/share-port.ts`); TADY's port `fundsPort`
- `packages/server-admin/src/fleet/health.ts` (how a tenant is read on the staff side)
- `docs/HOWTO.md` "Add a migration" (an index on an existing table: `-- erp:no-transaction`, `concurrently`, one statement a file)

## Owns

- `packages/db/migrations/tenant/4181_ads_changes_moved.sql`, `packages/db/migrations/platform/4182_ads_alarms_day.sql`
- `packages/server-admin/src/advertising/read-tenant.ts`
- `packages/server-admin/test/advertising/overview/read-tenant.test.ts` and
  `packages/server-admin/test/advertising/overview/world.ts` (the tenants, accounts, changes and figures later tests use)
- added lines: `packages/db/src/schema/{platform,tenant}.ts` (the two indexes)

## Do not change

- `adsReport` and everything else of TADS: a wrong number there is reported, not repaired.

## Interfaces and what is settled

- Provides `readAdsTenant(db, { now, rates })` with `db = getTenantDb(tenantId, 'admin')`, and `platformSide(tenantIds, now)`: the
  one platform query of a page (exposure, open tasks, alarms, stops, seals, breakers; TADOS12 adds the tests). Together they give
  the overview row, its platform rows, one entry per pair for `ads_stop_checks` and `AdsHealthFacts` (contract section 4).
- At most 8 statements of its own, whatever the number of campaigns. Campaigns that may be active and changes in flight come from
  **one** statement, closed accounts included (Q41.1906, Q41.1922); its instant is taken before the reading.
- For `ads_stop_checks`: `open_accounts`, and `structure_at` as Q41.1901 says: the oldest of the open accounts, or of the most
  recently closed one when none is open (N09 of TADOS01 says what orders them).
- `figuresDay` of the facts as contract section 4 says; the column `figures_through` stays null where nothing is known.
- `share_minor` only through `look?` (Q41.1907): never the port's `view`, which wants a lock. No port, no member: null.

## Done when

- `spent_minor` equals `adsReport` to the last unit for 20 generated tenants, by platform too; another currency: left out, converted
  for the US cents, `mixedCurrency`
- the number of statements is counted: at most 8 of its own with 1 and with 500 campaigns; what `adsReport` and `summary` add is in
  the report
- no row lock is taken: the reading ends while another connection holds the row of `ads_settings` for update
- no settings, no budget, no rate, no port, no figures: null and never 0; the default ceiling in the row's currency with
  `ceiling_default`
- **path 12 of KAD34 is proven here**: a change recorded, and one that moves from in flight to active, between any two statements of
  the reading: it is counted; a force-closed account's campaigns are counted
- marks in every text column of the tenant tables appear nowhere in the answer (Q41.1904)
- both `db:migrate` commands twice; `pnpm test packages/db` passes
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS07`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- Writing (TADOS08), the change index (TADOS09), counts of tests (TADOS12).

## Review

By an agent that did not see the work, on Opus at high. Can a change slip between two snapshots, so that something of ours that may
spend is counted nowhere? Compare the condition for "may be active" with TADS's own stop, line by line. No full `pnpm verify` unless
you changed product code.
