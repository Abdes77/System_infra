# Design of part 17: purchasing

Part 17 of `docs/plan/BUILD_ORDER.md`, work group M4 of `docs/plan/ROADMAP.md`. Requirement ids are
`Q17.<n>`, numbered across the eight specs (T17P `Q17.1`-`Q17.9`, T17O `Q17.10`-`Q17.31`, T17I
`Q17.32`-`Q17.56`, T17S `Q17.57`-`Q17.65`, T17L `Q17.66`-`Q17.72`, T17V `Q17.73`-`Q17.76`, T17W
`Q17.77`-`Q17.80`, T17E `Q17.81`-`Q17.85`). Migrations use the numbers `1700` to `1799`; this part
has no online step. The code was read on `claude/final-build` (the MVP, T00, TCI and T01C); the
designs of parts 8, 10, 12, 14, 15 and 16 were read for what they build first, and the design of
part 18 (written at the same time, present in the tree) for what it expects of this part.

| Track | What it builds | Needs | Steps | Numbers | Spec |
| --- | --- | --- | ---: | --- | --- |
| T17P | The package `@erp/purchasing`: order-line quantities, three-way matching, the clearing of goods received not invoiced, purchase VAT (self-assessed reverse charge), stated-VAT reconciliation, reorder quantities, the purchase starter codes | none | 9 | none | `autobuild/archive/T17P/SPEC.md` |
| T17O | Purchase orders and goods receipts: suppliers, typed tables, placing, closing, cancelling, receipts and their reversal, the draft recalculation job, blocks, pages, roles | T15I, T17P | 24 | tenant `1700` to `1702` | `autobuild/specs/T17O/SPEC.md` |
| T17I | Supplier invoices and payments: posting with purchase VAT and matching against orders, credit notes, the payment block and its release, supplier payments, settings, purchase tax kinds | T17O | 26 | tenant `1710` to `1713` | `autobuild/specs/T17I/SPEC.md` |
| T17S | Purchasing and stock: receipts post stock moves, reversals take them back, warehouse checks, reorder suggestions that become draft orders | T17O, T16C | 12 | none | `autobuild/specs/T17S/SPEC.md` |
| T17L | Purchases in the general ledger: the posting rules `purchaseEntry`, `supplierPaymentEntry` and the sources `purchase_invoice`, `supplier_payment`, `supplier_payment_void` | T17I, T18A | 9 | none | `autobuild/specs/T17L/SPEC.md` |
| T17V | The purchase boxes of the Swedish VAT return (20 to 24, 30 to 32, 50, 60 to 62) | T17I, T18V | 6 | none | removed 9 December 2026 (U5, "Country packs re-cut") |
| T17W | Purchasing in workflows: the step `purchasing.post`, an order approval and a payment-block alert in the template | T17I, T08E | 6 | none | `autobuild/specs/T17W/SPEC.md` |
| T17E | Purchase orders printed and sent by e-mail from the tenant's domain | T17O, T10A, T09C | 7 | none | `autobuild/specs/T17E/SPEC.md` |

Words used below.

- A **supplier** is a record of the CRM template's type `company` (made by the MVP, extended by
  T15I) whose new field `is_supplier` is true. Parties are shared record types (decision 024).
- A **purchase order** (an order) is a document (part 15, D2) of type `purchase_order`: a draft
  until it is **placed**, after which its lines never change. In the database a placed order has
  `status = 'posted'` and a cancelled one `status = 'reversed'`; the screen calls them "Ordered" and
  "Cancelled".
- A **goods receipt** (a receipt) is a document of type `purchase_receipt` that records what
  arrived against one order. Posting it adds to the order lines' **received quantity**.
- A **supplier invoice** is a document of type `purchase_invoice` (kind `invoice` or
  `credit_note`). Posting it records what is owed to the supplier (**payables**, an amount in the
  supplier's currency and in the entity's base currency) and adds to the order lines' **invoiced
  quantity**.
- **Three-way matching** compares an invoice line with its order line and with what was received;
  **two-way matching** compares it with the order line only. A deviation beyond the tolerances does
  not refuse the invoice (the debt exists) but sets a **payment block**: no payment can be recorded
  until a person holding the action `approve` releases it.
- **Goods received not invoiced** (GRNI, the account role `grni`): a liability booked when goods
  enter stock at the order's price (part 16, T16L) and cleared when their invoice is booked. The
  difference between what was booked at receipt and what the supplier charged is a **price
  variance** (role `purchase_variance`).
- A **self-assessed** purchase (reverse charge): a supplier in another EU state, outside the EU, or a
  domestic supplier under a reverse-charge rule charges no VAT; the buyer computes the VAT itself and
  books it both as owed (output) and as deductible (input). A **purchase kind** says which case a tax
  code is: `eu_goods`, `eu_services`, `non_eu_services`, `domestic_reverse_goods`,
  `domestic_reverse_services`, `import`. A tax code without a kind is **domestic**: the supplier
  charged the VAT on the invoice.
- Quantities are decimals with at most six digits after the point (the limit of part 16, D6).
  Amounts are whole minor units. **Base currency** is the legal entity's (part 14).

## 1. What this part delivers

A tenant's admin switches purchasing on and staff apply the template upgrade that brings the types
Purchase order, Purchase order line, Goods receipt, Goods receipt line, Supplier invoice, Supplier
invoice line and Supplier invoice tax line, their pages, a "Purchasing" section and a `purchasing`
role. Companies can be marked as suppliers. Buyers write draft orders with lines; placing an order
checks it, gives it the next number of a series per legal entity and year and freezes its lines.
Goods receipts are made from an order with one click, edited and posted; each posted receipt raises
the received quantity of the order lines and is refused beyond what was ordered. An order can be
closed (what is still open is cancelled) or cancelled while nothing was received or invoiced. With
inventory on (T17S), a posted receipt also posts a stock receipt into the order's warehouse at the
order's price, and reversing the receipt takes the stock back out; the reorder levels of part 16
become suggested draft orders, grouped by supplier.

Supplier invoices are made from an order or by hand. Posting one decides the VAT of every line
(domestic VAT charged by the supplier, or self-assessed VAT for purchases from other EU states, from
outside the EU and under domestic reverse charge), reconciles it with the VAT the supplier stated,
converts the amounts into the base currency, matches every line with its order line (quantity
against received or ordered, price against the order, within tolerances per entity), clears goods
received not invoiced at the value they entered stock, takes the next number of a gap-free series,
and makes the invoice unchangeable. A mismatch blocks payment until an approver releases it. Credit
notes correct posted invoices. Supplier payments are recorded against posted invoices. With part 18,
every supplier invoice, credit note, payment and voided payment becomes a journal entry
automatically (T17L), and the Swedish VAT report fills its purchase boxes (T17V). Workflows can
place orders and post receipts and invoices, and the template ships an order approval (T17W).
Placed orders are printed and e-mailed to the supplier from the tenant's domain (T17E). Everything
visible is behind feature keys that start off; template content reaches a tenant only when staff
apply the upgrade.

Part 18's design (section 10) gives this part supplier invoices, supplier payments, purchase VAT
and the purchase boxes of the VAT return; the build order's one line ("Purchase orders and
receipts") is widened accordingly (section 11).

What stays out:

- Requests for quotation, supplier price lists, blanket orders, contracts.
- Changing a placed order (a placed order is a commitment sent to the supplier; a change is a
  closing of the remaining quantity and a new order, D5).
- Units of measure conversion (a box of 12): an order line of a stock item counts in the product's
  unit (part 16, section 10).
- Landed costs (freight, duty spread over goods) and revaluing stock to the invoice price: a price
  difference is booked to `purchase_variance` (D13).
- Payment files to the bank (ISO 20022 `pain.001`, Bankgirot) and bank reconciliation; recording a
  payment is manual, as for sales (part 15).
- Incoming e-invoices (Peppol receive, scanning, reading PDFs): a supplier invoice is typed in.
- Goods returned to the supplier as a flow of this part: a return is a stock issue with reason
  `return` in Inventory plus a supplier credit note whose lines are marked `returned` (D14).
- Import VAT paid to customs (a customs declaration is not a supplier invoice): the `import` kind
  covers the Swedish self-assessment of import VAT on the VAT return; the customs document itself is
  booked by hand.
- Purchase boxes of VAT returns other than Sweden's.

## 2. Design decisions

### Tracks

**D1. Eight tracks.** The work splits by what each piece needs.

- T17P is pure code: quantities of order lines, matching, the clearing arithmetic, purchase VAT
  determination and calculation, the starter purchase codes. No workspace import and no tenant data:
  it needs nothing and starts today. The arithmetic that must never lose a minor unit is proven alone
  with generated cases (KP1), as T16V does for stock and T15T for sales tax.
- T17O needs T15I: the `company` type with its invoicing fields, the `product` type, and through
  T15I everything below it (T15D's typed document tables, guards, system writes, numbers at posting
  and period locks; T15K's tax codes; T15T's `lineNet`; T12D's named actions; part 14; T03; T02A).
  It needs T17P for the arithmetic. It does **not** need inventory: orders and receipts work for
  services and for goods a tenant does not keep in stock. Stock is reached through four functions
  in one file that T17O creates with neutral bodies and T17S fills (D4).
- T17I needs T17O (orders and their lines to match against). It is cut from T17O because orders and
  receipts are usable alone and because T17S, T17E and T17W need only orders: they start when T17O
  merges, beside T17I.
- T17S needs T17O and T16C (stock moves, `createMoveInChange`, `postMoveInChange`, balances, reorder
  rules, warehouses). It edits only the stock file of T17O and one file of part 16 (D20).
- T17L needs T17I (posted supplier invoices and payments, their events) and T18A (part 18's automatic
  posting, which brings T18L and T18P). As part 16's T16L, keeping the ledger out of T17I means
  purchasing does not wait for the ledger, and the ledger does not wait for purchasing.
- T17V needs T17I (the purchase kinds of tax codes) and T18V (the VAT report and `swedishVatBoxes`).
  It is cut from T17L because T18V and T18A are separate tracks of part 18; joining them would make
  the ledger postings wait for the VAT report.
- T17W needs T17I (the step posts orders, receipts and invoices; the template alert is on the invoice
  type) and T08E (step runners, the template workflow format).
- T17E needs T17O, T10A (print templates, `renderDocumentPdf`) and T09C (`sendEmail` from the
  tenant's domain).

Rejected: one track of about 90 steps (T17P would wait behind T15I for nothing, invoices would hold
the stock link, and the ledger would hold everything). Rejected: orders and invoices in one track (50
steps in a row; T17S, T17E and T17W would wait for invoices they do not use). Rejected: a separate
track for receipts (they share every file of orders: the order lines' quantities, the contract, the
blocks).

Files where two tracks of this part add lines (a later track adds to what an earlier one merged):

| File | Tracks | What each adds |
| --- | --- | --- |
| `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` | T17P; T17O | the package `purchasing`; `server` and `blocks` may import it |
| `packages/config/src/features.ts` | T17O, T17I, T17S, T17W, T17E | `purchasing.orders`; `purchasing.invoices`; `purchasing.stock`; `purchasing.workflows`; `purchasing.send` |
| `packages/api-contract/src/contract/purchasing.ts`, `schemas/purchasing.ts`, `packages/server/src/procedures/purchasing.ts` | T17O creates; T17I, T17S, T17E add one import and one member each | the group `purchasing`, composed from one file per track (`purchasing-invoices.ts`, `purchasing-stock.ts`, `purchasing-send.ts`), as part 18 composes `ledger` |
| `packages/server/src/purchasing/context.ts` | T17O creates; T17I adds the invoice members | `purchasingTypes` |
| `packages/server/src/purchasing/stock-hooks.ts` | T17O creates with neutral bodies; T17S fills them; T17I only calls | D4 |
| `packages/server/src/purchasing/recalc.ts` | T17O creates (orders); T17I adds invoices | the draft job |
| `packages/db/src/schema/tenant.ts`, `packages/db/test/tenant-rows.ts`, `client-role.extras.json` | T17O, T17I | tables |
| `packages/records/src/model/typed-tables/purchasing.ts` | T17O creates; T17I adds three tables | registry |
| `packages/server/test/isolation-inputs/purchasing.ts`, `isolation/part-17.test.ts`, `packages/permissions/test/matrix/part-17.test.ts` | all but T17P and T17V | the cases of section 5 |
| `templates/crm/objects/` | T17O (`purchase_order*.json`, `purchase_receipt*.json`, `purchasing_pages.json`, fields in `company.json` and `product.json`, `roles.json`, `navigation.json`); T17I (`purchase_invoice*.json`, pages and fields); T17S (one page, one rule in `roles.json`); T17L (two fields); T17W (`purchasing_workflows.json`); T17E (`purchasing_print.json`, one field) | own files or single fields and nodes |
| `packages/blocks/src/blocks/purchasing/`, `packages/blocks/src/hooks.ts`, the runtime provider, `standard.ts`, `docs/BLOCKS.md` | T17O creates `purchasing.lines` and `purchasing.summary` and the hook member; T17I adds the invoice variant and `purchasing.payments`; T17S adds `purchasing.suggestions`; T17E adds a "Send" button | blocks and hook functions |
| `apps/client/src/views/settings/purchasing.tsx` | T17I creates | settings |
| `registerServerJobs()` | T17O, T17E | jobs |
| `docs/contracts/permissions.md` §6.1, §6.2, `system-importers.allow.json` | T17O, T17I, T17S, T17L | importers of `@erp/records/system` |
| `packages/i18n/locales/*` | all but T17P | namespace `purchasing` (keys grouped per track) |

Files shared with tracks of other parts, where a merge keeps both sides:
`packages/records/src/model/typed-tables.ts` (T15D, T16C, T18L), `templates/crm/objects/company.json`,
`product.json`, `roles.json`, `navigation.json` (T15I, T16C, T18L, T18A), `packages/ledger/src/rules/`
and `src/index.ts` (T18P, T16L), `packages/ledger/src/vat.ts` (T18P), `packages/server/src/ledger/vat.ts`
(T18V), `packages/server/src/ledger/sources/index.ts` (T18A, T16L), `packages/server/src/ledger/post.ts`
(T18L; T17L changes one rule, D17), `packages/server/src/inventory/reverse.ts` (T16C; T17S splits out one
function, D20), `templates/crm/objects/ledger_entry.json` (T18L, T16L: the `kind` options),
`docs/contracts/*.md` (record lines).

### Documents and data shape

**D2. Orders, receipts and supplier invoices are documents in typed tables.** For the reasons of
part 15 (D2) and part 16 (D2): lists, forms, filters, totals, role and field rules, hidden prices,
history, attachments (a scanned supplier invoice is an `attachment` field), print templates,
workflows, CSV export and the AI chat work on them unchanged, and the database guards posted rows.
Seven typed tables: `rt_purchase_order` and `rt_purchase_order_line` (T17O), `rt_purchase_receipt`
and `rt_purchase_receipt_line` (T17O), `rt_purchase_invoice`, `rt_purchase_invoice_line` and
`rt_purchase_invoice_tax` (T17I). Supplier payments are a plain table of dated money as part 15's
payments (`tenant.purchasing_payments`, with `period_guard`). Rejected: orders in the shared
`records` table (an order's lines must freeze when placed, and the quantities received and invoiced
are counters that concurrent postings update under a lock).

**D3. Suppliers are companies with a flag.** Decision 024 puts parties in the CRM as shared types
other modules reuse. `company.json` gains `is_supplier` (boolean), `supplier_currency` (text),
`supplier_terms_days` (number), `supplier_tax_code` (text), `supplier_payment_account` (text) and,
with T17E, `order_email` (email). A company may be customer and supplier at once. Rejected: a
`supplier` record type (a company that both buys and sells would exist twice, and the CRM's contacts
and notes would not reach it).

**D4. Purchasing works without inventory; four hooks reach stock.** T17O creates
`packages/server/src/purchasing/stock-hooks.ts` with `checkOrderStock`, `receiptStock`,
`reverseReceiptStock` and `stockItems` (section 4.3), whose bodies do nothing (no check, no move, an
empty set). Order placing, receipt posting, receipt reversal and invoice posting call them inside
their change. T17S replaces the bodies. So a tenant without inventory, or before T17S merges, uses
orders, receipts and invoices for services and for goods booked straight to expense, and T17O does
not wait for T16C's 25 steps. Rejected: purchasing needing inventory (part 16 itself says part 17
computes incoming quantities from its own tables; services are bought too); an event from the
receipt that a job turns into a stock move (stock and the order's received quantity could disagree
between the two transactions, and part 16 offers an in-change posting for exactly this, its section
10).

**D5. A placed order never changes; its lines carry operational counters.** A placed order is a
commitment sent to the supplier, and its lines are what receipts and invoices are matched against.
So `document_guard` freezes the header and the lines, except operational columns: on the header
`receipt_state`, `invoice_state`, `closed_at`, `sent_at`; on each line `received_quantity`,
`invoiced_quantity`, `cancelled_quantity`, `open_quantity`, `received_value_base`,
`grni_cleared_base`. A changed need is met by closing the remaining quantity (`purchasing.orders.close`,
optionally for chosen lines) and placing a new order. Cancelling (`status` to `reversed`) is allowed
while nothing was received or invoiced. Rejected: editable placed orders with revisions (a revision
table, and every receipt and invoice would match against a moving target); quantities in a separate
progress table (a second record type to show beside each line, and the lines list could not filter
"open").

**D6. A line guard with operational columns.** T15D's `tenant_fn.document_line_guard` refuses every
change to a line whose document is not a draft; it has no operational columns, because invoice and
stock lines need none. Order lines do (D5). Migration `1700` adds a new trigger function
`tenant_fn.document_line_guard_op(parent table, parent column, system columns, operational
columns)`: the same rules as T15D's, plus one: while the parent is `posted`, an `UPDATE` that changes
only listed operational columns and the bookkeeping columns (`version`, `updated_at`, `updated_by`),
with `erp.document_write` on, is allowed. A line of a `reversed` parent never changes. T15D's function
is not touched, so every guard it already proves stays as proven. The registry already has
`operational` per column (part 15, 4.4); records.md §6.10 gains one sentence (section 6). Rejected:
replacing T15D's function with a four-argument version (a part-17 migration rewriting part 15's
guard, under every invoice and stock table).

**D7. One receipt covers one order.** A receipt names its order; its lines name order lines of that
order. A delivery that covers two orders is two receipts. This keeps one lock (the order) per receipt
and lets a receipt be made from an order with one click. Rejected: lines pointing at any order
(locks on many orders per receipt, and the "receive this order" screen would need a picker of
orders).

**D8. Numbers and period areas.** Three gap-free series per legal entity and fiscal year, taken at
posting (`autoNumber.at: 'post'`, part 15 D8): `PO-{FY}-{seq:6}` (orders), `GR-{FY}-{seq:6}`
(receipts), `PI-{FY}-{seq:6}` (supplier invoices and credit notes, one series as part 15 D6). The
supplier's own number is a separate required field (`supplier_invoice_number`). Period areas: `purchases`
for receipts, supplier invoices and supplier payments (part 15 reserved it); orders use the area
`purchase_orders`, which no one locks except through `all`, so locking the purchase books of March
never stops a buyer from placing an order dated in March. Rejected: orders in `purchases` (closing the
books would block ordering); orders without a period check (`document_guard` always checks one).

**D9. Who may do what: named actions.** On `purchase_order`: `post` (place, close, cancel, send). On
`purchase_receipt`: `post` (post, reverse). On `purchase_invoice`: `post` (post, credit), `pay`
(record and void payments), `approve` (release a payment block). Checked with
`store.allows(type, action, id)` against the stored document (T12D). The template's roles: `admin`
everything; a new role `purchasing` (buyers) creates and places orders, creates and posts receipts,
reads and drafts supplier invoices, reads suppliers and products; `finance` (T15I's) everything on
supplier invoices with `post`, `pay`, `approve`, reads orders and receipts; `warehouse` (T16C's) gets
read of orders and create and `post` of receipts for its units (T17S, with the condition
`warehouse in [user.orgUnitsBelow]`); `viewer` reads. Prices and amounts carry the field tag
`financial` (part 12, 2.12), which the `warehouse` role hides. Rejected: the `update` right for
placing (a person who drafts would commit the company).

### Matching and receipts

**D10. Receipts never exceed what is ordered.** Posting a receipt refuses a line whose received
quantity would pass the line's ordered quantity minus its cancelled quantity (`over_receipt`, with
`available`). Over-deliveries are a new order line. Reversing a receipt (the whole receipt; its
`status` becomes `reversed`, no new document) is refused when it would leave an order line with less
received than invoiced (`already_invoiced`). Rejected: a tolerance on receipts (stock above the
order with no price to value it).

**D11. Matching sets a payment block; it refuses only what cannot be valued.** Per legal entity,
`tenant.purchasing_settings` holds `match_policy` (`three_way`, default, or `two_way`), a quantity
and a price tolerance in percent (default 0) and `require_order` (default false). For an invoice line
linked to an order line: the invoiced quantity after the line is compared with the received quantity
(three-way) or the ordered minus cancelled quantity (two-way), and the line's net unit price with the
order line's; a deviation beyond the tolerance marks the line (`match_issue` `quantity` or `price`),
the invoice's `match_state` becomes `variance` and `payment_block` true. An invoice without any order
link is `unmatched` (refused `order_required` when the setting says so); otherwise `matched`. A
supplier's invoice is a legal debt whether or not it matches: refusing to record it would hide a
liability. The block stops payments only (`payment_blocked`), and `purchasing.invoices.release` (action
`approve`) lifts it, audited. One refusal stays: a line of a **stock line** (an order line whose
goods entered stock, `received_value_base` not null) cannot be invoiced beyond its received
quantity (`not_received`, with `available`), under either policy, because the value to clear from
GRNI exists only for what was received. Rejected: refusing every mismatch (a real invoice could not be
recorded); no block (matching would be decoration).

**D12. GRNI is cleared at the received value, by a cumulative average.** Each order line keeps
`received_value_base` (the sum of the stock values of its receipts, base currency, T17S) and
`grni_cleared_base` (what invoices cleared so far). An invoice line of `q` on a stock line clears
`grni = cleared_after − cleared_before`, where `cleared_after` is the whole `received_value_base`
when the invoiced quantity after the line equals the received quantity, and otherwise
`roundDiv(invoiced_after × received_value_base, received_quantity)` (half away from zero). The line's
`variance_base` is its `net_base − grni`. So when a line is fully received and fully invoiced, GRNI
for it is exactly zero, with no rounding dust, whatever the order of receipts and invoices. A later
receipt at another rate moves the average, so one invoice line may clear less than the one before
(even a negative amount): the account is right at every moment (GRNI equals the uninvoiced quantity
at the average received value). A credit note line linked to an order line (copied from the invoice
line it credits) runs the same formula with a negative quantity. Rejected: clearing at the invoice's
price (price differences would stay on GRNI forever); clearing per receipt (an invoice line would
need to name receipts).

**D13. Price differences go to a variance account; stock is not revalued.** Part 16 values stock at
moving average when it arrives, at the order's net unit price (T17S). When the supplier charges
another price, the difference is `variance_base`, booked to `purchase_variance` (T17L). Revaluing the
stock would need a revaluation entry for goods that may already have left. Rejected: revaluing (part
16 keeps no cost layers; part 16 D5 rejected revaluing by hand too).

**D14. Credit notes: linked lines undo matching, unlinked lines are amounts.** `purchasing.invoices.credit`
copies the invoice's lines into a draft credit note, keeping each line's order link and setting
`credited_line_id`. Posting a credit note lowers the order lines' invoiced quantity and runs D12's
formula for linked stock lines. A line without an order link is a price correction or a return: it
books to `grni` when `returned` is true (the person posted the goods out as a stock issue with reason
`return`, which part 16's T16L books against `grni`), otherwise as an invoice line would (expense, or
GRNI for a stock item, D15). Credit total at most the invoice's total minus what was credited
(`credit_exceeds`); a fully credited invoice becomes `reversed`, as part 15 does. Rejected: a return
flow in purchasing (a return receipt that issues stock and lowers received quantities: a second
receipt kind with its own reversal rules, for a case a stock issue and a credit note already cover).

**D15. How each invoice line is booked is decided at posting and stored.** Each posted line has
`booking` (`expense` or `grni`) with `grni_base` and `variance_base`, so the ledger rule (T17L) needs
no knowledge of orders or stock. A linked stock line books `grni` by D12. An unlinked line of a stock
item (`stockItems`, D4; empty without T17S) books `grni` for its whole net: its goods came in through
a stock receipt with reason `purchase` typed in Inventory, which credited GRNI. A line marked
`returned` books `grni`. Everything else books `expense`. Rejected: computing the booking in the
ledger source (it would read orders and stock, which part 18 should not know).

### Tax

**D16. Purchase VAT: the supplier's VAT or self-assessed VAT, by a kind per tax code.** Tax codes are
part 15's (`tenant.tax_codes`, T15K). A code that applies to purchases is either domestic (the
supplier charged VAT at its rate: Swedish `S25` with `applies_to` `both`) or self-assessed: the code
has category `AE`, rate 0 and `exemption_code` `VATEX-EU-AE` (T15K's rules allow nothing else for
`AE`), and a row in the new `tenant.purchasing_tax_codes` gives its **purchase kind**. Self-assessed
VAT is `taxable × the rate of the entity's own country's live code of category S and the same
rate class` at the tax point, so a rate change of `S25` applies to reverse charge at once. Per line,
in order (`determinePurchaseTax`, 4.1): (1) a chosen code whose category is not `S` (exempt, zero,
already self-assessed) is kept; (2) a supplier in the entity's own country keeps the chosen code
(domestic reverse charge, such as construction services, is chosen explicitly with a
`domestic_reverse_*` code); (3) a supplier in another EU state: goods take the `eu_goods` code of the
chosen code's rate class, services the `eu_services` code; (4) a supplier outside the EU: services take
`non_eu_services`, goods `import`. The chosen code is the line's, else the product's
`purchase_tax_code`, else the supplier's `supplier_tax_code` (`tax_code_required`). No VIES check: the
buyer self-assesses from the supplier's invoice and is not the one who must prove the supplier's
status. The kind lives in a table of this part rather than a column of `tax_codes`, so T15K's files,
contract and settings page stay as they are. Rejected: a column on `tax_codes` (part 15's procedures
and page would have to carry it); a rate on `AE` codes (T15K refuses it, and two rates would drift);
reusing `determineTax` with the roles swapped (its reverse-charge rule assumes the seller's view and
cannot tell boxes 20 to 24 apart).

**D17. VAT is computed per tax code, then reconciled with what the supplier stated.** Lines are summed
per tax code (two self-assessed codes of the same category and rate must stay apart: they go to
different boxes). Charged VAT per code is `taxable × rate`, rounded half away from zero, as EN 16931
rounds per category and rate (part 15 D14). A supplier may have rounded per line; the invoice's
optional `stated_tax_total` (the VAT printed on the supplier's invoice) is accepted when it differs
from the computed total by at most one minor unit per line, and the difference is put on the code
with the largest charged VAT; a larger difference is refused (`tax_mismatch` with the difference).
The booked VAT is then what the supplier charged, which is what may be deducted. Base amounts use the
invoice's rate (`rateSourceFor(...).rateOn` at `invoice_date`, else a rate the poster types, else
`no_rate`), per tax row, and the lines' base nets of one row are adjusted on the largest line so they
add up to the row (part 15 D14), so part 18 books balanced entries. Rejected: taking the stated VAT
without a check (a typing error would be deducted); per-line VAT (differs from the per-category rule
of the rest of the platform).

**D18. The supplier's details are copied at posting through the poster's store.** As part 15 D16:
`supplier_name`, `supplier_vat_number`, `supplier_country` are user fields of the invoice; empty ones
are filled at posting from the supplier read with the poster's own store, and posting refuses when the
country stays empty (`supplier_country_required`), because the VAT rules need it. The supplier's
`supplier_payment_account` fills an empty `supplier_payment_account` the same way, and
`supplier_terms_days` (else the entity's `payment_terms_days`) an empty `due_date`.

### Stock, ledger, workflows, sending

**D19. A receipt and its stock move are one change.** T17S's `receiptStock` creates and posts a part-16
stock move of kind `receipt`, reason `purchase`, source the receipt (`source_type_id`, `source_id`;
each line `source_line_id`), reference the receipt's number, into the receipt's warehouse, dated the
receipt date, through `createMoveInChange` and `postMoveInChange` inside the receipt's posting change
(part 16, section 10). Each stock line's unit cost is the order line's net unit price
(`unit_price × (1 − discount/100)`, rounded half away from zero to minor units) in the order's
currency, converted at the receipt date's rate (or the typed one). The value each receipt line put in
stock (the stock move line's `value`) is written to the receipt line's `stock_value` and added to the
order line's `received_value_base`. A stock refusal (a locked `inventory` period, an unknown
warehouse) refuses the receipt: the books and the order never disagree. Lines of services or of
products that are not stock items, and every line when `inventory.core` is off or inventory is not
installed, move no stock. Rejected: a job after the receipt (D4).

**D20. Reversing a receipt reverses its stock move in the same change.** Part 16 exports
`reverseStockMove` with its own change only. T17S splits it: `reverseMoveInChange(c, { id, date? })`
in `packages/server/src/inventory/reverse.ts` holds the body, and `reverseStockMove` becomes
`claimCommand`, the new function, `completeCommand`, behaving exactly as before (part 16's tests
stay unchanged and must pass). A receipt reversal refused by stock (`insufficient_stock` in a
warehouse that does not allow negative stock) refuses the receipt reversal.

**D21. Reorder suggestions are computed, then become drafts.** `purchasing.suggestions.list` reads,
through the caller's store, balances with `below_minimum` (part 16 D16), the live reorder rules of
those pairs and the open quantity of placed order lines per product and warehouse
(`open_quantity`), and proposes `max(minimum − on hand − on order, reorder quantity)` when the
minimum is not covered (`suggestQuantity`). The supplier is the product's `default_supplier`.
`purchasing.suggestions.createOrders` turns chosen rows into draft orders, one per supplier, legal
entity and warehouse, priced at the product's `purchase_price` (in the supplier's currency when it is
the price's currency, else the line is refused `price_currency`). Nothing is ordered without a person
placing it. Rejected: a job that places orders (an order is a commitment).

**D22. Ledger postings through part 18's automatic posting (T17L).** Part 18 (D16) posts documents of
other modules with a job after their event, one source file per module. Three sources: `purchase_invoice`
(topic `purchasing.invoice.posted`, both kinds; entry kinds `purchase_invoice` and `purchase_credit`),
`supplier_payment` (`purchasing.payment.recorded`; kind `supplier_payment`) and
`supplier_payment_void` (`purchasing.payment.voided`; kind `supplier_payment_void`). Rules in
`@erp/ledger`: `purchaseEntry` (`rules/purchase.ts`) and `supplierPaymentEntry`,
`payableSettlementLine` (`rules/supplier-payment.ts`). Payables are kept like part 18's receivables:
each posting row has `document_id` (the supplier invoice) and, in the column part 18 named
`receivable_base`, the signed effect on what is owed to the supplier (D18 of part 18: "part 17 keeps
payables the same way"); the posting that brings an invoice's open amount to zero adds a line that
empties the payable's rounding or exchange residue against `fx_gain` or `fx_loss`.

**D23. A tax code on a GRNI line makes it a purchase base (T17L).** Part 18 (D17) sets `vat_role`
`purchase_base` for lines with a tax code on expense or asset accounts. A stock purchase's base is
booked to `grni`, a liability, so its base (box 20 for goods from another EU state) would be missed.
T17L widens the rule in T18L's posting code: a line with a tax code on an account whose report line is
not `bs.vat.*` and whose kind is not `income` gets `purchase_base`. Sales rules put no tax code on
receivables, so no sales line changes role; T17L's test proves it against part 18's invoice rule.
Rejected: booking stock purchases to an expense account and moving them (two entries per invoice).

**D24. Purchase VAT boxes from the kind (T17V).** `VatFigure` (T18P) gains `purchaseKind?:
PurchaseKind | null`; T18V's report fills it from `tenant.purchasing_tax_codes`. In
`swedishVatBoxes`: bases (`purchase_base`, debit-positive) of `eu_goods` go to box 20, `eu_services`
21, `non_eu_services` 22, `domestic_reverse_goods` 23, `domestic_reverse_services` 24, `import` 50;
self-assessed output VAT (`sales_tax` lines whose code has a kind, credit-positive) goes to 30, 31, 32
by rate class `standard`, `reduced`, `reduced2` for the first five kinds and to 60, 61, 62 for
`import`, and no longer to 10 to 12; `48` keeps every `purchase_tax`; `49` adds 30 to 32 and 60 to 62.
The box numbers are written from memory of Skatteverket's form SKV 4700; the builder checks them when
the form can be reached, else keeps them and adds the line of section 8.

**D25. The workflow step posts as the run's principal (T17W).** As part 15's `invoicing.post` and part
16's `inventory.post`: `purchasing.post` takes the trigger's record or a variable and, by the record's
type, places an order, posts a receipt or posts a supplier invoice with the run principal's store and
the step run's command id.

**D26. A placed order is sent from a job (T17E).** `purchasing.orders.send` records the request and
queues the job `purchasing.order.send` (queue `pdf`): it renders the order with T10A's
`renderDocumentPdf` as the person who asked (`strict: true`: a field they may not see is never
printed), and sends it with T09C's `sendEmail` from the tenant's domain to the supplier's
`order_email` (else its `billing_email`, else the address the person typed), kind `purchase_order`;
the order's `sent_at` is written after the provider accepted it. The PDF is not stored: an order is not
a legal document (part 15 D10 stores only those). Rejected: rendering in the request (the renderer runs
outside any transaction and can take seconds, part 10).

Where today's plan documents differ: `docs/plan/DATA_MODEL.md` has no purchasing tables; they are those
of section 3. The roadmap gives M4 "M3, F5" as needs; the core needs L2 and M2's types (T15I), M3 only
for the stock link and F5 only for workflows (section 11). The audit's M4 row ("None beyond L2") lists
no frozen clause; section 6 has them.

## 3. Data

All migrations are additive. Tenant tables start their primary key with `tenant_id`, call `select
tenant_fn.protect('tenant.<name>')` in the creating migration, have no foreign key, get a Drizzle
description in `packages/db/src/schema/tenant.ts`, a row factory in `packages/db/test/tenant-rows.ts`
and their grant line in `packages/db/test/client-role.extras.json`. Typed tables follow part 15 section
10: the ten system columns of records.md §1.1 in the same order, `extra jsonb not null default '{}'`
last, the two indexes of records.md §1.3, the checks `version >= 1` and `extra` object, a money pair
check per money column (`<c>` and `<c>_currency` both null or both set, the currency `^[A-Z]{3}$`),
`revoke delete … from erp_client, erp_admin`. Quantities are `numeric(15,6)`; percentages
`numeric(7,4)` with a check between 0 and 100. "Sys" marks a system column, "op" an operational one
(also system). Units are T15I's codes (`C62`, `HUR`, `DAY`, `MON`, `KGM`, `MTR`, `LTR`, `KWH`).

### 3.1 T17O

**`1700_purchasing_line_guard.sql`**: `tenant_fn.document_line_guard_op()` (schema `tenant_fn`,
`language plpgsql`, `set search_path = pg_catalog, tenant`, not `security definer`; trigger, `before
insert or update or delete`, for each row). Arguments: parent table, parent column, system columns
(comma list), operational columns (comma list). Rules, with T15D's error codes: it reads the parent
row(s) (old and new parent id) with `for share` under row security; a missing parent
`DOCUMENT_PARENT`; DELETE by `erp_client` or `erp_admin` `DOCUMENT_DELETE`; INSERT: parent `draft`
(`DOCUMENT_POSTED`), system columns at their defaults unless `erp.document_write` is `on`
(`DOCUMENT_SYSTEM_COLUMN`); UPDATE: parent `draft`: a changed system column needs the setting;
parent `posted`: the row as JSON minus the operational and bookkeeping columns (`version`,
`updated_at`, `updated_by`) must be unchanged (`DOCUMENT_POSTED`) and an operational change needs the
setting (`DOCUMENT_SYSTEM_COLUMN`); parent `reversed`: no change (`DOCUMENT_POSTED`). The parent
column itself never changes after insert (`DOCUMENT_PARENT`).

**`1701_purchasing_orders.sql`**: two typed tables.

`tenant.rt_purchase_order` (document table; trigger `tenant_fn.document_guard('purchase_orders',
'order_date', 'legal_entity_id', <sys>, <op>)`):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `status` | `text not null default 'draft'`, check in `('draft','posted','reversed')` | `status`, choice (labels Draft, Ordered, Cancelled) | op |
| `number` | `text` | `number`, text, `autoNumber` at post | sys |
| `legal_entity_id` | `uuid` | `legal_entity`, legalEntity, required | |
| `supplier_id` | `uuid` | `supplier`, reference to `company`, required, indexed | |
| `order_date` | `date` | `order_date`, date, default `TODAY()` | |
| `expected_date` | `date` | `expected_date`, date | |
| `warehouse_id` | `uuid` | `deliver_to`, orgUnit | |
| `currency` | `text`, check `^[A-Z]{3}$` | `currency`, text | |
| `supplier_reference` | `text` | `supplier_reference`, text | |
| `note` | `text` | `note`, longText | |
| `net_total` | `bigint` + `net_total_currency text` | `net_total`, money | sys |
| `receipt_state` | `text`, check in `('none','partial','full')` | `receipt_state`, choice | op |
| `invoice_state` | `text`, check in `('none','partial','full')` | `invoice_state`, choice | op |
| `closed_at` | `timestamptz` | `closed_at`, dateTime | op |
| `sent_at` | `timestamptz` | `sent_at`, dateTime (T17E writes it) | op |
| `posted_at` | `timestamptz` | `posted_at`, dateTime | sys |
| `posted_by` | `uuid` | `posted_by`, user | sys |

Indexes: unique `rt_purchase_order_number_key on (tenant_id, legal_entity_id, number) where number is
not null`; `rt_purchase_order_supplier_idx on (tenant_id, supplier_id, order_date) where deleted_at is
null`; `rt_purchase_order_open_idx on (tenant_id, legal_entity_id, expected_date) where status =
'posted' and closed_at is null and deleted_at is null`.

`tenant.rt_purchase_order_line` (line table; trigger `tenant_fn.document_line_guard_op(
'rt_purchase_order', 'order_id', <sys>, <op>)`):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `order_id` | `uuid` | `order`, reference to `purchase_order`, required, indexed | |
| `position` | `numeric` | `position`, number | |
| `product_id` | `uuid` | `product`, reference to `product`, indexed | |
| `description` | `text` | `description`, text, required | |
| `quantity` | `numeric(15,6)`, check `> 0` | `quantity`, number, required | |
| `unit` | `text` | `unit`, choice (the units) | |
| `unit_price` | `bigint` + `unit_price_currency text` | `unit_price`, money, required, tag `financial` | |
| `discount_percent` | `numeric(7,4)` | `discount_percent`, number | |
| `supply` | `text not null default 'goods'`, check in `('goods','services')` | `supply`, choice | |
| `expected_date` | `date` | `expected_date`, date | |
| `net_amount` | `bigint` + `net_amount_currency text` | `net_amount`, money, tag `financial` | sys |
| `warehouse_id` | `uuid` | `warehouse`, orgUnit (the header's, copied at placing) | sys |
| `received_quantity` | `numeric(15,6) not null default 0` | `received_quantity`, number | op |
| `invoiced_quantity` | `numeric(15,6) not null default 0` | `invoiced_quantity`, number | op |
| `cancelled_quantity` | `numeric(15,6) not null default 0` | `cancelled_quantity`, number | op |
| `open_quantity` | `numeric(15,6)` | `open_quantity`, number (null in a draft) | op |
| `received_value_base` | `bigint` + `received_value_base_currency text` | `received_value_base`, money, tag `financial` | op |
| `grni_cleared_base` | `bigint` + `grni_cleared_base_currency text` | `grni_cleared_base`, money, tag `financial` | op |

Indexes: `rt_purchase_order_line_parent_idx on (tenant_id, order_id) where deleted_at is null`;
`rt_purchase_order_line_open_idx on (tenant_id, product_id, warehouse_id) where open_quantity > 0 and
deleted_at is null`.

**`1702_purchasing_receipts.sql`**: two typed tables.

`tenant.rt_purchase_receipt` (document table; trigger `tenant_fn.document_guard('purchases',
'receipt_date', 'legal_entity_id', <sys>, <op>)`):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `status` | as the order | `status`, choice (Draft, Posted, Reversed) | op |
| `number` | `text` | `number`, text, `autoNumber` `GR-{FY}-{seq:6}` at post | sys |
| `legal_entity_id` | `uuid` | `legal_entity`, legalEntity (the order's, written at posting) | sys |
| `order_id` | `uuid` | `order`, reference to `purchase_order`, required, indexed | |
| `supplier_id` | `uuid` | `supplier`, reference to `company` (the order's) | sys |
| `receipt_date` | `date` | `receipt_date`, date, default `TODAY()` | |
| `warehouse_id` | `uuid` | `warehouse`, orgUnit | |
| `delivery_note` | `text` | `delivery_note`, text (the supplier's delivery note number) | |
| `note` | `text` | `note`, longText | |
| `stock_move_id` | `text` | `stock_move`, text (the id of the stock move, T17S) | sys |
| `reversed_at` | `timestamptz` | `reversed_at`, dateTime | op |
| `reversed_by` | `uuid` | `reversed_by`, user | op |
| `posted_at`, `posted_by` | as the order | | sys |

Indexes: unique `rt_purchase_receipt_number_key on (tenant_id, legal_entity_id, number) where number is
not null`; `rt_purchase_receipt_order_idx on (tenant_id, order_id) where deleted_at is null`.

`tenant.rt_purchase_receipt_line` (line table; trigger `tenant_fn.document_line_guard(
'rt_purchase_receipt', 'receipt_id', <sys>)`, T15D's):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `receipt_id` | `uuid` | `receipt`, reference to `purchase_receipt`, required, indexed | |
| `position` | `numeric` | `position`, number | |
| `order_line_id` | `uuid` | `order_line`, reference to `purchase_order_line`, required, indexed | |
| `quantity` | `numeric(15,6)`, check `> 0` | `quantity`, number, required | |
| `note` | `text` | `note`, text | |
| `product_id` | `uuid` | `product`, reference to `product` (the order line's) | sys |
| `description` | `text` | `description`, text (the order line's) | sys |
| `unit` | `text` | `unit`, choice (the order line's) | sys |
| `stock_value` | `bigint` + `stock_value_currency text` | `stock_value`, money (base; T17S), tag `financial` | sys |

Index `rt_purchase_receipt_line_parent_idx on (tenant_id, receipt_id) where deleted_at is null`.

Registry `packages/records/src/model/typed-tables/purchasing.ts` (and one line in `typed-tables.ts`), all
`mapAll: true`: `rt_purchase_order` as a document table (`document: { area: 'purchase_orders',
dateColumn: 'order_date', entityColumn: 'legal_entity_id' }`), `rt_purchase_order_line` with `parent: {
table: 'rt_purchase_order', column: 'order_id' }` and its operational columns, `rt_purchase_receipt`
(`area: 'purchases'`, `receipt_date`), `rt_purchase_receipt_line` with its parent. A test compares each
trigger's column arguments with the registry (as T15D's and T16C's tests do).

### 3.2 T17I

**`1710_purchasing_invoices.sql`**: three typed tables.

`tenant.rt_purchase_invoice` (document table; trigger `tenant_fn.document_guard('purchases',
'invoice_date', 'legal_entity_id', <sys>, <op>)`):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `kind` | `text not null default 'invoice'`, check in `('invoice','credit_note')` | `kind`, choice | sys |
| `status` | as the order | `status`, choice (Draft, Posted, Reversed) | op |
| `number` | `text` | `number`, text, `autoNumber` `PI-{FY}-{seq:6}` at post | sys |
| `legal_entity_id` | `uuid` | `legal_entity`, legalEntity, required | |
| `supplier_id` | `uuid` | `supplier`, reference to `company`, required, indexed | |
| `order_id` | `uuid` | `order`, reference to `purchase_order`, indexed | |
| `credits_id` | `uuid` | `credits`, reference to `purchase_invoice`, indexed | sys |
| `supplier_invoice_number` | `text` | `supplier_invoice_number`, text, required | |
| `invoice_date`, `due_date` | `date` | date (`invoice_date` default `TODAY()`) | |
| `currency` | `text`, check `^[A-Z]{3}$` | `currency`, text | |
| `payment_reference` | `text` | `payment_reference`, text (the OCR or reference to pay with) | |
| `supplier_payment_account` | `text` | `supplier_payment_account`, text | |
| `stated_tax_total` | `bigint` + currency | `stated_tax_total`, money, tag `financial` | |
| `supplier_name`, `supplier_vat_number`, `supplier_country` | `text` | text | |
| `note` | `text` | `note`, longText | |
| `exchange_rate` | `numeric(24,12)` | `exchange_rate`, number | sys |
| `net_total`, `tax_total`, `total`, `net_total_base`, `tax_total_base`, `total_base`, `self_tax_total_base` | `bigint` + `_currency text` | money, tag `financial` | sys |
| `match_state` | `text`, check in `('matched','variance','unmatched')` | `match_state`, choice | sys |
| `payment_block` | `boolean not null default false` | `payment_block`, boolean | op |
| `released_at` | `timestamptz` | `released_at`, dateTime | op |
| `released_by` | `uuid` | `released_by`, user | op |
| `paid_amount`, `credited_amount`, `open_amount` | `bigint` + `_currency text` | money, tag `financial` | op |
| `payment_state` | `text`, check in `('open','partial','paid')` | `payment_state`, choice | op |
| `posted_at`, `posted_by` | as the order | | sys |

Indexes: unique `rt_purchase_invoice_number_key on (tenant_id, legal_entity_id, number) where number is
not null`; unique `rt_purchase_invoice_supplier_number_key on (tenant_id, legal_entity_id, supplier_id,
kind, supplier_invoice_number) where number is not null and deleted_at is null` (the last guard against a
supplier invoice booked twice); `rt_purchase_invoice_credits_idx on (tenant_id, credits_id) where
credits_id is not null`; `rt_purchase_invoice_open_idx on (tenant_id, legal_entity_id, due_date) where
status = 'posted' and deleted_at is null`.

`tenant.rt_purchase_invoice_line` (line table; trigger `tenant_fn.document_line_guard(
'rt_purchase_invoice', 'invoice_id', <sys>)`):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `invoice_id` | `uuid` | `invoice`, reference to `purchase_invoice`, required, indexed | |
| `position` | `numeric` | `position`, number | |
| `order_line_id` | `uuid` | `order_line`, reference to `purchase_order_line`, indexed | |
| `product_id` | `uuid` | `product`, reference to `product` | |
| `description` | `text` | `description`, text, required | |
| `quantity` | `numeric(15,6)` | `quantity`, number, required | |
| `unit` | `text` | `unit`, choice | |
| `unit_price` | `bigint` + currency | `unit_price`, money, required, tag `financial` | |
| `discount_percent` | `numeric(7,4)` | `discount_percent`, number | |
| `tax_code` | `text` | `tax_code`, text | |
| `supply` | `text not null default 'goods'`, check in `('goods','services')` | `supply`, choice | |
| `returned` | `boolean not null default false` | `returned`, boolean (credit notes: goods sent back) | |
| `net_amount`, `net_base` | `bigint` + currency | money, tag `financial` | sys |
| `tax_category` | `text` | `tax_category`, text | sys |
| `tax_rate` | `numeric(7,4)` | `tax_rate`, number | sys |
| `purchase_kind` | `text` | `purchase_kind`, text | sys |
| `booking` | `text`, check in `('expense','grni')` | `booking`, choice | sys |
| `grni_base`, `variance_base` | `bigint` + currency | money, tag `financial` | sys |
| `match_issue` | `text`, check in `('quantity','price')` | `match_issue`, choice | sys |
| `credited_line_id` | `uuid` | `credited_line`, reference to `purchase_invoice_line` | sys |

Index `rt_purchase_invoice_line_parent_idx on (tenant_id, invoice_id) where deleted_at is null`;
`rt_purchase_invoice_line_order_idx on (tenant_id, order_line_id) where order_line_id is not null and
deleted_at is null`.

`tenant.rt_purchase_invoice_tax` (line table of system rows; trigger `tenant_fn.document_line_guard(
'rt_purchase_invoice', 'invoice_id', <all columns>)`): `invoice_id uuid` (reference, indexed),
`tax_code text`, `category text`, `rate numeric(7,4)`, `purchase_kind text`, `self_rate numeric(7,4)`
(number; null for a domestic code), `taxable`, `tax`, `taxable_base`, `tax_base`, `self_tax`,
`self_tax_base` (money, tag `financial`). Index on `(tenant_id, invoice_id) where deleted_at is null`.

**`1711_purchasing_payments.sql`**: `tenant.purchasing_payments`: `tenant_id`, `id`, `document_id uuid not
null`, `legal_entity_id uuid not null`, `paid_on date not null`, `amount bigint not null` (minor units;
check `<> 0`; negative for money received back), `currency text not null` (check `^[A-Z]{3}$`), `method
text not null` (check in `('bank','card','cash','other')`), `reference text not null default ''`, `note
text not null default ''`, `voided_at timestamptz`, `voided_by uuid`, `void_reason text not null default
''`, `created_by uuid`, `created_at timestamptz not null default now()`. Primary key `(tenant_id, id)`;
index `(tenant_id, document_id)`; index `(tenant_id, created_at)` (part 18's sweep). Grants `SELECT,
INSERT, UPDATE`. Trigger function `tenant_fn.purchasing_payment_guard()` (`before update`): refuses an
update that changes anything but `voided_at`, `voided_by`, `void_reason`, or un-voids
(`PAYMENT_CHANGE`); trigger `tenant_fn.period_guard('purchases', 'paid_on', 'legal_entity_id')`
(T15D's).

**`1712_purchasing_settings.sql`**: `tenant.purchasing_settings`: `tenant_id`, `legal_entity_id uuid not
null`, `match_policy text not null default 'three_way'` (check in `('three_way','two_way')`),
`quantity_tolerance_percent numeric(7,4) not null default 0`, `price_tolerance_percent numeric(7,4) not
null default 0` (both checked 0 to 100), `require_order boolean not null default false`,
`payment_terms_days smallint not null default 30` (check 0 to 365), `version integer not null default
1`, `updated_at timestamptz not null default now()`, `updated_by uuid`. Primary key `(tenant_id,
legal_entity_id)`. Grants `SELECT, INSERT, UPDATE`. An entity without a row uses the defaults.

**`1713_purchasing_tax_codes.sql`**: `tenant.purchasing_tax_codes`: `tenant_id`, `tax_code_id uuid not
null`, `purchase_kind text not null` (check in `('eu_goods','eu_services','non_eu_services',
'domestic_reverse_goods','domestic_reverse_services','import')`), `version integer not null default 1`,
`updated_at`, `updated_by uuid`. Primary key `(tenant_id, tax_code_id)`. Grants `SELECT, INSERT,
UPDATE` (a kind is never removed once used, 4.4).

Registry: T17I adds `rt_purchase_invoice` (`document: { area: 'purchases', dateColumn: 'invoice_date',
entityColumn: 'legal_entity_id' }`), `rt_purchase_invoice_line` and `rt_purchase_invoice_tax` (`rows:
'system'`) to `typed-tables/purchasing.ts`, `mapAll: true`.

### 3.3 Existing tenants

Nothing is converted and no online step runs. Existing tenants get the tables empty. Nothing is visible
until a `purchasing.*` key is on and staff apply the template upgrade. The upgrade adds fields to
`company` and `product`; a tenant's own changes to those objects are kept by the upgrade path (the
upgrade tests of Q17.29 and Q17.53 repeat T15I's). The new trigger function of `1700` is used only by
`rt_purchase_order_line`.

## 4. Server, API and client

### 4.1 T17P: `@erp/purchasing`

`packages/purchasing` (`@erp/purchasing`), entry `src/index.ts`, no dependency, `"sideEffects": false`,
browser-safe. Quantities are `bigint` scaled by 10^6 (the scale of `@erp/stock`; the server parses them
with part 16's `parseQty`); amounts are `bigint` minor units of one currency; rates and percentages are
decimal strings with at most four digits after the point. Files: `math.ts`, `lines.ts`, `match.ts`,
`grni.ts`, `tax.ts`, `calculate.ts`, `payables.ts`, `suggest.ts`, `starter.ts`, `index.ts`.

```ts
// math.ts
export const QTY_ONE = 1_000_000n;
export class PurchaseMathError extends Error { readonly code: 'too_precise' | 'out_of_range' | 'not_a_number' }
export function roundDiv(n: bigint, d: bigint): bigint;            // half away from zero, d != 0
export function parsePercent(s: string): bigint;                   // '12.5' -> 125000n (scaled 10^4); 0..100 for percentages
export function applyPercent(amount: bigint, percent: string): bigint;  // roundDiv(amount * p, 100 * 10^4)

// lines.ts
export interface LineQty { ordered: bigint; cancelled: bigint; received: bigint; invoiced: bigint }
export function openQuantity(l: LineQty): bigint;                  // max(0, ordered - cancelled - received)
export function checkReceipt(l: LineQty, qty: bigint):
  { ok: true; after: LineQty } | { ok: false; code: 'over_receipt' | 'quantity_positive'; available: bigint };
export function checkReceiptReversal(l: LineQty, qty: bigint):
  { ok: true; after: LineQty } | { ok: false; code: 'already_invoiced'; available: bigint };
export function closeLine(l: LineQty): LineQty;                    // cancelled += open
export function receiptStateOf(lines: readonly LineQty[]): 'none' | 'partial' | 'full';
export function invoiceStateOf(lines: readonly LineQty[]): 'none' | 'partial' | 'full';
export function toInvoice(l: LineQty, policy: MatchPolicy): bigint;   // three_way: received - invoiced; two_way: ordered - cancelled - invoiced; never below 0

// match.ts
export type MatchPolicy = 'three_way' | 'two_way';
export interface MatchInput { policy: MatchPolicy; stock: boolean; line: LineQty; qty: bigint;    // qty signed: negative for a credit
  orderUnitPrice: bigint; orderDiscount: string | null; unitPrice: bigint; discount: string | null;
  quantityTolerance: string; priceTolerance: string }
export function matchLine(m: MatchInput):
  { ok: true; issue: null | 'quantity' | 'price'; after: LineQty } | { ok: false; code: 'not_received'; available: bigint };
export function matchStateOf(lines: readonly { linked: boolean; issue: string | null }[]): 'matched' | 'variance' | 'unmatched';

// grni.ts
export function grniClearing(i: { receivedQty: bigint; receivedValue: bigint; invoicedBefore: bigint;
  clearedBefore: bigint; qty: bigint; netBase: bigint }): { clearedAfter: bigint; grni: bigint; variance: bigint };

// tax.ts
export type PurchaseKind = 'eu_goods' | 'eu_services' | 'non_eu_services' | 'domestic_reverse_goods' | 'domestic_reverse_services' | 'import';
export const PURCHASE_KINDS: readonly PurchaseKind[];
export interface PurchaseCode { id: string; code: string; category: string; rateClass: string; rate: string; kind: PurchaseKind | null }
export interface DeterminePurchaseInput {
  supplier: { sameCountry: boolean | null; inEu: boolean | null };  // null: country unknown
  supply: 'goods' | 'services';
  chosen: PurchaseCode;
  find(kind: PurchaseKind, rateClass: string): PurchaseCode | null;  // the entity country's live code of that kind and rate class
  selfRate(rateClass: string): string | null;                        // the entity country's live S code of that rate class
}
export type DeterminePurchaseResult =
  | { ok: true; code: PurchaseCode; selfRate: string | null; reason: 'chosen' | 'domestic' | 'eu_goods' | 'eu_services' | 'non_eu_services' | 'import' }
  | { ok: false; issue: 'no_code_for_kind' | 'no_self_rate' | 'supplier_country_required' };
export function determinePurchaseTax(i: DeterminePurchaseInput): DeterminePurchaseResult;

// calculate.ts
export interface PurchaseCalcLine { net: bigint; code: PurchaseCode; selfRate: string | null }
export interface PurchaseRow { codeId: string; code: string; category: string; rate: string; kind: PurchaseKind | null;
  selfRate: string | null; taxable: bigint; tax: bigint; selfTax: bigint }
export interface PurchaseCalculation { rows: PurchaseRow[]; netTotal: bigint; taxTotal: bigint; selfTaxTotal: bigint; total: bigint }
export function calculatePurchase(lines: readonly PurchaseCalcLine[]): PurchaseCalculation;   // total = net + tax (self-assessed VAT is not owed to the supplier)
export function applyStatedTax(c: PurchaseCalculation, stated: bigint, lineCount: number):
  { ok: true; calc: PurchaseCalculation } | { ok: false; code: 'tax_mismatch'; difference: bigint };
export function allocate(parts: readonly bigint[], target: bigint): bigint[];   // the difference to target added to the largest |part|

// payables.ts (mirrors part 15's payment rules)
export function paymentStateOf(total: bigint, open: bigint): 'open' | 'partial' | 'paid';
export function checkPayment(open: bigint, amount: bigint): { ok: true; openAfter: bigint } | { ok: false; code: 'overpayment' | 'refund_exceeds' | 'amount_zero' };

// suggest.ts
export function suggestQuantity(i: { onHand: bigint; minimum: bigint; reorderQuantity: bigint | null; onOrder: bigint }): bigint;

// starter.ts
export interface StarterPurchaseCode { code: string; name: { en: string; sv?: string }; kind: PurchaseKind; rateClass: 'standard' | 'reduced' | 'reduced2' }
export function starterPurchaseCodes(country: string): StarterPurchaseCode[];
export const STARTER_PURCHASE_CHECKED_ON: string;
```

Rules.

1. `checkReceipt`: `qty > 0` (`quantity_positive`); `received + qty <= ordered − cancelled`, else
   `over_receipt` with `available = ordered − cancelled − received`. `checkReceiptReversal`:
   `received − qty >= invoiced`, else `already_invoiced` with `available = received − invoiced`.
   `receiptStateOf`: `none` when every line received 0; `full` when every line's `received >= ordered −
   cancelled`; else `partial`. `invoiceStateOf` the same on `invoiced` against `received` (three-way
   view; an order fully invoiced and fully received is `full`).
2. `matchLine`: `after.invoiced = invoiced + qty`, never below 0 (`quantity_positive` is the caller's
   check for invoices; a credit cannot take invoiced below 0: the excess is not applied). For a stock
   line, `after.invoiced > received` is `not_received` (`available = received − invoiced`). Quantity
   issue: `after.invoiced > limit × (1 + tolerance/100)` where `limit` is `received` (three-way) or
   `ordered − cancelled` (two-way). Price issue: the net unit prices `p = price × (100 − discount)`
   compared exactly: `|p_invoice − p_order| × 100 > p_order × tolerance` (with the scales of both sides
   equal). Credits (`qty < 0`) raise no issue.
3. `grniClearing` is D12: `invoicedAfter = invoicedBefore + qty`; `clearedAfter = receivedValue` when
   `invoicedAfter == receivedQty`, `0` when `invoicedAfter == 0`, else `roundDiv(invoicedAfter ×
   receivedValue, receivedQty)`; `grni = clearedAfter − clearedBefore`; `variance = netBase − grni`
   (for a credit, `netBase` is negative and so are the results; the server stores them with the
   credit's sign turned, 4.4).
4. `determinePurchaseTax` is D16; when the supplier's country is unknown and a rule needs it (chosen
   category `S`), the issue is `supplier_country_required`; for a self-assessed result `selfRate`
   must be found (`no_self_rate`); `find` returning null is `no_code_for_kind`.
5. `calculatePurchase`: rows keyed by code id, ordered by code; `taxable = Σ net`; for a domestic code
   (`kind` null) `tax = applyPercent(taxable, rate)`, `selfTax = 0`; for a self-assessed code `tax = 0`,
   `selfTax = applyPercent(taxable, selfRate)`. `applyStatedTax`: `difference = stated − taxTotal`;
   `|difference| <= max(1, lineCount)` and at least one domestic row with a rate above 0: the
   difference is added to the domestic row with the largest `tax` (ties: first in order), and the
   totals follow; `difference == 0` is always accepted; otherwise `tax_mismatch`.
6. `checkPayment` as part 15: a positive amount on a positive open amount, `openAfter >= 0`
   (`overpayment`); a negative amount only while the open amount is negative (money back), `openAfter
   <= 0` (`refund_exceeds`).
7. `suggestQuantity`: `needed = minimum − onHand − onOrder`; `needed <= 0`: 0; else
   `max(needed, reorderQuantity ?? 0)`.
8. `starterPurchaseCodes('SE')`: `PEG25`, `PEG12`, `PEG6` (`eu_goods`), `PES25`, `PES12`, `PES6`
   (`eu_services`), `PNS25`, `PNS12`, `PNS6` (`non_eu_services`), `PRG25` (`domestic_reverse_goods`),
   `PRS25` (`domestic_reverse_services`), `PIM25`, `PIM12`, `PIM6` (`import`), with English and Swedish
   names written for this platform; rate classes `standard`, `reduced`, `reduced2` for 25, 12, 6. Any
   other EU country: the four `standard` codes `PEG<r>`, `PES<r>`, `PNS<r>`, `PIM<r>` where `<r>` is
   left to the server (it reads the country's live `S` code of class `standard`). Outside the EU: none.

### 4.2 T17O: procedures

Group `purchasing` in `packages/api-contract/src/contract/purchasing.ts`, schemas in
`schemas/purchasing.ts`, handlers in `packages/server/src/procedures/purchasing.ts`; feature
`purchasing.orders` ("Purchase orders and goods receipts") for all of this section. Quantities travel
as decimal strings (`^-?[0-9]{1,9}(\.[0-9]{1,6})?$`); money as `{ amount, currency }`.

| Procedure | Who, effect | Input | Output |
| --- | --- | --- | --- |
| `purchasing.orders.calculate` | member, read | `{ id }` | `{ lines: { id, net: Money \| null, issue: string \| null }[]; netTotal: Money \| null; issues: { path, code }[] }` |
| `purchasing.orders.place` | action `post` on the order, change | `{ id, expectedVersion, commandId }` | `RecordRow` |
| `purchasing.orders.close` | action `post`, change | `{ id, commandId, lineIds?: string[] }` | `RecordRow` |
| `purchasing.orders.cancel` | action `post`, change | `{ id, commandId }` | `RecordRow` |
| `purchasing.receipts.fromOrder` | create on the receipt type, read of the order, change | `{ orderId, commandId }` | `{ id }` |
| `purchasing.receipts.post` | action `post` on the receipt, change | `{ id, expectedVersion, commandId, exchangeRate? }` | `RecordRow` |
| `purchasing.receipts.reverse` | action `post` on the receipt, change | `{ id, commandId }` | `RecordRow` |

`calculate` works through the caller's store and is refused (`FORBIDDEN`) when the caller may not see
`net_amount` or `net_total`. `exchangeRate` matters only with T17S (a stock receipt in a foreign
currency).

### 4.3 T17O: server files (`packages/server/src/purchasing/`)

- `context.ts`: `purchasingTypes(schema): PurchasingTypes | null` with `order`, `orderLine`, `receipt`,
  `receiptLine` (by table with `documentTypeOf` and the registry), `supplier` (the target type of the
  order's `supplier` field), `product` (the target of the line's `product` field), and, with T17I,
  `invoice`, `invoiceLine`, `invoiceTax` (null until installed); `null` answers `NOT_FOUND` with reason
  `purchasing_not_installed`. `fields(types)`: each column's field id through `fieldOfColumn`.
- `stock-hooks.ts` (D4), with T17O's neutral bodies:

  ```ts
  export interface PurchasingChangeCtx { tx: TenantWriteTx; schema: SchemaView; actor: Actor; requestId: string;
    db: TenantDb; store: RecordStore; features: ReadonlySet<string>; tenantId: string }   // SystemCtx plus the caller's store
  export function checkOrderStock(c: PurchasingChangeCtx, order: RecordRow, lines: RecordRow[]): Promise<{ path: string; code: string }[]>;   // T17O: []
  export function receiptStock(c: PurchasingChangeCtx, i: { receipt: RecordRow; lines: RecordRow[]; orderLines: Map<string, RecordRow>;
    order: RecordRow; number: string; exchangeRate?: string }): Promise<{ moveId: string | null; values: Map<string, number>; events: OutboxEvent[] }>;  // T17O: no move
  export function reverseReceiptStock(c: PurchasingChangeCtx, i: { receipt: RecordRow; lines: RecordRow[] }):
    Promise<{ values: Map<string, number>; events: OutboxEvent[] }>;                       // T17O: nothing (values: receipt line id -> base value taken out)
  export function stockItems(c: PurchasingChangeCtx, productIds: string[]): Promise<Set<string>>;   // T17O: empty set
  ```
- `orders.ts` (imports `@erp/records/system`): `calculateOrder(ctx, id)`; `placeOrder`, `closeOrder`,
  `cancelOrder` (below); `lockOrders(c, ids)` (`lockDocument` in id order, with `readChildren` of
  their lines) for receipts and invoices.
- `receipts.ts` (imports `@erp/records/system`): `receiptFromOrder`, `postReceipt`, `reverseReceipt`.
- `recalc.ts` (imports `@erp/records/system`) and the job `purchasing.recalc` (queue `interactive`,
  `onEvent('record.*')`, feature `purchasing.orders`): returns at once unless the event's type is the
  order or order-line type (T17I adds the invoice and invoice-line types); finds the draft order;
  computes each line's `net_amount` with `@erp/tax`'s `lineNet` and the header's `net_total` (lines in
  another currency than the header get no net); writes only what changed, in one `commitChange`
  (action `purchasing.recalc`, request id `purchasing.recalc:<delivery id>`).

**`placeOrder(ctx, { id, expectedVersion, commandId })`**:

1. Types; `ctx.store.get(order, id)` (else `NOT_FOUND`); `ctx.store.allows(order, 'post', id)` (else
   `FORBIDDEN`).
2. Before the transaction: the entity (`getEntity`; archived: `archived_entity`); the supplier through
   `ctx.store` (not readable: `unknown_supplier`; `is_supplier` not true: `not_supplier`).
3. One `commitChange`, action `purchasing.order.place`, object `{ kind: 'record', id }`: `claimCommand`;
   `lockDocument` (not `draft`: `not_draft`; version: `CONFLICT`); `readChildren` of lines (none:
   `no_lines`); checks: `order_date` set (`order_date_required`), `currency` set and in
   `CURRENCY_CODES` (`currency_required`), every line: description, quantity above 0
   (`quantity_positive`), `unit_price` in the order's currency (`currency_mix`), product readable
   through `ctx.store` when set (`unknown_product`), discount 0 to 100; `checkOrderStock` (its issues
   at their paths); `assertPeriodOpen(tx, entity, 'purchase_orders', order_date, 'order_date')`;
   `takePostingNumber`; line writes (`net_amount` by `lineNet`, `warehouse_id` = the header's
   `warehouse_id`, `open_quantity` = `quantity`); header (`status` `posted`, `number`, `net_total`,
   `receipt_state` `none`, `invoice_state` `none`, `posted_at`, `posted_by`); `completeCommand`.
   Events `purchasing.order.placed { typeId, id, legalEntityId }`, `record.updated` for the header.
4. Returns `ctx.store.get`.

**`closeOrder(ctx, { id, commandId, lineIds? })`**: readable, `post` allowed, `posted` (else
`not_placed`); one change: `claimCommand`; `lockDocument`; for each line (or each named line;
`unknown_line` otherwise) `closeLine` and write `cancelled_quantity`, `open_quantity` 0; header
`closed_at` = now when every line's open quantity is 0, and `receipt_state`, `invoice_state`
recomputed; event `purchasing.order.closed { id, lineIds }`. **`cancelOrder`**: `posted`, every line
received 0 and invoiced 0 (`has_receipts`, `has_invoices`); a draft receipt or invoice naming it is not
a refusal (its posting will be refused `order_not_open`); one change: lines `cancelled_quantity` =
`quantity`, `open_quantity` 0; header `status` `reversed`, `closed_at`; event `purchasing.order.cancelled
{ id }`.

**`receiptFromOrder(ctx, { orderId, commandId })`**: the order readable (`NOT_FOUND`), placed and not
closed (`order_not_open`), some line with an open quantity (`nothing_open`); one change with
`claimCommand`: through `ctx.store`, a draft receipt (`order`, `warehouse` = the order's `deliver_to`)
and one line per order line with an open quantity (`order_line`, `quantity` = open, `position`).

**`postReceipt(ctx, { id, expectedVersion, commandId, exchangeRate? })`**:

1. Types; `ctx.store.get(receipt, id)`; `allows(receipt, 'post', id)`.
2. Before the transaction: the order through `ctx.store` (`unknown_order` at `order`).
3. One `commitChange`, action `purchasing.receipt.post`: `claimCommand`; `lockDocument(receipt)`
   (`not_draft`, `CONFLICT`); `lockOrders([order])` (not `posted` or closed: `order_not_open`);
   `readChildren` of receipt lines (`no_lines`); checks: `receipt_date` (`receipt_date_required`); each
   line's `order_line` is a line of the order (`order_line_mismatch`) and appears once
   (`duplicate_line`); `checkReceipt` per line (`over_receipt` with `available`, at
   `lines.<id>.quantity`); `assertPeriodOpen(tx, entity, 'purchases', receipt_date, 'receipt_date')`;
   header system columns `legal_entity_id`, `supplier_id` (the order's) by `writeSystemColumns`;
   `takePostingNumber`; `receiptStock` (T17S; may refuse with a `ValidationError`); receipt lines
   (`product_id`, `description`, `unit` from the order line, `stock_value` from the hook's values); order
   lines (`received_quantity`, `open_quantity`, `received_value_base` += the value when the hook gave
   one, in the entity's base currency); order header (`receipt_state`; `invoice_state` recomputed);
   receipt header (`status` `posted`, `number`, `stock_move_id`, `posted_at`, `posted_by`);
   `completeCommand`. Events `purchasing.receipt.posted { typeId, id, orderId, legalEntityId }`,
   `record.updated` for the receipt and the order, and the hook's events.

**`reverseReceipt(ctx, { id, commandId })`**: readable, `post` allowed, `posted` (`not_posted`; a
reversed one: `already_reversed`); one change: `claimCommand`; `lockDocument(receipt)`;
`lockOrders([order])`; `checkReceiptReversal` per line (`already_invoiced` with `available`);
`reverseReceiptStock` (T17S); order lines `received_quantity` lowered, `open_quantity` raised (on a
closed order the quantity goes to `cancelled_quantity` instead), `received_value_base` lowered by the
hook's values; order header states; receipt `status` `reversed`, `reversed_at`, `reversed_by`. Event
`purchasing.receipt.reversed { id, orderId }`.

### 4.4 T17I: supplier invoices, payments, settings, tax kinds

Procedures (files `purchasing-invoices.ts` composed into the group), feature `purchasing.invoices`
("Supplier invoices, matching and supplier payments"):

| Procedure | Who, effect | Input | Output |
| --- | --- | --- | --- |
| `purchasing.invoices.calculate` | member, read | `{ id }` | `{ lines: { id, net, purchaseKind, issue? }[]; rows: { code, kind, taxable, tax, selfTax }[]; netTotal; taxTotal; selfTaxTotal; total; stated: { difference, ok } \| null; match: { lineId, issue }[]; issues: { path, code }[] }` |
| `purchasing.invoices.fromOrder` | create on the invoice type, read of the order, change | `{ orderId, commandId }` | `{ id }` |
| `purchasing.invoices.post` | action `post`, change | `{ id, expectedVersion, commandId, exchangeRate? }` | `RecordRow` |
| `purchasing.invoices.credit` | action `post`, change | `{ id, commandId }` | `{ id }` |
| `purchasing.invoices.release` | action `approve`, change | `{ id, commandId, note? }` | `RecordRow` |
| `purchasing.payments.list` | member, read (needs `paid_amount` visible) | `{ documentId }` | `{ payments: SupplierPayment[] }` |
| `purchasing.payments.record` | action `pay`, change | `{ documentId, paidOn, amount, method, reference?, note?, commandId }` | `SupplierPayment` |
| `purchasing.payments.void` | action `pay`, change | `{ id, reason }` | `SupplierPayment` |
| `purchasing.settings.get` | member, read | `{ legalEntityId }` | `PurchasingSettings` |
| `purchasing.settings.set` | admin, change | `{ legalEntityId, expectedVersion?, patch: { matchPolicy?, quantityTolerancePercent?, priceTolerancePercent?, requireOrder?, paymentTermsDays? } }` | `PurchasingSettings` |
| `purchasing.taxCodes.list` | member, read | `{ day? }` | `{ codes: { taxCodeId, code, country, category, rateClass, appliesTo, purchaseKind, used }[] }` |
| `purchasing.taxCodes.setKind` | admin, change | `{ taxCodeId, purchaseKind: PurchaseKind \| null }` | the row |
| `purchasing.taxCodes.installStarter` | admin, change | `{ country }` | `{ added: string[]; taken: string[] }` |

"Admin" is `grant: 'customize'`. `SupplierPayment` has the columns of 3.2. `PurchasingSettings = {
legalEntityId, matchPolicy, quantityTolerancePercent, priceTolerancePercent, requireOrder,
paymentTermsDays, version }`.

Server files:

- `tax-codes.ts`: `purchaseCodesAt(db, entityCountry, day)`: T15K's `taxCodesAt(db, day)` joined in code
  with `tenant.purchasing_tax_codes`, giving `PurchaseCode`s, `find(kind, rateClass)` and
  `selfRate(rateClass)` for the entity's country; `setKind` (code must exist, apply to purchases or both
  (`not_purchase_code`), category `AE` for a kind (`kind_category`); a kind of a code used by a posted
  invoice line cannot change (`code_in_use`, from `rt_purchase_invoice_line.tax_code` through a system
  count); one change, audit `purchasing.tax.kind.set`, event `purchasing.tax.changed { taxCodeId }`);
  `installStarter(ctx, country)`: for each `starterPurchaseCodes(country)` code whose `code` is free,
  creates the tax code through T15K's server function for code creation (category `AE`, rate 0 from
  `2000-01-01`, `exemption_code` `VATEX-EU-AE`, `applies_to` `purchases`, the names) and its kind row,
  in one change; returns what it added and what was taken.
- `settings.ts`: `purchasingSettings(db, entityId)` (defaults when no row); `setPurchasingSettings`
  (one change, audit `purchasing.settings.set`, event `purchasing.settings.changed { legalEntityId }`).
- `invoices.ts` (imports `@erp/records/system`): `calculateInvoice`, `invoiceFromOrder`,
  `postPurchaseInvoice`, `creditPurchaseInvoice`, `releasePurchaseInvoice`.
- `payments.ts` (imports `@erp/records/system`): `recordSupplierPayment`, `voidSupplierPayment`.
- `recalc.ts`: the invoice and invoice-line types join the job; for a draft invoice it computes as
  `calculateInvoice` with the system store (lines' nets, categories, rates, kinds; the tax rows with
  `replaceSystemRows`, key `<tax code id>`; header `net_total`, `tax_total`, `total`), writes only what
  changed. Lines with an issue get no tax columns.

**`invoiceFromOrder(ctx, { orderId, commandId })`**: the order readable, placed; through `ctx.store`, a
draft invoice (supplier, entity, currency, `order`) with one line per order line whose `toInvoice(line,
policy)` is above 0 (`order_line`, product, description, quantity = that amount, unit, unit price,
discount, supply, `tax_code` from the product's `purchase_tax_code`); none: `nothing_to_invoice`.

**`postPurchaseInvoice(ctx, { id, expectedVersion, commandId, exchangeRate? })`**:

1. Types; `ctx.store.get(invoice, id)`; `allows(invoice, 'post', id)`.
2. Before the transaction: the entity (`archived_entity`); settings; the supplier through `ctx.store`
   (`unknown_supplier`; its country, VAT number, name, terms, tax code, payment account); the purchase
   codes at `invoice_date` for the entity's country; when the currency differs from the base, the rate
   from `rateSourceFor(tenantId).rateOn({ from, to: base, day: invoice_date })` unless `exchangeRate`
   is given (`no_rate`).
3. One `commitChange`, action `purchasing.invoice.post`: `claimCommand`; `lockDocument(invoice)`
   (`not_draft`, `CONFLICT`); `readChildren` of lines (`no_lines`); the order ids of every linked line's
   order line (a system read of the order lines by id) and `lockOrders(ids)`; checks:
   - header: `invoice_date` (`invoice_date_required`), `supplier_invoice_number` not blank
     (`supplier_number_required`), no other posted document of the same entity, supplier and kind with
     the same number after trimming and ignoring case (`duplicate_supplier_invoice`), currency in
     `CURRENCY_CODES`, every line's money in it (`currency_mix`), quantity not 0, a credit note: the
     credited invoice posted, same entity, supplier and currency, its total at most `total −
     credited_amount` of the credited one (`credit_exceeds`);
   - order links: the order line exists in a locked order (`unknown_order_line`), the order is placed
     (`order_not_open`; a closed order may still be invoiced), same supplier, entity and currency
     (`order_mismatch`), same product when both are set (`product_mismatch`); no link while the
     settings require one (`order_required`, invoices only);
   - tax: the chosen code (line, product `purchase_tax_code`, supplier `supplier_tax_code`;
     `tax_code_required`), known at the tax point and applying to purchases (`unknown_tax_code`,
     `not_purchase_code`); `determinePurchaseTax` per line (issues at `lines.<id>.tax_code`; the
     supplier's country from D18, empty: `supplier_country_required`);
   - amounts: nets with `lineNet`; `calculatePurchase`; `applyStatedTax` when `stated_tax_total` is set
     (`tax_mismatch` at `stated_tax_total` with the difference); base amounts: each row's `taxable`,
     `tax`, `selfTax` converted with `convertAmount` at the rate, each line's `net_base` converted, then
     `allocate` per row so the lines' base nets add up to the row's `taxable_base`; header totals in
     both currencies and `self_tax_total_base`;
   - matching and booking per line (`matchLine`, `grniClearing`, `stockItems`), D11, D12, D14, D15;
     `match_state`, `payment_block` = (`match_state` = `variance`);
   - `assertPeriodOpen(tx, entity, 'purchases', invoice_date, 'invoice_date')`;
     `lockEntityCurrency(tx, entity)`;
   then `takePostingNumber`; writes: line system columns (`net_amount`, `net_base`, `tax_category`,
   `tax_rate`, `purchase_kind`, `booking`, `grni_base`, `variance_base`, `match_issue`); tax rows
   (`replaceSystemRows`); order lines (`invoiced_quantity`, `grni_cleared_base`) and order headers
   (`invoice_state`); the header (`status` `posted`, `number`, `posted_at`, `posted_by`,
   `exchange_rate`, the totals, `match_state`, `payment_block`, `paid_amount` 0, `credited_amount` 0,
   `open_amount` = `total`, `payment_state` `open`; empty `due_date`, `supplier_*` and
   `supplier_payment_account` filled by D18, the same way T15I fills its empty `due_date` and `buyer_*`);
   for a credit note the credited invoice's `credited_amount`, `open_amount`, `payment_state`, and
   `status` `reversed` when fully credited; `completeCommand`. Events `purchasing.invoice.posted {
   typeId, id, kind, legalEntityId }`, `record.updated` for each header written.
4. Returns `ctx.store.get`.

For a credit note, `grni_base` and `variance_base` are stored with the credit's sign turned (positive
for a credit that lowers GRNI), so the ledger rule swaps sides as for every other amount of a credit
note (4.7).

**`creditPurchaseInvoice(ctx, { id, commandId })`**: the invoice posted, of kind `invoice`, readable,
`post` allowed; through `ctx.store` a draft credit note (supplier, entity, currency, `supplier_*` copied;
`kind`, `credits` and each line's `credited_line` set by a system write in the same change), every line
copied with its quantity and `order_line`; `supplier_invoice_number` left empty for the person to type
the supplier's credit note number. **`releasePurchaseInvoice`**: posted, `payment_block` true
(`not_blocked`); one change: `payment_block` false, `released_at`, `released_by`; audit detail the note;
event `purchasing.invoice.released { id }`.

**Payments** (`payments.ts`), as part 15's `payments.ts`: `pay` allowed on the invoice; posted;
`payment_block` false (`payment_blocked`); same currency (`currency_mix`); `checkPayment`; one
`commitChange` (action `purchasing.payment.record` or `purchasing.payment.void`): the payment row (the
period guard) and `writeSystemColumns` of `paid_amount`, `open_amount`, `payment_state`. Events
`purchasing.payment.recorded` and `purchasing.payment.voided { id, documentId }`. Void needs a reason (1
to 500 characters) and an open `purchases` period for the payment's date.

### 4.5 T17O and T17I: client

`BlockHooks` (`packages/blocks/src/hooks.ts`) gains the optional member `purchasing` (T17O: `calculateOrder`,
`placeOrder`, `closeOrder`, `cancelOrder`, `receiptFromOrder`, `postReceipt`, `reverseReceipt`; T17I:
`calculateInvoice`, `invoiceFromOrder`, `postInvoice`, `creditInvoice`, `releaseInvoice`, `payments`,
`recordPayment`, `voidPayment`; T17S: `suggestions`, `createOrders`; T17E: `sendOrder`), filled by the
runtime's provider through the procedures. Blocks (lazily loaded, catalog namespace `purchasing`, logical
directions, registered in `packages/blocks/src/standard.ts`, described in `docs/BLOCKS.md`):

- `purchasing.lines` (settings `{ document: 'order' | 'receipt' | 'invoice' }`; the page's record is the
  document; feature `purchasing.orders`, the `invoice` variant `purchasing.invoices`): an editable table
  of lines through the record hooks (add, change, reorder by `position`, remove), read-only once posted.
  Orders: product picker filling description, unit, `purchase_price`, supply; each line's net computed
  in the browser with `@erp/tax`'s `lineNet`; once placed, the columns ordered, received, invoiced,
  open. Receipts: the order line, quantity, open quantity of the order line. Invoices: order line
  picker (open lines of the supplier's placed orders, through the record hooks), tax code select (codes
  applying to purchases), `returned` for credit notes, the match issue per line once posted.
- `purchasing.summary` (same settings and features): orders: net total, "Place" (a confirmation naming
  the number series), "Receive" (`receiptFromOrder`, then opens the receipt), "Invoice"
  (`invoiceFromOrder`, T17I), "Close", "Cancel", "Send" (T17E); receipts: the order, "Post", "Reverse";
  invoices: rows per tax code with charged and self-assessed VAT, the stated VAT and its difference,
  the match state, issues from `calculate`, "Post", "Create credit note", "Release payment", each shown
  only with the action.
- `purchasing.payments` (T17I, feature `purchasing.invoices`): payments of a supplier invoice, "Record
  payment" (amount defaults to the open amount; disabled with the reason while blocked), "Void".

Page `apps/client/src/views/settings/purchasing.tsx` at `/settings/purchasing` (T17I; a menu line in the
settings section): per entity the settings of 3.2; "Purchase tax codes": every code applying to
purchases with its kind (a select; disabled when used) and "Add the purchase codes for <country>".

### 4.6 T17O and T17I: template content (`templates/crm/objects/`, ids made once with `newId()` and kept)

- T17O: `purchase_order.json`, `purchase_order_line.json`, `purchase_receipt.json`,
  `purchase_receipt_line.json` (types on their tables, label `number`, every declared column mapped;
  `number` with `autoNumber: { pattern: 'PO-{FY}-{seq:6}' | 'GR-{FY}-{seq:6}', perFieldId:
  <legal_entity>, dateFieldId: <order_date | receipt_date>, at: 'post' }`; `product`, `warehouse` of
  order lines and `order` of receipts flagged `indexed`). `company.json`: `is_supplier` (boolean),
  `supplier_currency` (text; a rule checks three capital letters). `product.json`: `purchase_price`
  (money, tag `financial`), `default_supplier` (reference to `company`). `purchasing_pages.json`: pages
  "Purchase orders" (list: number, supplier, order date, expected date, net total, status, receipt
  state, invoice state; filters by status, supplier, open), "Purchase order" (header form,
  `purchasing.lines` and `purchasing.summary` with `document: 'order'`, a list of its receipts),
  "Goods receipts" (list), "Goods receipt" (form and the two blocks with `document: 'receipt'`), "On
  order" (list of order lines with `open_quantity > 0`: product, warehouse, open quantity, expected
  date, supplier through the order), "Suppliers" (list of companies with `is_supplier`); a navigation
  section "Purchasing"; every page `feature: 'purchasing.orders'`. The Product page
  (`invoicing_pages.json`, T15I's) gains a list node of open order lines of the product (`feature:
  'purchasing.orders'`). `roles.json`: `admin` everything on the four types with `actions: { post }`;
  new role `purchasing` (`grants: {}`): read companies, create and update companies `when` `is_supplier
  = TRUE`; read products; read, create, update and delete orders, receipts and their lines (`update`,
  `delete` `when` `status = 'draft'`), `post` on both document types; `finance`: read orders and
  receipts; `viewer`: read.
- T17I: `purchase_invoice.json` (`PI-{FY}-{seq:6}`, `invoice_date`), `purchase_invoice_line.json`,
  `purchase_invoice_tax.json`; an `attachment` field `scan` on the invoice (T03's field type, kept in
  `extra`); `company.json`: `supplier_terms_days` (number), `supplier_tax_code` (text),
  `supplier_payment_account` (text); `product.json`: `purchase_tax_code` (text). Pages in
  `purchasing_pages.json`: "Supplier invoices" (list: number, supplier, supplier's number, invoice date,
  due date, total, open amount, status, payment state, match state; filters by status, payment state,
  blocked, overdue), "Supplier invoice" (form, `purchasing.lines` and `purchasing.summary` with
  `document: 'invoice'`, `purchasing.payments`), "To pay" (posted invoices with an open amount, by due
  date, blocked ones marked); `feature: 'purchasing.invoices'`. `roles.json`: `admin` and `finance`
  everything on the three types with `actions: { post, pay, approve }`; `purchasing`: read invoices,
  create and update drafts (`when` `status = 'draft'`); `viewer`: read.

### 4.7 T17L: purchases in the general ledger

- `packages/ledger/src/rules/purchase.ts` (exported from the package's index):

  ```ts
  interface PurchasePostingInput {
    kind: 'invoice' | 'credit_note'; supplierId: string | null; totalBase: number;   // what is owed: net + charged tax, base minor units
    lines: { netBase: number; taxCode: string; supply: 'goods' | 'services'; booking: 'expense' | 'grni';
      grniBase: number | null; varianceBase: number | null; accountId: string | null }[];
    taxRows: { taxCode: string; taxBase: number; selfTaxBase: number; selfAssessed: boolean }[];
  }
  function purchaseEntry(input: PurchasePostingInput, map: AccountMap): RuleResult;
  ```

  An invoice: credit `payables` with `totalBase` (partner the supplier). Each line: `booking = 'expense'`:
  debit `netBase` to `accountId`, else role `purchases_goods` or `purchases_services` by `supply`;
  `booking = 'grni'`: debit `grniBase` to `grni` and `varianceBase` to `purchase_variance` (a negative
  amount is a credit); every one of these lines carries the line's tax code. Each tax row: `taxBase` not
  zero: debit `taxAccount(code, 'input')`, else role `input_vat`; `selfTaxBase` not zero: debit
  `taxAccount(code, 'reverseInput')`, else `input_vat`, and credit `taxAccount(code, 'reverseOutput')`,
  else `output_vat`; all with the row's tax code. A credit note swaps every side. `mergeLines`, then
  `checkEntry` (a difference is `source_unbalanced`; T17I's allocation makes it zero). An unmapped role
  or tax account with no role behind it: `account_missing`.
- `packages/ledger/src/rules/supplier-payment.ts`:

  ```ts
  interface SupplierPaymentPostingInput { method: 'bank' | 'card' | 'cash' | 'other'; bankBase: number; clearedBase: number;
    supplierId: string | null; refund: boolean }    // amounts positive; refund (money back) swaps sides
  function supplierPaymentEntry(input: SupplierPaymentPostingInput, map: AccountMap): RuleResult;
  function payableSettlementLine(left: number, map: AccountMap): { ok: true; lines: EntryLine[] } | { ok: false; issue: { code: 'account_missing'; role: string } };
  ```

  Debit `payables` with `clearedBase` (partner); credit the method's role (`bank`, `card`, `cash`,
  `other_payment`) with `bankBase`; the difference to `fx_loss` (more base money left than the payable
  cleared) or `fx_gain`. `payableSettlementLine(left)`: `left` is what is still owed in base currency
  (positive: owed): one line on `payables` that brings it to zero against `fx_gain` (positive `left`) or
  `fx_loss`.
- `packages/server/src/ledger/sources/purchase-invoice.ts`, `supplier-payment.ts`,
  `supplier-payment-void.ts` with `defineLedgerSource` and three lines in
  `packages/server/src/ledger/sources/index.ts`:
  - `purchase_invoice` (topic `purchasing.invoice.posted`): `load` reads the invoice, its lines and tax
    rows with system reads (`lockDocument` is not needed: posted rows never change; `readChildren`);
    `null` without purchasing types or when not posted; date `invoice_date`; `documentId` the invoice
    (a credit note: the credited invoice). `build`: `purchaseEntry` with each line's `account` (T17L's
    field) else the product's `expense_account` (system read of the products named); entry kind
    `purchase_invoice` or `purchase_credit`; source reference the number; description from the catalog
    ("Supplier invoice {number} {supplier}"); `receivableBase` (the payable effect) `+total_base` for an
    invoice, `−total_base` for a credit note; when the credit note closes the credited invoice (its
    `open_amount` 0), `payableSettlementLine` of the sum of prior rows' `receivable_base` for that
    document plus this one.
  - `supplier_payment` (topic `purchasing.payment.recorded`): reads the payment row
    (`tenant.purchasing_payments` through `getTenantDb`) and its invoice; `bankBase` = the amount
    converted at `rateSourceFor(tenantId).rateOn({ from, to: base, day: paid_on })` (same currency:
    the amount; none and no retry rate: issue `no_rate`); `clearedBase` = the amount converted at the
    invoice's `exchange_rate`; `refund` when the amount is negative (amounts made positive);
    `supplierPaymentEntry`; settlement when the invoice's open amount is 0; kind `supplier_payment`, date
    `paid_on`, `documentId` the invoice, payable effect `−clearedBase` (signed by the amount).
  - `supplier_payment_void` (topic `purchasing.payment.voided`): `reverseSystemEntry` of the
    `supplier_payment` row's entry, kind `supplier_payment_void`, dated `paid_on`; payable effect the
    negation; no entry yet: `skip` `nothing_posted`.
  - Each implements the merged `LedgerSource`'s member for the hourly sweep, if it has one (posted
    invoices by `posted_at`, payments by `created_at`, within the limit given).
- `templates/crm/objects/ledger_entry.json`: the `kind` options `purchase_invoice`, `purchase_credit`,
  `supplier_payment`, `supplier_payment_void`. `purchase_invoice_line.json`: field `account` (reference
  to `ledger_account`, kept in `extra`); `product.json`: field `expense_account` (reference to
  `ledger_account`).
- D23: the `vat_role` rule in T18L's posting code (`packages/server/src/ledger/post.ts`, or the helper of
  `@erp/ledger` it uses): a line with a tax code on an account whose report line does not start with
  `bs.vat.` and whose kind is not `income` gets `purchase_base`.

### 4.8 T17V: purchase VAT boxes

- `packages/ledger/src/vat.ts`: `VatFigure` gains `purchaseKind?: PurchaseKind | null` (the type copied
  as a string union; `@erp/ledger` imports nothing); `swedishVatBoxes` as D24, with fixed cases for every
  box, mixed with the sales boxes; `49` = `10 + 11 + 12 + 30 + 31 + 32 + 60 + 61 + 62 − 48`.
- `packages/server/src/ledger/vat.ts`: the report reads `tenant.purchasing_tax_codes` (through
  `getTenantDb`, when the table exists in the tenant's schema: always after T17I's migration) and passes
  each code's kind into its figures; rows gain `purchaseKind`.
- The report block (`ledger.vatReport`) shows the kind of a row when set; catalog keys in namespace
  `ledger` (`ledger:vat.kind.<kind>`).

### 4.9 T17S: purchasing and stock

`packages/server/src/purchasing/stock-hooks.ts` gets its bodies (imports `@erp/records/system` and part
16's `post.ts`, `reverse.ts`, `warehouses.ts`, `context.ts`). "Stock is on" means `inventoryTypes(schema)`
is not null and `inventory.core` is in `c.features`. A **stock item** is a product whose `kind` is not
`service` (part 16's rule).

- `checkOrderStock`: stock on and some line has a stock item: `deliver_to` set
  (`warehouse_required`), a set-up warehouse (`not_warehouse`) of the order's entity (`entity_mismatch`);
  each stock line's `unit`, when set, equals the product's `unit` (`unit_mismatch`).
- `receiptStock`: stock on and some receipt line's product is a stock item: the receipt's `warehouse`
  set (`warehouse_required`), set up, of the order's entity; then D19 with `createMoveInChange` and
  `postMoveInChange` (`InventoryCtx.person` false, the caller's store, the receipt's actor and request
  id); the stock move's lines read back (`readChildren` of the move-line type by move) and each line's
  `value` mapped by `source_line_id`; returns the move id, the values and the move's events. Refusals of
  part 16 pass through as `ValidationError`s at their paths (`no_rate` at `exchangeRate`).
- `reverseReceiptStock`: when the receipt has a `stock_move_id`: `reverseMoveInChange(c, { id: <move>,
  date: <today in the entity's time zone> })` (D20); the values taken out are the original lines'
  values.
- `stockItems`: the products named, read by system read, whose `kind` is not `service`, when stock is
  on; else empty.
- Part 16's `reverse.ts`: `reverseMoveInChange(c: StockChangeCtx, { id, date? }): Promise<{ id: string;
  events: OutboxEvent[] }>` split out of `reverseStockMove`, which keeps its signature and behaviour.
- Procedures (`purchasing-stock.ts`; feature `purchasing.stock`, "Goods receipts post stock, reorder
  suggestions"):

| Procedure | Who, effect | Input | Output |
| --- | --- | --- | --- |
| `purchasing.suggestions.list` | member, read | `{ warehouseId?, legalEntityId? }` | `{ rows: { warehouseId, productId, onHand, minimum, reorderQuantity, onOrder, suggested, supplierId \| null, price: Money \| null }[] }` (at most 1,000) |
| `purchasing.suggestions.createOrders` | create on the order and line types, change | `{ items: { warehouseId, productId, quantity, supplierId }[], commandId }` (1 to 500) | `{ orderIds: string[] }` |

  `list` reads through `ctx.store`: balances `below_minimum = true` (part 16), the live reorder rules of
  their pairs (the highest minimum and its reorder quantity), placed order lines with `open_quantity >
  0` of those products and warehouses (summed), the products (`default_supplier`, `purchase_price`);
  `suggestQuantity`. A balance the caller cannot read is not listed. `createOrders`: one change with
  `claimCommand`; per (supplier, entity of the warehouse, warehouse) a draft order through `ctx.store`
  (currency the supplier's `supplier_currency`, else the price's currency, else the entity's base; lines
  at the product's `purchase_price` in that currency, else `price_currency` at that item), validation of
  warehouses (`not_warehouse`) and suppliers (`not_supplier`).
- Block `purchasing.suggestions` (feature `purchasing.stock`): the rows, a check per row, editable
  quantity and supplier, "Create draft orders". Template: page "Reorder suggestions" in "Purchasing"
  (`feature: 'purchasing.stock'`); `roles.json`: `warehouse` reads orders and their lines and creates,
  updates (drafts) and posts receipts `when` `warehouse in [user.orgUnitsBelow]`, with every
  `financial` field hidden.

### 4.10 T17W: workflows

- Step type `purchasing.post` (`packages/workflow/src/steps/purchasing-post.ts`, a line in its index;
  schema `{ type: 'purchasing.post'; target: { kind: 'trigger' } | { kind: 'var'; name: string } }`;
  feature `purchasing.workflows`, "Workflows can place orders and post receipts and supplier
  invoices"; refs the three document types). Runner `packages/server/src/workflows/steps/purchasing-post.ts`:
  by the target's type, `placeOrder`, `postReceipt` or `postPurchaseInvoice` with `ctx.principal`'s store
  and actor, `expectedVersion` the stored one, `commandId: ctx.stepRun.command_id`; outcomes posted, or
  failed with `not_found`, `forbidden`, `wrong_type` or the validation code; a transient error throws.
  Form `packages/builder/src/workflows/steps/purchasing-post.tsx`. If T15W or T16W merged first, the three
  files follow their layout.
- `templates/crm/objects/purchasing_workflows.json` (both `enabled: false`): "Approve and place order"
  (button trigger on `purchase_order`; an approval step to the role `admin`; on approval
  `purchasing.post` on the trigger; on rejection a `notify` to the person who started it), "Supplier
  invoice blocked" (record trigger on `purchase_invoice` `updated` with `fields: [<payment_block>]` and
  `when` `payment_block = TRUE`; `notify` to the role `finance` with the record).

### 4.11 T17E: sending orders

- Template `templates/crm/objects/purchasing_print.json`: a print page "Purchase order" (T10A's format:
  root `print.document`, the record type `purchase_order`, header with the entity's name and address,
  the supplier's name and address, number, dates, deliver-to; a `print.lines` table over
  `purchase_order_line`: description, quantity, unit, unit price, discount, net; the net total), page id
  made once with `newId()`; `company.json`: `order_email` (email).
- `packages/server/src/purchasing/send.ts`: `sendOrder(ctx, { id, commandId, to?, message? })`:
  readable, `post` allowed, `posted` (`not_placed`); recipient `to`, else the supplier's `order_email`,
  else its `billing_email` (read through `ctx.store`; none: `no_recipient`); one change with
  `claimCommand` and `enqueueJob('purchasing.order.send', { orderId, userId, to, message, pageId })`;
  returns `{ queued: true }`. Job `purchasing.order.send` (queue `pdf`, feature `purchasing.send`):
  `renderDocumentPdf` as `userId` with the template's page (or the page a tenant set in its place:
  `findTemplate(config, pageId, 'print.document')`), `strict: true`; `sendEmail` (T09C: `tenant: { id,
  audience: 'external', kind: 'purchase_order', ref: { kind: 'purchase_order', id } }`, the PDF
  attached as `<number>.pdf`, subject and text from the catalog with the person's message,
  `idempotencyKey` the job's); on `sent`, one change writes `sent_at` (an operational column) and the
  audit `purchasing.order.sent { to }`; a `PrintStrictError` or a refusal notifies the person (kind
  `purchasing.send_failed`) and ends; `EmailSendError` with `transient` throws.
- Procedure `purchasing.orders.send` (`purchasing-send.ts`; action `post`, change; feature
  `purchasing.send`, "Placed purchase orders are e-mailed to the supplier"); the "Send" button in
  `purchasing.summary`.

### 4.12 Staff-only code

None. Staff switch the keys and apply the upgrade with the tools that exist.

## 5. Isolation, sign-in and permissions

Sign-in does not change. No grant key changes. New: ten tenant tables (seven typed), two trigger
functions; system writes and reads of record tables from server code, including operational columns
of order lines; named actions `post`, `pay`, `approve` on new types; two jobs; three ledger sources
(T17L); a stock posting inside a receipt's change (T17S); a send job (T17E).

**K1 cases** (inputs in `packages/server/test/isolation-inputs/purchasing.ts`, cases in
`packages/server/test/isolation/part-17.test.ts`; A attacks, B is the victim):

| # | Track | Case |
| ---: | --- | --- |
| 1 | T17O | Row factories for the four typed tables (the table-driven suite proves A cannot read, insert, update or delete B's rows) |
| 2 | T17O | Every `purchasing.orders.*` and `purchasing.receipts.*` procedure in A with B's ids: `NOT_FOUND`, the same answer as for a random id; B unchanged |
| 3 | T17O | A draft order in A whose supplier is B's company or whose line names B's product: placing refused `unknown_supplier` or `unknown_product` |
| 4 | T17O | A receipt in A whose `order` is B's order: `fromOrder` `NOT_FOUND`, posting `unknown_order`; a receipt line naming B's order line: `order_line_mismatch`; as the client role, a line naming B's receipt: `DOCUMENT_PARENT`; B's order lines unchanged |
| 5 | T17O | `document_line_guard_op`: as the client role in A, B's order lines are invisible; on A's own placed order, an update of an operational column without the setting and of any other column with it is refused |
| 6 | T17O | Job `purchasing.recalc` run with A's event naming B's order id: nothing of B read or written (`tenant job purchasing.recalc`) |
| 7 | T17O | Counters: A and B with the same patterns; placing and posting in A do not advance B's series |
| 8 | T17I | Row factories for the three typed tables, `purchasing_payments`, `purchasing_settings`, `purchasing_tax_codes` |
| 9 | T17I | Every `purchasing.invoices.*`, `purchasing.payments.*`, `purchasing.settings.*`, `purchasing.taxCodes.*` procedure in A with B's ids: `NOT_FOUND`; B unchanged |
| 10 | T17I | An invoice line in A linking B's order line: `unknown_order_line`; a credit note in A whose `credits` names B's invoice: refused; B's posted invoice with the same supplier number does not make A's `duplicate_supplier_invoice`; `setKind` in A with B's tax code id: `NOT_FOUND` |
| 11 | T17I | Job `purchasing.recalc` with A's event naming B's invoice id: nothing of B read or written |
| 12 | T17S | `suggestions.list` in A never lists B's balances, rules or order lines; `createOrders` in A with B's warehouse or product: refused; a receipt in A whose warehouse is B's unit: `not_warehouse`; A's stock move and B's balances unchanged |
| 13 | T17L | The sources `purchase_invoice`, `supplier_payment`, `supplier_payment_void` run by `ledger.autopost` with A's event naming B's ids: `load` returns null; no entry and no posting row in A or B |
| 14 | T17W | The step `purchasing.post` in A whose target is B's document: the step fails `not_found`; B unchanged |
| 15 | T17E | `purchasing.orders.send` in A with B's order id: `NOT_FOUND`; job `purchasing.order.send` with A's payload naming B's order: nothing read, rendered or sent (`tenant job purchasing.order.send`) |

**K2 cases** (`packages/permissions/test/matrix/part-17.test.ts`):

1. (T17O) `place`, `close`, `cancel` without the action `post`: `FORBIDDEN`; with it but without read:
   `NOT_FOUND`; `receipts.post` and `reverse` without `post` on the receipt type: `FORBIDDEN`; every
   procedure with its feature off: `NOT_FOUND`.
2. (T17O) `records.update` or `remove` of a placed order or its line, a posted receipt or its line:
   `VALIDATION` `document_posted`; values for system and operational fields are dropped; the same with
   the system policy.
3. (T17O) A tenant draft that adds a type on `rt_purchase_order_line` or tombstones the template's
   `received_quantity` field: `invalid_storage` or `invalid_column`, publish refused.
4. (T17O) A role whose rules hide `financial` fields: `orders.calculate` `FORBIDDEN`; posting a receipt
   succeeds and the returned row has no `financial` field; `fromOrder` by a role without create on the
   receipt type: `FORBIDDEN`.
5. (T17I) `invoices.post`, `credit` without `post`; `payments.record`, `void` without `pay`; `release`
   without `approve`: `FORBIDDEN`. `settings.set`, `taxCodes.setKind`, `taxCodes.installStarter` without
   `customize`: `FORBIDDEN`.
6. (T17I) A role whose rule hides the company's `country`: posting leaves `supplier_country` empty and is
   refused `supplier_country_required`; `calculate` and `payments.list` for a role that cannot see
   `total` or `paid_amount`: `FORBIDDEN`.
7. (T17S) The `warehouse` role posts a receipt only for an order delivered to its units (`FORBIDDEN`
   otherwise) and sees no `financial` field; `createOrders` without create on orders: `FORBIDDEN`.
8. (T17W) A workflow running as a role without `post`: the step fails `forbidden`.
9. (T17E) `send` without `post`: `FORBIDDEN`; a field of the print page hidden from the person: the job
   stops with `print_hidden_field` and sends nothing.

**What the independent reviewer must examine** (an agent that did not see the work; Fable at `high`,
`docs/REQUIREMENTS.md` section 12):

1. (T17O) `1700`: every refusal of `document_line_guard_op` against a statement that tries it, the
   `current_user` test for deletes, the row-security reads of the parent, the operational exception
   only while the parent is `posted` and only with the setting.
2. (T17O) `1701`, `1702`: grants, triggers and their column arguments against the registry,
   `tenant_fn.protect` on each table.
3. (T17O) `orders.ts`, `receipts.ts`, `recalc.ts`: action checks against the stored document, the
   supplier and products through the caller's store, locks in one order, every write a system write in
   one change, the job's type filter; the permissions.md §6.1 additions.
4. (T17I) `1710` to `1713`; `invoices.ts`, `payments.ts`, `tax-codes.ts`: the supplier's data through the
   poster's store, order lines read only in locked orders of the same tenant, the payment block, the
   duplicate check, `code_in_use`.
5. (T17S) `stock-hooks.ts` and part 16's split `reverse.ts`: stock written only inside the receipt's
   change, warehouses of the same entity, the system reads of products, `reverseStockMove` unchanged;
   `suggestions` only through the caller's store.
6. (T17L) the three source files: system reads only of their event's document in their own tenant; the
   rules against 4.7; the `vat_role` change against part 18's sales rules.
7. (T17W, T17E) the step runner uses only the run's principal store; the send job renders as the person
   with `strict`, reads only its own tenant's order.
8. Every changed frozen clause of section 6 against the code.

## 6. Frozen contract clauses changed

Each change is made by the step that needs it, which runs `pnpm contract:record` and appends its
`- CONTRACT` line to `docs/DECISIONS.md`; its review report names the file; `node tools/checks/frozen.mjs
--reviewed` passes at the track's end.

| Track | File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- | --- |
| T17O | `docs/contracts/records.md` | §6.10 (as T15D numbered its document clauses) | "… Operational columns of a line table registered with them change only by system writes while the document is posted; a line of a reversed document never changes." | D5, D6 |
| T17O | `docs/contracts/tenancy.md` | §1.4 | `rt_purchase_order`, `rt_purchase_order_line`, `rt_purchase_receipt`, `rt_purchase_receipt_line`: no `DELETE`. | D2 |
| T17O | `docs/contracts/permissions.md` | §6.1, §6.2 | Three more importers of `@erp/records/system`: `packages/server/src/purchasing/orders.ts`, `receipts.ts`, `recalc.ts`; `system-importers.allow.json` with them. | D2 |
| T17I | `docs/contracts/tenancy.md` | §1.4 | the three invoice tables and `purchasing_settings`, `purchasing_tax_codes`: no `DELETE`; `purchasing_payments`: `SELECT, INSERT, UPDATE`. | 3.2 |
| T17I | `docs/contracts/permissions.md` | §6.1, §6.2 | Two more importers: `purchasing/invoices.ts`, `purchasing/payments.ts`. | 4.4 |
| T17S | `docs/contracts/permissions.md` | §6.1, §6.2 | One more importer: `purchasing/stock-hooks.ts`. | D19 |
| T17L | `docs/contracts/permissions.md` | §6.1, §6.2 | Three more importers: `ledger/sources/purchase-invoice.ts`, `supplier-payment.ts`, `supplier-payment-void.ts`. | D22 |

If T15D numbered its clauses differently, the step uses the merged number. No frozen test is expected to
change.

## 7. What people using the app notice

At each release: nothing. The migrations add empty tables and one unused trigger function; no key is on;
no template object arrives before staff apply the upgrade.

With `purchasing.orders` on and the upgrade applied: a "Purchasing" section with Purchase orders, Goods
receipts, On order and Suppliers; companies can be marked as suppliers; a product shows its open order
lines. A placed order cannot be edited; the screen offers Close and Cancel. A receipt is one click from
the order. With `purchasing.invoices`: Supplier invoices and To pay; Settings gains Purchasing. A posted
supplier invoice cannot be edited; it is corrected by a credit note; an invoice that does not match its
order is posted but blocked for payment until released. With `purchasing.stock`: posting a receipt puts
the goods in stock in the same moment, and Reorder suggestions lists what to order. With T17L and part
18's automatic posting on, each supplier invoice and payment appears in the general ledger a few seconds
later, or on "Unposted documents" with the reason. With T17V, the Swedish VAT report fills its purchase
boxes. With T17E, a placed order is e-mailed to the supplier with its PDF.

Kept small by: no stored data changed; no interruption; blocks and the settings page lazily loaded (K6);
the recalc job returns at once for other types; a posting locks its own document and the orders it
touches, one transaction per document.

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

No outside service is added (T17E uses T09C's sender and T10A's renderer, with their own stand-ins). Two
vendor details are written from memory: the purchase boxes of Skatteverket's VAT return (D24, T17V) and
the Swedish purchase codes (T17P). Each builder checks them against Skatteverket's published form SKV
4700 and its guidance when they can be reached, else keeps them and adds the line below.

Lines (each marked with its track, written by that track's documents step):

- T17O, section 1 (owner decisions): "Decide which plans get `purchasing.orders` (and
  `purchasing.invoices`, `purchasing.stock`, `purchasing.workflows`, `purchasing.send`), then apply the
  CRM upgrade that carries purchasing."
- T17I, section 1: "Have an accountant confirm the purchase VAT codes (`packages/purchasing/src/starter.ts`),
  the self-assessment of reverse charge from the rate of the domestic code of the same class, and the
  rule that accepts a supplier's stated VAT within one minor unit per line."
- T17L, section 1: "Have the same accountant confirm the purchase postings: payables, expense or goods
  received not invoiced, price variance, input VAT and self-assessed VAT (`packages/ledger/src/rules/purchase.ts`)."
- T17V, section 1, only when the form could not be reached: "Check the purchase boxes 20 to 24, 30 to 32,
  50 and 60 to 62 of `swedishVatBoxes` against Skatteverket's form SKV 4700."

## 9. Tests and measurements

| Track | Suite | Proves |
| --- | --- | --- |
| T17P | `packages/purchasing/test/` | every rule of 4.1 on at least 90 fixed cases, in both test environments; KP1 |
| T17O | `packages/db/test/documents/purchasing-guards.test.ts` | the line guard with operational columns (every rule of `1700`); placed orders and posted receipts refuse every other change as the client role |
| T17O | `packages/server/test/purchasing/` | placing, closing, cancelling (every refusal); receipts from an order, posting, reversal (every refusal, `over_receipt`, `already_invoiced`); recalc; `consistency.test.ts` (KP3); `concurrency.test.ts` (KP4); `post-latency.test.ts` (KP2); upgrade test |
| T17O | `packages/blocks/test/purchasing/`, `e2e/purchasing.spec.ts` | the blocks; an order placed, received in two receipts, a receipt reversed, the order closed; the pages in the accessibility scans |
| T17I | `packages/server/test/purchasing/invoices/` | posting (every refusal, each tax case of D16, stated VAT within and beyond tolerance, a foreign currency, matching of each policy with flags, GRNI clearing with crafted stock values, `duplicate_supplier_invoice`); credit notes; release; payments; settings; tax kinds; KP3 and KP5 extended; upgrade test |
| T17I | `e2e/purchasing-invoices.spec.ts` | an invoice from an order, a blocked invoice released and paid, a credit note |
| T17S | `packages/server/test/purchasing/stock/` | a receipt posts a stock move at the order price (and a foreign-currency one); a reversal takes it back; refusals pass through; suggestions; KP6 |
| T17L | `packages/ledger/test/rules/purchase.test.ts`, `supplier-payment.test.ts`, `packages/server/test/ledger/sources/purchasing.test.ts` | each booking, each tax case, credit notes, payments with exchange differences, settlement, voids, repeated events, unmapped roles, the `vat_role` rule; KP7 |
| T17V | `packages/ledger/test/vat-purchase.test.ts`, `packages/server/test/ledger/vat-purchase.test.ts` | every purchase box; KP8 |
| T17W | `packages/server/test/workflows/purchasing-post.test.ts` | the step on each document type; the template workflows |
| T17E | `packages/server/test/purchasing/send.test.ts` | a send, a repeated command, no recipient, a strict refusal, a transient error retried |
| all | `isolation/part-17.test.ts`, `matrix/part-17.test.ts` | section 5 |

KPIs of the part: K1 0 leaks, every new table, procedure, job and ledger source covered (T17O, T17I, T17S,
T17L, T17W, T17E). K2 100 % (same tracks). K3 not worse than `main`. K4 0 failed requests (T17O, T17I add
migrations). K5 unchanged. K6 not worse. Part KPIs:

- **KP1** purchasing arithmetic: 100 % of fixed cases and of 3,000 generated sequences (receipts,
  reversals, invoices and credits on one order line, at random prices and rates) against a slow reference
  with exact fractions: equal line states, GRNI of a fully received and fully invoiced line exactly 0, Σ
  `grni` = `received value − GRNI left` at every step (T17P).
- **KP2** posting latency: placing an order of 50 lines, posting a receipt of 50 lines and (T17I) a
  supplier invoice of 50 linked lines: p95 at most 800 ms each on the build machine over 100 runs.
- **KP3** order consistency: after every server test of T17O and T17I, every order line's
  `received_quantity` equals Σ the quantities of its posted, not reversed receipt lines, its
  `invoiced_quantity` equals Σ posted invoice-line quantities minus Σ posted credit-line quantities, and
  `open_quantity = max(0, quantity − cancelled − received)`: 0 differences.
- **KP4** concurrency: 100 parallel receipt postings and (T17I) 100 invoice postings against the lines of
  one order, some beyond what is open: no line ever over-received or over-invoiced beyond the rules,
  final counters equal a sequential replay of the accepted ones, no deadlock error.
- **KP5** payables consistency: every posted supplier invoice's `open_amount` = `total − credited_amount −
  Σ live payments`: 0 differences after every T17I server test.
- **KP6** stock and purchasing agree: after a sequence of receipts, reversals and invoices with inventory
  on, every order line's `received_value_base` = Σ `stock_value` of its posted, not reversed receipt lines
  = Σ the values of the stock entries of those receipts' moves; Σ `grni_base` of a fully received and
  invoiced line = its `received_value_base` (T17S).
- **KP7** ledger and purchasing agree: after a mixed sequence (invoices in two currencies, a stated VAT
  adjusted, self-assessed lines, credit notes, payments, a void), per entity: the `payables` account's
  movement = Σ invoice `total_base` − Σ credit `total_base` − Σ payments' cleared base ± settlements;
  input VAT movement = Σ `tax_base` + Σ `self_tax_base`; every closed invoice leaves 0 on `payables` in
  base currency for its supplier (T17L).
- **KP8** purchase VAT boxes: every box of D24 on fixed cases; box 49 equals the VAT accounts' movement in
  a mixed period of sales and purchases (T17V).
- **KS** (T17E) send once: a repeated `commandId` and a repeated job delivery send one e-mail.

Each spec names its acceptance commands; the common form is
`pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`
with the suites that apply to the track.

## 10. Interfaces other parts rely on

Stable from the merge of the named track.

**For part 18 (accounting), from T17I and T17L.** Part 18's design (section 10) expects these.

- Events after the commit: `purchasing.invoice.posted { typeId, id, kind, legalEntityId }` (kind
  `invoice` or `credit_note`), `purchasing.payment.recorded { id, documentId }`,
  `purchasing.payment.voided { id, documentId }`.
- Posted supplier invoice data (system reads of `rt_purchase_invoice` and its line tables): header
  `legal_entity_id`, `invoice_date`, `supplier_id`, `supplier_vat_number`, `currency`, `exchange_rate`,
  `kind`, `credits_id`, `total_base` (what is owed: Σ `taxable_base` + Σ `tax_base`), `open_amount`;
  lines `net_base`, `tax_code`, `supply`, `booking`, `grni_base`, `variance_base`, `product_id`, the
  `extra` field `account`; tax rows `tax_code`, `purchase_kind`, `taxable_base`, `tax_base`,
  `self_tax_base`. The lines' `net_base` of one code add up to that row's `taxable_base`; for a grni line
  `grni_base + variance_base = net_base`. Credit notes are positive amounts with `kind = 'credit_note'`.
- Payments: `tenant.purchasing_payments` (amount in the invoice's currency, `paid_on`, voided rows kept).
- Account roles used (all in part 18's `ACCOUNT_ROLES`): `payables`, `purchases_goods`, `purchases_services`,
  `grni`, `purchase_variance`, `input_vat`, `output_vat`, `bank`, `card`, `cash`, `other_payment`,
  `fx_gain`, `fx_loss`; tax accounts `input`, `reverseInput`, `reverseOutput` of
  `tenant.ledger_tax_accounts`. None is added.
- Rules `rules/purchase.ts` (`purchaseEntry`), `rules/supplier-payment.ts` (`supplierPaymentEntry`,
  `payableSettlementLine`); sources `purchase_invoice`, `supplier_payment`, `supplier_payment_void`;
  entry kinds `purchase_invoice`, `purchase_credit`, `supplier_payment`, `supplier_payment_void`;
  `ledger_postings.document_id` the supplier invoice and `receivable_base` the signed effect on the payable
  (positive: more owed).
- `vat_role`: lines with a tax code on accounts that are neither `bs.vat.*` nor income are
  `purchase_base` (D23, T17L). Purchase kinds: `tenant.purchasing_tax_codes`; `VatFigure.purchaseKind`
  and the purchase boxes of `swedishVatBoxes` (T17V).
- Period area `purchases` for receipts, supplier invoices and payments; `purchase_orders` for orders.

**For part 16 (inventory), from T17O and T17S.** Stock moves created by receipts have kind `receipt`,
reason `purchase`, `source_type_id` the receipt type, `source_id` the receipt, each line `source_line_id`
the receipt line, `reference` the receipt's number. Incoming quantities: placed order lines with
`open_quantity > 0`, by `product_id` and `warehouse_id` (index `rt_purchase_order_line_open_idx`).
`reverseMoveInChange` in `packages/server/src/inventory/reverse.ts` (T17S).

**For other parts.** Types by table: `rt_purchase_order` (key `purchase_order`), `rt_purchase_order_line`
(`purchase_order_line`), `rt_purchase_receipt` (`purchase_receipt`), `rt_purchase_receipt_line`
(`purchase_receipt_line`), `rt_purchase_invoice` (`purchase_invoice`), `rt_purchase_invoice_line`
(`purchase_invoice_line`), `rt_purchase_invoice_tax` (`purchase_invoice_tax`); `purchasingTypes(schema)`.
Functions `placeOrder`, `postReceipt`, `postPurchaseInvoice` (the step of T17W, the AI actions of part 13
through `workflows.start`). Events `purchasing.order.placed`, `.closed`, `.cancelled`,
`purchasing.receipt.posted`, `.reversed`, `purchasing.invoice.released`. Portals (part 20) may show a
supplier its orders through ordinary record rules; nothing here assumes it.

**Names.** Feature keys, procedures, events, jobs and audit actions start with `purchasing.`; catalog
namespace `purchasing`; block types `purchasing.lines`, `purchasing.summary`, `purchasing.payments`,
`purchasing.suggestions`; step type `purchasing.post`; record types `purchase_*`; package
`@erp/purchasing`; role `purchasing`; notification kind `purchasing.send_failed`; e-mail kind
`purchase_order`.

**Assumed about parts not merged.**

- T15D (`docs/design/part-15.md` 3.2, 4.4, 10): the registry with `operational` on any column,
  `documentTypeOf`, `fieldOfColumn`; `document_guard`, `document_line_guard`, `period_guard`,
  `period_open`; `lockDocument`, `readChildren`, `writeSystemColumns` (accepting operational columns of a
  line whose document is posted, which the guard of D6 then allows; if the merged helper refuses, the step
  of T17O that needs it extends `documents.ts` by that one case, with a test), `insertSystemRows`,
  `replaceSystemRows`, `takePostingNumber`; `autoNumber.at: 'post'`; `assertPeriodOpen`; the store's map of
  database errors; how T15I fills a draft's empty user fields at posting.
- T15I: `company.json` with `country`, `vat_number`, `billing_email`, `payment_terms_days`; `product.json`
  with `kind`, `unit`, `unit_price`, `tax_code`; `invoicing_pages.json` with the Product page; roles
  `finance`, `sales`, `viewer`, `admin`; the shape of `packages/server/src/invoicing/` (posting, payments,
  `invoicingTypes`) as the model.
- T15K, T15T: `taxCodesAt(db, day)` with `applies_to`, `category`, `rate_class`, `country`, `rate`; the
  server function that creates a tax code (with its first rate) behind `finance.tax.codes.create`;
  `lineNet`; `CURRENCY_CODES`; `isEuCountry`.
- Part 14: `getEntity` (with `country`, base currency, time zone), `lockEntityCurrency`, `rateSourceFor`,
  `convertAmount`, `{FY}` with `perFieldId`.
- T12D: `TypeRule.actions`, `store.allows(typeId, action, recordId?)`, an absent key never allows; T12B,
  T12C: `orgUnit` fields, `user.orgUnitsBelow`; field tags (`financial`).
- T03: `claimCommand`, `completeCommand`, history, the `attachment` field. T02A: `defineJob`, `onEvent`,
  `enqueueJob`, queues `interactive` and `pdf`, `runJobsUntilIdle`, a K1 case per job.
- T16C (for T17S): `inventoryTypes`, `InventoryCtx`, `StockChangeCtx`, `createMoveInChange`,
  `postMoveInChange`, `reverseStockMove`, `warehouseSettings`, balances with `below_minimum`, reorder rules,
  as `docs/design/part-16.md` section 10.
- T18P, T18L, T18A (for T17L), T18V (for T17V): `AccountMap`, `RuleResult`, `EntryLine`, `mergeLines`,
  `checkEntry`, `ACCOUNT_ROLES`; `createSystemEntry`, `reverseSystemEntry`, the `vat_role` assignment in
  posting; `defineLedgerSource`, `LedgerSource`, `loadAccountMap`, `ledger_postings` with `document_id`
  and `receivable_base`, the `prior` rows passed to `build`; `VatFigure`, `swedishVatBoxes`, `vatReport`;
  as `docs/design/part-18.md` 4.1 to 4.5 and 10.
- T08B, T08E (for T17W): `defineStepType`, `defineStepRunner`, `StepContext.principal`,
  `stepRun.command_id`, the template workflow format with approval steps and `fields` filters.
- T10A, T09C (for T17E): `renderDocumentPdf`, `findTemplate`, `PrintStrictError`, the print page format with
  `print.document` and `print.lines`; `sendEmail` with `tenant.kind`, attachments, `idempotencyKey`,
  `EmailSendError`. If T09C's kinds are a closed list, T17E adds `purchase_order` to it.
- T11F (if merged): T17O and T17I add `purchasing_payments` to `RETAINED_ON_DELETION`, and
  those of their typed tables that are no document table or line table of one: these the registry
  keeps without an entry (T15D, step S5a; `docs/HOWTO.md`, "Add a document table", point 6). T12I (if merged): the template marks `purchase_invoice` and its lines
  `retainOnErasure: true`. Each is rule 10 of `autobuild/CHAIN.md`, not a need.

If an assumption does not hold when a step starts, the step uses the merged name and keeps the behaviour
described here; if the behaviour is missing, it stops and reports.

## 11. Corrections

- `autobuild/tracks.json`: replace `T17` (11 steps, needs T16C) by eight tracks:
  - `T17P`, part 17, "Purchasing package (matching, GRNI clearing, purchase VAT)", groups "M4: package
    @erp/purchasing", `needs: []`, 9 steps.
  - `T17O`, part 17, "Purchase orders and goods receipts", groups "M4", `needs: ["T15I", "T17P"]`, 24
    steps.
  - `T17I`, part 17, "Supplier invoices, matching and supplier payments", groups "M4", `needs: ["T17O"]`,
    26 steps.
  - `T17S`, part 17, "Goods receipts into stock and reorder suggestions", groups "M4, M3", `needs:
    ["T17O", "T16C"]`, 12 steps.
  - `T17L`, part 17, "Purchases in the general ledger", groups "M4, M5", `needs: ["T17I", "T18A"]`, 9
    steps.
  - `T17V`, part 17, "Purchase boxes of the Swedish VAT return", groups "M4, M5", `needs: ["T17I",
    "T18V"]`, 6 steps.
  - `T17W`, part 17, "Purchasing in workflows", groups "M4, F5", `needs: ["T17I", "T08E"]`, 6 steps.
  - `T17E`, part 17, "Purchase orders printed and e-mailed", groups "M4, F7, F15", `needs: ["T17O",
    "T10A", "T09C"]`, 7 steps.
  99 steps in place of 11. Branches `claude/final-build-t17p`, `-t17o`, `-t17i`, `-t17s`, `-t17l`, `-t17v`,
  `-t17w`, `-t17e`. T17P starts today.
- `T17` needed `T16C`; only T17S does. The core (T17O, T17I) needs T15I, so purchasing runs beside
  part 16 instead of behind it.
- `docs/plan/BUILD_ORDER.md`, part 17: "Needs first" is L2 and M2's types (T15I), M3 only for the stock link
  (T16C, for T17S), M5 for its ledger postings and VAT boxes (T18A, T18V), F5 for workflows (T08E), F7 and
  F15 for sending orders (T10A, T09C). What you can do: "Purchase orders, goods receipts into stock,
  supplier invoices matched against orders, supplier payments, purchase VAT and its ledger postings."
  Size about 9 thousand lines of code and 8 thousand of tests, 99 steps (table: 11), because part 18 gave
  this part supplier invoices, payments and purchase VAT, and the part holds a pure package, seven typed
  tables with guards and concurrency proofs, a stock link, three ledger sources and eight track closings.
- `docs/plan/ROADMAP.md`, M4: "Purchasing" includes supplier invoices with three-way matching, supplier
  payments and purchase VAT (part 18's section 10 leaves them here). "Needs first M3, F5" becomes "L2, M2's
  types; M3 for stock receipts; F5 for workflows; M5 for ledger postings".
- `docs/design/part-16.md` section 10 ("For part 17"): part 17's core does not need T16C; T17S adds
  `reverseMoveInChange` to `packages/server/src/inventory/reverse.ts` (D20). Its correction "`T17`: needs
  `T16C`" now holds for T17S only.
- `docs/design/part-15.md` section 10 ("reverse charge on purchases is part 17's to add as a reason"): done
  with a purchase kind per tax code in `tenant.purchasing_tax_codes` and `determinePurchaseTax` in
  `@erp/purchasing`, not as a reason of `determineTax` (D16).
- `docs/design/part-18.md`: `VatFigure` gains `purchaseKind` and T18V's report reads the kinds (T17V, D24);
  the `vat_role` rule of D17 also gives `purchase_base` to taxed lines on liability and equity accounts
  (T17L, D23). Part 18's tracks need nothing of part 17.
- `docs/plan/DATA_MODEL.md` (for whoever next edits it): the purchasing tables of section 3.
- `autobuild/audit/code-facts-and-contracts.md`, row M4: frozen clauses are records §6.10, tenancy §1.4,
  permissions §6.1 and §6.2 (section 6), not "None beyond L2".

## Country packs re-cut (9 December 2026)

Owner decisions of 9 December 2026, afternoon, and its correction (`docs/DECISIONS.md`;
`docs/REQUIREMENTS.md` section 7): accounting adapts to the country through country packs
(`docs/design/part-14.md`, "Country packs re-cut", P1 to P12); tax codes, their rates and purchase kinds
come only from the pack; no tenant-entered rate or kind; US vendors may be flagged for Form 1099-NEC with
yearly totals. The full track table is in `autobuild/designs/recut-country-packs.md`.

| Track | Change | Steps |
| --- | --- | ---: |
| T17P | no `starter.ts`; purchase codes are Sweden-pack data (U5) | 9 |
| T17O | unchanged | 22 |
| T17I | no `1713_purchasing_tax_codes.sql`, no `setKind`, no `installStarter`; `purchaseCodesAt` over pack codes; `requirePack`; US regime without purchase VAT (U5, U6) | 24 |
| T17L | tax accounts by pack and code (T18A); a US invoice books no input VAT (U6) | 9 |
| T17V | **removed**: the purchase boxes are Sweden-pack data (T14S), the report reads kinds from pack codes and the purchase fixtures are proven in T18V (U5) | 6 → 0 |
| T17N (new) | 1099 vendors and yearly 1099-NEC totals (U1 to U4); needs T17I, T14U; priority 2 | 8 |
| T17S, T17W, T17E | unchanged (priority 5) | 11, 6, 7 |

**U1. The 1099 flag is a supplier field.** Suppliers are companies with a flag (D3), so `company.json`
gains `form_1099` (boolean), `form_1099_box` (choice `nec`) and `us_tin` (text, at most 11 characters,
check `^(\d{2}-?\d{7}|\d{3}-?\d{2}-?\d{4})$`). The TIN is a field of the record, readable and writable
only by `admin` and `finance` through the template's field rule, so the record store removes it for
everyone else and no copy exists. Rejected: a separate tenant table for TINs (a copy of record data,
and a second rule to keep in step).

**U2. Yearly totals.** `purchasing.form1099.totals({ legalEntityId, year })` (feature
`purchasing.form1099`, member, read) in `packages/server/src/purchasing/form1099.ts`: through the
caller's store, the entity's supplier payments (`tenant.purchasing_payments` of T17I) whose `paid_on` is
in the calendar year, to suppliers with `form_1099` true, leaving out voided payments and methods in the
report's `excludeMethods` (`card`: reported by the card processor on Form 1099-K), refunds subtracting;
per supplier `total`, `payments`, `tin` (full when the caller reads `us_tin`, else `***` and the last four
characters, `null` when empty), `tinMissing`, `reportable` (`total >= form1099Threshold(pack, year)`).
Answers `not_in_pack` for an entity whose pack has no `vendor_1099` report (the Swedish one). Amounts are
the payments' base-currency amounts (USD for a US entity).

**U3. Isolation and permissions.** No new table. K1: the procedure in the isolation inputs; K2: the TIN
in full only for roles that read `us_tin` (Fable review: a sensitive field).

**U4. Thresholds and the human check.** The threshold is pack data (T14U): 60,000 minor units up to
2025 and 200,000 from 2026, as the builder of T14U confirms in the IRS instructions for Form 1099-NEC
when reachable; otherwise the `docs/HUMAN_TODO.md` line of part 14 P8. Filing, printing, 1099-MISC,
1099-K and W-9 collection are out of scope.

**U5. Purchase tax data moves to the pack.** D16 keeps its rules; only where the kind lives changes: the
fourteen Swedish purchase codes, with names, rates and `purchaseKind`, are data of the Sweden pack
(T14S), and `tenant.purchasing_tax_codes` is not built. `determinePurchaseTax` and `calculatePurchase`
(T17P) receive `PurchaseCode` values built by `purchaseCodesAt(db, legalEntityId, day)` (T17I) from
`taxCodesAt` (T15K). D24's boxes are the Sweden pack's return definition, evaluated by
`evaluateTaxReport` (`@erp/country-packs`); T18V passes each figure's `purchaseKind` and proves the
purchase boxes (T18VS05). The migration number `1713` stays unused. `PURCHASE_KINDS` of
`@erp/purchasing` must equal the vocabulary of `@erp/country-packs` (a test in T17I).

**U6. US purchases.** For an entity whose pack regime is `us_sales_tax`, a purchase line needs no tax
code, a stated supplier sales tax is added to the line's cost (no recoverable tax), no purchase tax row
is written, and T17L's rule books no input-VAT line. Use tax self-assessment is out of scope (listed
for later in `autobuild/designs/recut-country-packs.md`).

**Corrections.** `autobuild/tracks.json` (chain session): remove T17V; add T17N (part 17, priority 2,
needs T17I and T14U). Section 10: `tenant.purchasing_tax_codes` is not an interface any more; purchase
kinds are read with `purchaseCodesAt`.
