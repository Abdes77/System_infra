# Part 53: financing and money around a sale

Designed on 23 December 2026 by chain C from `docs/research/dealership/inventory.md` (the rows B 11, 12.02, 12.05, 12.06, 12.08, 12.09, 14.08, 21.05, 21.09, 22.03, 22.04), the owner's plan of the same day and the code. Its one independent review is written to `docs/design/part-53-review.md`. Each track has its own spec in `autobuild/specs/<track>/SPEC.md`.

Words used here. A **unit** is a thing a company sells, rents or works on, one by one (part 48). A **maker** is the manufacturer. **Posting** a document makes it final: it gets its number and never changes. The **margin** is the selling price less the purchase price of one unit. A **stand-in** is code that answers like an outside supplier, for tests. A **port** is one small file through which this part reaches a neighbour, so that a changed neighbour changes one file. **Hidden** means that the record store removes the value before it leaves the server.

## 1. What this part delivers, and what stays out

A company can show what a purchase costs in cash, as a loan or as a lease, with the same numbers on the offer and on its website. It sends an application to a lender and follows the answer. It adds insurance and guarantees. It keeps makers' price lists, builds a configuration that fits together, orders it, and lets the customer follow the order. It taxes second-hand units on the margin where the country allows that. It takes advances and deposits and settles them on the final bill. It puts several jobs on one invoice, posts many invoices in one run, and gets invoices paid by link or code. It sends its bookkeeping to an outside accounting system if it wants to, and matches bank statements. The cost of a sold unit reaches the ledger, so that a unit's margin and the accounts agree.

Twelve tracks: `TFIN1` calculator, `TFIN2` applications and income, `TFIN3` insurance and guarantees, `TFIN4` price lists and configurator, `TFIN5` tax on the margin, `TFIN6` advances and money held, `TFIN7` outside accounting systems, `TFIN8` orders to the maker, `TFIN9` combined invoices and invoice runs, `TFIN10` paying by link or code, `TFIN11` bank statements, `TFIN12` the cost of a sold unit in the ledger.

### Two companies

**A company that sells units.** It buys a used machine from a private person for 80,000.00 and sells it for 100,000.00 with a loan, an insurance and an advance of 10,000.00. It uses every track.

**A company that is no dealer at all: an installer of heat pumps.** It has no unit records. It uses, without part 48: the calculator with an amount typed by hand, applications to a lender, price lists and the configurator (a pump with options), orders to the maker, advances, one invoice for several jobs, invoice runs, paying by link, the outside accounting link and bank statements. It cannot use the tax on the margin or `TFIN12`, because that needs a purchase per unit, and fit rules that ask about a unit do not match.

### What stays out

- Lending by the platform or by the tenant from its own money: a loan register, instalment collection, reminders. The lender does that.
- A credit decision of our own, storing credit reports, or showing why a lender said no.
- Electronic invoices to the maker, and price lists read by a program from a maker's website.
- Simplified margin tax per period, margin tax for art, antiques and collectors' items, and any margin scheme outside countries whose pack holds verified data.
- In the United States: setting off a unit taken in part payment, and a lower sales tax because of it (D16).
- Reading a bank account through a banking interface, and payment files to the bank. Both need a licence or a contract; files are imported by hand.
- The unit taken in part payment, its loan and its set-off (`TBUY3`, part 49). Offers (`TSAL2`), signing (`TSAL4`), the online purchase (`TSHO5`).
- Screens. What they must do is listed in each spec under "Screens for later".

## 2. Design decisions

**D1. The calculator is a pure package, `@erp/financing`.** No reading, no clock, no dependency, pattern `packages/stock`. The offer, the website and the server call the same function. Rejected: a formula field (`@erp/formula` has no annuity function and its `POWER` stops at 100), and npm packages: `financial` 0.2.4, `financejs` 4.1.0, `node-irr` 2.0.5 (all MIT) calculate with floating numbers, round nowhere, and know no fees or residual. About 300 lines are written new.

**D2. Whole minor units, exact fractions, one stated rounding.** The rate is decimal text ("5.95"). The regular payment is computed as an exact `bigint` fraction and rounded once, half away from zero, to `roundTo` minor units (1, or 100 for whole crowns). Interest per month is rounded to one minor unit. The last payment takes what is left, so that the balance ends exactly at the residual. Two computers therefore never differ by a cent.

**D3. The effective yearly rate follows the European formula.** The present value of what the customer receives equals the present value of everything the customer pays; a year is twelve equal months. It is found by halving an interval over sums and products only, which every JavaScript engine computes alike, and is shown with two decimals. Source read: Annex I of Directive 2008/48/EC. Directive (EU) 2023/2225 replaces it and could not be read; a step of `TFIN1` compares its Annex III before the feature may be shown to consumers.

**D4. What the law wants shown is country data, and off until checked.** The country pack gets a `consumerCredit` section with `checkedOn`. Without it, `publicFinancing` answers `disclosure_unverified` and the website shows no monthly cost. Members may still calculate; the answer carries `disclosure: 'unverified'`, and an offer to a consumer shows the calculation only when the country is verified or an admin has confirmed the text in the settings. The section can also demand the sentence that the seller earns a commission, without its amount. No pack ships with this section filled until the lawyer line of section 8 is done.

**D5. Fit rules are the conditions the platform already has.** `Expr` of `packages/records/src/contract.ts`, evaluated by `packages/records/src/expr/`, over a fixed list of facts (4.1). A fact that a rule names and nobody knows means "does not fit": a restricted plan is never offered on a guess. Plans marked `fallback` are offered only when no other plan of the same kind fits.

**D6. Plans and price lists have versions in tables, not records.** They hold nested tiers and rules, a published version may never change, and offers point at a version. Record fields hold no nested data and records can be edited. An offer saves a **snapshot** (input, result, version id, engine number) in its own offer version; this part keeps no second copy.

**D7. Applications, covers and incoming orders are records.** Lists, role rules, hidden fields, branches, history, search and the portal then work as for every record. Fields that only the server may write are system columns of a typed table (`T15D`). Their types come from the template `templates/sale-money`, never from `templates/crm`.

**D8. Income from financing and insurance is a record type of its own, `sale_income`.** Commission and funding rate never stand on the application, the cover, the plan or the offer. Whoever may not read the type gets nothing from any list, export, total, portal page, print or answer of the assistant, with no field to forget. There is one row per application or cover and kind (a unique key), and `saleIncome()` is the only function that reports it, so it counts once. It is never also written as a negative cost of the unit.

**D9. The person's identity number does not stay with us.** The preferred way is the lender's own page: we send the amount and get a reference. Where a lender takes data directly, the data goes into a sealed row that no procedure returns, is deleted when the lender has accepted it, and in every case after 24 hours. We store the state, the approved amount, the terms and the expiry, never a score or a reason.

**D10. A supplier's call back is a hint.** The open route checks the signature where the supplier signs, stores the event id once, and starts a job that **asks the supplier** for the state. A forged or repeated call can therefore only cause one reading. This holds for lenders, insurers, Swish and makers.

**D11. An outage never makes something true.** A cover is `active` only when the insurer gave its number for it. A lost answer leaves `registering`, and the next run asks for our reference before it sends again.

**D12. The configurator's rules are four plain forms** (`requires`, `excludes`, `one_of`, `includes`) over option codes. Every maker's list uses these; they can be checked by program, and an error names the two options. The condition language was rejected here: it compares fields of a record and cannot say which option to add.

**D13. The tax on the margin is one more tax code of the pack.** The code `M25` has category `E`, rate 0, exemption code `VATEX-EU-F` and the text the law wants. A new member `margin` says by which code the margin is taxed. The way `T15I` computes a document stays unchanged. Rejected: a separate invoice type (two paths), and category `O` (not allowed beside other rows).

**D14. The margin never enters a record.** Purchase price, margin and tax stand in the table `tenant.invoice_margin_lines`, which no record type maps. The portal, the PDF, the e-invoice, the CSV export and the assistant read records, so they cannot carry it. The one reading procedure needs the right to see the unit's cost.

**D15. Normal tax is the rule, tax on the margin the choice.** A person chooses the code on the line; the server then checks that the unit qualifies and refuses with reasons. It never switches by itself.

**D16. United States.** There is no margin scheme there, so its pack has no such code. Many states let a unit taken in part payment lower the taxed price. Our tax provider link (`T15U`) sends lines and prices and has no field for it that we could verify. We follow part 49 (its D17): setting off such a unit is **refused** while the country pack has no verified rule `buying.partPayment` (`country_rule_missing`), and the United States pack has none. The unit is then bought and paid as a purchase of its own, and the sale is taxed on its full price. Nothing in this part lowers a tax for it. A US accountant line stands in section 8.

**D17. An advance is invoiced when the money arrives, not when it is asked for.** The tax on an advance falls due at receipt in the general rule. So the request is a plain payment request without a number and tax. Each receipt then makes one posted advance invoice for exactly the sum received, dated that day, with its payment. An unpaid request leaves nothing to credit. Rejected: posting an advance invoice up front, which reports tax before it is due, and unallocated payments, which `T15I` refuses.

**D18. On the final bill an advance is a negative line with the same tax code.** The bill shows the full price, less the advance, and tax on the rest. The European e-invoice format then needs no prepaid amount, and the ledger moves the advance from debt to income by itself.

**D19. A security deposit is not an invoice.** It is money held: no tax, no document, own ledger role `held_money`. It is paid back, or used as a **payment** on an invoice for damage or use. It cannot simply be kept: keeping it needs an invoice, because the tax may differ. The same table holds money that arrived and fits nothing (kind `unplaced`).

**D20. Jobs are linked to invoice lines in one table.** `tenant.invoice_sources` says which job stands on which invoice line, with at most one active link per job part. That is why a job cannot be billed twice, and why crediting one job of a combined invoice frees that job only.

**D20a. Every owner of a draft is told when drafts are put together.** Other modules tie things to a draft: a billed period (`TRNT2`), a reserved advance (`TFIN6`), a unit (`TFIN5`), a job (`TFIN9`). So `combine` works in **one** transaction: new draft, every owner's hook, old drafts removed. An owner is registered with `defineDraftSource` (4.8). For `TRNT2` the hook calls its `moveBilled` in the same change, so its period key moves with the line and the period can never be billed twice. A draft that somebody owns without being able to move it is refused (`draft_not_movable`). Rejected: refusing all drafts of `TRNT2`; a customer with a rental and a job wants one invoice.

**D21. An invoice run is a list with a state per invoice.** Posting is one transaction per invoice through the function of `T15I`. A run can be stopped, continued and repeated.

**D22. Payment links go through an own request with the provider behind it.** Cards run over the tenant payments of `TWS9`; Swish and later others over an adapter. The amount is read again when the customer opens the link.

**D23. Money that arrives twice is never refused and never lost.** The part that is still open pays the invoice; the rest becomes `unplaced` money, with a notice to the people who may pay. They pay it back or use it elsewhere.

**D24. The outside accounting system gets journal entries of our ledger, one voucher per entry.** Our ledger is the source and the other system the copy; corrections go as their own entries. Rejected: sending invoices, which the other system would post again by its own rules. This differs from the paused links to other CRM systems (`TINT`, `TINT2`, question C16): those send customers and deals. The owner's plan of 23 December names accounting systems, so this track goes on and uses no code of `TINT`.

**D25. Nothing is matched from a bank statement without a person's yes.** The program proposes and says how sure it is. A person may confirm all sure proposals in one step.

**D26. One extension point in posting.** `T15I` posts in one transaction. `TFIN5`, `TFIN6` and `TFIN9` must check and write in that same transaction. They share `packages/server/src/invoicing/posting-extensions.ts` (4.0). Whichever of them is built first writes it, word for word as here.

**D27. The cost of a sold unit is booked by this part, not by `T16L`.** `T16L` turns moves of stock products into entries, valued at a moving average per product. A unit is no stock product: part 16 has no serial numbers, a unit has its own cost, and no stock move exists for it. So `TFIN12` adds a ledger source for units, on the extension point of `T18A`, for either kind of tax. It takes unit costs from the purchase accounts into stock, and from stock to cost of goods sold when the sale is posted. A line whose product is a stock product stays with `T16L`. It is a track of its own because `TFIN5` has twelve steps and companies without the margin scheme need it too.

**D28. One stop for all tenants, shared by the parts.** `platform.module_stops`, designed in part 55 (D27). This part designs no other.

## 3. Data

All tables are in schema `tenant`, start their primary key with `tenant_id`, are protected with `tenant_fn.protect`, hold money as `bigint` minor units with a currency column `char(3)`, and have `created_at` and `created_by`. Every migration is additive. There is no existing data to move and no online step.

| Numbers | Track | Creates |
| --- | --- | --- |
| 5300–5304 | TFIN1 | 5300 `financing_plans`, 5301 `financing_plan_versions` |
| 5305–5314 | TFIN2 | 5305 `rt_financing_application`, 5306 `rt_sale_income`, 5307 `financing_sealed`, 5308 `sale_supplier_events`, 5309 call source `module`, 5310 `financing_income_rules` |
| 5315–5324 | TFIN3 | 5315 `cover_products`, 5316 `cover_product_versions`, 5317 `rt_cover` |
| 5325–5334 | TFIN4 | 5325 `price_lists`, 5326 `price_list_versions`, 5327 `price_list_items`, 5328 `price_list_rules`, 5329 `price_list_costs`, 5330 `configurations` |
| 5335–5339 | TFIN8 | none planned; the numbers are kept for it |
| 5340–5349 | TFIN5 | 5340 `invoice_margin_lines`, 5341 `invoice_line_units`, 5342 `unit_purchase_facts` |
| 5350–5359 | TFIN6 | 5350 `advances`, 5351 `advance_moves`, 5352 `advance_uses` |
| 5360–5364 | TFIN9 | 5360 `invoice_sources`, 5361 `invoice_runs`, 5362 `invoice_run_items` |
| 5365–5374 | TFIN10 | 5365 `invoice_payment_requests`, 5366 `invoice_payment_events`, 5367 `outgoing_payments`, 5374 call source |
| 5375–5384 | TFIN7 | 5375 `accounting_links`, 5376 `accounting_account_map`, 5377 `accounting_postings`, 5379 call source |
| 5385–5394 | TFIN11 | 5385 `bank_accounts`, 5386 `bank_statements`, 5387 `bank_lines`, 5388 `bank_matches` |
| 5395–5399 | TFIN12 | 5395 `unit_stock_state`, 5396 `unit_stock_moves` |

The three "call source" migrations re-create the check on `tenant.connector_calls.source` with the full list of `tools/checks/connector-call-sources.mjs`; the first of them adds the value `module` to that list. If `platform.module_stops` is not there when a track needs it, that track brings it exactly as part 55 designs it, under `platform/`, with the last free number of its own range.

No column of this part has a foreign key to a table of another part except to tables in main or in tracks named in its `needs`. A unit, sale, agreement or job is kept as `<x>_type_id`, `<x>_id` and read through a port.

**TFIN1.** `financing_plans(id, key, legal_entity_id null, kind 'loan'|'lease', name jsonb, lender_key null, priority int, fallback boolean, current_version_id null, archived_at, version)`; unique `(tenant_id, key)`. `financing_plan_versions(id, plan_id, number, state 'draft'|'published', valid_from date, valid_to date null, terms jsonb, fit jsonb null, published_at)`. A trigger refuses any change of a published row except `valid_to` from null to a later day. `terms` is validated by the schema `PlanTerms` (4.1).

**TFIN2.** `rt_financing_application`: user columns `sale_type_id, sale_id, customer_id, unit_id, plan_version_id, delivery_date, legal_entity_id, note`; system columns `state, supplier_key, external_ref, amount, deposit, months, snapshot_hash, approved_amount, approved_terms, valid_until, submitted_at, decided_at, closed_at, attempt`. `rt_sale_income(source_kind 'financing'|'cover', source_id, sale_type_id, sale_id, unit_id, legal_entity_id, income_kind 'commission'|'rate_share'|'markup', expected, realised, realised_on, realised_source)`; unique `(tenant_id, source_kind, source_id, income_kind)`. `financing_sealed(application_id, box bytea, delete_after)`: sealed with `sealSecret`, kind `transient`. `sale_supplier_events(supplier_kind 'lender'|'cover'|'maker', supplier_key, external_event_id, subject_id, received_at, state 'new'|'done'|'ignored')`; primary key over tenant, kind, key and event id. The body of the call is not stored. `financing_income_rules(id, plan_id null, lender_key, valid_from, funding_rate numeric(7,4) null, rate_share_percent numeric(7,4), commission_percent numeric(7,4), commission_fixed)`.

**TFIN3.** `cover_products(id, key, kind 'insurance'|'guarantee', supplier_key null, name jsonb, archived_at, version)`: a guarantee the company gives itself has no supplier. `cover_product_versions(id, product_id, number, state, valid_from, terms jsonb, fit jsonb null, price jsonb, own_cost bigint null)`; `own_cost` is returned only to who may read `sale_income`. `rt_cover`: user columns `sale_type_id, sale_id, customer_id, unit_id, product_version_id, addons`; system columns `state, supplier_key, external_ref, price, currency, valid_until, starts_on, ends_on, policy_number, certificate (attachment), registered_at`.

**TFIN4.** `price_lists(id, maker_name, maker_company_id null, currency, prices_include_tax boolean, archived_at, version)`. `price_list_versions(id, price_list_id, number, state 'loading'|'draft'|'published', valid_from, valid_to, source_file_id, item_count, content_hash)`. `price_list_items(version_id, code, kind 'base'|'option', group_code null, name jsonb, price, fits text[])`, primary key `(tenant_id, version_id, code)`. `price_list_rules(version_id, position, kind, when_codes text[], then_codes text[])`. `price_list_costs(version_id, code, cost)`: apart from the items, so that no reading of a list can carry a purchase price. `configurations(id, version_id, base_code, option_codes text[], result jsonb, content_hash, source_type_id, source_id)`: insert only.

**TFIN5.** `invoice_margin_lines(invoice_line_id, invoice_id, unit_id, tax_code, taxed_by_code, rate, currency, sale_base, purchase_base, margin_base, tax_base, base_base, credits_line_id null, facts jsonb)`; insert only, kind `guard`. All amounts are in the legal entity's own currency. For a credit note, `tax_base` and `base_base` are the change. `invoice_line_units(invoice_line_id, invoice_id, unit_id)`. `unit_purchase_facts(unit_id, facts jsonb, version)`: for companies without part 49.

**TFIN6.** `advances(id, kind 'advance'|'security'|'unplaced', legal_entity_id, customer_id null, source_type_id null, source_id null, currency, requested_amount, tax_parts jsonb null, due_on, state 'requested'|'open'|'settled'|'cancelled', received, returned, reserved, used, version, command_id)`. `advance_moves(id, advance_id, kind 'received'|'returned', amount, rounding, moved_on, method, reference, document_id null, payment_id null, posting_state 'pending'|'done', command_id)`: insert only except `document_id`, `payment_id`, `posting_state`. `advance_uses(id, advance_id, invoice_id, invoice_line_id null, payment_id null, amount, state 'reserved'|'used'|'released', command_id)`. The four sums on `advances` are kept in the same transaction, and a check holds `received - returned - reserved - used >= 0`.

**TFIN9.** `invoice_sources(id, source_type_id, source_id, part text default '', invoice_id, invoice_line_id, state 'active'|'released')` with a unique index on tenant, source and part `where state = 'active'`. `invoice_runs(id, action 'set_date'|'post'|'send'|'print', settings jsonb, state 'running'|'stopping'|'stopped'|'done', counts jsonb, file_id null, command_id)`; `invoice_run_items(run_id, position, invoice_id, state 'waiting'|'done'|'refused', issue)`.

**TFIN10.** `invoice_payment_requests(id, subject 'invoice'|'advance', subject_id, amount, currency, provider_key, token_hash, state 'open'|'waiting'|'paid'|'failed'|'expired'|'cancelled', provider_ref, valid_until, settled_state 'none'|'pending'|'done', paid_amount, refunded_amount, command_id)`. `invoice_payment_events(provider_key, external_event_id, request_id, kind, received_at)`. `outgoing_payments(id, kind 'refund'|'payout', request_id null, subject_type_id, subject_id, amount, currency, provider_key, instruction_id, payee_box bytea null, state 'ready'|'sending'|'unknown'|'paid'|'failed', issue, command_id)`; unique on `command_id` and on `instruction_id`.

**TFIN7.** `accounting_links(id, legal_entity_id, connection_id, system_key, start_date, state 'testing'|'active'|'paused', settings jsonb, tested_at, tested_hash, version)`; one link per legal entity that is not paused. `accounting_account_map(link_id, account_id, external_account, version)`. `accounting_postings(link_id, entry_id, state 'waiting'|'sending'|'unknown'|'sent'|'blocked', external_id, external_number, content_hash, attempts, issue, next_attempt_at, sent_at)`; primary key `(tenant_id, link_id, entry_id)`: this is what makes one voucher per entry.

**TFIN11.** `bank_accounts(id, legal_entity_id, name, account_number, bic, currency, ledger_account_id, archived_at)`. `bank_statements(id, bank_account_id, format, file_id, content_hash, statement_ref, from_on, to_on, opening, closing, line_count, state 'loading'|'ready')`; unique on account and hash. `bank_lines(id, statement_id, bank_account_id, position, booked_on, value_on, amount, currency, reference, end_to_end_id, counterparty_name, counterparty_account, text, line_hash, matched, state 'open'|'part'|'matched'|'set_aside')`, index `(tenant_id, bank_account_id, state, booked_on)`. `bank_matches(id, line_id, target_kind, target_id, amount, result_id, state 'pending'|'done'|'undone', decided_by, command_id)`.

**TFIN12.** `unit_stock_state(unit_id, legal_entity_id, held, sold_line_id null, version)`: one row per unit, locked by every move; `held` is what stands on the stock account. `unit_stock_moves(id, unit_id, legal_entity_id, kind 'opening'|'in'|'out'|'late'|'back'|'released', amount, moved_on, cost_entry_id null, invoice_line_id null, from_account_id null, reason)`: insert only, unique on `(tenant_id, kind, cost_entry_id)` and `(tenant_id, kind, invoice_line_id)`. Amounts are in the legal entity's currency.

## 4. Server and API

Each procedure names a feature key; new keys are off and in no plan. **Class** is the assistant's class of part 46. "Admin" is `grant: 'customize'`.

### 4.0 Shared pieces

```ts
// packages/server/src/invoicing/posting-extensions.ts
export interface PostingDocument {
  typeId: string; id: string; kind: 'invoice' | 'credit_note'; creditsId: string | null;
  legalEntityId: string; customerId: string | null; currency: string; issueDate: string;
  exchangeRate: string | null;
  buyer: { country: string | null; vatNumber: string | null; vatValid: boolean };
  lines: { id: string; position: number; quantity: string; taxCode: string; category: string;
           netAmount: number; netBase: number }[];
  total: number; totalBase: number;
}
export interface PostingExtension {
  key: string;
  /** After tax is computed, before the number is taken. Any issue refuses the posting. */
  check(c: SystemCtx, doc: PostingDocument): Promise<{ path: string; code: string }[]>;
  /** In the same transaction, after the document is written. */
  apply(c: SystemCtx, doc: PostingDocument & { number: string }): Promise<OutboxEvent[]>;
}
export function definePostingExtension(e: PostingExtension): void;
```

`postInvoice` calls every extension in key order, for invoices and credit notes. Extensions always run, also when the feature is off, so that a document that needs one cannot slip through. A document without such lines costs one indexed read per extension.

**Drafts made by code: `packages/server/src/invoicing/draft.ts`, shared with part 55.** `TRNT2` designs `createInvoiceDraftInChange(c, …)` → `{ id, lineIds, events }` (`docs/design/part-55.md`, section 4); whichever of `TFIN6`, `TFIN9` and `TRNT2` is built first writes it word for word, the others use it. `TFIN9` adds one function to the same file: `removeInvoiceDraftInChange(c, { id })` → `{ events }` (refuses a posted document). Every draft of this part is made there.

**Payments inside a change.** `recordPaymentInChange` and `recordSupplierPaymentInChange` are the halves that part 49 cuts out of `recordPayment` and `recordSupplierPayment` (its D17). `TFIN6`, `TFIN10` and `TFIN11` use them, so that a payment and what caused it stand in one transaction. If part 49 is not built yet, the first of these tracks makes the same cut with the same names.

**Suppliers of a sale** (`packages/server/src/sale-suppliers/`, written by `TFIN2`, used by `TFIN3` and `TFIN8`): `defineSaleSupplier({ kind, key, connector, verify(req) -> { externalEventId, subjectRef } | null })`; the route `POST /api/hooks/sale-suppliers/<connection id>`; the job `saleSuppliers.read`. A supplier's credentials stand in the tenant's connection (`defineConnector`), calls go through `callConnector`, and the stand-in `demo` exists only outside production.

**Ports** (`packages/server/src/sale-money/ports/`): `unit.ts` (part 48), `sale.ts` (`TSAL2`), `purchase-facts.ts` (`TBUY1`), `invoicing.ts` (`T15I`, `T15S`), `orders.ts` (`T17O`), `ledger.ts` (`T18A`), `tenant-payments.ts` (`TWS9`), `supplier-bills.ts` (`T17I`), `agreement.ts` (`TSAL4`). Each has a stand-in in `packages/server/test/sale-money/ports/`. A track writes only the ports it uses.

### 4.1 TFIN1: calculator (`financing.core`, `financing.public`)

```ts
// packages/financing/src/index.ts
interface CalcInput {
  engine: 1; kind: 'cash' | 'loan' | 'lease'; currency: string;
  price: number; deposit: number; residual: number; months: number;     // 1 to 180; cash: 0
  yearlyRate: string;                                                    // "5.95", at most 4 decimals
  payAt: 'end' | 'start'; roundTo: number;
  fees: { setup: number; setupFinanced: boolean; monthly: number; final: number };
}
interface CalcResult {
  financed: number; payment: number; lastPayment: number; monthlyTotal: number;
  interest: number; feesTotal: number; totalPaid: number; totalCost: number; effectiveRate: string | null;
}
calculate(i: CalcInput): { ok: true; result: CalcResult } | { ok: false; issues: Issue[] };
schedule(i: CalcInput): { month: number; payment: number; interest: number; balance: number }[];
planToInput(t: PlanTerms, a: { price: number; deposit: number; months: number; yearlyUsage: number | null }):
  { ok: true; input: CalcInput } | { ok: false; issues: Issue[] };
sameResult(saved: Snapshot): boolean;
```

`financed = price - deposit + (setupFinanced ? setup : 0)`. With `i = rate / 1200` and `A = (1 + i)^months`, the payment at the end of a month is `(financed x A - residual) x i / (A - 1)`; at the start of a month it is divided by `1 + i`; with rate 0 it is `(financed - residual) / months`. `totalPaid` counts what is paid after the deposit, with the residual and all fees. `totalCost = totalPaid - (price - deposit)`. A lease to a business is calculated without tax and says so by `amounts: 'without_tax'` in the plan; the package computes no tax.

`PlanTerms = { months: { min, max, step }, deposit: { minPercent, steps: { fromPercent, yearlyRate }[] }, residual: { months, yearlyUsageMax, percent }[], fees, payAt, roundTo, amounts, buyer: 'consumer' | 'business' | 'both', terms: LanguageMap }`. The deposit step with the highest `fromPercent` not above the deposit's share gives the rate.

**Worked numbers** (computed by a script on 23 December 2026; they become tests; amounts in major units).

| Case | Payment | Last | Interest | Total cost | Effective |
| --- | --- | --- | --- | --- | --- |
| Loan 200,000.00, 60 months, 5.95 %, no fees | 3,861.91 | 3,862.00 | 31,714.69 | 31,714.69 | 6.12 % |
| The same, set-up 695.00 paid at once, 35.00 a month | 3,861.91 | 3,862.00 | 31,714.69 | 34,509.69 | 6.67 % |
| Loan 200,000.00, residual 100,000.00, 36 months, 5.95 %, set-up 695.00 financed, 35.00 a month | 3,556.89 | 3,556.87 | 27,353.02 | 29,308.02 | 6.58 % |
| Lease 250,000.00, residual 125,000.00, 36 months, 4.90 %, paid at the start | 4,233.88 | 4,233.91 | 27,419.71 | 27,419.71 | 5.01 % |
| The same, whole crowns | 4,234.00 | 4,229.39 | 27,419.39 | 27,419.39 | 5.01 % |
| 10,000.00, 7 months, 0 % | 1,428.57 | 1,428.58 | 0.00 | 0.00 | 0.00 % |

Deposit steps (price 300,000.00, 60 months; 6.95 % from 20 %, 5.95 % from 30 %): deposit 60,000.00 gives 4,746.63 a month; deposit 90,000.00 gives 4,055.01.

**Facts of the fit rules** (`packages/server/src/financing/facts.ts`, a fixed `RecordTypeDef` with permanent field ids): `unitClass`, `brand`, `usage`, `ageMonths`, `price`, `branch`, `legalEntity`, `buyerKind`, `programme` (text), `condition` (`new`|`used`). Without a unit, a person gives the facts by hand or leaves them out.

| Procedure | Who | Class |
| --- | --- | --- |
| `financing.plans.list`, `.get` | member | read |
| `financing.plans.save`, `.publish`, `.archive` | admin | always |
| `financing.calculate` `{ planId?, input }` | member | read |
| `financing.offers` `{ unitId?, facts?, price, deposit, months, yearlyUsage }` returns fitting plans with results, the others with the reason | member | read |

Server functions: `financingOffers(ctx, …)`; `publicFinancing(db, { unitId, price, deposit, months, yearlyUsage })` for `TSHO1`, feature `financing.public`; both call `planToInput` and `calculate`. A test gives both the same input and compares.

### 4.2 TFIN2: applications and income (`financing.applications`)

States: `draft`, `sending`, `submitted`, `needs_information`, `approved`, `declined`, `expired`, `withdrawn`, `signed`, `paid_out`, `failed`. The table of allowed steps is the pure function `nextState(state, event)`; an event that does not fit is stored as `ignored`. An approval has `valid_until`; the job `financing.expire` closes it after that day in the legal entity's time zone. A changed price, amount or customer after submission needs a new application: the server compares `snapshot_hash`.

```ts
interface LenderAdapter {
  key: string; mode: 'hosted' | 'direct';
  submit(a: { ref: string; amount: number; currency: string; months: number; purpose: string;
    deliveryDate: string | null; returnUrl: string; applicant?: Applicant }): Promise<{ externalRef: string; pageUrl?: string }>;
  find(ref: string): Promise<LenderState | null>;   // by our reference, before sending again
  read(externalRef: string): Promise<LenderState>;
  withdraw(externalRef: string): Promise<void>;
}
```

`financing.applications.submit` `{ id, expectedVersion, applicant?, commandId }` (class never: personal data), `.withdraw` (always), `.refresh` (write), `.pageLink` (never: a working link), `financing.income.list` `{ saleId }` (read, needs reading of `sale_income`), `financing.income.rules.*` (admin, always), `financing.income.realise` `{ id, amount, on, source }` (always). A draft application is a normal record create.

Expected income: `commission_fixed + amount x commission_percent + (interest at the customer's rate - interest at the funding rate) x rate_share_percent`, each part rounded once. Example: 200,000.00 over 60 months at 5.95 %, funding rate 4.95 % (interest 26,179.98), share 50 %, commission 2 %: `4,000.00 + 5,534.71 x 50 % = 2,767.36`, together 6,767.36. A withdrawn, declined or expired application sets the expectation to zero.

`saleIncome(ctx, saleIds): Promise<Map<saleId, { kind, expected, realised, currency }[]>>` returns nothing to a caller who may not read the type.

### 4.3 TFIN3: insurance and guarantees (`cover.core`)

States: `quoting`, `pending` (no answer yet), `quoted`, `accepted`, `registering`, `active`, `ended`, `cancelled`, `expired`, `refused`. The adapter `CoverAdapter { quote, find, accept, register, read, cancel, certificate }` follows the same shape. Procedures: `cover.products.*` (list read, change always), `cover.compare` `{ saleId | facts, productIds? }` (write: it asks suppliers), `cover.accept` `{ id, expectedVersion, commandId }` (always), `cover.register` `{ id, deliveredOn, commandId }` (always), `cover.cancel` (always). `registerCoversForSale(ctx, { saleTypeId, saleId, deliveredOn })` is what the delivery calls (`TSAL5`); it may be called again. An expired quote answers `quote_expired` and needs a new `compare`. The certificate is stored with `storeSystemAttachment` on the cover. A guarantee of the company's own becomes `active` in the same call, with a number of its own series.

### 4.4 TFIN4: price lists and configurator (`configurator.core`)

Package `@erp/configurator` (pure): `checkList(list)` finds rules that can never be met and codes that do not exist; `complete(list, { base, options })` adds what `includes` demands; `check(list, choice): { code: 'requires' | 'excludes' | 'one_of' | 'not_for_base', options: string[] }[]`; `priceOf(list, choice): { base, options: { code, price }[], total }`.

Procedures `configurator.lists.*` (`importStart`, `publish`, `archive`: admin, always; `list`, `get`: read), `configurator.check` (read), `configurator.save` (write; refuses an invalid choice), `configurator.reprice` `{ configurationId, versionId }` (write; makes a new configuration), `configurator.costs` (read; needs the right to see costs). A file (CSV or XLSX, at most 50,000 rows) is read by the job `configurator.import`: `csv-parse` 7 (MIT, in the catalog) and `read-excel-file` 9 (MIT; `TIMPR` brings it, else the step adds it).

`TSAL2` calls `configurationIssues(ctx, ids)` before it sends an offer. A sent offer keeps its configuration, whose version never changes; a new version is used only by new configurations.

### 4.5 TFIN8: orders to the maker (`orders.incoming`)

Two record types in `templates/sale-money`: `incoming_order` (customer, sale, unit, `purchase_order`, `source_key` unique, maker's reference, expected date, current milestone, internal note) and `incoming_update` (order, kind `milestone`|`message`|`document`, milestone, planned day, reached at, text, attachment, `audience` `internal`|`customer`, origin `person`|`maker`|`customer`). Milestones: `ordered`, `confirmed`, `in_production`, `shipped`, `arrived`, `ready`, `delivered`, `invoiced`, `serviced`; the pack may rename them.

`incoming.create` `{ saleId, configurationId?, commandId }` (always) needs signed terms (port `agreement`), makes the draft purchase order (`T17O`) with the costs and the `incoming_order`. The maker is told only when a person places the purchase order. `source_key` is `<sale id>:<line>`, so a second call answers the first order. `incoming.link` sets the maker's reference (always). A maker's update finds its order by connection and reference; no match goes to a person as a notice and changes nothing.

The portal role `incoming_customer` reads an `incoming_order` when `customer = user.portalRecord`, with `purchase_order`, `internal note`, maker's reference and sale hidden, and an `incoming_update` only when `audience = customer`; it may create one of kind `message` with audience `customer`. The default audience is `internal`.

### 4.6 TFIN5: tax on the margin (`invoicing.margin`)

**The pack format.** `PackTaxCode` gets the optional member `margin: { taxedBy: string; goods: 'second_hand' }`. `TaxSection` gets the optional member

```ts
marginScheme: {
  checkedOn: string; validFrom: string; validTo?: string;
  sellers: ('private_person' | 'margin_seller' | 'exempt_no_deduction' | 'small_exempt_fixed_asset' | 'eu_fixed_asset_not_reportable')[];
  newUnit: { monthsSinceFirstUse: number; usage: number; usageMeasure: 'distance_km' } | null;
  excludes: ('export' | 'foreign_buyer_vat_number' | 'own_vat_number_purchase' | 'imported_by_seller')[];
}
```

`FigureSelector` gets `schemes?: ('none' | 'margin')[]`; a selector without it means `['none']`, so every box of today keeps its meaning. `vocabulary.ts` gets the roles `sales_margin`, `sales_margin_loss`, `customer_advances`, `held_money` as **optional** roles: a pack without them still loads. The validator checks that `taxedBy` is a code of category `S` in the same pack, that the margin code has category `E` and an exemption code, and that a code with `margin` needs the section.

**Sweden** (new pack version): code `M25` "Second-hand goods, margin scheme 25 %", category `E`, `rateClass` `standard`, rate 0, `VATEX-EU-F`, text "vinstmarginalbeskattning för begagnade varor", `margin: { taxedBy: 'S25', goods: 'second_hand' }`; accounts 2616 (output tax), 3211 and 3212 (sales with and without a taxed margin); box 07 = `sales_base` with `schemes: ['margin']`; boxes 10 `schemes: ['none', 'margin']`; box 42 stays `none`. The EU layer gets only the rules that hold in all member states (`excludes`, `sellers`); no other country has a margin code until its pack is verified. A government draft would change the Swedish rules from 1 January 2028, so `validTo` exists.

**Does the unit qualify?** `marginEligibility` in `packages/tax/src/margin.ts`, pure, needs no unit record (section 10.1). `PurchaseFacts` is written out in section 10. No facts, a seller who is not identified, or normal tax charged by the seller: refused.

**The calculation**, per unit, in the legal entity's own currency:

```
margin = sale price of the line - price paid to the seller
tax    = max(0, round(margin x rate / (100 + rate)))      half away from zero
base   = margin - tax
```

| Bought | Sold | Margin | Tax | Base |
| --- | --- | --- | --- | --- |
| 80,000.00 | 100,000.00 | 20,000.00 | 4,000.00 | 16,000.00 |
| 80,000.00 | 75,000.00 | -5,000.00 | 0.00 | none |
| 900.00 | 1,000.00 | 100.00 | 20.00 | 80.00 |
| 81,234.00 | 99,900.50 | 18,666.50 | 3,733.30 | 14,933.20 |
| 10,000.00 | 12,345.67 | 2,345.67 | 469.13 | 1,876.54 |

A loss on one unit never lowers the tax on another. Repairs, transport by others and interest are not part of the purchase price; their input tax is deducted as usual.

**Posting.** The rule `invoiceEntry` stays; a margin line is given to the new rule `marginLines` of `@erp/ledger`. For the first example:

| Account | Debit | Credit | Tax code |
| --- | --- | --- | --- |
| Receivables | 100,000.00 | | |
| 3211 sales, taxed margin | | 16,000.00 | `M25` |
| 3211 sales, purchase share | | 80,000.00 | none |
| 2616 output tax | | 4,000.00 | `M25` |

The purchase share has no tax code because the return's instructions name no box for it; the accountant line of section 8 asks. With a loss, 75,000.00 goes to 3212 without a tax code. The tax report then shows 16,000.00 in box 07 and 4,000.00 in box 10.

**Mixed invoices.** A margin line may stand beside lines with normal tax. It is refused beside a line of ordinary exemption (`margin_with_exempt`), because the invoice's tax rows and the European format allow one reason for category `E` and rate 0. The person makes two invoices.

**Refusals**, all at posting and in the preview: `margin_not_enabled`, `margin_not_offered` (no scheme for the country or day), `margin_unit_missing`, `margin_quantity` (one unit per line), `margin_facts_missing`, `margin_seller`, `margin_seller_unknown`, `margin_new_unit`, `margin_export`, `margin_buyer_vat`, `margin_imported`, `margin_own_vat_purchase`, `margin_with_exempt`, `margin_already_sold` (a live margin line for the unit exists).

**Credit notes.** The margin is computed again from what is left of the price, and the change is booked. Example: 5,000.00 of 100,000.00 credited: margin 15,000.00, tax 3,000.00, so tax falls by 1,000.00. A full credit books the whole tax back and frees the unit for a new sale; its purchase facts stay.

**What the customer gets.** The line, the full price, the text, no tax amount. PDF and e-invoice read the invoice records only.

Procedures: `margin.facts.get`, `margin.preview` `{ invoiceId }` (read, need the right to see the unit's cost), `margin.facts.set` (always), `margin.line.setUnit` `{ invoiceLineId, unitId }` (write; also with `ledger.unit_cost` alone, because `TFIN12` needs the unit for normal tax too).

### 4.7 TFIN6: advances and money held (`advances.core`)

The functions are written out in section 10. Procedures `advances.request` (write), `.receive`, `.apply`, `.unapply`, `.payBack`, `.cancel` (always), `.get`, `.list` (read). Rights: `pay` on the invoice type for money in and out, `update` for `apply`.

**Receiving an advance.** One change writes the move (`posting_state 'pending'`) and an event. The job `advances.settle` then creates the invoice with `createInvoiceDraftInChange` (one line per tax part, text "Advance", the product's revenue account set to role `customer_advances`), posts it with date = the day received, and records its payment. Each of these three has a command id made from the move's id, so a killed job goes on where it stopped. The move becomes `done` last.

**Split of an advance.** 10,000.00 with 25 %: 8,000.00 and 2,000.00. Not every sum can be split exactly: with 25 %, 10,000.02 cannot. The invoice is then made for the nearest lower exact sum (10,000.01), and the one minor unit goes to the role `rounding` (`advance_moves.rounding`).

**On the final bill.** `applyAdvances` reserves under a lock and adds one negative line per tax part to the draft. At posting, the extension `advances` checks that the lines still match the reservations and turns them into `used`. Example: price 100,000.00 with 25 %, advance 10,000.00: net 80,000.00 less 8,000.00 = 72,000.00, tax 18,000.00, to pay 90,000.00. A bill that would fall below zero is refused; the rest of the advance is paid back.

**Ledger** (roles; both documents through `T18A`): receipt: bank 10,000.00 against advances 8,000.00 and output tax 2,000.00. Final bill: receivables 90,000.00, advances 8,000.00 against sales 80,000.00 and output tax 18,000.00. `vatRoleOf` counts a line with a tax code on an account of report line `bs.liabilities.advances` as `sales_base`; account 2420 moves to that new line. So the return shows the base when the money comes, and only the rest at the end.

**The rest of an advance.** `payBack` of 4,000.00 makes a credit note on the advance invoice (3,200.00 and 800.00), posts it and records the repayment. Crediting the final bill in full releases its uses.

**Money held** (`security`, `unplaced`): a ledger source of its own, `held_money`: bank against `held_money`, and the reverse when paid back. Use on an invoice: `recordPaymentInChange` with method `other` in the same change as the use, and `held_money` against role `other_payment`, so that this account ends at zero. Every move checks the period lock (`sales`) of its day.

### 4.8 TFIN9: combined invoices and runs (`invoicing.combine`, `invoicing.runs`)

`defineBillingSource({ typeKey, read(ctx, ids): BillableItem[] })` is how a job, a rental period or an order offers itself: `BillableItem = { sourceTypeId, sourceId, part, legalEntityId, customerId, currency, internal, lines: NewInvoiceLine[] }`. An item with `internal: true` is refused (`internal_source`).

`invoicing.sources.draft` `{ items, commandId }` makes one draft with a heading line per job. `invoicing.sources.combine` `{ invoiceIds ≤ 50, commandId }` puts drafts of one customer, legal entity and currency together, at most 1,000 lines, in one transaction:

1. lock the drafts by id; all must be drafts the caller may update;
2. `createInvoiceDraftInChange` with all lines, in order, with a heading per old draft;
3. for every registered draft source, `owns`, then `moved`;
4. `removeInvoiceDraftInChange` for each old draft.

```ts
// packages/server/src/invoicing/draft-sources.ts
defineDraftSource({
  key: string;
  owns(c, invoiceIds: string[]): Promise<string[]>;            // which of these drafts are tied to me
  moved?(c, i: { from: string[]; to: string; lines: Map<string, string> }): Promise<OutboxEvent[]>;  // old line id -> new
});
```

A source that owns one of the drafts and has no `moved`: `draft_not_movable`, with the source's name. Registered: `sources` (this track), `advances` (`TFIN6`), `units` (`TFIN5`), `recurring` (`TRNT2`: `moved` calls `moveBilled(c, { from, to, lines })`), and part 49's settlement if it plans on drafts. Whichever of two tracks comes second registers and tests it. A repository check, `tools/checks/draft-sources.mjs`, fails when a tenant migration has a column that names an invoice and its table is neither registered nor on the check's list with a reason. `invoicing.sources.credit` `{ invoiceId, sources, commandId }` drafts a credit note with the lines of these jobs only; when it is posted, those jobs are `released` and can be billed again. All are class write; a draft is not money.

`invoicing.runs.start` `{ action, invoiceIds ≤ 5,000, settings, commandId }`, `.stop`, `.continue` (always), `.get`, `.items` (read). The job `invoicing.run` works in slices of at most 15 seconds, one invoice after the other, each with command id `<run>:<invoice>`. `print` joins the stored PDFs with `@cantoo/pdf-lib` 2.11.1 (MIT) into files of at most 200 invoices.

### 4.9 TFIN10: paying by link or code (`payments.invoices`, `payments.swish`, `payments.payouts`)

```ts
interface LocalPaymentProvider {
  key: string; currencies: string[]; way: 'redirect' | 'code'; maxAmount: number;
  create(r: { instructionId: string; amount: number; currency: string; reference: string; text: string;
    returnUrl: string }): Promise<{ providerRef: string; url?: string; code?: string; validUntil: string }>;
  read(providerRef: string): Promise<{ state: 'waiting' | 'paid' | 'failed' | 'expired'; amount: number }>;
  refund(i: { instructionId: string; providerRef: string; amount: number }): Promise<OutState>;
  payout?(i: { instructionId: string; payee: Payee; amount: number; currency: string }): Promise<OutState>;
  readOut(instructionId: string): Promise<OutState | null>;
}
```

`card` wraps `TWS9` with the payment purpose `invoice` (`definePaymentPurpose`); its largest amount is 999,999.99. `swish` uses the merchant's own instruction id, so a repeated call is the same payment. It needs a client certificate; `@erp/egress` gets the option `clientCertificate: { certSecret, keySecret }`, used only by a connector that declares it.

**The way of a payment.** `invoicePayments.linkCreate` `{ subject, subjectId, commandId }` makes a request and a link `https://<workspace host>/api/invoice-pay/<token>`; only the hash of the token is stored. The page reads the amount still open, asks the provider, and shows the provider's page or a code. It is one plain page (it cannot be tried without one). When the provider says paid, one transaction stores the event and sets `settled_state 'pending'`. The job `invoicePayments.settle` then writes, in one change, the payment (`recordPaymentInChange`), any `unplaced` rest and `settled_state 'done'`.

**Twice, or too much.** The invoice gets at most what is open. The rest goes to `advances` as `unplaced`. So a second payment of 90,000.00 for a paid invoice becomes 90,000.00 of unplaced money, and nobody's books are wrong.

**Out.** `invoicePayments.refund` and `.payout` (always; a fresh sign-in, no support session) write `outgoing_payments` with the instruction id first; the job sends. An answer that is lost sets `unknown`, and only `readOut` may end that. Refunds of a request never exceed `paid_amount`. A payout pays an open supplier bill, at most the daily sum the admin set (default 0: off); success calls `recordSupplierPaymentInChange`. For part 49 this track registers `definePayoutSender` (its `buying/ports/payout.ts`), so that an approved line to a private seller can be sent. The payee's number is sealed.

Procedures of class never: `linkCreate`, `linkShow` (they return a working link). The sending of a link by e-mail is `invoicePayments.linkSend` (always).

### 4.10 TFIN7: outside accounting systems (`accounting.links`)

```ts
interface AccountingAdapter {
  key: string;
  accounts(): Promise<{ number: string; name: string; active: boolean }[]>;
  openPeriod(day: string): Promise<boolean>;
  post(v: { ref: string; day: string; text: string; lines: { account: string; debit: number; credit: number }[] }): Promise<{ id: string; number: string }>;
  findByRef(ref: string, day: string): Promise<{ id: string; number: string; lines: … }[]>;
  canFindByRef: boolean;
}
```

`ref` is `ERP-<entry number>-<first 8 of the entry id>` and stands in the voucher's text. The job takes entries of the ledger posted from `start_date`. It writes `sending`, commits, calls, writes `sent`. After a lost answer the state is `unknown`: the next run looks for `ref`; found once: `sent`; not found: sends again; found twice, or a system that cannot search: a person decides (`accounting.postings.settle`).

**Before it is switched on**: `accounting.links.test` sends one voucher of 1.00 between two mapped accounts and its reverse, reads both back and compares account by account. Only then does `.activate` work, and only while the map is the one that was tested (`tested_hash`).

**Blocked** entries carry the reason (`account_unmapped`, `account_closed`, `period_closed`, `rejected`). A person corrects the map or the period and calls `accounting.postings.replay` `{ ids | all }`. An entry already `sent` cannot be replayed. `accounting.links.compare` `{ month }` lists sums per account on both sides.

First adapters: Fortnox and Visma eAccounting as connectors with OAuth (`connectors.fortnox`, `connectors.visma_eaccounting`), a stand-in, and a file for others is what `T18S` (SIE) gives already. The npm package `fortnox` 1.1.4 (MIT) was last changed in 2022 and is not used. All procedures that change are class always; the lists are read.

### 4.11 TFIN11: bank statements (`bank.statements`)

Formats: `camt.053` versions 02 and 08, and CSV with a saved column map. The XML is read with `saxen` 12.1.0 (MIT, no entities; `TIMPR` brings it, else the step adds it); `camt-parser` 2.1.0 (MIT) keeps the whole document in memory and does not check sums, so the mapping is our own. A file is refused when its lines do not lead from the opening to the closing balance, when the account is not known, and answers "already imported" for the same content. Lines of an overlapping file are recognised by `line_hash` with a count per day.

`defineMatchTarget({ kind, candidates(ctx, line), settle(ctx, line, target, amount, commandId), undo })`. Targets of this track: `invoice`, `supplier_bill`, `advance`, `ledger_account` (fees, interest, the transfer of a payment provider against its clearing account). Proposals: `sure` when the reference is exactly one open document's and the amount is equal; `likely` for a reference with another amount, or for amount and name; else none. `bank.lines.propose` is read; `bank.matches.confirm` `{ items ≤ 500, commandId }` and `.undo` are always. One line may be split over several targets; the parts never exceed it. Money without a target becomes `unplaced`.

`bank.accounts.compare` `{ day }` answers: balance at the bank, balance in the ledger, open lines, difference.

### 4.12 TFIN12: the cost of a sold unit (`ledger.unit_cost`)

A company switches it on per legal entity with a start day. The ledger source `unit_stock` books one entry per row of `unit_stock_moves`; its id makes a second booking impossible. The rows are written by the job `unitStock.follow` from two events: a cost was added to a unit (TIP3), and an invoice or credit note was posted.

| Move | When | Debit | Credit |
| --- | --- | --- | --- |
| `in` | a cost from a posted supplier bill, unit unsold | `inventory` | the account the bill line was booked on |
| `out` | an invoice line with the unit is posted | `cogs` | `inventory`, all that is held |
| `late` | a cost comes after the sale | `cogs` | the account the bill line was booked on |
| `back` | the sale line is credited in full | `inventory` | `cogs`, all that was booked out for that line |
| `released` | scrapped, or taken into own use | `stock_adjustment` | `inventory` |
| `opening` | stock that stood in the books at the start day | no entry; the amount is only noted | |

Example: bought for 80,000.00, repair bill 4,000.00 net, sold for 100,000.00 with tax on the margin (tax 4,000.00). Stock goes to 84,000.00 and back to 0; the two purchase accounts go back to 0. Income 96,000.00 less cost 84,000.00 = 12,000.00, which is the unit's margin after tax: 20,000.00 - 4,000.00 - 4,000.00. The same unit sold with normal tax at 100,000.00 net: 16,000.00. A cost of 500.00 that comes later: cost of goods sold 84,500.00. A full credit note then puts 84,500.00 back into stock.

- A bill line that a person already booked on the stock account gives an `in` without an entry of its own.
- A price reduction (part credit) moves no cost.
- A unit that is not ours (consignment, a customer's) never gets an `in`. When a consignment is bought at the moment of the sale, its cost arrives as `late`.
- Own work and other costs that no supplier bill carries are in the unit's margin but not in the ledger. They are not booked by guess.
- `unitStock.compare` `{ unitIds | month }` (read; needs the right to see costs) sets the unit's margin beside the ledger and names every difference: `not_in_ledger`, `waiting`, `before_start`, `booked_by_stock`. No difference without a name is allowed.

Other procedures: `unitStock.start` `{ legalEntityId, startOn, opening: { unitId, amount }[] }` (admin, always), `unitStock.release` `{ unitId, reason, on, commandId }` (always).

### 4.13 Jobs and events

| Job | Queue | When |
| --- | --- | --- |
| `saleSuppliers.read` | interactive | a supplier's call back; every 15 minutes for open ones |
| `financing.expire`, `cover.expire` | automation | hourly |
| `financing.sweep` | automation | every 15 minutes: deletes sealed rows past their time |
| `configurator.import`, `bank.import` | bulk | a file |
| `advances.settle` | interactive | its event; swept every 5 minutes |
| `invoicing.run` | bulk | a run |
| `invoicePayments.settle`, `.send`, `.look` | interactive | events; open ones every 2 minutes for an hour, then hourly |
| `unitStock.follow` | automation | cost added, document posted; swept hourly |
| `accounting.send` | automation | ledger entries posted; swept every 15 minutes |

Events: `financing.application.changed`, `cover.changed`, `incoming.updated`, `advances.changed`, `invoicing.sources.changed`, `invoicePayments.changed`, `accounting.posting.changed`, `bank.statement.imported`, `unit.stock.moved`, each `{ id }` and, where there is one, `{ sourceTypeId, sourceId }`. No event carries money or a person's data.

## 5. Isolation, sign-in and permissions

New tables, procedures and jobs get rows in the isolation suite (K1) and the permission matrix (K2). No sign-in rule changes. Attack cases:

1. A supplier's call back with tenant A's connection id and tenant B's reference changes nothing.
2. A pay link of A opened on B's host: not found, with the same answer and time as an unknown token.
3. A job of A with an event that names B's advance, run, request, entry or bank line reads and writes nothing.
4. A member without the right to `sale_income` finds no trace of an amount: list, search, export, totals, history, workflow, assistant, the `financing.offers` answer.
5. A portal customer and a public link get no margin, commission, cost, purchase order or internal update; also not through an error text.
6. A posted margin invoice: PDF text, UBL file, `portal.records.get`, CSV and the outbox events hold none of the numbers of `invoice_margin_lines`. The test searches for each number in every usual writing.
7. A second legal entity: an advance of one cannot be used on a bill of the other; a run mixes none.
8. A support session cannot refund, pay out, submit an application or activate a link.
9. `combine` of drafts of two customers, two legal entities, or one draft the caller may not update: refused, nothing moved.
10. Two advances applied by two people at once, two runs over the same invoice, two confirmations of one bank line: one wins.

**What the independent reviewer examines on Fable at high effort** (`autobuild/COORDINATION.md`, section 13). Point 2, code that moves or limits money: `TFIN5` step 11, `TFIN6` step 9, `TFIN10` step 12. Point 1, isolation or permissions: `TFIN2` step 9 (an open route that picks the tenant; the hidden income), `TFIN8` step 7 (what a customer sees). Point 4: one review of this design. Every other review runs on Opus at high effort by an agent that did not see the work.

## 6. Frozen contract clauses changed

| File, clause | New wording | Why |
| --- | --- | --- |
| `docs/contracts/permissions.md` 6.1 (the only files that may import `@erp/records/system`) | adds, each by the track that writes it: `packages/server/src/financing/applications.ts` and `packages/server/src/sale-money/income.ts` (TFIN2), `cover/covers.ts` (TFIN3), `invoicing/margin/posting.ts` (TFIN5), `advances/posting.ts` (TFIN6), `invoicing/sources.ts` (TFIN9), `invoicing/draft.ts` (first of TFIN6, TFIN9, TRNT2), `ledger/sources/unit-stock.ts` (TFIN12) | they write system columns or rows inside a posting |

Three open routes are new (`/api/hooks/sale-suppliers/<id>`, `/api/hooks/invoice-payments/<provider>`, `/api/invoice-pay/<token>`). No frozen clause lists open routes; each stands behind the route limiter (`docs/HOWTO.md`) and gets a paragraph in `docs/THREAT_MODEL.md`. Each finds its tenant from a stored id or hash, never from the body.

The country pack format is versioned data with a validator and tests, not a frozen clause; its new members are optional and the format number stays 1. If the planner finds a contract test on it, the change is recorded in `docs/DECISIONS.md` and reviewed under the owner's standing consent.

## 7. What people using the app notice

Nothing while the keys are off. A pack update adds one tax code to the Swedish list; `finance.tax.codes.list` leaves out codes with `margin` while `invoicing.margin` is off. Account 2420 moves to its own line of the balance sheet, with the same total. Normal pages load no code of this part: the two pure packages are imported only by the blocks that use them later.

## 8. Stand-ins, and what only the owner can do

Every supplier has a stand-in, `demo`, that can answer slowly, twice, wrongly or not at all. Nothing is offered to a tenant until contract and key exist. Lines for `docs/HUMAN_TODO.md` (proposals; no contract, price or access was checked):

- **Lender.** Sweden: ask Santander Consumer Bank, DNB Finans and Wasa Kredit for access to their application interface for dealers' systems. United States: RouteOne or Dealertrack. Confirmed when a test application comes back approved in the stand-in's place.
- **Insurer and guarantees.** Sweden: If or Länsförsäkringar, and a guarantee company. Confirmed by a test policy number.
- **Swish.** Each company signs with its own bank and uploads its certificate; the platform needs the test certificate only. Confirmed by a test payment and a test refund.
- **Fortnox and Visma eAccounting.** Register the platform as an integration partner; set `OAUTH_FORTNOX_CLIENT_ID/SECRET` and `OAUTH_VISMA_EACCOUNTING_CLIENT_ID/SECRET`. Confirmed by the test voucher.
- **Lawyer.** Sweden: what must be shown with a monthly cost (the consumer credit act in force since 20 November 2026), whether showing or arranging credit or insurance needs a licence or registration, and the sentence about commission. United States: the same under federal and state rules.
- **Accountant, Sweden.** Confirm: the split of a margin sale over 3211, 3212 and 2616; that the purchase share belongs in no box; advances as a negative line; tax on an advance at receipt and its exceptions (building work, goods to other EU countries); 2420 and the account for held deposits; unit costs taken into stock and to cost of goods sold (4.12), and whether own work belongs in the stock value.
- **Accountant, United States.** Which states lower the taxed price for a unit taken in part payment, and whether the tax provider can be told. Until then the set-off stays off there.

## 9. Tests and measurements

| KPI | Target | Track |
| --- | --- | --- |
| KFN1 calculator against a second, slow program (exact fractions, day by day) | 0 differences in 100,000 random cases; the table of 4.1 to the cent | TFIN1 |
| KFN2 the same input on offer, website and server | 0 differences in 10,000 cases, browser and node | TFIN1 |
| KFN3 hidden income and margin | 0 numbers found over all ways out (cases 4 to 6) | TFIN2, TFIN5 |
| KFN4 supplier fails at each point (before, during, after the call) | 0 applications sent twice, 0 covers active without a number | TFIN2, TFIN3 |
| KFN5 money kept: received = returned + used + reserved + left, after 10,000 random steps with kills | 0 differences; ledger role `customer_advances` and `held_money` equal the tables | TFIN6 |
| KFN6 a payment reported 1 to 5 times, in any order, with kills | one payment each; every excess in `unplaced` | TFIN10 |
| KFN7 outside vouchers after kills at each point | one per entry in 10,000; sums equal | TFIN7 |
| KFN8 a run of 5,000 invoices, killed 20 times, stopped twice | each posted once, no gap in the numbers | TFIN9 |
| KFN9 margin deals: 20 examples written by hand before the code | invoice, journal and tax report equal to the cent | TFIN5 |
| KFN11 1,000 random lives of units (costs, sale, late cost, credit, kills) | the stock account equals the sum of `held`; ledger result per unit = margin less the named differences | TFIN12 |
| KFN12 `combine` over drafts with periods, advances, units and jobs, two at once, with kills | every tie moved or nothing; no source billed twice | TFIN9 |
| KFN10 statement of 10,000 lines | imported in at most 60 s; proposals for a page of 100 lines at most 500 ms at p95 | TFIN11 |

Every track also runs `pnpm verify`, `pnpm test:e2e`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`.

### Scale and reliability

| Question | Answer | Measured by |
| --- | --- | --- |
| 5,000 tenants | Schedules read only tenants with open rows (a partial index per state). `accounting.send` starts from events; its sweep looks for tenants with an active link. | 5,000 tenants, 50 active: one round of all sweeps under 60 s, no query over 50 ms (`pnpm kpi:sale-money --scale`) |
| Killed or run twice | Every outside effect has an id written before the call. Every step after it has a command id from that row. | KFN4 to KFN8 |
| Cost to normal pages | Nothing is loaded or read. Posting an invoice without lines of this part costs three indexed reads. | bundle size unchanged; `postInvoice` at p95 at most 5 ms slower |
| Off for one tenant | Its feature keys. Jobs end at once; open payments and applications are still read to their end, so that no money is lost, and nothing new starts. | a test per key |
| Off for all | `platform.module_stops` (part 55, D27): `moduleStopped(key)`, staff `moduleStops.set`, read every 5 s, no deployment. Keys: `financing`, `cover`, `configurator`, `incoming`, `margin`, `advances`, `invoicing.runs`, `payments.invoices`, `accounting`, `bank`, `unit_stock`, and `supplier.<key>` for one outside supplier. A stop ends jobs and changing procedures; rows keep their state and go on afterwards. Money already on its way is still read and booked: only the key `payments.invoices.settle` stops that. | a test per key: no call and no write 10 s after the stop |

`tools/kpi/sale-money.mjs` is written by the first track that needs it (`TFIN2` or `TFIN6`); the others add cases.

## 10. Interfaces other parts rely on

These names and shapes are fixed. A change after a part has used them needs a line in `docs/DECISIONS.md`.

### 10.1 What a purchase records (for TBUY1, TBUY3, TBUY4)

```ts
// packages/tax/src/margin.ts, exported from @erp/tax. Pure.
export interface PurchaseFacts {
  v: 1;
  legalEntityId: string;                       // who bought it
  acquiredOn: string;                          // YYYY-MM-DD, the day it became ours
  seller: {
    kind: 'private_person' | 'business';
    country: string;                           // ISO two letters
    identified: boolean;                       // name and address are recorded and can be shown
    businessReason: null                       // only for a business
      | 'margin_seller'                        // sold it to us under the margin scheme (its paper says so)
      | 'exempt_no_deduction'                  // sold it exempt, never could deduct tax on it
      | 'small_exempt_fixed_asset'             // small business free of tax, its own fixed asset
      | 'eu_fixed_asset_not_reportable';       // other EU country, not obliged to report, fixed asset
  };
  taxOnPurchase: 'none' | 'margin_scheme' | 'normal';   // what the seller's paper shows
  ownVatNumberUsed: boolean;                   // bought from another EU country with our VAT number
  importedByUs: boolean;
  paidToSeller: { amount: number; currency: string };   // see the rules below
  paidToSellerBase: { amount: number; currency: string; rate: string | null };  // legal entity's currency, that day's rate
  source: { typeId: string; id: string };      // the supplier bill or the purchase case
}
export const purchaseFactsSchema: z.ZodType<PurchaseFacts>;
export function purchaseFactsIssues(f: PurchaseFacts): { path: string; code: string }[];
```

```ts
/** Pure; no unit record and no database: also for a bid, before there is a unit. */
export function marginEligibility(i: {
  facts: PurchaseFacts;
  unit: { firstUseOn: string | null; usage: number | null; usageMeasure: 'distance_km' | 'other' | null };
  sale: { day: string; buyerCountry: string | null; buyerVatNumber: boolean; export: boolean } | null;  // null: not known yet, taken as a sale at home to a private buyer
  scheme: MarginScheme | null;                 // of the country pack on that day; null: 'margin_not_offered'
}): { ok: true } | { ok: false; reasons: string[] };
export function marginTax(i: { sale: number; purchase: number; rate: string }): { margin: number; tax: number; base: number };
```

If `@erp/tax` may not depend on Zod when the step is built, the schema stands in `packages/api-contract/src/schemas/margin.ts` and the type stays here.

Rules for whoever writes them:

- The facts are written **when the purchase is closed**, in the same change as the owner's change of the unit, and are never guessed later. Missing or `identified: false` means: normal tax at the sale.
- `paidToSeller` is everything the seller gets for the unit, in all forms: money, the agreed value when the unit is taken in part payment, and the loan paid off in the seller's place. It does **not** hold repairs, transport by others, interest, or fees to third parties.
- For a unit in part payment it is the **agreed value**, not the difference paid.
- If a cost is corrected later, the facts are replaced only while no margin line exists for the unit (`marginSold(ctx, unitIds)` answers).
- Part 49 keeps the facts in its own table, because a migration never points at a higher part. It exports `purchaseFactsOf(db: TenantDb, unitIds: string[]): Promise<Map<string, PurchaseFacts>>`. The port `purchase-facts.ts` asks it first, then `tenant.unit_purchase_facts`.
- **Whichever of `TBUY1` and `TFIN5` is built first creates `packages/tax/src/margin.ts` with exactly this type.** The same file then gets `marginEligibility` and `marginTax` from the first of them that needs them. `marginSold(ctx, unitIds): Promise<Set<string>>` stands in `packages/server/src/invoicing/margin/index.ts`.
- A consignment sale (`TBUY4`) has no purchase facts until the company owns the unit.
- The purchase price, and so the facts, are cost: hidden from who may not see costs.

Also offered: `marginPreview(ctx, { unitId, salePrice }): { qualifies, reasons, margin, tax }` for the buying calculation and the offer; it needs the right to see costs.

### 10.2 Advances and money held (for TRNT3, TBUY3, TSAL2, TSHO5, TWRK2)

```ts
// packages/server/src/advances/index.ts
type Source = { typeId: string; id: string };
requestAdvance(ctx, i: {
  kind: 'advance' | 'security'; legalEntityId: string; customerId: string; source: Source;
  amount: number; currency: string;                 // what the customer pays, tax included
  taxParts?: { taxCode: string; amount: number }[]; // only 'advance'; together = amount; the codes of the goods to come
  dueOn?: string; commandId: string;
}): Promise<{ id: string }>;
receiveAdvance(ctx, i: { advanceId: string; amount: number; receivedOn: string;
  method: 'bank' | 'card' | 'cash' | 'other'; reference?: string; commandId: string }):
  Promise<{ moveId: string; invoiceId: string | null; state: 'pending' | 'done' }>;
applyAdvances(ctx, i: { invoiceId: string; uses: { advanceId: string; amount: number }[]; commandId: string }): Promise<void>;
unapplyAdvances(ctx, i: { invoiceId: string; commandId: string }): Promise<void>;
payBackAdvance(ctx, i: { advanceId: string; amount: number; paidOn: string;
  method: 'bank' | 'card' | 'cash' | 'other'; reason: string; commandId: string }): Promise<{ moveId: string; state: 'pending' | 'done' }>;
cancelAdvance(ctx, i: { advanceId: string; commandId: string }): Promise<void>;   // only while nothing was received
advancesOf(ctx, q: { source: Source } | { customerId: string }): Promise<AdvanceView[]>;
interface AdvanceView { id: string; kind: 'advance' | 'security' | 'unplaced'; state: 'requested' | 'open' | 'settled' | 'cancelled';
  currency: string; requested: number; received: number; returned: number; reserved: number; used: number; left: number }
```

- **`advance`**: applied to a **draft** invoice of the same legal entity, customer and currency; it adds negative lines. It never sets a payment.
- **`security`** and `unplaced`: applied to a **posted** invoice; it records a payment and never touches the lines. `applyAdvances` chooses by kind and refuses a mix (`advance_kind`).
- A rental deposit for `TRNT3`: `requestAdvance({ kind: 'security', source: the agreement })`, `receiveAdvance`; at return, make and post the final bill, `applyAdvances` for what is owed, `payBackAdvance` for `left`. Damage is always an invoice line first.
- Every function is safe to call again with the same `commandId`. `pending` means the money is recorded and its invoice follows within minutes.
- Refusals: `advance_too_much`, `advance_other_customer`, `advance_other_entity`, `advance_currency`, `advance_state`, `advance_tax_parts`, `invoice_not_draft`, `invoice_not_posted`, `bill_below_zero`, `period_locked`, and `FORBIDDEN`.
- Event `advances.changed { id, sourceTypeId, sourceId }` after each step.
- **A unit taken in part payment is not an advance.** Its set-off belongs to `TBUY3` (part 49, D17): a supplier bill for the agreed value, set off by two payments in one change, and only in a country whose pack has the rule `buying.partPayment`. No function here does that, and `advances` must not be used for it.

### 10.3 The other interfaces

| Function or shape | For |
| --- | --- |
| `@erp/financing`: `calculate`, `planToInput`, `sameResult`, `Snapshot = { engine, planVersionId, input, result }` | TSAL2 (saves it in the offer version), TSHO1 |
| `financingOffers`, `publicFinancing` | TSAL2, TSHO1, TSHO5 |
| `saleIncome(ctx, saleIds)` | TSAL2 (inner margin), TFIG2 |
| `registerCoversForSale` | TSAL5, TSHO5 |
| `configurationIssues`, `configurator.save` | TSAL2 |
| `defineBillingSource`, `sourcesOf(ctx, sources)` (is this job billed, on which invoice) | TWRK2, TRNT2, TRNT5 |
| `setLineUnit(ctx, { invoiceLineId, unitId })` | TSAL2, TBUY3 when they make an invoice for a unit |
| `defineDraftSource`, `removeInvoiceDraftInChange` | every module that ties something to a draft invoice: TRNT2, TBUY3 |
| `unitStock.compare`, `unitLedgerOf(ctx, unitIds)` | TFIG2, the owner's monthly check |
| `definePostingExtension` | any part that must check at posting |
| `defineMatchTarget`, `definePaymentProvider`, `defineAccountingAdapter` | later suppliers |

## 11. Corrections

- **TFIN4 is cut in two.** Lists and configurator are useful to a company without any order to a maker. `TFIN8` holds the orders and needs `TFIN4`, `TSAL4`, `T17O`, `T20B`; `TFIN4` needs only `TSAL2`.
- **TFIN6 is cut in three.** `TFIN6` advances and money held; `TFIN9` combined invoices and runs; `TFIN10` paying by link or code. Together they were about 30 steps. `TRNT3` needs only `TFIN6`. `TSHO5` needs `TFIN10` as well, because it holds and refunds a payment: the line of part 56 should say so.
- **TFIN7 is cut in two.** `TFIN7` outside systems, `TFIN11` bank statements: they share no code.
- **TFIN12 is new.** No track booked the cost of a sold unit (part 49, section 11, point 7). It needs `TIP3`, `T17L` (how a bill line was booked), `T18A` and `TFIN5` (which unit stands on an invoice line).
- **Part 49 names `TFIN6` for sending a payout**; after the cut that is `TFIN10`. It stays optional there.
- **Needs.** `TFIN3` needs `TFIN2` (the shared supplier code and `sale_income`), and through it `TSAL2`. `TFIN5` also needs `T18A` (posting), `T18V` (the tax report) and `T15S` (PDF and e-invoice, where the margin must not leak). `TFIN6` needs `T18A` and no longer `T15S` and `TWS9`. `TFIN10` needs `TFIN6`, `TWS9`, `T17I` (payout of a supplier bill), `T18A`. `TFIN9` needs `T15I`, `T15S`. `TFIN11` needs `TFIN6`, `T17I`, `T18A`.
- **The plan's "advance invoice"** is made at receipt (D17), not beforehand.
- `docs/plan/ROADMAP.md` calls bank reconciliation "a later module" (`docs/design/part-18.md`): it is `TFIN11`.
- `TWS9` gives a payment page only from the tenant's own **website** addresses. An invoice is also paid by companies without a website, so `TFIN10` widens that check to the workspace address; it is a part of its Fable review.

## What this part assumes of part 48

Each is reached through `ports/unit.ts` or `ports/pack.ts`.

- **A48-1** A unit is a record in the record store of a record type with the neutral key `unit`, keyed by tenant, type and record id like every record; read and written only through the record store and `commitChange`; normal access rules, hidden fields and org units apply. *If not:* the port returns the same shape from elsewhere.
- **A48-2** A unit has a class, identifiers, a title, a life-cycle state, a branch, a legal entity, usage readings with a measure, a year or date of first use, and ownership periods. *If a fact is missing:* fit rules that name it do not match, and `margin_new_unit` asks a person to confirm first use and usage.
- **A48-3** A unit the company does not own is still a `unit` record and never counts as own stock. *If not:* the margin check asks the ownership elsewhere.
- **A48-4** TIP3 gives a unit's money, one function to add costs, and cost and margin as fields that can be hidden per role. *If the right to see costs is expressed otherwise:* `canSeeCost(ctx, unitId)` in the port changes. This part adds no cost entries except a cover's own cost through TIP3's function.
- **A48-5** A module declares its own section of the pack. Ours is `financing: { plans: PlanTerms templates, facts words, programmes }` and `suppliers: { lender, cover, maker }` keys. *If not:* neutral defaults of the module.
- **A48-6** Built-in texts use terms the pack may replace.
- **A48-7** The pack says which modules are on by default; the feature keys decide and start off.
- **A48-8** TIP7's registry is not waited for; the pack names a supplier's key only.
- **A48-53-1** A template in `templates/<name>` can be applied to a workspace beside the first one, by the pack or by staff. *If only one template is possible:* the four record types of `templates/sale-money` become part of the industry template.
- **A48-53-2** The ownership change of a unit is one server function to which a purchase can add a write in the same transaction. *If not:* the facts are written just after it with a command id.

- **A48-53-3** TIP3 sends an event for each cost entry added or written back, and an entry names its source document and, for a supplier bill, the line. *If the line is missing:* the credit goes to the role `purchases_goods` or `purchases_services`, and the comparison says so.

## What this part assumes of other parts not built yet

| Part | Assumed | If not |
| --- | --- | --- |
| T15D, T15I | the functions of `docs/design/part-15.md` 4.4 and 4.6 with these names; negative quantities on lines; a posting function in one transaction | the port changes; without negative lines, an advance needs a prepaid amount in the model and the e-invoice |
| T15S | one stored PDF per document; `buildEInvoice` reads records only | the leak test of case 6 fails and the step repairs it |
| T17I, T17O | `recordSupplierPayment`; a draft order is a normal create | port |
| T18A, T18L | `defineLedgerSource`, `createSystemEntry`; an updated pack adds accounts and roles to an applied chart | step 4 of TFIN5 writes that update |
| T18V | boxes from `FigureSelector` | the selector member moves there |
| TRNT2 | `createInvoiceDraftInChange`, `moveBilled`, `module_stops` as in its design | whichever comes first writes the shared piece; until `recurring` is registered, `combine` refuses drafts with a billed period |
| TBUY3 | `recordPaymentInChange`, `recordSupplierPaymentInChange`, `definePayoutSender` | the first track makes the cut |
| T17L | one function that says on which account a bill line was booked | TFIN12 exports it from that source |
| TWS9 | `definePaymentPurpose`, `preparePayment`, `refundPayment` | port |
| TSAL2 | an offer has versions, a customer, a currency, a planned delivery day; it keeps our snapshot | port `sale.ts` |
| TSAL4, TSAL5 | "are the terms signed" and "delivered on" as functions | a person presses the button |
| T20B | portal roles with `via` and create with a condition | customer messages wait |

## Inventory row -> requirement -> track

| Row | Requirements | Track |
| --- | --- | --- |
| 11.01 calculator | Q53.1 to Q53.5, Q53.11 | TFIN1 |
| 11.02 fit rules | Q53.6, Q53.7 | TFIN1 |
| 22.03 the same online | Q53.8 to Q53.10 | TFIN1 |
| 11.03 applications | Q53.20 to Q53.25, Q53.29, Q53.30 | TFIN2 |
| 11.04 income | Q53.26 to Q53.28 | TFIN2 |
| 11.05 quotes and outage | Q53.40 to Q53.43, Q53.49, Q53.50 | TFIN3 |
| 11.06 registered once, evidence | Q53.44 to Q53.46 | TFIN3 |
| 22.04 expired quote | Q53.42, Q53.47, Q53.48 | TFIN3 |
| 11.07 price lists | Q53.60 to Q53.62, Q53.66, Q53.67 | TFIN4 |
| 11.08 options that do not fit | Q53.63 to Q53.65 | TFIN4 |
| 11.09 order and status | Q53.70 to Q53.73 | TFIN8 |
| 21.09 maker's updates | Q53.74 to Q53.77 | TFIN8 |
| 12.02 tax on the margin | Q53.80 to Q53.93 | TFIN5 |
| 14.08 deposits on the final bill | Q53.100 to Q53.111 | TFIN6 (internal jobs: Q53.123, TFIN9) |
| 12.05 combined invoices, runs | Q53.120 to Q53.129 | TFIN9 |
| 12.06 links, refunds, payouts | Q53.140 to Q53.152 | TFIN10 |
| 21.05 both sides agree | Q53.145, Q53.146 | TFIN10 |
| 12.08 test before switching on | Q53.160 to Q53.163 | TFIN7 |
| 12.09 once after a retry | Q53.164 to Q53.171 | TFIN7 |
| 12.06 bank settlement, the plan's "bank statements" | Q53.180 to Q53.190 | TFIN11 |
| 12.02 unit margin and accounts agree (owner's check) | Q53.200 to Q53.208 | TFIN12 |
