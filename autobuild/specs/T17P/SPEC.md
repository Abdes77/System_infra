# Spec of track T17P: the purchasing library

Part 17 of `docs/plan/BUILD_ORDER.md`, the pure arithmetic of work group M4 of `docs/plan/ROADMAP.md`:
order-line quantities, three-way matching, the clearing of goods received not invoiced (GRNI), purchase
VAT with self-assessed reverse charge, the reconciliation with the VAT a supplier stated, reorder
quantities and the Swedish purchase tax codes. The design is `docs/design/part-17.md` (D10 to D17, D21,
sections 4.1, 9, 10); it holds the exact names and this spec points at them. Step ids are `T17PS01` to
`T17PS09`. No migration, no online step. Branch `claude/final-build-t17p`. Needs: nothing; the track
starts on `main` as it is.

Re-cut of 9 December 2026 (country packs; `docs/design/part-17.md` section "Country packs re-cut (9
December 2026)", U5): the Swedish purchase tax codes are no longer code of this package. They are data of
the Sweden pack (T14S, `packs/se/tax.json`, codes with `purchaseKind`); `starter.ts`,
`starterPurchaseCodes` and `STARTER_PURCHASE_CHECKED_ON` are not built. `determinePurchaseTax` and
`calculatePurchase` take `PurchaseCode` values that the server builds from pack codes; their rules do not
change. The constant `PURCHASE_KINDS` must equal the vocabulary of `@erp/country-packs` (checked by T17I,
which needs both).

Words: a *quantity* is a decimal with at most 6 digits after the point, held as a `BigInt` scaled by
10^6 (the scale of part 16's `@erp/stock`). An *amount* is whole minor units of one currency as a
`BigInt`. A *percentage* or *rate* is a decimal string with at most 4 digits after the point. An *order
line* has an ordered, cancelled, received and invoiced quantity. *GRNI* (goods received not invoiced) is
the value at which goods entered stock and that their invoice clears. A *self-assessed* purchase code has
a *purchase kind* (`eu_goods`, `eu_services`, `non_eu_services`, `domestic_reverse_goods`,
`domestic_reverse_services`, `import`): the supplier charged no VAT and the buyer computes it from the
rate of its own country's standard code of the same rate class.

## Where the track starts

- `main` holds the MVP and track T00. No package `packages/purchasing` exists. New packages are listed in
  `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` (see how `packages/permissions` or
  `packages/i18n` are listed). `@erp/stock` (T16V), `@erp/tax` (T15T) and `@erp/money` (T14P) are designed
  the same way and may be on `main` by the time this track runs; this package imports none of them (the
  server converts and parses before calling it).
- Rounding half away from zero is the rule of `docs/contracts/records.md` §6.7.
- Nothing in the workspace uses the package yet: T17O, T17I and T17S will.

## Requirements

- **Q17.1 The package.** `packages/purchasing` (`@erp/purchasing`), entry `src/index.ts`, no dependency,
  `"sideEffects": false`, browser-safe (no Node module). The layout check lists it; the dependency rules
  let it import nothing of the workspace. (T17O adds `server` and `blocks` as importers.)
- **Q17.2 Exact arithmetic.** `math.ts` with `QTY_ONE`, `PurchaseMathError`, `roundDiv` (half away from
  zero, both signs), `parsePercent` (at most 4 decimals, `too_precise`; a percentage outside 0 to 100
  `out_of_range`; not a number `not_a_number`), `applyPercent` exactly as design 4.1.
- **Q17.3 Order-line quantities.** `lines.ts` with `LineQty`, `openQuantity`, `checkReceipt`
  (`quantity_positive`, `over_receipt` with `available`), `checkReceiptReversal` (`already_invoiced` with
  `available`), `closeLine`, `receiptStateOf`, `invoiceStateOf`, `toInvoice` (rules 1 of design 4.1).
- **Q17.4 Matching.** `match.ts` with `MatchPolicy`, `matchLine` and `matchStateOf` (rule 2, design D11):
  the quantity issue against received (three-way) or ordered minus cancelled (two-way) with the quantity
  tolerance; the price issue on the exact net unit prices (`price × (100 − discount)`, compared by cross
  multiplication) with the price tolerance; `not_received` for a stock line invoiced beyond what was
  received, under either policy; credits (negative quantity) raise no issue and never take the invoiced
  quantity below 0; `matched`, `variance`, `unmatched` as design D11.
- **Q17.5 GRNI clearing.** `grni.ts` with `grniClearing` (rule 3, design D12): the cumulative average,
  the whole received value when the invoiced quantity reaches the received quantity, 0 when it returns to
  0, `variance = netBase − grni`, negative quantities for credits.
- **Q17.6 Purchase VAT.** `tax.ts` with `PurchaseKind`, `PURCHASE_KINDS`, `PurchaseCode`,
  `determinePurchaseTax` (design D16 and rule 4: the four rules in order, `supplier_country_required`,
  `no_code_for_kind`, `no_self_rate`, the `reason` of each result); `calculate.ts` with
  `calculatePurchase` (rows per tax code, ordered by code; charged VAT for domestic codes, self-assessed
  VAT for codes with a kind; `total` = net + charged VAT), `applyStatedTax` (rule 5: at most one minor
  unit per line, at least 1, onto the domestic row with the largest VAT; `tax_mismatch` with the
  difference otherwise) and `allocate` (the difference to the target on the part with the largest
  absolute value, ties to the first).
- **Q17.7 Payments and suggestions.** `payables.ts` (`paymentStateOf`, `checkPayment` with
  `overpayment`, `refund_exceeds`, `amount_zero`, rule 6), `suggest.ts` (`suggestQuantity`, rule 7),
  and no starter codes (rule 8 moved to the Sweden pack, T14S, re-cut of 9 December 2026).
- **Q17.8 Proof.** `packages/purchasing/test/`: at least 90 fixed cases covering every rule and issue code
  of design 4.1, run in the `browser` project of `vitest.config.ts` and in a file marked
  `// @vitest-environment node`; 3,000 generated sequences (seeded, reproducible) of receipts, receipt
  reversals, invoice lines and credit lines on one order line, at random quantities, prices, discounts and
  received values, against a slow reference written with exact fractions (KP1): equal line states and
  issues; GRNI of a line fully received and fully invoiced exactly 0; at every step Σ `grni` cleared =
  `clearedAfter`, and `receivedValue − clearedAfter` equals the reference's uninvoiced quantity times the
  average received value, rounded half away from zero.
- **Q17.9 Documents.** `docs/ARCHITECTURE.md` (the package in the package list, one paragraph),
  `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KP1 purchasing arithmetic | 100 % of fixed and generated cases | `pnpm test packages/purchasing` |
| K6 bundle | not worse than at the start (nothing imports the package yet) | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. The package is used by purchase orders, receipts and supplier invoices (T17O, T17I, T17S).

## Frozen clauses changed

None.

## Out of scope

- Tenant tables, procedures, blocks (T17O, T17I). Currency conversion and quantity parsing (the server
  does them with `@erp/money` and `@erp/stock` before calling the package). Line nets (the server uses
  `@erp/tax`'s `lineNet`).
- Ledger posting rules (T17L, in `@erp/ledger`); VAT return boxes (T17V).

## Decisions taken by default

- GRNI is cleared by a cumulative average of the received value (design D12).
- A deviation beyond the tolerances is an issue, not a refusal; only a stock line invoiced beyond what was
  received is refused (D11).
- Self-assessed VAT takes the rate of the entity country's standard-category code of the same rate class
  (D16).
- A supplier's stated VAT is accepted within one minor unit per line (at least one) and put on the
  domestic row with the largest VAT (D17).

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T17PS01 | Package skeleton | build | `packages/purchasing` with `package.json`, `tsconfig`, entry, the layout and dependency lines; an empty test. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q17.1 |
| T17PS02 | Arithmetic and line quantities | build | `math.ts`, `lines.ts` and their fixed cases (both environments). Proven by `pnpm test packages/purchasing` | opus, high | opus, high | Q17.2, Q17.3 |
| T17PS03 | Matching and GRNI | build | `match.ts`, `grni.ts` and their fixed cases. Proven by `pnpm test packages/purchasing` | opus, high | opus, high | Q17.4, Q17.5 |
| T17PS04 | Purchase VAT | build | `tax.ts`, `calculate.ts` and their fixed cases (each rule of D16, stated VAT within and beyond tolerance, allocation). Proven by `pnpm test packages/purchasing` | opus, high | opus, high | Q17.6 |
| T17PS05 | Payments and suggestions | build | `payables.ts`, `suggest.ts` and their cases. Proven by `pnpm test packages/purchasing` | sonnet, high | opus, medium | Q17.7 |
| T17PS06 | Generated cases | test | The reference with exact fractions and the 3,000 generated sequences (KP1). Proven by `pnpm test packages/purchasing` | opus, high | opus, high | Q17.8 |
| T17PS07 | Harden | harden | Edge cases the reviews left open (zero received value, a credit back to 0, bounds); the public surface exported from `src/index.ts` only. Proven by `pnpm test packages/purchasing`, `pnpm verify` | opus, medium | opus, medium | Q17.1 to Q17.8 |
| T17PS08 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest --strict`; KP1 and `pnpm kpi:k6 --gate` in the report | sonnet, medium | none | all |
| T17PS09 | Documents | docs | The lines of Q17.9. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q17.9 |

Order: T17PS01 first; T17PS02, then T17PS03; T17PS04 and T17PS05 after T17PS02; T17PS06 after T17PS03 and
T17PS04; T17PS07 to T17PS09 last, in that order.
