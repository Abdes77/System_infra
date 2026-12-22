# Spec of track TWS13: from lead to customer, and the figures

Part 45 (`docs/design/part-45.md`, section 7). The last link: which visit and which advertisement became which customer, and one set of figures for the tenant, the tests and advertising.

Step ids are `TWS13S01` and so on; requirement ids `Q45.<n>`. No migration expected; 4570 to 4574 are reserved. Feature key `sites.tracking`. Branch `claude/final-build-tws13`.
Needs: TWS3 and TADC in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TADC (part 41, design 10.4) decides when a lead has become a customer, by data in `templates/crm/ads/results.json`: type `deal`, field `stage`, option `won`, value `amount`; the deal finds its lead by a reference or by the same e-mail. TADC has no spec yet; what this track asks of it is one exported function,
  `customerOf(tx, { typeId, recordId }): Promise<{ at: string; minor: number | null; currency: string | null } | null>` in `packages/server/src/advertising/results/`. If the name in `main` differs, the code wins; if it is missing, this track takes it out of TADC's sweep, and never writes a second rule. No event "customer" exists.
- `site_outcomes`, `site_visits`, `site_days` (TWS1, TWS3); `originOf(store, db, typeId, recordId)` (TADI) reads the record with the caller's store first.

`packages/server/src/sites/outcomes.ts` (TWS1), the one way to say what a visit led to:

```ts
export interface SiteOutcome {
  siteId: string; versionId: string; pageKey: string; sectionId: string;
  kind: 'lead' | 'booking' | 'sale'; at: string; typeId: string | null; recordId: string;
  visitorId: string | null; amount: { minor: number; currency: string } | null;
  landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown';
}   // typeId is null for a sale: recordId is then the id of the order (tenant.site_orders)
export function recordSiteOutcome(tx: TenantWriteTx, o: SiteOutcome): Promise<{ id: string; repeated: boolean }>;
// one row per (kind, recordId); event site.outcome.recorded { id }
export function changeSiteOutcome(tx: TenantWriteTx, id: string, change: { takenBack?: boolean; amountMinor?: number; visitorId?: null; landingUrl?: null;
  customer?: { at: string; minor: number | null; currency: string | null } | null }): Promise<void>;  // event site.outcome.changed { id }
```

## Rules that hold for every step

- The tenant comes from the host, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`;
  ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in
  `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a Drizzle definition, a row factory, its line in
  `client-role.extras.json`, and the restore kind of design section 4. The app's role gets every right on a new table by default: what it
  must not do is refused by a trigger (pattern: `tenant_fn.records_legacy_guard`, `0250`), because `docs/contracts/tenancy.md` 1.5 forbids the
  app's role any call into `tenant_fn` and any grant on single columns. `apps/site` runs with the role `client`, like `apps/portal`. Migrations are additive and use this track's numbers only.
- Jobs: `defineJob`, `enqueueJob(tx, job, payload)` inside the change that causes them, `ctx.idempotencyKey`. A job may be
  killed at any point and may run twice.
- Built-in text comes from the catalog; a missing environment variable switches the feature off and says so, it never stops an app.
- A list several tracks add to (parts, routes, features, jobs, tables, AI tasks) gets one line, in the order of the key.
- `packages/config/src/features.ts`: new keys start off. An API procedure names its feature key.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q45.1301 Customers.** When TADC's rule says a record became a customer, the outcome that made its lead gets `customer_at`, `customer_minor`, `customer_currency` by `changeSiteOutcome` (columns of 4506). Taken back when the deal is no longer won. Once per lead.
- **Q45.1302 Where from.** `sites.originOf({ typeId, recordId })`: the first visit, landing page, campaign and outcome of a record the caller may read; click ids never.
- **Q45.1303 Figures.** `sites.figures({ siteId, from, to, by: 'day' | 'page' | 'version' | 'campaign' })`: visits, leads, bookings, sales, customers, amounts by currency, always with the share of visitors who gave consent, since the visits are only theirs. Under 5 visitors a campaign's line is joined with "other".
- **Q45.1304 For advertising**: leads and customers per campaign for the tenant's report of part 41, by TADC's own way; nothing is sent twice.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS13 the whole way | 1,000 generated journeys advertisement, visit, lead, customer, some without consent, some taken back: right visit, campaign and amount in 100 %, and nothing of those without consent beyond the campaign | `node tools/kpi/sites.mjs --only KWS13 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Admins can ask what their site brought; the screen waits.

## Independent review

Opus, high; the reading of a record's origin by an agent told to reach what the caller may not see.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/sites/figures/**`, migrations 4570 to 4574, `packages/api-contract/src/contract/site-figures.ts`, `tools/kpi/sites/kws13.mjs`.

## Out of scope

Sending results to platforms (TADC), guesses about visitors without consent, models of attribution other than the first visit that led to the lead.

## Decisions taken by default

- The visit in which the lead was made names the campaign; an earlier one is shown beside it.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS13S01 | Customers | build | the job on TADC's rule | opus, high | opus, high | Q45.1301 |
| TWS13S02 | Where from | build | the procedure | sonnet, medium | opus, high | Q45.1302 |
| TWS13S03 | Figures | build | the procedure, 5,000 tenants | sonnet, medium | opus, high | Q45.1303, Q45.1304 |
| TWS13S04 | Measuring | test | KWS13 | opus, high | opus, high | KPIs |
| TWS13S05 | Independent review and acceptance | accept | documents | opus, high | opus, high | all |
