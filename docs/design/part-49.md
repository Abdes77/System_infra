# Design of part 49: buying and intake

23 December 2026, repaired twice the same day after `docs/design/part-49-review.md`; fitted to `docs/design/part-48.md` on 24 December 2026. Needs: `docs/REQUIREMENTS.md` sections 23 and 24, inventory rows B 05.01 to 05.10. Tracks TBUY1 to TBUY6 (`autobuild/tracks/part-49.json`),
one spec each in `autobuild/specs/`. Requirement ids `Q49.<n>`, KPI ids `KBUY<n>`, migrations 4900 to 4999. Code facts were read on `main` at `7e4746361` and
on the branches named; what is only planned is said so.

## In plain language

- A **purchase case** is one thing somebody offers the company. It says who handles it, when the seller was last spoken to, what was offered, what it may cost, and how it ended.
- The app calculates the **highest bid**: what the thing should sell for, minus tax, costs and the margin the company wants.
- When the margin is under the company's limit, or the figures were only typed, or another tax code was chosen, the case goes to the approver. The approval holds for that calculation and that price only. Whoever changes something afterwards needs a new one.
- A **value** comes first from the company's own earlier sales. With too few of them the app says so and asks for a value typed by a person. Bought market data can be added later. No company's figures ever reach another company.
- A customer's old unit can **pay part of a new one**. Its loan is counted. The full price stays on the invoice; the old unit's value is set off as a payment.
- A **private seller** is paid in several lines: the loan to the lender, the rest to the seller. If the loan is larger than the price, the seller gets a bill for the difference.
- **Consignment**: the company sells for an owner, for a term, with notice, renewal, commission and a final statement that shows what was agreed and what came of it.
- What is bought but **not here yet** belongs to the company from the day of the purchase. It counts as stock when it has arrived, and nobody is paid for it before that.
- One **supplier bill** can be split over many units; the parts always add up to the bill.

Words: a *unit* is one identifiable thing (part 48). A *case* is a purchase case. The *party* is the seller, owner or lender: a person (contact) or a firm (company), see D2. *Setting off* means that what we owe a person pays what that person owes us. *Minor units* are cents or öre.

Nothing here is seen by a user until a feature key is on. The screens are built with the feature ("Screens").

## 1. What this delivers, and what stays out

**Delivered.** One pure package, `@erp/buying`; the server folder `packages/server/src/buying/`; seven feature keys; record types for case, calculation, wish, payee, settlement, consignment and bill share; one adapter interface for market data with a stand-in; the screens; one stop for a module for all tenants, used by other parts too (TBUY6); the numbers in section 13 as tests.

**Two example companies.** (1) A boat seller: a private person offers a boat, the company values it from its own sales, buys it, or sells it for the owner. (2) A cleaning company, no dealer at all: it buys used machines from private sellers and other firms for its own use. It uses the case, the calculation with a budget instead of a sale price (`own_use`, D5), the approval, the payout and the bill split. It has no value from sales, no part payment and no consignment.
**Without the unit record** (a company that has not got the module `unit`) these work: case, calculation, approval, refusals, payees and payouts. The case then ends as `taken_in` without a unit. Value, part payment into stock, consignment and the bill split need units.

**Out.** Sending money through a provider (TFIN14); the tax on the margin itself (TFIN5); the cost of a sold unit in the ledger (TFIN12); agreements and signing (TSAL3, TSAL4); the form on a website for sellers (part 56; it calls `openCase`); condition reports (TPREP1); registers and risk checks (TIP7); buying from other companies on the platform (part 56).

### What exists and is used

| Need | Met with | State |
| --- | --- | --- |
| Records, rights, lists, history, search, files, totals | The record store | `main` |
| Comments with mentions on a case | `comments.*`, feature `records.comments` | `main` |
| Approval by a designated person, with due time and escalation | The workflow step `approval` (T08E), `startRun`, `decideApproval` | `main` |
| Columns only the system writes; numbers; writes inside one change | Typed tables, `@erp/records/system` | T15D: registry and tables on its branch; system writes on a table that is no document: TIP2, step 1 |
| The unit: intake, order, holding, costs, sale periods, locks, stand-in for tests | `packages/server/src/units/`, `@erp/units` | TIP2, TIP3, TIP9, planned |
| Our types, pages and roles in a workspace; section and words of a pack; panels on other pages | `module.json`, `@erp/industry-packs`, `registerRecordPanel` | TIP8, TIP1, TIP14, planned |
| Legal entity on a record; exchange rates | `legalEntity` field (T14F, branch); `rateSourceFor().rateOn`, `convertAmount`, `localDay` | `main` for rates |
| Settings with checks and audit | `defineModule`, `defineSetting` | `main` |
| Sale invoice, credit note, payment | `postInvoice`, `creditInvoice`, `recordPayment`, `voidPayment` | T15I, planned |
| Payments inside our change and their origin, undoing them also in a locked month; checks at posting; owners and removal of a draft | `recordPaymentInChange`, `definePaymentOrigin`, `reverseLinkedPayment`, `undoDayOf`, `definePostingExtension`, `defineDraftSource`, `removeDraftInChange` | TFIN13, planned |
| The same for the payment of a supplier's bill | `recordSupplierPaymentInChange`, `reverseLinkedSupplierPayment`, `undoDayOfSupplier` | T17I (Q17.57, step T17IS25), planned |
| A draft invoice inside our change | `createDraftInChange` | T15Q, planned; shape in design 53, 4.0 |
| Supplier bill, its credit note and payment | `postPurchaseInvoice`, `creditPurchaseInvoice`, `recordSupplierPayment`, `voidSupplierPayment` | T17I, planned |
| Journal entries of all these | Sources `invoice`, `payment`, `purchase_invoice`, `supplier_payment` | T18A, T17L, planned. This part adds no source |
| Printed receipt and statement | `renderDocumentPdf`, `print.*` | `main` |
| Reports with periods and comparison | `report.table`, `report.compare` of `@erp/print`, `store.totals` | `main` |
| Exactly once | `claimCommand`, `enqueueJob`, unique indexes | `main` |
| IBAN and BIC check | `ibantools` 4.5.4, "MIT or MPL-2.0", taken under MIT (npm registry, 23 December 2026) | new dependency of `packages/server` |

**Looked at and left.** `simple-statistics` 8 (ISC): it has no weighted median with our tie rule and no Theil-Sen line; what we need of it is ten lines. `ml-regression-theil-sen` 3 (MIT): one variable, returns floats only, last changed in 2024; the function is thirty lines and must give the same result everywhere, so it is written. `allocate` of `@erp/purchasing` puts a whole difference on the largest part; a split needs the fair rule of D16.
Nothing for a purchase case, a valuation or consignment is in the repository or in an allowed package. ERPNext and Odoo have such modules; copying from them is forbidden.

## 2. Decisions

**D1. The case is a record type on a table of its own, `rt_buying_case`.** Lists, rights by branch, hidden fields, comments, files, history and reports then come from the store. *Why a typed table and not a `json` type:* the state, the agreed price and the responsible person must be written by the module only. In a `json` type the only lock is a role's read-only list, and a company's admin can change roles; the approval could then be stepped around by typing "agreed". T15D's typed tables have columns that only the system writes, enforced by the store; a trigger enforces it again in the database (3.1). *Rejected:* a `json` record plus a hidden state table (two truths, lists could not filter by state). So TBUY1 needs T15D (section 11).

**D2. Types are found by their table or key, never by a CRM name; a party is a person or a company.** `buying/party.ts` is the one place that knows both types: the company type is the target of `purchase_invoice.supplier`; the person type is the one part 48's field `holder_person` points at. Towards part 48 a party is its `Subject { typeId, id }`. Every record of ours that names a party (case, payee, settlement, consignment) has two reference fields, `<party>_person_id` and `<party>_company_id`, and exactly one is filled. A person is a private seller; a sole trader is a company record.
**How a private person stands on the documents.** Decided by chain C for invoices: `buyer_name`, `buyer_address`, `buyer_email`, `buyer_country` with an empty `customer`; such an invoice has no link to the contact. A supplier bill demands a company (`purchase_invoice.supplier`, required). So the bill of a private seller names one collective company record, the setting `privateSupplier` ("Private sellers", one per legal entity), and carries the person's own name and country in `supplier_name` and `supplier_country`, which are fields of the bill today. **The link to the person is kept by us**, on the settlement and the case, and is never looked up from a document.
*Rejected:* a company record for every private seller (a second address book, and personal data twice); a new kind of supplier in T17I (a change in another part for something one record solves).

**D3. States of a case.** `open` → `offered` → `agreed` → `taken_in`, with `ordered` (bought, not here yet) before `taken_in` when the thing comes later (D10); ends `declined` (we said no) and `lost` (the seller said no). `reopen` leads back to `open` from these two and from `agreed`; it clears the agreed price and the terms. Only the procedures of 4.2 move a case. The responsible person is a system column too: `take` succeeds for the first person only, `handOver` names the next, with a reason, also to another branch. The branch that opened the case is kept in `origin_branch`, and the rule of our layer lets both branches read it. `contacted` stores when, by whom and by which channel, and is refused when the seller forbade contact. A case can be deleted only in `open` and without a submitted calculation (`case_in_use`).

**D4. The calculation is a pure function; each saved one is a row that never changes.** Input: expected price P, preparation, transport, fees, other costs C, finance rate and days, tax rule, wanted margin M. The floor is not an input (D6). For a price B:

`margin(B) = P − tax(P, B) − B − C − finance(B)`, with `finance(B) = B × rate × days / 365`.

The highest bid is **the largest whole minor unit B between 0 and P with `margin(B) ≥ M`**, found by halving the interval. It is defined by the same function that gives the margin, so both always agree to the last öre. `margin` never rises with B (proven in the tests), which is what halving needs. *Rejected:* the closed formula, which differs by a unit after rounding and is another formula for each tax rule.
Tax rules, chosen from the case's `purchase_tax` and the country pack: `margin` (tax on P − B), `on_price` (tax inside P; B is then typed net of the tax that can be deducted), `none`. The rate is that of a sales tax **code**: the one chosen on the case (`sale_tax_code`), else the entity's default sales code; never typed, and never "the standard rate". A code other than the default is a reason for an approval (D7), because it moves the margin (13.1). The tax on the margin is the function `marginTax` of `packages/tax/src/margin.ts`, passed in, so there is one formula. Whether it applies is asked through the port `buying/ports/margin-tax.ts` with TFIN5's pure `marginEligibility` and the facts this purchase would have. Until TFIN5 is merged, or when the country has no such rule, the calculation uses `on_price`, the cautious one, and carries the warning `margin_tax_unknown`.
The calculation is in the entity's base currency. If the seller's price is in another currency, the rate of the day and the day are stored, and the highest bid is converted back and rounded down.

**D5. Own use.** `basis = 'own_use'`: the typed amount is a budget, not a sale price. No tax rule, finance or wanted margin; highest bid = budget − costs. Because the buyer types the budget, it counts as a typed price (D7). This is what makes the case useful for a company that never sells units.

**D6. Assumptions and limits are settings, and every calculation keeps its own copy.** `buying.assumptions` has a row per class of unit and one for all: preparation, transport, fees, finance rate and days, wanted margin %, floor %. They start **empty**, not 0. A new calculation starts from them. **Floor, amount limits and percentages are read from the settings when a calculation is saved and are never taken from the request.** The row stores every value used, the floor and limits of that moment, which values a person changed (`changed_defaults`), and the valuation used. A later change of the settings changes no stored calculation.

**D7. Who has to approve.** Reasons, all computed by the server:

| Reason | When |
| --- | --- |
| `below_floor` | the margin is under the floor of the settings |
| `above_limit` | the money that leaves, the larger of price and loan, is above `amountLimit` |
| `price_typed` | expected price or budget was typed, no valuation counts (below), and it is above `typedPriceLimit` |
| `price_over_value` | expected price more than 5 % above the upper end of the valuation that counts |
| `examples_left_out` | in that valuation a sale is missing because the author of the valuation, the author of the calculation or the person responsible left it out by hand |
| `value_not_visible` | the case has such a valuation, but the caller may not see it in full |
| `tax_code_changed` | `sale_tax_code` is another one than the entity's default sales code |
| `cost_under_default` | a cost, the finance rate or the finance days more than 20 % under the assumption |
| `no_assumptions` | the settings have no assumptions for this class and none for all |
| `no_value` | `valueRequired` is on (the default once `buying.valuation` is on) and no valuation counts |
| `loan_over_value` | the loan is larger than the price, so more is paid out than the thing costs |

**Which valuation counts** is chosen by the server, never by the request: the newest one of **this case** with source `own` or `own_and_market`, made for the present profile of the case, not older than `calculationDays`, and given to the caller in full by `readValuation` (D13). A valuation with source `typed` is a typed price: `price_typed` and `no_value` hold as if there were none.
**Trying prices tells nothing.** When the caller may not see the valuation, nothing is compared: the calculation needs an approval **whatever the price**. `preview` and `save` then answer "needs approval" without a reason; the stored word `value_not_visible` names no figure and no side. The approver who may see the sales finds the value beside the calculation and compares.

An empty `amountLimit` or `typedPriceLimit` counts as 0. So in a new company **every** purchase needs an approval until an admin has set the amounts: safe at the start, and one setting ends it. *Rejected:* start amounts of ours; they would be wrong in every second currency and trade.

**D8. The existing approval step decides; no second approval machine.** `buying.calculations.submit` starts the workflow named in the setting `buying.approvalWorkflow` with `startRun(db, tx, …)`, in the same change that marks the row `waiting` and stores the run's id. The module's layer brings one: button trigger on the case and **one** `approval` step for the role `buying_approver`, nothing after it; the module itself tells the buyer the result, so that no later step can fail and spoil an approval. A company may use its own workflow with conditions or several approvals. A start that is skipped is refused as `approval_not_started` with the engine's reason (`limit`, `read_only`, `disabled`, `feature_off`); `no_approval_workflow` only when none is named.
Reading the result: the row becomes `refused` at the first refusal; `approved` only when the run is `done`, has at least one approval, all of them `approved`, and at least one "approve" came from somebody who is **neither the submitter, nor the author of the calculation, nor the person responsible for the case** (setting `allowSelfApproval`, off). A run without an approval step, or one that failed or was cancelled, gives `failed`: never approved; it can be submitted again. The result is read by a job on `approval.decide`, by the hourly sweep, and again by `offer` and `agree` themselves, so a lost event delays nothing. It is copied to the row, because old runs are deleted.
*Rejected:* a flag on the case set by an `updateRecord` step: any workflow could set it.

**D9. The gate sits where the company binds itself, and what it covered cannot move afterwards.** `offer` and `agree` call one function, `assertCovered(c, case, price)`, under a lock on the case. It demands: a current calculation; the same subject; not older than 30 days (setting); `price` not above the calculated one; state `not_needed` or `approved`. It also compares the money that leaves with `amountLimit` itself, so a case without a calculation (setting `calculationRequired` off) passes only up to that amount. A case of kind `consignment` has no price: `agree` takes none, and the gate asks for no calculation.
**The subject hash** covers every frozen column of 3.1 but the asked price: kind, class, keys, first use, usage, identifier, seller, tax facts, currency, entity, branch, loan. These columns can be changed only in `open` and `offered`; the database refuses it later. A new calculation replaces the current one and withdraws a waiting approval. Lowering the price needs nothing. So a change of the price, the usage reading, the seller or the costs after the approval always lands on `calculation_outdated`, `price_above_calculation` or `approval_needed`, and after the agreement it is not possible at all.
Residual, stated: a person with the right to create units can still create one without a case. That right is in part 48's roles `unit_manager` and `unit_stock`, not in ours; intake (D10) creates the unit for buyers.

**D10. A unit is bought once, from the signature, and comes in once.** These can be two days: a customer's old unit is often handed over weeks after signing. `takeIn` is called by the event of a signed agreement or by a person who attaches the signed paper, and says whether the thing is here (`here`; the event says so only when the unit already stands in our house). Here: the case is `taken_in`. Not here: the unit is **ordered**, the case is `ordered`; the unit is ours from that day, but not in stock.
**`terms_hash`** is the hash of: subject hash, agreed price and currency, lender, loan amount, and what the unit pays for. `agree` stores it; `takeIn` and `settlements.prepare` calculate it again and refuse with `terms_differ`. `agree` also refuses `class_missing` where units are used, because a unit needs a class, so that a signature never fails on it.
**All of it is one change**, in this order: the lock of the case, its state and terms; part 48's `lockIdentifiers` with the case's identifier; the unit looked for (table); `lockUnits`; `receiveUnit` when it is here, `orderUnit` when it is not (id fixed before, day of the signature, key `buying:<case>`); the row of the purchase with the `holdingId` they answer; the costs; the inspections of the case hung on the unit (`attachChecklists`, part 50); the state. A stop leaves all of it or nothing. An empty identifier takes no lock.

| Under the lock the identifier belongs to | `takeIn` |
| --- | --- |
| no unit | makes one with the fixed id |
| a unit that is not ours: a customer's, a stored one, one that has left us | takes that unit; a new holding begins, the old one with its costs and its sale stays |
| ours, on its way, and no purchase names its holding (somebody entered it by hand) | takes that unit and that holding; when it is here it *arrives* |
| ours and here, or on its way through another purchase | `already_ours`, with the case when the caller may read it |
| a unit on consignment with us | `on_consignment` |
| a unit the caller may not read | `identifier_taken`, without saying which |

The caller may name the unit (`unitId`, which they must be able to read) when the case has no identifier. Of two cases with one identifier, also at the same moment, only one gets the unit. **The row `already_ours` matters:** part 48 would let anybody's `receiveUnit` *arrive* a unit that is on its way, so we ask first whose purchase it is. Every way of making a unit in part 48, by hand and by import too, takes the same lock. Saving a second case already warns `identifier_in_other_case`.
**It arrives** through `buying.cases.arrived { id, onDate, commandId }` (`receiveUnit` with the same unit, key `buying:<case>:arrival`) or on part 48's own intake screen. Part 48 raises `unit.received { unitId, classKey, orgUnitId, how }` once, with `how` `intake`, `arrival` or `return`; the holding, its costs and a sale made meanwhile stay. The job `buying.intake` listens to it and sets the case `taken_in` when somebody used the other screen; the hourly sweep does the same for `ordered` cases whose unit has come, so a lost event delays nothing. We raise no event of our own for it: whoever needs the case finds it by `rt_buying_case.unit_id`. `intake_source` is unique, so one agreement cannot buy twice. A signature that is refused changes nothing; the case stays `agreed` and the person responsible is told why (`buying.intake_refused`).
**Costs.** The real purchase cost: D24. The **expected** ones are written for every case, with `addUnitCost`, `expected: true` and the `holdingId`: agreed price as `purchase`, preparation as `work`, transport as `transport`, fees as `fee`, other costs as `other`. Part 48 counts *over* as total less all expected, so the price must be among them (13.1). The cost of financing is not booked on the unit; it stays in the calculation.
**Going back.** `undoIntake` is one change too. It refuses with the list of what stands in the way: a posted bill, a recorded line, a unit that is for sale, reserved or sold, a later holding. Else it takes the purchase cost back (D24) and every expected cost with `reverseUnitCost`, withdraws the row of the purchase, ends our holding with `changeUnitHolder` (the unit is here: the seller becomes its holder, `customer`, because it is theirs again and still in our house; it never came: nobody, and the unit is archived) and sets the case `lost`.
**Kind `consignment`:** the holding is `consigned` and names the owner; no purchase row, no facts, no purchase cost, no expected cost from the case. One signature may carry the case and the consignment as two subjects; the case is handled first, then the consignment, each once.

**D11. Wishes.** A wish is an ordinary `json` record: for whom, class, three keys, first use from/to, usage from/to, highest price, country and the first characters of postal codes. Things are compared by a small **profile**: `class_key`, `key_1`, `key_2`, `key_3`, first use, usage. The pack the class comes from says which unit fields fill the three keys (`buying.profile`); without it they are maker, model and variant. Three fixed columns with one index serve every trade. *Rejected:* a free filter per wish over any field: it cannot be indexed, and every trade would need its own.
A job matches a new or changed case with open wishes and the reverse, and writes the pair's ids into `tenant.buying_matches`. The person of the wish is told once per pair, and only if that person may read the case; counts of open pairs are made of readable ones.

**D12. Value from the company's own sales.** Exactly this method, `v1`, in the pure package:
1. *Examples*: periods of sale of units of the same class that ended `sold` in the last 365 days (a unit sold twice gives two), matching all three keys; if fewer than the minimum (5), two keys; then one. Never the class alone. At most the 400 newest.
2. *Curve*: with at least 12 examples of at least 3 ages, the change of ln(price) per year of age is the median of the slopes of all pairs (Theil-Sen: one odd sale cannot bend it), held between −0.50 and +0.20; then the same for usage, measured in multiples of the median usage, held between −1.00 and 0. With fewer: no curve, and only examples within 2 years and 25 % usage count (warning `no_curve`).
3. Each price is moved to the subject's age and usage. Prices further than 3 × 1.4826 × MAD from the median (in ln) are left out as `outlier`.
4. *Value* = weighted median, weight 0.5^(days since the sale / 180); *range* = the weighted 20 % and 80 % points.
5. *Confidence*: `high` 20 examples, three keys, spread ≤ 20 %, newest ≤ 90 days; `medium` 8, spread ≤ 35 %, newest ≤ 180 days; `low` otherwise. Under the minimum: **no number**, warning `too_few_examples`, a typed value with a reason is needed.
Left out, each with its reason in the answer: sales between the company's own entities (`internal`), sales that fell through (`undone`), no price, no rate for a foreign currency, left out by a person with a reason (who did it is kept, D7), outliers.
*Rejected:* an AI estimate or a trained model: it can neither be reproduced nor explained, and one company has too few sales to train on.

**D13. No price is copied, and nobody sees a figure made of sales they may not see.** `tenant.buying_examples` holds, per unit and period on sale, only profile, dates and place: enough to choose candidates fast among a million units. The candidates' ids are then re-checked with the caller's own store, and their prices read with part 48's `unitSales` and the caller's rights. **A price that is absent is hidden, one that is `null` does not exist.** Absent, or a candidate that `unitSales` does not give at all, counts as a sale this person may not see: `price_hidden`. `null` leaves the sale out as `no_price`. Neither is ever taken as zero. A filter on a field that is hidden from the caller is refused (`field_hidden`), because the size of the set would answer it.
A saved value is a derived price: without a curve it is the price of one single sale. So valuations are **not** a record type but a table of the module; no list, export, report, search, workflow, audit row or assistant answer can carry the numbers. They leave only through `readValuation`, which re-checks the ids of the sales used with the **reader's** store and price rights. There are two answers:

| The reader | gets |
| --- | --- |
| may see every sale used, with its price | everything |
| may not see one of them, or no sale prices at all | `price_hidden`: no value, range, confidence, curve or list |

No rounding and no number of hidden sales that would be "enough": tried in the check, a rounded value still gave away the price of one sale. A typed valuation uses no sales; its value is shown to whoever may read the case or unit and holds `buying_margin`.
**The same rule holds for everything made of a valuation:** `values.get`, `outlook.prices`, `forecasts.accuracy`, `marketValueOf`, and the reasons for an approval (D7). Each of them calls `readValuation`; a repository test finds no other reader of the table.
**A value taken into a calculation.** The request says only "from the valuation"; the server fills in the value, and only for somebody who sees the valuation in full (else `price_hidden`). It is then the company's expected price, stored as `expected_price` and shown like the margin to whoever holds `buying_margin`, without range or sales. That is the one residual, and it is meant: an approver cannot decide without the expected price. The reviewer looks at it.
**No figure ever comes from another tenant**, not as a sum, an average or a "platform value": every read goes through `getTenantDb(tenantId)`, no platform table of this part exists besides the stop of 4.6, and a test reads the source folder for any other access.

**D14. Demand and outlook are arithmetic on dates.** Days of supply for a chosen period = units of the set on sale at the end of the last day × days of the period ÷ units sold in the period (default 45 days). Only the periods of sale count, not whether the unit has arrived, so the same period gives the same number next year; the answer lists the ids. The one thing that changes a past figure is a sale that fell through: its period then counts as ended without a sale. No sale in the period: no number, `no_sales`. Expected days until sold: the median by Kaplan-Meier, in which units still on sale count as "not yet"; a mean over sold ones only would look too good. Prices ahead: value × e^(slope × time and usage). When a unit is sold, each earlier valuation of it gets only the error of its forecast for that day, the distance in days and the id of the period, never the price; when that sale falls through, the next one replaces it. `buying.forecasts.accuracy` counts only valuations that `readValuation` gives the caller in full, of units whose sale price the caller may read and whose sale stands, and shows the median error and the share within 10 %, by horizon. A group needs at least 5 different **units**, not valuations: from five valuations of one unit its price could be worked out. A smaller group shows only the number of its units.

**D15. Bought market data** comes through `MarketDataSource` (`adapters/market-data.ts`), with a stand-in. A question holds the profile, a period and the first characters of a postal code; never identifier, seller or company. Such examples are marked `market`, count half, never raise the confidence above `medium` when fewer than 5 own sales exist, and are kept only as long as the supplier's terms allow (`keepHours`). A fetch costs money: a procedure of its own with a quota, never a side effect of reading. The answer is stored per tenant; a contract of the platform does not make data flow between tenants.

**D16. One rule for splitting an amount** (`splitAmount`): each part gets the whole minor units of its exact share; the missing units go one by one to the largest remainders, earlier position first. The amount in base currency is split by itself with the same weights, not converted part by part: converting would miss the bill (13.6). A credit note can have a plan of its own (one returned unit gets all of it); without one it is split by the cumulative rule: share of everything credited so far minus what was already given back, so a full credit brings every unit to exactly zero. Accepted: between two part credits a unit's share can move by one minor unit the other way (13.6).

**D17. The value of a part payment is a payment, not a discount.** The sale invoice shows the full price and the full tax. *Verified:* T15I has no way today to use a non-cash amount: `invoicing_payments` needs a posted invoice and has the methods bank, card, cash, other; `EInvoice` has no prepaid amount; a negative line would lower the tax. *Choice:* the unit is bought with an ordinary supplier bill (T17I) and **set off** by two payments of method `other`, one on the sale invoice, one on the bill, written in one change. Both use the account role `other_payment` (Sweden 1680, United States 1060), so the ledger nets to zero without a new rule. *Rejected:* a negative invoice line; a new method and account role; a journal entry of our own (a second path).
**The pair cannot be torn apart.** Both rows carry `origin { kind: 'settlement_line', id: <line> }`: the columns are TFIN13's on the invoice's payment (`5335`) and T17I's on the bill's (`1711`); this part has no migration for them. The kind is registered once, with `definePaymentOrigin({ kind: 'settlement_line', onCredit: 'refuse' })`, and holds on both sides. A payment with an origin can be voided only by the function that wrote it: `voidPayment` and `voidSupplierPayment` answer `linked_payment` to everybody else, and a credit of either document that would bring it under its linked payments is refused with the same code. The person is sent to `reverseLine`.
**The same party on both sides** is proven like this. The bill side: the bill is the settlement's own, made by `prepare` for the settlement's party. The sale side: a company must be the invoice's `customer`. A private person is not linked there, so the proof is part 52's sale record: `saleOf(saleId)` names the customer (the contact) and the invoice, and the contact must be the settlement's person. When the sale record names somebody else, it is `other_party`, and no confirmation can overrule that. Our own commission invoice of a consignment (`owner_name`, D21) is no sale of part 52: it is proven by the settlement that made it for this owner (`settlement`). Without a sale record any other set-off for a private person needs a confirmation at `approve`: the screen shows the buyer's name on the invoice and the seller's name side by side, and who confirmed is stored on the line. A company that wants no such case switches it off (`setOffByConfirmation`).
Setting off also needs the same entity and currency and two posted documents. Where the country pack has no rule `buying.partPayment` it is refused (`country_rule_missing`): some US states tax only the difference, and we have not verified them; design 53, D16, says the same. Purchase, intake and paying a **business** seller on its bill work there all the same.
**Undoing it in a locked month.** A payment whose month is locked cannot be voided; a counter-payment undoes it instead (design 53, 4.0). `reverseLine` asks both sides first: `undoDayOf` for the invoice, `undoDayOfSupplier` for the bill. Both months open: both halves are voided. **One of them locked: both are undone with `way: 'counter'` and the same `on`** (`reverseLinkedPayment`, `reverseLinkedSupplierPayment`), the day the person chose, else today; if that is locked, the first open day after it. Both answers must name the same `day`, else nothing is written (`undo_day_differs`). So the account `other_payment` is 0 on every day, and the locked month stays as it was reported.
All these functions come from TFIN13 and T17I; this part only calls them.

**D18. A loan.** Value V, loan L on the day it is paid. Lines on the **seller's bill**: `to_lender` min(V, L), `set_off`, `to_seller`; they add up to V exactly. If L > V, the difference D = L − V is owed to us: a second bill from the lender over D, with **a line of its own, `to_lender` D, on the lender's bill**, and an invoice to the seller over D (for a person `customerId: null` and `buyer`; the settlement keeps the contact). Its line is tied to the unit with TFIN5's `setLineUnit(c, { invoiceLineId, unitId, role: 'other' })`, once TFIN5 is there, so that nobody takes it for the sale of the unit. So every amount that leaves has a line with a payee, an approval and a way back. Both documents use the item "Loan settlement", whose expense and revenue account are the same balance account; it nets to zero, the receivable D stays (13.3). The items are named by the settings `settlementItem` and `purchaseItem`; `prepare` refuses `item_missing`, and `item_accounts` when the two accounts of the settlement item differ or are no balance accounts. The tax codes are D19's.
If the lender's figure on the payment day differs, finance enters it with its paper (`buying.settlements.setLoan`) before `approve`. The seller's bill does not change, because V does not. Drafts of the other two are removed and made again (the invoice with `removeDraftInChange(c, { id, by: 'settlement' })` and a new fixed id); posted ones must be credited first (`difference_posted`). The statement shows both figures.

**D19. Self-made purchase receipt, and two tax codes.** A private seller sends no invoice. `settlements.prepare` makes the draft bill (D2) and prints the receipt with the person's name and address for the signature; the signed copy is the bill's `scan`. The supplier's number is the case number, for a second settlement of the same case with `-2`, `-3`. A company that demands an order for every bill (`require_order`) gets `order_required` from `prepare`, before anything is written, with the way out: that setting, or an order. The Swedish pack gets two codes of category O with texts of their own, each with its source: `PNOTAX` for purchases ("Purchase without tax"; today's exempt code is that of health care and education) and `NOSUPPLY` for invoices ("Not a supply: settlement of a loan"; today's sales code `O` prints "Supply outside Sweden"). Neither may reach a box of the tax report; a test proves it. **`NOSUPPLY` stands after `O` in the pack:** `findTaxCode` takes the first sales code of a category in pack order, and services sold outside the EU must go on getting `O`; a second test proves that. What a receipt must contain is pack data (`buying.ownReceipt`); without it the function is off for that country, the United States included. A business seller sends an invoice; then its own number is used, or a bill that already exists is linked.

**D20. Bank details never change in place.** A **payee** is a row with account, holder and, where needed, the kind and number of an identity paper. Only finance and admins read it; others see the last four characters. A trigger refuses any change of account, holder and party: a new account is a new payee that replaces the old one. A payee is `new` until a **second person** confirms it and says how (in person, called back on a number known before, in the signed agreement). **A line pays only a verified payee of the right party**: the settlement's party for `to_seller`, the lender for `to_lender` (`payee_of_other_party`). The line is tied to the fingerprint of the account at the approval, a hash with a random salt of the row; a replaced payee sends the line back to planned and tells finance and the person responsible; a line that is already with a payout sender goes back only by the sender's answer (`payee_changed`), because the money may be on its way. This stops the common fraud of a mail with "our new account".
**Erasing.** The one change the trigger allows is to empty: account, holder, identity and salt, when the payee is `replaced` or `blocked` and no open line names it. The fields have the tag `personal`, so the platform's erasure finds them. Recorded lines keep a fingerprint nobody can turn back.
Cash is off (`cashPayoutLimit` empty) until the company sets an amount; the rules on cash and identity checks are for the lawyer.

**D21. Consignment never makes the unit ours while it is for sale.** The unit's holding is `consigned` and names the owner; no real purchase cost is written; in stock means `own` and received, so it never counts. In own name `activate` writes the owner's expected return as an *expected* cost of kind `purchase`, so that the unit's expected margin does not show the owner's money as ours; `amend` replaces it and `end` takes it back, with `reverseUnitCost`. Terms: start, days (45), notice (14), renewal (on, 45 days), owner's return as percentage, fixed commission or fixed amount, lowest price, costs charged to the owner. The last day is start + days − 1 in the entity's time zone. **Notice** on day X ends an agreement that renews on X + 14; one that does not renew ends on the earlier of its last day and X + 14. That either side can leave before the term is over is meant. Terms are frozen once active; a change is an amendment with a new signature. Only a draft can be deleted.
**Commission, its minimum, fixed amounts and the owner's costs are amounts including tax**: an owner is told one price, and gets the same return whichever way the unit is sold. The statement shows the tax in them.
**What the company keeps** is the commission after tax. The owner's costs are money laid out and given back: they and the tax in them are left out, so that the floor sees 9,600.00 in 13.5 and not 11,600.00.
**Three ways of selling, each a rule of the country pack or off:**

| Way | For | The sale | The owner's side |
| --- | --- | --- | --- |
| `own_name`, margin | an owner without the right to deduct | our invoice, tax on the margin (TFIN5) | we buy at the moment of the sale, receipt bill without tax |
| `own_name`, full tax | a business that charges tax | our invoice, ordinary tax | the owner's bill with deductible tax |
| `owner_name` | the owner sells, we collect | a document that names the owner as seller | the owner's bill over the **proceeds**, not the return; our invoice for commission and costs, set off against it |

A consignment whose way has no rule cannot be activated (`country_rule_missing`); in particular never "own name with ordinary tax for a private owner", which would cost the company money (13.5). `owner_name` stays off in **every** pack until TBUY4S02 has read what the buyer's document must state and the invoice can state it: today an invoice always names the company as seller. **A return below zero** (commission and costs are more than the price) is no loan difference but the unpaid rest of commission and costs: there is no bill of the owner, and the owner gets an invoice over it **with the tax of the commission**, never `NOSUPPLY`. So the company keeps the same in all three ways (13.5). A loan difference besides it stands on an invoice of its own, because code O shares no invoice with a taxed line.
`activate` also calculates what the company keeps at the asked and at the lowest price; under 0 it refuses (`at_a_loss`), under the floor of the settings it warns.

**D22. The sale and the settlement of a consignment.** The price is checked **before** the sale: `consignmentOf` tells the seller's screen the lowest price, and `consignmentPurchase(ctx, unitId, salePrice)` gives the owner's return and the purchase facts. Design 53, 4.0, posts in two phases. In `check` nothing is written yet, so our extension `consignment` only refuses, and TFIN5's `margin` takes the facts of a unit on consignment from **`consignmentPurchase`**, not from `purchaseFactsOf`. In `apply`, `consignment` runs before `margin` (the fixed `EXTENSION_ORDER`) and writes in the same change: sold, price, commission, return and, in `own_name`, the purchase with its facts and cost. So the invoice can be taxed on the margin at once. **The cost goes to the `consigned` holding**, the one the sale period belongs to, because part 48 counts price and costs of one holding; the holder does not change for it. In 13.5 the unit's page then shows 9,600.00, what we keep. In the owner's name there is no purchase; there TBUY4 registers a reader with part 48's `registerSaleNet` that answers commission and costs without tax as our part of the price, so the page shows the same. The id of the purchase is fixed at activation, so `check` and `apply` see the same facts; a second sale after a full credit uses the same row again. Only a line whose unit has the role `sale` counts.
**A price under the lowest** is refused in `check` (`below_lowest_price`) unless the owner agreed: `buying.consignments.consent { id, price, fileId }` stores the owner's signed paper and the price it allows, and answers what the company keeps at it. It covers prices from that one up.
**Credit notes**, through the same extension, while no document of the settlement is posted: a **full** credit takes the sale back, purchase and cost included, and the consignment is active again; drafts of the settlement are removed (`removeDraftInChange`, `by: 'settlement'`). A **part** credit is a lower price: commission, return, facts and cost are calculated again (the same source replaces its own amount, D24), the return at least as if the lowest price, or the one agreed to, had been paid; drafts of the settlement are removed and `prepare` makes them again. **`consignmentPurchase` answers for a sold consignment too**, at the price that is left: `margin` asks it in `check`, `consignment` writes exactly those facts in `apply`, and `margin` counts with them (design 53, 4.6; numbers in 13.5). Once a document of the settlement is posted, `consignmentPurchase` gives the facts as they stand, and a part credit changes nothing for the owner; the statement shows it as the company's own reduction, and who wants the owner to share it reverses the settlement first. After a full credit then, in `own_name`, the unit stays ours, because we bought it: `changeUnitHolder` makes it `own`, and the purchase with its cost moves to the new holding in the same change.
The settlement is that of D18, when the invoice is paid (setting). The final statement shows, side by side, agreed and actual price, commission, costs, return and the differences.

**D23. A split bill becomes unit costs when it is posted.** Shares are planned on the draft or added later. **Each share names the holding it belongs to**: `allocate` reads part 48's `unitHoldings` and proposes the one of the line's day (the delivery, else the bill's date); a unit we have had more than once needs a person's choice (`holding_needed`), and the choice is stored with the share. The job `buying.bill` on `purchasing.invoice.posted` calculates the shares again from the posted amounts and writes the cost on that holding: kind `purchase` through `setPurchaseCost`, every other kind through `addUnitCost` with the share's id as key and the line's day. A credit goes to the holding of the share it credits. **Taking back:** a share that goes away whole (another split, a full credit, the part credit that brings it to zero) takes back every entry it still has with `reverseUnitCost`, so nothing is left in any currency; a part credit before that is a negative entry. Entries are never edited.
Costs go to the unit in the **base currency of the bill's company, as the bill was booked** (`amount_base`), not in the bill's currency: part 48 would convert again with the rate of its own day, and unit and ledger would differ by the exchange. Only the net cost goes to units (tax that can be deducted is no cost; in the US the supplier's tax is part of the line already). The bill of a settlement cannot be split (`bill_of_settlement`), and a bill with shares cannot be linked to a settlement (`bill_has_shares`); both look under the lock of the bill's row.

**D24. One place decides the purchase cost of a unit.** Part 48 has one function that writes the real purchase cost, `setUnitPurchaseCost`: under the lock of the unit it replaces the one that stands on the holding, so there is never a second. This module is its registered owner: `registerPurchaseOwner({ module: 'buying', isOn })`, where `isOn` says whether one of `buying.cases`, `buying.consignment` and `buying.bill_split` is on for the company (a stop of 4.6 does not change it: the module only pauses). While it is on, people get `purchase_has_owner` on the unit's page; off, they set the cost there by hand.
**Ours is the question which paper the cost comes from.** Every purchase of a unit is one row of `tenant.buying_purchases`, tied to **one holding**, whatever way it came: case, consignment, bill, or by hand. Only `buying/purchases.ts` (TBUY1) calls part 48's function, under a lock on that row and with the key `purchase:<row>:<set>`, through two functions:
- `setPurchaseCost(c, { purchaseId, amount, source, sourceId })`. Sources and their ids: `case`, `consignment`, `bill` (a settlement's or linked bill), `share` (a split with cost kind `purchase`; the id is that of the **bill line**, so it stays the same when the split changes), `person`. A row without a cost takes any source. **The same source and id may replace its own amount**, higher or lower. `case`, `consignment` and `person` may be replaced by `bill` or `share`. Only a **different** bill or share is refused while one is live (`purchase_cost_exists`), and `person` while any other is. The amount and source of before again write nothing. The entry names the bill and its line as its source for `bill` and `share`, which TFIN12 needs; a bill's amount is the booked one (D23).
- `takeBackPurchaseCost(c, { purchaseId, sourceId })` calls it with `amount: null` when this source holds the cost, and does nothing when it does not, so it can run twice. The row is then without a cost and takes any source.

**Who calls them.** `takeIn`: the case, when the entity takes no cost from bills. The job `buying.settlement.bill`: on the posted bill of a settlement it sets, on a posted credit note of it, it takes back (full) or lowers (part). The job `buying.bill`: the same for shares. The extension `consignment`: D22. `undoIntake`: takes the case's own cost back.
**A unit without a row** (it was there before the module, came with the import, or was made by hand). Named in a split with cost kind `purchase`, the job makes the row, with the bill as source, the day of the bill and no facts, so its sale is taxed in the ordinary way; taking the last cost back withdraws that row. Without a bill, `buying.purchases.setCost { unitId, holdingId?, amount | null, on, reason, commandId }` does it with the source `person`; it is the way that `purchase_has_owner` points to. What an import or a person had written before the module was on is replaced, never added to. A unit that belongs to somebody else is refused (`on_consignment`).
**Does the entity take costs from bills?** The setting `buying.purchaseCostFrom` per legal entity, `bill` or `case`; until it is set, `bill` while the feature `purchasing.invoices` is on, else `case`. With `bill` only the expected cost stands until the bill is posted. *Rejected:* a key per way of buying, which let one unit cost twice.

## 3. Data

Every table: primary key starting with `tenant_id`, `tenant_fn.protect`, an entry in `TENANT_TABLES`, a Drizzle definition, a row factory, its line in `client-role.extras.json`. Typed tables (`rt_…`) have the ten system columns and `extra`, two indexes as `docs/contracts/records.md` 1.3, `revoke delete`, `mapAll: true`, and a file of their own per track (`packages/records/src/model/typed-tables/buying-case.ts`, `-settlement.ts`, `-consignment.ts`, `-bill.ts`), so that tracks built at the same time do not meet in one file. "Money" means `bigint` plus `<column>_currency`. *sys*: only the system writes. *frozen*: a user may write it while the case is `open` or `offered`. "Party x" means `x_person_id` and `x_company_id`, exactly one filled.

### 3.1 TBUY1: 4900 to 4919

**`4900_buying_guards.sql`.** Two trigger functions. `tenant_fn.buying_guard(<sys columns>, <frozen columns>, <open states>)`: refuses an insert or update that sets a sys column, or changes a frozen column when `state` is not one of the open states, unless `erp.document_write` is `on` (T15D's switch); the error is `DOCUMENT_SYSTEM_COLUMN`, which T15D's store already turns into `system_column`. `tenant_fn.buying_frozen(<columns>)`: refuses a change of these columns always, system writes included (`BUYING_FROZEN`, mapped to `frozen`).

**`4901_buying_case.sql`, `tenant.rt_buying_case`.** Open states: `open`, `offered`.

| Columns | Kind |
| --- | --- |
| `number` | text, `BUY-{seq:6}` at creation |
| `title`, `note`, `source` (`person`, `website`, `inbox`, `partner`, `import`), `postal_code`, `evidence` (attachments), `contact_permission` (`unknown`, `allowed`, `refused`), `next_contact_on`, `expected_on` (when a bought thing should arrive) | free |
| `kind` (`purchase`, `part_payment`, `consignment`, `own_use`), `identifier`, `class_key`, `key_1`, `key_2`, `key_3`, `first_use` date, `usage_amount` numeric(15,3), `usage_measure`, `country` | frozen |
| party `seller`; `purchase_tax` (`unknown`, `none`, `deductible`, `margin`), `business_reason` (the four of TFIN5), `seller_identified`, `own_tax_number_used`, `imported_by_us`, `sale_tax_code` | frozen |
| `asked_price` money, `currency`, `legal_entity_id`, `branch_id` (org unit) | frozen |
| `state`, `responsible_id`, `origin_branch_id`, `last_contact_at`, `last_contact_by`, `last_contact_channel` | sys |
| `calculation_id`, `offered_price` money, `offered_at`, `offer_valid_until`, `agreed_price` money, `agreed_at`, `agreed_by`, `terms_hash` | sys |
| `decision_reason`, `decision_note`, `decided_at`, `decided_by`, `decided_responsible_id` | sys |
| `unit_id`, `intake_source`, `ordered_at`, `taken_in_at` | sys |

Indexes: `(tenant_id, state, responsible_id)`, `(tenant_id, class_key, state)`, `(tenant_id, decided_at)`, `(tenant_id, unit_id) where unit_id is not null` (also for part 57), `(tenant_id, identifier) where identifier <> ''`, each `where deleted_at is null`; unique `(tenant_id, intake_source) where intake_source is not null`. Prices and `decision_reason` carry the field tag `buying_money`. `class_key` is a choice whose options are the pack's list of classes (`options` in `module.json`, 5). Every column that points at a unit is registered `optional: true`, here and in 4942, because the module also works without units.

**`4902_buying_calculation.sql`, `tenant.rt_buying_calculation`** (`rows: 'system'`): `case_id`, `revision`, `basis` (`resale`, `own_use`), `expected_price`, `expected_source` (`typed`, `valuation`), `valuation_id`, `preparation`, `transport`, `fees`, `other_cost`, `finance_rate_bp`, `finance_days`, `finance_cost`, `tax_kind`, `tax_code`, `tax_rate`, `tax`, `wanted_margin`, `floor_margin`, `limits` (the two amounts of that moment), `price`, `price_base`, `exchange_rate`, `rate_day`, `margin`, `max_price`, `max_price_base`, `reasons`, `warnings`, `changed_defaults` (choice lists), `subject_hash`, `approval_state` (`not_needed`, `needed`, `waiting`, `approved`, `refused`, `failed`, `superseded`), `approval_run_id`, `submitted_by`, `submitted_at`, `approval_by`, `approval_at`. Unique `(tenant_id, case_id, revision)`; index `(tenant_id) where approval_state = 'waiting'`. Trigger `buying_frozen` on every column before `approval_state`. All money, `reasons` and rates: tag `buying_margin`.

**`4903_buying_matches.sql`, `tenant.buying_matches`**: `wish_id`, `case_id`, `state` (`new`, `seen`, `interested`, `dismissed`), `matched_at`, `acted_by`, `acted_at`. Key `(tenant_id, wish_id, case_id)`; index `(tenant_id, case_id, state)`. *Why a table:* the pair must be unique, and the store has no unique rule over two fields. It holds ids only.
**`4904_buying_purchases.sql`, `tenant.buying_purchases`**: one row per **purchase** of a unit, so a unit that was sold and comes back has a second one. `id`, `unit_id`, `holding_id` (part 48's holding of this purchase), `source_type_id`, `source_id` (case, consignment, bill, or the unit itself for a cost set by hand), `acquired_on`, `facts` (jsonb or null, the type `PurchaseFacts` of design 53, 10.1; its `source.id` is the `id` of **this row**, because one bill can bring many units; `source.typeId` is `source_type_id`), `cost_amount`, `cost_currency`, `cost_source`, `cost_source_id`, `cost_set`, `version`, `withdrawn_at`. Key `(tenant_id, id)`; unique `(tenant_id, unit_id, source_type_id, source_id)` and `(tenant_id, holding_id)`, both `where withdrawn_at is null`; index `(tenant_id, unit_id, acquired_on desc)`; restore kind `guard`. The cost columns say what this module wrote last and from which source; the cost itself is part 48's entry. `purchaseFactsOf` gives the newest row that is not withdrawn. *Why a table:* the tax authority may ask for the facts as they were at the purchase, and one row is what D24 locks. They are cost: no procedure gives them out.
From the case: `purchase_tax` `none` → `none`, `margin` → `margin_scheme`, `deductible` → `normal`; `unknown` or a seller who is not identified → no facts, warning `margin_tax_not_possible`, ordinary tax at the sale.
The wish is the `json` type `buying_wish`; no table.

### 3.2 TBUY2: 4920 to 4939

**`4920_buying_valuations.sql`, `tenant.buying_valuations`** (a module table, not a record type, D13): `id`, `case_id`, `unit_id`, profile columns, `valued_on`, `source` (`own`, `own_and_market`, `typed`), `value`, `low`, `high`, `currency`, `confidence`, `key_level`, `age_slope`, `usage_slope`, `usage_base` (numeric(18,12)), `expected_days`, `method`, `warnings`, `reason`, `sales` (jsonb: at most 400 `{ source, type_id, record_id, period_id, used, left_out, left_out_by }`, no figure), `error_bp`, `horizon_days`, `error_period_id`, `created_by`, `created_at`. `buying_frozen` on all but the three columns of the error. Indexes `(tenant_id, unit_id, valued_on desc)`, `(tenant_id, case_id, valued_on desc)`. Its audit rows name the valuation and hold no figure.
**`4921_buying_examples.sql`.** `tenant.buying_examples`: `type_id`, `record_id`, `period_id` (the id of part 48's sale period), `class_key`, `key_1` to `key_3` (trimmed, lower case), `first_use`, `usage_amount`, `usage_measure`, `country`, `postal_code`, `on_sale_from`, `on_sale_to`, `ended` (`sold`, `withdrawn`, `undone`: sold, but the sale fell through), `internal` boolean, `excluded_reason`, `excluded_by`, `excluded_at`, `record_version`. Key `(tenant_id, type_id, record_id, period_id)`; index `(tenant_id, class_key, key_1, key_2, key_3, on_sale_to desc)`. No price. *Why a table:* an indexed search over profile and period, and a demand figure for past dates, which the current record cannot give.
**`4922_buying_market.sql`.** `tenant.buying_market_answers`: `id`, `supplier`, `query_hash`, `query`, `examples` (jsonb, at most 200), `fetched_at`, `fetched_by`, `expires_at`; unique `(tenant_id, supplier, query_hash)`; `keep`. `tenant.buying_examples_fill`: one row per tenant with the cursor of the first fill.

### 3.3 TBUY3: 4940 to 4959

**`4940_buying_payee.sql`, `rt_buying_payee`** (system rows): party `payee`, `kind` (`iban`, `account`, `phone`), `account`, `bic`, `holder`, `salt`, `fingerprint`, `identity_kind`, `identity_number`, `replaces_id`, `typed_by`, `state` (`new`, `verified`, `replaced`, `blocked`), `verified_by`, `verified_at`, `verified_how`. All before `state` frozen but for the emptying of D20. Tags `bank` (fingerprint too), `identity`, `personal`. Indexes on both party columns.
**`4941_buying_settlement.sql`.** `rt_buying_settlement` (system rows): `case_id`, `consignment_id`, `kind`, party `seller`, `legal_entity_id`, `value`, `loan_agreed`, `loan_actual`, `loan_actual_on`, `loan_actual_file`, `lender_id`, `shortfall`, `receipt_number`, `state` (`draft`, `documents`, `approved`, `partly`, `done`, `reversed`), `bill_id`, `lender_bill_id`, `difference_invoice_id`, `sale_invoice_id`, `commission_invoice_id`, `lines_hash`, `approved_by`, `approved_at`. Unique `(tenant_id, case_id) where state <> 'reversed'`, the same for `consignment_id`. `rt_buying_settlement_line` (system rows): `settlement_id`, `position`, `on_bill` (`seller`, `lender`), `kind` (`to_seller`, `to_lender`, `set_off`), `payee_id`, `payee_fingerprint`, `method`, `amount`, `due_on`, `reference`, `state` (`planned`, `waiting`, `sending`, `unknown`, `recorded`, `reversed`), `attempt`, `payout_issue`, `sale_document_id`, `sale_payment_id`, `purchase_payment_id`, `same_party_by` (`company`, `sale`, `settlement`, or the person who confirmed), `recorded_by`, `recorded_on`, `reversed_on`, `reversed_way` (`void`, `counter`); checks: `amount > 0`; a recorded set-off has both payment ids. At most 10 lines that are not reversed.
**`4942_buying_case_part_payment.sql`**: columns added to `rt_buying_case`, registered `optional`, all frozen: `sale_unit_id`, `sale_type_id`, `sale_id` (what the unit pays for; plain ids, resolved through a function of part 52), `loan_lender_id`, `loan_reference`, `loan_amount` money, `loan_as_of`, `loan_valid_until`.
No table here holds the origin of a payment: those columns are TFIN13's (`5335`) and T17I's (`1711`).

### 3.4 TBUY4: 4960 to 4969

**`4960_buying_consignment.sql`, `rt_buying_consignment`.** Terms (typed by users while `draft`, frozen after): `case_id`, `unit_id`, party `owner`, `legal_entity_id`, `branch_id`, `way` (`own_margin`, `own_full_tax`, `owner_name`), `starts_on`, `term_days`, `renewal_days`, `auto_renew`, `notice_days`, `return_kind` (`percent`, `fixed_commission`, `fixed_return`), `commission_percent` numeric(7,4), `commission_min`, `commission_fixed`, `agreed_return`, `asked_price`, `lowest_price`, `owner_costs`, `terms_files`, `note`. sys: `state` (`draft`, `active`, `notice`, `ended`, `sold`, `settled`, `cancelled`), `ends_on`, `renewals`, `notice_on`, `notice_by`, `purchase_id` (D22), `sold_on`, `sale_document_id`, `proceeds`, `commission`, `commission_tax`, `expected_return`, `actual_return`, `consent_price`, `consent_file`, `consent_by`, `consent_at`, `settlement_id`. Index `(tenant_id, ends_on) where state in ('active','notice')`. One live consignment per unit: unique `(tenant_id, unit_id) where state in ('active','notice','sold')`.

### 3.5 TBUY5: 4970 to 4979, and TBUY6: 4980 to 4989

**`4970_buying_bill_share.sql`, `rt_buying_bill_share`** (system rows): `document_id`, `line_id`, `unit_id`, `holding_id` (D23), `credits_share_id` (on a credit note: the share it lowers), `cost_kind`, `rule` (`equal`, `weight`, `amount`, `cost`), `weight`, `position`, `set_no`, `amount`, `amount_base`, `state` (`planned`, `applied`, `replaced`, `cleared`). Unique `(tenant_id, line_id, holding_id, set_no)`; indexes `(tenant_id, unit_id)` and `(tenant_id, document_id) where state = 'planned'`.
**`platform/4980_module_stops.sql`**: 4.6.

**Restore kinds:** case, calculation, matches, valuations, examples, consignment and bill share `restore`; purchases `guard`; payee, settlement, settlement line and market answers `keep` (a payment that was made is never rewound; the restore then lists settlements whose case is older); the fill row `restore`, because its cursor belongs to the examples restored with it.
**Existing tenants:** nothing changes; no online step. Units that exist when the key goes on are filled into `buying_examples` by a job in slices.

## 4. Server, API, client

### 4.1 The pure package `@erp/buying` (`packages/buying`)

No I/O, no clock, whole-number arithmetic for money, form of `packages/stock`. `calculateBid`, `approvalReasons`, `subjectHashInput`, `termsHashInput` (TBUY1); `estimateValue`, `priceOn`, `daysOfSupply`, `medianDaysToSell`, `forecastError` (TBUY2); `settle`, `checkLines` (TBUY3); `lastDay`, `endAfterNotice`, `consignmentResult` (TBUY4); `splitAmount`, `creditShares` (TBUY5). Money is `{ amount, currency }` in minor units, as in `@erp/units`. Results are `{ ok: true, … } | { ok: false, issue }`.
TBUY1S01 also creates `packages/tax/src/margin.ts` with `PurchaseFacts`, its schema and `marginTax`, word for word as design 53, 10.1; TFIN5 adds `marginEligibility` to it.

### 4.2 Procedures (contract group `buying`, one file per track)

*Right* names the named action, **always on a type of this module** (`split` on the bill share, `purchase_cost` and `value` on the case), because a module's layer cannot add an action to another layer's type; always with read of the record. *Class* is what the assistant may do (`docs/design/part-46.md` D4).

| Procedure | Feature | Right | Input → output | Class |
| --- | --- | --- | --- | --- |
| `buying.cases.take` | `buying.cases` | `work` | `{ id, commandId }` → row; `already_taken` names the person | write |
| `buying.cases.handOver` | same | `work` | `{ id, expectedVersion, userId?, branchId?, reason }` → row | always |
| `buying.cases.contacted` | same | `work` | `{ id, channel, at?, nextContactOn?, commandId }` → row | write |
| `buying.calculations.preview` | same | `calculate`, and `max_price` visible | `{ caseId?, input }` → calculation; reasons as D7 allows for the caller | read |
| `buying.calculations.save` | same | `calculate` | `{ caseId, input, price, commandId }` → `{ id, needsApproval }` and what the caller may see | write |
| `buying.calculations.submit` | same | `calculate` | `{ id, commandId }` → `{ runId }` | always |
| `buying.cases.offer` | same | `agree` | `{ id, price, validUntil, commandId }` → row | always |
| `buying.cases.agree` | same | `agree` | `{ id, price?, commandId }` (no price for kind `consignment`, required for every other) → row, `termsHash` | always |
| `buying.cases.decide` | same | `agree` | `{ id, decision: 'declined' \| 'lost', reason, note?, commandId }` → row | always |
| `buying.cases.reopen` | same | `agree` | `{ id, reason }` → row | always |
| `buying.cases.takeIn` | same | `intake` | `{ id, signedOn, fileId, here, unitId?, commandId }` → row, `ordered` or `taken_in` (D10) | always |
| `buying.cases.arrived` | same | `intake` | `{ id, onDate, commandId }` → row | always |
| `buying.cases.undoIntake` | same | `intake` | `{ id, reason, commandId }` → row, or what stands in the way (D10) | always |
| `buying.purchases.of` | same | read of the unit, costs visible | `{ unitId }` → its purchases, newest first: case, consignment or bill when readable, day, source of the cost | read |
| `buying.purchases.setCost` | same | `purchase_cost`, with update of the unit and costs writable | D24 | always |
| `buying.matches.list`, `.mark` | same | read; `work` | `{ caseId } \| { wishId }`; `{ wishId, caseId, state }` | read; write |
| `buying.comparables.list` | `buying.valuation` | read of the units and their prices | `{ subject, filter, sources, limit ≤ 200 }` → `{ size, rows, range, daysOnMarket, curve, leftOut, links, truncated }` | read |
| `buying.values.estimate` | same | same | `{ caseId \| unitId \| subject }` → value with range, confidence, freshness, warnings | read |
| `buying.values.get`, `.save` | same | read; `value`, with read of the case or unit | `{ id }` → what D13 allows; the same as estimate plus `typed?: { value, reason }`, `commandId` → `{ id }` | read; write |
| `buying.examples.exclude` | same | `value` | `{ unitId, periodId, reason \| null }` | write |
| `buying.demand.measure` | same | read units | `{ filter, from, to }` → `{ onSale, sold, days, daysOfSupply, grade, expectedDays, ids, truncated }` | read |
| `buying.outlook.prices` | same | the valuation in full (D13) | `{ valuationId, horizons, usagePerYear }` → points | read |
| `buying.forecasts.accuracy` | same | each valuation in full (D13) | `{ from, to, groupBy }` → median error, share within 10 %, number of units | read |
| `buying.market.fetch` | `buying.market_data` | `value`; `effect: 'spend'`, quota | `{ filter, commandId }` → `{ examples, fetchedAt }` | always |
| `buying.payees.list`, `.add`, `.verify`, `.block` | `buying.settlements` | `payee_read`, `work`, `payee_verify`, `payee_verify` | masked unless `payee_read` | never |
| `buying.partPayment.terms` | `buying.part_payment` | read | `{ caseId }` → value, loan, what it pays, shortfall, `termsHash` | read |
| `buying.settlements.prepare`, `.setLoan`, `.setLines`, `.approve`, `.record`, `.send`, `.reverseLine`, `.get` | `buying.settlements` | `settle`; `.record`, `.send` and `.reverseLine` also `pay` on the documents | 4.4 | always; `.get` read |
| `buying.consignments.preview`, `.activate`, `.consent`, `.amend`, `.giveNotice`, `.renew`, `.end`, `.settle`, `.statement` | `buying.consignment` | `agree`; `.settle` `settle` | TBUY4 | always; `.preview`, `.statement` read |
| `buying.bills.preview`, `.get` | `buying.bill_split` | read bill and costs | `{ documentId, plan }` → shares, `difference` | read |
| `buying.bills.allocate`, `.createUnits` | same | `split`, with read of the bill; also `intake` | TBUY5 | always |

Creating and changing the free fields of a case, a wish and a draft consignment uses `records.*` as for every record. Refused and lost cases by reason, class, person or branch, against the period before, are a report page of our layer (`report.table`, `report.compare`); no procedure. Refusals are `VALIDATION` with codes from the catalog.

**Feature keys**, off and in no plan: `buying.cases`, `buying.valuation`, `buying.market_data`, `buying.part_payment`, `buying.settlements`, `buying.consignment`, `buying.bill_split`.

**Settings** (module `buying`, one file per track in `buying/settings/`): `assumptions`, `amountLimit`, `typedPriceLimit` (all empty); `calculationRequired` on; `valueRequired` on once `buying.valuation` is on; `approvalWorkflow`; `allowSelfApproval` off; `calculationDays` 30; `overValuePercent` 5; `underCostPercent` 20; `minimumExamples` 5; `valueWindowDays` 365; `demandDays` 45; `fastDays` 30; `slowDays` 60; `privateSupplier`, `purchaseItem`, `settlementItem`, `commissionItem`; `purchaseCostFrom` (D24); `payBeforeArrival` off (4.4); `secondPersonForPayee` on; `setOffByConfirmation` on; `cashPayoutLimit` empty; `consignment.termDays` 45, `.noticeDays` 14, `.autoRenew` on, `.renewalDays` 45, `.remindDays` 7, `.settleWhenPaid` on. The 45 days of term and of the demand figure come from the owner's documents; the other numbers are ours and editable. The pack gives no starting value for any of them.

### 4.3 Files, jobs, events

`packages/server/src/buying/`: `context.ts` (types by table and key), `party.ts`, `cases.ts`, `calculations.ts`, `approval.ts`, `cover.ts` (`assertCovered`), `intake.ts`, `purchases.ts`, `matching.ts`, `examples.ts`, `values.ts`, `demand.ts`, `payees.ts`, `settlements.ts`, `consignments.ts`, `bills.ts`, `sweep.ts`, `settings/`, `locales/en.json`, and `ports/` with one file per neighbour: `unit.ts` (part 48: units, costs and sale periods; its stand-in is `createPretendedUnits` of `@erp/units/testing`), `pack.ts` (`packSection(ctx, 'buying', { classKey })`; until TIP4 is in main the section's neutral value), `margin-tax.ts` (TFIN5), `agreement.ts` and `sale.ts` (part 52), `checklists.ts` (part 50), `invoicing.ts` (T15I, TFIN13), `purchasing.ts` (T17I), `payout.ts` (TFIN14), `margin.ts` (TFIN5: `marginSold`, `setLineUnit`). Each port is an interface, the real binding and a stand-in for tests. The layer lies in `templates/modules/buying/`, the pack's section and the words in `packages/industry-packs/src/{sections,words}/buying.ts` (10).

| Job | Starts on | Does | Track |
| --- | --- | --- | --- |
| `buying.follow` | `record.*`, `unit.sale.changed` | Leaves at once unless the type is case, wish or unit; matches wishes, keeps `buying_examples` right. One job for all of it, so a saved record costs one queue entry | TBUY1, TBUY2 |
| `buying.approval` | `approval.decide` | D8 | TBUY1 |
| `buying.intake` | `unit.received` | leaves unless a case in `ordered` waits for this unit; sets it `taken_in` (D10) | TBUY1 |
| `buying.sweep` | every 3,600 s, **the only schedule** | Runs the registered parts (`defineSweepPart`), each one look at a partial index: waiting approvals, `ordered` cases whose unit has come, consignments that end, planned shares of posted bills, expired market answers. It looks at dates and states, so a missed run is caught up | TBUY1; each track adds its part |
| `buying.agreement` | `agreement.signed`, `agreement.cancelled` | D10, D21 | TBUY3, TBUY4 |
| `buying.examples.fill` | the key goes on (seen by the sweep) | slices of 1,000 units | TBUY2 |
| `buying.sold` | `unit.sale.changed` | error of the valuations | TBUY2 |
| `buying.settlement.bill` | `purchasing.invoice.posted` | leaves unless the bill, or the bill a credit note credits, belongs to a settlement; `setPurchaseCost` or `takeBackPurchaseCost` (D24) | TBUY3 |
| `buying.bill` | `purchasing.invoice.posted` | leaves unless the bill has shares; D23 | TBUY5 |

Events: `buying.case.offered`, `.agreed`, `.decided` `{ caseId }`; `buying.settlement.done` `{ settlementId, caseId }`; `buying.consignment.activated`, `.ended`, `.sold`, `.settled` `{ consignmentId, unitId }`; `buying.payee.changed` `{ partyTypeId, partyId }`. The intake raises only part 48's `unit.received`. Jobs read units with `unitsJobCtx`; nothing of that is ever an answer to a person.
Notices (`defineNotificationKind`): `buying.match`, `buying.handed_over`, `buying.approval_result`, `buying.intake_refused`, `buying.payee_changed`, `buying.consignment_ending`, `buying.bill_needs_review`.

### 4.4 The settlement, step by step

1. `prepare`, only for a case in `ordered` or `taken_in` or a consignment in `sold`: checks `terms_hash`, under the lock of the case writes the settlement with **ids fixed in advance** for the bill, the lender's bill and the difference invoice; then creates each missing draft with the caller's rights: bills through the store, invoices with T15Q's `createDraftInChange`, whose `id` is the fixed one. Run again, it creates only what is missing.
2. Finance posts these drafts in the ordinary way (`purchasing.invoices.post`, `invoicing.documents.post`). `setLoan { id, amount, on, fileId, commandId }`, before `approve` only, stores the lender's figure of the payment day with its paper and writes the drafts of the difference again (D18).
3. `setLines`: at most 10 lines; those on the seller's bill add up to the value, those on the lender's bill to the shortfall (`lines_do_not_add_up` with the difference); every payee is of the right party.
4. `approve` refuses `not_arrived` while the case is `ordered`, so that nothing is paid or set off for a thing that is not here (setting `payBeforeArrival`, off). It checks again: bills posted, entity, currency and totals as prepared (`bill_differs`), same party (D17), payees verified, and fixes `lines_hash`.
5. `record { lineId, paidOn, commandId }`: locks in the order settlement, sale invoice, bill; writes the payment, or both payments of a set-off, with their origin, and the line in **one change**. A line is recorded once: its state is checked under the lock.
6. **Or `send`**, when a payout sender is registered (TFIN14): the line goes to `sending`, or to `waiting` with the reason when the sender holds it (more than half of the daily sum in one payout, or the daily sum is used up). In both states nobody records or reverses it by hand; a waiting payout is ended with `invoicePayments.payouts.refuse`. A refusal of `send` itself leaves the line `planned`: `payout_reporting_rule` (the entity's country pack has the report `vendor_1099`); the line is then paid by bank transfer and recorded by hand. The provider only carries the money out. **The supplier payment is always written by this part**, in `payoutResult(c, { lineId, attempt, state: 'paid' | 'failed' | 'unknown', paidOn, reference, issue? })`, which the sender calls in its own change: `paid` records the line (supplier payment with method `card`, below), `failed` sets it back to `planned` and keeps the reason in `payout_issue` (`not_sent`: a person refused it while it waited; `payee_changed`; or the provider's), `unknown` blocks sending, recording and reversing until the provider's answer is read.
7. `reverseLine { lineId, reason, on? }` undoes the payment, or both payments of a set-off, in one change, also in a locked month (D17); the screen shows way and day before the yes. The line stays as `reversed` with both, and `setLines` may add a new one. A single payment to seller or lender follows the same rule on the bill's side alone.
A cancelled agreement: `undoIntake` refuses with the list of what stands in the way until finance has reversed the lines and credited the bills; then it runs as D10 says.

### 4.5 Client, and what others show

New blocks (section "Screens") in `packages/blocks/src/blocks/buying-*`, data through the hook member `buying` of `@erp/blocks`. Print templates (data): `buying_receipt`, `buying_statement`, `buying_consignment_statement`.

### 4.6 A stop for a module, for all tenants (TBUY6)

A feature can be switched off for one tenant (30 s) but not for all at once. Parts 49, 53, 55 and 57 need that; TBUY6 builds it once, with the names and behaviour of design 55, D27.
- **Data.** `platform.module_stops` (`key text primary key`, `reason`, `set_by`, `set_at`); `platform_api.module_stopped(key text) returns boolean`, execute for `erp_client` and `erp_admin`; `platform_api.module_stop_set(key text, stopped boolean, reason text, actor uuid)`, execute for `erp_admin` only.
- **Reading.** `moduleStopped(key)` in `packages/db/src/module-stops.ts`, so that the server and `@erp/jobs` can use it: kept 5 s per process; unreadable: the last known value for 5 minutes, then stopped. In force within 10 s, without a deployment.
- **What a key stops.** `defineModuleStop({ key, title, features, reading })` in the module's code. `reading: 'goes_on'` (the default): changing procedures and jobs stop, reading goes on. `reading: 'stops'`: reading procedures too; part 57 needs it for `figures.pages`, because there reading is the load. A key without `features` is only a value a module asks for itself (`supplier.<key>` of part 53). Part 49 has the key `buying` for its seven features.
- **Where it acts.** Once, in `authorizeProcedure`, after the feature check: a feature with a stopped key answers the new code `MODULE_STOPPED` (503, `data.key`). A procedure whose feature has no key costs one look in a map and no query. A job names its key (`stop` in `defineJob`): stopped, a job started by an event or queued comes again after 300 s and loses nothing; a schedule is skipped.
- **Staff.** `moduleStops.list`, `.set { key, stopped, reason }`, permission `jobs.manage`, only registered keys, a reason is required, one row in the staff audit; one page.

## 5. Isolation, sign-in and permissions

**What changes.** New record types with system-written rows; a module that writes records as the system (six files join the list of permissions.md 6.1); a workflow whose decision opens a gate; bank and identity data; one more refusal in the request path (TBUY6). No change of sign-in.
**Our layer** (`templates/modules/buying/`, part 48, 10.3) is a module with rank 20 that requires no other: what points at a unit is named under `when` and is there only with the module `unit` (the consignment and the bill share as a whole, the unit fields of the case). `options`: `class_key` of case and wish takes `unit.classes`. `tables`: purchases, valuations and market answers count as data at a rollback. **`extensible` is empty:** a field that a pack adds to the case would stand outside the subject hash (D9) and could be changed after the approval; what a trade wants to know beyond the profile is typed on the unit. Each track adds its types, pages and rules to the same folder.
**Roles**, with rules only for our own types; role sets of the pack join them with those of part 48 and of the invoices:

| Role | `for` | May |
| --- | --- | --- |
| `buying_admin` | `admins` | everything on our types; what an admin may do with units, bills and invoices comes from the roles there |
| `buying_buyer` | `choose` | work, calculate, value, agree; sees no `buying_margin` when the company hides it, no payee details |
| `buying_approver` | `choose` | read; decides approvals |
| `buying_finance` | `choose` | settle, payee_read, payee_verify, split, purchase_cost |
| `buying_stock` | `choose` | intake |

The hidden fields hold in every way out, because all rows leave through the store: list, export, print, report, search, workflow, portal, assistant. Three own answers need care: `preview` is refused when the highest bid is hidden, `save` then tells only whether an approval is needed, and valuations and everything made of them leave through `readValuation` (D7, D13).

| # | Attack case | Must hold | Track |
| --- | --- | --- | --- |
| 1 | Every id of tenant B in every procedure, job payload and event | `NOT_FOUND`, nothing changed | all |
| 2 | `records.update` with `state`, `agreed_price`, `responsible_id`, by an admin and by a workflow | dropped by the store; by SQL refused | TBUY1 |
| 3 | After the approval: higher price, other usage, seller, identifier, loan, new calculation, cheaper costs; then `agree`. After the agreement: any frozen column, by the store and by SQL | refused with the right code | TBUY1, TBUY3 |
| 4 | Approving one's own as submitter, author or responsible person; a workflow without an approval step; one with two steps of which one is open; a second run started by hand | not approved | TBUY1 |
| 5 | A floor, limit or percentage in the request; a finance rate of 0; a typed price in a company without settings; no calculation and a price above the limit; **a typed valuation; a valuation of another case, of an earlier profile or too old; sales left out by the buyer; a sales code without tax** | ignored or refused; approval needed | TBUY1 |
| 6 | Two people take a case, agree or take in at once; the event of a signature twice; two cases with one identifier, at the same moment and with the unit of the first still on its way; the same against `createUnits` and against a unit made by hand | one wins; one unit; the second case is refused `already_ours` and never makes the first one's unit arrive | TBUY1 |
| 7 | A case handed to another branch, read by a third branch | `NOT_FOUND` | TBUY1 |
| 8 | A value asked by somebody without the sale price or without some units. **A value saved by A and read by B** with 0, 1 and 10 hidden sales, through every procedure, `marketValueOf` and part 57. **Three doors beside it:** five valuations of one unit in `forecasts.accuracy`; 30 calls of `preview` and `save` with rising prices; `outlook.prices` | with one hidden sale: no figure. No error for a group under 5 units; the same answer for every price; `price_hidden` | TBUY2 |
| 9 | 1,000 sales in tenant B, none in A: value and demand of A | no number, no trace in counts, time or messages | TBUY2 |
| 10 | Account number through list, export, history, search, audit, error text, assistant | masked or absent | TBUY3 |
| 11 | Changing an account in place; the typist verifies; the payee is replaced between approval and payment; a verified payee of another party | refused; refused; line back to planned; refused | TBUY3 |
| 12 | Set-off with another party (also confirmed by hand against the sale record), entity, currency, a draft, more than open; two set-offs at once; **one half undone alone; the invoice or the bill credited under a set-off; a set-off undone with one of the two months locked, and undone twice; a payee replaced while its payout waits** | refused; one wins; `linked_payment`; both halves countered on one day, once; the line goes back only by the answer | TBUY3 |
| 13 | A consignment's terms changed after activation through `records.update` | `system_column` | TBUY4 |
| 14 | Bill shares read by somebody who may not see costs; a split on another branch's unit; a split of a settlement's bill | absent; refused; refused | TBUY5 |
| 15 | `module_stop_set` as the client role; `moduleStops.set` without the permission or with an unknown key | refused | TBUY6 |
| 16 | The purchase cost of a unit set by hand on the unit's page, through `units.cost.add` or `addUnitCost`, while the module is on; `buying.purchases.setCost` without the right to costs, or over a bill's cost | `purchase_has_owner`, `purchase_has_its_own_way`; refused, `purchase_cost_exists`; never two purchase costs on one holding | TBUY1 |

**The independent reviewer examines** (Fable, one step per track before the merge): TBUY1 `assertCovered`, `approval.ts`, both triggers, the store's drop of system columns, which unit an identifier leads to and the order of locks, `purchases.ts`; TBUY2 `readValuation`, the reasons of D7, the residual of D13, that no price or count leaves without the re-check and that no other database is reachable; TBUY3 the pair of payments and its undoing, `record`, `payoutResult`, payees; TBUY4 the three ways of selling and the posting extension; TBUY5 the system writes and the credit rule; TBUY6 the new refusal in the request path.

## 6. Frozen contract clauses changed

| File, clause | New wording | Track |
| --- | --- | --- |
| `docs/contracts/tenancy.md` 1.4 | The new tables join the list with `SELECT, INSERT, UPDATE`; `buying_matches` and `buying_market_answers` also `DELETE` | each |
| `docs/contracts/tenancy.md` 3 | "`module_stopped(key text)` \| `boolean` \| true while `platform.module_stops` has the key" and "`module_stop_set(key text, stopped boolean, reason text, actor uuid)`; `erp_admin` only" | TBUY6 |
| `docs/contracts/permissions.md` 6.1 and `system-importers.allow.json` | "`packages/server/src/buying/{cases,calculations,intake}.ts` (TBUY1), `payees.ts`, `settlements.ts` (TBUY3), `consignments.ts` (TBUY4), `bills.ts` (TBUY5): system writes of buying records, each inside one change that first checked the caller's right" | each |

Reason: the module writes columns no person may write. Each with a `- CONTRACT` line and the review report of its step.

## 7. What people notice, and how it is kept small

At release nothing: all keys are off and no company has the layer. A company whose pack or staff brings the module, but whose plan has none of its keys, sees the menu entry with a lock (`docs/REQUIREMENTS.md` section 23); the pack never switches a key on. With the keys: the screens below, approvals in the usual list, notices. A payment made by a set-off can no longer be voided on the invoice; the message says where. Switching a key off hides the functions and stops the jobs; data stays.

## Screens

Look: `autobuild/designs/vanyre/mockups/`. Pages, lists, boards, forms and reports are objects of the module's layer (5), made of the blocks that exist (`list`, `board`, `detail`, `form`, `tabs`, `figure`, `chart`, `report.*`). **New blocks only where none fits:** the standard blocks write record fields or start workflows; the ones below call a named procedure with a check and show its refusal, which no setting of theirs can express. Every screen has the same states: loading (skeleton), empty (a sentence and the first action), no right (the block is absent), error (message and retry), locked (feature off), stopped (`MODULE_STOPPED`: "This function is paused. Nothing is lost."). On a phone: one column, lists as cards, forms full screen, action buttons at the bottom edge. A hidden field leaves no gap and no hint.
**On pages of others** we put no block; we register a panel with part 48's `registerRecordPanel`, and the page's owner has the block `module_panels` there once. Not met `needs` means absent, without a heading; the procedure refuses all the same.

| Panel | Place, order | `needs` |
| --- | --- | --- |
| `buying.purchase` | `unit`, 22 | `fields: ['cost_total'], types: ['buying_case']` |
| `buying.value` | `unit`, 24 | `fields: ['for_sale_since', 'sale_price'], types: ['buying_case']` |
| `buying.bill_split` | `supplier_bill`, 30 | `types: ['buying_bill_share']` |

| Screen | Who, and what it must do | Made of | Procedures | Track, step |
| --- | --- | --- | --- | --- |
| Purchase cases | Buyers: cases by state and responsible person, search, filter mine or all, next contact due; new case in a drawer | `list`, `board`, `form`; boards 13, 22, 25 | `records.*` | TBUY1S12 |
| One case | Tabs overview, calculation, fits, settlement; comments, files, history | `detail`, `tabs`; board 24 | `records.*`, `comments.*` | TBUY1S12 |
| Calculation | Buyer: figures from the assumptions, highest bid and margin while typing, warnings, reasons for approval in words, save, send, state of the approval | new block `buying.calculation` | `buying.calculations.*` | TBUY1S13 |
| Next step of a case | Take, hand over, note a contact, offer, agree, refuse with reason, reopen; take in with the signed paper, with the question "Is it here?"; then "It has arrived"; undo; says what is missing | new block `buying.case_actions`, drawers from `form` parts | `buying.cases.*` | TBUY1S14 |
| Purchase, on a unit | Who sees costs: from which case, consignment or bill the unit came and where its purchase cost is from; finance sets the cost of a unit that has no case and no bill | panel `buying.purchase` | `buying.purchases.*` | TBUY1S14 |
| Wishes; what fits | Seller of the company: wishes of buyers; pairs with interest or dismissed, on the case and on the wish | `list`, `form`; new block `buying.matches` | `buying.matches.*` | TBUY1S15 |
| Refusals | Manager: by reason, class, person, branch, against the period before | `report.table`, `report.compare`; board 26 | none | TBUY1S15 |
| Value and comparable units | Buyer: value, range, confidence, freshness, warning; type one instead; filter, size of the set, days on the market, curve, leave one out, links out, fetch bought data | new block `buying.value` with `chart` parts, on our case and as a panel on a unit; board 26 | `buying.values.*`, `.comparables.list`, `.examples.exclude`, `.market.fetch` | TBUY2S12 |
| Demand and forecasts | Manager: days of supply for a chosen period, grade, the units behind it, prices ahead, how good forecasts were | new block `buying.demand` with `figure` and `chart` parts | `buying.demand.measure`, `.outlook.prices`, `.forecasts.accuracy` | TBUY2S13 |
| Part payment and settlement | Buyer: what the unit pays for, loan, what remains. Finance: documents and their state, lines with the rest still to place, same-party check, the lender's figure of the day, approve, record or send, reverse, receipt and statement; list of open settlements | `list`; new block `buying.settlement` | `buying.partPayment.terms`, `buying.settlements.*` | TBUY3S13 |
| Payees | Finance: add, confirm with the way of checking, block; others see four characters | new block `buying.payees` | `buying.payees.*` | TBUY3S14 |
| Consignments | Seller of the company: agreements, what ends soon, terms and what the company keeps, activate, the owner's consent to a lower price, amend, notice, renew, end; finance: settle, statement with differences | `list`, `form`, `detail`; new block `buying.consignment` | `buying.consignments.*` | TBUY4S11 |
| Split of a supplier bill | Finance: units and rule, which holding when there are several, parts and rest, change, clear; units from the lines, here or on their way | panel `buying.bill_split` on the page of the bill | `buying.bills.*` | TBUY5S07 |
| Stopped modules | Our staff: every key with its state, who, when, why; stop with a reason, release | page `/operations/stops` of `apps/admin`, parts of `operations/`; board 27 | `moduleStops.list`, `.set` | TBUY6S03 |

Settings use the general page of module settings. Each group gets **one** short browser path (and its page in `pnpm test:a11y`); everything else is proven by component tests, because the browser suite is near its time limit.

## 8. Stand-ins, and lines for `docs/HUMAN_TODO.md`

`MARKET_DATA_SOURCE` is `fixture` or `off`; hosted default `off`; the stand-in answers invented examples from a fixed seed, with a set answer for "too few", "slow" and "error". No supplier is named in code before a contract exists. The lines for the owner are in the shared file: a market-data contract per country, and the accountant's look at the Swedish rules (part payment, own receipt, loan difference, consignment) and at the US ones.

## 9. Tests and measurements

| KPI | Target | Proven by |
| --- | --- | --- |
| KBUY1 calculation | 0 differences in 100,000 random cases against a slow model that tries every price; margin never rises with the price | `pnpm test packages/buying/test/bid.test.ts` |
| KBUY2 gate | 0 of 10,000 random sequences of edits, setting changes, approvals and agreements reach `agreed` without cover; the oracle is written by the reviewer | `pnpm test packages/server/test/buying/cover.test.ts` |
| KBUY3 intake | 200 at once, and a stop after every write, for a thing that is here and for one that comes later: exactly one unit, one holding, one set of costs, one `unit.received` when it comes and none before | `…/intake.test.ts` |
| KBUY4 matching | a new case against 5,000 wishes ≤ 2 s; a pair is reported once | `…/matching.test.ts` |
| KBUY5 value speed | p95 ≤ 500 ms with 1,000,000 example rows in one tenant; demand over 2,000 units ≤ 1,000 ms | `node tools/perf/buying.mjs` |
| KBUY6 reproduction | with unchanged sales and a reader with the same rights: every stored value and demand figure calculated again is 100 % equal; with one sale hidden no figure leaves | `…/values.test.ts` |
| KBUY7 quality | on an invented market with a known curve, 30 examples, 10 % noise: median error ≤ 5 % over 1,000 units; under the minimum never a number | `pnpm test packages/buying/test/value.test.ts` |
| KBUY8 settlement | after every server test: lines on the seller's bill = value, on the lender's bill = shortfall, both payments of a set-off or none, also undone, clearing account zero **on every day**, **one purchase cost per holding**; a posted bill credited in full leaves no purchase cost; 100 parallel records without double payment or deadlock | `pnpm test packages/server/test/buying/settlement` |
| KBUY9 consignment | 10,000 random terms against a day-by-day model; 90 missed days caught up in one run | `…/consignments.test.ts` |
| KBUY10 split | 100,000 random splits and credits: sum exact, no part off by a whole minor unit or more, full credit gives zero | `pnpm test packages/buying/test/split.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements on a list page; the job of a foreign record type runs 0 statements | `…/cost.test.ts`, `pnpm kpi:k3`, `pnpm kpi:k6` |
| KBUY12 5,000 tenants | one hour of `buying.sweep` for 5,000 tenants with 20 consignments, 5 waiting approvals and 5 planned shares each ends within 10 minutes on one worker; an empty tenant costs at most 5 statements | `node tools/perf/buying.mjs --tenants 5000` |
| KBUY13 off | 60 s after the key goes off no procedure answers and no job works for the tenant; 10 s after the stop nothing is changed for any tenant; after the release nothing is missing | `…/off.test.ts` |
| KBUY14 screens | every screen of the table: 0 findings of `pnpm test:a11y`, right at 390 px and 1,280 px, light and dark | `pnpm test:a11y`, component tests |
| K1, K2, K4 | 0 leaks, 100 %, 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## 10. Interfaces

**Other parts call:** `openCase(ctx, { kind, profile, seller, source, … })` (website, inbox, part 56); `partPaymentTerms(ctx, caseId)` (TSAL2, TSAL3); `purchaseFactsOf(db, unitIds)` → `Map<unitId, PurchaseFacts>`, the newest purchase, exactly as design 53, 10.1 (TFIN5); `latestCalculation(ctx, caseId)` (TFIG2: plan against outcome), the case found by `unit_id`; the same plan stands on the unit as expected costs (D10); `demandOf(ctx, filter, period)` and `marketValueOf(ctx, unitIds)`, at most 50 units a call, → the last saved valuation with day and source, or `price_hidden` as soon as one sale behind it is hidden from this reader (TFIG4); `consignmentOf(ctx, unitId)` → may it be sold, lowest price (or the one the owner agreed to), way (TSAL1, TSAL2); `consignmentPurchase(ctx, unitId, salePrice)` → the owner's return and facts before the sale is posted; for a sold consignment those a part credit down to that price will leave; once a document of the settlement is posted, the facts as they stand (TSAL2, and **TFIN5's `check`**, D22); `defineModuleStop`, `moduleStopped` (every part). Events of 4.3.
**Payouts (TFIN14):** `definePayoutSender({ key, send({ lineId, attempt, amount, currency }) })`, where `send` answers `{ state: 'ready' | 'waiting', issue? }` or refuses; `payoutResult` of 4.4, with an optional `issue` for `failed`; and `payeeForPayout(db, lineId)` → `{ payeeId, kind, account, bic, holder, fingerprint, approvedFingerprint, blocked, approvedBy }`: the payee's fingerprint now, the one fixed on the line at the approval, `blocked: true` for every state but `verified`, and the person who approved the line, so that the sender's second yes comes from another one. The sender reads it again just before its call and sends nothing when the two differ or the payee is blocked; it stores and logs no account. TFIN14 writes no payment for our lines.
**Method of a payout:** `card`. The provider pays from money it holds for the company, and design 53, 4.9, books all provider money on the clearing account of that method (Sweden 1580); T17L credits the same role `card` for a supplier payment. So the clearing account goes down with the payout and the bank account moves only with the provider's transfer. A line paid by hand keeps its real method (`bank`, `cash`), a set-off `other`.
**Our draft invoices** are made with T15Q's `createDraftInChange`, all of them, and registered with TFIN13's `defineDraftSource({ key: 'settlement', owns, removed })`, **without `moved`**: they stay alone, and nobody combines or removes them behind our back. When a person deletes the record itself, the settlement follows `record.deleted` and `prepare` makes a new one. **Not needed:** `registerStockHolds` (a unit is no stock product).

### What this part uses of part 48

All of it through `ports/unit.ts` and `ports/pack.ts`; names and shapes are those of `docs/design/part-48.md`, section 10.

| From | Used | For |
| --- | --- | --- |
| TIP8 | the layer `templates/modules/buying/` with `module.json`: key `buying`, rank 20, `requires: {}`, the seven keys of 4.2 under `features`, roles, `when`, `options`, `tables` as in 5; `composeStack(['buying'])` and `(['unit', 'buying'])` in tests | our types, pages and roles reach a company as a pinned layer; keys are unique over all layers, so ours begin with `buying_` |
| TIP1 | the section `buying`, `packages/industry-packs/src/sections/buying.ts`: `{ profile: { <class \| '*'>: [fieldKey ×3] }, searchLinks: outsideLink[], refusalReasons: { key, name }[] }`; neutral value: maker, model, variant; no links; reasons "price", "condition", "papers", "no need", "other". Words in `words/buying.ts`: `purchase_case`, `part_payment`, `consignment`; the words `unit`, `seller`, `buyer`, `owner`, `identifier`, `intake`, `price`, `branch` are part 48's | read with `packSection(ctx, 'buying', { classKey })`: the pack the class comes from, else the neutral value; reasons without a class: the active pack. The section holds no price, rate or limit |
| TIP1, `outsideLink` | an `https` address with at most maker, model, variant and year in it | links to searches on outside sites: a person opens them, our servers never call them, and no identifier, price, seller or company goes in |
| TIP2 | `lockIdentifiers`, `lockUnits`, `findUnits`, `unitHoldings`, `receiveUnit`, `orderUnit`, `changeUnitHolder`, `moveUnitState`, `unitsJobCtx`; event `unit.received` with `how` | D10, D22, D23, TBUY5's `createUnits`. In stock is `own` with `received_on` set |
| TIP3 | `setUnitPurchaseCost`, `registerPurchaseOwner`, `addUnitCost`, `reverseUnitCost`, `unitCostEntries`, `canSeeUnitCosts`, `unitSales`, `registerSaleNet`; event `unit.sale.changed` | D13, D21 to D24. `unitSales` and `unitHoldings` take at most 200 ids a call |
| TIP9 | `normaliseIdentifier`, the types, `createPretendedUnits` | one rule for identifiers; tests |
| TIP14 | `registerRecordPanel` | the three panels of "Screens" |

### What this part assumes of other parts not built yet

- **T15D**: 4.4 of its design. That `writeSystemColumns` and `insertSystemRows` work on a typed table that is no document is proven or added by TIP2, step 1; we only use it.
- **T15I, T17I**: the functions in section 1 as their designs state; T17I has part 48's block `module_panels` once on the page of a supplier bill, with the place `supplier_bill`; `buyer_*` with an empty `customer`; `supplier_name` and `supplier_country` of a bill stay free fields; products with `revenue_account` and `expense_account` (T18A, T17L).
- **TFIN13** (design 53, 4.0, names as there): `recordPaymentInChange` with `origin { kind, id }`, `definePaymentOrigin`, `reverseLinkedPayment(c, { paymentId, reason, origin, on?, way? })`, `undoDayOf(db, paymentIds)`, migration `5335`; `definePostingExtension` with `check` and `apply` in the fixed `EXTENSION_ORDER` (`consignment` before `margin`), also for credit notes, which an extension may refuse; `defineDraftSource`, `removeDraftInChange`. It needs T15Q, so `createDraftInChange` is there with it.
- **T17I** (its Q17.57, step T17IS25; `origin_kind`, `origin_id`, `reverses_id` in its own `1711`): `recordSupplierPaymentInChange` with `origin`; `reverseLinkedSupplierPayment(c, { paymentId, reason, origin, on?, way? })` → `{ way, paymentId, day, openAmount, events }`; `undoDayOfSupplier(db, paymentIds)`; `linked_payment` for everybody else. **T17L** books a counter-payment as the mirror of the first entry.
- **TFIN5** (`docs/design/part-53.md`, 10.1): `marginEligibility`; `marginSold(ctx, purchaseIds)` → the ids that are sold, at most 200 a call, a purchase id being `facts.source.id`; `setLineUnit(c, { invoiceLineId, unitId, role })`, for us always `other`. Its `check` takes the facts of a unit on consignment from `consignmentPurchase` (D22). TBUY4 needs TFIN5: without it no unit of a private owner can be sold in our own name.
- **TSAL4**: events `agreement.signed` and `agreement.cancelled` with `{ agreementId, signedAt, subjects: { typeId, id, termsHash }[] }`. The agreement stores the `termsHash` it was filled with. Until then: the signed paper.
- **TSAL2 / part 52**: `saleOf(typeId, id)` → customer (person or company), invoice, unit; TSAL1 asks `consignmentOf` before a sale.
- **Part 50**: `attachChecklists`, optional. **TFIN14** (payouts): optional.

## 11. Corrections

1. **TBUY1 also needs T15D** (D1): the gate cannot be tight without columns that only the system writes. And **TBUY6**. Of part 48 it uses TIP1, TIP2, TIP3, TIP8, TIP9 and TIP14 (10).
2. **TBUY2 needs TBUY1, TIP3, TIP8 and TIP14**: it reads sale prices, uses the package, ports and case of TBUY1, has a page of its own and a panel on the unit.
3. **TBUY3 also needs TFIN13** (payments inside a change, their origin on the invoice's side, draft sources; it brings T15Q) and TIP8 (its types).
4. **TBUY4 also needs TFIN5**, because own name without the margin rule loses money, and keeps TSAL4 for the real signature event; of part 48 TIP2 (holdings), TIP3 (expected cost, `registerSaleNet`) and TIP8.
5. **TBUY5 also needs TBUY1**: package, ports and the creation of units; of part 48 TIP2, TIP3, TIP8 and TIP14.
6. **TBUY6 is new**: the stop for all tenants, wanted by four parts, in one track that needs nothing.
7. Steps: 19, 15, 16, 13, 9, 5 = 77 instead of 51. Added: isolation, review and measuring steps, the stop, the origin of payments, nine steps for screens; TBUY1S18 and S19 with part 48 (the purchase cost and the layer had grown too long for S08 and S03).
8. The origin of a payment, `linked_payment` and the undoing in a locked month are built by TFIN13 and T17IS25, each for its own table; TBUY3 has no migration for them.
9. The gap "nobody books the cost of a sold unit" is closed by TFIN12.
10. **The hold.** No track of parts 49 to 57 starts before TIP2 and TIP8 are in main or in the lane as code. TBUY6 and the steps named in `autobuild/tracks/part-49.json` need nothing of part 48, but stay held until the chain lifts it.

## 12. Scale and reliability (`autobuild/COORDINATION.md`, section 15)

| Question | Answer | KPI |
| --- | --- | --- |
| 5,000 tenants | No work for a tenant without the keys. With them: one short job per saved record and **one** schedule an hour that looks at partial indexes. Large stocks: candidates by index, a value from at most 400 sales, demand and comparisons from at most 2,000 re-checked units (`truncated` says so), first fill in slices | KBUY5, KBUY12 |
| A job killed half-way or run twice | Intake: one change, fixed id and fixed keys; the arrival again by the job and the sweep. Settlement: fixed document ids, a payment pair in one change. Payout: line id and attempt. Consignment: compares dates, moves `ends_on` only from the value it read. Bill: share id as key. Purchase cost: one per holding, held by part 48's function; one row, one lock, the same source replaces only itself. Matching: unique pair. Forecast error: writes only empty columns | KBUY3, KBUY8, KBUY9 |
| Cost for normal pages | No request and no statement added; the blocks load only on their pages; the stop is a look in a map | KBUY11 |
| Off for one tenant | the feature key, 30 s | KBUY13 |
| Off for all | `moduleStops.set`, 10 s, no deployment | KBUY13 |
| Market data down | value from own sales with the warning `market_unavailable`; nothing waits longer than 5 s | test of the adapter |

## 13. Worked examples (calculated by script; each is a test)

**13.1 Highest bid.** Expected price 200,000.00 incl. tax, costs 8,000 + 1,500 + 500, finance 6 % for 60 days, wanted margin 10 % = 20,000.00. Settings: floor 8 % = 16,000.00, both limits 250,000.00, assumptions as typed.

| Tax rule (25 %) | Highest bid | Tax | Finance | Margin | One öre more |
| --- | --- | --- | --- | --- | --- |
| on the margin | 160,520.98 | 7,895.80 | 1,583.22 | 20,000.00 | 19,999.99 |
| on the price, purchase net | 128,730.33 | 40,000.00 | 1,269.67 | 20,000.00 | 19,999.99 |
| none | 168,339.66 | 0.00 | 1,660.34 | 20,000.00 | 19,999.99 |

With tax on the margin, a price of 165,000.00 leaves 16,372.60 (8.19 %): above the highest bid, over the floor, no approval. 170,000.00 leaves 12,323.29 (6.16 %): approval, reason `below_floor`. **Another sales code:** at 170,000.00 a code without tax gives 18,323.29, over the floor, and ordinary tax −21,676.71; both need an approval, `tax_code_changed`. After the approval of 170,000.00, agreeing on 170,000.01 is refused. With empty limits also 165,000.00 needs an approval: `above_limit`, `price_typed`.
**On the unit:** bought for 160,000.00, the expected costs are 160,000.00 `purchase`, 8,000.00 `work`, 1,500.00 `transport`, 500.00 `fee`: 170,000.00. When the bill is posted and 9,000.00 were really spent on it, the total is 169,000.00 and *over* is −1,000.00. Without the expected price it would say 159,000.00 over.

**13.2 Part payment.** Sale invoice 300,000.00 incl. tax. Old unit 120,000.00, its loan 45,000.00. Lines: lender 45,000.00, set-off 75,000.00, sum 120,000.00. The buyer still pays 225,000.00.
Entries: bill: debit purchases 120,000, credit payables 120,000. Lender: debit payables 45,000, credit bank 45,000. Set-off: debit other 75,000, credit receivables 75,000; debit payables 75,000, credit other 75,000. Payables 0, other 0, receivables 225,000.

**13.3 Loan larger than the value.** Value 120,000.00, loan 150,000.00. Seller's bill 120,000.00 with one line `to_lender` 120,000.00. Lender's bill 30,000.00 on "Loan settlement" with one line `to_lender` 30,000.00. Invoice to the seller 30,000.00. Bank −150,000, clearing 0, receivable from the seller 30,000.00: the balance due.
**Value larger than the sale:** 400,000.00 against 300,000.00, no loan: set-off 300,000.00, paid out 100,000.00.

**13.4 Value.** On 1 March 2027, minimum 5, no curve; sales: 10 Feb 101,500; 20 Jan 98,000; 15 Dec 104,000; 1 Nov 99,500; 1 Sep 110,000; 10 Aug 97,000; 1 Jul 180,000. The last lies 0.573 from the median, the limit is 0.156: left out. Value 101,500, range 98,000 to 104,000, six examples, confidence `low`. Taken into a calculation: 101,500.00. A colleague who may not see one of the six sales gets `price_hidden`, and in a calculation of their own "needs approval" for every price. Had one of the six no price at all (`null`), it would be left out and the value come from five; had it fallen through (`undone`), the same.
**Demand:** 6 on sale, 9 sold in 45 days: 30.0 days of supply. Sold after 10, 20, 30, 40 days, still unsold after 25 and 50: expected 30 days. **Outlook:** 100,000 with a slope of −0.12 a year: 94,176 in half a year, 88,692 in a year.

**13.5 Consignment.** Start 10 January 2027, 45 days: last day 23 February; renewed: 9 April. Notice on 15 February: ends 1 March when it renews, 23 February when it does not. Asked 160,000.00, sold for 150,000.00; commission 8 %, at least 10,000.00; costs for the owner 2,500.00; loan 40,000.00; tax 25 %. Commission 12,000.00 **including tax**. In all three ways the owner's return is 135,500.00 (expected 144,700.00, difference −9,200.00): lender 40,000.00, owner 95,500.00, and the company keeps the same:

| Way | Tax we owe on the sale | Tax we deduct or bill | Left of the 14,500.00 | Of it commission: what we keep |
| --- | --- | --- | --- | --- |
| own name, margin | 14,500.00 × 25/125 = 2,900.00 | none | 11,600.00 | 9,600.00 |
| own name, full tax (business owner) | 30,000.00 | 27,100.00 deducted on the owner's bill | 11,600.00 | 9,600.00 |
| owner's name | none; invoice to the owner 11,600.00 + 2,900.00 | set off | 11,600.00 | 9,600.00 |

The other 2,000.00 are the owner's costs without tax, which the company laid out. 9,600.00 is 6.40 % of the price, over a floor of 5 % (7,500.00). The unit's page shows the same: 147,100.00 after tax less 135,500.00 purchase less 2,000.00 costs in own name with tax on the margin, 120,000.00 less 108,400.00 less 2,000.00 with full tax, 11,600.00 less 2,000.00 in the owner's name. At activation the expected purchase cost is 144,700.00. Own name with full tax for a **private** owner would leave 150,000.00 − 30,000.00 − 135,500.00 − 2,000.00 = −17,500.00: refused at activation.
**Lines in the owner's name:** the owner's bill is 150,000.00 (the proceeds): lender 40,000.00, set-off 14,500.00, owner 95,500.00. **A loan of 145,000.00** leaves the owner 9,500.00 in debt in every way.
**Return below zero:** sold for 10,000.00, commission the minimum of 10,000.00, costs 2,500.00: return −2,500.00. Invoice to the owner 2,500.00 with 500.00 tax in it; 10,000.00 are left to the company in each of the three ways, 8,000.00 of them commission. Without tax on that invoice it would be 10,500.00 in own name.
**Part credit** of 10,000.00 before the settlement, own name with tax on the margin, lowest price 140,000.00: the price left is 140,000.00, commission 11,200.00, the owner gets 126,300.00, margin 13,700.00, tax 2,740.00 (before: 2,900.00, so 160.00 goes back); the company keeps 8,960.00. The same numbers stand in design 53, 4.6. A credit of 20,000.00 instead also leaves the owner 126,300.00, because the lowest price counts.

**13.6 Split.** 1,000.00 over three: 333.34, 333.33, 333.33. A credit of 333.33 gives back 111.11 each, the credit of the rest 222.23, 222.22, 222.22: zero. EUR 100.00 over seven at 11.4567 is SEK 1,145.67; converting each part would give 1,145.68; split by itself: five times 163.67 and two times 163.66. Weights 1, 3, 3: a credit of 0.03 gives 0.01 each, one more öre makes 0.00, 0.02, 0.02, so the first unit's share moves by −0.01 (accepted, D16).

## Inventory row → requirement → track

| Row | Acceptance check, neutral | Requirements | Track |
| --- | --- | --- | --- |
| 05.01 | Two buyers see who handles an offer and when the seller was contacted | Q49.5, Q49.6, Q49.13, Q49.18 | TBUY1 |
| 05.02 | Few examples give a visible warning and a typed value | Q49.21 to Q49.24, Q49.36 | TBUY2 |
| 05.03 | Another filter builds the set again and shows its size | Q49.25, Q49.36 | TBUY2 |
| 05.04 | The demand figure of a chosen period can be reproduced; accuracy is tracked | Q49.26 to Q49.28, Q49.37 | TBUY2 |
| 05.05 | An offer under the margin limit goes to the designated approver | Q49.1, Q49.7 to Q49.10, Q49.19 | TBUY1 |
| 05.06 | A refused case keeps decision, reason and responsible buyer | Q49.6, Q49.11, Q49.14 | TBUY1 |
| 05.07 | The signed part payment makes one intake record with the agreed value | Q49.12, Q49.41, Q49.43 to Q49.45 | TBUY1, TBUY3 |
| 05.08 | A finished consignment shows proceeds and differences | Q49.61 to Q49.70, Q49.73, Q49.74 | TBUY4 |
| 05.09 | The units' shares add up to the supplier's bill | Q49.81 to Q49.85, Q49.88 | TBUY5 |
| 05.10 | A loan larger than the value gives the right balance due | Q49.41, Q49.46 to Q49.50 | TBUY3 |
