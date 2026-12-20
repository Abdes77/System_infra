# Spec of track T15R: sales tax due per jurisdiction

Part 15 of `docs/plan/BUILD_ORDER.md`, work group L2, added by the country packs re-cut of 9 December
2026. The design is `docs/design/part-15.md`, section "Country packs re-cut (9 December 2026)" (R6, R7);
it holds the exact names and this spec points at them. Step ids are `T15RS01` to `T15RS06`. No
migration, no online step. Branch `claude/final-build-t15r`. Needs: T15U (posted US invoices whose tax
rows carry their jurisdiction).

Words: a *jurisdiction* is a state, county, city or district that charges sales tax; *sales tax due* is
the tax charged on posted invoices less the tax of credit notes, per jurisdiction, for a period (the
tax point is the issue date). The figures prepare a return; nothing is filed.

## Where the track starts

- From T15U: `rt_invoice_tax` with `jurisdiction_level`, `jurisdiction_region`, `jurisdiction_name`,
  `jurisdiction_code`, `taxable_base`, `tax_base`, `tax_code`; `rt_invoice` (`kind`, `status`,
  `issue_date`, `legal_entity_id`). From T14K: `requirePack`; from T14C: `reportOf(pack,
  'jurisdiction_summary')`.
- The record store's `totals` through the caller's store, grouped by text columns (with the
  `store.list` fallback in pages of 1,000 when a text group is refused, as part 18 4.5 does).

## Requirements

- **Q15.160 Procedure.** Feature `finance.salesTax` (off). `finance.salesTax.due` (member, read;
  `{ legalEntityId, from, to }` → `{ currency, rows: { level, region, name, code, taxable, tax,
  invoices }[], total: { taxable, tax } }`), rows ordered by region, level, name; an entity whose pack
  has no `jurisdiction_summary` report answers `VALIDATION` `not_in_pack`; hidden `tax_base` or
  `taxable_base` is `FORBIDDEN` `totals_hidden`; a row rule narrows the figures.
- **Q15.161 The computation.** `packages/server/src/finance/sales-tax-due.ts`: posted invoices add,
  posted credit notes subtract, by issue date within the range; amounts in the entity's base currency
  (the `_base` columns); exempt and not-collected lines show only in `taxable` of a row with `tax` 0 when
  the provider returned a jurisdiction, else not at all.
- **Q15.162 Proof.** `packages/server/test/finance/sales-tax-due.test.ts` with the fake provider and the
  `us` pack: two states with county and city rows, a credit note in the next period, an invoice in a
  foreign currency, an exempt line, a row rule; the totals equal the sum of the posted tax rows.
- **Q15.163 Isolation and permissions.** K1: the procedure covered by the isolation inputs; K2: members
  with read of invoices and their tax rows only.
- **Q15.164 Documents.** `docs/ARCHITECTURE.md` (the report), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KR3 sales tax due | 100 % of fixture cases | `pnpm test packages/server/test/finance/sales-tax-due.test.ts` |
| K1 isolation leaks | 0 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `finance.salesTax` on: a US company sees, for a month or a quarter, the sales tax it charged per
state, county, city and district. Exports to PDF and spreadsheet come with the report screens later.

## Frozen clauses changed

None.

## Out of scope

- Filing returns; state return forms; tax on purchases (use tax); PDF export (with the screens).

## Decisions taken by default

- Figures from invoice tax rows, not from the ledger: the ledger books US sales tax on one account per
  pack code, while the jurisdictions are on the tax rows (design R6).

## Screens for later

| Step | What the screen must do | API procedures |
| --- | --- | --- |
| T15R (new) | Report "Sales tax due" with a company and period bar (months, quarters), rows per jurisdiction, totals, export to PDF and spreadsheet | `finance.salesTax.due` |

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions beyond a read
procedure. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15RS01 | Key and contract | build | `finance.salesTax`; the procedure in the `finance` contract and schemas. Proven by `pnpm verify` | sonnet, high | opus, medium | Q15.160 |
| T15RS02 | Computation | build | `sales-tax-due.ts`, the handler, the fixture tests. Proven by `pnpm test packages/server/test/finance/sales-tax-due.test.ts` | opus, high | opus, high | Q15.160 to Q15.162 |
| T15RS03 | Isolation and matrix | test | Isolation input, K1 and K2 cases. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | sonnet, high | opus, high | Q15.163 |
| T15RS04 | Harden | harden | Repairs the reviews left open. Proven by `pnpm verify` | opus, medium | opus, medium | Q15.160 to Q15.163 |
| T15RS05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1,kpi:k2 --strict`; KR3 in the report | sonnet, medium | none | all |
| T15RS06 | Documents | docs | The lines of Q15.164. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.164 |

Order: T15RS01 to T15RS06 in order.
