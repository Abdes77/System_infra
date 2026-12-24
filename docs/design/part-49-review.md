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

## Check of the repairs (Opus, high, an agent that did not see the work; 23 December 2026)

Read at `daab5e6c0`: design, six specs, catalog, shared lines; compared with design 53 (not yet repaired), design 15, `packages/country-packs`, `packages/tax`. Numbers recomputed by script.
**Result: 7 of 11 MUST right (M1, M3, M4, M6, M7, M9, M11); M2, M5, M8, M10 not yet.** All that is left is text; no new track or step.

| Finding | State | What is left |
| --- | --- | --- |
| M2 | **Open: two ways around the approval** | (a) **A typed value counts as a valuation.** `values.save` takes `typed { value, reason }`, the buyer has the right `value`, and `price_typed` and `no_value` ask only whether "a valuation is used" (D7); the upper end is then the buyer's own number, so `price_over_value` is silent too. A valuation with source `typed` must count as typed. Nothing says either that the valuation belongs to this case and its present profile and is not older than `calculationDays`; and a buyer who left sales out (`examples.exclude`) should appear among the reasons. (b) **`sale_tax_code`, new with S10, is chosen by the buyer and is no reason.** Example 13.1 with a price of 170,000.00: 12,323.29 needs approval; with a code without tax the margin is 18,323.29, over the floor of 16,000.00, no approval; with ordinary tax it is −21,676.71. Add a reason for a tax code other than the entity's default |
| M5 | **Open: the table is right, three doors beside it are not** | (a) `forecasts.accuracy` checks only the sale price of the unit, not the sales behind the valuation. Five valuations of one unit fill the "group of 5"; sale 100,000 and error −200 bp give the value 98,000, the price of one hidden sale. Count only valuations that `readValuation` gives the caller in full, and at least 5 different **units** per group. (b) `calculations.preview` answers `price_over_value` for any typed price and stores nothing: 30 calls find `high` exactly (104,000 in 13.4). Accept a valuation only if `readValuation` gives the caller its range, and show the reason without it only to the approver. (c) `outlook.prices` works from the slopes and has the right "as estimate": say that it needs the full answer of `readValuation`. Attack case 8 gets all three |
| M10 | **Open: `setPurchaseCost` cannot do what the specs ask of it** | D24 refuses every second `bill` or `share` and has no way to take a cost back. But Q49.84 replaces and credits shares of cost kind `purchase`, Q49.50 credits a settlement's bill and allows a second settlement (`-2`), Q49.12 and Q49.66 take the cost back. As written each ends in `purchase_cost_exists` or a cost that stays. Add `takeBackPurchaseCost(c, { purchaseId, sourceId })`, let the **same** source replace or lower its own amount, refuse only a different live bill or share. Also say: who takes the cost back on a posted credit note of the settlement's bill; what `allocate` does for a unit without a row in `buying_purchases`; that a bill with shares cannot be linked to a settlement; what "the entity does not use supplier bills" is read from |
| M8 | **Nearly: all sums right, posting and one amount open** | (a) Design 53, 4.0, has two phases: `check` before the document is written, `apply` after. If `consignment` writes the purchase in `apply`, the `check` of `margin` finds no facts and refuses the sale; design 53, 10.1, still says a consignment has no facts. State that TFIN5's `check` reads `consignmentPurchase` for a unit on consignment. (b) `owner_name`: say that the settlement's `value` and the owner's bill are the **proceeds** (150,000.00), not the return: 40,000 + 14,500 + 95,500. With the return the lines give the owner 81,000.00 |
| S8, D22 | New gaps | A price under the lowest needs the owner's consent, but `consent_file` is written by the system only and no procedure takes it. A credit note "takes all of it back": design 53 treats a price reduction as a part credit; only a full credit may undo the sale, a part credit calculates return and facts again |
| S1 | Partly | Two cases with one identifier have two locks, and the unit is made later by the job: a second `takeIn` in between finds no unit and makes another. Take a lock on the identifier and also look at cases in `taking_in` and `taken_in` |
| S10 | Taken, opened M2 (b) | see there |
| S12 | Partly | Catalog corrected; the specs still say that TBUY2S09 and TBUY3S03, S04, S05, S08 need nothing of part 48, though S09 follows TBUY2S05 and S08 follows S07 |
| M7 | Right, one trap | `findTaxCode` takes the first sales code of a category in pack order (`packages/country-packs/src/lookups.ts`). `NOSUPPLY` must stand **after** `O`, else services sold outside the EU print "Not a supply". One test |
| M6 | Right here | Design 53 and TFIN5 must follow: `marginSold` per purchase |
| M1 | Right | Origin on both rows, void and credit refused, one change, locks in one order; negative payments are possible only below zero open. No way found to undo one half |
| M3, M4, M9, M11 | Right | `cases.agree` should make `price` optional for kind `consignment` |
| S2 to S7, S9, S11, S13, S14 | Right | `loan_actual` (S2) has no procedure that takes it and no column for its paper |

**Same party, private person.** The proof through `saleOf` holds. Two sentences are missing: when the sale record names another contact, a confirmation cannot overrule it; and our own commission invoice (`owner_name`) is proven by the settlement that made it, because `saleOf` knows nothing of it and `same_party_by` has no value for it.

**The rule of 1 to 9.** The direct answer shows nothing. From 10 hidden sales on, D13 says too much: the rounding does **not** take away the price of the middle sale. Six of the seven prices of 13.4 stay as they are with three digits. In a simulation (10 hidden sales, prices in whole thousands, one new sale) a changed answer was exactly the new sale's price in 27 % of the cases. Either say that a price can appear but not whose, or, smaller and tight, give nothing as soon as one sale is hidden.

**Consignment, checked.** Three ways: 147,100 − 135,500, 120,000 − 108,400 and 11,600 + 2,900 of tax all leave 11,600.00; the owner gets 95,500.00, the lender 40,000.00; the settlement account ends at zero; a loan of 145,000 leaves the owner 9,500 in debt in every way. Two notes: a return **below** zero is not a loan difference. Sold for 10,000 with the minimum commission and 2,500 of costs, a `NOSUPPLY` invoice over 2,500 carries no tax, and the company keeps 10,500 in own name against 10,000 in the owner's name; bill it with tax. And "what we keep" counts the 2,500.00 of costs as gain: without them it is 9,600.00 (6.40 %, not 7.73 %), which is what the floor should see.

**Catalog.** Steps 17, 15, 16, 13, 9, 5 equal the outlines; every requirement has a step; no cycle; migration numbers inside the range. **TFIN13 exists in no catalog yet**, neither here nor on `fervent-bell-si90zv`: TBUY3 and TBUY4 cannot start until part 53 adds it. TBUY2S07 needs S05 (saved valuations), not only S02 and S04. The event `unit.received` holds only `unitId` here, class and branch too in design 50 (A48-50-1): name the same fields.

## Second repairs (by the designer, 23 December 2026)

| Finding | Repair | Where |
| --- | --- | --- |
| M2 | A typed valuation is a typed price; the server picks the valuation (this case, present profile, age); new reasons `examples_left_out`, `value_not_visible`, `tax_code_changed` | D4, D7, attack case 5, 13.1; Q49.7, Q49.8, Q49.24 |
| M5 | One hidden sale: no figure, no rounding; the same through accuracy (5 different units), outlook, `marketValueOf` and the reasons; without the right "needs approval" for every price. Residual, stated: the expected price stored in a calculation, for holders of `buying_margin` | D7, D13, D14, attack case 8, 13.4; Q49.24, Q49.27, Q49.28, Q49.32 |
| M8 | `check` and `apply` separated, TFIN5's `check` reads `consignmentPurchase`; settlement in the owner's name over the proceeds, with its lines | D21, D22, 13.5; Q49.66, Q49.67 |
| M10 | `takeBackPurchaseCost`; the same source replaces its own amount; credit notes, units without a row, linked bills and the setting `purchaseCostFrom` named | D23, D24; Q49.20, Q49.46, Q49.50, Q49.55, Q49.82 to Q49.84 |
| M7 | `NOSUPPLY` after `O`, with a test | D19; Q49.53 |
| S8, D22 | `consignments.consent`; only a full credit undoes the sale, a part credit calculates again | D22, 3.4; Q49.74 (new, in TBUY4S06) |
| S1 | Advisory lock on tenant and identifier in the change that takes in; cases in `taking_in` and `taken_in` and purchases without a unit are read | D10, 3.1; Q49.12, Q49.85 |
| S2, M9 | `settlements.setLoan` with a column for its paper; `price` optional for kind `consignment` | D18, 3.3, 4.2, 4.4; Q49.10, Q49.48 |
| Same party | A sale record that names another contact cannot be overruled; proof `settlement` for our own commission invoice | D17, 3.3; Q49.45 |
| Consignment | Return below zero billed with tax; what is kept without the owner's costs: 9,600.00 (6.40 %) | D21, 13.5; Q49.62 |
| S12, catalog | Assumptions as the catalog has them; TBUY2S07 after S05; fields of `unit.received` as in design 50 | specs; D10, A48-49-2 |

Open for a planner, in the specs under "For the planner of the track": a unit made by hand in part 48 beside the lock (TBUY1); TFIN5's `check`, a purchase at zero, tax on the owner's costs (TBUY4). With part 53: `marginSold` per purchase and TFIN13 in its catalog.

## Aligned with part 53 (by the designer, 23 December 2026)

| Point | Now | Where |
| --- | --- | --- |
| Supplier payments with an origin | T17I brings functions and columns (Q17.96, `1711`); `4943` is gone; TBUY3S03 holds the pair of payments and its tests | D17, 3.3, 10, 11; Q49.42, Q49.54 |
| A locked month | As soon as one of the two is locked, both halves are undone by counter-payment on one day (`reverseLinkedPayment`, `reverseLinkedSupplierPayment`) | D17, 4.4, attack case 12; Q49.50 |
| Payouts | `approvedBy`; line state `waiting`; reasons `not_sent`, `payee_changed`; `payout_reporting_rule` refuses the sending; method `card` | D20, 3.3, 4.4, 10; Q49.49 |
| Part credit of a consignment | No refusal any more; `consignmentPurchase` answers for a sold consignment; tax 2,740.00 as in design 53 | D22, 10, 13.5; Q49.66, Q49.74 |

## Fitted to part 48 (24 December 2026)

By the designer, against `docs/design/part-48.md` (sections 2, 3.2, 4, 10, 11, 14). No independent agent has looked at this round yet. Names in the sections above that differ from the design are those of their day.

| Point | What changed | Where |
| --- | --- | --- |
| Assumptions | All answered; the section says what is used, with the final names | design 10; the specs' "What it uses of part 48" |
| The module's layer | `templates/modules/buying/` with `module.json`: rank 20, requires nothing, unit fields under `when`; roles `buying_admin` (`for: 'admins'`), `buying_buyer`, `buying_approver`, `buying_finance`, `buying_stock`, rules only for our own types; so `split`, `value` and `purchase_cost` are actions on our types, no longer on the bill's or the unit's. `extensible` empty: a field of a pack on a case would stand outside the approval | design 4.2, 5, 10; Q49.3; TBUY1S03 |
| Section and words | `packages/industry-packs/src/{sections,words}/buying.ts`; read by the class; `searchLinks` are `outsideLink` | design 10; Q49.3, Q49.4, Q49.25 |
| D10, one change | `lockIdentifiers`, `lockUnits`, `receiveUnit`, purchase, costs and state in the change of `takeIn`; state `taking_in`, refusal `intake_running` and the column `identifier` of the purchases are gone; the job `buying.intake` is the safety net for arrivals | D3, D10, 3.1, 4.3; Q49.12, KBUY3 |
| Bought before it comes | `orderUnit`, state `ordered`, `cases.arrived`; nothing is paid or set off before arrival (`payBeforeArrival`, off); `createUnits` orders what is still to come | D10, 4.2, 4.4; Q49.12, Q49.44, Q49.46, Q49.49, Q49.85 |
| Found on the way | Part 48 lets any `receiveUnit` make an ordered unit arrive, so a second case could have taken the first one's unit: refused `already_ours`, with a test | D10, attack case 6; Q49.12 |
| D24, purchase cost | `setUnitPurchaseCost` keeps one per holding; we register as owner and decide the source; a purchase names its holding; `purchases.setCost` for a unit without case and bill, since people are refused on the unit's page. TBUY1's test now asks for one caller and one live entry | D24, 3.1, attack case 16; Q49.20; new step TBUY1S18 |
| Expected costs | The agreed price is one of them, because *over* is total less all expected; example 170,000.00 and −1,000.00 | D10, 13.1; Q49.12 |
| Consignment | Purchase cost on the `consigned` holding, where the sale period is; expected return as expected cost; a reader through `registerSaleNet` for the owner's name; the unit's page shows 9,600.00 in all three ways | D21, D22, 13.5; Q49.63, Q49.66, Q49.68, Q49.74 |
| Hidden prices | Absent is hidden (`price_hidden`), `null` is no price (`no_price`), never zero; periods by id; a sale that fell through (`undone`) is no sale | D12 to D14, 3.2; Q49.21, Q49.26, Q49.28, Q49.29, Q49.32 |
| Holding per line | Proposed, chosen, stored; a credit goes to the holding of its share | D23, 3.5; Q49.82 to Q49.84 |
| Taking back | Whole costs with `reverseUnitCost`: undone purchase, changed split, full credit. Bill costs in base currency as booked, else part 48 would convert a second time | D10, D23; Q49.12, Q49.83, Q49.84 |
| Panels | `buying.purchase` and `buying.value` on the unit, `buying.bill_split` on the supplier bill; no page of others is edited | "Screens"; Q49.19, Q49.36, Q49.88 |
| System writes on a type that is no document | TIP2, step 1, not TBUY1S02 | design 10; TBUY1S02 |
| Needs, hold, steps | Needs name the TIP tracks used; one hold sentence; TBUY1 has 19 steps (S18 purchase cost, S19 ports, settings, sweep and stop, taken out of S08 and S03); 77 in all | `part-49.json`; specs; design 11 |

Open, in TBUY1 and TBUY4 "For the planner of the track": a unit we know that is ordered again; released identifiers in `findUnits`; `packSection` before TIP4; the order of `registerSaleNet` readers.

## Second independent review, 24 December 2026

By an agent that did not see the work; the points about part 49, shortened. Nothing was run: none of the code exists yet. The reviewer recomputed the numbers of 13.1 and 13.4 to 13.6 and found them right.

- **M1.** A purchase row and the unit are locked in two orders (`setPurchaseCost` row first, the posting extensions unit first): deadlock between `buying.settlement.bill` and a credit note, also through the consignment's row; `marginSold` is asked without the unit locked.
- **M2.** The expected purchase cost of a consignment is wrong with full tax (144,700.00 instead of 115,760.00: expected margin −18,700.00) and after every sale (nobody replaces it: 400.00 instead of 9,600.00).
- **M3.** Full credit after the settlement: with the holder changed first, `back` is refused and the unit stays `sold` for good; a delivered unit comes back on a new holding while its 135,500.00 stay on the old one.
- **M4.** A draft bill has no way back, and a removed record's id stays taken, so `prepare` cannot make the documents again after a part credit; the settlement cannot be closed.
- **M5.** The bill of a settlement can be paid by hand or by the bank's file while its line stays `planned`; `send` then pays 95,500.00 a second time.
- **M9 (half).** No track connects `ports/pack.ts` to TIP4, so the packs' sections are never used.
- **S2.** Which of a settlement's two bills sets the purchase cost is not said; a sale in the owner's name has no purchase.
- **S3.** "Same amount and source writes nothing" leaves a cost that a person typed while the module was off.
- **S4.** `check` looks at the price only; a wrong tax code brings the loss that `activate` refuses.
- **S1, S9, S10** (part 53, with a line here). After a part credit the unit's page shows 18,960.00 instead of 8,960.00; a cover's own cost and the insurer's bill can both stand on the unit; a sale in the owner's name differs from the books without a name.

### Repairs (by the designer, 24 December 2026)

All accepted. No independent agent has looked at this round yet. The amounts of M2 and S1 were recomputed with a script for all three ways.

| Point | What changed | Where |
| --- | --- | --- |
| M1 | One order: case or consignment, purchase rows by id, `lockIdentifiers`, `lockUnits`, the rest; `consignment.check` takes it before `margin.check`; rows are read again under the locks; `marginSold` only after `lockUnits`; 20 callers at once | D10, D22, D24, 4.4, KBUY8; Q49.12, Q49.20, Q49.55, Q49.66, Q49.83 |
| M2 | Return less the tax we deduct; replaced at the sale and at a part credit, put back by a full one; both figures of `unitMargin` tested | D21, D22, 13.5; Q49.63, Q49.66, Q49.74, Q49.75 |
| M3 | `apply` calls `back` itself before the holder changes; for a delivered unit holder, holding and cost wait (`awaiting_return`) for `consignments.returned` or the job `buying.intake`; one test per state. New requirement and step, because S06 had grown too long | D22, 3.4, 4.2, 4.3; Q49.75, TBUY4S14 |
| M4 | A draft bill is removed by the system store in the same change; every document taken back gets a new id | D18, D22, 4.4; Q49.46, Q49.48, Q49.74 |
| M5 | `defineBillOwner` of T17I (`owned_bill`); `send` and `record` refuse `bill_paid_elsewhere`; three functions for the bank's file. Found on the way: a payout that has left while the bill was credited is kept and shown (`not_booked`) | D17, 4.4, attack case 17, 10; Q49.49, Q49.54 |
| M9 | TBUY5 needs TIP4; S02 connects the port, tested with two packs in one company | 4.3, 10, 11; Q49.89; `part-49.json` |
| S2 | Only `bill_id`, only where the settlement has a purchase | D24, 4.3; Q49.55 |
| S3 | Compared with the entry that stands in part 48 | D24; Q49.20 |
| S4 | `tax_code_of_way` | D22, attack case 13; Q49.66 |
| S1 | 8,960.00 in all three ways; our reader takes the commission that is left. TFIN5's reader is part 53's | 13.5; Q49.68, Q49.74 |
| S9 | `preview` shows a cost of kind `cover` that is there and offers to replace it | D23, 3.5; Q49.82, Q49.83, Q49.88 |
| S10 | Not compared, and said so; the words on the screen are TFIN12's | D22; Q49.68 |
| Part 57 | `latestCalculation` by case or holding, with `expected_price`, `tax` and `null` | 10 |
| Steps | TBUY4 has 14, the part 78 | 11; `part-49.json` |
