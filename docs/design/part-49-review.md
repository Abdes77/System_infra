# Review of the design of part 49: buying and intake

Independent agent (model Fable, high effort), 23 December 2026. It did not see the design being made. Read at commit `c249b8554`: `docs/design/part-49.md`, the specs TBUY1 to TBUY5, `autobuild/tracks/part-49.json` and the part's lines for the shared documents. Checked against the code on `main`, the branches `final-build-t15d` and `final-build-t18l`, and the designs of parts 12, 15, 17, 18, 46 and 55. Part 53 was still a draft; only what part 49 states about it was judged. Every number of section 13 was recomputed with a script.

Result: 11 MUST, 14 SHOULD. The part can be built after the MUST repairs. All of them are repairs of the documents; none needs a new track.

## MUST

**M1. One half of a set-off can be voided alone, and the amount paid out a second time.**
Place: design D17, 4.4 points 5 and 6; TBUY3 Q49.45, Q49.50, Q49.54.
Evidence: the two payments are ordinary rows of T15I and T17I. `docs/design/part-15.md:867` and `:884`: `invoicing.payments.void { id, reason }` needs only `pay` on the invoice; part 17 has the same for suppliers. The payment tables have no column that says where a payment came from (`part-15.md:498` to `506`).
Consequence: a person with `pay` voids the supplier half of the 75,000.00 of example 13.2 and records a bank payment instead. The seller's bill is paid in money, the sale invoice stays reduced by 75,000.00. "Both payments of a set-off or none" (KBUY8) holds only inside `reverseLine`. The same hole opens when the sale invoice is credited while the set-off stands on it.
Repair: the `…InChange` functions take an origin (`{ kind: 'buying_settlement_line', id }`), stored on both payment rows (two nullable columns, migration 4943). `voidPayment`, `voidSupplierPayment` and a credit of the invoice refuse a payment with an origin (`linked_payment`) unless the caller is `reverseLine`. Attack case 11 gets these three cases.

**M2. The approval can be stepped around with the buyer's own figures.**
Place: D4, D5, D6, D7, 4.2 (settings); TBUY1 Q49.7, Q49.8, Q49.10.
Evidence: (a) D4 lists the floor, the wanted margin, the finance rate and days as input of a calculation; D6 lets a person change every default; D7 has no reason for a changed floor or finance figure. A floor typed as 0 never gives `below_floor`. (b) D7 says `no_value` fires "only when the setting asks for a valuation"; the settings of 4.2 hold no such setting, and `price_over_value` needs a saved valuation. So a typed expected price is checked by nothing. (c) The first assumptions are 0 for every cost, so `cost_under_default` cannot fire. (d) `own_use`: the buyer types the budget that decides whether approval is needed. (e) `amountLimit` has no default and is checked only from a stored calculation; with `calculationRequired` off a case without a calculation passes at any price. (f) A loan larger than the value makes the company pay out more than the approved price (13.3: 150,000.00 against 120,000.00) and is no reason.
Consequence: in a new company the only live reason is `below_floor`, computed from figures the buyer typed. Row 05.05 is met in the test and not in use.
Repair: floor, amount limit and the percentages are read from the settings at `save`, never from the input. A lowered finance rate or days counts like a lowered cost. Add the setting `valueRequired` (default: on when `buying.valuation` is on) and the reasons `price_typed` (expected price or budget typed while no valuation is used, above an amount in the settings), `loan_over_value`. `assertCovered` checks `amountLimit` against the price itself, also without a calculation.

**M3. After the agreement the case can still be changed, and what the signature covers is not defined.**
Place: D9, D10, 3.1 (`4900`, `4901`), 3.3 (`4942`); TBUY1 Q49.10, Q49.12; TBUY3 Q49.43, Q49.44.
Evidence: `buying_guard` takes "frozen columns" and "open states", but 3.1 names neither for the case. The subject hash is checked only in `offer` and `agree`. The content of `terms_hash` is written nowhere. The loan fields of `4942` are plain columns changed with `records.update` (TBUY3, "Screens for later"). The identifier of the thing is not in the subject hash.
Consequence: after approval and agreement, also after the signature, somebody changes the seller, the tax status, the identifier or the loan. Intake writes the purchase facts and `prepare` pays the party that stands there then. The approval and the signed terms covered something else.
Repair: 3.1 lists the frozen columns of `rt_buying_case` (every input of the subject hash, `identifier`, `asked_price`, the eight columns of `4942`) with the open states `open` and `offered`. D9 adds `identifier` to the subject hash. D10 defines `terms_hash` (subject hash, identifier, agreed price and currency, loan fields, what it pays for); `takeIn` and `settlements.prepare` compute it again and refuse with `terms_differ`.

**M4. A payout line is not tied to the party of the settlement, and part of the lender's money has no line.**
Place: D18, D20, 4.4 points 3 to 5, 13.3; TBUY3 Q49.41, Q49.47, Q49.49, Q49.51.
Evidence: `approve` checks "payees verified". No sentence says that the payee of a `to_seller` line must belong to the settlement's party, or that of a `to_lender` line to the lender. In 13.3 the lender gets 150,000.00, but `settle` gives lines that add up to the value: 120,000.00. The other 30,000.00 is "paid" on the lender's bill by no line.
Consequence: any verified payee of the tenant can receive the seller's money. And 30,000.00 leaves without payee check, approval, `lines_hash`, statement or `reverseLine`.
Repair: `setLines` and `approve` refuse `payee_of_other_party`. The settlement gets lines for the lender's bill too: `checkLines` demands lines on the seller's bill = value and lines on the lender's bill = shortfall. KBUY8 measures both sums.

**M5. A saved valuation shows sale prices to people who may not see them.**
Place: D13, 3.2 (`4920`), 4.2 (`values.save`, `forecasts.accuracy`), section 10 (`marketValueOf`); TBUY2 Q49.24, Q49.28, Q49.32.
Evidence: without a curve the value and the range are sale prices of single units. In 13.4 the value 101,500 is the sale of 10 February, 98,000 that of 20 January, 104,000 that of 15 December (recomputed). The row is a record; whoever may read it sees these numbers, whatever units they may read. `sold_price` is the unit's real sale price written by a job into every earlier valuation, although D13 says "no price is copied". `marketValueOf` hands the saved row to part 57.
Consequence: a person of another branch, or one from whom the sale price is hidden on the unit, reads prices through the valuation, the list, the export, the report and the assistant. This breaks the rule of `CLAUDE.md` on copies of record data and the design's own sentence in D13.
Repair: drop `sold_price` and `forecast_price`; keep `error_bp` and `horizon_days`. The numbers of a saved valuation (`value`, `low`, `high`, slopes) are given out only by a procedure that first re-checks the stored example ids and the price field with the reader's store; else `price_hidden`. In the record they are hidden from every role, so the generic ways out carry none of them. `marketValueOf` and `latestCalculation` do the same re-check. Attack case 7 gets "saved by A, read by B".

**M6. The purchase facts hold one row per unit for ever.**
Place: 3.1 (`4905`: key `(tenant_id, unit_id)`), section 10 (`purchaseFactsOf`); TBUY1 Q49.12; TBUY3 Q49.55.
Evidence: the facts "are written once and replaced only while no margin line exists".
Consequence: a unit that was bought, sold and comes back (a later part payment, a buy-back) cannot get the facts of its second purchase: the first sale left a margin line. The second sale is then taxed with the first purchase price or not on the margin at all.
Repair: key `(tenant_id, unit_id, case_id)`; `purchaseFactsOf` gives the newest row that is not withdrawn; the row of an ended ownership is kept. Tell part 53 that `marginSold` must answer per purchase, not per unit.

**M7. The documents "outside the scope of tax" have no tax code, no item and no account.**
Place: D18, D22, 13.3, 13.5; TBUY3 Q49.48, Q49.53; TBUY4 Q49.67.
Evidence: the design adds one purchase code (`PNOTAX`). The invoice of the difference to the seller, and in `owner_name` the buyer's document, are sales. The Swedish pack has one sales code of category O, `O`, with the printed text "Supply outside Sweden, not subject to Swedish VAT" (`packages/country-packs/packs/se/tax.json`), and box 40 of the report sums every sales base of category O (`reports.json`). Only the kind of the account keeps the amount out of the box (`vatRoleOf`, branch `final-build-t18l`, `packages/server/src/ledger/lines.ts:119`). No setting, record or account role names the item "Loan settlement" or the item of the purchase line of an own receipt. In `owner_name` the buyer's document is a T15I invoice whose seller fields are copied from the company (system columns, `1512_invoicing_tables.sql:115`); nothing can name the owner as the seller.
Consequence: the planner must invent the item, the account and the code. A wrong legal text is printed on a document to a private person in Sweden. A company whose item points at an income account reports the amounts in box 40. The buyer of a unit sold "in the owner's name" gets an invoice that names the company as the seller.
Repair: Q49.53 adds a sales code beside `PNOTAX`, both with their source. Two settings name the items (`buying.settlementItem`, `buying.purchaseItem`); `prepare` refuses `item_missing`, and refuses a settlement item whose two accounts differ or are not balance accounts. A test shows that none of these documents reaches a box of the tax report. `owner_name` stays off in every pack until TBUY4S02 has read what the buyer's document must state and the invoice can state it.

**M8. Consignment: tax inside or on top of the commission is not decided, and `own_name` loses money without the margin rule.**
Place: D21, D22, 13.5; TBUY4 Q49.62, Q49.63, Q49.67, Q49.69.
Evidence, recomputed: with the same "8 %" the owner gets 95,500.00 in `own_name` and 91,875.00 in `owner_name`, because in one the tax is inside the commission and in the other on top. No sentence says which is meant. Q49.69: until TFIN5 an `own_name` sale "carries ordinary tax" with a warning. Then the sale of 150,000.00 holds 30,000.00 of tax, the owner gets 135,500.00, the company is left with −15,500.00, while the statement shows a commission of 12,000.00. With the margin rule the tax is 2,900.00. The facts for that rule are written at `consignmentSold`, after the sale document exists, so the sale cannot be taxed on the margin when it is posted.
Consequence: a wrong statement and a loss on every such sale.
Repair: one sentence and one test per mode: commission, minimum, fixed amounts and owner's costs are amounts including tax (a private owner is told one price). `own_name` cannot be activated while the margin rule is missing for the entity's country. Section 10 adds `consignmentPurchase(ctx, unitId, salePrice)`, which gives the owner's return and the facts before the sale is posted; they are written in the change that posts the sale.

**M9. A case of kind `consignment` has no way through TBUY1.**
Place: D9, D10, 3.1; TBUY1 Q49.10, Q49.12; TBUY4 "Where the track starts".
Evidence: TBUY4 starts from "a case of kind `consignment`, intake (the unit exists, its ownership period names the owner)". TBUY1's spec does not hold the word. Its gate wants a calculation with basis `resale` or `own_use` and a price; its intake writes purchase facts and expected costs and starts the company's ownership.
Consequence: the planner of TBUY1 builds an intake that makes a consigned unit the company's own, against D21, or TBUY4 finds nothing to start from.
Repair: Q49.10: for kind `consignment` the gate needs no calculation and no price. Q49.12: intake of that kind starts an ownership period of the owner, writes no facts and no cost. One test each. D10 says that one signature event may carry the case and the consignment as two subjects, and in which order they are handled.

**M10. The purchase cost of a unit can be written twice, and two parallel tracks build the same job.**
Place: D23, 4.3 (`buying.bill`); TBUY3 Q49.55 and step S10; TBUY5 Q49.82, Q49.83 and step S04.
Evidence: TBUY3S10 and TBUY5S04 both produce `buying.bill`; neither track needs the other (`part-49.json`). TBUY3 writes the cost of a settlement's bill with the key `purchase:<caseId>`. TBUY5 lets any bill be split, with the key `bill:<share id>`. Nothing refuses a split of a settlement's bill, or of a bill whose units were taken in with `cost_by = 'case'`.
Consequence: the same 120,000.00 stands twice in the unit's cost; margin, margin tax and figures are wrong. At the merge the second track finds a job of its name.
Repair: two jobs (`buying.bill.purchase` in TBUY3, `buying.bill.shares` in TBUY5). `bills.allocate` refuses a bill that belongs to a settlement (`bill_of_settlement`); linking a bill to a case with `cost_by = 'case'` first takes the case's cost back. KBUY8 and the bill suite check "one purchase cost per unit and purchase".

**M11. A private seller's bank and identity data can never be erased.**
Place: D20, 3.3 (`4940`); TBUY3 Q49.42, Q49.51.
Evidence: account, holder and identity number are frozen "even with the system switch". The platform erases a person by clearing the fields through the store (`docs/design/part-12.md:455` to `459`). The line for the lawyer asks how long an identity number may be kept; nothing can delete it afterwards.
Consequence: an erasure request or the end of the keeping time cannot be carried out without a migration.
Repair: the trigger allows one change of these columns: to empty, when the payee is `replaced` or `blocked` and no `planned` line names it. The fields carry the tag `personal`. A test erases a payee and shows that recorded lines keep their fingerprint.

## SHOULD

**S1. Intake fixes the unit's id before it looks for an existing unit** (D10, Q49.12). `takeIn` writes the facts under the new id; the job may then link an older unit with the same identifier. The facts stay under an id that never becomes a unit. Do the search by identifier inside `takeIn`. Say what is checked for a `unitId` the caller gives (read right, not on consignment, not already ours), and what happens to two open cases with one identifier.

**S2. Gaps in the settlement** (4.4, Q49.46 to Q49.52). No state of the case is named for `prepare`. Nothing says what happens when `loan_actual` arrives after the documents are posted, or how a reversed line is planned again. A second settlement of a case uses the case number again as the supplier's number, which is unique per entity, supplier and kind (`part-17.md:612`). A company with `require_order` on cannot post an own receipt (`part-17.md:271`). D17 says payout works in the United States; D19 and Q49.52 refuse it without `buying.ownReceipt`, and Q49.53 does not say whether the US pack gets it.

**S3. The payout sender is not a contract yet** (section 10, `ports/payout.ts`). The draft of part 53 moved it to TFIN10 and lets a successful payout call `recordSupplierPaymentInChange` itself; part 49's `record` writes the same payment. Fix one writer (part 49, with the line id as the key) and add the line states `sending` and `unknown` now.

**S4. The credit rule** (D16, Q49.84). A credit that belongs to one returned unit is spread over all units of the line; allow a plan on the credit note's line, with the cumulative rule as default. The rule can also raise a unit's cost: weights 1, 3, 3, credited 0.03 gives 0.01 each, one more 0.01 gives 0.00, 0.02, 0.02, so the first unit gets −0.01 (found by search). Say that this is accepted, and test it.

**S5. Limits of a value contradict each other** (D13, 3.2, section 12, KBUY5, KBUY6). At most 2,000 units are re-checked, at most 400 example ids are stored, and every stored value must be reproduced. The slopes over all pairs of 2,000 examples took 528 ms in Node here, before any read, against 500 ms for the whole answer. Cap the examples of `estimateValue` at 400. Say that a value is reproduced only while the sales are unchanged and for a reader with the same rights.

**S6. Small ways out around the store** (D11, D13, Q49.13, Q49.14, Q49.25, Q49.30). A filter on a profile column of `buying_examples` works although the unit field behind it may be hidden from the caller, and `size` then answers it. The count of `new` pairs and the notice `buying.match` reach a person who may not read the case. `refusals` should say that it uses `store.totals`. Say what a market query may hold: profile and the first characters of the postal code; never identifier, seller or company.

**S7. Three things are built by "whoever comes first"** (4.6, section 10). `platform.module_stops` is `4904` here and `5504` in part 55 (`part-55.md:254`, TRNT2 Q55.21), with a function `module_stop_set` that only part 55 names. `packages/tax/src/margin.ts` is created by TBUY1 or TFIN5. `typed-tables/buying.ts`, `settings.ts` and the pack's `buying` section are changed by TBUY2, TBUY3 and TBUY5 at the same time. Tracks on separate branches cannot "look first". Give each to one track: the stop to TBUY1S05 with part 55's full shape.

**S8. Two consignment rules** (D21, Q49.65, Q49.66). "Notice ends it on X + 14, whatever the term" lengthens an agreement that does not renew (13.5: last day 23 February, notice on 15 February ends 1 March) and lets either side leave a 45-day term after 14 days; say that this is meant, or end at the earlier day. `consignmentSold` refuses a price under the lowest price after the sale exists; refuse in `consignmentOf` and only record afterwards.

**S9. Details of the gate** (D8, D9). The responsible person may be the only approver when a colleague saved and submitted. A later step of the workflow that fails turns a given approval into `failed`. `startRun` also skips at the monthly run limit and in read-only state (`packages/server/src/workflows/runs.ts:395` to `426`); that needs its own code, not `no_approval_workflow`. The template's approver role has no name. Nothing says in which states a case or a consignment may be deleted.

**S10. Tax in the calculation** (D4). "The rate is read from the pack" does not say which code; take the entity's default sales code or a code chosen on the case, never the standard rate by itself. The amount of tax on the margin should come from part 53's `marginTax`, passed in, so that there is one formula.

**S11. Indexes and sweeps** (3.1 to 3.4, section 12, KBUY12). The sweeps for waiting approvals and planned shares, the valuations of a unit and the payees of a party have no index. With the keys on, 5,000 tenants get about 50,000 empty scheduled jobs an hour; KBUY12 measures one schedule of four.

**S12. Assumption A48-49-1 is larger than "the files move"** (section 10). A tenant has one template today (`docs/contracts/configuration.md:41`) and only a template layer brings a type on a typed table (4.2 of that contract, branch `final-build-t15d`). Until part 48 gives a second layer, no existing tenant and not the second example company can get these types. Say so. The lists of steps that need nothing of part 48 name steps whose earlier steps do (TBUY1S07 after S06, S04, S03).

**S13. Payee data** (D20). A plain hash of an account can be guessed back; use a keyed hash or tag the fingerprint `bank`. A cash line has no limit: add cash payouts and identity checks under money-laundering rules to the lawyer's line (not checked against a source by this review).

**S14. Purchase facts, small points** (Q49.12, Q49.85). The case knows `unknown` and `deductible`; `PurchaseFacts` knows `none`, `margin_scheme`, `normal`. Write the mapping (unknown: no facts). `bills.createUnits` writes no facts although D10 says a unit of ours never exists without them.

## Checked and right

- Every number of 13.1 to 13.6 equals the script's: three highest bids and "one öre more", 16,372.60 and 12,323.29, the value 101,500 with its range and the limit 0.156, 30.0 days, the Kaplan-Meier median 30, 94,176 and 88,692, the consignment dates and amounts, the splits. The margin never rises with the price.
- The entries of 13.2 and 13.3 balance; `other_payment` and the clearing account end at zero, the receivable is 30,000.00.
- Method `other` uses the role `other_payment` on both sides (`packages/ledger/src/rules/payment.ts:23`, `part-17.md:1142`); Sweden 1680, United States 1060.
- `startRun(db, tx, …)` runs inside a caller's change; only an assignee decides; the event is `approval.decide` (`approvals.ts:265`).
- `rows: 'system'`, `system`, `mapAll`, `erp.document_write` and `DOCUMENT_SYSTEM_COLUMN` exist on `final-build-t15d`.
- Migration blocks do not overlap; none depends on a higher part; `needs` and step counts (62) agree between catalog, design and specs.
- No platform table but the stop; market answers are kept per tenant; no figure is made of several tenants.
- `ibantools` 4.5.4 is "MIT or MPL-2.0" on the registry.
- All ten inventory rows have requirements and steps. The six open questions are plain, each with a default, and block nothing.
- Fable is named only for the review steps; nothing builds on it.

## Not checked

- Parts 48 and 52 have no design. Part 53 was an uncommitted draft; only its sections 10.1 and 4.9 were compared, as they stood at 18:01 UTC.
- T15I, T17I, T18A and T17L are not built; their designs were taken as given.
- Swedish and US tax law, bookkeeping law and personal-data law against their sources. The design sends these to steps TBUY3S04 and TBUY4S02 and to the accountant; that is right, and M7 and M8 add to their list.
- The e-invoice rules for a document of category O; the performance targets other than the one in S5; the model tier of every step.
- Order 75, point 5 (designs of parts 49 to 57 wait for the design of part 48 in the lane): a matter for the chain, not for this review.

## Repairs (by the designer, 23 December 2026)

| Finding | Repair | Where |
| --- | --- | --- |
| M1 | Both payments carry the settlement line as origin (`4943`); voiding one half, or a credit that brings a document under its linked payments, answers `linked_payment` | D17, 3.3, 4.4, attack case 12; Q49.50, Q49.54 |
| M2 | Floor, limits and percentages come from the settings only; reasons `price_typed`, `no_assumptions`, `loan_over_value`; `valueRequired`; empty limits count as 0; the gate checks the limit against the price and the loan | D6, D7, D9; Q49.7, Q49.8, Q49.10 |
| M3 | Frozen columns and open states listed, identifier and loan in the subject hash, `terms_hash` defined and compared at intake and `prepare` | D9, D10, 3.1, 3.3; Q49.2, Q49.12, Q49.46 |
| M4 | Payee must be of the settlement's party or the lender; the lender's bill has lines of its own; both sums checked | D18, D20, 4.4, 13.3; Q49.41, Q49.47 |
| M5 | Valuations are a module table, not a record; price of the sale no longer stored; `readValuation` re-checks for the reader; 1 to 9 hidden sales: nothing, 10 or more: rounded value only | D13, D14, 3.2, attack case 8; Q49.24, Q49.28, Q49.32 |
| M6 | One row per purchase (`buying_purchases`); newest that is not withdrawn counts; part 53 is asked for `marginSold` per purchase | D24, 3.1, 10; Q49.20 |
| M7 | Second code `NOSUPPLY` beside `PNOTAX`; settings name the items, `item_missing` and `item_accounts`; test on the tax report; `owner_name` off in every pack at first | D18, D19, D21; Q49.46, Q49.48, Q49.53, Q49.69 |
| M8 | Commission and costs include tax; one pack rule per way of selling; no activation without the rule or at a loss; facts written in the change that posts the sale; example per way: 11,600.00 kept; TBUY4 needs TFIN5 | D21, D22, 13.5; Q49.62, Q49.64, Q49.66 |
| M9 | Kind `consignment` passes the gate without calculation; intake without purchase and cost; order of two subjects in one signature | D9, D10; Q49.10, Q49.12, Q49.64 |
| M10 | One writer of the purchase cost with one lock per purchase; two jobs with two names and owners; the bill of a settlement cannot be split | D23, D24, 4.3; Q49.20, Q49.55, Q49.82, Q49.83 |
| M11 | The trigger allows emptying a replaced or blocked payee; tag `personal`; salted fingerprint stays | D20, 3.3; Q49.51 |
| S1 | Search by identifier inside `takeIn`; checks for a given unit; second case with one identifier refused | D10; Q49.4, Q49.12 |
| S2 | State for `prepare`, late figure of the lender, reversed lines, receipt number `-2`, `order_required`, no own receipt in the United States | D18, D19, 4.4; Q49.46 to Q49.50 |
| S3 | Part 49 alone writes the payment; states `sending` and `unknown`; `payoutResult` | 4.4, 10; Q49.49 |
| S4 | A credit note can have its own plan; the move of −0.01 is accepted and tested | D16, 13.6; Q49.84 |
| S5 | At most 400 sales per value; reproduction defined for unchanged sales and equal rights | D12, 9, 12; Q49.22, Q49.24 |
| S6 | `field_hidden`; notice and counts only for readable cases; refusals are report blocks on the store, the procedure is dropped; content of a market query stated | D11, D13, D15, 4.2; Q49.13, Q49.14, Q49.25, Q49.30 |
| S7 | The stop is TBUY6; `margin.ts` is created by TBUY1S01; one file per track for typed tables and settings; the pack section by TBUY3S04 | 3, 4.1, 4.6 |
| S8 | Without renewal the earlier day counts; leaving within the term is meant; the lowest price is checked before the sale and at posting | D21, D22, 13.5; Q49.61, Q49.66 |
| S9 | The responsible person cannot be the only approver; the module's workflow has no step after the approval, a company's own failing step still gives `failed` (kept, it is the safe side); own code for a skipped start; role `purchase_approver`; states for deleting | D3, D8, D21; Q49.4, Q49.9 |
| S10 | Tax code of the case or the entity's default; `marginTax` passed in | D4; Q49.1, Q49.7 |
| S11 | One hourly sweep instead of four schedules; partial indexes added; KBUY12 measures the sweep | 3, 4.3, 9; Q49.15 |
| S12 | A48-49-1 says what happens without it; lists of steps without part 48 corrected | 10; `part-49.json` |
| S13 | Salted fingerprint, tagged `bank`; cash off until an amount is set; lawyer's line | D20; Q49.47, shared lines |
| S14 | Mapping of the tax status; `createUnits` writes purchase and facts | 3.1; Q49.12, Q49.85 |
