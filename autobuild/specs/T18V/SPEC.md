# Spec of track T18V: the VAT report and the EC sales list

Part 18 of `docs/plan/BUILD_ORDER.md`, work group M5 of `docs/plan/ROADMAP.md`: the figures of a VAT
return for a period, filled into the boxes of the Swedish return, checked against the VAT accounts,
and the EC sales list per buyer. The design is `docs/design/part-18.md` (D17, sections 4.1 "VAT boxes",
4.5, 5, 8, 9); it holds the exact names and this spec points at them. Step ids are `T18VS01` to
`T18VS09`. No migration, no online step. Branch `claude/final-build-t18v`. Needs: T18L (ledger lines
with tax codes and `vat_role`), T15K (tax codes with categories and rate classes).

Words: a line's *VAT role* (`sales_base`, `sales_tax`, `purchase_base`, `purchase_tax`) is set at
posting from its account (design D17). A *box* is a numbered field of the Swedish VAT return (form
SKV 4700). The *EC sales list* reports, per EU buyer VAT number, the goods and services sold to them
without VAT. Nothing is filed: the report prepares figures.

## Where the track starts

- From T18L: `rt_ledger_line` with `tax_code`, `vat_role`, `vat_number`, `posted`, `entry_date`,
  `legal_entity`, `balance`; `ledgerTypes`; the `ledger` contract file composed per track; the hook
  member `ledger`; `ledger_pages.json`; the K1 and K2 files of part 18.
- From T15K: `tenant.tax_codes`, `taxCodesAt(db, day)` in `packages/server/src/finance/tax.ts`.
- From T18P: `swedishVatBoxes`, `ecSalesList`, `wholeUnits`, `VatFigure`.
- From part 14: `getEntity` (the entity's country).
- Figures come only through the caller's store (`store.totals`, `store.list`): no system read.
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q18.80 Feature key and contract.** `ledger.vat` in `packages/config/src/features.ts`, in no plan;
  `packages/api-contract/src/contract/ledger-vat.ts` with `ledger.vat.report` and `ledger.vat.ecSales`
  (design 4.5), joined to the `ledger` group.
- **Q18.81 The report.** `packages/server/src/ledger/vat.ts` `vatReport`: four totals queries by tax
  code (one per VAT role) through the caller's store; categories and rate classes from `taxCodesAt`;
  unknown codes as rows with `issue: 'unknown_code'`; boxes when the entity's country is `SE`, else
  `null`; the movement of `bs.vat.*` accounts; the check with its difference (design 4.5).
- **Q18.82 The EC sales list.** `ecSales`: `sales_base` lines with a code of category `K` or `AE`,
  grouped by `vat_number`, with the `store.list` fallback when a text group is refused; country from
  the number's prefix (design 4.5).
- **Q18.83 Rights.** Each procedure: member with read of the line type; a hidden `balance`, `tax_code`
  or `vat_role` is `FORBIDDEN` `ledger_fields_hidden`; a row rule narrows the figures.
- **Q18.84 Proof.** `vat.test.ts` on 40 fixture ledgers whose boxes were computed by hand (KV1):
  domestic sales at the three Swedish rates, reverse charge to the EU, intra-EU goods, exports,
  exempt sales, input VAT, manual corrections with a tax code, a credit note, an entity outside Sweden.
- **Q18.85 Blocks and page.** Hook functions `vatReport`, `ecSales` under `ledger`; feature
  `ledger.vat`. The blocks `ledger.vatReport` (codes, boxes, the check) and `ledger.ecSales`
  with an entity and period bar (months and quarters), lazily loaded, `docs/BLOCKS.md`, and the
  template page "VAT report" in "Accounting" are deferred to UI_DEFERRED.md (owner, 9 December
  2026).
- **Q18.86 Isolation and permissions.** K1 case 10 and K2 case 7 of design section 5.
- **Q18.87 Documents.** `docs/ARCHITECTURE.md` (the VAT report), `docs/BLOCKS.md`, `docs/HUMAN_TODO.md`
  (the T18V line of design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KV1 VAT figures | 100 % of 40 hand-computed fixtures | `pnpm test packages/server/test/ledger/vat.test.ts` |
| K1 isolation leaks | 0; both procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

With `ledger.vat` on and the upgrade applied: a page "VAT report" under Accounting with the figures per
tax code, the boxes of the Swedish return for a Swedish company, a check against the VAT accounts, and
the EC sales list. Nothing is sent to the tax office.

## Frozen clauses changed

None.

## Out of scope

- Purchase-side boxes `20` to `24`, `30` to `32`, `50`, `60` to `62` (part 17). Filing, OSS returns, other
  countries' returns. PDF export (T18X).

## Decisions taken by default

- VAT figures come from ledger lines by tax code and VAT role, not from invoice tax rows (design D17).
- Box amounts in whole kronor, öre dropped toward zero.
- The report reads through the person's own store only.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T18VS06 (part), T18VS07, T18VS08 | Blocks `ledger.vatReport` (codes, boxes, the check) and `ledger.ecSales` with entity and period bar (months and quarters), lazy, `docs/BLOCKS.md`; template page "VAT report" in "Accounting"; `e2e/ledger-vat.spec.ts` (the page for a quarter of the seed); accessibility scans | `ledger.vat.report`, `ledger.vat.ecSales` through the `ledger` hook |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T18VS09 → T18VS07, T18VS10 → T18VS08, T18VS11 → T18VS09; removed: T18VS07, T18VS08.

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T18VS01 | Key and contract | build | `ledger.vat`; `ledger-vat.ts`, schemas, the member. Proven by `pnpm verify` | sonnet, high | opus, medium | Q18.80 |
| T18VS02 | The report | build | `vatReport`, its handler, tests on a few fixtures. Proven by `pnpm test packages/server/test/ledger/vat.test.ts` | opus, high | opus, high | Q18.81, Q18.83 |
| T18VS03 | The EC sales list | build | `ecSales`, its handler, tests. Proven by `pnpm test packages/server/test/ledger/vat.test.ts` | opus, high | opus, medium | Q18.82, Q18.83 |
| T18VS04 | Fixtures | test | The 40 hand-computed fixtures (KV1). Proven by `pnpm test packages/server/test/ledger/vat.test.ts` | opus, high | opus, high | Q18.84 |
| T18VS05 | Isolation and matrix | test | K1 case 10, K2 case 7. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q18.86 |
| T18VS06 | Hook functions | build | Hook functions; tests. Proven by `pnpm test packages/blocks/test/ledger` | sonnet, high | opus, medium | Q18.85 |
| T18VS07 | Harden | harden | Repairs the reviews left open. Proven by `pnpm verify`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, medium | opus, medium | Q18.80 to Q18.86 |
| T18VS08 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; KV1 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T18VS09 | Documents | docs | The lines of Q18.87. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q18.87 |

Order: T18VS01 first; T18VS02 after it; T18VS03 after T18VS02; T18VS04 after T18VS03; T18VS05 after
T18VS03; T18VS06 after T18VS03; then T18VS07 to T18VS09
in order.
