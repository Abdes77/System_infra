# Part 53: financing and money around a sale

Designed on 23 December 2026 by chain C from `docs/research/dealership/inventory.md` (the rows B 11, 12.02, 12.05, 12.06, 12.08, 12.09, 14.08, 21.05, 21.09, 22.03, 22.04), the owner's plan of the same day and the code. Reviewed independently and repaired the same day (`docs/design/part-53-review.md`); fitted to the design of part 48 on 24 December 2026 and to parts 52 and 56 on 25 December 2026 (section 11, "Fitted to parts 52 and 56"). Each track has its own spec in `autobuild/specs/<track>/SPEC.md`.

Words used here. A **unit** is a thing a company sells, rents or works on, one by one (part 48). A **maker** is the manufacturer. **Posting** a document makes it final: it gets its number and never changes. The **margin** is the selling price less the purchase price of one unit. A **stand-in** is code that answers like an outside supplier, for tests. A **port** is one small file through which this part reaches a neighbour, so that a changed neighbour changes one file. **Hidden** means that the record store removes the value before it leaves the server. A **module**, a **holding** and a **panel** are those of `docs/design/part-48.md`: a layer with types and pages, one period in which somebody owned a unit, and a block that a module puts on a page of another.

## 1. What this part delivers, and what stays out

A company can show what a purchase costs in cash, as a loan or as a lease, with the same numbers on the offer and on its website. It sends an application to a lender and follows the answer. It adds insurance and guarantees. It keeps makers' price lists, builds a configuration that fits together, orders it, and lets the customer follow the order. It taxes second-hand units on the margin where the country allows that. It takes advances and deposits and settles them on the final bill. It puts several jobs on one invoice, posts many invoices in one run, and gets invoices paid by link or code. It sends its bookkeeping to an outside accounting system if it wants to, and matches bank statements. The cost of a sold unit reaches the ledger, so that a unit's margin and the accounts agree.

Fourteen tracks: `TFIN1` calculator, `TFIN2` applications and income, `TFIN3` insurance and guarantees, `TFIN4` price lists and configurator, `TFIN5` tax on the margin, `TFIN6` advances and money held, `TFIN7` outside accounting systems, `TFIN8` orders to the maker, `TFIN9` combined invoices and invoice runs, `TFIN10` paying by link or code, `TFIN11` bank statements, `TFIN12` the cost of a sold unit in the ledger, `TFIN13` what other modules do to invoices and payments inside their own change, `TFIN14` paying out through a provider. Each track builds its own screens (section "Screens").

### Two companies

**A company that sells units.** It buys a used machine from a private person for 80,000.00 and sells it for 100,000.00 with tax on the margin, a loan, an insurance and 10,000.00 paid beforehand, which are held without tax until the sale (D17). It uses every track.

**A company that is no dealer at all: an installer of heat pumps.** It has no unit records. With the modules `sale_money` and `billing`, and without the module `unit`, it uses: the calculator with an amount typed by hand, applications to a lender, price lists and the configurator (a pump with options), orders to the maker, advances, one invoice for several jobs, invoice runs, paying by link, the outside accounting link and bank statements. It cannot use the tax on the margin or `TFIN12`, because that needs a purchase per unit, and fit rules that ask about a unit do not match.

### What stays out

- Lending by the platform or by the tenant from its own money: a loan register, instalment collection, reminders. The lender does that.
- A credit decision of our own, storing credit reports, or showing why a lender said no.
- Electronic invoices to the maker, and price lists read by a program from a maker's website.
- Simplified margin tax per period, margin tax for art, antiques and collectors' items, and any margin scheme outside countries whose pack holds verified data.
- In the United States: setting off a unit taken in part payment, and a lower sales tax because of it (D16).
- Reading a bank account through a banking interface, and payment files to the bank. Both need a licence or a contract; files are imported by hand. Payouts through a provider for a legal entity in the United States (4.9). More than one bank account per legal entity (4.11).
- In outside accounting systems: sending invoices instead of entries, as Fortnox offers it (D24); an export for Visma Control, whose users take our SIE file (`T18S`). Prices fetched directly from a maker.
- A taxed advance in a currency other than the legal entity's own; held money may have any currency (4.7).
- The unit taken in part payment, its loan and its set-off (`TBUY3`, part 49). Offers (`TSAL2`), signing (`TSAL4`), the online purchase (`TSHO5`).

## 2. Design decisions

**D1. The calculator is a pure package, `@erp/financing`.** No reading, no clock, no dependency, pattern `packages/stock`. The offer, the website and the server call the same function. Rejected: a formula field (`@erp/formula` has no annuity function and its `POWER` stops at 100), and npm packages: `financial` 0.2.4, `financejs` 4.1.0, `node-irr` 2.0.5 (all MIT) calculate with floating numbers, round nowhere, and know no fees or residual. About 300 lines are written new.

**D2. Whole minor units, exact fractions, one stated rounding.** The rate is decimal text ("5.95"). The regular payment is computed as an exact `bigint` fraction and rounded once, half away from zero, to `roundTo` minor units (1, or 100 for whole crowns). Interest per month is rounded to one minor unit. The last payment takes what is left, so that the balance ends exactly at the residual. When payments fall at the start of a month, the rest after the last payment is `round(residual / (1 + i))` and the last month's interest is the residual less this rest; no other rule always ends exactly. Two computers therefore never differ by a cent.

**D3. The effective yearly rate follows the European formula.** The present value of what the customer receives equals the present value of everything the customer pays; a year is twelve equal months. It is found by halving an interval over sums and products only, which every JavaScript engine computes alike. The interval is halved until both ends round to the same two decimals (at most 100 times, then the lower end counts); nothing is rounded in between. Source read: Annex I of Directive 2008/48/EC. Directive (EU) 2023/2225 replaces it and could not be read; a step of `TFIN1` compares its Annex III before the feature may be shown to consumers.

**D4. What the law wants shown is country data, and off until checked.** The country pack gets a `consumerCredit` section with `checkedOn`. Without it, `publicFinancing` answers `disclosure_unverified` and the website shows no monthly cost. Members may still calculate; the answer carries `disclosure: 'unverified'`, and an offer to a consumer shows the calculation only when the country is verified or an admin has confirmed the text in the settings. The section can also demand the sentence that the seller earns a commission, without its amount. No pack ships with this section filled until the lawyer line of section 8 is done.

**D5. Fit rules are the conditions the platform already has.** `Expr` of `packages/records/src/contract.ts`, evaluated by `packages/records/src/expr/`, over a fixed list of facts (4.1). A fact that a rule names and nobody knows means "does not fit": a restricted plan is never offered on a guess. Plans marked `fallback` are offered only when no other plan of the same kind fits.

**D6. Plans and price lists have versions in tables, not records.** They hold nested tiers and rules, a published version may never change, and offers point at a version. Record fields hold no nested data and records can be edited. An offer saves a **snapshot** (input, result, version id, engine number) in its own offer version; this part keeps no second copy.

**D7. Applications, covers and incoming orders are records.** Lists, role rules, hidden fields, branches, history, search and the portal then work as for every record. Fields that only the server may write are system columns of a typed table (`T15D`). Their types come from the module `sale_money` (D30), never from `templates/crm`.

**D8. Income from financing and insurance is a record type of its own, `sale_income`.** Commission and funding rate never stand on the application, the cover, the plan or the offer. Whoever may not read the type gets nothing from any list, export, total, portal page, print or answer of the assistant, with no field to forget. There is one row per application or cover and kind (a unique key), and `saleIncome()` is the only function that reports it, so it counts once. It is never also written as a negative cost of the unit.

**D9. The person's identity number does not stay with us.** The preferred way is the lender's own page: we send the amount and get a reference. Where a lender takes data directly, the data goes into a sealed row that no procedure returns, is deleted when the lender has accepted it, and in every case after 24 hours. We store the state, the approved amount, the terms and the expiry, never a score or a reason.

**D10. A supplier's call back is a hint.** The open route checks the signature where the supplier signs, stores the event id once, and starts a job that **asks the supplier** for the state. A forged or repeated call can therefore only cause one reading. This holds for lenders, insurers, Swish and makers.

**D11. An outage never makes something true.** A cover is `active` only when the insurer gave its number for it. A lost answer leaves `registering`, and the next run asks for our reference before it sends again.

**D12. The configurator's rules are four plain forms** (`requires`, `excludes`, `one_of`, `includes`) over option codes. Every maker's list uses these; they can be checked by program, and an error names the two options. The condition language was rejected here: it compares fields of a record and cannot say which option to add.

**D13. The tax on the margin is one more tax code of the pack.** The code `M25` has category `E`, rate 0, exemption code `VATEX-EU-F` and the text the law wants. A new member `margin` says by which code the margin is taxed. The way `T15I` computes a document stays unchanged. Rejected: a separate invoice type (two paths), and category `O` (not allowed beside other rows).

**D14. The margin never enters the invoice; it does stand in the journal.** Purchase price, margin and tax stand in the table `tenant.invoice_margin_lines`, which no record type maps. So the invoice record, the portal, the PDF, the e-invoice and the export of invoices cannot carry it. The journal must carry it, because the tax return is read from it: whoever may read `ledger_line` can work out what a unit cost, here as with every cost of goods. **Reading journal lines is therefore a right to see costs.** The base gives it to its roles `finance` and `admin` only (part 18), and no role of our modules names a type of the ledger. `invoicing.margin` and `ledger.unit_cost` can be switched on only after an admin has confirmed the list of people who read journal lines or entries, whose totals say as much, but not the unit's field `cost_total` (`roles_see_cost`). It is made from all roles of a person together; with the base as it is, it names whoever has `finance` and no role of the module `unit`. Merging the two income lines would not help: the tax alone gives the margin away.

**D15. Normal tax is the rule, tax on the margin the choice.** A person chooses the code on the line; the server then checks that the unit qualifies and refuses with reasons. It never switches by itself.

**D16. United States.** There is no margin scheme there, so its pack has no such code. Many states let a unit taken in part payment lower the taxed price. Our tax provider link (`T15U`) sends lines and prices and has no field for it that we could verify. We follow part 49 (its D17): setting off such a unit is **refused** while the country pack has no verified rule `buying.partPayment` (`country_rule_missing`), and the United States pack has none. The unit is then bought and paid as a purchase of its own, and the sale is taxed on its full price. Nothing in this part lowers a tax for it. A US accountant line stands in section 8.

**D17. An advance is invoiced when the money arrives, where the country taxes it then.** Whether it does is data: `TaxSection.advances` of the pack, with source and day (4.7). Without it no taxed advance can be asked for (`advance_rule_missing`); in the United States there is none, because the provider computes tax at the sale. Then, and for every sale taxed on the margin, whose tax nobody knows before the sale, the money is **held money** (D19) and becomes a payment on the bill. Where the rule exists, the request is a plain payment request without number and tax, and each receipt makes one posted advance invoice for exactly the sum received, dated that day, with its payment. Rejected: posting an advance invoice up front, which reports tax before it is due, and unallocated payments, which `T15I` refuses.

**D17a. An advance is kept as net and tax per tax code, not as one sum.** Tax is rounded once per code on every document, so a gross part of an advance often has no exact net: at 25 % a use of 3,333.33 lowers the bill by 3,333.32 or 3,333.33, depending on its other lines. A **part** of an advance is therefore taken only in steps whose tax is a whole number of minor units (net 0.04 at 25 %, 0.25 at 12 %, 0.50 at 6 %). Then the bill falls by exactly net and tax of the part, whatever else stands on it. The last use, and paying back the rest, take exactly the net that is left (4.7).

**D18. On the final bill an advance is a negative line with the same tax code** (quantity -1). The bill shows the full price, less the advance, and tax on the rest. The European e-invoice format then needs no prepaid amount, and the ledger moves the advance from debt to income by itself.

**D19. Money held is not an invoice.** No tax, no document, own ledger role `held_money`. It covers a security deposit and money for a sale that is not taxed at receipt (kind `security`). It is paid back, or used as a **payment** on a posted invoice. It cannot simply be kept: keeping it needs an invoice, because the tax may differ. The same table holds money that arrived and fits nothing (kind `unplaced`).

**D20. Jobs are linked to invoice lines in one table.** `tenant.invoice_sources` says which job stands on which invoice line, with at most one active link per job part. Crediting one job of a combined invoice frees that job only. The guard against billing twice belongs to the module that owns the job: its `claim` runs in the same change as the draft, on both ways, the ordinary one of that module and the one here (4.8).

**D20a. Every owner of a draft is told when drafts are put together.** Other modules tie things to a draft: a billed period (`TRNT2`), a reserved advance (`TFIN6`), a unit (`TFIN5`), a job (`TWRK2`). So `combine` works in **one** transaction: the oldest draft stays, the lines of the others are **moved** into it with their ids, every owner's hook runs, the empty drafts are removed. Because the lines are moved and not written again, discounts, account codes, notes and a tenant's own fields cannot be lost. For `TRNT2` the hook is its `moveBilled`. A draft that somebody owns without being able to move it is refused (`draft_not_movable`). Rejected: making the lines again through a function, which loses every field it does not know; refusing all drafts of `TRNT2`.

**D21. An invoice run is a list with a state per invoice.** Posting is one transaction per invoice through the function of `T15I`. A run can be stopped, continued and repeated.

**D22. Payment links go through an own request with the provider behind it.** Cards run over the tenant payments of `TWS9`; Swish and later others over an adapter. The amount is read again when the customer opens the link.

**D23. Money that arrives twice is never refused and never lost.** The part that is still open pays the invoice; the rest becomes `unplaced` money, with a notice to the people who may pay. If the day of the money is in a locked period, it is booked on the first open day, the real day stays on the row and the notice says so. They pay it back or use it elsewhere.

**D24. The outside accounting system gets journal entries of our ledger, one voucher per entry.** Our ledger is the source and the other system the copy; corrections go as their own entries. Rejected: sending invoices, which the other system would post again by its own rules. The owner has paused exports (question C16); whether this link falls under that pause is his to say: question C53-6. Until he answers it is built and switched on for nobody.

**D25. Nothing is matched from a bank statement without a person's yes.** The program proposes and says how sure it is. A person may confirm all sure proposals in one step.

**D26. One track for what others do to invoices: `TFIN13`.** `T15I` posts in one transaction, and parts 49, 53, 54 and 55 must check, write, pay, credit or remove a draft in it. `TFIN13` alone writes the shared functions (4.0); every track that uses one needs it. A payment made for another record carries its **origin**, and only the module of that origin can undo it.

**D27. The cost of a sold unit is booked by this part, not by `T16L`.** `T16L` turns moves of stock products into entries, valued at a moving average per product. A unit is no stock product: part 16 has no serial numbers, a unit has its own cost, and no stock move exists for it. So `TFIN12` adds a ledger source for units, on the extension point of `T18A`, for either kind of tax. It takes unit costs from the purchase accounts into stock, and from stock to cost of goods sold when the sale is posted, on two account roles of its own, `unit_inventory` and `unit_cogs`: on `T16L`'s `inventory` neither of the two could prove its balance. A line whose product is a stock product stays with `T16L`. It is a track of its own because companies without the margin scheme need it too.

**D28. One stop for all tenants: `TBUY6`** (part 49). This part designs no other and has no migration for it.

**D29. Money goes out to a person or supplier only through part 49's settlement.** Its payees are checked by a second person and its accounts cannot be changed unseen. So there is no payout procedure of our own: `TFIN14` is the sender of that settlement, carries the money, and calls `payoutResult`; the supplier payment is always written by part 49. Refunds of a payment go back the way they came and need no account.

**D30. Two modules carry our types and pages; what stands on another page is a panel.** `sale_money` has the record types, the roles and the pages of `TFIN1` to `TFIN4`, `TFIN8`, `TFIN12` and `TFIN14`. `billing`, which part 55 shares, has the pages of `TFIN6`, `TFIN9` and `TFIN11`: they are neutral about what a company sells, and every pack starts with it, so a cleaning company loads its bank file without the module `sale_money`. The outside accounting link (`TFIN7`) is a route of Settings, beside those of the ledger and the SIE file, and needs no module. `TFIN5` and `TFIN10` have only panels. Nobody edits the page of an invoice, a sale, an offer or a unit. Content: 3.1. Payouts stay in `sale_money`, because they exist only for the settlement of a purchase (D29). Rejected: a module of its own for the bank or for payouts.

**D31. A financing plan of an industry pack is a proposal until an admin publishes it.** The pack's section `financing` holds templates with starting values. The page of plans shows them as "Starting plan for your industry"; taking one over makes an ordinary draft plan of the company, which counts only when an admin has published it. `financing.offers`, `financing.calculate` and `publicFinancing` read the company's plans and never the section. A later version of the pack changes nothing that was taken over. The starter packs leave the yearly rate empty, because nobody has checked one: the draft cannot be published before a person types it.

**D32. Costs and sale meet on the holding.** A unit can be bought, sold, bought back and passed between two companies of ours. Each time is a holding of part 48 with costs and totals of its own. So `TFIN12` keeps one row per holding, takes the holding of a cost from the cost entry, and the holding of a sale from the invoice line, where it is proposed, can be chosen, and is stored. Rejected: finding it again from days, which is wrong for a late bill.

**D33. A unit ordered from the maker exists from the day of the order** (`orderUnit`), as `own` and on its way. So the maker's bill, the transport and a sale before it came have a holding to belong to. It is in stock only when it has been received; the cost of a unit on its way stands on the same ledger account, and the screen names that sum apart.

## 3. Data

All tables are in schema `tenant`, start their primary key with `tenant_id`, are protected with `tenant_fn.protect`, hold money as `bigint` minor units with a currency column `char(3)`, and have `created_at` and `created_by`. Every migration is additive. There is no existing data to move and no online step. What a restore does with each table (`docs/HOWTO.md`): **`keep`** for what the outside world has seen or what must stay deleted: `financing_sealed`, `sale_supplier_events`, `invoice_payment_requests`, `invoice_payment_attempts`, `invoice_payment_events`, `payment_refunds`, `payment_payouts`, `accounting_postings`; **`guard`** for what stands behind posted documents and entries: `advances`, `advance_parts`, `advance_moves`, `advance_uses`, (`advances` stays `guard`: its rows stand behind posted invoices, payments and tax, so a snapshot that forgets a receipt or a use would let the same money be used or paid back twice), `invoice_margin_lines`, `margin_live`, `invoice_line_units`, `invoice_credit_lines`, `invoice_refund_holds`, `invoice_sources`, `bank_matches`, `bank_match_lines`, `unit_stock_state`, `unit_stock_moves`; every other table goes back with the restore.

| Numbers | Track | Creates |
| --- | --- | --- |
| 5300–5304 | TFIN1 | 5300 `financing_plans`, 5301 `financing_plan_versions` |
| 5305–5314 | TFIN2 | 5305 `rt_financing_application`, 5306 `rt_sale_income`, 5307 `financing_sealed`, 5308 `sale_supplier_events`, 5309 call source `module`, 5310 `financing_income_rules` |
| 5315–5324 | TFIN3 | 5315 `cover_products`, 5316 `cover_product_versions`, 5317 `rt_cover` |
| 5325–5334 | TFIN4 | 5325 `price_lists`, 5326 `price_list_versions`, 5327 `price_list_items`, 5328 `price_list_rules`, 5329 `price_list_costs`, 5330 `configurations` |
| 5335–5338 | TFIN13 | 5335 `origin_kind`, `origin_id`, `reverses_id` on `invoicing_payments`, 5336 `invoice_credit_lines`, 5337 `invoice_refund_holds` |
| 5339 | TFIN8 | none planned; the number is kept for it |
| 5340–5349 | TFIN5 | 5340 `invoice_margin_lines`, 5341 `invoice_line_units`, 5342 `unit_purchase_facts`, 5343 `margin_live` |
| 5350–5359 | TFIN6 | 5350 `advances`, 5351 `advance_parts`, 5352 `advance_moves`, 5353 `advance_uses` |
| 5360–5364 | TFIN9 | 5360 `invoice_sources`, 5361 `invoice_runs`, 5362 `invoice_run_items` |
| 5365–5371, 5374 | TFIN10 | 5365 `invoice_payment_requests`, 5366 `invoice_payment_attempts`, 5367 `invoice_payment_events`, 5368 `payment_refunds`, 5374 call source |
| 5372–5373 | TFIN14 | 5372 `payment_payouts`, `payout_limits` |
| 5375–5384 | TFIN7 | 5375 `accounting_links`, 5376 `accounting_account_map`, 5377 `accounting_postings`, 5379 call source |
| 5385–5394 | TFIN11 | 5385 `bank_accounts`, 5386 `bank_statements`, 5387 `bank_lines`, 5388 `bank_matches`, 5389 `bank_match_lines` |
| 5395–5399 | TFIN12 | 5395 `unit_stock_state`, 5396 `unit_stock_costs`, 5397 `unit_stock_moves` |

The three "call source" migrations re-create the check on `tenant.connector_calls.source` with the full list of `tools/checks/connector-call-sources.mjs`; the first of them adds the value `module` to that list.

No column of this part has a foreign key to a table of another part except to tables in main or in tracks named in its `needs`. A unit, sale, agreement or job is kept as `<x>_type_id`, `<x>_id` and read through a port.

**TFIN1.** `financing_plans(id, key, legal_entity_id null, kind 'loan'|'lease', name jsonb, lender_key null, priority int, fallback boolean, start_key null, current_version_id null, archived_at, version)`; unique `(tenant_id, key)`. `start_key` names the pack and the template a plan was taken over from (D31); it is only a mark. `financing_plan_versions(id, plan_id, number, state 'draft'|'published', valid_from date, valid_to date null, terms jsonb, fit jsonb null, published_at)`. A trigger refuses any change of a published row except `valid_to` from null to a later day. `terms` is validated by the schema `PlanTerms` (4.1).

**TFIN2.** `rt_financing_application`: user columns `sale_type_id, sale_id, customer_id, unit_id, plan_version_id, delivery_date, legal_entity_id, note`; system columns `state, supplier_key, external_ref, amount, deposit, months, snapshot_hash, approved_amount, approved_terms, valid_until, submitted_at, decided_at, closed_at, attempt`. `rt_sale_income(source_kind 'financing'|'cover', source_id, sale_type_id, sale_id, unit_id, legal_entity_id, income_kind 'commission'|'rate_share'|'markup', expected, realised, realised_on, realised_source)`; unique `(tenant_id, source_kind, source_id, income_kind)`. `financing_sealed(application_id, box bytea, delete_after)`: sealed with `sealSecret`, kind `keep`, as in 3: its purpose is to be gone after 24 hours, so a restore must never bring a row back, and `keep` is the kind that is never rewound (`transient` is the restore's own working rows only). `sale_supplier_events(supplier_kind 'lender'|'cover'|'maker', supplier_key, external_event_id, subject_id, received_at, state 'new'|'done'|'ignored')`; primary key over tenant, kind, key and event id. The body of the call is not stored. `financing_income_rules(id, plan_id null, lender_key, valid_from, funding_rate numeric(7,4) null, rate_share_percent numeric(7,4), commission_percent numeric(7,4), commission_fixed)`.

**TFIN3.** `cover_products(id, key, kind 'insurance'|'guarantee', supplier_key null, name jsonb, archived_at, version)`: a guarantee the company gives itself has no supplier. `cover_product_versions(id, product_id, number, state, valid_from, terms jsonb, fit jsonb null, price jsonb, own_cost bigint null)`; `own_cost` is returned only to who may read `sale_income`. `rt_cover`: user columns `sale_type_id, sale_id, customer_id, unit_id, product_version_id, addons`; system columns `state, supplier_key, external_ref, price, currency, valid_until, starts_on, ends_on, policy_number, certificate (attachment), registered_at, unit_cost_id`.

**TFIN4.** `price_lists(id, maker_name, maker_company_id null, currency, prices_include_tax boolean, archived_at, version)`. `price_list_versions(id, price_list_id, number, state 'loading'|'draft'|'published', valid_from, valid_to, source_file_id, item_count, content_hash)`. `price_list_items(version_id, code, kind 'base'|'option', group_code null, name jsonb, price, fits text[])`, primary key `(tenant_id, version_id, code)`. `price_list_rules(version_id, position, kind, when_codes text[], then_codes text[])`. `price_list_costs(version_id, code, cost)`: apart from the items, so that no reading of a list can carry a purchase price. `configurations(id, version_id, base_code, option_codes text[], result jsonb, content_hash, source_type_id, source_id)`: insert only.

**TFIN5.** `invoice_margin_lines(invoice_line_id, invoice_id, unit_id, purchase_id, tax_code, taxed_by_code, rate, currency, sale_base, purchase_base, margin_base, tax_base, base_base, credits_line_id null, facts jsonb)`; insert only. `purchase_id` is `source.id` of the facts; `facts` is the copy this row was counted with; the newest row of a sale line is the one that counts (4.6). One live sale per purchase (the row of `margin_live(purchase_id, invoice_line_id)` is its lock; a full credit deletes it). All amounts are in the legal entity's own currency. For a credit note, `tax_base` and `base_base` are the change. `invoice_line_units(invoice_line_id, invoice_id, unit_id, role 'sale'|'other', holding_id null)`: `sale` means that this line sells the unit, and `holding_id` is then the holding it is sold from (4.6); a loan difference, a repair or a fee is `other`. `unit_purchase_facts(id, unit_id, acquired_on, facts jsonb, version)`: for units bought without part 49; the newest day counts.

**TFIN13.** On `tenant.invoicing_payments` (T15I): `origin_kind text null`, `origin_id uuid null`, both or none, never changed (trigger); `reverses_id uuid null`: this row is the counter-payment of that one, unique, same document, currency, method and origin, opposite amount (trigger). `invoice_refund_holds(invoice_id, origin_kind, origin_id, amount)`: money of a credited invoice that a provider is sending back; the row goes when the refund is recorded or has failed. `invoice_credit_lines(credit_line_id, credit_invoice_id, credited_line_id, credited_invoice_id)`: which line a credit line credits; written when the credit note is drafted; removed with its draft line.

**TFIN6.** `advances(id, kind 'advance'|'security'|'unplaced', legal_entity_id, payer_type_id null, payer_id null, source_type_id null, source_id null, currency, requested_amount, due_on, state 'requested'|'open'|'settled'|'cancelled', received, returned, used, refund_held default 0, closing_difference default 0, version, command_id)`: the payer is a company or a contact; only `unplaced` may have none. `advance_parts(advance_id, tax_code, share, received_net, received_tax, credited_net, credited_tax, reserved_net, held_net, used_net, used_tax)`: one row per tax code, only for kind `advance`; `reserved_net` stands on a draft bill, `held_net` is on its way back; check `received_net - credited_net - reserved_net - held_net - used_net >= 0`. `advance_moves(id, advance_id, kind 'received'|'returned', amount, base_amount, rounding, parts jsonb null, moved_on, booked_on, method, reference, documents uuid[], payment_ids uuid[], posting_state 'held'|'pending'|'done'|'dropped', origin_kind null, origin_id null, group_id, undoes_id null, command_id)`: insert only but for `documents`, `payment_ids`, `posting_state`, and `moved_on`, `booked_on` while it is `held`. `group_id` is the same for all moves of one sum that came in or went out together; `undoes_id` names the receipt this move takes back, unique. `advance_uses(id, advance_id, tax_code null, invoice_id, invoice_line_id null, payment_id null, net null, tax null, amount null, base_amount null, state 'reserved'|'used'|'released', released_on null, counter_payment_id null, command_id)`. For held money the check is `received - returned - used - refund_held >= 0`.

**TFIN9.** `invoice_sources(id, source_type_id, source_id, part text default '', invoice_id, invoice_line_id, state 'active'|'released')` with a unique index on tenant, source and part `where state = 'active'`. `invoice_runs(id, action 'set_date'|'post'|'send'|'print', settings jsonb, state 'running'|'stopping'|'stopped'|'done', counts jsonb, file_id null, command_id)`; `invoice_run_items(run_id, position, invoice_id, state 'waiting'|'done'|'waiting_tax'|'refused', issue)`.

**TFIN10.** `invoice_payment_requests(id, subject 'invoice'|'advance', subject_id, legal_entity_id, currency, token_hash, valid_until, cancelled_at null, command_id)`: one link; its state is derived from its attempts. `invoice_payment_attempts(id, request_id, provider_key, provider_ref null, instruction_id, amount, currency, state 'waiting'|'paid'|'failed'|'expired', paid_amount, refunded_amount, paid_at null, settled_state 'none'|'pending'|'done', payment_id null, move_id null, unplaced_id null)`: **one row per payment at the provider**, unique on provider and reference and on `instruction_id`; check `refunded_amount <= paid_amount`. `invoice_payment_events(provider_key, external_event_id, attempt_id, kind, received_at)`. `payment_refunds(id, attempt_id, place 'invoice'|'advance'|'unplaced', move_id null, amount, instruction_id, state 'ready'|'sending'|'unknown'|'paid'|'failed', reason, issue null, command_id)`; unique on `instruction_id`.

**TFIN14.** `payment_payouts(id, line_id, attempt, legal_entity_id, amount, currency, provider_key, instruction_id, payee_id, payee_fingerprint, line_approved_by, state 'waiting'|'ready'|'sending'|'unknown'|'paid'|'failed', approved_by null, issue null)`; unique on `(tenant_id, line_id, attempt)` and on `instruction_id`. No account number stands in it. `payout_limits(legal_entity_id, daily_amount, version)`.

**TFIN7.** `accounting_links(id, legal_entity_id, connection_id, system_key, start_date, last_sent_on null, state 'testing'|'active'|'paused', settings jsonb, tested_at, tested_hash, version)`; one link per legal entity that is not paused. `accounting_account_map(link_id, account_id, external_account, version)`. `accounting_postings(link_id, entry_id, state 'waiting'|'sending'|'unknown'|'sent'|'blocked', external_id, external_number, content_hash, attempts, issue, next_attempt_at, sent_at)`; primary key `(tenant_id, link_id, entry_id)`: this is what makes one voucher per entry.

**TFIN11.** `bank_accounts(id, legal_entity_id, name, account_number, bic, start_on, archived_at)`: one live row per legal entity, in its own currency; its ledger account is the one of the role `bank`. `bank_statements(id, bank_account_id, format, file_id, content_hash, statement_ref, from_on, to_on, opening, closing, line_count, state 'loading'|'ready')`; unique on account and hash. `bank_lines(id, statement_id, bank_account_id, position, booked_on, value_on, amount, currency, reference, end_to_end_id, counterparty_name, counterparty_account, text, line_hash, matched, state 'open'|'part'|'matched'|'set_aside')`, index `(tenant_id, bank_account_id, state, booked_on)`. `bank_matches(id, line_id, target_kind, target_id, amount, result_id, state 'pending'|'done'|'undone', decided_by, command_id)`. `bank_match_lines(match_id, ledger_line_id, released_at null)`: one tie can hold several lines of the journal; a line can be tied once (unique on `ledger_line_id` where `released_at` is null).

**TFIN12.** `unit_stock_state(holding_id, unit_id, legal_entity_id, kind 'own'|'consigned', state 'open'|'sold'|'released', sold_line_id null, carried_to null, version)`: one row per holding (D32), the lock of every move; `carried_to` is the holding whose value it became part of (4.12). `unit_stock_costs(cost_entry_id, holding_id, legal_entity_id, amount, account_id, place 'bill'|'stock'|'sold'|'adjusted', moves int)`: one row per cost entry that ever moved: where its money stands now, and the account it came from. `unit_stock_moves(id, cost_entry_id, no, holding_id, legal_entity_id, kind 'opening'|'in'|'out'|'late'|'back'|'released'|'returned'|'carried', from_place, to_place, amount, moved_on, invoice_line_id null, set_id, reason)`: insert only, unique on `(tenant_id, cost_entry_id, no)`; rows of one `set_id` are one entry in the ledger. `held` of a holding is the sum of its costs with the place `stock`, those carried to it included. Amounts are in the legal entity's currency.

### 3.1 The two modules

| | `templates/modules/sale_money/` | `templates/modules/billing/` |
| --- | --- | --- |
| `rank`, `requires` | 55, nothing | 45, nothing; `rental` requires it |
| `types` | `financing_application`, `sale_income` (TFIN2), `cover` (TFIN3), `incoming_order`, `incoming_update` (TFIN8) | none |
| Pages | financing plans (TFIN1), applications, income (TFIN2), products (TFIN3), price lists, configurator (TFIN4), incoming orders, "My order" of the portal (TFIN8), units in the books (TFIN12), payouts (TFIN14) | money held (TFIN6), to invoice, invoice runs (TFIN9), bank file, bank against books (TFIN11); part 55: repeating invoices, costs to pass on |
| `features` | `financing.core`, `financing.applications`, `cover.core`, `configurator.core`, `orders.incoming`, `ledger.unit_cost`, `payments.payouts` | `advances.core`, `invoicing.combine`, `invoicing.runs`, `bank.statements`; part 55 adds its own |
| `when` | `unit`: the field `unit` of the four types that have one, the page of units in the books. `buying`: the page of payouts | nothing |
| `extensible` | nothing | nothing |
| `tables` | `financing_plans`, `cover_products`, `price_lists`, `configurations`, `unit_stock_costs`, `payment_payouts` | `advances`, `invoice_sources`, `invoice_runs`, `bank_accounts` |

- **Who makes the file.** The first track of a module that is merged makes its `module.json`; each track adds its own file in `objects/` and its lines. Whoever makes it also puts the module into the packs: `sale_money` into `vehicles` and `boats`, `billing` into all three.
- **Keys** of pages, menu lines, views and roles begin with the module's key (`sale_money_plans`, `billing_runs`), because they are unique over all layers, `crm` included. The five types keep their keys.
- **Fields that point at a unit** have their column marked `optional: true` in the registry of typed tables, so that the types are valid without the module `unit`. A sale is kept as type and id and needs no module.
- **Roles** of `sale_money`, without grants; `billing` has none, because its procedures go by the rights on invoices, bills and the ledger:

| Role | `for` | May |
| --- | --- | --- |
| `sale_money_manager` | `admins` | everything on the five types |
| `sale_money_seller` | `choose` | read, create and change applications, covers, incoming orders and updates; nothing on `sale_income` |
| `sale_money_income` | `choose` | read `sale_income` |
| `sale_money_incoming_customer` | `portal` | 4.5 |

  TFIN2 makes the first three; TFIN3 and TFIN8 add the rules for their types, TFIN8 the last. The role set `seller` of the packs gets `sale_money.sale_money_seller`.
- **Tests** run on `composeStack(['unit', 'sale_money'])` and `composeStack(['billing', 'sale_money'])` of `@erp/config/testing`: once with units, once without.

## 4. Server and API

Each procedure names a feature key; new keys are off and in no plan. **Class** is the assistant's class of part 46. "Admin" is `grant: 'customize'`.

### 4.0 Shared pieces

**`TFIN13` alone writes these files** in `packages/server/src/invoicing/`; parts 49, 53, 54 and 55 use them. `c` is a change that is already open: transaction, tenant database, schema, the caller's store and the actor. Each function returns its events; the command id is that of the outer change.

```ts
// posting-extensions.ts
export interface PostingDocument {
  typeId: string; id: string; kind: 'invoice' | 'credit_note'; creditsId: string | null; closesCredited: boolean;
  legalEntityId: string; customerId: string | null; currency: string; issueDate: string; exchangeRate: string | null;
  buyer: { country: string | null; vatNumber: string | null; vatValid: boolean };
  lines: { id: string; creditedLineId: string | null; position: number; quantity: string; taxCode: string;
           category: string; rate: string; netAmount: number; netBase: number }[];
  taxRows: { taxCode: string; category: string; rate: string; taxable: number; tax: number; taxBase: number }[];
  total: number; totalBase: number;
}
export const EXTENSION_ORDER = ['recurring', 'sources', 'advances', 'consignment', 'margin', 'sales'] as const;
export interface PostingExtension {
  key: (typeof EXTENSION_ORDER)[number];
  check(c: SystemCtx, doc: PostingDocument): Promise<{ path: string; code: string }[]>;   // before the number is taken
  apply(c: SystemCtx, doc: PostingDocument & { number: string }): Promise<OutboxEvent[]>; // after the document is written
}
export function definePostingExtension(e: PostingExtension): void;   // a key outside the order fails at start

// payments.ts
recordPaymentInChange(c, { documentId, paidOn, amount, method, reference?, note?, origin?: { kind: string; id: string } }):
  Promise<{ paymentId: string; openAmount: number; events: OutboxEvent[] }>;
voidPaymentInChange(c, { paymentId, reason, origin?: { kind: string; id: string } }): Promise<{ openAmount: number; events }>;
definePaymentOrigin({ kind: string; onCredit: 'refuse' | 'allow' }): void;
reverseLinkedPayment(c, { paymentId, reason, origin: { kind: string; id: string }, on?: string, way?: 'void' | 'counter' }):
  Promise<{ way: 'void' | 'counter'; paymentId: string; day: string; openAmount: number; events }>;   // undo, also in a locked month
undoDayOf(db, paymentIds: string[]): Promise<Map<string, { way: 'void' | 'counter'; day: string }>>;  // to show before the yes
holdRefundInChange(c, { documentId, amount, origin }): Promise<{ events }>;      // before a provider is asked to send money back
releaseRefundInChange(c, { origin }): Promise<{ events }>;                       // the provider refused

// credit.ts
creditInvoiceInChange(c, { id?: string; invoiceId: string; issueDate?: string; note?: string;
  lines: 'all' | { creditedLineId: string; quantity: number; unitPrice: number; description?: string }[] }):
  Promise<{ id: string; lineIds: string[]; events }>;               // a draft credit note
creditedLines(db, creditInvoiceId): Promise<Map<string, string>>;   // credit line -> credited line

// draft-sources.ts
defineDraftSource({ key: string;
  owns(c, invoiceIds: string[]): Promise<string[]>;                 // which of these drafts are tied to me NOW (joined through the line, never by a stored invoice id)
  moved?(c, i: { from: string[]; to: string; lines: Map<string, string> }): Promise<OutboxEvent[]>;
  removed?(c, invoiceIds: string[]): Promise<OutboxEvent[]> }): void;
removeDraftInChange(c, { id: string; by?: string }): Promise<{ events }>;
```

**Posting.** All checks run first, in the fixed order, for invoices and credit notes alike; any issue refuses the posting, so an extension may refuse a credit note. Then the document is written and all `apply` run in the same order: `consignment` writes the purchase before `margin` writes the tax. `sales` (part 52, TSAL10) is last: its `check` compares the lines of an invoice with their offer (`below_offer`) and takes no lock. They run also when a feature is off, and also in the delayed completion of `T15U`, because both go through the one function that completes a posting; `T15U` is no need of `TFIN13`: whichever of the two is merged later runs the other's tests. A document without such lines costs one indexed read per extension.

**Payments with an origin.** `invoicing.payments.void`, and `voidPaymentInChange` without the same origin, answer `linked_payment`. If the origin's kind says `onCredit: 'refuse'`, a credit note that would bring the invoice under its payments of that kind answers the same. Kinds of this part: `advance_use` (refuse), `advance_move`, `payment_attempt`, `payment_refund`, `bank_match` (allow); part 49: `settlement_line` (refuse). On the invoice side these kinds are known to `TFIN13`; `T17I` knows none, and `TFIN11` gives it the reader (`setSupplierPaymentOrigins`), so that a bill paid from the bank's file (`bank_match`) can still take its credit note; before that every kind refuses there. The supplier side, `recordSupplierPaymentInChange` and `voidSupplierPaymentInChange` with `origin` and the same refusals, is `T17I`'s own (its Q17.96, step `T17IS25`).

**Undoing in a locked month.** `T15I` refuses to void a payment whose day is locked, so a linked payment would stay for ever, and its bill could never be credited. `reverseLinkedPayment` has two ways. The payment's day is open: it is voided. The day is locked, or the caller asks for `counter`: a **counter-payment** is written, with the opposite amount, the same method, currency and origin, and `reverses_id`. Its day is `on` (preset: today in the entity's time zone); if that is locked too, the first open day after it. `T15I`'s rule that a negative payment needs a negative open amount does not apply to it. A payment has at most one counter-payment, and neither of the two can be voided or countered again. For `onCredit` a payment and its counter-payment count together, so 0. In the ledger the counter-payment is the mirror of the first payment's entry, with its base amounts, on the new day: no exchange difference arises, and nothing in the locked month changes. **`TFIN6` writes that mirror into `T18A`'s payment source** (its Q53.118), because it needs `T18A` and `TFIN13` does not: so `TFIN13` can start as soon as `T15I` and `T15Q` are in. Until the mirror is registered (`setCounterPaymentLedger`), a counter-payment is refused (`counter_not_booked`) for a legal entity with `ledger.autopost` on, since `T18A` would book it as a refund with the day's rate; without that key nothing is booked and it works. A void works always. The supplier side has the same rule in `T17L` (its Q17.97). Only the owner of the origin can call it, as with a void.

Example, a sale taxed on the margin (4.7) of 15 December, December locked, cancelled on 10 January:

| Day | Entry | Debit | Credit |
| --- | --- | --- | --- |
| 5 Dec | money before the sale | bank 10,000.00 | `held_money` 10,000.00 |
| 15 Dec | the bill | receivables 100,000.00 | 3211 96,000.00; 2616 4,000.00 |
| 15 Dec | the held money is used | `other_payment` 10,000.00; `held_money` 10,000.00 | receivables 10,000.00; `other_payment` 10,000.00 |
| 20 Dec | the rest | bank 90,000.00 | receivables 90,000.00 |
| 10 Jan | the use is undone: counter-payment of -10,000.00 | receivables 10,000.00; `other_payment` 10,000.00 | `other_payment` 10,000.00; `held_money` 10,000.00 |
| 10 Jan | full credit note | 3211 96,000.00; 2616 4,000.00 | receivables 100,000.00 |
| 12 Jan | 90,000.00 refunded on the invoice, 10,000.00 paid back from the held money | receivables 90,000.00; `held_money` 10,000.00 | bank 100,000.00 |

Then every account is 0, December stands as it was reported, and the tax falls by 4,000.00 in January.

**Pairs.** Part 49's set-off is two payments. Its `reverseLine` asks `undoDayOf` for both sides and, if either is a counter-payment, calls both with `way: 'counter'` and the same `on`, so that `other_payment` is 0 on every day. **The supplier side** has the same rule in `T17I`: a counter-payment with the same origin on the first open day.

**A refund on its way.** Before a provider is asked, `holdRefundInChange` keeps the sum on the credited invoice. While it stands, no other payment, void, counter-payment or refund may use it (`refund_on_its_way`). The recorded refund with the same origin takes the hold away; `releaseRefundInChange` does it when the provider refused.

**Credit notes.** `T15I`'s `creditInvoice` becomes a caller of `creditInvoiceInChange` with `'all'`, so every credit note, made by hand or by code, has its links in `invoice_credit_lines`. Tax code, category, supply and product come from the credited line. A line a person adds to the draft has no link. `closesCredited` is true when, with this credit note, **every line** of the invoice is credited in full through its links, lines of an advance too; `'all'` always holds them. That `T15I` calls the invoice `reversed` because its total is used up is not enough.

**Removing a draft.** `removeDraftInChange` refuses a posted document (`not_draft`) and a draft that a source owns (`draft_owned`, with its key), unless `by` names that source; then `removed` of the others runs. When a person deletes the record itself, the source follows the event `record.deleted`.

**Creating a draft is `T15Q`'s** (`draft.ts`, its Q15.104 and step `T15QS04`; the body of `invoicing.documents.fromQuote`). This is the full shape parts 49, 53, 54 and 55 need; nobody writes a second function:

```ts
createDraftInChange(c, i: {
  id?: string;                                  // fixed beforehand by the caller, so that a retry finds it
  legalEntityId: string; currency: string;
  customerId: string | null;                    // a company; null: a private person, then `buyer`
  buyer?: { name: string; address: string; country: string; email?: string | null;
            vatNumber?: string | null; registrationNumber?: string | null; peppolId?: string | null };
  issueDate?: string; deliveryDate?: string | null; dueDate?: string | null;
  orderReference?: string | null; buyerReference?: string | null; note?: string | null;
  ownerId?: string | null; orgUnitId?: string | null;
  attachments?: { fieldId: string; fileIds: string[] }[];   // files not yet on a record
  extra?: Record<string, FieldValue>;                       // the tenant's own fields of the invoice
  lines: { productId?: string | null; description: string; quantity: number; unit?: string; unitPrice: number;
           discountPercent?: number | null; taxCode?: string | null; supply?: 'goods' | 'services';
           extra?: Record<string, FieldValue> }[];
}): Promise<{ id: string; lineIds: string[]; events: OutboxEvent[] }>;  // lineIds in the order of `lines`
```

It writes through the store of `c`, so the caller's rights and hidden fields hold; a job's store is the system's. Quantity may be negative. Refusals: `buyer_incomplete` (no customer, and name, address or country missing), `unknown_entity`, `no_lines`.

**Invoicing a private person (the answer for parts 49, 53, 54 and 55).** `customer` is empty; `buyer_name`, `buyer_address`, `buyer_country` and, where known, `buyer_email` are filled from the contact on that day. A buyer without a VAT number is a consumer for tax. The invoice has **no link to the contact**. Whoever needs the person again (open items, deposit, settlement, statement) keeps the contact's type and id on its own record and finds the invoice through that record, never the other way and never by name.

**Suppliers of a sale** (`packages/server/src/sale-suppliers/`, written by `TFIN2`, used by `TFIN3` and `TFIN8`): `defineSaleSupplier({ kind, key, connector, verify(req) -> { externalEventId, subjectRef } | null })`; the route `POST /api/hooks/sale-suppliers/<connection id>` on the **workspace's own host**, which gives the tenant; the job `saleSuppliers.read`. A supplier's credentials stand in the tenant's connection (`defineConnector`), calls go through `callConnector`, and the stand-in `demo` exists only outside production.

**One order of locks**, the same in part 49 (its D22, D24) and here, for a posting, a job and a procedure alike: the document or record the call is about; the rows of consignments by id; the rows of purchases (`buying_purchases`) by id; `lockIdentifiers`; `lockUnits` for **all** units at once; then the rest (`margin_live` by purchase id, `unit_stock_state` by holding id). Nobody who holds a unit asks for one of the rows before it.

- At a posting `consignment.check` runs before `margin.check` (`EXTENSION_ORDER`): it locks the consignments and purchases of the document and then all units of the document, also those without a consignment. `margin.check` calls `lockUnits` for the same units; it finds them locked, or, in a company without part 49, locks them now. Both come before the number is taken. `apply` locks no unit and no row of part 49 any more.
- `marginSold` is asked, and purchase facts are written, only by a caller that holds the unit. So no sale can be posted with the old facts between the question and the writing.

**Ports** (`packages/server/src/sale-money/ports/`): `unit.ts` and `pack.ts` (part 48; what they use stands in "What this part uses of part 48"), `sale.ts` (`TSAL2`), `purchase-facts.ts` (`TBUY1`), `consignment.ts` (`TBUY4`), `invoicing.ts` (`T15I`, `T15S`), `orders.ts` (`T17O`), `ledger.ts` (`T18A`), `tenant-payments.ts` (`TWS9`), `supplier-bills.ts` (`T17I`), `agreement.ts` (`TSAL4`). Each has a stand-in in `packages/server/test/sale-money/ports/`. A track writes only the ports it uses. `unit.ts` also answers `canSeeCosts(ctx)`: where the workspace has units it is part 48's `canSeeUnitCosts`; without units it is the right to read supplier bills, or, where there are none, `grant: 'customize'`.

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
| Loan 200,000.00, 60 months, 5.95 %, no fees | 3,861.91 | 3,862.00 | 31,714.69 | 31,714.69 | 6.11 % |
| The same, set-up 695.00 paid at once, 35.00 a month | 3,861.91 | 3,862.00 | 31,714.69 | 34,509.69 | 6.67 % |
| Loan 200,000.00, residual 100,000.00, 36 months, 5.95 %, set-up 695.00 financed, 35.00 a month | 3,556.89 | 3,556.87 | 27,353.02 | 29,308.02 | 6.58 % |
| Lease 250,000.00, residual 125,000.00, 36 months, 4.90 %, paid at the start | 4,233.88 | 4,233.91 | 27,419.71 | 27,419.71 | 5.01 % |
| The same, whole crowns | 4,234.00 | 4,229.39 | 27,419.39 | 27,419.39 | 5.01 % |
| 10,000.00, 7 months, 0 % | 1,428.57 | 1,428.58 | 0.00 | 0.00 | 0.00 % |

Deposit steps (price 300,000.00, 60 months; 6.95 % from 20 %, 5.95 % from 30 %): deposit 60,000.00 gives 4,746.63 a month; deposit 90,000.00 gives 4,055.01.

**Facts of the fit rules** (`packages/server/src/financing/facts.ts`, a fixed `RecordTypeDef` with permanent field ids): `unitClass`, `maker`, `usage`, `ageMonths`, `price`, `branch`, `legalEntity`, `buyerKind`, `programme` (text), `condition` (`new`|`used`). From a unit the port takes `class`, `maker`, `usage_amount`, `branch` and `legal_entity`, `ageMonths` from `first_use_on`, and `condition` `used` when that day is set; the price is that of the call. A field that is empty or hidden from the reader is an unknown fact. Without a unit, a person gives the facts by hand or leaves them out. For the public function the port reads as the platform (`unitsJobCtx`); the answer names no fact.

**The section `financing` of an industry pack** (`packages/industry-packs/src/sections/financing.ts`; the neutral value has nothing in it):

```ts
{ plans: { key: string; name: LanguageMap; kind: 'loan' | 'lease'; classes: string[]; terms: StartingTerms }[];
  programmes: { key: string; name: LanguageMap }[];      // values for the fact `programme`
  hiddenMilestones: string[] }                            // 4.5
```

`StartingTerms` is `PlanTerms` with every percentage and the yearly rate as `startingPercent()`, the rate optional, and every fee as `startingAmount()`. `classes` names classes of the same pack; when a template is taken over they become the plan's rule on `unitClass`. `financing.plans.starting` `{ legalEntityId }` lists the templates of all packs of the workspace (`packSections`, the active one first), leaves out one whose fees have no amount in the entity's currency, and says which were taken over already. `financing.plans.save` with `startKey` takes one over as a draft (D31). `programmes` of a unit come from the pack of its class.

| Procedure | Who | Class |
| --- | --- | --- |
| `financing.plans.list`, `.get` | member | read |
| `financing.plans.starting` | admin | read |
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

`saleIncome(ctx, saleIds)` (at most 200): `Promise<Map<saleId, { kind, expected, realised, currency }[]>>`; it returns nothing to a caller who may not read the type.

### 4.3 TFIN3: insurance and guarantees (`cover.core`)

States: `quoting`, `pending` (no answer yet), `quoted`, `accepted`, `registering`, `active`, `ended`, `cancelled`, `expired`, `refused`. The adapter `CoverAdapter { quote, find, accept, register, read, cancel, certificate }` follows the same shape. Procedures: `cover.products.*` (list read, change always), `cover.compare` `{ saleId | facts, productIds? }` (write: it asks suppliers), `cover.accept` `{ id, expectedVersion, commandId }` (always), `cover.register` `{ id, deliveredOn, commandId }` (always), `cover.cancel` (always). `registerCoversForSale(ctx, { saleTypeId, saleId, deliveredOn })` is what the delivery calls (`TSAL5`); it may be called again. An expired quote answers `quote_expired` and needs a new `compare`. The certificate is stored with `storeSystemAttachment` on the cover. A guarantee of the company's own becomes `active` in the same call, with a number of its own series.

**The own cost of a cover** is one cost entry of the unit, written when the cover becomes `active`. For a cover of a supplier it is an **expected** cost: the real one comes with the insurer's bill, as a share of part 49's split or typed on the unit's page, and part 48 counts the larger of the two in the expected margin, never both. Part 49's split shows the cover's entry beside a share of that kind and offers to take it back. So nothing costs twice, and ledger and margin agree when the bill is there. A guarantee of the company's own has no bill; its cost is real at once. The call is `addUnitCost` with kind `cover`, the key `cover:<id>`, the cover as source, and `holdingId` = the newest own or consigned holding of the unit (`unitHoldings`), because on the day of delivery the unit may already be the customer's. The entry's id stands on the cover (`unit_cost_id`); a cover cancelled afterwards takes it back with `reverseUnitCost`; if the split has done so already, the cancelling goes on without it, and the insurer's bill stays until its credit note. The row of the cover is locked first, then the unit (`lockUnits`). A sale without a unit has no such entry.

### 4.4 TFIN4: price lists and configurator (`configurator.core`)

Package `@erp/configurator` (pure): `checkList(list)` finds rules that can never be met and codes that do not exist; `complete(list, { base, options })` adds what `includes` demands; `check(list, choice): { code: 'requires' | 'excludes' | 'one_of' | 'not_for_base', options: string[] }[]`; `priceOf(list, choice): { base, options: { code, price }[], total }`.

Procedures `configurator.lists.*` (`importStart`, `publish`, `archive`: admin, always; `list`, `get`: read), `configurator.check` (read), `configurator.save` (write; refuses an invalid choice), `configurator.reprice` `{ configurationId, versionId }` (write; makes a new configuration), `configurator.costs` (read; needs `canSeeCosts`, 4.0, so it works without units too). A file (CSV or XLSX, at most 50,000 rows) is read by the job `configurator.import`: `csv-parse` 7 (MIT, in the catalog) and `read-excel-file` 9 (MIT; `TIMPR` brings it, else the step adds it).

`TSAL2` calls `configurationIssues(ctx, ids)` before it sends an offer. A sent offer keeps its configuration, whose version never changes; a new version is used only by new configurations.

### 4.5 TFIN8: orders to the maker (`orders.incoming`)

Two record types of the module `sale_money`: `incoming_order` (customer, sale, unit, goods and options as text, `purchase_order`, `source_key` unique, maker's reference, expected date, current milestone, internal note) and `incoming_update` (order, kind `milestone`|`message`|`document`, milestone, planned day, reached at, text, attachment, `audience` `internal`|`customer`, origin `person`|`maker`|`customer`). Milestones: `ordered`, `confirmed`, `in_production`, `shipped`, `arrived`, `ready`, `delivered`, `invoiced`, `serviced`. The pack may hide some (`hiddenMilestones`); a company renames them like any option of a field.

`incoming.create` `{ saleId, configurationId?, commandId }` (always) needs signed terms (port `agreement`), makes the draft purchase order (`T17O`) with the costs and the `incoming_order`. The maker is told only when a person places the purchase order. `source_key` is `<sale id>:<line>`, so a second call answers the first order. `incoming.link` sets the maker's reference (always). A maker's update finds its order by connection and reference; no match goes to a person as a notice and changes nothing.

**The unit on its way** (D33). Once the purchase order is placed, `incoming.makeUnit` `{ id, classKey, profile?, identifiers?, commandId }` (always; needs `create` on the unit) makes the unit with part 48's `orderUnit`: holder `own`, legal entity and branch of the purchase order, the day it was placed, the incoming order as source, key `incoming:<id>`; known identifiers are locked first (`lockIdentifiers`). It writes the unit on the incoming order in the same change. A person presses it, because only a person knows the class; one who has made the unit elsewhere chooses it in the field. `TFIN8` books no cost: the maker's bill does, through part 49. When the unit is taken in, `unit.received` with `how: 'arrival'` sets the milestone `arrived`, as the receipt of the purchase order does.

The role `sale_money_incoming_customer` (`for: 'portal'`, `audience: 'portal'`) names only these two types, and each of its rules has a condition. It reads an `incoming_order` when `customer = user.portalRecord`, with `purchase_order`, unit, sale, internal note and maker's reference hidden. It reads an `incoming_update` only through such an order (`via`) and when `audience = customer`. It may create one of kind `message` with audience `customer` on such an order. No member holds it and no role set names it; the company gives it to a customer where it gives portal roles. The default audience is `internal`.

### 4.6 TFIN5: tax on the margin (`invoicing.margin`)

**The pack format.** `PackTaxCode` gets the optional member `margin: { taxedBy: string; goods: 'second_hand' }`. `TaxSection` gets the optional member

```ts
marginScheme: {
  checkedOn: string; validFrom: string; validTo?: string;
  sellers: ('private_person' | 'margin_seller' | 'exempt_no_deduction' | 'small_exempt_fixed_asset' | 'eu_fixed_asset_not_reportable')[];
  newUnit: { measure: 'distance_km' | 'hours'; monthsSinceFirstUse: number; usage: number }[];
  excludes: ('export' | 'foreign_buyer_vat_number' | 'own_vat_number_purchase' | 'imported_by_seller')[];
}
```

`FigureSelector` gets `schemes?: ('none' | 'margin')[]`; a selector without it means `['none']`, so every box of today keeps its meaning. `vocabulary.ts` gets the roles `sales_margin`, `sales_margin_loss`, `customer_advances`, `held_money` as **optional** roles: a pack without them still loads. The validator checks that `taxedBy` is a code of category `S` in the same pack, that the margin code has category `E` and an exemption code, and that a code with `margin` needs the section.

**Sweden** (new pack version): code `M25` (after `E` in the list, because `findTaxCode` takes the first code of a category; `appliesTo: 'sales'`; a test holds both) "Second-hand goods, margin scheme 25 %", category `E`, `rateClass` `standard`, rate 0, `VATEX-EU-F`, text "vinstmarginalbeskattning för begagnade varor", `margin: { taxedBy: 'S25', goods: 'second_hand' }`; accounts 2616 (output tax), 3211 and 3212 (sales with and without a taxed margin); box 07 = `sales_base` with `schemes: ['margin']`; boxes 10 `schemes: ['none', 'margin']`; box 42 stays `none`. The EU layer gets only the rules that hold in all member states (`excludes`, `sellers`); no other country has a margin code until its pack is verified. A government draft would change the Swedish rules from 1 January 2028, so `validTo` exists.

**Does the unit qualify?** `marginEligibility` in `packages/tax/src/margin.ts`, pure, needs no unit record (section 10.1). `PurchaseFacts` is written out in section 10. No facts, a seller who is not identified, or normal tax charged by the seller: refused. A unit whose usage is measured in a way the pack has no rule for: `margin_new_unit_unknown`; a unit without any measure is no means of transport, so the rule does not apply to it. The limits for units not counted in distance wait for the accountant line. The port gives first use (`first_use_on`), usage (`usage_amount`) and measure: `distance` becomes `distance_km` (a class that counts in miles is converted), `hours` stays, `count` becomes `other`.

**Which holding a line sells.** `setLineUnit` with the role `sale` proposes the newest own or consigned holding of the unit in the invoice's legal entity (`unitHoldings`); a unit on its way has one, a unit without one is refused (`unit_not_ours`). Where there are several, the person sees them with their days and may choose another one. It is stored with the line. The extension `margin` fixes it in `apply`: so a later purchase or sale of the unit changes nothing of it. A consignment keeps its `consigned` holding, also when it is sold in our own name: part 49 writes the purchase cost there, and part 48 counts price and costs of one holding.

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

**Refusals**, all at posting and in the preview: `margin_not_enabled`, `margin_not_offered` (no scheme for the country or day), `margin_unit_missing`, `margin_quantity` (one unit per line), `margin_facts_missing`, `margin_seller`, `margin_seller_unknown`, `margin_new_unit`, `margin_new_unit_unknown`, `margin_export`, `margin_buyer_vat`, `margin_imported`, `margin_own_vat_purchase`, `margin_with_exempt`, `margin_already_sold` (this **purchase** has a live sale; a unit that was bought back has a new purchase), `margin_credit_line`.

**A unit on consignment.** Its holding is `consigned`, and it has no facts of its own. The `check` of the extension `margin` then asks part 49's `consignmentPurchase(ctx, unitId, salePrice)` and tests the facts this purchase will have, before anything is written. In `apply`, `consignment` runs first and writes the purchase; `margin` reads its facts and refuses to go on (`margin_facts_changed`) if they are not the ones it checked.

**Credit notes.** Each credit line finds its unit through the credited line (`invoice_credit_lines`). A credit note is refused (`margin_credit_line`) when a line with a margin code has no link, when its code differs from the credited line's, or when the lines of one unit credit more than its price. The margin is computed again from what is left of the price, and the change is booked. If what is left falls under the purchase price, the tax goes to 0 and never below, and what is left moves from 3211 to 3212. Example: 5,000.00 of 100,000.00 credited: margin 15,000.00, tax 3,000.00, so tax falls by 1,000.00. On an invoice with two units only the credited one changes. A full credit books the whole tax back and frees the purchase for a new sale; its facts stay.

**A part credit of a unit on consignment** lowers what the owner gets, and so the purchase price. In `check`, `margin` asks `consignmentPurchase(ctx, unitId, price that is left)` for the facts the purchase will have. In `apply`, `consignment` has just written them; `margin` compares (`margin_facts_changed`), counts with them and keeps them as the copy in the credit note's row of `invoice_margin_lines`. **That row is the second version of the facts of a live sale**; earlier rows stay, and the next credit starts from the newest. Tax booked back = the tax of all rows so far less the tax now. Example: sold for 150,000.00, commission 8 %, owner's costs 2,500.00: the owner gets 135,500.00, margin 14,500.00, tax 2,900.00. Credit 10,000.00: the owner gets 126,300.00, margin 13,700.00, tax 2,740.00. The credit note books 3211 9,840.00 (640.00 of it with `M25`, 9,200.00 of the purchase share) and 2616 160.00 against receivables 10,000.00. Once a document of the settlement is posted, `consignmentPurchase` answers the facts as they stand, and the old price stays. For a unit of our own the facts never change under a live sale.

**The margin on the unit's page.** Part 48 shows a unit's margin and asks one reader per tax scheme what is left of a price without tax. This track registers its own, asked before the one for ordinary tax: `registerSaleNet('margin', saleNet)`, with `saleNet(ctx, { unitId, gross, onDate })` → `{ net, scheme: 'margin' } | null`.

1. It takes the newest purchase of the unit that is not after `onDate`: the live rows of `invoice_margin_lines` know the older ones, `purchase-facts.ts` the newest.
2. A posted line sells this purchase: with a margin code the net is **the lower of `gross`, the unit's sale price as it stands, and what is left of the line with tax after its posted credit lines** (`soldLineLeft`, below), less the tax booked for the line, credit notes included in the tax. A part credit **does** change the unit's sale price: part 52 alone lowers it (`setSalePrice`, its follower `price`; part 48, 10.2), and this track writes no price. The lower of two figures takes nothing off a second time: once the price is lowered both are the same. It is right also in the seconds before that follower has run, and on an invoice that no sale of part 52 follows, where nobody lowers the price. The two are compared in the currency of the line; a price that stands in another currency is not compared, it counts as it stands and the difference is said. A line credited in full sells nothing any more: the purchase is free and point 3 answers, so a price that part 52 leaves standing after a full credit is never shown as gain; with another code the answer is `null`, and the reader for ordinary tax answers.
3. Not sold yet: for a consigned unit the facts are those of `consignmentPurchase(ctx, unitId, gross)`; if there are none, because it is sold in the owner's name, the answer is `null` and part 49's own reader (its D22) answers. If the key is on and `marginEligibility` says yes, the net is `gross` less `marginTax`; else `null`. So the page shows the margin as it will be if a person chooses the code (D15).

Example: bought for 80,000.00, asked 100,000.00: net 96,000.00. Sold and 5,000.00 credited, the sale price lowered by part 52 to 95,000.00: 95,000.00 less 3,000.00 = 92,000.00, so the page shows 12,000.00. The consignment above after its credit, sale price 140,000.00: 140,000.00 less 2,740.00 = 137,260.00, less 126,300.00 and own costs of 2,000.00 = 8,960.00, as part 49's 13.5 says. A price in another currency is converted with the rate of `onDate`, as part 48 converts it. The net gives the purchase price away: a caller who may not see unit costs gets `null`, as `unitMargin` gives. With the key off only point 2 holds, so that the figures of past sales stay right. `marginPreview` (10.1) uses the same inner function.

**The lower of the two, in figures** (all prices with tax; bought for 80,000.00, sold for 100,000.00, tax 4,000.00, margin on the page 16,000.00):

| What happened | Price as it stands | Left of the line | Tax booked | Net | Margin on the page | Said on the page |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| credit of 5,000.00, a sale of part 52 follows | 95,000.00 | 95,000.00 | 3,000.00 | 92,000.00 | 12,000.00 | nothing |
| the same, no sale of part 52 | 100,000.00 | 95,000.00 | 3,000.00 | 92,000.00 | 12,000.00 (the price alone would give 17,000.00) | the two differ |
| the consignment above, no sale of part 52 | 150,000.00 | 140,000.00 | 2,740.00 | 137,260.00 | 8,960.00 (else 18,960.00) | the two differ |
| a person lowered the price to 95,000.00, no credit yet | 95,000.00 | 100,000.00 | 4,000.00 | 91,000.00 | 11,000.00 | the two differ: the invoice still bills 100,000.00 |
| then the credit of 5,000.00 | 95,000.00 | 95,000.00 | 3,000.00 | 92,000.00 | 12,000.00 | nothing |
| the credit first, then a person lowers the price to 95,000.00 | 95,000.00 | 95,000.00 | 3,000.00 | 92,000.00 | 12,000.00 | nothing |
| the credit, and a person types 90,000.00 by mistake | 90,000.00 | 95,000.00 | 3,000.00 | 87,000.00 | 7,000.00 | the two differ |
| two credits of 5,000.00, no sale of part 52 | 100,000.00 | 90,000.00 | 2,000.00 | 88,000.00 | 8,000.00 | the two differ |
| the credit is taken back after the price was lowered | 95,000.00 | 100,000.00 | 4,000.00 | 91,000.00 | 11,000.00, and 16,000.00 once the price is set right | the two differ |
| a line of 10,000.00 EUR, credit of 500.00 EUR, the price still 10,000.00 EUR | 10,000.00 EUR | 9,500.00 EUR | as booked, in EUR | 9,500.00 EUR less that tax, then converted with the rate of `onDate` | from that net | the two differ |
| a line of 10,000.00 EUR, the price stands as 112,000.00 SEK | 112,000.00 SEK | 9,500.00 EUR | as booked | the price counts, not compared | from the price | the currencies differ |

"Taken back": `T15I` has no document that undoes a credit note today; what is left of the line is read from the posted credit lines each time, so the row holds for whatever later lets a line stand higher again. Then part 52's follower writes the whole price that is left at its next posting, and without a sale a person sets it right.

**`soldLineLeft(ctx, { unitId, holdingId?, onDate }): Promise<{ invoiceLineId: string; gross: Money; net: Money; tax: Money; credited: boolean } | { hidden: true } | null>`** in `packages/server/src/invoicing/margin/index.ts`: the posted line with the role `sale` that sells this holding (the newest one without `holdingId`), with what is left of it after its posted credit lines, tax included, without tax, and the tax of it; `null` when there is none or when it is credited in full; **`{ hidden: true }` when there is one and the caller may not read the invoice**: then no figure is shown, `saleNet` answers no figure for the unit (never the "unsold" one) and the sentence on the page is left out. Else somebody who sees costs but not that invoice would read 16,000.00 for a unit bought at 80,000.00, sold at 100,000.00 and credited by 5,000.00, where 12,000.00 is true. It is the one place where "what the invoice still bills for a unit" is worked out: this track's reader, `sale_price_differs` of `TFIN12` and the sentence on the unit's page use it. It is offered to the reader for ordinary tax (`T15K`; part 48, D22) too, which is not ours: until that one asks it, a line with ordinary tax of 125,000.00 with 6,250.00 credited and no sale of part 52 still shows the net of 125,000.00, 100,000.00 instead of 95,000.00, and `TFIN12` names it.

**Said in words, with the way to set it right.** When the price as it stands and `soldLineLeft` differ, the panel `unit_purchase` on the unit's page (and, for who has no right to costs, the panel `invoice_units` on the invoice) says: "The sale price of this unit is 100,000.00. Its invoice still bills 95,000.00. The margin is counted with the lower one." with both sums, the invoice as a link, and the button *Set the price to what the invoice bills*. The button calls part 48's `units.salePrice.set` `{ unitId, price, was, reason, commandId }` (`TIP3`, its Q48.313): `setSalePrice` for a person, with `was` so that it never writes over a credit that came between. While a sale of part 52 follows the unit, the sentence says instead that the sale sets the price at its next step, and the button is absent. Nothing is said while the two are equal.

**What the customer gets.** The line, the full price, the text, no tax amount. PDF and e-invoice read the invoice records only.

Procedures: `margin.facts.get`, `margin.preview` `{ invoiceId }` (read), `margin.facts.set` and `.confirm` (always; facts without the seller's paper are `unconfirmed`, marked, and count only after a second person confirmed them; in a company where one person alone sees unit costs that person may confirm with the setting `sale_money.allowSelfApproval` on (off), and the audit says `self_approved`; `tax_deducted` when a posted bill with deductible tax stands on the holding), `margin.line.setUnit` `{ invoiceLineId, unitId, role, holdingId? }` (write; also with `ledger.unit_cost` alone, because `TFIN12` needs the unit for normal tax too). The facts need `canSeeUnitCosts`. `margin.preview` answers unit, role and holding of each line to whoever may read the invoice and the unit, and tax, facts and the reasons only with `canSeeUnitCosts`; without it these members are absent, with no sign that they are missing.

### 4.7 TFIN6: advances and money held (`advances.core`)

The functions are written out in section 10. Procedures `advances.request` (write), `.receive`, `.apply`, `.unapply`, `.payBack`, `.cancel` (always), `.get`, `.list` (read).

**Rights.** Money in and out: the action `pay` on the invoice type; for a taxed advance also `post`, because its receipt posts an invoice. `apply` on a draft: `update` on it; on a posted invoice: `pay`. Reading: `pay`, or reading of invoices of that legal entity and of the payer's record; the portal has no procedure of this group. The job `advances.settle` acts as the system; the audit row names the person who recorded the receipt.

**Which way.** `TaxSection.advances: { checkedOn, source, taxedAtReceipt: boolean, exceptions: ('goods_eu' | 'export' | 'reverse_charge')[] } | null` in the country pack decides (D17).

| Case | What is done |
| --- | --- |
| the pack taxes advances at receipt; codes of category S | kind `advance`: an invoice per receipt |
| a code with `margin`, or one of the exceptions | `advance_tax_case`; the person takes the money as held money |
| no member, or a tax provider computes the tax (`us_sales_tax`) | `advance_rule_missing`; held money |
| other currency than the legal entity's | `advance_currency`; held money |

`TFIN6S03` reads the Swedish rule at skatteverket.se and fills the member with source and day; if it cannot, the member stays empty and the accountant line decides.

**Receiving an advance.** One change writes the move (`posting_state 'pending'`) and an event. For a contact the buyer's name, address and country are read when the advance is **asked for** (`buyer_incomplete`), so that money never waits for an address. The job `advances.settle` then makes the invoice with `createDraftInChange` (one line per tax code, text "Advance"), posts it with date = the day received, and records its payment with origin `advance_move`. Each of the three has a command id made from the move's id, so a killed job goes on where it stopped. The move becomes `done` last, and `advance_parts` takes **net and tax as the posted document has them**. If the month of the receipt was locked before the job posted, the invoice goes into the first open month and the true date is kept in `moved_on`; a receipt never stays `pending` unseen.

**Split of a receipt.** By the shares asked for; the last code takes the rest. 10,000.00 with 25 %: 8,000.00 and 2,000.00. Not every sum has an exact net: 10,000.02 has none. The invoice is made for the nearest lower one (8,000.01 + 2,000.00), and the one minor unit, at most one per code, goes to the role `rounding` (`advance_moves.rounding`).

**On the final bill.** `applyAdvances` reserves under a lock and adds one line per tax code to the draft: quantity -1, price = the net taken. How much it takes, code by code in the order of the bill:

- never more net than the advance has left, and never more than the bill has of that code (`advance_rate_differs` when it has none);
- a sum the person names is rounded down to the step of D17a; what is not taken stays on the advance, and the answer shows both sums before the person says yes. Example: asked 3,333.33, taken 3,333.30 (2,666.64 + 666.66), left 6,666.70;
- `'all'`, or a use that empties the code on the bill, takes the exact net.

At posting the extension `advances` checks that lines and reservations agree (`advance_line_changed`), and writes the tax the bill fell by: tax of the code's row without the advance lines less tax with them. With several advances on one code this is done line by line in the order of the lines, each against the row as the line before left it, so the shares always add up. Example: price 80,000.00 net with 25 %, advance 10,000.00: net 72,000.00, tax 18,000.00, to pay 90,000.00.

**Paying back.** A named sum is rounded down to the step in the same way. The job makes credit notes with `creditInvoiceInChange` on the advance invoices, newest first, posts them, and records the repayment. `amount: 'rest'` credits exactly the net that is left and pays back exactly the money that is left; a difference to the credit notes' total goes to `rounding`, as at receipt.

**It adds up to the cent.** For every code: net received = used + credited + reserved + left. In money: received = returned + used + left. When no net is left, a last difference of a minor unit, plus or minus, can remain, one at most per receipt and code and per bill that an advance emptied: it stands in `closing_difference` and needs no entry, because the posted documents hold it. A script ran 200,000 random lives (one to three receipts, one to three codes out of eight rates, uses and paybacks in any order): 0 differences in net, the account `customer_advances` equal to the table after every step, no credit note above its invoice, largest last difference 0.06 (with three receipts of three codes). A second script ran 200,000 random lives over locked months, with uses, credits, refunds on their way and refused, receipts typed by mistake and undoing: no locked month changed, `other_payment` was 0 after every step, and at the end every bill could be credited and every sum given back.

| Worked example (25 %) | Net | Tax | Money |
| --- | --- | --- | --- |
| Received 10,000.00 | 8,000.00 | 2,000.00 | 10,000.00 |
| Used, asked 3,333.33 | 2,666.64 | 666.66 | 3,333.30 |
| The rest paid back | 5,333.36 | 1,333.34 | 6,666.70 |
| Received 10,000.02 | 8,000.01 | 2,000.00 | 10,000.01, and 0.01 to `rounding` |
| Used 4,000.00 | 3,200.00 | 800.00 | 4,000.00 |
| The rest paid back | 4,800.01 | 1,200.00 | 6,000.02: credit notes 6,000.01, and 0.01 from `rounding` |
| Received 10,000.02, all used on a bill of 80,000.01 net | 8,000.01 | 2,000.00 | bill 72,000.00 + 18,000.00; last difference 0.01 |

**Ledger** (both documents through `T18A`): receipt: bank 10,000.00 against advances 8,000.00 and output tax 2,000.00. Final bill: receivables 90,000.00, advances 8,000.00 against sales 80,000.00 and output tax 18,000.00. Three changes make this true, all in step S03:

- **The account of a line.** `defineInvoiceLineRole({ key, roles(c, invoiceId, lineIds): Promise<Map<string, RoleKey>> })` in `packages/server/src/ledger/sources/line-roles.ts`; `T18A`'s invoice source asks it before it looks at the product. This track answers `customer_advances` for the lines in its own tables and for credit lines linked to them. There is no product "Advance" that a person could put on a line, use wrongly or change.
- **The tax role.** `vatRoleOf` also gets the account's role. A line with a tax code on the account of `customer_advances` counts as `sales_base`, tested **before** the rule of `T17L` that makes such lines a purchase base. The report line of the account plays no part, so 2420 stays where it is.
- **Companies that applied the chart before** get the two roles mapped to 2420 and 2890 by the pack update (`chartPlan` adds missing roles, also when the account exists).

**A sale taxed on the margin with money beforehand.** Bought 80,000.00, sold 100,000.00. The customer pays 10,000.00 first: bank against `held_money`, no document, no tax. The bill: receivables 100,000.00 against 16,000.00, 80,000.00 and 4,000.00 tax (4.6). The held money is used: `other_payment` against receivables, and `held_money` against `other_payment`. The customer pays 90,000.00. At the end `held_money`, `other_payment` and receivables are 0, and the bank has 100,000.00.

**Undo and credit.** `unapplyAdvances` frees a reservation on a draft; on a posted invoice it takes back a use of held money by `reverseLinkedPayment` (4.0), also when the month is locked: the use becomes `released` with `released_on`, the source `held_money` books the mirror of its entry on the same day, and the sum is left on the advance again. The answer names the day before the person says yes. The extension `advances` refuses a credit note on an advance invoice that `payBackAdvance` did not make (`advance_credit_by_hand`), and one on a final bill that credits an advance line without closing the whole bill (`advance_line_credit`). An advance is freed only when **its own line** is credited, and that only in a credit note with `closesCredited` (4.0); net and tax are freed as they were used. A part credit without the advance line frees nothing; one that would use up the whole bill while an advance line stays is refused too (`advance_line_credit`), because `T15I` credits nothing more on a bill that is `reversed`: then the bill is credited in full.

**A prepaid bill takes no part credit for what the advance has covered.** `T15I` credits at most what the bill still asks for per code: with the whole code covered that is 0 (`credit_exceeds`). When one item of a prepaid order comes back, the bill is credited in full, which frees the advance, and a new bill is made for what the customer keeps; the rest is paid back.

**A receipt typed by mistake** is taken back whole, by `payBackAdvance` with `undoes: <move>`, in the receipt's **own method**, so that bank, clearing account and `other_payment` end where they were: for an advance its invoice is credited, for held money the entry is mirrored. Refused when a part of it was used, credited or is on its way (`advance_receipt_used`). Dated today, never in a locked month.

**Money on its way back.** A payback through a provider is one move with three states: `held` takes the exact sum, net per code or held money, out of what is left; `pending` when the provider has paid, and the job then books credit notes and repayment on that day; `dropped` when it refused. Between the first two nobody else can use the sum.

**Money held** (`security`, `unplaced`): a ledger source of its own, `held_money`: bank against `held_money`, the reverse when paid back, and the rows of `rounding`. Use on an invoice: `recordPaymentInChange` with method `other` and origin `advance_use` in the same change as the use, and `held_money` against `other_payment`, so that this account ends at zero. In a foreign currency the base amount of the receipt is kept; each use or repayment takes its share, the last one the rest, and the difference to the day's rate goes to `fx_gain` or `fx_loss`.

**Who may pay with it.** A company's money: invoices with this customer. A person's money (the payer is a contact): the invoice has no link to the person, so the call must carry the `source` of the advance (a rental's job does), or the user confirms that it is the same person (`samePerson: true`, kept in the audit row). The tick alone is not enough: it is taken only when the invoice's `buyer_name` equals the contact's name after normalising (case, spaces, order of the names), or when the person who confirms holds `pay` and neither made the invoice nor recorded the money; else `advance_other_payer`.

**From a job.** `receiveAdvance`, `applyAdvances` and `payBackAdvance` take a request's context or a job's (`{ job: string; onBehalfOf: string | null }` with the system store). A job has no rights to check; instead `source` is required and must be that of the advance, and the audit row names the job.

**Locked periods.** A person's receipt in a locked month is refused (`period_locked`) unless they say `bookOnFirstOpenDay`; money that came through a provider (`TFIN10`) is always booked on the first open day, with `moved_on` as the real day.

### 4.8 TFIN9: combined invoices and runs (`invoicing.combine`, `invoicing.runs`)

```ts
defineBillingSource({ typeKey: string;
  read(ctx, ids: string[]): Promise<BillableItem[]>;                                       // TWRK2: billableWork
  claim(c, i: { invoiceId: string; items: { sourceId: string; part: string;
                lines: { sourceLineId: string; invoiceLineId: string }[] }[] }): Promise<OutboxEvent[]>;  // TWRK2: claimBilling; refuses 'already_billed'
  release(c, i: { invoiceId: string; items: { sourceId: string; part: string }[];
                  reason: 'draft_removed' | 'credited' }): Promise<OutboxEvent[]> });
BillableItem = { sourceTypeId, sourceId, part, legalEntityId, customerId: string | null, buyer: Buyer | null, currency, internal, lines: (DraftLine & { sourceLineId: string })[] }
```

A job or an order offers itself this way; billed periods and rentals have their own way (part 55) and only register a draft source. An item with `internal: true` is refused (`internal_source`).

**One guard.** The claim is the owner's. `TWRK2` calls the same `claimBilling` when it bills one job in its ordinary way, so a job can be billed once, whichever way is used first. The claim, the draft (`createDraftInChange`) and our row in `invoice_sources` stand in one change; if the claim refuses, there is no draft.

`invoicing.sources.draft` `{ items, commandId }` makes one draft with a heading line per job (price 0, the tax code of the job's first line). All items must agree in legal entity, currency and customer, or in every `buyer` member for a private person.

`invoicing.sources.combine` `{ invoiceIds ≤ 50, header?, commandId }` puts drafts together, at most 1,000 lines, in one transaction:

1. lock the drafts by id; all must be drafts the caller may update;
2. compare the heads. Must be equal, else refused with the field's name: legal entity, currency, customer or all buyer fields, delivery day (it is the tax day). May differ, then `header` must say what counts (`header_differs`): invoice and due day, order reference, buyer's reference, note, the tenant's own fields;
3. the oldest draft stays; a heading line per old draft, then the lines of the others get its id and new positions. Line ids, discounts, account codes and own fields stay as they are. Files on a draft cannot change their record: a second draft with files is refused (`draft_has_files`);
4. for every draft source: `owns` over all drafts, then `moved({ from, to, lines })`; `lines` maps each id to itself;
5. `removeDraftInChange` for the empty drafts.

A source that owns one of the drafts and has no `moved`: `draft_not_movable`, with the source's name. Registered: `sources` (this track), `advances` (`TFIN6`), `units` (`TFIN5`), `recurring` (`TRNT2`), `work` (`TWRK2`), `sales` (`TSAL10`: `owns` answers the drafts on which one of its lines stands now; `moved` and `removed` write its rows and want its follower `invoice`), `rental` (part 55) and part 49's settlement (both without `moved`: their drafts stay alone). `tools/checks/draft-sources.mjs` (`TFIN13`) fails when a tenant migration has a column that names an invoice and its table is neither registered nor on the check's list with a reason.

`invoicing.sources.credit` `{ invoiceId, sources, commandId }` drafts a credit note with the lines of these jobs, by `creditInvoiceInChange`. When a credit note is posted, the extension `sources` adds up what is credited per line through its links; a job is `released`, and its owner's `release` called, only when **all its lines are credited in full**. A person who lowers the draft to a part credits a part and frees nothing. All are class write; a draft is not money.

`invoicing.runs.start` `{ action, invoiceIds ≤ 5,000, settings, commandId }`, `.stop`, `.continue` (always), `.get`, `.items` (read). The job `invoicing.run` works in slices of at most 15 seconds, one invoice after the other, each with command id `<run>:<invoice>`. An invoice whose tax comes from a provider that does not answer gets the state `waiting_tax`: the run goes on and ends, `T15U` posts it later through the same function with all extensions, and the row then turns to `done`. `print` joins the stored PDFs with `@cantoo/pdf-lib` 2.11.1 (MIT) into files of at most 200 invoices.

### 4.9 TFIN10 and TFIN14: paying by link or code, and paying out (`payments.invoices`, `payments.swish`, `payments.payouts`)

```ts
interface LocalPaymentProvider {
  key: string; currencies: string[]; way: 'redirect' | 'code'; maxAmount: number;
  create(r: { instructionId: string; amount: number; currency: string; reference: string; text: string;
    returnUrl: string; hookUrl: string }): Promise<{ providerRef: string; url?: string; code?: string; validUntil: string }>;
  read(providerRef: string): Promise<{ state: 'waiting' | 'paid' | 'failed' | 'expired'; amount: number; paidAt: string | null }>;
  refund(i: { instructionId: string; providerRef: string; amount: number }): Promise<OutState>;
  payout?(i: { instructionId: string; payee: Payee; amount: number; currency: string }): Promise<OutState>;
  readOut(instructionId: string): Promise<OutState | null>;
}
```

`card` wraps `TWS9` with the payment purpose `invoice` (`definePaymentPurpose`); its largest amount is 999,999.99. `swish` uses the merchant's own instruction id, so a repeated call is the same payment. It needs a client certificate; `@erp/egress` gets the option `clientCertificate: { certSecret, keySecret }`, used only by a connector that declares it.

**The way of a payment.** `invoicePayments.linkCreate` `{ subject, subjectId, commandId }` makes a request and a link `https://<workspace host>/api/invoice-pay/<token>`; only the hash of the token is stored. The page reads the amount still open. Choosing a way to pay makes an **attempt**: one row per payment at the provider, written with its instruction id before the call. Two people with the same link make two attempts, and both can be paid. The state of the request follows from its attempts. An attempt that still waits is shown again to the same browser and not made twice.

**The provider's call back** comes to `/api/hooks/invoice-payments/<provider>` on the workspace's own host; the host gives the tenant, as on every page, and the reference in the body can only name an attempt of that tenant. It only starts a reading (D10). `hookUrl` is made for each attempt. Cards keep `TWS9`'s hook.

**Settling.** When the provider says paid, one transaction stores the event and sets the attempt's `settled_state 'pending'`. The job `invoicePayments.settle` then writes, in one change, for each attempt by itself: for an invoice the payment (`recordPaymentInChange`, origin `payment_attempt`), for an advance the receipt (`receiveAdvanceInChange`), any rest (`recordUnplacedInChange`), and `settled_state 'done'`.

**Twice, or too much.** The invoice gets at most what is open. The rest goes to `advances` as `unplaced`. So a second payment of 90,000.00 for a paid invoice becomes 90,000.00 of unplaced money, and nobody's books are wrong. A locked month never stops it: D23.

**In the ledger** all money that came through a provider is booked with the method `card`, whose account is a clearing account (1580 in Sweden), Swish too; the payment's reference names the provider. The bank account moves only when the provider's transfer is matched (`TFIN11`), so nothing stands on the bank twice.

**Refunds.** `invoicePayments.refund` `{ attemptId, place, amount, reason, commandId }` (always; a fresh sign-in, no support session) names one attempt and one place the money comes from; the screen shows each place with its sum:

| Place | In the change that writes `payment_refunds` | When the provider has paid | When it refused |
| --- | --- | --- | --- |
| `unplaced`: money that was too much | `payBackAdvanceInChange`, `held` | the same function, `sent` | the same, `dropped` |
| `advance`: the attempt paid an advance | the same; the answer gives the sum that has an exact net, and **that** sum is sent | `sent`; the job makes the credit notes | `dropped` |
| `invoice`: the invoice was credited | `holdRefundInChange` | `recordPaymentInChange`, negative, origin `payment_refund` | `releaseRefundInChange` |

So the sum is out of everybody's reach before the provider hears of it, and the booking cannot be refused afterwards. The row has the instruction id first, and the job sends. An answer that is lost sets `unknown`, which keeps the hold, and only `readOut` may end that. Refunds of an attempt, sent and on their way, never exceed what it paid (`nothing_to_refund`).

**Paying out (`TFIN14`).** It registers `definePayoutSender({ key, send({ lineId, attempt, amount, currency }) })` of part 49 and is nothing else (D29); `send` answers `{ state: 'ready' | 'waiting', issue? }` or refuses:

1. `send` writes one row of `payment_payouts` for the line and attempt, with the payee and its fingerprint as approved, and the instruction id made from both. A second call answers the first row.
2. Two reasons to wait (`waiting`, with the reason). *More than half of the entity's daily sum in one payout*: `invoicePayments.payouts.approve` (always; a fresh sign-in; another person than `approvedBy` of the line, which `payeeForPayout` gives). *The daily sum is used up* (default 0, so everything waits): no yes helps; it goes on by itself on the next day or when an admin raises the sum, in the order of arrival. For both there is a way out: `invoicePayments.payouts.refuse` `{ id, reason }` (always) ends the row as `failed` with `not_sent`, and part 49's line can be planned again. After 24 hours finance is told.
3. The job reads `payeeForPayout(db, lineId)` again **just before the call**. If the payee is blocked or the fingerprint is not the approved one, nothing is sent and the row ends as `failed` with `payee_changed`. The bill cannot have been paid meanwhile: part 49's `send` checks its open amount under the lock of the bill, the line blocks `record` while it waits, and `T17I` refuses any other payment on it (`owned_bill`).
4. The provider's answer goes to `payoutResult(c, { lineId, attempt, state, paidOn, reference, issue? })` (`issue`: why it `failed`) in the same change as our row. Part 49 writes the supplier payment; this part writes none.

The account number is read for the call and stored nowhere here. The settlement's payment has method `card`, so that it leaves the clearing account the provider pays from.

**Not in the United States.** `T17N` adds up what a supplier got for the yearly form 1099 and leaves out the method `card`, because the card processor reports that money itself. Whether a payout through a provider is reported by the provider or by us is not verified. So `send` refuses (`payout_reporting_rule`) for a legal entity whose country pack has the report `vendor_1099`; the line is then paid by bank transfer, which `T17N` counts.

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
  balances(month: string): Promise<{ account: string; debit: number; credit: number }[]>;
  canReadBalances: boolean;
}
```

`ref` is `ERP-<entry number>-<first 8 of the entry id>` and stands in the voucher's text, with the document's number and nothing else; a customer's name is sent only if the admin switches that on (`sendNames`, off). The job takes entries of the ledger posted from `start_date`. It writes `sending`, commits, calls, writes `sent`. After a lost answer the state is `unknown`: the next run looks for `ref`; found once: `sent`; not found: asked a second time 5 minutes later, the first time not earlier than 60 seconds after the lost answer, and sent again only when both found nothing, because the search of an outside system can lag behind its writing (an adapter that says `findIsImmediate` is asked once); found twice, or a system that cannot search: a person decides (`accounting.postings.settle`).

**Before it is switched on**: `accounting.links.test` sends one voucher of 1.00 between two mapped accounts and its reverse, reads both back and compares account by account. Only then does `.activate` work, and only while the map is the one that was tested (`tested_hash`).

**Blocked** entries carry the reason (`account_unmapped`, `account_closed`, `period_closed`, `rejected`). A person corrects the map or the period and calls `accounting.postings.replay` `{ ids | all }`. An entry already `sent` cannot be replayed. `accounting.links.compare` `{ month }` lists sums per account on both sides, from `balances`. A system that cannot give them answers `not_supported`; then `accounting.postings.check` `{ month }` asks for each voucher by its `ref` and names those that are missing or have other sums. All lists of `TFIN7` show accounts and sums: they need reading of journal entries and lines.

**A second link** for a legal entity cannot start on or before the last day an earlier link of it sent (`start_before_last_sent`), whatever system it goes to; with the same outside company, `findByRef` is asked before every first sending.

First adapters: Fortnox and Visma eAccounting as connectors with OAuth (`connectors.fortnox`, `connectors.visma_eaccounting`), a stand-in, and a file for others is what `T18S` (SIE) gives already. The npm package `fortnox` 1.1.4 (MIT) was last changed in 2022 and is not used. All procedures that change are class always; the lists are read.

### 4.11 TFIN11: bank statements (`bank.statements`)

Formats: `camt.053` versions 02 and 08, and CSV with a saved column map. The XML is read with `saxen` 12.1.0 (MIT, no entities; `TIMPR` brings it, else the step adds it); `camt-parser` 2.1.0 (MIT) keeps the whole document in memory and does not check sums, so the mapping is our own. A file is refused when its lines do not lead from the opening to the closing balance, when the account is not known, and answers "already imported" for the same content. Lines of an overlapping file are recognised by `line_hash` with a count per day.

**One bank account per legal entity**, the one behind the role `bank` (`bank_account_role_only`). `T18A` books every payment of the method `bank` on that role; a second account needs a change there and is a later step.

`defineMatchTarget({ kind, candidates(ctx, line), settle(ctx, line, target, amount, commandId), undo })`. Targets of this track:

| Target | What the yes does |
| --- | --- |
| `booked` | the money is already in the books: a payment typed by hand, an advance, a payback, an entry. The bank line is **tied** to that line, or to those lines, of the journal on the bank account; nothing is booked |
| `invoice`, `supplier_bill` | the payment is made (`recordPaymentInChange`, `recordSupplierPaymentInChange`), origin `bank_match` |
| `settlement_line` | for a bill that part 49 owns, offered in place of `supplier_bill`: an open line of its settlement with the same amount (`openSettlementLines`). The yes calls part 49's `recordSettlementLine` with the bank's day and `via: { kind: 'bank_match', id }`; the undoing calls `reverseSettlementLine`. No payment is made here |
| `advance` | `receiveAdvance` |
| `ledger_account` | an entry: fees, interest, or a provider's transfer, in or out, against the clearing account of `card`; payouts of `TFIN14` stand there too |

**A bill is not paid twice.** `T17I` asks who owns a bill (`defineBillOwner`; part 49 registers `settlement_line`) and refuses every other payment on it (`owned_bill`). So an owned bill is never offered as `supplier_bill`. If its line is `waiting`, `sending` or `unknown`, the money of the bank line may be the payout itself: nothing is offered but `booked` and the note "a payout of this bill is on its way". Once a line is recorded from the bank, part 49's `send` for it is refused.

`booked` is always looked for first: a line of the journal on the bank account with the same amount, not tied yet, at most 10 days away, **or a group of lines with that sum**. Lines are a group when they are one sum of money: the moves of `advances` with one `group_id`, with their payments and rounding. `defineBookingGroup({ key, groupsOf(ctx, ledgerLineIds) })` lets a module add its own. Example: 30,000.00 came for a request of 20,000.00; the journal has 20,000.00 for the advance and 10,000.00 unplaced; the bank's line of 30,000.00 is offered both together and ties both. A person can also choose several lines by hand; the sum must be equal. An open invoice is proposed for a bank line only when no such line exists; if both do, the person sees `booked` and a warning at the other. Proposals: `sure` when the reference is exactly one document's or payment's and the amount is equal; `likely` for a reference with another amount, or for amount and name; else none. `bank.lines.propose` is read; `bank.matches.confirm` `{ items ≤ 500, commandId }` and `.undo` are always (the assistant's class; the right is this). **The bank comparison has actions of its own** on the type of the bank account, per legal entity: `load` (a file), `match` (`confirm`), `undo`, `set_aside`; reading invoices gives none of them. Each target adds its own right: `invoice` and `advance` `pay` on the invoice type; `supplier_bill` `pay` on the bill type; `settlement_line` part 49's; `booked` reading of journal lines. **`ledger_account`, a line booked to an account the person picks, needs the same right as a journal entry by hand** (create on the ledger entry type) and takes only accounts of the setting `bank.directAccounts` (empty at first; an admin adds fees, interest, the clearing account of cards), else `account_not_allowed`; from the amount of the setting `bank.secondPersonFrom` (empty: every such line) it waits as `needs_second` until another holder of that right confirms it, and until then no entry is written and the line stays unexplained. With exactly one holder of that right and `sale_money.allowSelfApproval` on, that person confirms alone (`self_approved` in the audit); the settings page says that `bank.secondPersonFrom` can be raised and what `allowSelfApproval` does. The same holds for the second holder of `pay` asked for by `samePerson` (4.7). So a clerk cannot book a transfer of 12,000.00 to an own account as "bank fees" and see 0 unexplained. One line may be split over several targets; the parts never exceed it. Money without a target becomes `unplaced`. When a match made a payment or an entry, its line in the journal is tied as soon as it is posted.

**Undoing.** `bank.matches.undo` takes back what the yes made: a payment by `reverseLinkedPayment` (or `T17I`'s for a bill), an entry by its reversal, an advance by `payBackAdvance` with `undoes`, a tie by releasing its lines. In a locked month each of them is dated on the first open day. **When somebody else undoes** a tied payment or entry, its tie counts no more from that moment, because the comparison leaves out ties to reversed entries; the job `bank.untie` then opens the bank line again and tells the person who had matched it.

`bank.accounts.compare` `{ day }`: balance at the bank less balance in the ledger = the open bank lines less the journal lines on that account that are not tied. Both lists are shown; what is left without a name is 0 or a fault. Entries before `start_on` count as tied; so do an entry and its reversal, a payment and its counter-payment, and a receipt and the move that undoes it, from the day on which both stand in the books. Money the bank shows in two lines and the journal in one is not tied; both sides show it, with the sum 0.

### 4.12 TFIN12: the cost of a sold unit (`ledger.unit_cost`)

A company switches it on per legal entity with a start day. The ledger source `unit_stock` books one entry per `set_id` of `unit_stock_moves`; that id makes a second booking impossible. The rows are written by the job `unitStock.follow`. It hears `unit.cost.added { unitId, costId }` (this module's own handler in the outbox), the posting of an invoice or a credit note, and the entry of a supplier bill. It reads cost entries with `unitCostEntries` as the platform (`unitsJobCtx`) and shows them to nobody.

**Own accounts.** The roles `unit_inventory` and `unit_cogs` are new and optional in the pack format; the switch needs both (`role_missing`). They are never `T16L`'s `inventory` and `cogs`, so that parts on stock and units can stand in one company and each of the two proves its own balance. Sweden gets a sub-account of each group; the pack step proposes 1461 and 4961, and the accountant confirms.

**The rule: every cost has one place where it ought to stand, and the job moves it there from where it stands.** An event only says which costs to look at; the place is worked out from the facts as they are now, never from the event. So late, repeated and swapped events end alike.

| The facts now | Place | Account |
| --- | --- | --- |
| the cost entry was taken back (`reversed`) | `bill` | the one its bill line was booked on |
| the holding is own and open | `stock` | `unit_inventory` |
| the holding is own or consigned, and an invoice line that **sells** it is posted and not credited in full | `sold` | `unit_cogs` |
| the holding is own and was released (scrapped, taken into own use) | `adjusted` | `stock_adjustment` |
| the holding is consigned and not sold | `bill` | as above: a unit that is not ours never stands in our stock |

A cost **counts** when it is real, its source is a posted supplier bill whose entry in the journal exists, its day is not before the start day (or it is in the opening), its line is no stock product, and its legal entity is that of the holding. Every other cost stays where it is. A negative entry, such as a supplier's credit of a part, is a cost like any other with the sides swapped.

| Move | From, to |
| --- | --- |
| `in` | `bill` to `stock` |
| `out` | `stock` to `sold` |
| `late` | `bill` to `sold` or to `adjusted`: a cost that came after the sale or the release, and all costs of a consigned unit at its sale |
| `back` | after a full credit: `sold` to `stock`; for a consigned unit `sold` to `bill`, each to its own account |
| `released` | `stock` to `adjusted` |
| `returned` | wherever it stands, to `bill`: the entry was taken back |
| `carried` | the place of one holding to that of another (below); no entry when both are the same account |
| `opening` | the account the admin names, or none, to `stock` |

- **Only a sale moves stock.** `invoice_line_units.role` is `sale` when the sale of the unit made the line (`TSAL2`, or a person who chose "this line sells the unit"). A repair, a fee or a loan difference billed for a unit is `other` and moves nothing. A price reduction (part credit) moves no cost; that a line is credited in full is seen through `invoice_credit_lines`.
- **The account of `bill` is read from the bill's own journal entry** (`rt_ledger_line` by its source and line) and kept on the row, not worked out again from a product that may have changed. No entry yet: the cost waits. No line carries a tax code, so the return counts the purchase once; a test holds that. A bill line that a person already booked on the account of `unit_inventory` counts as standing in `stock`, without an entry.
- **Everything goes by the holding** (D32). A cost belongs to the `holdingId` of its entry: whoever booked the bill chose it (part 49 proposes it and stores it with the bill's line), or part 48 found it by the day. This job never works it out again. A sale line sells the holding stored with it. So a unit bought back has a new row; a late bill for the first time is `late` there, and the present stock value does not move. A unit that passes to another company of ours is sold in one row and comes in to another.
- **The day** of a move is that of the fact that caused it (the bill, the invoice, the credit note), never before the last move of the same cost; a cost that is new to the job walks the whole way (`in` on the bill's day, `out` on the invoice's), so the end of a month is right even when the job was late. A locked day becomes the first open one.
- **On its way.** An ordered unit is own from the day of the order, so its costs are `in` before it has come. In stock means own and received; `unitStock.compare` therefore splits the balance of `unit_inventory` into units in stock and units on their way.
- **Whose books.** The amount is the one in the bill's own entry, in the currency of that legal entity. A cost that another company of ours bore stays in that company's accounts: no move, and a named difference.
- **A unit that goes into another one** (part 55: an own set of wheels goes with the car). Two cost entries of kind `goods` with one source, minus on the one holding and plus on the other, are such a pair. They have no bill and move nothing themselves; they say that the first holding is **carried** by the second (`carried_to`). From then on every cost of the first, a later bill too, stands where the second's costs stand, and goes out with its sale. Both holdings must be of one legal entity; else nothing moves, and the difference is `other_entity`. A pair taken back ends it, and the costs go to the place of their own holding again. Further pairs between the same two change nothing.
- An own unit that was archived ends its holding and keeps its costs: while it holds something and is not carried, it stands on the page as "to be taken out of stock", and a person does it with `unitStock.release`.
- Own work and other costs that no supplier bill carries are in the unit's margin but not in the ledger. They are not booked by guess.

**Examples**, each the same for every order of the job's events:

1. Bought for 80,000.00, repair bill 4,000.00 net, sold for 100,000.00 with tax on the margin (tax 4,000.00). `unit_inventory` goes to 84,000.00 and back to 0; the two purchase accounts go back to 0. Income 96,000.00 less cost 84,000.00 = 12,000.00, which is the unit's margin after tax: 20,000.00 - 4,000.00 - 4,000.00. The same unit sold with normal tax at 100,000.00 net: 16,000.00. A cost of 500.00 that comes later: cost of goods sold 84,500.00. A full credit note then puts 84,500.00 back into stock.
2. A consignment sold in our own name, its bill of 135,500.00 posted, then credited in full after the settlement; part 49 takes the purchase cost back and writes it on the new own holding. Purchases 0, cost of goods sold 0, stock 135,500.00.
3. Bought in December for 80,000.00 with a cost from the case and no bill, start day 1 January, a posted repair bill of 4,000.00 in the opening. In January the purchase bill replaces the cost of the case, and the repair is credited in full. Stock 80,000.00, purchases 0.
4. A car with a cost of 10,000.00 sold for 12,000.00 net together with an own set that cost 400.00; a bill of 50.00 for the set comes a week later. Cost of goods sold 10,450.00, stock 0, margin 1,550.00 in the ledger and on the unit's page.

- `unitStock.compare` `{ unitIds ≤ 200 | month }` (read; needs `canSeeUnitCosts`) sets the unit's margin beside the ledger, one line per holding, and names every difference:

| Name | Means |
| --- | --- |
| `not_in_ledger` | a cost without a supplier bill |
| `waiting` | the bill or its entry is not posted yet, or a cost has no rate |
| `before_start` | a cost from before the start day |
| `booked_by_stock` | the line's product is a stock product |
| `other_entity` | another company of ours bore the cost, or a unit went into one of another company |
| `exchange_rate` | part 48 converted a cost with the rate of its day, the bill with its own |
| `purchase_price_differs` | the unit's purchase cost, which the ledger follows, is not the price in the purchase facts, which the tax follows |
| `sale_price_differs` | the unit's sale price is not what is left of its invoice line (`soldLineLeft`, 4.6), for example after a price reduction on an invoice that no sale of part 52 follows; the margin is counted with the lower of the two, and the line names both sums and the way to set the price right (`units.salePrice.set`) |
| `sold_for_owner` | the unit was sold in its owner's name: our part is a commission, billed on lines of its own; the line is not compared and enters no sum |

No difference without a name is allowed. The margin of the present or last holding is part 48's `unitMargin`; that of an earlier one is the posted net price less `totalsOf` its entries (`@erp/units`). `unitMargin` answers `null`, and a price is absent, when the reader may not see it: then the line says "not known", gives no difference and enters no sum, never as zero.

Other procedures: `unitStock.start` `{ legalEntityId, startOn, fromAccountId | null, opening: { costId }[] }` (admin, always): the opening is a list of **cost entries**, not one sum per unit, so that each of them can be taken back later. Proposed are the costs before the start day on open own holdings of that legal entity whose bill is posted, units on their way named apart. A cost without a bill (an import, a purchase case) is listed beside them and is in only when the admin ticks it, because its bill may still come; it then has the account it was taken from, or `stock_adjustment` when none is named, as its place `bill`. A value in the books that differs from the costs is corrected by an entry of a person first. With an account, one entry moves the sum from it to `unit_inventory`; without, the sum must equal the balance of `unit_inventory`. `unitStock.release` `{ unitId, holdingId?, reason, on, commandId }` (always; without a holding the newest one that still holds something).

### 4.13 Jobs and events

| Job | Queue | When |
| --- | --- | --- |
| `saleSuppliers.read` | interactive | a supplier's call back; every 15 minutes for open ones |
| `financing.expire`, `cover.expire` | automation | hourly |
| `financing.sweep` | automation | every 15 minutes: deletes sealed rows past their time |
| `configurator.import`, `bank.import` | bulk | a file |
| `advances.settle` | interactive | its event; swept every 5 minutes |
| `invoicing.run` | bulk | a run |
| `invoicePayments.settle`, `.refund`, `.look`; `payouts.send` | interactive | events; open ones every 2 minutes for an hour, then hourly |
| `bank.untie` | automation | a payment voided or countered, an entry reversed |
| `unitStock.follow` | automation | cost added, document posted; swept hourly |
| `accounting.send` | automation | ledger entries posted; swept every 15 minutes |

**An account that does not pay** (the one rule of design 49, 4.6; `account` in `defineJob`). `records`, so they go on: `saleSuppliers.read` (a supplier's answer), `advances.settle` (money that came), `invoicePayments.settle`, `.refund` for a refund the provider already has, and `.look` (a provider's answers), reading the result of a payout that was sent, `bank.import` of a file that is in, `bank.untie`, and `financing.sweep`, which deletes what may not be kept. **No stop of a module and no stage ever stops a deletion of personal data**: the deleting part of a job carries no `stop`. `waits`: `financing.expire`, `cover.expire`, `configurator.import`, `invoicing.run`, a **new** `payouts.send` and a new refund, `unitStock.follow`, `accounting.send`. So a customer who pays by link, a refund that was answered and a payout that left are in the books when the company returns, and nothing new is started, ended or sent out for it meanwhile.

Events: `financing.application.changed`, `cover.changed`, `incoming.updated`, `advances.changed`, `invoicing.sources.changed`, `invoicePayments.changed`, `accounting.posting.changed`, `bank.statement.imported`, `unitStock.moved`, each `{ id }` and, where there is one, `{ sourceTypeId, sourceId }`. No event carries money or a person's data.

## 5. Isolation, sign-in and permissions

New tables, procedures and jobs get rows in the isolation suite (K1) and the permission matrix (K2). No sign-in rule changes. Attack cases:

1. A supplier's call back with tenant A's connection id and tenant B's reference changes nothing.
2. A pay link of A opened on B's host: not found, with the same answer and time as an unknown token.
3. A job of A with an event that names B's advance, run, request, entry or bank line reads and writes nothing.
4. A member without the right to `sale_income`, or to `cost_total` of the unit, finds no trace of an amount: list, search, export, totals, history, workflow, assistant, the `financing.offers` answer.
5. A portal customer and a public link get no margin, commission, cost, purchase order or internal update; also not through an error text. The role `sale_money_incoming_customer` opens no record of another customer and no other type.
6. A posted margin invoice: PDF text, UBL file, `portal.records.get`, CSV and the outbox events hold none of the numbers of `invoice_margin_lines`. The test searches for each number in every usual writing. A member who may not read journal entries or lines finds none of them in ledger lists, the lists of `TFIN7`, reports by account, the ledger export or the voucher text of `TFIN7`.
7. A second legal entity: an advance of one cannot be used on a bill of the other; a run mixes none.
8. A payout whose payee was changed or blocked after the approval is not sent. A support session cannot refund, approve a payout, submit an application or activate a link.
9. A payment with an origin voided or countered by anybody but its owner, money that is on its way back used a second time, an advance invoice or an advance line credited by hand, a margin line credited under a normal code: refused.
10. `combine` of drafts of two customers, two legal entities, or one draft the caller may not update: refused, nothing moved.
11. Two advances applied by two people at once, two runs over the same invoice, two confirmations of one bank line: one wins.
12. A starting plan of a pack that nobody published reaches no offer and no public answer. A person to whom unit costs are hidden gets no panel "how it was bought", and on an invoice no sign that tax members are missing; `saleNet` answers them `null`.

**What the independent reviewer examines on Fable at high effort** (`autobuild/COORDINATION.md`, section 13). Point 2, code that moves or limits money: `TFIN13` step 8, `TFIN5` step 12, `TFIN6` step 11, `TFIN10` step 13, `TFIN14` step 6. Point 1, isolation or permissions: `TFIN2` step 11 (an open route that names a record; the hidden income), `TFIN8` step 9 (what a customer sees). Point 4: one review of this design. Every other review runs on Opus at high effort by an agent that did not see the work.

## 6. Frozen contract clauses changed

| File, clause | New wording | Why |
| --- | --- | --- |
| `docs/contracts/permissions.md` 6.1 (the only files that may import `@erp/records/system`) | adds, each by the track that writes it: `packages/server/src/financing/applications.ts` and `packages/server/src/sale-money/income.ts` (TFIN2), `cover/covers.ts` (TFIN3), `invoicing/margin/posting.ts` (TFIN5), `advances/posting.ts` (TFIN6), `invoicing/payments.ts`, `invoicing/credit.ts` if `T15I` did not list them (TFIN13), `invoicing/sources.ts` (TFIN9), `ledger/sources/unit-stock.ts` (TFIN12) | they write system columns or rows inside a posting |
| `packages/blocks/src/contract.ts` | optional members of the block runtime, each by the track of its screens: `financing`, `cover`, `configurator`, `incoming`, `margin`, `advances`, `billing` (TFIN9), `invoicePayments`, `accountingLinks`, `bank`, `unitStock` | a block gets data only through hooks |

Three open routes are new (`/api/hooks/sale-suppliers/<id>`, `/api/hooks/invoice-payments/<provider>`, `/api/invoice-pay/<token>`). No frozen clause lists open routes; each stands behind the route limiter (`docs/HOWTO.md`) and gets a paragraph in `docs/THREAT_MODEL.md`. All three answer only on a workspace's own host, which gives the tenant before anything is read; the id or hash is then looked up inside that tenant. No tenant is ever found from a body, and no platform table is needed.

The country pack format is versioned data with a validator and tests, not a frozen clause; its new members are optional and the format number stays 1. If the planner finds a contract test on it, the change is recorded in `docs/DECISIONS.md` and reviewed under the owner's standing consent.

## 7. What people using the app notice

Nothing while the keys are off and the modules are not in the company's app. A pack update adds one tax code to the Swedish list; `finance.tax.codes.list` leaves out codes with `margin` while `invoicing.margin` is off. The Swedish chart gets two accounts for units and four roles; no figure of a report changes. A payment that another record made can no longer be voided on the invoice; the message names the place. With a key on: the screens of section "Screens". Normal pages load no code of this part: each block, and with it the pure packages, is loaded when a page has it.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, boards in `mockups/`). Pages, menu lines, lists and views are objects of the modules `sale_money` and `billing` (3.1), made of the blocks that exist (`list`, `detail`, `form`, `board`, `calendar`, `figure`, `tabs`); the texts come from the catalog, with the pack's words as `$t(words:<word>.<form>)`, never right after "a", "an" or "the". This part adds the word `maker` (`packages/industry-packs/src/words/sale_money.ts`); `start/end`, design tokens, data only through the hooks of `@erp/blocks`.

**The same for all.** *Empty*: a sentence and the first action. *Loading*: the block's skeleton. *No right*: the block is absent, and no hint says what is hidden. *Error*: the refusal in words, "try again", and what was typed stays. *Module locked*: the platform's lock in the menu. *Stopped*: "This function is paused. Nothing is lost." A hidden amount is left out with its column. What asks for a yes shows first what will happen, with the sums the server gives. On a phone lists become cards, drawers fill the screen, the main button stays at the bottom. **A new block** stands only where data is in no record or an action calls a procedure with a check, which no setting of the standard blocks can express.

**Panels.** What stands on the page of a unit, an invoice, a sale or an offer is registered with `registerRecordPanel` for that place; the page's owner has put the block `module_panels` there once. A panel whose `needs` a person does not meet is absent, and its procedure refuses all the same.

| Panel | Places (`on`) | Feature | `needs` | Step |
| --- | --- | --- | --- | --- |
| `financing_calculator` | `offer` | `financing.core` | none | TFIN1S12 |
| `financing_application` | `sale` | `financing.applications` | types `financing_application` | TFIN2S09 |
| `sale_income` | `sale` | `financing.applications` | types `sale_income` | TFIN2S10 |
| `covers` | `sale` | `cover.core` | types `cover` | TFIN3S10 |
| `configuration` | `offer` | `configurator.core` | none | TFIN4S10 |
| `incoming_orders` | `sale` | `orders.incoming` | types `incoming_order` | TFIN8S07 |
| `unit_purchase` | `unit` | `invoicing.margin` | fields `cost_total` | TFIN5S11 |
| `invoice_units` | `invoice` | `invoicing.margin` or `ledger.unit_cost` | types `unit` | TFIN5S11 |
| `advances` | `invoice`, `sale`, `rental`, `work_order` | `advances.core` | types: the invoice type | TFIN6S09 |
| `payment_links` | `invoice` | `payments.invoices` | actions `pay` | TFIN10S10 |

`needs` can name fields of the page's own type only, and an invoice has no `cost_total`. So `invoice_units` shows everybody who may read the unit which unit a line sells, and the server leaves out all that says something about tax or cost for whoever may not see unit costs (4.6). A panel has one feature key; asked of TIP14: a list, of which one is enough. Until then `invoice_units` goes by `invoicing.margin`, and with `ledger.unit_cost` alone a line gets its unit from the sale (`TSAL2`) or by the procedure.

| Screen | Who | What it must do | On a phone | Made of | Procedures | Step |
| --- | --- | --- | --- | --- | --- | --- |
| Financing plans | admin | list; one plan with its tiers, residuals, fees and rule; publish; older versions; the starting plans of the industry, to take over | read | new block `financing.plan` (nested tiers are no record); boards 21, 25 | `financing.plans.*` | TFIN1S11 |
| Calculator | seller | price, deposit, months; plans side by side, updated while typing; why a plan does not fit | one plan at a time | new block `financing.calculator`, a panel on the offer; board 26 | `financing.offers`, `.calculate` | TFIN1S12 |
| Application | seller | send, open the lender's page, state, expiry, withdraw; list by state | yes | `list`, `detail`; new block `financing.application`, also a panel on the sale; boards 13, 24 | `records.*`, `financing.applications.*` | TFIN2S09 |
| Income | who may read it | expected and realised per sale and lender; enter what came; rules | read | `list`, `figure`; new block `financing.income`, also a panel on the sale; board 26 | `financing.income.*` | TFIN2S10 |
| Insurance and guarantee products | admin | products, versions, rule, price, own cost | read | new block `cover.product`; boards 21, 25 | `cover.products.*` | TFIN3S09 |
| Covers of a sale | seller | compare, what is left out, accept, pending or active in words, certificate, cancel | one product at a time | new block `cover.compare`, a panel on the sale; board 24 | `cover.compare`, `.accept`, `.register`, `.cancel` | TFIN3S10 |
| Price lists | admin | load a file, match columns, what was not read, difference to the version before, publish | read | new block `configurator.list`; boards 13, 21 | `configurator.lists.*` | TFIN4S09 |
| Configurator | seller | base, options by group; a choice that does not fit is marked at once with both names and a way out; price; save to an offer; reprice | group by group | new block `configurator.choose`, also a panel on the offer; board 25 | `configurator.check`, `.save`, `.reprice` | TFIN4S10 |
| Incoming orders | seller, office | by milestone and expected day, late first; write an update, choose who sees it, link the maker's reference, make the unit on its way | list | `list`, `board`, `calendar`, `detail`, `form`; the three actions in new block `incoming.actions`, also a panel on the sale; boards 13, 22, 24 | `records.*`, `incoming.create`, `.link`, `.makeUnit` | TFIN8S07 |
| My order, in the portal | the customer | line of milestones with days, messages, documents, write a message | made for the phone first | `detail`, `list`, `form` in the portal's frame; new part `steps` | `portal.records.*` | TFIN8S08 |
| Tax of a unit on an invoice; how a unit was bought | invoicing people; tax and purchase only with the right to costs | which unit a line sells or concerns, and which time it was ours where there are several; does it qualify and every reason why not; tax due; how the unit was bought | yes | new block `invoicing.margin` as two panels, on the invoice and on the unit; boards 24, 25 | `margin.preview`, `.facts.*`, `.line.setUnit` | TFIN5S11 |
| Advance or deposit of a record | seller, invoicing people | ask, record a receipt, what is left; use it on a bill: asked, taken, left; pay back | yes | new block `advances.panel`, a panel on a sale, rental, job and invoice; boards 24, 25 | `advances.*` | TFIN6S09 |
| Money held | who has `pay` | all advances, deposits and money that fits nothing; how old; use or pay back; last differences | cards | new block `advances.list` (tables, no records); board 13 | `advances.list`, `.apply`, `.payBack` | TFIN6S10 |
| To invoice | invoicing people | finished jobs by customer, choose, make one draft; put drafts together with the question which head counts; credit one job | choose for one customer | new block `billing.combine`; boards 13, 25 | `invoicing.sources.*` | TFIN9S08 |
| Invoice runs | invoicing people | choose invoices, start, watch, stop, go on; what was refused and why | watch and stop | new block `billing.runs`; board 13 | `invoicing.runs.*` | TFIN9S09 |
| Payments of an invoice by link | invoicing people | make, send, cancel a link; attempts with their state; refund one | yes | new block `payments.link`, a panel on the invoice; board 24 | `invoicePayments.*` | TFIN10S10 |
| The pay page | the customer, without account | seller, number, amount open now, ways to pay, code, state; paid, credited, expired in words | made for the phone first | the plain server page of S03 in the look of board 16 | none; `/api/invoice-pay/<token>` | TFIN10S11 |
| Payouts | finance; admin | what waits and why, second yes, unknown ones; the daily sum | approve and read | new block `payments.payouts`; boards 13, 21 | `invoicePayments.payouts.*` | TFIN14S04 |
| Outside accounting | admin | connect, propose and confirm the account map, test, switch on, pause | read | new block `accounting.link` on the route `/settings/accounting-links`; board 21 | `accounting.links.*`, `.map.*` | TFIN7S10 |
| Vouchers sent | accountant | blocked with reasons, replay, settle by hand; month against month | read and replay | new block `accounting.postings`, second tab of the same route; board 13 | `accounting.postings.*`, `.links.compare` | TFIN7S11 |
| Bank file | accountant | load a file; lines with proposal and reason, yes to all sure ones, split, set aside, undo | one line at a time | new block `bank.lines`; boards 13, 25 | `bank.statements.*`, `.lines.*`, `.matches.*` | TFIN11S09 |
| Bank against books | accountant | balance on both sides on a day, open lines on both sides, the rest | read | new block `bank.compare`; board 26 | `bank.accounts.*` | TFIN11S10 |
| Units in the books | admin; who may see costs | start with day and opening amounts; margin beside ledger per time we owned it, differences by name; in stock and on its way apart; take out of stock | read | new block `unit_stock.compare`; boards 13, 25 | `unitStock.*` | TFIN12S06 |

`TFIN13` has no screen: its refusals appear on the pages of invoices (`TUI12`). The page of an invoice and the settings page of invoicing belong to that track; ours can be opened without them. The stop for all is a staff screen of `TBUY6`. **Browser tests:** one short path per group (`e2e/financing.spec.ts`, `cover`, `configurator`, `incoming`, `margin`, `advances`, `billing`, `invoice-pay`, `payouts`, `accounting-links`, `bank`, `unit-stock`), each with its page in `pnpm test:a11y`; states, the phone's width and right to left are component tests. The time limit of the browser suite is not raised.

## 8. Stand-ins, and what only the owner can do

Every supplier has a stand-in, `demo`, that can answer slowly, twice, wrongly or not at all. Nothing is offered to a tenant until contract and key exist. Lines for `docs/HUMAN_TODO.md` (proposals; no contract, price or access was checked):

- **Lender.** Sweden: ask Santander Consumer Bank, DNB Finans and Wasa Kredit for access to their application interface for dealers' systems. United States: RouteOne or Dealertrack. Confirmed when a test application comes back approved in the stand-in's place.
- **Insurer and guarantees.** Sweden: If or Länsförsäkringar, and a guarantee company. Confirmed by a test policy number.
- **Swish.** Each company signs with its own bank and uploads its certificate; the platform needs the test certificate only. Confirmed by a test payment and a test refund.
- **Fortnox and Visma eAccounting.** Register the platform as an integration partner; set `OAUTH_FORTNOX_CLIENT_ID/SECRET` and `OAUTH_VISMA_EACCOUNTING_CLIENT_ID/SECRET`. Confirmed by the test voucher.
- **Lawyer.** Sweden: what must be shown with a monthly cost (the consumer credit act in force since 20 November 2026), whether showing or arranging credit or insurance needs a licence or registration, and the sentence about commission. United States: the same under federal and state rules.
- **Accountant, Sweden.** Confirm: the split of a margin sale over 3211, 3212 and 2616; that the purchase share belongs in no box; advances as a negative line; tax on an advance at receipt and its exceptions (building work, goods to other EU countries); **whether money paid before a sale taxed on the margin is taxed at receipt** (we hold it without tax until the sale); 2420 and the account for held deposits; the accounts for units in stock and their cost (1461 and 4961 are our proposal); the limits for new units that are not counted in distance; unit costs taken into stock and to cost of goods sold (4.12), whether a unit that is ordered and not received yet may stand on the same account, and whether own work belongs in the stock value.
- **Accountant, United States.** Which states lower the taxed price for a unit taken in part payment, and whether the tax provider can be told. Until then the set-off stays off there.

## 9. Tests and measurements

| KPI | Target | Track |
| --- | --- | --- |
| KFN1 calculator against a second, slow program (exact fractions, day by day) | 0 differences in 100,000 random cases; the table of 4.1 to the cent | TFIN1 |
| KFN2 the same input on offer, website and server | 0 differences in 10,000 cases, browser and node | TFIN1 |
| KFN3 hidden income and margin | 0 numbers found over all ways out (cases 4 to 6) | TFIN2, TFIN5 |
| KFN4 supplier fails at each point (before, during, after the call) | 0 applications sent twice, 0 covers active without a number | TFIN2, TFIN3 |
| KFN5 money kept, after 10,000 random steps with kills: net per code received = used + credited + reserved + left; money received = returned + used + left + last difference | 0 differences in net and in tax per code against the posted documents; roles `customer_advances` and `held_money` equal the tables; last difference at most one minor unit per receipt and code and per emptied bill | TFIN6 |
| KFN15 random lives over locked months: uses, credits, refunds on their way and refused, receipts by mistake, undoing | a locked month never changes; `other_payment` 0 after every step; every bill can be credited and every sum given back | TFIN13, TFIN6 |
| KFN6 a payment reported 1 to 5 times, in any order, with kills | one payment per attempt, also with two paid attempts on one link; every excess in `unplaced` | TFIN10 |
| KFN13 payouts with lost answers, two callers, a payee changed in between, kills | per line and attempt sent at most once, never to a changed account, 0 supplier payments written here | TFIN14 |
| KFN7 outside vouchers after kills at each point | one per entry in 10,000; sums equal | TFIN7 |
| KFN8 a run of 5,000 invoices, killed 20 times, stopped twice | each posted once, no gap in the numbers | TFIN9 |
| KFN9 margin deals: 20 examples written by hand before the code | invoice, journal and tax report equal to the cent | TFIN5 |
| KFN11 1,000 random lives of units (order, arrival, costs, replaced purchase cost, sale, late cost, credit, bought back, passed to another own company, sold on consignment, a set gone into a unit, events late, swapped and doubled, kills) | the same end for every order; `unit_inventory` equals the sum of `held`, also with `T16L` on in the same entity; ledger result per holding = margin less the named differences | TFIN12 |
| KFN12 `combine` over drafts with periods, advances, units and jobs, two at once, with kills | every tie moved or nothing; no source billed twice | TFIN9 |
| KFN10 statement of 10,000 lines | imported in at most 60 s; proposals for a page of 100 lines at most 500 ms at p95; bank less ledger explained to the last minor unit, also when payments were typed before the file came | TFIN11 |
| KFN14 screens | every screen of the table: 0 findings of `pnpm test:a11y`, right at 390 and 1,280 px, light and dark, right to left | each track |

Every track also runs `pnpm verify`, `pnpm test:e2e`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`.

### Scale and reliability

| Question | Answer | Measured by |
| --- | --- | --- |
| 5,000 tenants | Schedules read only tenants with open rows (a partial index per state). `accounting.send` starts from events; its sweep looks for tenants with an active link. | 5,000 tenants, 50 active: one round of all sweeps under 60 s, no query over 50 ms (`pnpm kpi:sale-money --scale`) |
| Killed or run twice | Every outside effect has an id written before the call. Every step after it has a command id from that row. | KFN4 to KFN8 |
| Cost to normal pages | Nothing is loaded or read. Posting an invoice without lines of this part costs one indexed read per extension, six in all (4.0). | bundle size unchanged; `postInvoice` at p95 at most 5 ms slower |
| Off for one tenant | Its feature keys. Jobs end at once; open payments and applications are still read to their end, so that no money is lost, and nothing new starts. | a test per key |
| Off for all | `TBUY6` (part 49): each track registers its keys with `defineModuleStop`; in force within 10 s, no deployment. Keys: `financing`, `cover`, `configurator`, `incoming`, `margin`, `advances`, `invoicing.runs`, `payments.invoices`, `payments.payouts`, `accounting`, `bank`, `unit_stock`, and `supplier.<key>` for one outside supplier. A stop ends jobs and changing procedures; rows keep their state and go on afterwards. Money already on its way is still read and booked: only the key `payments.invoices.settle` stops that. | a test per key: no call and no write 10 s after the stop |

`tools/kpi/sale-money.mjs` is written by the first track that needs it (`TFIN2` or `TFIN6`); the others add cases.

## 10. Interfaces other parts rely on

These names and shapes are fixed. A change after a part has used them needs a line in `docs/DECISIONS.md`.

### 10.1 What a purchase records (for TBUY1, TBUY3, TBUY4)

`TBUY1` (its step S01) creates this file with `PurchaseFacts`, its schema and `marginTax`; `TFIN5` adds `marginEligibility` to it.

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
  source: { typeId: string; id: string };      // the purchase: its id tells one purchase of a unit from the next
}
export const purchaseFactsSchema: z.ZodType<PurchaseFacts>;
export function purchaseFactsIssues(f: PurchaseFacts): { path: string; code: string }[];
```

```ts
/** Pure; no unit record and no database: also for a bid, before there is a unit. */
export function marginEligibility(i: {
  facts: PurchaseFacts;
  unit: { firstUseOn: string | null; usage: number | null; usageMeasure: 'distance_km' | 'hours' | 'other' | null };
  sale: { day: string; buyerCountry: string | null; buyerVatNumber: boolean; export: boolean } | null;  // null: not known yet, taken as a sale at home to a private buyer
  scheme: MarginScheme | null;                 // of the country pack on that day; null: 'margin_not_offered'
}): { ok: true } | { ok: false; reasons: string[] };
export function marginTax(i: { sale: number; purchase: number; rate: string }): { margin: number; tax: number; base: number };
```

If `@erp/tax` may not depend on Zod when the step is built, the schema stands in `packages/api-contract/src/schemas/margin.ts` and the type stays here.

Rules for whoever writes them:

- The facts are written **when the purchase is closed**, in the same change in which the unit becomes ours (part 48's `orderUnit`, `receiveUnit` or `changeUnitHolder`; for a consignment in our own name, in the posting of its sale), and are never guessed later. Missing or `identified: false` means: normal tax at the sale.
- `paidToSeller` is everything the seller gets for the unit, in all forms: money, the agreed value when the unit is taken in part payment, and the loan paid off in the seller's place. It does **not** hold repairs, transport by others, interest, or fees to third parties.
- For a unit in part payment it is the **agreed value**, not the difference paid.
- If a cost is corrected later, the facts are replaced only while **this purchase** has no live sale with tax on the margin: `marginSold(ctx, purchaseIds: string[]): Promise<Set<string>>` (at most 200; `purchaseIds` are the `source.id` of the facts) in `packages/server/src/invoicing/margin/index.ts` gives the sold ones. A unit can be bought and sold more than once. **One exception:** a part credit of a unit on consignment, where `consignment` writes new facts in the posting itself, before the settlement (4.6).
- Part 49 keeps the facts in its own table, because a migration never points at a higher part. It exports `purchaseFactsOf(db: TenantDb, unitIds: string[]): Promise<Map<string, PurchaseFacts>>`. The port `purchase-facts.ts` asks it first, then `tenant.unit_purchase_facts`.
- A consignment sold in our own name has its facts before the sale is posted through `consignmentPurchase(ctx, unitId, salePrice)` of part 49, which the `check` of the extension `margin` asks (4.6). Asked for a consignment that is sold, it gives the facts a part credit down to that price will leave; once a document of the settlement is posted, the facts as they stand.
- The purchase price, and so the facts, are cost: hidden from who may not see unit costs (`canSeeUnitCosts`).

Also offered: `marginPreview(ctx, { unitId, salePrice }): { qualifies, reasons, margin, tax }` for the buying calculation and the offer; it needs `canSeeUnitCosts`.

**For a seller who may not see costs:** `marginAllowed(db, { unitId, day, buyer?: { country: string | null; vatNumber: boolean; export: boolean } }): Promise<{ allowed: boolean; assumed: 'home_private' | null }>`, for the server only: may a sale of this unit on that day be taxed on the margin. The same rules as `marginEligibility`, without a price, a margin or a reason in the answer. **The buyer is optional** (decided by the chain session of chain F on 25 December 2026). With a buyer the answer is for that buyer and `assumed` is `null`. Without one the sale is taken as one at home to a private buyer on that day and the answer says so, `assumed: 'home_private'`: a caller that shows the answer must show that too ("for a private buyer in this country"), because for a buyer abroad or one with a VAT number of another country the posting may still refuse (`margin_export`, `margin_buyer_vat`). A caller that knows its buyer hands it in. The answer is an object and never a bare boolean, so that no caller can drop the second member without a type error. The facts are those the `check` of the extension `margin` would find: the purchase facts, and for a unit on consignment that is sold in our own name those of part 49's `consignmentPurchase`, asked through the port as the module with the asking price, which no rule reads; else such a unit would be offered with full tax. No procedure gives it out as such: the offer (`TSAL2`) says only "tax on the margin: yes or no", and a deal of the marketplace (`TSHO15`) whose price is taxed on the margin asks it before it makes a sale.

### 10.2 Advances and money held (for TRNT3, TBUY3, TSAL2, TSHO5, TWRK2)

```ts
// packages/server/src/advances/index.ts
type Source = { typeId: string; id: string };
requestAdvance(ctx, i: {
  kind: 'advance' | 'security'; legalEntityId: string; payer: Source; source: Source;  // payer: a company or a contact
  amount: number; currency: string;                 // what the customer pays, tax included
  taxParts?: { taxCode: string; amount: number }[]; // only 'advance'; together = amount, tax included; never a margin code
  dueOn?: string; commandId: string;
}): Promise<{ id: string }>;
receiveAdvance(ctx | job, i: { advanceId: string; amount: number; receivedOn: string;
  method: 'bank' | 'card' | 'cash' | 'other'; reference?: string; bookOnFirstOpenDay?: boolean; commandId: string }):
  Promise<{ moveId: string; invoiceId: string | null; state: 'pending' | 'done' }>;
applyAdvances(ctx | job, i: { invoiceId: string; uses: { advanceId: string; amount: number | 'all' }[];
  source?: Source; samePerson?: true; commandId: string }): Promise<{ uses: { advanceId: string; taken: number; left: number }[] }>;
unapplyAdvances(ctx, i: { invoiceId: string; commandId: string }): Promise<void>;
payBackAdvance(ctx | job, i: { advanceId: string; amount: number | 'rest'; undoes?: string; source?: Source; paidOn: string;
  method: 'bank' | 'card' | 'cash' | 'other'; reason: string; commandId: string }): Promise<{ moveId: string; paid: number; state: 'pending' | 'done' }>;
cancelAdvance(ctx, i: { advanceId: string; commandId: string }): Promise<void>;   // only while nothing was received
advancesOf(ctx, q: { source: Source } | { payer: Source }): Promise<AdvanceView[]>;

// Inside a change that is already open (TFIN10, TFIN11, TSHO5). The functions above open one and call these.
requestAdvanceInChange(c, i: /* as requestAdvance, without commandId */): Promise<{ id: string; events }>;
advanceKind(db, i: { legalEntityId: string; currency: string; taxParts: { taxCode: string; amount: number }[] }):
  Promise<{ kind: 'advance' } | { kind: 'security'; because: 'advance_tax_case' | 'advance_rule_missing' | 'advance_currency' }>;
                                                                                     // the checks of requestAdvance, asked before anything is written
receiveAdvanceInChange(c, i: { advanceId: string; amount: number; receivedOn: string; method; reference?: string;
  origin?: { kind: string; id: string }; groupId?: string; bookOnFirstOpenDay?: boolean }):
  Promise<{ moveId: string; unplacedId: string | null; events }>;                    // what is above the request becomes unplaced
recordUnplacedInChange(c, i: { legalEntityId: string; payer: Source | null; source: Source | null; currency: string;
  amount: number; receivedOn: string; method; reference?: string; origin?: { kind: string; id: string };
  groupId?: string; bookOnFirstOpenDay?: boolean }): Promise<{ advanceId: string; moveId: string; events }>;
payBackAdvanceInChange(c, i:
    { state: 'held'; advanceId: string; amount: number | 'rest'; undoes?: string; reason: string; origin: { kind: string; id: string } }
  | { state: 'sent'; moveId: string; paidOn: string; method; reference?: string }
  | { state: 'dropped'; moveId: string }): Promise<{ moveId: string; amount: number; events }>;
interface AdvanceView { id: string; kind: 'advance' | 'security' | 'unplaced'; state: 'requested' | 'open' | 'settled' | 'cancelled';
  currency: string; requested: number; received: number; returned: number; onItsWay: number; used: number; left: number;
  parts: { taxCode: string; leftNet: number; reservedNet: number }[] }                    // empty for held money
```

- **`advance`**: applied to a **draft** invoice of the same legal entity, payer and currency; it adds negative lines. It never sets a payment. `taken` can be a few minor units less than asked (D17a); `'all'` takes what is left, as far as the bill goes.
- **Who calls it for a sale:** part 52's follower `invoice` (`TSAL10`), after the draft exists: one call for each advance whose `source` is the sale, with a command id made of the advance, the invoice and the sum of that advance that was receivable at the time, so that a second receipt of one deposit is not taken for a repetition. That sum is all that was ever received on the advance (`received` of `advancesOf`), which only grows; never `left`, which stands at the same figure again when a second part equals the first (5,000.00 used, 5,000.00 more: `left` is 5,000.00 both times, `received` 5,000.00 and 10,000.00). A use that a person took back with `unapplyAdvances` is therefore not made again by the follower until more money comes; again when `advances.changed` names a sale, and when the invoice is posted, for money that is held (`security`).
- **`security`** and `unplaced`: applied to a **posted** invoice; it records a payment and never touches the lines. `applyAdvances` chooses by kind and refuses a mix (`advance_kind`).
- A rental deposit for `TRNT3`: `requestAdvance({ kind: 'security', payer, source: the rental })`, `receiveAdvance`; at return, make and post the final bill, `applyAdvances` for what is owed, `payBackAdvance` for `left`. Damage is always an invoice line first.
- **The payer is a contact:** the invoice carries no link to the person, so `applyAdvances` compares the advance's `source` with the one of the call (4.7). **From a job** `source` is required.
- **The two rules of the inner functions.** *Refund*: `held`, then `sent` or `dropped`, each in the change that writes the caller's own row; `payBackAdvance` by a person is `held` and `sent` in one. *Undo*: a receipt is taken back only by `undoes`, whole and in its own method; its payment has the origin `advance_move`, so nobody can void it.
- `unapplyAdvances` works on a draft and on a posted invoice, also when the month of the use is locked (4.0).
- **For a shop (`TSHO5`):** a bill that an advance covers takes no part credit; credit it in full and make a new one (4.7).
- Money for a sale taxed on the margin is `security`, applied when the bill is posted.
- Every function is safe to call again with the same `commandId`. `pending` means the money is recorded and its invoice follows within minutes.
- Refusals: `advance_too_much`, `advance_too_small` (less than one step), `advance_tax_case`, `advance_rule_missing`, `advance_rate_differs`, `advance_other_payer`, `advance_other_entity`, `advance_currency`, `advance_state`, `advance_receipt_used`, `refund_on_its_way`, `advance_tax_parts`, `invoice_not_draft`, `invoice_not_posted`, `bill_below_zero`, `period_locked`, and `FORBIDDEN`.
- Event `advances.changed { id, sourceTypeId, sourceId }` after each step.
- **A unit taken in part payment is not an advance.** Its set-off belongs to `TBUY3` (part 49, D17): a supplier bill for the agreed value, set off by two payments in one change, and only in a country whose pack has the rule `buying.partPayment`. No function here does that, and `advances` must not be used for it.

### 10.3 The other interfaces

| Function or shape | For |
| --- | --- |
| `@erp/financing`: `calculate`, `planToInput`, `sameResult`, `Snapshot = { engine, planVersionId, input, result }` | TSAL2 (saves it in the offer version), TSHO1 |
| `financingOffers`, `publicFinancing` | TSAL2, TSHO1, TSHO5 |
| `saleIncome(ctx, saleIds)`, at most 200 ids a call | TSAL2 (inner margin), TFIG2 |
| `registerCoversForSale`; the need `cover` at a handover, registered with part 52's `registerDeliveryNeed({ key: 'cover', on: 'cover.core', check })`: open while an accepted cover of the sale lacks what its registration needs | TSAL5, TSHO5 |
| `marginAllowed(db, { unitId, day, buyer? })` → `{ allowed, assumed }` (10.1), `requestAdvanceInChange`, `advanceKind` (10.2) | TSAL2, TSHO15; TSHO5 |
| `configurationIssues`, `configurator.save` | TSAL2 |
| `defineBillingSource` with `read`, `claim`, `release` (4.8), `sourcesOf(ctx, sources)` (is this job billed, on which invoice; at most 200) | TWRK2 (`billableWork`, `claimBilling`) |
| `setLineUnit(c, { invoiceLineId, unitId, role: 'sale' \| 'other', holdingId? })`; without `holdingId` the rule of 4.6 | TSAL2 (`sale`); TBUY3, TWRK2 (`other`) |
| `saleNet` for the scheme `margin`, registered with `registerSaleNet` (4.6) | part 48's `unitMargin`, and through it part 57 |
| `TFIN13` (4.0): `recordPaymentInChange`, `voidPaymentInChange`, `definePaymentOrigin`, `reverseLinkedPayment`, `undoDayOf`, `holdRefundInChange`, `releaseRefundInChange`, `creditInvoiceInChange`, `creditedLines`, `definePostingExtension`, `defineDraftSource`, `removeDraftInChange` | parts 49, 54, 55 |
| `unitStock.compare`, `unitLedgerOf(ctx, unitIds)`, at most 200 ids a call; one entry per holding with its `holdingId`; a difference by name | TFIG2, the owner's monthly check |
| `defineMatchTarget`, `defineBookingGroup`, `definePaymentProvider`, `defineAccountingAdapter` | later suppliers |

**Asked of part 54.** One invoice for several jobs is `TFIN9`'s, not `TFIN6`'s; `TFIN6` has the deposits. `TWRK2` registers `defineBillingSource({ typeKey: 'work_order', read, claim, release })` (4.8). `read(ctx, ids)` is `billableWork`, in the shape `BillableItem`: one item per job, `part: ''`, each line with its `sourceLineId`, and `customerId` or, for a private person, `buyer`. `claim` is `claimBilling(c, { invoiceId, items: { sourceId, part, lines: { sourceLineId, invoiceLineId }[] }[] })` in place of `{ orderIds, lineIds, invoice }`; it locks the orders by id, writes `invoice` and `invoice_line`, and refuses with `already_billed` and the invoice's id when a line has one (`line_billed` stays for changing such a line). `release(c, { invoiceId, items, reason })` frees the lines of **these jobs only**, also when the rest of the invoice stays billed; a second call changes nothing. So "a partial credit changes nothing" holds only for credits that do not close a job, and `bill_state` counts released lines as free. `work.billing.create` stays the ordinary way: `T15Q`'s `createDraftInChange` in the shape of 4.0 (answer `{ id, lineIds, events }`), then the same `claimBilling`. `TWRK2` also registers `TFIN13`'s `defineDraftSource({ key: 'work', owns, moved, removed })`: `moved` sets the new invoice id on the order's lines, whose invoice line ids do not change; `removed` frees them. A line that names a unit calls `setLineUnit(c, { invoiceLineId, unitId, role: 'other' })` where `TFIN5` is there. Needs of `TWRK2`: `TWRK1` and `TFIN13` (which brings `T15I` and `T15Q`); none on `TFIN6` or `TFIN9`.

**`registerStockHolds` (asked by part 54):** this part does not need it. A unit is no stock product, no function here moves stock, and `T16C` posts the moves of an invoice. It stays between `TWRK4` and `T16C`.

## 11. Corrections

- **TFIN4 is cut in two.** Lists and configurator are useful to a company without any order to a maker. `TFIN8` holds the orders and needs `TFIN4`, `TSAL4`, `T17O`, `T20B`; of these `TFIN4` needs none, only `TSAL2`, and `TFIN1` for the module `sale_money` and the word `maker`.
- **TFIN6 is cut in three.** `TFIN6` advances and money held; `TFIN9` combined invoices and runs; `TFIN10` paying by link or code. Together they were about 30 steps. `TRNT3` needs only `TFIN6`. **`TSHO5` needs `TFIN10` as well**, because it takes and refunds a payment: an order for part 56.
- **TFIN7 is cut in two.** `TFIN7` outside systems, `TFIN11` bank statements: they share no code.
- **TFIN12 is new.** No track booked the cost of a sold unit (part 49, section 11). It needs `T17L` (how a bill line was booked), `T18A`, `TFIN5` (which unit and holding stand on an invoice line) and part 48 as below.
- **TFIN13 is new** (after the review): parts 49, 53, 54 and 55 share what they do to invoices inside their own change. It needs `T15I` and `T15Q` and nothing of the ledger: the mirror of a counter-payment in `T18A` is `TFIN6`'s (4.0).
- **TFIN14 is new** (after the review): paying out is the sender of part 49's settlement and needs `TBUY3`; paying by link must not wait for it.
- **Needs.** `TFIN2` needs `TFIN1` itself (the file `ports/pack.ts` it connects, `fitOf`, the module): `TSAL2` in its new cut reaches the calculator through a port and no longer brings it. `TFIN3` needs `TFIN2` (the shared supplier code and `sale_income`), and through it `TSAL2` and `TFIN1`. `TFIN5` needs `TBUY1` (the file `margin.ts`, the purchase facts; through it `TIP3` and `TBUY6`), `TFIN13`, `T15K`, `T15S` (PDF and e-invoice, where the margin must not leak), `T18A`, `T18V`. `TFIN6` needs `TFIN13`, `T18A`, `T18V` (the report of an advance), `TBUY6`. `TFIN9` needs `TFIN13`, `T15S`, `TBUY6`. `TFIN10` needs `TFIN6`, `TWS9`, and no longer `T17I`. `TFIN11` needs `TFIN6`, `T17I`, `T18A` and `TBUY3`, whose settlement lines it offers for an owned bill. `TFIN2`, `TFIN4` and `TFIN7` need `TBUY6` for their stop.
- **Needs of part 48.** `needs` names the tracks a track itself uses, also when another one brings them:

| Track | Of part 48 | For |
| --- | --- | --- |
| `TFIN1` | `TIP1`, `TIP2`, `TIP8`, `TIP14` | the section, the facts of a unit, the page, the panel on the offer |
| `TFIN2` | `TIP1`, `TIP2`, `TIP8`, `TIP14` | the purpose `lender`, the field `unit`, `packSection` and `packSections` (it connects them for the whole part), the types and roles, the panels on the sale |
| `TFIN3` | `TIP1`, `TIP2`, `TIP3`, `TIP8`, `TIP14` | the purpose `cover`, `unitHoldings`, `addUnitCost`, the type, the panel on the sale |
| `TFIN4` | `TIP1`, `TIP3`, `TIP8`, `TIP14` | the word `maker`, `canSeeUnitCosts`, the pages, the panel on the offer |
| `TFIN5` | `TIP2`, `TIP3`, `TIP14` | the unit and its holdings, `registerSaleNet`, the two panels |
| `TFIN6` | `TIP8`, `TIP14` | the page in `billing`, the panel; steps S09 and S10 only |
| `TFIN8` | `TIP1`, `TIP2`, `TIP8`, `TIP14` | the purpose `maker`, `orderUnit`, the types and the portal role, the panel on the sale |
| `TFIN9` | `TIP8` | the pages in `billing`; steps S08 and S09 only |
| `TFIN10` | `TIP14` | the panel on the invoice; step S10 only |
| `TFIN11`, `TFIN14` | `TIP8` | their pages; steps S09 and S10, and S04 |
| `TFIN12` | `TIP2`, `TIP3`, `TIP8`, `TIP9` | holdings, cost entries and margin, the page, `inStock` and `totalsOf` |
| `TFIN7`, `TFIN13` | none | |

- **Fitted to parts 52 and 56** (25 December 2026; `docs/design/part-52.md` 5.4, `docs/design/part-56.md` 12). The unit's sale price falls with a part credit, and only part 52 lowers it (A53-52-1: 4.6, Q53.97); the margin is counted with the lower of that price and what is left of the invoice line, so that it is right without a sale of part 52 too (decided by the chain session of chain F after the review, Q53.99). The draft source `sales` (A53-52-2) and the extension `sales`, last in the order (A53-52-5: 4.0, 4.8, `TFIN13`). When `applyAdvances` is called for a sale (A53-52-3: 10.2). `marginAllowed` (A53-52-4, A56-53-2: 10.1, `TFIN5`). `requestAdvanceInChange` and `advanceKind` (A56-53-1: 10.2, `TFIN6`). When part 52's record merger is there (`TSAL6`), each table of ours with a type and a record id (`payer` and `source` of an advance, the party of the purchase facts, `invoice_sources`, the rows of the suppliers of a sale) gets `registerRecordMerger` or a line why not (A00-52-2).
- **Held.** No track of parts 49 to 57 starts before `TIP2` and `TIP8` are in `main` or in the lane as code; that holds for `TFIN7` and `TFIN13` too, until the chain lifts it for them.
- **`TFIN6` and `T17L` change the same function** (`vatRoleOf`). Our rule goes by the role `customer_advances` and is tested before the one of `T17L`; both tracks carry the same test, so the order of merging does not matter.
- **The plan's "advance invoice"** is made at receipt (D17), not beforehand, and only where the pack says so.
- `docs/plan/ROADMAP.md` calls bank reconciliation "a later module" (`docs/design/part-18.md`): it is `TFIN11`.
- `TWS9` gives a payment page only from the tenant's own **website** addresses. An invoice is also paid by companies without a website, so `TFIN10` widens that check to the workspace address; it is a part of its Fable review.
- **The state in the portal** (B 21.05): the portal shows the invoice record, whose payment state is the one everybody sees. A button "pay" there belongs to the track of the portal's screens (`TUI23`); it calls `invoicePayments.linkCreate`.

## What this part uses of part 48

Part 48 is designed; `docs/design/part-48.md`, section 10, has the exact forms and wins over this table. Server code reaches it through `ports/unit.ts` and `ports/pack.ts` only.

| Subject | Used | By |
| --- | --- | --- |
| The unit as a record | `unitType(schema)` (`null`: no units here); through the record store the fields `class`, `maker`, `branch`, `legal_entity`, `first_use_on`, `usage_amount`, `usage_measure`; a hidden one is an unknown fact | TFIN1, TFIN3, TFIN5 |
| Whose it is | `unitHoldings`: `own`, `consigned`, `customer`, `stored`; `inStock` = own and received; an ordered unit is own from the day of the order | TFIN3, TFIN5, TFIN12 |
| A unit on its way | `orderUnit`, `lockIdentifiers`; event `unit.received` with `how: 'arrival'` | TFIN8 |
| Costs | `addUnitCost` (kind `cover`, with `holdingId`, expected for a cover of a supplier), `reverseUnitCost`; never the purchase cost, which only `setUnitPurchaseCost` writes and part 49 owns | TFIN3 |
| Reading costs | `unitCostEntries` (also the pairs of kind `goods`), `unitSales`, `unitMargin`, `totalsOf`; event `unit.cost.added` in our own outbox handler; `unitsJobCtx` for a job | TFIN12 |
| Who sees costs | `canSeeUnitCosts`, the field `cost_total`; an absent price means hidden, `null` means none, and neither is added up as zero | TFIN4, TFIN5, TFIN12 |
| The margin without tax | `registerSaleNet` | TFIN5 |
| Order of locks | our own row, then `lockIdentifiers`, then `lockUnits`, before the first write; with part 49 as in 4.0 | TFIN3, TFIN5, TFIN8 |
| Modules | `templates/modules/sale_money/`, `templates/modules/billing/`, `module.json` with `when`, `tables` and roles `admins`, `choose`, `portal`; `composeStack` in tests (3.1) | all with pages |
| The pack | our section `financing` with `startingPercent`, `startingAmount`; `packSection(ctx, key, { classKey })`, `packSections`. `TFIN1` starts before they exist, so its `ports/pack.ts` answers the neutral value; **`TFIN2` connects the port** (Q53.33) and proves it with two packs in one company | TFIN1, TFIN2, TFIN8 |
| Suppliers | the purposes `lender`, `cover`, `maker` of the section `suppliers` name a supplier's key; the adapters are ours and do not wait for `TIP7` | TFIN2, TFIN3, TFIN8 |
| Words | `$t(words:<word>.<form>)`; ours is `maker` | all screens |
| Panels | `registerRecordPanel`, places `unit`, `invoice`, `sale`, `offer`, `rental`, `work_order` | TFIN1 to TFIN6, TFIN8, TFIN10 |

The pack names the modules a company starts with; the plan and staff decide the feature keys, which start off.

## What this part assumes of other parts not built yet

| Part | Assumed | If not |
| --- | --- | --- |
| T15I, part 52, parts 54 and 55 | the block `module_panels` once on the page of the invoice, the sale and the offer, the work order and the rental (part 48, 10.5) | our panels are not shown there; the procedures work |
| T15D | a column marked `optional: true` for a field whose type may be missing | the types need the module `unit` |
| T15D, T15I | a line of a draft can be moved to another draft (its guard reads both parents); the functions of `docs/design/part-15.md` 4.4 and 4.6 with these names; negative quantities on lines; a posting function in one transaction | the port changes; without negative lines, an advance needs a prepaid amount in the model and the e-invoice |
| T15S | one stored PDF per document; `buildEInvoice` reads records only | the leak test of case 6 fails and the step repairs it |
| T17I, T17O | `recordSupplierPayment`; a draft order is a normal create | port |
| T18A, T18L | `defineLedgerSource`, `createSystemEntry`; an updated pack adds accounts and roles to an applied chart (`chartPlan` does, also for an account that exists); its invoice source can ask for a line's role | TFIN6S03, TFIN5S08 and TFIN12S04 write it; TFIN6S07b writes the mirror of a counter-payment into its payment source |
| T18V | boxes from `FigureSelector` | the selector member moves there |
| T15Q | `createDraftInChange` in the shape of 4.0 (its Q15.104, step T15QS04) | TFIN13S05 holds only the test over it, and adds a member only if the merged one lacks it |
| TRNT2 | `moveBilled`; registers `recurring` | until then `combine` refuses drafts with a billed period |
| TWRK2 | `billableWork`, `claimBilling`, a release; registers `work` | its jobs are billed only by its own way |
| TBUY1, TBUY5 | the purchase cost through `setUnitPurchaseCost` on the holding of the purchase, with the bill and its line as source; other shares of a bill with the holding the person chose | the cost is a named difference, `not_in_ledger` |
| TBUY3 | `definePayoutSender`, `payoutResult`; `payeeForPayout` gives, beside the account, the payee's id and fingerprint, whether it is blocked, the fingerprint that was approved, and `approvedBy`, the person who approved the line; `defineBillOwner` for the bills of a settlement; `openSettlementLines`, `recordSettlementLine`, `reverseSettlementLine` (its section 10); `send` refuses when the bill has less open than its lines still need | TFIN14 waits; TFIN11 offers no owned bill |
| TBUY4 | `consignmentPurchase`, also for a consignment that is sold (10.1); the extension `consignment`, which locks in `check` as 4.0 says and writes the new facts in `apply` | port with a stand-in; no consignment in own name |
| T17I | `recordSupplierPaymentInChange`, `voidSupplierPaymentInChange` with `origin` and the refusals `linked_payment` and `owned_bill` (its Q17.96, step T17IS25, columns in its own `1711`), `defineBillOwner`, `setSupplierPaymentOrigins`, and the counter-payment of 4.0 for its side. TBUY3 and TFIN11 only use them | T17I is not done; nobody else writes them |
| T17L | one posted entry per supplier bill, whose lines name the bill line | the move takes the account from the entry's line with the same net and tax code; two that fit: a named difference |
| TWS9 | `definePaymentPurpose`, `preparePayment`, `refundPayment` | port |
| TSAL2, TSAL8 | an offer has versions, a customer, a currency, a planned delivery day; it keeps our snapshot; `saleFacts(ctx, saleIds)`, at most 200: state, `decidedOn`, `plannedDelivery`, `deliveredOn`, `signedOn`, customer, currency, unit ids, without what the caller may not read | port `sale.ts` |
| TSAL4, TSAL5 | "are the terms signed" is `signedOn`, "delivered on" is `deliveredOn` of `saleFacts`; `registerDeliveryNeed` | a person presses the button |
| TSAL10 | the follower `price` (`setSalePrice` after every posting), the follower `invoice` (10.2), the draft source and the extension `sales` | an invoice without a sale: the margin is counted with the lower of the price and what is left of the line (4.6); the unit's page and `TFIN12` say that the two differ, and a person sets the price right with `units.salePrice.set` |
| TIP3 | `units.salePrice.set` (its Q48.313): a person sets the sale price of a sold unit | the sentence on the page has no button |
| T20B | portal roles with `via` and create with a condition | customer messages wait |

## Inventory row -> requirement -> track

| Row | Requirements | Track |
| --- | --- | --- |
| 11.01 calculator | Q53.1 to Q53.5, Q53.11, Q53.12 | TFIN1 |
| 11.02 fit rules | Q53.6, Q53.7, Q53.13 | TFIN1 |
| 22.03 the same online | Q53.8 to Q53.10 | TFIN1 |
| 11.03 applications | Q53.20 to Q53.25, Q53.29, Q53.30, Q53.32 | TFIN2 |
| 11.04 income | Q53.26 to Q53.28, Q53.31 | TFIN2 |
| 11.05 quotes and outage | Q53.40 to Q53.43, Q53.49, Q53.50 | TFIN3 |
| 11.06 registered once, evidence | Q53.44 to Q53.46, Q53.51 | TFIN3 |
| 22.04 expired quote | Q53.42, Q53.47, Q53.48 | TFIN3 |
| 11.07 price lists | Q53.60 to Q53.62, Q53.66, Q53.67 | TFIN4 |
| 11.08 options that do not fit | Q53.63 to Q53.65, Q53.68 | TFIN4 |
| 11.09 order and status | Q53.70 to Q53.73, Q53.79 | TFIN8 |
| 21.09 maker's updates | Q53.74 to Q53.78 | TFIN8 |
| 12.02 tax on the margin | Q53.80 to Q53.97 | TFIN5 |
| 14.08 deposits on the final bill | Q53.100 to Q53.117 | TFIN6 (internal jobs: Q53.123, TFIN9) |
| 12.05 combined invoices, runs | Q53.120 to Q53.130 | TFIN9 |
| 12.06 links, refunds | Q53.140 to Q53.153 | TFIN10 |
| 12.06 payouts | Q53.230 to Q53.238 | TFIN14 |
| shared by parts 49, 53, 54, 55 | Q53.210 to Q53.220 | TFIN13 |
| 21.05 both sides agree | Q53.145, Q53.146 | TFIN10 |
| 12.08 test before switching on | Q53.160 to Q53.163 | TFIN7 |
| 12.09 once after a retry | Q53.164 to Q53.173 | TFIN7 |
| 12.06 bank settlement, the plan's "bank statements" | Q53.180 to Q53.194 | TFIN11 |
| 12.02 unit margin and accounts agree (owner's check) | Q53.200 to Q53.209, Q53.221, Q53.222 | TFIN12 |
