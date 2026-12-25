# Spec of track T17L: purchases in the general ledger

Part 17 of `docs/plan/BUILD_ORDER.md`, work groups M4 and M5 of `docs/plan/ROADMAP.md`: every posted
supplier invoice and credit note, every supplier payment and every voided payment becomes a journal entry
through part 18's automatic posting. The design is `docs/design/part-17.md` (D22, D23, sections 4.7, 5, 6,
8, 9, 10 "For part 18"); part 18's design (`docs/design/part-18.md` D11, D16 to D18, 4.1, 4.2, 4.3, 10)
defines what this track plugs into. Step ids are `T17LS01` to `T17LS09`. No migration, no online step.
Branch `claude/final-build-t17l`. Needs: T17I (posted supplier invoices, tax rows, payments and their
events) and T18A (automatic posting, which brings T18L and T18P).

Re-cut of 9 December 2026 (country packs; `docs/design/part-17.md` section "Country packs re-cut (9
December 2026)", U6): tax accounts are keyed by the entity's pack and the code text (T18A,
`tenant.ledger_tax_accounts`), filled from the pack's `chart.taxAccounts`; a purchase invoice of an entity
whose pack regime is `us_sales_tax` has no tax rows and books the supplier's sales tax in the line's cost,
so its entry has no input-VAT line; the rule needs no change for it beyond a test.

Words: an *account role* is a named purpose (`payables`, `purchases_goods`, `purchases_services`, `grni`:
goods received not invoiced, `purchase_variance`, `input_vat`, `output_vat`, `fx_gain`, `fx_loss`, `bank`,
…) that each legal entity maps to one account; *tax accounts* map a tax code to its `input`,
`reverseInput` and `reverseOutput` accounts; a *source* is a kind of document part 18's job
`ledger.autopost` turns into journal entries; a *posting rule* is a pure function from a document's
figures to entry lines; the *payable effect* is the signed change of what is owed to the supplier in base
currency, kept per posting row like part 18's receivables.

## Where the track starts

- From T17I: `rt_purchase_invoice` (`kind`, `status`, `number`, `legal_entity_id`, `invoice_date`,
  `supplier_id`, `currency`, `exchange_rate`, `credits_id`, `total_base`, `open_amount`),
  `rt_purchase_invoice_line` (`net_base`, `tax_code`, `supply`, `booking`, `grni_base`, `variance_base`,
  `product_id`), `rt_purchase_invoice_tax` (`tax_code`, `purchase_kind`, `tax_base`, `self_tax_base`),
  `tenant.purchasing_payments`; events `purchasing.invoice.posted`, `purchasing.payment.recorded`,
  `purchasing.payment.voided`; `purchasingTypes`; `purchase_invoice_line.json`, `product.json`.
- From T18P: `@erp/ledger` with `AccountMap` (`role`, `taxAccount`), `RuleResult`, `EntryLine`, `mergeLines`,
  `checkEntry`, `ACCOUNT_ROLES` holding the roles above, `src/rules/` with one file per source.
- From T18A: `defineLedgerSource`, `packages/server/src/ledger/sources/index.ts`, the job `ledger.autopost`
  with `prior` posting rows, `tenant.ledger_postings` (`document_id`, `receivable_base`), `loadAccountMap`,
  `tenant.ledger_tax_accounts`, the "Unposted documents" page, the sweep; from T18L, `createSystemEntry`,
  `reverseSystemEntry`, the `vat_role` assignment at posting (`packages/server/src/ledger/post.ts` or a
  helper of `@erp/ledger`), `ledger_entry.json` with its `kind` choice, the `ledger_account` type.
- The planner compares every name above with the merged code; where one differs, the merged name is used
  and the behaviour of the design stays.

## Requirements

- **Q17.66 The purchase rule.** `packages/ledger/src/rules/purchase.ts` with `PurchasePostingInput` and
  `purchaseEntry` (design 4.7), exported from the package's index: payables credited with `totalBase` and the
  supplier as partner; `expense` lines to the line's account or `purchases_goods`/`purchases_services`;
  `grni` lines to `grni` and `purchase_variance`; charged VAT to the code's input account or `input_vat`;
  self-assessed VAT debited to `reverseInput` (or `input_vat`) and credited to `reverseOutput` (or
  `output_vat`); every base and VAT line with its tax code; a credit note swaps every side; `mergeLines`,
  `checkEntry`, `source_unbalanced`, `account_missing` with the role or tax code.
- **Q17.67 The payment rule.** `packages/ledger/src/rules/supplier-payment.ts` with `supplierPaymentEntry`
  and `payableSettlementLine` (design 4.7): payables cleared at the invoice's rate, the method's role at the
  day's rate, the difference to `fx_loss` or `fx_gain`; refunds swap sides; the settlement line empties a
  residue.
- **Q17.68 The sources.** `packages/server/src/ledger/sources/purchase-invoice.ts`, `supplier-payment.ts`,
  `supplier-payment-void.ts` and their lines in the sources index (design 4.7): system reads of the event's
  document only; `null` without purchasing types or for a document not posted; dates, document ids, payable
  effects, settlement when an invoice's open amount reaches 0, `no_rate`, `nothing_posted`; entry kinds
  `purchase_invoice`, `purchase_credit`, `supplier_payment`, `supplier_payment_void` added to the `kind`
  choice of `ledger_entry.json`; descriptions from the catalog; the sweep member when the merged interface
  has one. permissions.md §6.1 and §6.2 and `system-importers.allow.json` with the three files, with a
  record line.
- **Q17.69 Accounts per line.** The fields `account` on `purchase_invoice_line` (reference to
  `ledger_account`, kept in `extra`) and `expense_account` on `product` (design 4.7), with ids made once with
  `newId()`; the source uses the line's, else the product's, else the role.
- **Q17.70 GRNI lines are purchase bases.** The `vat_role` rule of design D23 in T18L's posting code; a test
  that a stock purchase's GRNI line gets `purchase_base` and that no line of part 18's invoice and payment
  rules changes role.
- **Q17.71 Booked once and exactly.** A repeated event books nothing more; a credit note books the exact
  opposite of the lines it credits; an unmapped role leaves a `failed` row that Retry books once mapped; a
  void reverses its payment's entry; KP7 of design section 9.
- **Q17.72 Isolation and documents.** K1 case 13 of design section 5; reviewer item 6 examined by an agent
  that did not see the work. `docs/ARCHITECTURE.md` (purchases and the ledger), `docs/RUNBOOK.md` (a
  supplier invoice on "Unposted documents": map the role or the tax account, Retry), `docs/HUMAN_TODO.md` (the
  T17L line of design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KP7 ledger and purchasing agree | after a mixed sequence: payables movement per entity = invoices − credits − cleared payments ± settlements; input VAT movement = Σ `tax_base` + Σ `self_tax_base`; every closed invoice leaves 0 on payables in base currency | `pnpm test packages/server/test/ledger/sources/purchasing.test.ts` |
| K1 isolation leaks | 0; the three sources covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (unchanged) | `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `purchasing.invoices` and part 18's automatic posting on: each posted supplier invoice, credit note and
supplier payment appears in the general ledger a few seconds later (payables against expense or goods
received not invoiced, input VAT and self-assessed VAT, exchange differences on payment), or on "Unposted
documents" with the reason, such as an account role that is not mapped. A supplier invoice line or a
product can name the expense account to book to.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` (the three source files) | T17LS03 |

With a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- Stock receipts in the ledger (T16L); the VAT return boxes (T17V); revaluing open foreign-currency payables
  at period end (part 18 leaves it to manual entries).
- New account roles (part 18 lists every one used here).

## Decisions taken by default

- Purchases are booked by part 18's job after the purchasing posting, never inside it (design D22).
- Payables are kept per supplier invoice in `ledger_postings` like receivables (D22).
- A tax code on a line on any account that is neither a VAT account nor income makes it a purchase base
  (D23).

## Step outline

Tier and effort are suggestions. T17LS03, T17LS04 and T17LS06 add files that write as the system from
events, change how part 18 classifies lines, or prove isolation; their review is by Fable at `high`, an agent
that did not see the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T17LS01 | Purchase rule | build | `rules/purchase.ts`, its export, `packages/ledger/test/rules/purchase.test.ts` (each booking, each tax case, credit notes, unmapped role and tax account, an invoice without tax rows as a US-pack entity has). Proven by `pnpm test packages/ledger` | opus, high | opus, high | Q17.66 |
| T17LS02 | Payment rule | build | `rules/supplier-payment.ts`, its export, `supplier-payment.test.ts` (gain, loss, refund, settlement). Proven by `pnpm test packages/ledger` | opus, high | opus, high | Q17.67 |
| T17LS03 | Sources | build | The three source files, index lines, the `kind` options, catalog keys, the two account fields; permissions.md §6.1/§6.2 and the allow list with a record line; `purchasing.test.ts` (load, skip, repeated events, retry after mapping, settlement, void). Proven by `pnpm test packages/server/test/ledger/sources/purchasing.test.ts`, `pnpm test:contract` | opus, high | fable, high | Q17.68, Q17.69, Q17.71 |
| T17LS04 | GRNI lines are purchase bases | build | The `vat_role` rule, its tests against part 18's rules. Proven by `pnpm test packages/server/test/ledger` | opus, high | fable, high | Q17.70 |
| T17LS05 | Agreement | test | KP7 over a mixed sequence in two currencies. Proven by `pnpm test packages/server/test/ledger/sources/purchasing.test.ts` | opus, high | opus, high | Q17.71 |
| T17LS06 | Isolation case | test | K1 case 13 with its inputs. Proven by `pnpm kpi:k1 --gate` | opus, high | fable, high | Q17.72 |
| T17LS07 | Integration and harden | integrate | An order received (with T17S and T16L merged: into stock, booked against GRNI) and invoiced with a price difference, a self-assessed EU purchase, a payment in a foreign currency, a credit note, a void, through the API with automatic posting on; the trial balance; GRNI 0 for the fully invoiced order when T17S and T16L are merged; repairs. Proven by `pnpm verify`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | all |
| T17LS08 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2 --strict`; KP7 in the report | sonnet, medium | none | all |
| T17LS09 | Documents | docs | The documents of Q17.72. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q17.72 |

Order: T17LS01 and T17LS02 first; T17LS03 after both; T17LS04 after T17LS01; T17LS05 after T17LS03 and
T17LS04; T17LS06 after T17LS03; then T17LS07 to T17LS09 in order.

## Added by the designs of parts 49 and 53

Added 24 December 2026 (chain C; `docs/DECISIONS.md`). T17I can undo a linked supplier payment whose month is
locked by a counter-payment (its Q17.96). The rule of Q17.67 would book that as a refund at the day's rate.

- **Q17.97 A counter-payment is the mirror of its payment.** The source `supplier-payment` books a row with
  `reverses_id` as the posted entry of that row with its sides swapped, with the same base amounts, on the
  counter-payment's own day; no rate is asked and no exchange difference arises. If the first row has no
  posted entry yet, the counter-payment waits for it. The payable effect is the opposite of the first one.
  Example: EUR 75,000.00 set off on 15 December at 11.50 and undone on 10 January, when the rate is 11.60:
  862,500.00 SEK both times, so nothing is left on the accounts (at the day's rate 7,500.00 SEK would stay).

It is built in T17LS02 (rule) and T17LS03 (source), with this example as a test in each, and is part of KP7 in
T17LS05. No step is added.
