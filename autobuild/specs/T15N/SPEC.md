# Spec of track T15N: economic nexus per US state

Part 15 of `docs/plan/BUILD_ORDER.md`, work group L2, added by the country packs re-cut of 9 December
2026. The design is `docs/design/part-15.md`, section "Country packs re-cut (9 December 2026)" (R3, R6
"Nexus tracking and the sales-tax-due report", R7); it holds the exact names and this spec points at
them. Step ids are `T15NS01` to `T15NS09`. Migration: tenant `1545_tax_nexus_alerts.sql`. No online step.
Branch `claude/final-build-t15n`. Needs: T15U (posted US invoices with the buyer's state; it brings
T15I, T15J and T14U) and T15K (registrations with a region).

Words: *nexus*, *economic nexus*, *threshold* and *measurement period* as in
`autobuild/archive/T14U/SPEC.md`. A *nexus alert* records that an entity's sales into a state reached the
state's threshold while the entity holds no registration there. Sales are measured from posted invoices
less credit notes, by the buyer's state (`buyer_region`), in the entity's base currency (USD).

## Where the track starts

- From T15I and T15U: `rt_invoice` (`status`, `kind`, `legal_entity_id`, `issue_date`, `total_base`,
  `net_total_base`, `buyer_country`, `buyer_region`), the record store's `totals` through the caller's
  store, the system reads of `@erp/records/system` for jobs.
- From T15K: `tenant.tax_registrations` (`legal_entity_id`, `country`, `region`, `scheme`,
  `valid_from`, `valid_to`). From T14K: `requirePack`, `entityPack`. From T15J: `nexusPeriod`,
  `nexusStatus`. From T14U: `nexusRule(pack, region, day)` rules.
- From T02A: schedules, `runJobsUntilIdle`, a K1 case per job.

## Requirements

- **Q15.150 Table.** `1545_tax_nexus_alerts.sql`: `tenant.tax_nexus_alerts` as design R6 (`tenant_id`,
  `id`, `legal_entity_id`, `region`, `reached_on`, `period_from`, `period_to`, `pack_version`,
  `notified_at`, `acknowledged_at`, `acknowledged_by`, `created_at`; unique `(tenant_id,
  legal_entity_id, region, period_from)`; no amount is stored). Drizzle, factory, extras.
- **Q15.151 The figures.** `packages/server/src/finance/nexus.ts` `nexusFigures(ctx, { legalEntityId,
  day })`: for each region of the pack with sales tax, the ranges of `nexusPeriod`, gross sales and
  number of invoices per range through the caller's store (`store.totals` grouped by `buyer_region`
  over posted invoices of the entity, credit notes subtracting their amount but not counting as
  transactions), `nexusStatus`, the registration held on `day`, the rule's `measure` (`basis:
  'gross_approximation'` when the rule measures retail or taxable sales); hidden totals are `FORBIDDEN`
  `totals_hidden`.
- **Q15.152 Procedures.** Feature `finance.nexus` (off). `finance.nexus.list` (member, read;
  `{ legalEntityId, day? }` → `{ regions: { region, name, ranges: { from, to, sales, transactions }[],
  threshold: { sales, transactions, combine, period }, reached, registered, basis, alert? }[] }`),
  `finance.nexus.acknowledge` (admin, change; `{ alertId }`). An entity whose pack has no nexus rules
  answers `VALIDATION` `not_in_pack`.
- **Q15.153 The daily check.** Schedule `finance.nexus.check` every 86,400 s: for every entity with a
  pack that has nexus rules, system totals as Q15.151, an alert row for each region newly reached and not
  registered (one per period start), event `finance.nexus.reached` `{ legalEntityId, region }` and an
  audit row; repeat-safe; at most 50 entities per run, continuing next run.
- **Q15.154 Isolation and permissions.** K1 cases of design R7 (the job reads and writes per tenant
  only; alerts of another tenant `NOT_FOUND`); K2: `acknowledge` needs `customize`, `list` follows the
  caller's read of invoice totals.
- **Q15.155 Proof.** `packages/server/test/finance/nexus.test.ts` with the fake provider and the `us`
  pack: each period kind, both combinations, credits, a state without sales tax, a registered state,
  alerts once, acknowledge; a row rule hiding some invoices narrows the figures.
- **Q15.156 Documents.** `docs/ARCHITECTURE.md` (nexus tracking), `docs/RUNBOOK.md` (an alert: register
  in the state and in Stripe, then add the registration), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KN2 nexus figures | 100 % of fixture cases | `pnpm test packages/server/test/finance/nexus.test.ts` |
| K1 isolation leaks | 0; the job, the table and both procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |

## What changes for people using the app

With `finance.nexus` on: an admin of a US company sees per state its sales against the state's threshold
and is alerted when a threshold is reached where the company does not collect tax yet.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (`tenant.tax_nexus_alerts` `SELECT, INSERT, UPDATE`) | T15NS01 |

## Out of scope

- Registering with states or with Stripe. Marketplace sales, physical-presence nexus (an admin adds the
  registration directly), measuring retail or taxable sales exactly.

## Decisions taken by default

- Figures are computed on demand through the caller's store and never stored; only the fact that a
  threshold was reached is kept, without amounts (`CLAUDE.md`, copies of record data).
- Gross sales by the invoice's issue date; credit notes lower sales and do not count as transactions.

## Screens for later

| Step | What the screen must do | API procedures |
| --- | --- | --- |
| T15N (new) | Per US company: states with sales, threshold, progress, registered or not, alerts to acknowledge | `finance.nexus.list`, `finance.nexus.acknowledge` |

## Step outline

Tier and effort are suggestions. T15NS01, T15NS04 and T15NS06 add a tenant table, run a job over
tenants or decide rights; their review is by Fable at `high`. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15NS01 | Table | build | `1545`, Drizzle, factory, extras, tenancy.md §1.4 with its record line. Proven by `pnpm db:migrate`, `pnpm test packages/db` | sonnet, high | fable, high | Q15.150 |
| T15NS02 | Key and contract | build | `finance.nexus`; the two procedures in the `finance` contract and schemas. Proven by `pnpm verify` | sonnet, high | opus, medium | Q15.152 |
| T15NS03 | Figures | build | `nexus.ts` `nexusFigures`, the handlers, tests. Proven by `pnpm test packages/server/test/finance/nexus.test.ts` | opus, high | opus, high | Q15.151, Q15.152 |
| T15NS04 | Daily check | build | The schedule, alerts, event, audit, its K1 case. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q15.153 |
| T15NS05 | Fixtures | test | The cases of Q15.155. Proven by the test | opus, high | opus, medium | Q15.155 |
| T15NS06 | Isolation and matrix | test | K1 and K2 cases. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q15.154 |
| T15NS07 | Harden | harden | Repairs the reviews left open. Proven by `pnpm verify`, `node tools/checks/frozen.mjs --reviewed` | opus, medium | opus, medium | Q15.150 to Q15.155 |
| T15NS08 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; KN2 in the report | sonnet, medium | none | all |
| T15NS09 | Documents | docs | The lines of Q15.156. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.156 |

Order: T15NS01, then T15NS02; T15NS03 after T15NS02; T15NS04 after T15NS03; T15NS05 after T15NS04;
T15NS06 after T15NS04; then T15NS07 to T15NS09 in order.
