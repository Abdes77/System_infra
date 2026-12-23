# Design of part 49: buying and intake

23 December 2026. Needs: `docs/REQUIREMENTS.md` section 24, inventory rows B 05.01 to 05.10. Tracks TBUY1 to TBUY5 (`autobuild/tracks/part-49.json`),
one spec each in `autobuild/specs/`. Requirement ids `Q49.<n>`, KPI ids `KBUY<n>`, migrations 4900 to 4999. Code facts were read on `main` at `7e4746361` and
on the branches named; what is only planned is said so.

## In plain language

- A **purchase case** is one thing somebody offers the company. It says who handles it, when the seller was last spoken to, what was offered, what it may cost, and how it ended.
- The app calculates the **highest bid**: what the thing should sell for, minus tax, costs and the margin the company wants.
- When the margin is under the company's limit, the case goes to the approver. The approval holds for that calculation and that price only. Whoever changes something afterwards needs a new one.
- A **value** comes first from the company's own earlier sales. With too few of them the app says so and asks for a value typed by a person. Bought market data can be added later. No company's figures ever reach another company.
- A customer's old unit can **pay part of a new one**. Its loan is counted. The full price stays on the invoice; the old unit's value is set off as a payment.
- A **private seller** is paid in several lines: the loan to the lender, the rest to the seller. If the loan is larger than the price, the seller gets a bill for the difference.
- **Consignment**: the company sells for an owner, for a term, with notice, renewal, commission and a final statement that shows what was agreed and what came of it.
- One **supplier bill** can be split over many units; the parts always add up to the bill.

Words: a *unit* is one identifiable thing (part 48). A *case* is a purchase case. The *party* is the seller, owner or lender: the record type that customers and suppliers of invoices use today. *Setting off* means that what we owe a person pays what that person owes us. *Minor units* are cents or öre.

Nothing here is seen by a user until a feature key is on and the screens exist (`docs/REQUIREMENTS.md` section 23).

## 1. What this delivers, and what stays out

**Delivered.** One pure package, `@erp/buying`; the server folder `packages/server/src/buying/`; seven feature keys; record types for case, calculation, wish, valuation, payee, settlement, consignment and bill share; one adapter interface for market data with a stand-in; the numbers in section 13 as tests.

**Two example companies.** (1) A boat seller: a private person offers a boat, the company values it from its own sales, buys it, or sells it for the owner. (2) A cleaning company, no dealer at all: it buys used machines from private sellers and other firms for its own use. It uses the case, the calculation with a budget instead of a sale price (`own_use`, D5), the approval, the payout and the bill split. It has no value from sales, no part payment and no consignment.
**Without the unit record** these work: case, calculation, approval, refusals, payees and payouts. The case then ends as `taken_in` without a unit. Value, part payment into stock, consignment and the bill split need units.

**Out.** Moving money (a payout is recorded; sending it through a provider is TFIN6); the tax on the margin itself (TFIN5); agreements and signing (TSAL3, TSAL4); the form on a website for sellers (part 56; it calls `openCase`); condition reports (TPREP1); registers and risk checks (TIP7); buying from other companies on the platform (part 56); booking the cost of a sold unit in the ledger (section 11, point 7).

### What exists and is used

| Need | Met with | State |
| --- | --- | --- |
| Records, rights, lists, history, search, files, totals | The record store | `main` |
| Comments with mentions on a case | `comments.*`, feature `records.comments` | `main` |
| Approval by a designated person, with due time and escalation | The workflow step `approval` (T08E), `startRun`, `decideApproval` | `main` |
| Columns only the system writes; numbers; writes inside one change | Typed tables, `@erp/records/system` | T15D: registry and tables on its branch, system writes planned |
| Legal entity on a record; exchange rates | `legalEntity` field (T14F, branch); `rateSourceFor().rateOn`, `convertAmount`, `localDay` | `main` for rates |
| Settings with checks and audit | `defineModule`, `defineSetting` | `main` |
| Sale invoice, credit note, payment | `postInvoice`, `creditInvoice`, `recordPayment`, `voidPayment` | T15I, planned |
| Supplier bill, its credit note and payment | `postPurchaseInvoice`, `creditPurchaseInvoice`, `recordSupplierPayment`, `voidSupplierPayment` | T17I, planned |
| Journal entries of all these | Sources `invoice`, `payment`, `purchase_invoice`, `supplier_payment` | T18A, T17L, planned. This part adds no source |
| Printed receipt and statement | `renderDocumentPdf`, `print.*` | `main` |
| Reports with periods and comparison | `report.*` blocks, `store.totals` | `main` |
| Exactly once | `claimCommand`, `enqueueJob`, unique indexes | `main` |
| IBAN and BIC check | `ibantools` 4.5.4, "MIT or MPL-2.0", taken under MIT (npm registry, 23 December 2026) | new dependency of `packages/server` |

**Looked at and left.** `simple-statistics` 8 (ISC): it has no weighted median with our tie rule and no Theil-Sen line; what we need of it is ten lines. `ml-regression-theil-sen` 3 (MIT): one variable, returns floats only, last changed in 2024; the function is thirty lines and must give the same result everywhere, so it is written. `allocate` of `@erp/purchasing` puts a whole difference on the largest part; a split needs the fair rule of D16.
Nothing for a purchase case, a valuation or consignment is in the repository or in an allowed package. ERPNext and Odoo have such modules; copying from them is forbidden.

## 2. Decisions

**D1. The case is a record type on a table of its own, `rt_buying_case`.** Lists, rights by branch, hidden fields, comments, files, history and reports then come from the store. *Why a typed table and not a `json` type:* the state, the agreed price and the responsible person must be written by the module only. In a `json` type the only lock is a role's read-only list, and a company's admin can change roles; the approval could then be stepped around by typing "agreed". T15D's typed tables have columns that only the system writes, enforced by the store; a trigger enforces it again in the database (3.1). *Rejected:* a `json` record plus a hidden state table (two truths, lists could not filter by state). So TBUY1 needs T15D (section 11).

**D2. Every type of this part is found by its table or its key, never by a CRM name.** The party types are read from the fields of the invoice types: seller = the target of `purchase_invoice.supplier`. The one place that reads this is `buying/party.ts`. A private person is a party record like any other; no second address book. Before invoicing is installed the port binds the template's party type.

**D3. States of a case.** `open` → `offered` → `agreed` → `taking_in` → `taken_in`; ends `declined` (we said no) and `lost` (the seller said no); `reopen` leads back from these two. Only the procedures of 4.2 move it. The responsible person is a system column too: `take` succeeds for the first person only, `handOver` names the next, with a reason, also to another branch. The branch that opened the case is kept in `origin_branch`, and the template's rule lets both branches read it. `contacted` stores when, by whom and by which channel, and is refused when the seller forbade contact.

**D4. The calculation is a pure function; each saved one is a row that never changes.** Input: expected price P, preparation, transport, fees, other costs C, finance rate and days, tax rule, wanted margin M, floor. For a price B:

`margin(B) = P − tax(P, B) − B − C − finance(B)`, with `finance(B) = B × rate × days / 365`.

The highest bid is **the largest whole minor unit B between 0 and P with `margin(B) ≥ M`**, found by halving the interval. It is defined by the same function that gives the margin, so both always agree to the last öre. `margin` never rises with B (proven in the tests), which is what halving needs. *Rejected:* the closed formula, which differs by a unit after rounding and is another formula for each tax rule.
Tax rules, chosen from the case's `purchase_tax` and the seller's country pack: `margin` (tax on P − B), `on_price` (tax inside P; B is then typed net of the tax that can be deducted), `none`. The rate is read from the pack, never typed. The rule for `margin` is reached through the port `buying/ports/margin-tax.ts`, which asks TFIN5's pure `marginEligibility` with the facts this purchase would have (its `marginPreview` needs a unit, and there is none yet): until TFIN5 is merged, or when the country has no such rule, the calculation uses `on_price`, the cautious one, and carries the warning `margin_tax_unknown`.
The calculation is in the entity's base currency. If the seller's price is in another currency, the rate of the day and the day are stored, and the highest bid is converted back and rounded down.

**D5. Own use.** `basis = 'own_use'`: the typed amount is a budget, not a sale price. No tax rule, finance or wanted margin; highest bid = budget − costs; over budget means approval. This is what makes the case useful for a company that never sells units.

**D6. Assumptions are settings, and every calculation keeps its own copy.** The module setting `buying.assumptions` has a row per class of unit and one for all: preparation, transport, fees, finance rate and days, wanted margin %, floor %. A new calculation starts from them. The row stores every value used, which of them a person changed (`changed_defaults`) and the valuation used. A later change of the settings changes no stored calculation.

**D7. Who has to approve.** Reasons, all computed by the server: `below_floor` (margin under the floor), `above_limit` (price above the company's amount limit), `price_over_value` (typed sale price more than 5 % above the upper end of the valuation), `cost_under_default` (a cost typed more than 20 % under the assumption), `no_value` (only when the setting asks for a valuation). The last three close the easy way round: making the margin look good by typing friendlier figures. The percentages are settings.

**D8. The existing approval step decides; no second approval machine.** `buying.calculations.submit` starts the workflow named in the setting `buying.approvalWorkflow` with `startRun(db, tx, …)`, in the same change that marks the row `waiting` and stores the run's id. The template brings one: button trigger on the case, one `approval` step for a role, then a note to the buyer. A company changes the approvers, adds conditions by amount or a second step in its own workflow; the module does not care.
Reading the result: the row becomes `refused` at the first refusal; `approved` only when the run is `done`, has at least one approval, all of them `approved`, and at least one "approve" came from somebody other than the person who submitted or saved the calculation (setting `allowSelfApproval`, off). A run without an approval step, or one that failed or was cancelled, gives `failed`: never approved. The result is read by a job on `approval.decide`, by a sweep every 15 minutes, and again by `offer` and `agree` themselves, so a lost event delays nothing. It is copied to the row, because old runs are deleted.
*Rejected:* a flag on the case set by an `updateRecord` step: any workflow could set it.

**D9. The gate sits where the company binds itself.** `offer` and `agree` call one function, `assertCovered(c, case, price)`, under a lock on the case. It demands: a current calculation; the same subject (hash over kind, class, the three keys, first use, usage, seller, seller kind, tax status, currency, entity, branch); not older than 30 days (setting); `price` not above the calculated one; state `not_needed` or `approved`. A new calculation replaces the current one and withdraws a waiting approval. Lowering the price needs nothing. So a change after the approval, of the price, the usage reading, the seller or the costs, always lands on `calculation_outdated`, `price_above_calculation` or `approval_needed`. `agree` is the only way to `agreed`, `agreed` the only way to intake.
Residual, stated: a person with the right to create units can still create one without a case. The template gives that right to the stock role only; intake (D10) creates the unit for buyers.

**D10. Intake happens once, from the signature.** `takeIn` is called by the event of a signed agreement or by a person who attaches the signed paper. Under the lock of the case it checks the state and that the signed terms equal the case (`terms_hash`), fixes the unit's id, writes the purchase facts for the margin tax (3.1), sets `taking_in` and queues `buying.intake`. So a unit of ours never exists without its facts. The job creates the unit with that id (or links the unit with the same identifier that the company already serviced), starts the ownership period, writes the expected costs through TIP3 with fixed keys, sets `taken_in` and sends `buying.case.taken_in`. Every part can run again. `intake_source` is unique, so one agreement cannot take in twice. If part 48 offers creation inside a caller's change, both halves become one change and the job stays as the safety net.

**D11. Wishes.** A wish is an ordinary `json` record: for whom, class, three keys, first use from/to, usage from/to, highest price, country and the first characters of postal codes. Things are compared by a small **profile**: `class_key`, `key_1`, `key_2`, `key_3`, first use, usage. The pack says which unit fields fill the three keys and what they are called; without a pack they are maker, model and variant. Three fixed columns with one index serve every trade. *Rejected:* a free filter per wish over any field: it cannot be indexed, and every trade would need its own.
A job matches a new or changed case with open wishes and the reverse, and writes the pair's ids into `tenant.buying_matches`. The person of the wish is told once per pair.

**D12. Value from the company's own sales.** Exactly this method, `v1`, in the pure package:
1. *Examples*: units of the same class sold in the last 365 days, matching all three keys; if fewer than the minimum (5), two keys; then one. Never the class alone.
2. *Curve*: with at least 12 examples of at least 3 ages, the change of ln(price) per year of age is the median of the slopes of all pairs (Theil-Sen: one odd sale cannot bend it), held between −0.50 and +0.20; then the same for usage, measured in multiples of the median usage, held between −1.00 and 0. With fewer: no curve, and only examples within 2 years and 25 % usage count (warning `no_curve`).
3. Each price is moved to the subject's age and usage. Prices further than 3 × 1.4826 × MAD from the median (in ln) are left out as `outlier`.
4. *Value* = weighted median, weight 0.5^(days since the sale / 180); *range* = the weighted 20 % and 80 % points.
5. *Confidence*: `high` 20 examples, three keys, spread ≤ 20 %, newest ≤ 90 days; `medium` 8, spread ≤ 35 %, newest ≤ 180 days; `low` otherwise. Under the minimum: **no number**, warning `too_few_examples`, a typed value with a reason is needed.
Left out, each with its reason in the answer: sales between the company's own entities, credited sales, no price, no rate for a foreign currency, left out by a person with a reason, outliers.
*Rejected:* an AI estimate or a trained model: it can neither be reproduced nor explained, and one company has too few sales to train on.

**D13. No price is copied, and nobody sees a figure made of sales they may not see.** `tenant.buying_examples` holds, per unit and period on sale, only profile, dates and place: enough to choose candidates fast among a million units. The candidates' ids are then re-checked with the caller's own store, and their prices read through TIP3 with the caller's rights. If the price is hidden from the caller: `price_hidden`, no number. Two people with different rights can therefore get different values; the answer names the number of examples.
**No figure ever comes from another tenant**, not as a sum, an average or a "platform value": every read goes through `getTenantDb(tenantId)`, no platform table of this part exists besides the stop of 4.6, and a test reads the source folder for any other access.

**D14. Demand and outlook are arithmetic on dates.** Days of supply for a chosen period = units of the set on sale at the end of the last day × days of the period ÷ units sold in the period (default 45 days). Only `on_sale_from`, `on_sale_to` and `ended` count, so the same period gives the same number next year; the answer lists the ids. No sale in the period: no number, `no_sales`. Expected days until sold: the median by Kaplan-Meier, in which units still on sale count as "not yet"; a mean over sold ones only would look too good. Prices ahead: value × e^(slope × time and usage). When a unit is sold, each earlier valuation of it gets the forecast for that day, the real price and the error. `buying.forecasts.accuracy` shows the median error and the share within 10 %, by horizon.

**D15. Bought market data** comes through `MarketDataSource` (`adapters/market-data.ts`), with a stand-in. Such examples are marked `market`, count half, never raise the confidence above `medium` when fewer than 5 own sales exist, and are kept only as long as the supplier's terms allow (`keepHours`). A fetch costs money: a procedure of its own with a quota, never a side effect of reading. The answer is stored per tenant; a contract of the platform does not make data flow between tenants.

**D16. One rule for splitting an amount** (`splitAmount`): each part gets the whole minor units of its exact share; the missing units go one by one to the largest remainders, earlier position first. The amount in base currency is split by itself with the same weights, not converted part by part: converting would miss the bill (13.6). A credit is split by the cumulative rule: share of everything credited so far minus what was already given back, so a full credit brings every unit to exactly zero.

**D17. The value of a part payment is a payment, not a discount.** The sale invoice shows the full price and the full tax. *Verified:* T15I has no way today to use a non-cash amount: `invoicing_payments` needs a posted invoice and has the methods bank, card, cash, other; `EInvoice` has no prepaid amount; a negative line would lower the tax. *Choice:* the unit is bought with an ordinary supplier bill (T17I) and **set off** by two payments of method `other`, one on the sale invoice, one on the bill, written in one change and tied together by the settlement line. Both use the account role `other_payment` (Sweden 1680, United States 1060), so the ledger nets to zero without a new rule. *Rejected:* a negative invoice line; a new method and account role (four tables of others to change for the same result); a journal entry of our own (a second path).
For this `recordPayment` and `recordSupplierPayment` (and both voids) are cut in two: the checks and writes become `recordPaymentInChange(c, …)`, `recordSupplierPaymentInChange(c, …)`, and the procedures call them in their own change as before. Part 16 has the same shape (`postMoveInChange`).
Setting off needs the same party, entity and currency and two posted documents. Where the country pack has no rule `buying.partPayment` it is refused (`country_rule_missing`): some US states tax only the difference, and we have not verified them. Where a pack allows it, the tax is on the full price, as design 53, D16, also says. Purchase, intake and payout work there all the same.

**D18. A loan.** Value V, loan L on the day it is paid. Lines on the seller's bill: `to_lender` min(V, L), `set_off`, `to_seller`; they must add up to V exactly. If L > V, the difference D = L − V is owed to us: a second bill from the lender over D and an invoice to the seller over D, both on the item "Loan settlement", whose expense and revenue account are the same balance account, both outside the scope of tax. That account nets to zero, the receivable D stays (13.3). No third kind of document is needed. If the lender's figure on the payment day differs from the agreed one, it is entered with its paper, and the statement shows both.

**D19. Self-made purchase receipt.** A private seller sends no invoice. `settlements.prepare` makes the draft bill, with the case number as the supplier's number, and prints the receipt for the seller's signature; the signed copy is the bill's `scan`. The tax code is a new purchase code of the Swedish pack, "Purchase without tax" (`PNOTAX`, category O): today's exempt code is that of health care and education and would be wrong. What a receipt must contain is pack data (`buying.ownReceipt`); without it the function is off for that country. A business seller sends an invoice; then its own number is used, or a bill that already exists is linked.

**D20. Bank details never change in place.** A **payee** is a row with account, holder and, where needed, the kind and number of an identity paper. Only finance and admins read it; others see the last four characters. A trigger refuses any change of account, holder and party: a new account is a new payee that replaces the old one. A payee is `new` until a **second person** confirms it and says how (in person, called back on a number known before, in the signed agreement). A line pays only a verified payee, and is tied to the fingerprint of the account at the approval; a replaced payee sends the line back to planned and tells finance and the person responsible. This stops the common fraud of a mail with "our new account".

**D21. Consignment never makes the unit ours.** The unit's ownership period names the owner; no purchase cost is written; it does not count as own stock (A48-3). Terms: start, days (45), notice (14), renewal (on, 45 days), owner's return as percentage, fixed commission or fixed amount, lowest price, costs charged to the owner. The last day is start + days − 1 in the entity's time zone. Notice given on day X ends it on X + 14, whatever the term. Terms are frozen once active; a change is an amendment with a new signature.
**Tax differs per country**, so the way of selling is a rule of the country pack: `own_name` (the company sells in its own name; the owner's return is a purchase at the moment of sale) or `owner_name` (the owner sells, the company collects and bills a commission). A country without the rule has consignment off. The Swedish text is written from memory and must be verified by TBUY4S02.

**D22. The settlement of a consignment is the settlement of D18.** `own_name`: a receipt bill over the owner's return. `owner_name`: the buyer's document and the owner's bill run over the clearing item, the commission invoice is set off. The final statement shows, side by side, agreed and actual price, commission, costs, return and the differences.

**D23. A split bill becomes unit costs when it is posted.** Shares are planned on the draft or added later. The job on `purchasing.invoice.posted` calculates them again from the posted amounts and calls TIP3's cost function with the share's id as key. A changed split writes the old shares back and the new ones, never edits. Only the net cost goes to units (tax that can be deducted is no cost; in the US the supplier's tax is part of the line already).

## 3. Data

Every table: primary key starting with `tenant_id`, `tenant_fn.protect`, an entry in `TENANT_TABLES`, a Drizzle definition, a row factory, its line in `client-role.extras.json`. Typed tables (`rt_…`) have the ten system columns and `extra`, two indexes as `docs/contracts/records.md` 1.3, `revoke delete`, a file `packages/records/src/model/typed-tables/buying.ts`, `mapAll: true`. "Money" means `bigint` plus `<column>_currency`. *sys*: only the system writes.

### 3.1 TBUY1: 4900 to 4919

**`4900_buying_guards.sql`.** Two trigger functions. `tenant_fn.buying_guard(<sys columns>, <frozen columns>, <open states>)`: refuses an insert or update that sets a sys column, or changes a frozen column when `state` is not one of the open states, unless `erp.document_write` is `on` (T15D's switch); the error is `DOCUMENT_SYSTEM_COLUMN`, which T15D's store already turns into `system_column`. `tenant_fn.buying_frozen(<columns>)`: refuses a change of these columns always, system writes included (`BUYING_FROZEN`, mapped to `frozen`).

**`4901_buying_case.sql`, `tenant.rt_buying_case`.**

| Columns | Kind |
| --- | --- |
| `number` | text, `BUY-{seq:6}` at creation |
| `title`, `note`, `identifier`, `source` (`person`, `website`, `inbox`, `partner`, `import`) | text |
| `kind` (`purchase`, `part_payment`, `consignment`, `own_use`) | text |
| `class_key`, `key_1`, `key_2`, `key_3`, `usage_measure`, `country`, `postal_code` | text |
| `first_use` date; `usage_amount` numeric(15,3); `seller_identified`, `own_tax_number_used`, `imported_by_us` booleans; `business_reason` choice (the four of TFIN5) | |
| `seller_id` uuid; `seller_kind` (`private`, `business`); `purchase_tax` (`unknown`, `none`, `deductible`, `margin`) | |
| `contact_permission` (`unknown`, `allowed`, `refused`); `next_contact_on` date | |
| `asked_price` money; `currency`; `legal_entity_id`; `branch_id` (org unit); `evidence` (attachments) | |
| `state`, `responsible_id`, `origin_branch_id`, `last_contact_at`, `last_contact_by`, `last_contact_channel` | sys |
| `calculation_id`, `offered_price` money, `offered_at`, `offer_valid_until`, `agreed_price` money, `agreed_at`, `agreed_by`, `terms_hash` | sys |
| `decision_reason`, `decision_note`, `decided_at`, `decided_by`, `decided_responsible_id` | sys |
| `unit_id`, `intake_source`, `taken_in_at`, `cost_by` (`case`, `bill`) | sys |

Indexes: `(tenant_id, state, responsible_id)`, `(tenant_id, class_key, state)`, `(tenant_id, decided_at)`, each `where deleted_at is null`; unique `(tenant_id, intake_source) where intake_source is not null`. Money and `decision_reason` carry the field tag `buying_money` where they show price or margin.

**`4902_buying_calculation.sql`, `tenant.rt_buying_calculation`** (`rows: 'system'`): `case_id`, `revision`, `basis` (`resale`, `own_use`), `expected_price`, `expected_source` (`typed`, `valuation`), `valuation_id`, `preparation`, `transport`, `fees`, `other_cost`, `finance_rate_bp`, `finance_days`, `finance_cost`, `tax_kind`, `tax_rate`, `tax`, `wanted_margin`, `floor_margin`, `price`, `price_base`, `exchange_rate`, `rate_day`, `margin`, `max_price`, `max_price_base`, `needs_approval`, `reasons`, `warnings`, `changed_defaults` (choice lists), `subject_hash`, `approval_state` (`not_needed`, `needed`, `waiting`, `approved`, `refused`, `failed`, `superseded`), `approval_run_id`, `submitted_by`, `submitted_at`, `approval_by`, `approval_at`. Unique `(tenant_id, case_id, revision)`. Trigger `buying_frozen` on every column before `approval_state`. All money, `reasons` and rates: tag `buying_margin`.

**`4903_buying_matches.sql`, `tenant.buying_matches`**: `wish_id`, `case_id`, `state` (`new`, `seen`, `interested`, `dismissed`), `matched_at`, `acted_by`, `acted_at`. Key `(tenant_id, wish_id, case_id)`; index `(tenant_id, case_id, state)`. *Why a table:* the pair must be unique, and the store has no unique rule over two fields. It holds ids only.
**`platform/4904_module_stops.sql`** is the platform table of 4.6, written only if part 55 has not brought it.
**`4905_buying_purchase_facts.sql`, `tenant.buying_purchase_facts`**: `unit_id`, `case_id`, `facts` (jsonb, the type `PurchaseFacts` of design 53, 10.1), `version`, `withdrawn_at`. Key `(tenant_id, unit_id)`, `guard`. *Why a table:* the tax authority may ask for these facts as they were at the purchase; they are written once by the system and replaced only while no margin line exists (`marginSold`). They are cost: no procedure gives them out.
The wish is the `json` type `buying_wish`; no table.

### 3.2 TBUY2: 4920 to 4939

**`4920_buying_valuation.sql`, `tenant.rt_buying_valuation`** (system rows, `buying_frozen` except the last five): `case_id`, `unit_id`, profile columns, `valued_on`, `source` (`own`, `own_and_market`, `typed`), `value`, `low`, `high`, `confidence`, `examples_own`, `examples_market`, `newest_on`, `oldest_on`, `key_level`, `age_slope`, `usage_slope`, `usage_base` (numeric(18,12)), `expected_days`, `method`, `warnings`, `reason`, then `sold_on`, `sold_price`, `forecast_price`, `error_bp`, `horizon_days`.
**`4921_buying_examples.sql`.** `tenant.buying_examples`: `type_id`, `record_id`, `period_no`, `class_key`, `key_1` to `key_3` (trimmed, lower case), `first_use`, `usage_amount`, `usage_measure`, `country`, `postal_code`, `on_sale_from`, `on_sale_to`, `ended` (`sold`, `withdrawn`), `internal` boolean, `excluded_reason`, `excluded_by`, `excluded_at`, `record_version`. Key `(tenant_id, type_id, record_id, period_no)`; index `(tenant_id, class_key, key_1, key_2, key_3, on_sale_to desc)`. No price. `tenant.buying_valuation_examples`: `valuation_id`, `source`, `example_key`, `used`, `left_out`: at most 400 rows per valuation, ids only, so that a value can be calculated again. *Why tables:* an indexed search over profile and period, and a demand figure for past dates, which the current record cannot give.
**`4922_buying_market.sql`.** `tenant.buying_market_answers`: `id`, `supplier`, `query_hash`, `query`, `examples` (jsonb, at most 200), `fetched_at`, `fetched_by`, `expires_at`; unique `(tenant_id, supplier, query_hash)`; `keep`. `tenant.buying_examples_fill`: one row per tenant with the cursor of the first fill.

### 3.3 TBUY3: 4940 to 4959

**`4940_buying_payee.sql`, `rt_buying_payee`** (system rows): `party_id`, `kind` (`iban`, `account`, `phone`), `account`, `bic`, `holder`, `fingerprint`, `identity_kind`, `identity_number`, `replaces_id`, `typed_by` (all frozen), `state` (`new`, `verified`, `replaced`, `blocked`), `verified_by`, `verified_at`, `verified_how`. Tags `bank`, `identity`.
**`4941_buying_settlement.sql`.** `rt_buying_settlement` (system rows): `case_id`, `consignment_id`, `kind`, `party_id`, `legal_entity_id`, `value`, `loan_agreed`, `loan_actual`, `lender_id`, `shortfall`, `state` (`draft`, `documents`, `approved`, `partly`, `done`, `reversed`), `bill_id`, `lender_bill_id`, `difference_invoice_id`, `sale_invoice_id`, `commission_invoice_id`, `lines_hash`, `approved_by`, `approved_at`. Unique `(tenant_id, case_id) where state <> 'reversed'`, the same for `consignment_id`. `rt_buying_settlement_line` (system rows): `settlement_id`, `position`, `kind` (`to_seller`, `to_lender`, `set_off`), `payee_id`, `payee_fingerprint`, `method`, `amount`, `due_on`, `reference`, `state` (`planned`, `recorded`, `reversed`), `sale_document_id`, `sale_payment_id`, `purchase_payment_id`, `recorded_by`, `recorded_on`; checks: `amount > 0`; a recorded set-off has both payment ids. At most 10 lines.
**`4942_buying_case_part_payment.sql`**: columns added to `rt_buying_case`, registered `optional`: `sale_unit_id`, `sale_type_id`, `sale_id` (what the unit pays for; plain ids, resolved through a function of part 52), `loan_lender_id`, `loan_reference`, `loan_amount` money, `loan_as_of`, `loan_valid_until`.

### 3.4 TBUY4: 4960 to 4969, and TBUY5: 4970 to 4979

**`4960_buying_consignment.sql`, `rt_buying_consignment`.** Terms (typed by users while `draft`, frozen after): `case_id`, `unit_id`, `owner_id`, `legal_entity_id`, `branch_id`, `mode`, `starts_on`, `term_days`, `renewal_days`, `auto_renew`, `notice_days`, `return_kind` (`percent`, `fixed_commission`, `fixed_return`), `commission_percent` numeric(7,4), `commission_min`, `commission_fixed`, `agreed_return`, `asked_price`, `lowest_price`, `owner_costs`, `terms_files`, `note`. sys: `state` (`draft`, `active`, `notice`, `ended`, `sold`, `settled`, `cancelled`), `ends_on`, `renewals`, `notice_on`, `notice_by`, `sold_on`, `sale_document_id`, `proceeds`, `commission`, `expected_return`, `actual_return`, `settlement_id`. Index `(tenant_id, ends_on) where state in ('active','notice')`. One live consignment per unit: unique `(tenant_id, unit_id) where state in ('active','notice','sold')`.
**`4970_buying_bill_share.sql`, `rt_buying_bill_share`** (system rows): `document_id`, `line_id`, `unit_id`, `cost_kind`, `rule` (`equal`, `weight`, `amount`, `cost`), `weight`, `position`, `set_no`, `amount`, `amount_base`, `state` (`planned`, `applied`, `replaced`, `cleared`). Unique `(tenant_id, line_id, unit_id, set_no)`; index `(tenant_id, unit_id)`.

**Restore kinds:** case, calculation, matches, valuation, examples, consignment and bill share `restore`; payee, settlement, settlement line and market answers `keep` (a payment that was made is never rewound; the restore then lists settlements whose case is older); the fill row `restore`, because its cursor belongs to the examples restored with it.
**Existing tenants:** nothing changes; no online step. Units that exist when the key goes on are filled into `buying_examples` by a job in slices.

## 4. Server, API, client

### 4.1 The pure package `@erp/buying` (`packages/buying`)

No I/O, no clock, whole-number arithmetic for money, form of `packages/stock`. `calculateBid`, `approvalReasons`, `subjectHashInput` (TBUY1); `estimateValue`, `priceOn`, `daysOfSupply`, `medianDaysToSell`, `forecastError` (TBUY2); `settle`, `checkLines` (TBUY3); `lastDay`, `nextTerm`, `consignmentReturn` (TBUY4); `splitAmount`, `creditShares` (TBUY5). Results are `{ ok: true, … } | { ok: false, issue }`.

### 4.2 Procedures (contract group `buying`, one file per track)

*Right* names the named action on the type, always with read of the record. *Class* is what the assistant may do (`docs/design/part-46.md` D4).

| Procedure | Feature | Right | Input → output | Class |
| --- | --- | --- | --- | --- |
| `buying.cases.take` | `buying.cases` | `work` | `{ id, commandId }` → row; `already_taken` names the person | write |
| `buying.cases.handOver` | same | `work` | `{ id, expectedVersion, userId?, branchId?, reason }` → row | always |
| `buying.cases.contacted` | same | `work` | `{ id, channel, at?, nextContactOn?, commandId }` → row | write |
| `buying.calculations.preview` | same | `calculate`, and `max_price` visible | `{ caseId?, input }` → calculation | read |
| `buying.calculations.save` | same | `calculate` | `{ caseId, input, price, commandId }` → `{ id, needsApproval }` and what the caller may see | write |
| `buying.calculations.submit` | same | `calculate` | `{ id, commandId }` → `{ runId }` | always |
| `buying.cases.offer` | same | `agree` | `{ id, price, validUntil, commandId }` → row | always |
| `buying.cases.agree` | same | `agree` | `{ id, price, commandId }` → row, `termsHash` | always |
| `buying.cases.decide` | same | `agree` | `{ id, decision: 'declined' \| 'lost', reason, note?, commandId }` → row | always |
| `buying.cases.reopen` | same | `agree` | `{ id, reason }` → row | always |
| `buying.cases.takeIn` | same | `intake` | `{ id, signedOn, fileId, unitId?, commandId }` → row | always |
| `buying.cases.refusals` | same | read | `{ from, to, groupBy: 'reason' \| 'class' \| 'responsible' \| 'branch', compare }` → groups with the period before | read |
| `buying.cases.undoIntake` | same | `intake` | `{ id, reason, commandId }` → row, or what stands in the way (4.4) | always |
| `buying.matches.list`, `.mark` | same | read; `work` | `{ caseId } \| { wishId }`; `{ wishId, caseId, state }` | read; write |
| `buying.comparables.list` | `buying.valuation` | read units and prices | `{ subject, filter, sources, limit ≤ 200 }` → `{ size, rows, range, daysOnMarket, curve, leftOut, links, truncated }` | read |
| `buying.values.estimate` | same | same | `{ caseId \| unitId \| subject }` → value with range, confidence, freshness, warnings | read |
| `buying.values.save` | same | `value` on the case or unit | the same plus `typed?: { value, reason }`, `commandId` → row | write |
| `buying.examples.exclude` | same | `value` | `{ recordId, periodNo, reason \| null }` | write |
| `buying.demand.measure` | same | read units | `{ filter, from, to }` → `{ onSale, sold, days, daysOfSupply, grade, expectedDays, ids, truncated }` | read |
| `buying.outlook.prices` | same | as estimate | `{ valuationId, horizons, usagePerYear }` → points | read |
| `buying.forecasts.accuracy` | same | read valuations | `{ from, to, groupBy }` → median error, share within 10 %, count | read |
| `buying.market.fetch` | `buying.market_data` | `value`; `effect: 'spend'`, quota | `{ filter, commandId }` → `{ examples, fetchedAt }` | always |
| `buying.payees.list`, `.add`, `.verify`, `.block` | `buying.settlements` | `payee_read`, `work`, `payee_verify`, `payee_verify` | masked unless `payee_read` | never |
| `buying.partPayment.terms` | `buying.part_payment` | read | `{ caseId }` → value, loan, what it pays, shortfall, `termsHash` | read |
| `buying.settlements.prepare`, `.setLines`, `.approve`, `.record`, `.reverseLine`, `.get` | `buying.settlements` | `settle`; `.record` and `.reverseLine` also `pay` on the documents | 4.4 | always; `.get` read |
| `buying.consignments.activate`, `.amend`, `.giveNotice`, `.renew`, `.end`, `.sold`, `.settle`, `.statement` | `buying.consignment` | `agree`; `.settle` `settle` | TBUY4 | always; `.statement` read |
| `buying.bills.preview`, `.get` | `buying.bill_split` | read bill and costs | `{ documentId, plan }` → shares, `difference` | read |
| `buying.bills.allocate`, `.createUnits` | same | `split` on the bill type; also `intake` | TBUY5 | always |

Creating and changing the free fields of a case, a wish and a draft consignment uses `records.*` as for every record. Refusals are `VALIDATION` with codes from the catalog.

**Feature keys**, off and in no plan: `buying.cases`, `buying.valuation`, `buying.market_data`, `buying.part_payment`, `buying.settlements`, `buying.consignment`, `buying.bill_split`.

**Settings** (module `buying`): `assumptions`; `calculationRequired` on; `approvalWorkflow`; `amountLimit`; `allowSelfApproval` off; `calculationDays` 30; `overValuePercent` 5; `underCostPercent` 20; `minimumExamples` 5; `valueWindowDays` 365; `demandDays` 45; `fastDays` 30; `slowDays` 60; `secondPersonForPayee` on; `consignment.termDays` 45, `.noticeDays` 14, `.autoRenew` on, `.renewalDays` 45, `.remindDays` 7, `.settleWhenPaid` on. First assumptions: wanted margin 10 %, floor 5 %, 45 days, everything else 0. The 45 days of term and of the demand figure come from the owner's documents; the other numbers are ours and editable.

### 4.3 Files, jobs, events

`packages/server/src/buying/`: `context.ts` (types by table and key), `party.ts`, `cases.ts`, `calculations.ts`, `approval.ts`, `cover.ts` (`assertCovered`), `intake.ts`, `matching.ts`, `examples.ts`, `values.ts`, `demand.ts`, `payees.ts`, `settlements.ts`, `consignments.ts`, `bills.ts`, `settings.ts`, `locales/en.json`, and `ports/` with one file per neighbour: `unit.ts` (part 48), `margin-tax.ts` (TFIN5), `agreement.ts` (part 52), `sale.ts` (part 52), `invoicing.ts` (T15I), `purchasing.ts` (T17I), `payout.ts` (TFIN6). Each port is an interface, the real binding and a stand-in for tests.

| Job | Starts on | Does |
| --- | --- | --- |
| `buying.follow` | `record.*` | Leaves at once unless the type is case, wish or unit; matches wishes, keeps `buying_examples` right. One job for all of it, so a saved record costs one queue entry |
| `buying.approval` | `approval.decide`; every 900 s | D8 |
| `buying.intake` | `buying.case.intake`; every 900 s for cases left in `taking_in` | D10 |
| `buying.agreement` | `agreement.signed`, `agreement.cancelled` | D10, D21 |
| `buying.examples.fill` | the key goes on (daily look) | slices of 1,000 units |
| `buying.sold` | the sold event of the unit | outcome of the valuations |
| `buying.bill` | `purchasing.invoice.posted`; every 3,600 s for posted bills whose shares are still `planned` | unit costs of a settlement's bill and of shares |
| `buying.consignments.daily` | every 3,600 s | ends, renews, reminds; looks at dates, so a missed run is caught up |
| `buying.market.cleanup` | every 86,400 s | deletes expired market answers |

Events: `buying.case.offered`, `.agreed`, `.decided`, `.intake`, `.taken_in` `{ caseId, unitId?, kind }`; `buying.settlement.done` `{ settlementId, caseId }`; `buying.consignment.activated`, `.ended`, `.sold`, `.settled` `{ consignmentId, unitId }`; `buying.payee.changed` `{ partyId }`.
Notices (`defineNotificationKind`): `buying.match`, `buying.handed_over`, `buying.approval_result`, `buying.payee_changed`, `buying.consignment_ending`, `buying.bill_needs_review`.
`registerRecordReaction` (part 46): `buying.follow` answers true for case and wish, because it can tell a colleague.

### 4.4 The settlement, step by step

1. `prepare`: under the lock of the case, writes the settlement with **ids fixed in advance** for the bill, the lender's bill and the difference invoice; then creates each missing draft through the caller's store. Run again, it creates only what is missing.
2. Finance posts these drafts in the ordinary way (`purchasing.invoices.post`, `invoicing.documents.post`).
3. `setLines`: at most 10 lines; their sum equals the value (`lines_do_not_add_up` with the difference).
4. `approve` checks again: bills posted, party, entity, currency and totals as prepared (`bill_differs`), payees verified, and fixes `lines_hash`.
5. `record { lineId, paidOn, commandId }`: locks in the order settlement, sale invoice, bill; writes the payment, or both payments of a set-off, and the line in **one change**. A line is recorded once: its state is checked under the lock.
6. `reverseLine { lineId, reason }` voids the payment or both, in one change. In a locked period T15I and T17I refuse; the refusal is passed on.
A cancelled agreement: `undoIntake` refuses with the list of what stands in the way (posted bill, recorded lines) until finance has credited and voided; then the unit's ownership ends and the case is `lost`.

### 4.5 Client, and what others show

No page or block. The hook member `buying` of `@erp/blocks` is added with the first screen. Print templates (data): `buying_receipt`, `buying_statement`, `buying_consignment_statement`.

### 4.6 A stop for all tenants

A feature can be switched off for one tenant (30 s) but not for all at once. Part 55 designs a stop for any module (its D27): `platform.module_stops` (`key`, `reason`, `set_by`, `set_at`), `platform_api.module_stopped(text)`, staff `moduleStops.list`, `.set` (`jobs.manage`, audited), read every 5 s per process. This part uses the same names and the key `buying`: jobs and changing procedures stop, reading goes on. Whichever track comes first builds it; TBUY1S05 looks first and then only connects.

## 5. Isolation, sign-in and permissions

**What changes.** New record types with system-written rows; a module that writes records as the system (five files join the list of permissions.md 6.1); a workflow whose decision opens a gate; bank and identity data. No change of sign-in.
**Rights in the template:** `buyer` (work, calculate, value, agree; sees no `buying_margin` when the company hides it, no payee details), `finance` (settle, payee_read, payee_verify, split), `stock` (intake), `admin` all. The hidden fields hold in every way out, because all rows leave through the store: list, export, print, report, search, workflow, portal, assistant. Two own answers need care: `preview` is refused when the highest bid is hidden, and `save` then tells only whether an approval is needed.

| # | Attack case | Must hold | Track |
| --- | --- | --- | --- |
| 1 | Every id of tenant B in every procedure, job payload and event | `NOT_FOUND`, nothing changed | all |
| 2 | `records.update` with `state`, `agreed_price`, `responsible_id`, by an admin and by a workflow | dropped by the store; by SQL refused | TBUY1 |
| 3 | After the approval: higher price, other usage, other seller, new calculation, cheaper costs; then `agree` | refused with the right code | TBUY1 |
| 4 | Approving one's own; a workflow without an approval step; one with two steps of which one is open; a second run started by hand | not approved | TBUY1 |
| 5 | Two people take a case, agree or take in at once; the event of a signature twice | one wins; one unit | TBUY1 |
| 6 | A case handed to another branch, read by a third branch | `NOT_FOUND` | TBUY1 |
| 7 | A value asked by somebody without the sale price, or without some units | `price_hidden`; those units do not count | TBUY2 |
| 8 | 1,000 sales in tenant B, none in A: value and demand of A | no number, no trace in counts, time or messages | TBUY2 |
| 9 | Account number through list, export, history, search, audit, error text, assistant | masked or absent | TBUY3 |
| 10 | Changing an account in place; the typist verifies; the payee is replaced between approval and payment | refused; refused; line back to planned | TBUY3 |
| 11 | Set-off with another party, entity, currency, a draft, more than open; two set-offs at once | refused; one wins | TBUY3 |
| 12 | A consignment's terms changed after activation through `records.update` | `system_column` | TBUY4 |
| 13 | Bill shares read by somebody who may not see costs; a split on another branch's unit | absent; refused | TBUY5 |

**The independent reviewer examines** (Fable, one step per track before the merge): TBUY1 `assertCovered`, `approval.ts`, both triggers, the store's drop of system columns; TBUY2 that no price or count leaves without the re-check and that no other database is reachable; TBUY3 the two `InChange` functions, `record`, payees; TBUY4 settlement in both modes; TBUY5 the system writes and the credit rule.

## 6. Frozen contract clauses changed

| File, clause | New wording | Track |
| --- | --- | --- |
| `docs/contracts/tenancy.md` 1.4 | The new tables join the list with `SELECT, INSERT, UPDATE`; `buying_matches` and `buying_market_answers` also `DELETE` | each |
| `docs/contracts/permissions.md` 6.1 and `system-importers.allow.json` | "`packages/server/src/buying/{cases,calculations,intake}.ts` (TBUY1), `values.ts` (TBUY2), `payees.ts`, `settlements.ts` (TBUY3), `consignments.ts` (TBUY4), `bills.ts` (TBUY5): system writes of buying records, each inside one change that first checked the caller's right" | each |

Reason: the module writes columns no person may write. Each with a `- CONTRACT` line and the review report of its step.

## 7. What people notice, and how it is kept small

At release nothing: all keys are off, no screen exists. With the keys: approvals in the usual list, notices, new record types. Switching a key off hides the functions and stops the jobs; data stays.

## 8. Stand-ins, and lines for `docs/HUMAN_TODO.md`

`MARKET_DATA_SOURCE` is `fixture` or `off`; hosted default `off`; the stand-in answers invented examples from a fixed seed, with a set answer for "too few", "slow" and "error". No supplier is named in code before a contract exists. The lines for the owner are in the shared file: a market-data contract per country, and the accountant's look at the Swedish rules (part payment, own receipt, loan difference, consignment) and at the US ones.

## 9. Tests and measurements

| KPI | Target | Proven by |
| --- | --- | --- |
| KBUY1 calculation | 0 differences in 100,000 random cases against a slow model that tries every price; margin never rises with the price | `pnpm test packages/buying/test/bid.test.ts` |
| KBUY2 gate | 0 of 10,000 random sequences of edits, approvals and agreements reach `agreed` without cover; the oracle is written by the reviewer | `pnpm test packages/server/test/buying/cover.test.ts` |
| KBUY3 intake | 200 at once, and a stop after every write: exactly one unit, one set of costs | `…/intake.test.ts` |
| KBUY4 matching | a new case against 5,000 wishes ≤ 2 s; a pair is reported once | `…/matching.test.ts` |
| KBUY5 value speed | p95 ≤ 500 ms with 1,000,000 example rows in one tenant; demand over 2,000 units ≤ 1,000 ms | `node tools/perf/buying.mjs` |
| KBUY6 reproduction | every stored value and demand figure calculated again: 100 % equal | `…/values.test.ts` |
| KBUY7 quality | on an invented market with a known curve, 30 examples, 10 % noise: median error ≤ 5 % over 1,000 units; under the minimum never a number | `pnpm test packages/buying/test/value.test.ts` |
| KBUY8 settlement | after every server test: lines = value, both payments of a set-off or none, clearing account zero; 100 parallel records without double payment or deadlock | `pnpm test packages/server/test/buying/settlement` |
| KBUY9 consignment | 10,000 random terms against a day-by-day model; 90 missed days caught up in one run | `…/consignments.test.ts` |
| KBUY10 split | 100,000 random splits and credits: sum exact, no part off by a whole minor unit or more, full credit gives zero | `pnpm test packages/buying/test/split.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements on a list page; the job of a foreign record type runs 0 statements | `…/cost.test.ts`, `pnpm kpi:k3`, `pnpm kpi:k6` |
| KBUY12 5,000 tenants | a due hour of `buying.consignments.daily` for 5,000 tenants with 20 consignments each ends within 10 minutes on one worker | `node tools/perf/buying.mjs --tenants 5000` |
| KBUY13 off | 60 s after the key goes off no procedure answers and no job works for the tenant; 10 s after the stop none changes anything for any tenant | `…/off.test.ts` |
| K1, K2, K4 | 0 leaks, 100 %, 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## 10. Interfaces

**Other parts call:** `openCase(ctx, { kind, profile, seller, source, … })` (website, inbox, part 56); `partPaymentTerms(ctx, caseId)` (TSAL2, TSAL3); `purchaseFactsOf(db, unitIds)` → `Map<unitId, PurchaseFacts>`, exactly as design 53, 10.1 (TFIN5); `latestCalculation(ctx, caseId)` (TFIG2: plan against outcome); `demandOf(ctx, filter, period)` and `marketValueOf(ctx, unitIds)` → the last saved valuation with day and source (TFIG4); `consignmentOf(ctx, unitId)` → may it be sold, lowest price, mode (TSAL1, TSAL2); `consignmentSold(ctx, { unitId, saleDocumentId, amount })` (part 52); `definePayoutSender` in `ports/payout.ts` (TFIN6: sends an approved line; without one the payment is recorded by hand); `recordPaymentInChange`, `recordSupplierPaymentInChange` and the two voids (TFIN6 may use them). Events of 4.3.

### What this part assumes of part 48

| Id | Assumption | If part 48 decides otherwise |
| --- | --- | --- |
| A48-1, A48-2, A48-3 | as in the common ground: unit record, class, identifiers, usage readings, first use, ownership periods; not own means not own stock | `ports/unit.ts` |
| A48-4 | one server function of TIP3 adds a cost entry (kind, amount, currency, entity, date, source, key), also an expected one, also negative; costs can be hidden | `ports/unit.ts`; without negative entries a write-back needs TIP3's own reversal |
| A48-5, A48-6 | a pack section `buying`: `{ profile: { <class \| '*'>: [fieldKey ×3] }, searchLinks: { name, url }[], refusalReasons }`; the words unit, seller, owner can be replaced | the module's defaults hold |
| A48-7 | the pack may switch the seven keys on | no change |
| A48-49-1 | neutral modules bring their record types, roles, workflow and print templates as a template layer; this part's files lie in `templates/units/objects/buying_*.json` | the files move; nothing else |
| A48-49-2 | a unit can be created with an id given by the caller, and found by identifier; better: inside the caller's change | D10 keeps its two halves |
| A48-49-3 | for a unit: periods on sale with their ends and reasons, sale price incl. tax with currency and day, "sold between own entities", and an event when one of them changes | `ports/unit.ts`; if part 52 owns the sale price, the binding reads it there |
| A48-49-4 | the unit type is known by the neutral key `unit` in the published configuration | `context.ts` |

### What this part assumes of other parts not built yet

- **T15D**: 4.4 of its design; `writeSystemColumns`, `insertSystemRows` also on a typed table that is no document; a lock on one row of it. If the merged `lockDocument` refuses such a table, TBUY1S02 adds that one case with a test.
- **T15I, T17I**: the functions in section 1 as their designs state, products with `revenue_account` and `expense_account` (T18A, T17L).
- **TFIN5** (`docs/design/part-53.md`, 10.1): `PurchaseFacts` and `marginEligibility` in `packages/tax/src/margin.ts`, `marginSold`. The type is created by whichever of TBUY1 and TFIN5 comes first. The price in the facts is the agreed value with the loan in it, without repairs or transport. Until then D4 and D19.
- **TSAL4**: events `agreement.signed` and `agreement.cancelled` with `{ agreementId, signedAt, subjects: { typeId, id, termsHash }[] }`. The agreement stores the `termsHash` it was filled with. Until then: the signed paper.
- **TSAL2 / part 52**: `saleOf(typeId, id)` → customer, invoice, unit; TSAL1 asks `consignmentOf` before a sale.
- **TFIN6**: optional.
- **Part 55**: the stop of 4.6, if it is merged first.

## 11. Corrections

1. **TBUY1 also needs T15D** (D1). The gate cannot be tight without columns that only the system writes.
2. **TBUY2 needs TIP3 and TBUY1**, not TIP2: it reads sale prices (TIP3) and uses the package, ports and case of TBUY1.
3. **TBUY5 also needs TBUY1**: package, ports and the creation of units.
4. **TBUY4 keeps TSAL4** as the owner's plan has it, for the test against the real signature event. Its steps S01 to S06 use nothing of it.
5. Steps: 15, 13, 14, 12, 8 = 62 instead of 51. Added: isolation, review and measuring steps, the stop for all, the cut of the payment functions.
6. `docs/design/part-15.md` and `part-17.md` get, when TBUY3 merges, the two new function names in their section 10.
7. **A gap of the plan:** no track books the cost of a sold unit in the ledger (stock account to cost of goods sold). Until TIP3, TFIN5 or part 18 gets it, purchases of units are booked on the purchase account and the stock value is corrected at the end of the period by a manual entry.
8. The dealership build report lists the approval of a purchase as wave 1; nothing here depends on that order.

## 12. Scale and reliability (`autobuild/COORDINATION.md`, section 15)

| Question | Answer | KPI |
| --- | --- | --- |
| 5,000 tenants | No work for a tenant without the keys. With them: one short job per saved record, three schedules that read one partial index each. Large stocks: candidates by index, at most 2,000 units re-checked per answer (`truncated` says so), first fill in slices | KBUY5, KBUY12 |
| A job killed half-way or run twice | Intake: fixed id and fixed cost keys. Settlement: fixed document ids, a payment pair in one change. Consignment: compares dates, moves `ends_on` only from the value it read. Bill: share id as key. Matching: unique pair. Forecast outcome: writes only empty columns | KBUY3, KBUY8, KBUY9 |
| Cost for normal pages | No request and no statement added; the client gets nothing | KBUY11 |
| Off for one tenant | the feature key, 30 s | KBUY13 |
| Off for all | `moduleStops.set` with `buying`, 10 s, no deployment | KBUY13 |
| Market data down | value from own sales with the warning `market_unavailable`; nothing waits longer than 5 s | test of the adapter |

## 13. Worked examples (calculated by script; each is a test)

**13.1 Highest bid.** Expected price 200,000.00 incl. tax, costs 8,000 + 1,500 + 500, finance 6 % for 60 days, wanted margin 10 % = 20,000.00, floor 8 % = 16,000.00.

| Tax rule (25 %) | Highest bid | Tax | Finance | Margin | One öre more |
| --- | --- | --- | --- | --- | --- |
| on the margin | 160,520.98 | 7,895.80 | 1,583.22 | 20,000.00 | 19,999.99 |
| on the price, purchase net | 128,730.33 | 40,000.00 | 1,269.67 | 20,000.00 | 19,999.99 |
| none | 168,339.66 | 0.00 | 1,660.34 | 20,000.00 | 19,999.99 |

With tax on the margin, a price of 165,000.00 leaves 16,372.60 (8.19 %): above the highest bid, over the floor, no approval. 170,000.00 leaves 12,323.29 (6.16 %): approval, reason `below_floor`. After the approval of 170,000.00, agreeing on 170,000.01 is refused.

**13.2 Part payment.** Sale invoice 300,000.00 incl. tax. Old unit 120,000.00, its loan 45,000.00. Lines: lender 45,000.00, set-off 75,000.00, sum 120,000.00. The buyer still pays 225,000.00.
Entries: bill: debit purchases 120,000, credit payables 120,000. Lender: debit payables 45,000, credit bank 45,000. Set-off: debit other 75,000, credit receivables 75,000; debit payables 75,000, credit other 75,000. Payables 0, other 0, receivables 225,000.

**13.3 Loan larger than the value.** Value 120,000.00, loan 150,000.00. Seller's bill 120,000.00, paid to the lender. Lender's bill 30,000.00 on "Loan settlement", paid. Invoice to the seller 30,000.00. Bank −150,000, clearing 0, receivable from the seller 30,000.00: the balance due.
**Value larger than the sale:** 400,000.00 against 300,000.00, no loan: set-off 300,000.00, paid out 100,000.00.

**13.4 Value.** On 1 March 2027, minimum 5, no curve; sales: 10 Feb 101,500; 20 Jan 98,000; 15 Dec 104,000; 1 Nov 99,500; 1 Sep 110,000; 10 Aug 97,000; 1 Jul 180,000. The last lies 0.573 from the median, the limit is 0.156: left out. Value 101,500, range 98,000 to 104,000, six examples, confidence `low`.
**Demand:** 6 on sale, 9 sold in 45 days: 30.0 days of supply. Sold after 10, 20, 30, 40 days, still unsold after 25 and 50: expected 30 days. **Outlook:** 100,000 with a slope of −0.12 a year: 94,176 in half a year, 88,692 in a year.

**13.5 Consignment.** Start 10 January 2027, 45 days: last day 23 February; renewed: 9 April. Notice on 15 February: ends 1 March. Asked 160,000.00, sold for 150,000.00; commission 8 %, at least 10,000.00; costs for the owner 2,500.00; loan 40,000.00.
*Own name:* commission 12,000.00, return 135,500.00 (expected 144,700.00, difference −9,200.00): lender 40,000.00, owner 95,500.00.
*Owner's name, tax on the commission 25 %:* invoice 14,500.00 + 3,625.00 = 18,125.00, set off; lender 40,000.00; owner 91,875.00.

**13.6 Split.** 1,000.00 over three: 333.34, 333.33, 333.33. A credit of 333.33 gives back 111.11 each, the credit of the rest 222.23, 222.22, 222.22: zero. EUR 100.00 over seven at 11.4567 is SEK 1,145.67; converting each part would give 1,145.68; split by itself: five times 163.67 and two times 163.66.

## Inventory row → requirement → track

| Row | Acceptance check, neutral | Requirements | Track |
| --- | --- | --- | --- |
| 05.01 | Two buyers see who handles an offer and when the seller was contacted | Q49.5, Q49.6, Q49.13 | TBUY1 |
| 05.02 | Few examples give a visible warning and a typed value | Q49.21 to Q49.24 | TBUY2 |
| 05.03 | Another filter builds the set again and shows its size | Q49.25 | TBUY2 |
| 05.04 | The demand figure of a chosen period can be reproduced; accuracy is tracked | Q49.26 to Q49.28 | TBUY2 |
| 05.05 | An offer under the margin limit goes to the designated approver | Q49.1, Q49.7 to Q49.10 | TBUY1 |
| 05.06 | A refused case keeps decision, reason and responsible buyer | Q49.6, Q49.11, Q49.14 | TBUY1 |
| 05.07 | The signed part payment makes one intake record with the agreed value | Q49.12, Q49.41, Q49.44, Q49.45 | TBUY1, TBUY3 |
| 05.08 | A finished consignment shows proceeds and differences | Q49.61 to Q49.68 | TBUY4 |
| 05.09 | The units' shares add up to the supplier's bill | Q49.81 to Q49.85 | TBUY5 |
| 05.10 | A loan larger than the value gives the right balance due | Q49.41, Q49.46 to Q49.50 | TBUY3 |
