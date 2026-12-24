# Review of the design of part 55: rental and storage

Reviewed by an independent agent that did not see the design being made (model Fable, high effort, 23 December 2026). Read at commit `2f0aba085`: `docs/design/part-55.md`, `autobuild/specs/TRNT1` to `TRNT6`, `autobuild/tracks/part-55.json` and the part's lines for shared documents. Checked against `main`, the branches `final-build-t15d` (at `2f92b16ce`) and `final-build-t15i` (at `df7ac8a90`), `docs/design/part-15.md` and `part-16.md`, and the catalogs of parts 48, 50, 52 and 54. Every example of design section 4 was recomputed by a script of my own; all of them are right. The numbers in the findings come from the same script.

Counts: 7 MUST, 15 SHOULD. After the repairs the part can be built.

## MUST

**M1. Rent by the cheapest cover cannot be settled through the engine.**
Place: design D14, D17, E3, 5.1 (`unused`, `settleBilling`, `makeBill`); TRNT2 Q55.3, Q55.18; TRNT3 Q55.70, Q55.71.
What is wrong: the engine knows one way to find unused rent: `amount × days / full days` (D5, Q55.3). A rental priced by cover is billed with the rule `whole` (Q55.37), and E3 asks for another sum. Booked 10 days (280.00), back after 8: E3 says credit 80.00; the engine's days give 280 × 2/10 = **56.00**. Booked 8, extended to 10 (two periods, 200.00 and 80.00), back after 6: E3 gives 120.00; the engine gives 50.00 + 80.00 = **130.00**. `settleBilling` takes only `{ id, usedTo }`, `BillInput` of `makeBill` is defined nowhere, so TRNT3 has no way to hand in the amount it calculated with `@erp/rental`. Q55.38 also asks for a second period of 80.00 without saying how the engine gets that amount (its line still says 200.00 per period).
Consequence: the builder of TRNT3 must invent an interface of TRNT2, or the credit note is wrong by 24.00 and 10.00 in the two cases above.
Smallest repair: define `BillInput`. `settleBilling` and `makeBill` accept, per period, the used net amount from the caller (`used: { periodFrom, net }[]`); the engine credits `billed − used − already credited`, never more than the posted line, newest period first. Lines of a `whole` rental get `proration: 'none'`. Say in Q55.38 that an extension ends the old line at the old end and adds a line with the difference (`changeBillingLines`) in the same change as `setBillingEnd`. Add the two cases above to Q55.2.

**M2. The final bill and the rule for "to decide" do not fit together, in two cases.**
Place: design D7, D17, 5.4; TRNT2 Q55.16, Q55.18; TRNT3 Q55.70, Q55.74 and "Decisions taken by default".
(a) D17: "If the running period's invoice is still a draft, the final bill asks to delete it first; the used days are then on the closing invoice." But a deleted draft makes the period "to decide" (D7), and `finalBill.make` refuses `to_decide` (5.4). The person can only get on with `recurring.bill.make` (a new draft, then `open_draft`, then posting, then a credit note) or with `periods.skip`. After `skip` the used days are billed by nobody.
(b) A period that the final bill credits in full becomes "to decide". T15I sets the invoice to `reversed` when it is fully credited (`docs/design/part-15.md` line 859), and D7 reads nothing but that status. It happens whenever the next period was billed ahead (`lead_days`) and the unit comes back before it starts, and when a storage agreement ends before a billed season. The rental cannot be closed ("cannot be closed while it has an entry", D7), and the list offers to bill a period that lies after the end.
Consequence: a contradiction the planner must settle; in (a) rent that is never billed, in (b) closed work that asks for a decision and invites a second bill.
Smallest repair: `finalBill.make` refuses only `open_draft`; periods "to decide" of its own billing agreement are taken by `makeBill` in the same transaction (used part on the closing invoice), as D17 says. In D7 add the row "credited by the engine's own settlement (`credit_invoice_id` is posted and `credited_from` is set): settled, nothing to do". One test for each case.

**M3. A second change in a period that is already billed is charged twice.**
Place: design D6, E2, 5.1 `adjust(billed, lines, p)`; TRNT2 Q55.14.
What is wrong: D6 says the adjustment is "new amount minus the engine's own old amount", and the old amount is `calc` of the period row. Nothing says that an earlier adjustment of the same period counts. April at 600.00, 750.00 from the 11th (+100.00, as E2), then 800.00 from the 21st: the right total is 716.67, so the second adjustment must be +16.67. Measured against `calc` it is +116.67, and the customer pays **216.67** more instead of 116.67.
Consequence: double billing after two changes of price in one period; it also happens when a change is entered and then corrected.
Smallest repair: one sentence in D6 and Q55.14: the adjustment of a line is `new amount − (calc + every adjustment of that period and line that is not waived)`. Add the case to E2 and to the generator of KRS2 (two and three changes in one period, one of them back to the first price: the sum is 0).

**M4. The key "one thing is charged once" cannot hold what three requirements need.**
Place: design 3.1 (`recurring_charges`, unique `(tenant_id, source_type_id, source_id, source_part)`); TRNT2 Q55.14, Q55.15; TRNT6 Q55.50, Q55.57; TRNT3 Q55.73.
What is wrong: `addCharge` answers the old row when the source is known (`created: false`).
- Q55.14 wants one adjustment "per line" for "each billed period", with `source_part` = the change's id. Two lines or two periods of one change have the same key.
- Q55.50 lets a person change a decision while the charge is pending: "the old charge is waived", and a new one is needed for the same bill line. The key refuses it, or `addCharge` hands back the waived one. The same after `cost_credited` (Q55.57).
- Q55.73: after `finalBill.void` "the charges return to pending; making it again gives a new settlement". A final bill is voided because something was wrong (a reading, a damage). The second `addCharge` for usage finds the old charge with the old amount.
Consequence: a change makes one adjustment instead of four; a corrected decision or a corrected final bill bills the old amount, or fails.
Smallest repair: say what `source_part` holds in each use: `<change id>:<line id>:<period_from>` for adjustments; the decision's `version` for costs passed on; the settlement id for usage, delay and damage. On `void` the charges of that settlement are waived (reason `void`), not set back to pending.

**M5. Charges on a draft that has no period are lost when the draft is deleted.**
Place: design D7 ("its charges wait with it"), 3.1 (`state` of a charge is stored), 5.1 (`recurring.periods.list { decide: true }`, `recurring.bill.make { periods, charges }`); TRNT6 Q55.50, Q55.56.
What is wrong: D7 reads the state of a *period* from its invoice. A charge keeps a stored `billed` and an `invoice_id`. A draft made by `recurring.bill.make` from charges alone (a customer without an agreement, TRNT6 "Where the track starts") has no period row. When a person deletes that draft, or credits its invoice in full, nothing lists the charges: the list "to decide" holds periods only. TRNT6 then answers `already_billed` for the line, so it cannot be decided again either. `charges.reopen` exists, but nothing tells anyone to use it.
Consequence: a cost that was marked billable is billed to nobody, silently. The sentence "nothing disappears" (D7) is not true for charges.
Smallest repair: the state of a charge is read like that of a period: `billed` with an invoice that is gone or `reversed` counts as "to decide". `recurring.charges.list { decide: true }` shows them, `recurring.bill.make` takes them, and TRNT6's `already_billed` looks at the same state. One test: charge-only draft, deleted, the charge is on the list and on the next draft once.

**M6. One set per place can be broken through the place's own setting.**
Place: design D21, 3.5 (`rt_storage_placement.exclusive`, unique `(tenant_id, place_id) where ended_at is null and exclusive`); TRNT4 Q55.84, Q55.85.
What is wrong: `exclusive` is written on the stay when it begins, and "rows are ended, never changed" (D21). Q55.84 allows `holds` to go from `many` to `one` while one set stands there ("cannot go to `one` while two sets stand there"). That stay keeps `exclusive = false`. The next set gets `exclusive = true` and is alone in the unique index, so the database accepts it: two sets in a place that holds one. There is a race as well: `holds` is changed through the record store (Q55.84: "create, rename and move through the record store"), which takes none of the locks of `storage/writes.ts`; a `move` that read `many` and a change to `one` can both commit.
Consequence: row 15.04 ("enforce one set per place") fails, and KRS7 does not see it, because it never changes `holds`.
Smallest repair: every write of a stay locks the place row (`for update`) and reads `holds` and `blocked` after the lock. `holds` and `blocked` become system columns changed only by `storage.places.setHolds` in `writes.ts`, which takes the same lock; on a change to `one` it ends the live stay and opens it again with `exclusive = true` in the same change (reason `release` or a new reason). Add to KRS7: `holds` switched during the moves.

**M7. TRNT4 and TRNT5 use tracks they do not need in the catalog.**
Place: `autobuild/tracks/part-55.json`; TRNT4 Q55.81, step TRNT4S01, TRNT4S11; TRNT5 Q55.116, design D26.
What is wrong: Q55.81 proves "never sold, never valued" against the merged TSAL1 and TIP3, and says the track "does not close before it is repaired". TRNT4 needs only TIP6 and T16C; these bring TIP2 but not TSAL1 and not TIP3 (`autobuild/tracks/part-48.json`, `part-52.json`). TRNT5 holds a set "through TSAL1" (Q55.116, D26); its needs (TRNT2, TRNT4, TWRK1, TSAL2, TSAL4) do not bring TSAL1 either.
Consequence: TRNT4 can be started and cannot be closed; its proof of row 15.01 would run against stand-ins only. TRNT5 would be released without the hold it calls.
Smallest repair: add `TSAL1` and `TIP3` to the needs of TRNT4, and `TSAL1` to the needs of TRNT5. Or move the two neighbour tests of Q55.81 to TRNT5 and add `TSAL1` there only.

## SHOULD

**S1. "To decide" is a list nobody is told about, and it cannot be asked for at scale.** Place: D7, 5.1, Q55.16, section 9. A deleted draft is the most likely accident, and no notification follows it. The state is read per invoice: `documentStatus` on the T15D branch (`packages/records/src/store/document-state.ts`) takes one id per call. `periods.list { decide: true }` for a tenant with 60,000 periods has no index and no KPI. Repair: T15D gets a call for many ids (or TRNT2 adds it there, see S8); the period row gets a hint `check_at`, set by a handler of `record.deleted` and of a posted credit note for the invoice type, checked again when read; the daily notification of drafts also says how many periods and charges wait for a decision; one KPI for the list.

**S2. How a billed line becomes quantity and unit price is not said.** Place: D5, Q55.3, Q55.8. T15I's net is `quantity (6 decimals) × unit price`, rounded (`packages/tax/src/calculate.ts`). If a part of a period is written as a quantity, 1,000,000.00 × 11/31 is 354,838.71 for the engine and 354,839.00 on the invoice (0.29 apart). With a quantity of 7 places at 45.00 over 15/31, rounding "once per line" gives 152.42, rounding the unit price first gives 152.39. Then `calc` and the invoice differ and the credit for unused rent reads an untouched draft as edited. Repair: say it: the unit price is the prorated amount per unit, rounded once; the net is `lineNet(quantity, that price)`; `calc.amount` is that net. A check in KRS1: the draft's `net_total` equals the period's `net`.

**S3. Periods of the past can be made without a question in four ways.** Place: D8, 5.1, Q55.10, Q55.37, section 9. `create` asks (`past_periods`, `confirmPast`). `resume` after a pause, a feature key switched on again after months, and a signature that arrives after the planned start do not: every missed period gets a draft. `recurring.run { agreementIds }` has no day: say that it makes only what is due today (`next_draft_on`), or a second click bills the next season. Repair: `resume` answers `past_periods` like `create`; `run` takes `upTo` (default today); the handler of "signed" passes `confirmPast`; a tenant whose key comes back gets one notification with the number before the job goes on.

**S4. The deposit job has no start when the final bill has no document, and its command id is not valid.** Place: D18, 5.4, Q55.72. Return on the last day, nothing extra, March (775.00) unpaid: no closing invoice and no credit note, so `invoicing.document.posted` never comes and the deposit of 500.00 is never used; 5.4 says "nothing owed: `none`", but 275.00 is owed after the deposit. And `<settlement>:<invoice>` is not accepted by `claimCommand` (`packages/db/src/command-log.ts` line 18: a UUID). Repair: `make` itself queues `rental.deposit.use` when the settlement has no document; `none` only when no invoice of the rental is open; the settlement row keeps one `newId()` per invoice as command id.

**S5. A deleted credit-note draft leaves the customer without the credit.** Place: D17, Q55.74. `rental.close` looks at open amounts and the deposit only. Without a deposit, a rental whose credit-note draft was deleted can be closed. Repair: `close` refuses while a document of the settlement is not posted, unless the settlement is void.

**S6. `finalBill.void` leaves three things open.** Place: 5.4, 3.4, Q55.73. The trigger of `rt_rental_damage` allows no change once `settlement_id` is set, so the damage that made the bill wrong cannot be corrected; `credited_from` and `credit_invoice_id` of the periods stay; the billing agreement stays ended. Repair: `void` clears `settlement_id` (the trigger lets the system do that), clears the two period columns, and sets the billing agreement back to active with its end kept.

**S7. A damage can be changed after it was decided.** Place: 3.4, D19, Q55.66. `cost` and `incident` are user columns; only the decision needs the action `bill`. A person without `bill` can raise the cost, or move a damage to another incident (another cap of own risk), between the decision and the final bill. Repair: a change of `cost`, `incident` or `rental_unit_id` sets `decision` back to `open` (store rule and trigger), or the final bill reads only `charged`, fixed at the decision.

**S8. Three shared pieces are left to "whichever track comes first".** Place: 5.1, 3.1, section 11; TRNT2 Q55.7, Q55.21. `packages/server/src/invoicing/draft.ts` (TRNT2 or TFIN9), `platform.module_stops` (`4904` by TBUY1 or `5504` by TRNT2), and the extension of T15D's `store/documents.ts` for user columns of a draft and for typed tables that are no documents (TRNT2, TRNT1, TRNT4, and part 17). "Look first" sees only `main`; two branches built at the same time both add the file or the table. Repair: name one owner each. Simplest: TRNT2 owns `draft.ts` and the stop (TFIN9 and TBUY1 need TRNT2, or both migrations are written `create … if not exists` with the same text); the extension of `documents.ts` is one step of TRNT2 for all three cases, or a line to T15D, which is still being built.

**S9. Rights on drafts and amounts.** Place: section 6, Q55.19, 3.1. (1) A draft made by the job has no user: say who owns it. `recurring_agreements` has no owner and no branch, so a role that sees "own" invoices or those of its branch never sees these drafts. Repair: the owner (and org unit, where the invoice type has one) of the source record is copied to the agreement and to each draft. (2) Amounts are shown when the invoice's `total` is visible; T15I guards `net_total`, `tax_total`, `total` and the line's `net_amount` (`part-15.md` line 829). Use the same four. (3) `recurring_recharges`, `rental_settlements`, `storage_exchanges` and `storage_uses` hold copies of record values keyed by ids without the type; `CLAUDE.md` asks for tenant, type and record id. Add the type id or say why the table's type is fixed.

**S10. Wrong names of the neighbour's work.** Place: design 1 ("What exists"), section 11; TRNT2 "Where the track starts". The system writes are T15D's step T15DS05 (Q15.45), not T15DS08 (stored files). They are `lockDocument`, `readChildren`, `writeSystemColumns`, `insertSystemRows`, `replaceSystemRows`, `takePostingNumber`; `documentStatus` is a seventh, in another file. T15I's spec has `creditInvoice` in `invoicing/credit.ts`, not `createCreditDraft` in `post.ts`. Correct the three places so that TRNT2S01 looks for the right things.

**S11. "Never sold, never valued" is proven only against four neighbours, and not at the moment of the sale.** Place: D20, D26, Q55.81, Q55.117, case 11. Add to Q55.81: a listing (part 51), the marketplace (part 56), the figures of stock and age (part 57), and a line added to an offer by TSAL2's ordinary way. `storage.use` checks ownership again when the offer is accepted (it was checked only in `fit.addToOffer`); not own any more: the line is refused and a person is told.

**S12. The customer's link: the page, the end, and deletion.** Place: D16, Q55.62 to Q55.65, design section 8. (1) No step builds the page the customer sees, `UI_DEFERRED` lists only the staff screens, and `HUMAN_TODO` asks for a try on two telephones. Say that TPREP4's page serves it, or build a plain page under the exception of `docs/REQUIREMENTS.md` section 23 and list it. (2) A return link made before the return has no known end ("24 hours after the return"): give it an end at creation (planned end plus the setting) and shorten it at return. (3) Photos of a customer "cannot be deleted by staff" at all, and nothing says how long persons' data (name, telephone, the pack's fields) is kept. A photo can show a face or a paper. Add how a lawful request to delete and the normal end of keeping are served (the platform's own path, with an audit row), and one line for the lawyer.

**S13. Tax defaults.** Place: D9, design section 8, TRNT3 "Decisions taken by default". (1) A charge for a late return is sent as "outside scope". Money for longer use is more likely payment for the rental than compensation; the safer default until the accountant answers is the tax code of the rent. Damage may stay "outside scope, to confirm". (2) "Marked to confirm" must be an issue shown to staff on the draft, never text on a line the customer receives. (3) A period caught up after it has ended and billed "in advance" gets today as its tax date (D9 with D8); use the last day of the period when it is already over. TRNT2S01 checks this with the rest.

**S14. Daylight saving in two places.** Place: D15, Q55.35, Q55.68. `countBy: 'hours24'` on instants makes a rental from 10:00 to 10:00 the next day, on the night the clocks go back, 25 hours: two started blocks, two days of rent. Count `hours24` on local clock time. The delay rule on instants is right, but D15's sentence "costs or saves nobody an hour" is not: one day late at the same clock time on that night costs 90.00 + 15.00 = 105.00. Say so, or cap a late day at the local day.

**S15. Small ones.** (1) TRNT5's review is on Opus; signing fixes what a customer is charged per season and D26 moves cost between units, which `autobuild/COORDINATION.md` section 13 point 2 gives to Fable. (2) `docs/research/dealership/inventory.md` line 466 still gives row 16.07 to TRNT2, and `docs/plan/OWNER_PLAN_2026-12-23.md` says 5 tracks and 57 steps; the part's lines for shared documents correct neither. (3) "For others" should say that TWRK4's table beside `rt_storage_place` holds ids only: a migration of part 54 may not depend on one of part 55. (4) `refuel_text` and "refuelling" are words of one trade in a neutral type; call it the text on the state at return. (5) `rental.terms.set` writes a price and is class `write`; money is class `always` in part 46. (6) A version of terms reached by an extension without a signature (the default) is stored as `signed`; record who agreed and how. (7) `recharge.decide` does not say that the charge's legal entity is the bill's; refuse another one.

## Checked and right

- Every number of E1 to E7 (periods across February 2027 and 2028, 29 February, quarter 50/90, season 177/182, E2, the cover prices, usage, delay, the whole of E6 with both endings and the discount, E7).
- One draft per period: the key `(tenant_id, agreement_id, period_from)` with the pointer trigger refuses a double, an overlap and a hole under two workers and a repeated job; period, draft, lines and charges are one transaction; a command id was rightly rejected (14 days, `command-log.ts`).
- Periods are dates of the legal entity (`localDay` exists); no clock time takes part, so the change of the clock cannot move a period.
- The platform pieces the design stands on exist: `defineJob`, `defineSchedule`, `{ again }`, `SLICE_MS` (4,000), queue `automation`, READ COMMITTED with lock-then-check (`schedule/holds.ts`), `rateOn`, `taxCodesOn`, `findTaxCode`, `barcodeSvg`, restore kind `guard`, soft delete (so `revoke delete` fits), category `O` in the Swedish pack.
- T15I as assumed: negative lines allowed, `total_negative` for an invoice below zero, a credit note bound to the tax codes of its invoice, `credit_exceeds`, `reversed` at full credit.
- The exchange is one `commitChange` over system rows; the ends are written before the new rows, so the unique keys hold inside the transaction.
- Migration numbers do not overlap, none depends on a higher part; 20 tenant tables, as counted; 75 steps match the catalog; every key starts off.
- Costs passed on: one row per bill line, only posted bills, cost and markup kept out of charge, draft, event and audit.
- The link is found from its token alone, for one stay and one moment; the cases 7 to 9 cover the ways I could think of.
- The open questions are four, plain, each with a default, and none blocks. The assumptions about part 48 each name the one file that changes.

## Not checked

- `docs/design/part-53.md` is being written: TFIN6 and TFIN9 were judged only as part 55 states them. That design must carry the same sentence on `moveBilled` and on refusing the engine's drafts until then.
- Parts 48, 50, 52 and 54 have no design: every port (TSAL1 to TSAL4, TPREP1, TPREP4, TWRK1, TIP2, TIP3, TIP6) is an assumption I could not compare.
- The branches of T15D and T15I move; T15D's `documents.ts` does not exist yet, so whether `insertSystemRows` takes a draft invoice is open (TRNT2S01 checks it).
- No tax or consumer rule was checked at an official source. No KPI target was measured.
- `facts/accounting.md` and `facts/platform.md` were used only where I verified the point in code; `facts/features.txt` was not read.

## Repairs (by the designer, 23 December 2026)

New and changed numbers were computed again by a script; the keys of M6 were tried in an embedded build of PostgreSQL 19 with forced row security (one connection; PostgreSQL 16, which the project runs, and two connections at once are tests of TRNT4S02).

| Finding | Repair | Where |
| --- | --- | --- |
| M1 | The used part comes from the days or from the caller, per period and line (`Used`); `BillInput` is written out; `spreadCover` fills the oldest period first; extension = old line ended, line with the difference added, in one change | design D6, D14, E3, 5.1; Q55.2, Q55.18, Q55.35, Q55.38, Q55.71 |
| M2 | (a) the settlement takes every period, "to decide" ones too; `make` refuses only `open_draft`. (b) `settled_by`: a period credited by the settlement is settled | design D7, D17, E6 (582.50 net), 5.4; Q55.16 to Q55.18, Q55.70 |
| M3 | One rule: what a period should cost minus what stands on live invoices, adjustments included; example 716.67, second adjustment +16.67 | design D6, E2; Q55.4, Q55.14 |
| M4 | A table says what `source_part` holds; `void` waives the settlement's charges | design 3.1, D17; Q55.14, Q55.50, Q55.57, Q55.73 |
| M5 | The state of a charge is read from its invoice like that of a period | design D7, 5.1; Q55.15 to Q55.17, Q55.50 |
| M6 | Not locks in our code: the stay carries the place's `holds` by a foreign key with `on update cascade`; index and check on it, so the database alone holds it | design D21, 3.5; Q55.84, Q55.85, KRS7 |
| M7 | TRNT4 needs TSAL1 and TIP3; TRNT5 has them through TRNT4 | catalog; design 1, 13 |
| S1 | Hint `check_at` set by a handler, indexed; daily notification counts what waits; KRS11 | design D7, 3.1, 9; Q55.16 |
| S2 | Unit price prorated and rounded once, net = quantity × price; KRS1 compares with the draft | design D5; Q55.3, Q55.8 |
| S3 | One limit for every way into the past: over 45 days nothing is made without `confirmPast`; `create` and `resume` ask at once; `run` has `upTo` | design D8, 5.1; Q55.10, Q55.37 |
| S4 | `make` queues the job when there is no document; amount and a `newId()` per invoice are written before the call | design D18, 3.4, 5.4; Q55.72 |
| S5 | `close` refuses `document_open` | design 5.4; Q55.74 |
| S6 | `void` frees damages, periods and the billing agreement; not after a posted credit note | design D17, 5.4; Q55.73 |
| S7 | Trigger: cost, incident and unit are fixed by the decision until it is opened again | design D19, 3.4; Q55.66 |
| S8 | Stop: TBUY6. Draft: T15Q's `createDraftInChange`; the other hooks: TFIN13. `documents.ts`: T15D owns it and is asked for the case; our first steps stop when it is missing | design 1, 5.1, 11; needs of TRNT2, TRNT4 |
| S9 | (1) owner and org unit on the agreement and each draft; (2) the four fields; (3) type ids added, except for invoices and supplier bills (declined there: one type per company, found by its table as T15I does; said in design 3) | design 3, 3.1, 6; Q55.8, Q55.19 |
| S10 | Names corrected | design 1, 11; TRNT2 "Where the track starts" |
| S11 | `notOwnStock` is given to parts 51, 52, 56 and 57; ownership is asked again at acceptance | design D26, 11; Q55.81, Q55.117 |
| S12 | (1) TPREP4's page with our component, step TRNT3S12; (2) `view` closes by the real return; (3) personal tags, the platform's erasure asked of TPREP1, a line for the lawyer | design D16, 5.4, 6, 11; Q55.62 to Q55.65 |
| S13 | (1) no default at all, also for damage: a person chooses before posting; (2) an issue for staff, not a text on the line; (3) last day of a period already over | design D9, D9a; Q55.25, Q55.66 |
| S14 | Both count on the local clock | design D15, E5; Q55.35, Q55.68 |
| S15 | (1) Fable for TRNT5; (3) A55-1 of part 54: ids only, no foreign key; (4) `return_state_text`; (5) `terms.set` asks; (6) `agreed_by`, `agreed_how`; (7) `other_entity`. (2) not ours to edit: told to the coordinator (`inventory.md` line 466, the owner's plan) | design 5.2, 5.3, 5.5, 6, D11; Q55.12, Q55.50, Q55.101 |

## Check of the repairs (Opus, high, an agent that did not see the work; 23 December 2026)

Read at `aadd9520b`. Amounts recomputed by a script of my own; the keys of D2 and D21 tried in a scratch PostgreSQL 16.16 with `tenant_fn.protect`, an app role that owns nothing and two connections. M3, M4, M6 and M7 are right. M1, M2 and M5 are right in the cases the review gave, but each leaves one way to a wrong bill (N1 to N3).

| Finding | State | What is left |
| --- | --- | --- |
| N1 (M2, M5) A final bill with one draft deleted cannot go on | **open, must** | A credit note is posted, then the closing invoice's draft is deleted (a wrong reading, say). Its rows have `settled_by`, so they are never "to decide" (D7) and `recurring.bill.make` refuses `settled` (Q55.17); `finalBill.void` refuses `credit_posted` (D17, Q55.73); a second `make` is barred by the unique key on `made`; `close` refuses `document_open` for ever; the deposit job waits for ever. Extra use, damage and delay are billed to nobody. The same with two credit notes, one posted and one deleted, and in TRNT5 (Q55.109). `settlementState` answers `gone`, and nothing uses it. Repair: `finalBill.make` (and storage `end`) on a settlement with a document that is `gone` makes only that document again, from the same rows; or `settled_by` protects a row only while its document lives. One test |
| N2 (M3, M5) An adjustment on a deleted draft counts as "standing" | **open, must** | D6 names "live invoices" but defines it as every adjustment "that is not waived". April 600.00 is posted; +100.00 stood on the May draft; that draft is deleted; a second change to 800.00; final bill at the end of April. Should be 716.67, live is 600.00, due 116.67. By the definition 700.00 stands and the closing invoice gets **16.67**. Q55.18 waives only *pending* adjustments first and says nothing of charges "to decide": with `settled_by` the 100.00 is lost, without it the entry stays behind. Repair in D6, Q55.17 and Q55.18: an adjustment counts only while pending or on a live invoice; making again and settling first waive (`replaced`) the adjustments of the period that are pending **or to decide**; other charges "to decide" of the agreement go on the closing invoice. Add the case to KRS2 or `settle.test.ts` |
| N3 (M1) What is already credited is not subtracted | **open, must** | The repair asked for was `billed − used − already credited`. D6 counts `calc` in full while an invoice is credited only in part. March 620.00 posted, staff credited the unused 220.00 by T15I's own credit note, back after 20 days: the final bill credits **220.00 again**, and the customer pays 180.00 for 400.00 of rent. With a larger earlier credit (300.00, back on 10 March: 420.00 more, 320.00 left) T15I refuses the posting with `credit_exceeds` (`invoicing/amounts.ts`, branch T15I). "Never more than the posted line" stops neither. Repair in D6, D17, Q55.18: a credit is at most `stands − used − credited by hand on that invoice`, never below 0 and never a new charge; the preview names the earlier credit |
| N4 (new) A person's waiver or skip is undone by the final bill | open, should | "Not waived" does not ask why. A +100.00 waived by a person as goodwill comes back with the next change (+116.67 instead of +16.67) and on every final bill. D17 also does not say what happens to a period a person **skipped** (only `linked` is "only listed"). Repair: only the waivers `replaced` and `void` are left out of the sum; a skipped period is listed like a linked one; the preview marks periods taken from "to decide", because one credited in full on purpose is otherwise billed again unasked |
| N5 (new, from M1) A rental by cover cannot get new terms on the way | open, should | Its lines now have `proration: 'none'`, and replacing one inside a period is refused (`not_at_period_start`, D5, Q55.3). Q55.39 (another unit "with new terms") and Q55.42 allow it from any day, and `rentFor` and `spreadCover` know one set of prices. Say that a price by cover holds to its end (`terms_fixed`), or how it changes. The change at a period's price is right: 600.00 to 660.00 from 16 April gives +30.00; with another product −300.00 and +330.00 |
| Steps that cannot finish what they cover | open, should | (1) Q55.25 is covered by TRNT2S05 only, but `addCharge` and `confirmTax` need S08: add it there. (2) Q55.34 is covered by TRNT1S05 only, before signing (S07), and its "final bill" is TRNT3's: add TRNT1S14 and one test in TRNT3S08. (3) Q55.109 (ending credits a season billed ahead) is in TRNT5S03, before the billing of S04. (4) Q55.84: `places.set` writes through `writes.ts`, which TRNT4S04 makes: add it there. (5) Q55.63 and Q55.64 test the link after the final bill: S06 comes before S08; name them at S08 or S14. (6) Q55.74 reads the deposit's balance: S09, not S08 |
| E2, last sentence | open, should | "With no next period it becomes a credit note on the invoice of its own period" has no requirement and no step outside a settlement. The cleaning firm of section 10 that ends on 10 March with March billed gets a pending minus that no draft ever takes. Q55.28 is free |
| `lockChecklist` | open, should | Part 50 says it "refuses not_complete". `finalBill.make` calls it in its own transaction, but 5.4 lists no such refusal: a checklist started and left stops the final bill without a name. Add `checklist_incomplete` and say what a person can do |
| `rental.close` | open, small | D7 says a rental cannot be closed while it has an entry "to decide"; 5.4 and Q55.74 do not list that refusal (TRNT5's Q55.109 does) |
| S8 TFIN13 | open until part 53 is repaired | TFIN13 is in no catalog: not in `autobuild/tracks/part-53.json`, here or on `claude/fervent-bell-si90zv`; TRNT2, and through it TRNT1, 3, 5 and 6, need it. `docs/design/part-53.md` still says `createInvoiceDraftInChange` and "whichever comes first". Both parts must be merged together |
| S8 owner of the case | stale line | `docs/DECISIONS.md` line 7867 says the engine "needs only T15I"; it needs TFIN13 and TBUY6 |
| M6, one remark | right; small | `places.set` locks the place and then, by the cascade, its stays; a move locks stays, then the place. Under fire PostgreSQL broke 181 of 20,000 as deadlocks (nothing wrong stored). `writes.ts` should lock in one order or repeat on `40P01` |
| TRNT4 frozen clauses | small | S12 adds the member `storage` to `packages/blocks/src/contract.ts`; the spec's "Frozen clauses changed" does not list it |
| M1 | right but for N3 | 10 days back after 8: 80.00; after 6: 120.00; 8 + 2 days back after 6: 40.00 + 80.00; after 9: 0 + 40.00. `spreadCover` over 1,000 and more extension chains: sums equal, never above a line. `BillInput` and `Used` are defined; Q55.38 is buildable |
| M2 | right but for N1 | Deleted March draft: 582.50 net, 653.13 with tax; a month credited in full is settled |
| M3 | right but for N2 | 700.00, 716.67, +16.67; back to 600.00: −116.67, sum 0 |
| M4 | right | Keys differ per change, period and group, per decision and per settlement |
| M5 | right but for N1, N2 | A draft of charges alone, deleted: listed, made again, and TRNT6 can decide again |
| M6 | right | Refused by PostgreSQL 16: a second set; a stay that claims `many`; any stay where `none`; `one` with two sets there; the copy changed by the app role. Two connections: insert against insert, switch against insert, insert against switch: the second waits and is refused. 20,000 moves and switches by 8 at once: 0 places with two sets, 0 wrong copies. A straight swap works. The period trigger of D2 held as well (double, overlap, hole, moved pointer, two workers) |
| M7 | right | TSAL1 and TIP3 exist and are needed by TRNT4; TRNT5 has them through it |
| S1 to S7, S9 to S15 | nothing wrong brought in, except the rows above | The decline in S9 (3) and the hand-over in S15 (2) are founded |
| Numbers and catalog | right | E3, E5, E6, D5, D18 and the 25 and 42 minutes; 96 steps equal the seven outlines, 21 of them screens; 20 tables; migrations inside 5500 to 5584; no cycle; every requirement stands in the "Covers" of a step; priority 4 as in the lane; nothing left of "screens wait" |

### Second repairs (by the designer, 23 December 2026)

The rule of D6 was written again, smaller, and played by a script over 240,000 random histories (200,000 mixed, 40,000 of rent by cover alone), with T15I's own `creditAmounts` (branch T15I) as the judge: 0 differences. In 5,000 histories each, the old faults were found when put back: N1 in 1,869, N2 in 687, N3 in 409, N4 in 136, the used part by days for a cover in 1,075. The script works in memory; the database half is TRNT2S10.

| Finding | Repair | Where |
| --- | --- | --- |
| N1 | `make` on a final bill with a lost paper makes only that paper, by the same rule and only in its direction; usage, delay and damage are worked out from today's readings and decisions; the list "to decide" names the final bill; who wants nothing more closes with a reason. The same in storage | design D7, D17, 5.1, 5.4, E6; Q55.16, Q55.18, Q55.70, Q55.72 to Q55.74, Q55.109 |
| N2 | An adjustment stands only on a live paper. Waiting or "to decide", it is waived (`replaced`) first, in all three uses; other charges "to decide" go on the closing invoice | design D6, D17, E2 (116.67); Q55.14, Q55.17, Q55.18 |
| N3 | What stands is read less every credit note, so a credit is at most what stands above the used part. T15I's limits per tax rate and in total decide where it goes; the rest is a minus line or `credit_left` | design D6, E6 (220.00: nothing; 300.00: 120.00); Q55.3, Q55.18, Q55.71 |
| N4 | `waived_as` says who waived; what a person gave or kept back bounds the correction; a skipped period is listed only; the preview names earlier credits and periods billed again. More than asked: a waived plus must not lead to a credit either when the price goes back | design D6, D17, 3.1; Q55.14 to Q55.18 |
| N5 | A rent by cover keeps its signed prices to its end (`terms_fixed`), also with another unit | design D5, D14, 5.2; Q55.38, Q55.39, Q55.42 |
| Steps too early | Q55.25 also at S08; Q55.34 at TRNT1S14 and TRNT3S08; Q55.109 at TRNT5S04; Q55.84 also at TRNT4S04; Q55.63, Q55.64 also at TRNT3S08; Q55.74 at TRNT3S09 | specs |
| E2, last sentence | The last paper of an agreement without a final bill, also for passed-on costs that still wait; column `closes` | design D8a, 3.1, E2 (420.00); Q55.28 |
| `lockChecklist` | `checklist_incomplete` with the open points; finish it, or `rental.condition.leaveOut` with a reason | design 5.4; Q55.60, Q55.70 |
| `rental.close` | Refuses `to_decide` | design 5.4; Q55.74 |
| TFIN13, part 53 | In the catalog now. Taken over: the shape of `createDraftInChange`, credits by line and `creditedLines`, line ids kept when drafts are combined, `payer`, `source` in every call of a job | design D7, D10, 5.1, 5.4, 11; Q55.7, Q55.8, Q55.72 |
| Stale line | "Needs only T15I" is out of the shared lines; line 7867 of `docs/DECISIONS.md` is the coordinator's | out/part-55-shared.md |
| M6, lock order | Places, then stays, everywhere; repeat on `40P01` | design D21, 5.6; Q55.85, Q55.111 |
| TRNT4 frozen clauses | Member `storage` listed | TRNT4 |
| Found by the script | `valid_to` could be set only once, so E2's "taken back" was refused by our own trigger: it may be brought forward. A credit must never go on the closing invoice. An invoice that our own credit note used up is not "to decide" | design 3.1, D6, D7; Q55.5, Q55.16, Q55.18 |

Left as points "For the planner of the track": three in TRNT2 (cutting S09, credits by hand without a line, a discount and a later rise), three in TRNT3 (a wrong day of return after a posted credit note, the deposit under a credited closing invoice, "not applicable" in part 50). Steps, needs, migrations and feature keys are unchanged (96 steps).

## Fitted to part 48 (24 December 2026)

By the designer, against `docs/design/part-48.md` with its sections 10 and 14. Not independently reviewed. Steps (96), migrations and feature keys are unchanged; the numbers of section 4 use nothing that part 48 defined anew.

| Point | What changed | Where |
| --- | --- | --- |
| Modules | `billing`, `rental`, `storage` with `module.json`, roles, `extensible`, `when`, tables; keys of roles and pages begin with the module's key | design D28, 5.7; Q55.26, Q55.27, Q55.31, Q55.58, Q55.66, Q55.80, Q55.105 |
| Without units, without rental | The pages of TRNT2 and TRNT6 are in `billing`, tested on it alone and with the pack `services`; `storage` works without `unit` for places and products | design D28, 10; Q55.27, Q55.58, Q55.80 |
| Billing on the customer's page | A panel on `customer` and `person`; before, the page of another module had to be changed | design 5.7; Q55.26 |
| Sections | Files in `packages/industry-packs`, read by the class's pack; no amount in them, so a price that is missing refuses the offer | design 5.7; Q55.33, Q55.82, Q55.115 |
| Measurements by class | Fields of the pack on `storage_piece`; `class_key` on the piece, following the unit; the section keeps positions, groups, required | design D20b, 3.5; Q55.82, Q55.83 |
| Taking in | One change with `receiveUnit` in place of two with a command id of its own; what happens for each case; a set that comes back | design D20, D20a, 5.5; Q55.88, Q55.92 |
| In stock | `own` and `received_on`: an ordered set is neither here nor offered, a missing own set stays in stock until archived, days count from `received_on` | design D20; Q55.81, Q55.96, Q55.98, Q55.116, Q55.131 |
| Renting | Own units only, ordered ones not before they came; nothing written on the unit but readings; both units locked in an exchange | design D29, 5.2; Q55.36, Q55.38, Q55.39, Q55.70 |
| Cost of a used set (written again after the second review, below) | Two entries `goods` on stored holdings, purchase cost untouched, then `archived` in place of "marked as sold" (the state `sold` is part 52's) | design D26, 3.6; Q55.117 |
| Hidden | A hidden cost is absent, never 0; who may not see whose a unit is gets `holder_unknown` | design 6; Q55.36, Q55.119 |
| Panels | `storage.set`, `storage.fit`, `storage.exchange`, `recurring.recharge` are registered; the rental's page takes panels of others | design 5.7, 7; Q55.48, Q55.58, Q55.123 to Q55.125 |
| Camera | `CodeReader` of TIP10, needed by TRNT7 and TRNT5 | Q55.123, Q55.128, Q55.129 |
| Needs and hold | Each track names the TIP tracks it uses; one sentence for the hold | design 1, 13; specs; catalog |

Asked of part 48 and others (nothing waits for it but where said):

| Of | What | Until then |
| --- | --- | --- |
| Part 48, 11 point 6 and Q48.413 | `activePack`, `packSection`, `packSections` are built in TIP4, but no module may wait for TIP4: move them to TIP2 or TIP8 | `pack.ts` gives the neutral value and tests hand it a section; TRNT3 and TRNT5 need TIP4 and prove the real call. The need falls away when the functions move |
| Part 48, 10.4 | `unitClass(ctx, classKey)`, answering `storable`, `measure`, `measureUnit`, `fields` of the class from its own pack | a class counts as storable when its pack's section `storage` names it |
| Part 48, 10.5 | A panel's `needs` by class (`storable`), so that a unit that is never stored has no tab for it | the panel says so in one sentence |
| Part 48, 10.2 | `changeUnitHolder` with `to: null` empties `received_on` | our lists go by `holding` |
| Part 48, D11 | A word: a closed list of comparisons between two fields (`fits`) in a section is no "condition" | taken as allowed |
| Part 48, 11 point 6 | "TRNT4 needs TIP10" becomes "TRNT7 and TRNT5" | our catalog says so |
| Part 54 (TWRK1) | The block `module_panels` with `on: 'work_order'` on the job's page; part 48's 10.6 names only T15I, T17I and part 52 | the exchange is opened from the agreement's page |
| Part 48, D7 and Q48.809 | "`types` never change" means that an entry that is there never changes; a later version may add one (TRNT3 adds `rental_damage`, TRNT5 `storage_agreement`) | read so |
| Part 48, Q48.803 | A role's rules for the module's own types that `when` leaves out are left out too (`storage` without `unit` or `billing`) | `composeStack(['storage'])` in TRNT4S03 shows whether it holds |
| Part 52 (TSAL2) | An offer line can say that its unit goes into another one (`into`); part 52 then moves neither state nor holder of it | the port's stand-in |
| Part 53 (TFIN12) | A pair of `goods` entries with one source moves the ledger value from holding to holding (decided between the parts) | the set waits there as "to be taken out of stock" |

## Second independent review, 24 December 2026

By an agent that did not see the work, at `e89745862`. Of its findings these are for part 55, shortened:

| Finding | What it says |
| --- | --- |
| M1, must | The cost of a used set lands on the holding that is present when the job runs: after the handover, or for a customer's own unit, on a holding whose cost no figure shows (400.00 lost) |
| M2, must | A period that people credited in full: D7 promises a new draft of 620.00, the rule of D6 gives 0, because "given" is not limited to live invoices. KRS12 would not find it |
| S1 | The ledger does not follow a used set: its value stays in stock and never becomes cost of the sale |
| S2 | A bill for a set that comes after its use never reaches the unit |
| S3 | Nobody owns the real call of `packSection`: both `pack.ts` files could stay neutral for ever |
| S4 | `storage.checkout` to the owner has no lock order and can deadlock with an intake |
| S5 | Taking in a set that is here in another customer's name is not decided; `receiveUnit` alone would change the owner without a word |
| S6 | `class_key` must be a field of the type `storage_piece`, not only a system column |

| Point | What changed | Where |
| --- | --- | --- |
| M1 | The holdings of the day of acceptance, whenever the job runs. For a customer's unit the set is sold as a unit of its own and keeps its cost; a unit without a holding of ours on that day: nothing moves and a person decides. Tests for the late job and for the customer's unit | design D26, 3.6, 5.6, 11; Q55.116, Q55.117 |
| M2 | "Given" counts only on live invoices; a full credit by hand counts as never sent. Billed again: 620.00; final bill: the used 200.00, named by its preview. KRS12 compares such a period with the terms and not with the rule | design D6, D7, E6, KRS12; Q55.2 to Q55.4, Q55.17, Q55.18, Q55.70 |
| S1 | Both entries have one source, `storage_use` with offer line and number of the move; TFIN12 moves the value by the pair | design D26, 11; Q55.117 |
| S2 | A handler on `unit.cost.added` does the same move again with what the set's holding stands at, credits and replaced purchase costs included | design D26, 3.6 (`cost_moves`); Q55.117, step TRNT5S10 |
| S3 | A last track per module, because no single track of the part stands on both: TRNT3S05 for `rental`, TRNT5S02 for `storage`. Both need TIP4. The request to move `packSection` to TIP8 stays | design 1, 5.7; Q55.33, Q55.60, Q55.82; TRNT3, TRNT5; catalog |
| S4 | Units, places, stays wherever a holding ends, with a test of intake against fetching | design D20a, 5.5; Q55.85, Q55.88 |
| S5 | `other_holder`, nothing written; a person changes the holder first | design D20a; Q55.92 |
| S6 | Mapped as the text field `class_key`, written by the system only | design D20b, 3.5, 5.7; Q55.82 |

The amounts of M1, M2 and S2 were worked out by a script, and the rule of D6 with the new limit in 200,000 random cases: a period credited in full by hand and billed again always came to what the terms cost, one credited in part never went above what the person had left. Steps (96), migrations and feature keys are unchanged. These repairs were not reviewed again.
