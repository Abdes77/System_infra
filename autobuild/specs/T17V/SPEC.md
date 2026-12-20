# Track T17V is removed by the country packs re-cut (9 December 2026)

Do not plan or run this track. Its work moved (`autobuild/designs/recut-country-packs.md`,
`docs/design/part-17.md` section "Country packs re-cut (9 December 2026)", U5):

- The purchase boxes 20 to 24, 30 to 32, 50, 60 to 62 and the new formula of 49 are data of the Sweden
  pack's return definition (track T14S, `packs/se/reports.json`, requirement Q14.73), evaluated by
  `evaluateTaxReport` of `@erp/country-packs` (T14C).
- Purchase kinds come from the pack codes (T14S, T15K `taxCodesAt`), not from
  `tenant.purchasing_tax_codes` (not built, T17I).
- The report's rows carry `purchaseKind` and the purchase-side fixtures are proven in track T18V
  (requirements Q18.81 and Q18.88, step T18VS05).

The text below is the former spec, kept for reference only.

---

# Spec of track T17V: purchase boxes of the Swedish VAT return

Part 17 of `docs/plan/BUILD_ORDER.md`, work groups M4 and M5 of `docs/plan/ROADMAP.md`: the VAT report of
part 18 fills the purchase boxes of the Swedish VAT return from the purchase kind of each tax code. The
design is `docs/design/part-17.md` (D16, D24, sections 4.8, 8, 9, 10); part 18's design
(`docs/design/part-18.md` D17, 4.1 "VAT boxes", 4.5) defines the report this track extends. Step ids are
`T17VS01` to `T17VS06`. No migration, no online step. Branch `claude/final-build-t17v`. Needs: T17I
(`tenant.purchasing_tax_codes` and the purchase kinds) and T18V (the VAT report, which brings T18L and
T18P).

Words: a *purchase kind* marks a tax code as self-assessed (`eu_goods`, `eu_services`, `non_eu_services`,
`domestic_reverse_goods`, `domestic_reverse_services`, `import`); a *VAT figure* is a sum of ledger lines by
tax code and VAT role (`sales_base`, `sales_tax`, `purchase_base`, `purchase_tax`); a *box* is a numbered
field of Skatteverket's VAT return (form SKV 4700).

## Where the track starts

- From T18P: `packages/ledger/src/vat.ts` with `VatFigure` and `swedishVatBoxes` (sales boxes, `48` from every
  `purchase_tax`, `49`), `wholeUnits`.
- From T18V: `packages/server/src/ledger/vat.ts` (`vatReport`: figures by tax code and role through the
  records engine, `taxCodesAt` for category and rate class), the procedure `ledger.vat.report`, the block
  `ledger.vatReport`.
- From T17I: `tenant.purchasing_tax_codes` (`tax_code_id`, `purchase_kind`), the type `PurchaseKind` of
  `@erp/purchasing` (copied as a string union into `@erp/ledger`, which imports nothing).
- From T17L, if merged: purchase lines with tax codes and their `vat_role`s; otherwise the tests write ledger
  lines with roles directly.
- The planner compares every name above with the merged code; where one differs, the merged name is used and
  the behaviour of the design stays.

## Requirements

- **Q17.73 Boxes.** `VatFigure.purchaseKind` and `swedishVatBoxes` exactly as design D24: bases of the six
  kinds to boxes 20, 21, 22, 23, 24, 50 (debit-positive); self-assessed output VAT to 30, 31, 32 (first five
  kinds, by rate class) and 60, 61, 62 (`import`), credit-positive, and no longer to 10 to 12; `48`
  unchanged; `49` = `10 + 11 + 12 + 30 + 31 + 32 + 60 + 61 + 62 − 48`; whole units as before. Box numbers
  checked against Skatteverket's form SKV 4700 when it can be reached; otherwise kept and the line of design
  section 8 added.
- **Q17.74 The report reads kinds.** `vatReport` reads `tenant.purchasing_tax_codes` through `getTenantDb` and
  passes each code's kind into its figures; rows of `ledger.vat.report` gain `purchaseKind`, with catalog keys `ledger:vat.kind.<kind>` (showing it in the block is deferred to UI_DEFERRED.md, owner 9 December 2026).
- **Q17.75 Proof.** `packages/ledger/test/vat-purchase.test.ts` (every box, sales and purchases mixed, credit
  notes lowering boxes) and `packages/server/test/ledger/vat-purchase.test.ts` (a period with domestic,
  EU, non-EU, domestic reverse-charge and import purchases and sales: the boxes, and `49` equal to the VAT
  accounts' movement, KP8); part 18's VAT tests unchanged and passing.
- **Q17.76 Documents.** `docs/ARCHITECTURE.md` (the purchase boxes), `docs/RUNBOOK.md` (a self-assessed code
  without a kind lands in no purchase box: set its kind in Settings, Purchasing), `docs/HUMAN_TODO.md` (the
  T17V line, only if the form could not be reached), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KP8 purchase VAT boxes | every box on fixed cases; `49` equals the VAT accounts' movement in a mixed period | `pnpm test packages/ledger/test/vat-purchase.test.ts packages/server/test/ledger/vat-purchase.test.ts` |
| K1 isolation leaks | 0 (no new procedure; the report reads one more tenant table through `getTenantDb`) | `pnpm kpi:k1 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

With `ledger.vat` on and purchasing set up: the VAT report fills boxes 20 to 24, 30 to 32, 50 and 60 to 62 of
the Swedish VAT return, and self-assessed VAT on purchases no longer appears among the sales VAT of boxes 10
to 12.

## Frozen clauses changed

None.

## Out of scope

- VAT returns of other countries; filing the return (decision 024); the EC sales list (sales only).

## Decisions taken by default

- The box of a purchase line follows its tax code's purchase kind at the time of the report (design D24);
  a kind cannot change once used (T17I).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T17VS02 (part) | The VAT report block shows each row's purchase kind (`ledger:vat.kind.<kind>`) | `ledger.vat.report` |

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T17VS01 | Boxes | build | `VatFigure.purchaseKind`, the purchase boxes in `swedishVatBoxes`, `vat-purchase.test.ts` in `packages/ledger`; the check against SKV 4700 when reachable. Proven by `pnpm test packages/ledger` | opus, high | opus, high | Q17.73 |
| T17VS02 | Report reads kinds | build | `vatReport` and the procedure's rows with kinds, catalog keys; tests. Proven by `pnpm test packages/server/test/ledger` | opus, medium | opus, high | Q17.74 |
| T17VS03 | Mixed period | test | `packages/server/test/ledger/vat-purchase.test.ts` (KP8). Proven by the test | opus, high | opus, high | Q17.75 |
| T17VS04 | Integration and harden | integrate | The VAT report of a period with sales and every kind of purchase through the API (with T17L merged, from posted supplier invoices); repairs. Proven by `pnpm verify`, `pnpm kpi:k1 --gate` | opus, medium | opus, medium | all |
| T17VS05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k6 --strict`; KP8 in the report | sonnet, medium | none | all |
| T17VS06 | Documents | docs | The lines of Q17.76. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q17.76 |

Order: T17VS01, then T17VS02, then T17VS03 to T17VS06 in order.
