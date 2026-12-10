# Spec of track T18V: the tax return from the country pack, and the EC sales list

Part 18 of `docs/plan/BUILD_ORDER.md`, work group M5 of `docs/plan/ROADMAP.md`: the figures of a tax
return for a period, filled into the boxes the entity's country pack defines (for a Swedish company the
boxes of the Swedish VAT return, sales and purchase sides), checked against the tax accounts, and the EC
sales list per buyer when the pack has one. The design is `docs/design/part-18.md` (D17, sections 4.5, 5,
8, 9, as changed by the section "Country packs re-cut (9 December 2026)", L5); it holds the exact names
and this spec points at them. Step ids are `T18VS01` to `T18VS10`. No migration, no online step. Branch
`claude/final-build-t18v`. Needs: T18L (ledger lines with tax codes and `vat_role`; it brings T14K), T15K
(pack codes with categories, rate classes and purchase kinds), T14S (the Sweden pack: its return and EC
sales list definitions).

Re-cut of 9 December 2026: the boxes are data of the pack (`reportOf(pack, 'tax_return')`), evaluated by
`evaluateTaxReport` of `@erp/country-packs`; this track holds no country's boxes. The purchase boxes of
the removed track T17V are part of the Sweden pack's definition and are proven here. A US company has no
tax return in its pack: its sales tax due per jurisdiction is T15R's report.

Words: a line's *VAT role* (`sales_base`, `sales_tax`, `purchase_base`, `purchase_tax`) is set at posting
from its account (design D17). A *box* is a numbered field of a return. A code's *purchase kind* marks a
self-assessed purchase code (part 17 D16). The *EC sales list* reports, per EU buyer VAT number, the goods
and services sold to them without VAT. Nothing is filed: the report prepares figures.

## Where the track starts

- From T18L: `rt_ledger_line` with `tax_code`, `vat_role`, `vat_number`, `posted`, `entry_date`,
  `legal_entity`, `balance`; `ledgerTypes`; the `ledger` contract file composed per track; the hook
  member `ledger`; the K1 and K2 files of part 18; accounts of the entity's pack only.
- From T15K: `taxCodesAt(db, legalEntityId, day)` (pack codes with `category`, `rateClass`,
  `purchaseKind`). From T14K: `requirePack`, `entityPack`. From T14C: `reportOf`, `evaluateTaxReport`,
  `TaxFigure`. From T14S: the reports `se-vat-return` and `ec-sales-list`.
- From T18P: `ecSalesList`, `wholeUnits`, `VatFigure`.
- Figures come only through the caller's store (`store.totals`, `store.list`): no system read.
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q18.80 Feature key and contract.** `ledger.vat` in `packages/config/src/features.ts`, in no plan;
  `packages/api-contract/src/contract/ledger-vat.ts` with `ledger.vat.report` and `ledger.vat.ecSales`
  (design 4.5 and L5), joined to the `ledger` group.
- **Q18.81 The report.** `packages/server/src/ledger/vat.ts` `vatReport`: `requirePack(ctx, entity,
  'accounting')`; four totals queries by tax code (one per VAT role) through the caller's store; each
  code's category, rate class and purchase kind from `taxCodesAt` (a code not in the pack is a row with
  `issue: 'unknown_code'`); the figures passed to `evaluateTaxReport` with the pack's `tax_return`
  definition (`returnId`, `boxes`), or `boxes: null` when the pack has none; the movement of the
  accounts whose report line starts with `bs.vat.`; the check with its difference (design 4.5). Rows
  carry `purchaseKind`.
- **Q18.82 The EC sales list.** `ecSales`: only when the pack has an `ec_sales_list` report (else
  `VALIDATION` `not_in_pack`); `sales_base` lines with a code of category `K` or `AE`, grouped by
  `vat_number`, with the `store.list` fallback when a text group is refused; country from the number's
  prefix (design 4.5).
- **Q18.83 Rights.** Each procedure: member with read of the line type; a hidden `balance`, `tax_code`
  or `vat_role` is `FORBIDDEN` `ledger_fields_hidden`; a row rule narrows the figures.
- **Q18.84 Proof, sales side.** `vat.test.ts` on 40 fixture ledgers of a Swedish entity whose boxes were
  computed by hand (KV1): domestic sales at the three Swedish rates, reverse charge to the EU, intra-EU
  goods, exports, exempt sales, input VAT, manual corrections with a tax code, a credit note, and a
  US-pack entity answering `boxes: null`.
- **Q18.88 Proof, purchase side.** `vat-purchase.test.ts` (taken over from T17V): ledger lines written by
  the test with domestic, EU goods, EU services, non-EU services,
  domestic reverse-charge and import purchases mixed with sales: boxes 20 to 24, 30 to 32, 50, 60 to 62,
  48, and 49 equal to the movement of the VAT accounts; credit notes lowering boxes.
- **Q18.85 Hook functions.** Hook functions `vatReport`, `ecSales` under `ledger`; feature `ledger.vat`.
- **Q18.86 Isolation and permissions.** K1 case 10 and K2 case 7 of design section 5.
- **Q18.87 Documents.** `docs/ARCHITECTURE.md` (the tax return from the pack), `docs/BLOCKS.md` (none
  until the blocks), `docs/HUMAN_TODO.md` (none new: the box check is T14S's line),
  `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KV1 VAT figures | 100 % of 40 hand-computed sales fixtures and of the purchase fixtures | `pnpm test packages/server/test/ledger/vat.test.ts packages/server/test/ledger/vat-purchase.test.ts` |
| K1 isolation leaks | 0; both procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

With `ledger.vat` on: for a Swedish company, the figures per tax code, the boxes of the Swedish return
(sales and purchases), a check against the VAT accounts, and the EC sales list. Nothing is sent to the tax
office. A US company is pointed to the sales tax due report.

## Frozen clauses changed

None.

## Out of scope

- Filing, OSS returns, the sales tax due of US jurisdictions (T15R). PDF export (T18X). The screens.

## Decisions taken by default

- VAT figures come from ledger lines by tax code and VAT role, not from invoice tax rows (design D17).
- Box amounts and rounding as the pack's definition says (Sweden: whole kronor, öre dropped toward zero).
- The report reads through the person's own store only.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T18VS06 (part), T18VS07, T18VS08 | Blocks `ledger.vatReport` (codes with purchase kinds, the pack's boxes, the check) and `ledger.ecSales` with entity and period bar (months and quarters), lazy, `docs/BLOCKS.md`; template page "VAT report" in "Accounting"; `e2e/ledger-vat.spec.ts` (the page for a quarter of the seed); accessibility scans | `ledger.vat.report`, `ledger.vat.ecSales` through the `ledger` hook |

Step ids were renumbered when the screens were taken out and again by the re-cut of 9 December 2026
(the purchase-side fixtures of T17V added as T18VS05).

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T18VS01 | Key and contract | build | `ledger.vat`; `ledger-vat.ts`, schemas, the member. Proven by `pnpm verify` | sonnet, high | opus, medium | Q18.80 |
| T18VS02 | The report | build | `vatReport` over the pack's definition, its handler, tests on a few fixtures (fixture pack `xa` and the Sweden pack). Proven by `pnpm test packages/server/test/ledger/vat.test.ts` | opus, high | opus, high | Q18.81, Q18.83 |
| T18VS03 | The EC sales list | build | `ecSales`, its handler, tests. Proven by `pnpm test packages/server/test/ledger/vat.test.ts` | opus, high | opus, medium | Q18.82, Q18.83 |
| T18VS04 | Sales fixtures | test | The 40 hand-computed fixtures (KV1). Proven by `pnpm test packages/server/test/ledger/vat.test.ts` | opus, high | opus, high | Q18.84 |
| T18VS05 | Purchase fixtures | test | `vat-purchase.test.ts` (Q18.88). Proven by `pnpm test packages/server/test/ledger/vat-purchase.test.ts` | opus, high | opus, high | Q18.88 |
| T18VS06 | Isolation and matrix | test | K1 case 10, K2 case 7. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q18.86 |
| T18VS07 | Hook functions | build | Hook functions; tests. Proven by `pnpm test packages/blocks/test/ledger` | sonnet, high | opus, medium | Q18.85 |
| T18VS08 | Harden | harden | Repairs the reviews left open. Proven by `pnpm verify`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, medium | opus, medium | Q18.80 to Q18.88 |
| T18VS09 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; KV1 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T18VS10 | Documents | docs | The lines of Q18.87. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q18.87 |

Order: T18VS01 first; T18VS02 after it; T18VS03 after T18VS02; T18VS04 and T18VS05 after T18VS03;
T18VS06 after T18VS03; T18VS07 after T18VS03; then T18VS08 to T18VS10 in order.
