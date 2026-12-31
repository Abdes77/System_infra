# Spec of track T17I: supplier invoices, matching and supplier payments

Part 17 of `docs/plan/BUILD_ORDER.md`, the second half of work group M4 of `docs/plan/ROADMAP.md`:
supplier invoices and credit notes posted with purchase VAT (domestic and self-assessed reverse charge),
reconciled with the VAT the supplier stated, converted into the base currency, matched against purchase
orders (two-way or three-way, with tolerances), clearing goods received not invoiced at the value they
entered stock; a payment block on mismatches and its release; supplier payments; settings per legal
entity; the purchase kind of tax codes. The design is `docs/design/part-17.md` (D9, D11 to D18, sections
3.2, 3.3, 4.4, 4.5, 4.6, 5, 6, 7, 8, 9, 10); it holds the exact names and this spec points at them. Step
ids are `T17IS01` to `T17IS25`. Migrations: tenant `1710_purchasing_invoices.sql`,
`1711_purchasing_payments.sql`, `1712_purchasing_settings.sql` (`1713` is not built, re-cut of 9
December 2026). No online step. Branch `claude/final-build-t17i`. Needs: T17O (orders, receipts, the purchasing group, the
hooks, `@erp/purchasing` through T17P, and through T15I the document machinery, the pack tax codes of
T15K, T14K and part 14).

Re-cut of 9 December 2026 (country packs; `docs/design/part-17.md` section "Country packs re-cut (9
December 2026)", U5, U6): the purchase kind of a tax code is data of the entity's country pack (the Sweden
pack's purchase codes carry `purchaseKind`), so `tenant.purchasing_tax_codes`, `setKind` and
`installStarter` are not built; `purchaseCodesAt` reads the pack codes through T15K's `taxCodesAt`.
Posting calls `requirePack(ctx, entity, 'purchasing')`. For an entity whose pack regime is
`us_sales_tax`, purchases carry no recoverable tax: a tax code is optional (`tax_code_required` is not
raised), a supplier's stated sales tax is added to the line's cost, and no purchase VAT row is written.
A test proves `PURCHASE_KINDS` of `@erp/purchasing` equals the vocabulary of `@erp/country-packs`.

Words: a *supplier invoice* is a document of type `purchase_invoice`, kind `invoice` or `credit_note`;
*payables* is what is owed to the supplier (`total`, net plus the VAT the supplier charged); a *purchase
kind* marks a tax code as self-assessed (design words); *GRNI* is goods received not invoiced; a *stock
line* is an order line with a `received_value_base` (its goods entered stock, filled by T17S); the
*payment block* stops payments of an invoice that did not match its order until a person holding the
action `approve` releases it. *Admin* means a member holding the grant `customize`.

## Where the track starts

- From T17O: `rt_purchase_order`, `rt_purchase_order_line` with their operational counters,
  `rt_purchase_receipt*`; `packages/records/src/model/typed-tables/purchasing.ts`;
  `packages/server/src/purchasing/` (`context.ts` with null invoice members, `orders.ts` with
  `lockOrders`, `recalc.ts` and the job `purchasing.recalc`, `stock-hooks.ts` with `stockItems`); the
  contract group `purchasing` composed per file; the blocks `purchasing.lines`, `purchasing.summary` and the
  hook member `purchasing`; `purchasing_pages.json`, the role `purchasing`; the K1 and K2 files of part 17;
  `document_line_guard_op`.
- From T17P: `matchLine`, `matchStateOf`, `grniClearing`, `determinePurchaseTax`, `calculatePurchase`,
  `applyStatedTax`, `allocate`, `checkPayment`, `paymentStateOf`, `toInvoice`.
- From T15D, T15I, T15K, T15T and part 14 (through T17O): `lockDocument`, `readChildren`,
  `writeSystemColumns`, `insertSystemRows`, `replaceSystemRows`, `takePostingNumber`, `period_guard`,
  `assertPeriodOpen`; the shape of `packages/server/src/invoicing/post.ts`, `credit.ts`, `payments.ts` (and how
  it fills empty `due_date` and `buyer_*` at posting); `taxCodesAt(db, day)` and the server function behind
  `finance.tax.codes.create`; `lineNet`, `isEuCountry`; `getEntity`, `lockEntityCurrency`, `rateSourceFor`,
  `convertAmount`, `CURRENCY_CODES`; T03's `attachment` field.
- The planner compares every name above with the merged code; where one differs, the merged name is used
  and the behaviour of the design stays.

## Requirements

- **Q17.32 Tables.** `1710` to `1712` exactly as design 3.2 (columns, checks, indexes, triggers and their
  arguments, `purchasing_payment_guard`, the period guard on payments, grants, `tenant_fn.protect`);
  Drizzle descriptions, row factories, extras lines; the three typed tables in the registry; the
  trigger-argument test; tenancy.md §1.4 with a record line. As the client role: a posted invoice, its lines
  and tax rows refuse every change and delete; a payment refuses every change but voiding.
- **Q17.33 Feature key.** `purchasing.invoices` ("Supplier invoices, matching and supplier payments"), in no
  plan.
- **Q17.34 Template types.** `purchase_invoice.json` (`PI-{FY}-{seq:6}` at post, the `scan` attachment field),
  `purchase_invoice_line.json`, `purchase_invoice_tax.json`; the fields of design 4.6 in `company.json` and
  `product.json`; every declared column mapped; tags `financial`; ids made once with `newId()`; the template
  sound and published by `pnpm seed:templates`.
- **Q17.35 Contract.** `purchasing-invoices.ts` with the thirteen procedures of design 4.4, composed into the
  group `purchasing`.
- **Q17.36 Context.** `purchasingTypes` returns the invoice members when installed.
- **Q17.37 Settings.** `settings.ts` and `purchasing.settings.get`, `.set` (defaults without a row; checks of
  the columns; one change, audit `purchasing.settings.set`, event `purchasing.settings.changed`).
- **Q17.38 Purchase codes from the pack.** `tax-codes.ts` with `purchaseCodesAt(db, legalEntityId, day)`
  (the pack codes that apply to purchases, with `purchaseKind` and the rate on the day) and the procedure
  `purchasing.taxCodes.list` (member, read); no kind is set by a tenant and no code is installed (re-cut
  of 9 December 2026); US-regime entities as said above.
- **Q17.39 Calculation and recalc.** `calculateInvoice` and `purchasing.invoices.calculate` (design 4.4:
  through the caller's store; `FORBIDDEN` when `total`, `tax_total` or a line's `net_amount` is hidden); the
  invoice and invoice-line types join `purchasing.recalc` (lines' system columns, tax rows by
  `replaceSystemRows` keyed by tax code id, header totals, only what changed).
- **Q17.40 From an order.** `invoiceFromOrder` and its procedure (`toInvoice` per policy,
  `nothing_to_invoice`, `order_not_open`).
- **Q17.41 Posting.** `postPurchaseInvoice` and `purchasing.invoices.post`: every step, check and refusal of
  design 4.4 in its order (`purchasing_not_installed`, `archived_entity`, `unknown_supplier`, `no_rate`,
  `not_draft`, `CONFLICT`, `no_lines`, `invoice_date_required`, `supplier_number_required`,
  `duplicate_supplier_invoice`, `currency_mix`, `credit_exceeds`, `unknown_order_line`, `order_not_open`,
  `order_mismatch`, `product_mismatch`, `order_required`, `tax_code_required`, `unknown_tax_code`,
  `not_purchase_code`, the issues of `determinePurchaseTax` at `lines.<id>.tax_code`,
  `supplier_country_required`, `tax_mismatch` with the difference, `not_received` with `available`,
  `period_locked` in area `purchases`), orders locked in id order after the invoice, the writes and events
  of design 4.4; a repeated `commandId` returns the first answer.
- **Q17.42 Purchase VAT at posting.** Each case of design D16 (domestic supplier, EU goods, EU services,
  non-EU services, import, a chosen self-assessed code kept, exempt kept) with the self-assessed rate from
  the entity country's standard-category code of the same class; the stated VAT of D17 within and beyond
  one minor unit per line; base amounts per row and lines allocated to the row (Σ lines' `net_base` =
  row's `taxable_base`; `total_base` = Σ `taxable_base` + Σ `tax_base`).
- **Q17.43 Matching and booking.** Design D11, D12, D15 at posting: `match_issue` per line, `match_state`,
  `payment_block`; `grni_base` and `variance_base` of linked stock lines by `grniClearing` against the order
  line's `received_value_base` and `grni_cleared_base` (tests write these columns with crafted values, as
  T17S will); unlinked lines of `stockItems` and `returned` lines book `grni`; others `expense`; order lines'
  `invoiced_quantity`, `grni_cleared_base`, order headers' `invoice_state`.
- **Q17.44 Credit notes.** `creditPurchaseInvoice` and `purchasing.invoices.credit` (design D14, 4.4): the draft
  with `credits`, `credited_line` and order links set by a system write; posting lowers the invoiced
  quantities and runs the clearing with a negative quantity; `grni_base`, `variance_base` stored with the
  credit's sign turned; the credited invoice's amounts and `reversed` when fully credited.
- **Q17.45 Release.** `releasePurchaseInvoice` and `purchasing.invoices.release` (`not_blocked`; audit with the
  note; event).
- **Q17.46 Payments.** `payments.ts` and `purchasing.payments.list`, `.record`, `.void` (design 4.4:
  `payment_blocked`, `currency_mix`, `checkPayment`'s codes, the period guard, a reason to void; the
  invoice's `paid_amount`, `open_amount`, `payment_state`; events).
- **Q17.47 System importers.** permissions.md §6.1 and §6.2 and `system-importers.allow.json` with
  `packages/server/src/purchasing/invoices.ts` and `payments.ts`, with a record line.
- **Q17.48 Consistency, concurrency, latency.** KP2 (invoice posting), KP3 and KP4 extended to invoices and
  credit notes, KP5, at target.
- **Q17.49 Isolation and permissions.** K1 cases 8 to 11 and K2 cases 5 and 6 of design section 5; reviewer
  item 4 examined by an agent that did not see the work.
- **Q17.50 Blocks.** The hook member gains T17I's functions. The `invoice` variant of
  `purchasing.lines` and `purchasing.summary` (feature `purchasing.invoices`), the block
  `purchasing.payments` and their `docs/BLOCKS.md` lines are deferred to UI_DEFERRED.md (owner,
  9 December 2026).
- **Q17.51 Settings page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `apps/client/src/views/settings/purchasing.tsx` at `/settings/purchasing`
  with a menu line (design 4.5): settings per entity and the pack's purchase codes with their kinds
  (read only; re-cut of 9 December 2026).
- **Q17.52 Template pages and roles.** `roles.json` as design 4.6 (`post`, `pay`, `approve` for
  `admin` and `finance`). The pages "Supplier invoices", "Supplier invoice", "To pay" in
  `purchasing_pages.json` and the invoice button on the order page are deferred to
  UI_DEFERRED.md (owner, 9 December 2026).
- **Q17.53 Upgrade.** The upgrade test of T17O repeated for this upgrade (a tenant with its own changes to
  `company` and `product` keeps them and its data); the new types and roles arrive (the invoice pages, deferred with the screens, will appear only with the key).
- **Q17.54 Browser test.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/purchasing-invoices.spec.ts`: an invoice made from a received order
  and posted; an invoice above the order's price posted, blocked, payment refused, released,
  paid; a credit note; the pages in the accessibility scans; `minPassed` raised.
- **Q17.55 Measurements and rule 10.** `pnpm kpi:k3` not worse than at the start; `pnpm kpi:k4 --gate` with
  the four migrations; when T11F or T12I is merged, the three typed tables and `purchasing_payments` join
  `RETAINED_ON_DELETION` and `purchase_invoice` with its lines is marked `retainOnErasure: true`.
- **Q17.56 Documents.** `docs/ARCHITECTURE.md` (supplier invoices: VAT, matching, GRNI, payment block,
  payments), `docs/BLOCKS.md`, `docs/RUNBOOK.md` (an invoice refused `tax_mismatch`; releasing a blocked
  invoice; a supplier invoice booked twice), `docs/THREAT_MODEL.md` (the duplicate guard; the supplier's
  data through the poster's store), `docs/HUMAN_TODO.md` (the T17I line of design section 8, and the T17P
  line if T17P could not reach Skatteverket), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KP2 posting latency | a supplier invoice of 50 linked lines: p95 at most 800 ms over 100 runs | `pnpm test packages/server/test/purchasing/post-latency.test.ts` |
| KP3 order consistency | 0 differences, invoices and credit notes included | `pnpm test packages/server/test/purchasing` |
| KP4 concurrency | 100 parallel invoice postings on one order's lines: no line over-invoiced beyond the rules, counters equal a sequential replay, no deadlock | `pnpm test packages/server/test/purchasing/concurrency.test.ts` |
| KP5 payables consistency | 0 differences between `open_amount` and `total − credited − Σ live payments` after every server test of the track | `pnpm test packages/server/test/purchasing` |
| K1 isolation leaks | 0; six tables, every new procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K3 list speed | not worse than at the start | `pnpm kpi:k3` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing, until staff apply the CRM upgrade and `purchasing.invoices` is on. Then:
Supplier invoices and To pay in Purchasing; Settings, Purchasing (matching policy and tolerances, purchase
tax codes with one-click Swedish codes). An invoice is made from an order in one click; posting shows the
VAT per code, charged or self-assessed, and checks the supplier's VAT; a posted invoice cannot be edited and
is corrected by a credit note; an invoice that does not match its order is posted but blocked for payment
until someone allowed to approve releases it. Payments are recorded on the invoice.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (the six tables' grants) | T17IS01 |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` | T17IS09 (`invoices.ts`), T17IS13 (`payments.ts`) |

Each with a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- Stock moves and warehouse checks (T17S); ledger postings (T17L); the VAT return boxes (T17V).
- Payment files to banks; incoming e-invoices; VIES checks of suppliers; import VAT paid to customs; a return
  flow beyond a credit note with `returned` lines (design section 1, D14, D16).

## Decisions taken by default

- Mismatches beyond tolerance block payment, they do not refuse the invoice; a stock line is never invoiced
  beyond what was received (design D11).
- GRNI is cleared by a cumulative average of the received value; price differences are a variance, stock is
  not revalued (D12, D13).
- Credit notes keep their order links and undo matching; unlinked lines are amounts, `returned` ones clear
  GRNI (D14).
- Purchase kinds are pack data (re-cut of 9 December 2026); self-assessed VAT takes the domestic standard code's
  rate of the same class; no VIES check on purchases (D16).
- A stated VAT within one minor unit per line is accepted and booked (D17).
- One series `PI-{FY}-{seq:6}` per entity for invoices and credit notes; period area `purchases` (D8).
- `post`, `pay`, `approve` are named actions; `finance` holds all three (D9).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T17IS15 (part) | `invoice` variant of `purchasing.lines` and `purchasing.summary` (feature `purchasing.invoices`), block `purchasing.payments`, `docs/BLOCKS.md` | the `purchasing` hook → `purchasing.invoices.calculate`, `.post`, `.credit`, `.release`, `purchasing.payments.*` |
| old T17IS16 | Client `/settings/purchasing` with a menu line: settings per entity, the pack's purchase codes with their kinds (read only) | `purchasing.settings.get`, `purchasing.settings.set` |
| old T17IS19 (part) | Template pages "Supplier invoices", "Supplier invoice", "To pay" and the invoice button on the order page | records procedures, the `purchasing` hook |
| old T17IS21 | `e2e/purchasing-invoices.spec.ts` (invoice from a received order posted; above the order's price posted, blocked, payment refused, released, paid; a credit note); accessibility scans | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T17IS17 → T17IS16, T17IS18 → T17IS17, T17IS19 → T17IS18, T17IS20 → T17IS19, T17IS22 → T17IS20, T17IS23 → T17IS21, T17IS24 → T17IS22, T17IS25 → T17IS23, T17IS26 → T17IS24; removed: T17IS16, T17IS21.

## Step outline

Tier and effort are suggestions. T17IS01, T17IS09, T17IS10, T17IS11, T17IS13, T17IS16 and T17IS17 change
what the database or the store allows, write records as the system, or prove isolation and permissions;
their review is by Fable at `high`, an agent that did not see the work. Each step leaves `pnpm verify`
green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T17IS01 | Tables | build | `1710` to `1712`, Drizzle, factories, extras, registry entries, the trigger-argument test, guard and payment-guard cases as the client role; tenancy.md §1.4 with its record line; `purchasing.invoices`. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm test packages/records` | opus, high | fable, high | Q17.32, Q17.33 |
| T17IS02 | Template types | build | The three type files and the `company`, `product` fields; the template test. Proven by `pnpm test packages/server/test/crm-template.test.ts`, `pnpm seed:templates` | opus, high | opus, high | Q17.34 |
| T17IS03 | Contract and context | build | `purchasing-invoices.ts` composed into the group; `purchasingTypes` invoice members. Proven by `pnpm verify`, `pnpm test packages/server/test/purchasing/context.test.ts` | sonnet, high | opus, medium | Q17.35, Q17.36 |
| T17IS04 | Settings | build | `settings.ts`, the two handlers, `settings.test.ts`. Proven by the test | sonnet, high | opus, medium | Q17.37 |
| T17IS05 | Purchase codes from the pack | build | `tax-codes.ts` (`purchaseCodesAt` over the pack codes), `purchasing.taxCodes.list`, `tax-codes.test.ts` (Swedish purchase kinds, a US entity without purchase VAT, the vocabulary equality). Proven by the test | opus, high | opus, high | Q17.38 |
| T17IS06 | Calculation | build | `calculateInvoice`, the handler, `calculate.test.ts` (hidden fields, each tax case, stated VAT). Proven by the test | opus, high | opus, high | Q17.39 |
| T17IS07 | Recalc for invoices | build | The invoice types in `purchasing.recalc`, tests (loop ends, tax rows replaced). Proven by `pnpm test packages/server/test/purchasing/recalc.test.ts` | opus, medium | opus, high | Q17.39 |
| T17IS08 | From an order | build | `invoiceFromOrder`, the handler, tests for both policies. Proven by `pnpm test packages/server/test/purchasing/invoices/from-order.test.ts` | sonnet, high | opus, medium | Q17.40 |
| T17IS09 | Posting: checks, tax, amounts | build | `invoices.ts` `postPurchaseInvoice` without matching (unlinked lines only): every header, tax and amount check, base allocation, writes, events; the allow-list line with its record line; `post.test.ts`. Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q17.41, Q17.42, Q17.47 |
| T17IS10 | Posting: matching and GRNI | build | Order links, `lockOrders`, `matchLine`, `grniClearing`, `stockItems`, booking, order counters and states; `match.test.ts` (both policies, tolerances, `not_received`, crafted stock values, a later receipt lowering the average). Proven by the test | opus, high | fable, high | Q17.41, Q17.43 |
| T17IS11 | Credit notes | build | `creditPurchaseInvoice`, the handler, credit posting in `postPurchaseInvoice`; `credit.test.ts`. Proven by the test | opus, high | fable, high | Q17.44 |
| T17IS12 | Release | build | `releasePurchaseInvoice`, the handler, tests. Proven by `pnpm test packages/server/test/purchasing/invoices/release.test.ts` | sonnet, high | opus, high | Q17.45 |
| T17IS13 | Payments | build | `payments.ts`, the three handlers, the allow-list line with its record line; `payments.test.ts` (blocked, overpayment, refund, void in a locked period). Proven by the test | opus, high | fable, high | Q17.46, Q17.47 |
| T17IS14 | Consistency, concurrency, latency | test | KP3 extended, KP5 hooked after every purchasing server test, KP4 for invoices, KP2 for invoice posting. Proven by `pnpm test packages/server/test/purchasing` | opus, high | opus, high | Q17.48 |
| T17IS15 | Hook functions | build | Hook functions of T17I; tests. Proven by `pnpm test packages/blocks/test/purchasing` | opus, high | opus, medium | Q17.50 |
| T17IS16 | Isolation cases | test | K1 cases 8 to 11 with their inputs. Proven by `pnpm kpi:k1 --gate` | opus, high | fable, high | Q17.49 |
| T17IS17 | Permission matrix | test | K2 cases 5 and 6. Proven by `pnpm kpi:k2 --gate` | opus, high | fable, high | Q17.49 |
| T17IS18 | Roles | build | `roles.json`. Proven by the template test, `pnpm seed:templates` | sonnet, high | opus, high | Q17.52 |
| T17IS19 | Upgrade test | test | Q17.53. Proven by `pnpm test packages/server/test/purchasing/upgrade.test.ts` | opus, medium | opus, medium | Q17.53 |
| T17IS20 | Integration | integrate | Order, receipts, invoice with a foreign currency and self-assessed lines, a blocked invoice released and paid, a credit note, period locks, two roles, through the API; rule 10 items of Q17.55 when their tracks are merged; repairs. Proven by `pnpm verify` | opus, high | opus, high | all |
| T17IS21 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q17.32 to Q17.54 |
| T17IS22 | Speed and upgrade measurement | test | `pnpm kpi:k3` against the start, `pnpm kpi:k4 --gate` with the four migrations; results in the report | sonnet, medium | none | Q17.55 |
| T17IS23 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KP2 to KP5 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T17IS24 | Documents | docs | The lines of Q17.56. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q17.56 |

Order: T17IS01 first; T17IS02 and T17IS03 after T17IS01; T17IS04 and T17IS05 after T17IS03; T17IS06 after
T17IS02, T17IS04 and T17IS05; T17IS07 and T17IS08 after T17IS06; T17IS09 after T17IS06; T17IS10 after
T17IS09; T17IS11 after T17IS10; T17IS12 and T17IS13 after T17IS09; T17IS14 after T17IS11 and T17IS13;
T17IS15 after T17IS12 and T17IS13; T17IS16 and T17IS17 after T17IS13 and T17IS11;
T17IS18 after T17IS02; T17IS19 after T17IS18; then T17IS20 to T17IS24 in
order.

## Added by the designs of parts 49, 53 and 55

Added 23 December 2026 (chain C; `docs/DECISIONS.md`). Other modules pay a supplier's bill in the same
transaction as their own rows: a part payment set off against a sale (TBUY3), a line of the bank's file
(TFIN11). The invoice side has the same functions in TFIN13 (`docs/design/part-53.md` 4.0).

- **Q17.96 Supplier payments inside another module's change.** The two procedures of Q17.46 are cut into a
  checked inner function and a thin wrapper that opens the change; the checks, codes and events stay the
  same. `payments.ts` exports `recordSupplierPaymentInChange(c, { documentId, paidOn, amount, method,
  reference?, note?, origin?: { kind, id } })` → `{ paymentId, openAmount, events }` and
  `voidSupplierPaymentInChange(c, { paymentId, reason, origin?: { kind, id } })` → `{ openAmount, events }`;
  `c` is the open change with the caller's store and actor. `tenant.purchasing_payments` gets
  `origin_kind` and `origin_id`, both or neither, written straight into `1711` (this track is not started),
  and kept by the payment guard like every other column.
  - Only the module of the origin undoes such a payment: `purchasing.payments.void`, and
    `voidSupplierPaymentInChange` without the same origin, answer `linked_payment`. A credit note that would
    bring the bill under its linked payments answers the same, unless the kind is registered as `allow`.
    This track knows no kinds: `setSupplierPaymentOrigins(read)` takes the reader of the registered kinds,
    which TFIN11 connects to TFIN13's; without it every kind counts as `refuse`.
  - A module may own a bill: `defineBillOwner({ kind, owns(c, billIds): Promise<Map<billId, ownerId>> })`
    (part 49 for the bills of a settlement). A payment on such a bill, by the procedure or by the function,
    without an origin of that kind answers `owned_bill` with the kind, so that the same bill is not paid
    once by hand and once by its owner. No owner registered: nothing is asked.
  - The answer of `purchasing.payments.list` carries the origin's kind, so that a screen can say why a
    payment cannot be voided there.
  - The period guard stays: a payment in a locked month is not voided. The owner of the origin undoes it
    with `reverseLinkedSupplierPayment(c, { paymentId, reason, origin, on?, way?: 'void' | 'counter' })` →
    `{ way, paymentId, day, openAmount, events }`: a void in an open month; in a locked one, or on request, a
    counter-payment of the opposite amount with the same method, currency and origin and `reverses_id`
    (column in `1711`, unique), on `on` or the first open day after it. `undoDayOfSupplier(db, paymentIds)`
    tells way and day beforehand. The rules are those of `docs/design/part-53.md` 4.0 on the invoice side:
    once per payment, neither of the two is voided or countered again, both count together (0) for the
    credit note, and KP5 counts both. T17L books the counter-payment as the mirror of the first entry, with
    its base amounts (Q17.97 there).
  - Without an origin and without an owner nothing differs from Q17.46.
  - The page of a supplier invoice holds the block `module_panels` with `on: 'supplier_bill'` once
    (`docs/design/part-48.md` 10.5), so that other modules' panels show there and nobody edits the page.

**This changes who may undo a payment. It is a change of permissions and ships only after its independent
review** (`CLAUDE.md`; `docs/REQUIREMENTS.md` section 12).

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T17IS25 | Payments inside another change | build | The functions, the wrappers, the refusals, `payment-origin.test.ts` (both writes in one change or none; void by the procedure, by another origin and by the owner; a credit note under a linked payment of a kind that refuses and of one that allows; an owned bill paid by hand, by another origin and by its owner; a locked month by counter-payment, once; the client role cannot change an origin); K2 case 6 extended. The columns come with T17IS01. Proven by the test, by `payments.test.ts` unchanged and `pnpm kpi:k2 --gate` | opus, high | fable, high | Q17.96 |

Order: T17IS25 after T17IS11 and T17IS13, before T17IS14. The track has 25 steps.
