# Review of the design of part 53, financing and money around a sale

Independent agent that did not see the design work, 23 December 2026. Read: commit `577fd5b0d` (`docs/design/part-53.md`, `autobuild/specs/TFIN1` to `TFIN12`, `autobuild/tracks/part-53.json`); the neighbours as committed at `3440fbacc` (parts 49 and 57 after their repairs; part 55 was being repaired in the working copy and is quoted as such); code on `main` and on the branches `origin/claude/final-build-t15i`, `-t18a`, `-t18l`, `-tws9`. Numbers were recomputed with scripts of my own (exact fractions), not with the designer's.

Counts: 16 MUST, 13 SHOULD. The part can be built after the repairs. All repairs are in the design, the specs and the catalog; three need a change in a neighbour too (part 49: M2, M9; part 55: M2, M12; part 56's TSHO5: S13).

## MUST

**M1. The calculator table has a wrong effective rate, and one rule for payments at the start cannot always hold.**
Place: design 4.1, first row (`part-53.md:202`); D2, D3; TFIN1 Q53.2, Q53.3.
(a) Loan 200,000.00, 60 months, 5.95 %, no fees, payments 59 × 3,861.91 + 3,862.00: the effective yearly rate is 6.114964 %, shown with two decimals 6.11 %, not 6.12 %. Proof with 60 digits: the present value of the payments less 200,000.00 is +29.07 minor units at 6.1149 % and −16.50 at 6.115 %, so the rate lies below 6.115. The designer's script rounds twice (`round(…, 4)` gives 6.1150, then two decimals give 6.12). The other five rates (6.67, 6.58, 5.01, 5.01, 0.00) and every payment, last payment, interest sum, total cost and both deposit steps are right to the cent.
(b) Q53.2 says "monthly interest is rounded to one minor unit … the balance ends exactly at the residual". For payments at the start of the month the last payment `x` must satisfy `x_rest + round(x_rest × i) = residual`; in 90 of 20,000 random leases (0.45 %) no whole number does.
Consequence: the table "becomes tests", so a correct engine fails its own test or is bent to 6.12; a legal figure shown to consumers is wrong in the second decimal. For (b) two builders give two results.
Repair: 6.11 % in the table; D3 says "the interval is halved until both ends round to the same two decimals; no rounding in between". D2 says for payments at the start: the rest after the last payment is `round(residual / (1 + i))` and the last month's interest is `residual − rest`.

**M2. The neighbours build on a track `TFIN13` of this part that does not exist, and on `TBUY6`, and the shared names differ.**
Place: design 4.0 (`part-53.md:164`), D28 and line 109, 10.3 (lines 629, 672, 673); catalog.
Evidence: part 49 as committed: `docs/design/part-49.md:42` ("`recordPaymentInChange`, `voidPaymentInChange`, `posting-extensions.ts`, `defineDraftSource` | TFIN13, planned"), `:139`, `:423`, `:434`; `autobuild/tracks/part-49.json` TBUY3 needs `TFIN13`; `autobuild/specs/TBUY6/SPEC.md:4` ("Parts 49, 53, 55 and 57 connect to it; none of them builds a stop of its own", migration `platform/4980`); `docs/DECISIONS.md:7853`. Part 55's working copy says the same (TRNT2 needs TFIN13 and TBUY6; `creditInvoiceInChange`, `removeDraftInChange`). Part 53 has twelve tracks, says "whichever track comes first writes it" for four shared files, and lets a track "bring" `platform.module_stops` "with the last free number of its own range" (line 109).
Mismatches, each verified in the texts:
- `TFIN13` is in no file of part 53. No catalog has it, so the needs of TBUY3 and TRNT2 point at nothing.
- The stop: part 53 says "designed in part 55 (D27)" and brings its own migration; the others say TBUY6 only. Two tracks would create the same platform table under two numbers.
- Part 49 wants on these pieces: an optional `origin { kind, id }` on `recordPaymentInChange` and `voidPaymentInChange` with the refusal `linked_payment`; posting extensions that run in a stated order (`consignment` before `margin`) and may refuse a credit note. Part 53's 4.0 has no `voidPaymentInChange`, no origin, no order.
- Names: part 53 `removeInvoiceDraftInChange` and `createInvoiceDraftInChange` ("TRNT2 designs it"); part 55 now `removeDraftInChange` and "T15Q's `createDraftInChange`", part 49 line 404 too. `createDraftInChange` stands neither in `autobuild/specs/T15Q/SPEC.md` nor in `docs/design/part-15.md` (searched), and T15Q has no branch: today nobody owns the function that makes a draft.
- `marginSold(ctx, unitIds): Promise<Set<string>>` (line 580) answers per unit; part 49 line 425 needs it per purchase, because a unit can be bought and sold twice.
Consequence: three parts start from a file none of them owns; parallel tracks write the same file differently; the origin of a payment, on which part 49's set-off rests, is missing.
Repair: add `TFIN13` to part 53 (needs T15I and T15Q; about 5 steps): `posting-extensions.ts` with order and the credit-note case, `recordPaymentInChange`/`voidPaymentInChange` with `origin`, `creditInvoiceInChange` with chosen lines, `defineDraftSource`, `removeDraftInChange`, and the one function that makes a draft, with its full shape (see M12). TFIN5, TFIN6, TFIN9, TFIN10 need it; every track that uses a stop needs TBUY6; line 109 and "whichever comes first" go. `marginSold` takes purchases. Parts 49 and 55 must then use the same two draft names.

**M3. A margin sale with an advance, the design's own first example, is not defined and contradicts itself.**
Place: section 1, "Two companies" (a used machine bought from a private person for 80,000.00, sold for 100,000.00 "with … an advance of 10,000.00"), D18 (`:66`), 4.6 refusals (`:313`), 4.7.
Evidence: D18: the advance is "a negative line with the same tax code". For a used unit that code is `M25`. 4.6 refuses an `M25` line without a unit (`margin_unit_missing`), allows one unit per line (`margin_quantity`) and refuses a second live margin line for the unit (`margin_already_sold`). The advance invoice itself would carry `M25` with no margin known (the margin exists only at the sale), and the negative line on the final bill would be a second margin line. With `S25` instead, 2,000.00 of tax is reported on money whose taxed part is only the margin.
Consequence: the most common case of the first customers either cannot be posted or reports wrong tax. Nothing tells the builder which.
Repair: `requestAdvance` refuses `taxParts` whose code has `margin` (`advance_tax_case`); money for a margin sale is taken as held money (kind `security`) and used as a payment on the bill. One accountant line asks whether a deposit on a margin sale is taxed at receipt in Sweden; until answered this is the only way.

**M4. Advances are kept as one gross sum, so part use and paying back do not hold to the cent.**
Place: section 3 (`advance_uses.amount`, `advances`), 4.7 "On the final bill", "The rest of an advance", KFN5 (`:504`), Q53.103 to Q53.106.
Evidence (my script, 200,000 random cases per rate): the design covers the split at receipt (10,000.02 gives 8,000.01 + 2,000.00 + 0.01, confirmed). Not covered: at 25 % a part use lowers the bill by another sum than the use in 30.1 % of cases, and the rest cannot be credited exactly from the net that is left in 30.2 % (12 %: 27.9 % and 28.1 %; 6 %: 26.4 % and 26.3 %). Example: advance 10,000.00 (8,000.00 + 2,000.00), use 3,333.33 on a bill with other 25 % lines: the negative net is 2,666.66, and T15I rounds tax once per row (`packages/tax/src/calculate.ts`), so the bill falls by 3,333.32 or 3,333.33 depending on the other lines. The rest "6,666.67" has no net: the net left, 5,333.34, credits 6,666.68.
Consequence: "received = returned + used + reserved + left, 0 differences" cannot be reached; one minor unit of tax is lost or paid twice per case; the advances account does not end at zero.
Repair: keep net and tax per tax part as the posted documents computed them (`advance_moves`, `advance_uses`: `net`, `tax`, `tax_code`); a use is stated in net; what is "left" is the net left and its tax; the last use or the credit of the rest takes exactly the net left; a customer-side difference of a minor unit goes to `rounding` at use and at pay-back as it does at receipt. KFN5 compares nets and taxes per code.

**M5. The base of an advance does not reach the tax report as designed.**
Place: 4.7 "Ledger" (`:331`), section 3 ("There is no existing data to move", `:92`), TFIN6 Q53.108, S03.
Evidence: (a) The rule hangs on the new report line `bs.liabilities.advances`, to which "account 2420 moves". `chartPlan` on `origin/claude/final-build-t18l:packages/server/src/ledger/chart-plan.ts:29` skips every account whose number exists, so a company that applied the Swedish chart before keeps 2420 on `bs.liabilities.other_current`: its advances get no `vat_role` (`vatRoleOf`, `ledger/lines.ts:119–130`, gives `null` for a liability) and boxes 05 and 10 disagree. (b) T17L widens the same function: "a line with a tax code on an account whose report line is not `bs.vat.*` and whose kind is not `income` gets `purchase_base`" (`docs/design/part-17.md:411–412`). With that rule first, an advance is a purchase. Two tracks change one function and neither states the order. (c) A line's account can only come from a product's `revenue_account` (`docs/design/part-18.md:777`; `invoiceEntry` on t18a). The design says "the product's revenue account set to role `customer_advances`" but not who creates this product per legal entity, what its tax code is, or what stops a person from using or editing it.
Consequence: tax on advances is reported without its base, or as a purchase; or `advances.settle` has no account.
Repair: the rule goes by the role, not by the report line: a line with a **sales** tax code on the account mapped to `customer_advances` gets `sales_base`, tested before T17L's rule; no account moves. TFIN6S03 adds the role mapping to charts already applied (a role mapping is what `chartPlan` does add). A system product "Advance" per legal entity is created by `advances.enable`, cannot be edited or put on a line by hand (`advance_line_by_hand` at posting).

**M6. A credit note has no link to the line it credits, so the margin and the unit cost of a part credit are undefined.**
Place: section 3 `invoice_margin_lines.credits_line_id`; 4.6 "Credit notes"; 4.12 move `back`; 4.0 `PostingDocument`.
Evidence: T15I's `creditInvoice(ctx, { id, commandId })` copies every line into a draft the person may edit (`docs/design/part-15.md:863–866`); `CreditedInvoice` on t15i (`compute.ts:49–55`) knows lines only as `{ taxCode, category, rate }`; there is no member that names the credited line, and `PostingDocument.lines` in 4.0 has none. A credit of 5,000.00 on an invoice with two margin units cannot be given to a unit; "what is left of the price" cannot be computed; `back` ("the sale line is credited in full") cannot be recognised. Nothing refuses a credit line whose code was changed from `M25` to `S25` (tax of 1,000.00 credited against a margin tax of 4,000.00 or less).
Consequence: tax on the margin is wrong after every part credit of an invoice with more than one unit; a unit stays "sold" or is freed twice.
Repair: the extension `margin` refuses a credit note unless every margin line of it carries, in `invoice_line_units`, a unit that has a live margin line on the credited invoice, with the same code (`margin_credit_line`); `credits_line_id` is found through that unit. TFIN13's `creditInvoiceInChange` (M2) carries the credited line id for callers that know it. State what happens when the credited price falls below the purchase price (3211 to 3212, tax to 0, never below).

**M7. Ordinary invoicing procedures can change what the advance and payment tables believe.**
Place: 4.7, 4.9, section 5 (attack cases), 4.0.
Evidence: the tables `advances`, `advance_uses`, `invoice_payment_requests` rest on documents and payments of T15I. Not refused anywhere in the design: `invoicing.documents.credit` on an advance invoice by hand (the tax and the debt are booked back, `advances.left` stays); `invoicing.payments.void` on a payment written by a held-money use or by a link settlement (`docs/design/part-15.md:867–872`: void needs only `pay`); a part credit of a final bill that still contains the copied negative advance line (Q53.106: "a part credit does not" release, but the ledger books 8,000.00 back to the advances account). 4.0 has an extension point for posting, none for payments.
Consequence: money counted twice or lost between table and ledger; a person with `pay` can free a deposit that was used.
Repair: every payment of this part carries `origin` (M2) and can be voided only by its owner (`linked_payment`); the extension `advances` refuses a credit note on an advance invoice that `payBackAdvance` did not make, and a part credit that contains an advance line; one test per case in TFIN6S08 and TFIN10S11.

**M8. Pay by link: a second provider payment on one request cannot be stored, and three smaller holes in the same job.**
Place: section 3 TFIN10 (`:127`), 4.9 (`:377–379`), line 476, Q53.140, Q53.141, Q53.145.
Evidence: (a) `invoice_payment_requests` has one `provider_ref`, one `settled_state`, one `paid_amount`; Q53.140: "one open request per invoice and provider". But "each visit makes a new payment at the provider" (`autobuild/specs/TFIN10/SPEC.md:68`), and two people can open one link at the same time. Two paid provider payments then stand behind one row: the second has no place for its reference or its settling, `invoice_payment_events` has no amount, and a refund cannot name which payment it returns. TWS9 keeps one row per payment (`origin/claude/final-build-tws9:packages/server/src/tenant-payments/types.ts`). (b) Q53.145 says a payment "in a locked period is never refused"; T15I's payment row has the period guard (`part-15.md:871`) and 4.7 says "every move checks the period lock of its day", so both the payment and the `unplaced` rest are refused and the row stays `pending` for ever. (c) Line 476: each open route "finds its tenant from a stored id or hash". Tenant tables are closed per tenant; the platform finds a tenant from the host (`packages/server/src/routes/hooks.ts`) or from a platform route table (`packages/db/migrations/platform/3722_schedule_hook_routes.sql`). `/api/hooks/invoice-payments/<provider>` and `/api/hooks/sale-suppliers/<connection id>` have neither, and no platform table is designed.
Consequence: real money that came twice cannot be settled or refunded exactly once; a confirmed payment can hang; the hooks cannot be built as written, or a builder reads tenant rows without a tenant.
Repair: a table `invoice_payment_attempts` (one row per provider payment: request, provider reference, amount, state, `settled_state`, refunded); request state is derived; refunds name an attempt. Money in a locked period is booked on the first open day with a notice (say so in Q53.145 and Q53.109). Both hook routes are served on the workspace host only (as `/api/invoice-pay/<token>` already is), or get a platform route table as 3722.

**M9. Paying a private seller through a provider: parts 49 and 53 both say who records the payment, and differently.**
Place: 4.9 "Out" (`:381`), 10.3 (`:673`), TFIN10 Q53.148, S09, needs of TFIN10.
Evidence: part 53: "success calls `recordSupplierPaymentInChange`. For part 49 this track registers `definePayoutSender`". Part 49 (`part-49.md:298`, `:403`; `specs/TBUY3/SPEC.md:30`, `:76`): "**The supplier payment is always written by this part**, in `payoutResult(c, { lineId, attempt, state, paidOn, reference })`", "TFIN10 writes no payment for our lines", sender `send({ lineId, attempt, amount, currency })`, account from `payeeForPayout(db, lineId)`. Part 53 names none of `payoutResult`, `payeeForPayout`, `attempt`. Built as each design says, a sent line is paid in the books twice. Besides, TFIN10's own `invoicePayments.payout` pays "a verified payee" but has no payee table and no verification; part 49's defence (second person, fingerprint at approval, D20) is passed by. TFIN10S09 builds "part 49's sender" without needing TBUY3, which owns `buying/ports/payout.ts`.
Consequence: a supplier bill paid twice in the ledger; money to a changed account through the second door.
Repair: part 53 takes part 49's contract word for word: for a line of part 49 the sender only carries money and calls `payoutResult`; the instruction id is made from `lineId` and `attempt`; before sending, the job reads `payeeForPayout` again and refuses if the fingerprint differs from the approved one. `invoicePayments.payout` of its own is dropped, or limited to payees of part 49. TFIN10S09 runs only when TBUY3 is merged (say so in the step).

**M10. Bank statements: money that is already in the books has no target, and a second bank account posts to the wrong ledger account.**
Place: 4.11 (`:410–412`), section 3 `bank_accounts.ledger_account_id`, TFIN10 Q53.150.
Evidence: (a) Targets are `invoice`, `supplier_bill`, `advance`, `ledger_account`. A payment a person typed (`recordPayment`, method `bank`), or one settled by link (Q53.150 books Swish on `bank` at once), is in the ledger before the statement comes. Its bank line finds a paid invoice; the only ways left are `unplaced` or `ledger_account`, both of which debit the bank a second time, or `set_aside`, which leaves the comparison open. (b) T18A's payment rule debits the account of the method's role (`origin/claude/final-build-t18a:packages/ledger/src/rules/payment.ts:54–55`, `map.role(methodRole)`): one `bank` account per entity. A match on a line of a second `bank_accounts` row is booked on the role account, not on its `ledger_account_id`, so `bank.accounts.compare` can never agree for it.
Consequence: the bank balance in the ledger is doubled for the commonest case, or the monthly comparison never closes.
Repair: a target `payment` (an existing customer or supplier payment of the same amount and account, not yet tied to a line): confirming writes no entry, only the tie. Link payments go to a clearing role until the provider's transfer is matched. Either one statement account per entity in this track (`bank_account_role_only`), or the payment carries the ledger account and the rule uses it (a change of T18A, to be named).

**M11. The cost of sold units and the stock of products share one account, and "a line with the unit" is too wide.**
Place: 4.12 (`:420–430`), KFN11 (`:509`), TFIN12 Q53.202, Q53.206, D27; 10.3 (`:628`).
Evidence: TFIN12 books on the role `inventory`; `unitStock.start` demands that the opening amounts equal that account's balance. T16L books stock products on the same role: "one `inventory` role per entity", KL1 "the `inventory` account's movement per entity = Σ entries' `value`" (`autobuild/specs/T16L/SPEC.md:58`, `:79`). A company with parts on stock and units can satisfy neither check. KFN11 wants "the stock account equals the sum of `held`". The move `out` fires for "an invoice line with the unit" (Q53.202: "a posted invoice with the unit moves all that is held"), and nothing says that such a line sells the unit: `setLineUnit` is called by "TSAL2, TBUY3 when they make an invoice for a unit" (`:628`), and TBUY3 bills the seller for a loan larger than the unit's value (`autobuild/specs/TBUY3/SPEC.md:4`); that invoice would book the unit out of stock on the day it was bought. `in` credits "the account the bill line was booked on", found later from data that may have changed (the product's `expense_account`, the role). And with T17L's D23 (M5) a unit-stock line that carries a tax code would become a purchase base a second time.
Consequence: both tracks' proofs fail in the same company; an invoice that only concerns the unit books the whole unit to cost of goods sold; the tax return counts a purchase twice.
Repair: optional roles `unit_inventory` and `unit_cogs` (fall back to `inventory`, `cogs` only where the entity has no stock module; else required); the comparison and `start` use them. `invoice_line_units` gets `role 'sale' | 'other'`, set by the sale (TSAL2) and by TFIN5; only `sale` moves stock. `in` reads the account from the posted entry of the bill (`rt_ledger_line` by source), and unit-stock lines carry no tax code (a test).

**M12. Combining drafts cannot keep the lines "word for word" through the designed draft function.**
Place: 4.8 step 2 (`:344`), 4.0 (`:164`), TFIN9 Q53.122.
Evidence: `combine` creates the new draft with `createInvoiceDraftInChange`. Its shape in part 55 (committed `part-55.md:376–377`; the same list in the working copy, line 392) is: customer, entity, currency, days, order reference, lines with product, description, quantity, unit, unit price, tax code, supply. It has no discount per cent, no header note, no buyer reference, no custom fields, no attachments. T15I's lines have `discountPercent` (t15i `compute.ts:296`). Q53.122 promises that attachments, account codes, tax codes and notes are kept.
Consequence: a combined invoice of a draft with a 10 % discount bills the full price.
Repair: `combine` moves the existing line rows to the new draft (same ids; the header fields must be equal or the call is refused, listing the difference) instead of creating them again; or the function of M2 takes every writable line and header field, and a test compares all fields of each line before and after. Part 55 follows the widened shape.

**M13. Tax on an advance at receipt is written as the general rule; it is a rule of a country.**
Place: D17 (`:64`), 4.7, 10.2 `taxParts`; reviewer point 6.
Evidence: the sentence is right for the EU VAT directive as far as I know, but the design gives no source and makes no country member for it, while `M25`, the consumer-credit text and part payment each got a dated, checked pack member. A legal entity with `us_sales_tax` has no tax codes to split in advance (the provider computes at posting; T15U) and 4.7 says nothing for it.
Consequence: a US company is either refused without a code or issues taxed advance invoices by a European rule.
Repair: `TaxSection.advances: { checkedOn, taxedAtReceipt: boolean, exceptions[] } | null`; without it `requestAdvance({ kind: 'advance' })` answers `advance_rule_missing` and only held money works. Sweden's member is filled when the accountant line of section 8 is done.

**M14. `accounting.links.compare` cannot be built on the designed interface.**
Place: 4.10 (`:388–400`), TFIN7 Q53.167, Q53.168, S07.
Evidence: `AccountingAdapter` has `accounts`, `openPeriod`, `post`, `findByRef`; nothing reads sums per account and month, or the vouchers of a period. Q53.168 ("a voucher somebody changed or deleted in the other system is found by the comparison") needs exactly that.
Consequence: the step cannot pass; the only defence against a changed copy is missing.
Repair: add `balances(month): Promise<{ account: string; debit: number; credit: number }[]>` and `canReadBalances`; where a system cannot, `compare` answers `not_supported` and Q53.168 is checked per voucher with `findByRef`.

**M15. The margin and the purchase price do enter records.**
Place: D14 (`:58`: "The margin never enters a record … the CSV export and the assistant read records, so they cannot carry it"), 4.6 posting table, 4.12, section 5.
Evidence: `marginLines` writes ledger lines of 16,000.00, 80,000.00 and 4,000.00 for the invoice, and `unit_stock` writes the cost of the unit; ledger lines are records (`rt_ledger_line`, T18L), read by lists, the export and the assistant for everybody with read on the ledger, and sent outside by TFIN7. The customer's ways (invoice record, PDF, e-invoice, portal) are safe: the invoice's tax row is `E`, 0 %, with tax 0, and no line field holds the margin. But a salesperson who may not see unit costs and may read ledger lines sees the purchase price of every sold unit.
Consequence: the hidden field "cost" is passed by through another record type; D14 promises more than is true, and the leak test of section 5 does not look at ledger lines.
Repair: D14 says what is true; the margin lines of an entry go to accounts that the template's roles show only to accounting roles (name the rule: reading `ledger_line` rows of source `invoice` with a margin needs the cost right, or the two lines are merged into one 96,000.00 line with the split kept only in `invoice_margin_lines`); the leak test covers ledger lists, the ledger export and TFIN7's voucher text.

**M16. `needs` that are missing.**
Place: `autobuild/tracks/part-53.json`; design section 11.
Evidence: TFIN6 Q53.108 tests the tax report ("8,000.00 and 2,000.00 in the month of the advance"), which is T18V; T18V is not reachable from `[T15I, T18A]`. TFIN5, TFIN6, TFIN9, TFIN10 use the pieces of M2 (TFIN13) and a stop (TBUY6). TFIN10S09 needs TBUY3's port (M9). TFIN6S03 and T17L change the same function (M5): one must come first. TFIN10 Q53.146 changes the portal's invoice page, and no need brings it.
Consequence: a track starts, and its step cannot run its own proof.
Repair: TFIN6 + T18V, TFIN13, TBUY6; TFIN5, TFIN9, TFIN10 + TFIN13, TBUY6; TFIN12 after T17L already, so TFIN6's rule is written to stand before D23 whichever merges first, with a test in both; Q53.146's portal part moves to the track that owns that page or names its need.

## SHOULD

**S1. The owner's pause of exports (C16) is decided by the design itself.** D24 (`:80`) says the pause covers only customers and deals. The owner's words were "pause the export part for now" (`docs/DECISIONS.md:5628`) and on 22 December "stay paused" (`docs/OPEN_QUESTIONS.md`, C16). TFIN7 uses no code of TINT and needs only T18A, so there is no back door in code, and the owner's document asks for accounting links (12.08, 12.09). Still it sends data to another system. Add one open question with the default taken: built, feature off, switched on for nobody until he answers.

**S2. A new link after an old one can send everything again.** The row is per link and entry (Q53.165). A second link for the same legal entity and outside company with an earlier `start_date` posts entries the first one sent. Refuse a start day before the last sent day of any earlier link of the entity, or search by `ref` first.

**S3. Restore kinds are named for one table only.** `financing_sealed` (applicants' data, deleted after 24 hours) and `payee_box` must not come back with a restore: kind `keep` (`docs/HOWTO.md`, "must be `keep` or have a replay hook"). Money tables (`advances`, `advance_moves`, `advance_uses`, attempts, `outgoing_payments`, `bank_matches`, `unit_stock_moves`, `accounting_postings`) need `guard` or `keep`; a restore of `outgoing_payments` to `ready` would send money twice. One line per table in section 3.

**S4. The rule for a new unit knows only kilometres.** `newUnit.usageMeasure: 'distance_km'` in the pack format (`:271`), while the facts allow `'other'` (`:564`). The design does not say what `marginEligibility` answers for a boat counted in hours. Make `newUnit` a list per kind of measure, and answer `margin_new_unit_unknown` when the unit's measure has no rule. The limits for boats and aircraft are for the accountant line; I did not verify them.

**S5. `M25` in the pack.** `findTaxCode` by category returns the first sales code of the category (`packages/country-packs/src/lookups.ts`): `M25` must stand after `E`, and get a test, or an ordinary exempt sale gets the margin code. State `appliesTo`.

**S6. Who may read advances.** Design 4.7 (`:323`) names rights for money in and out (`pay`) and for `apply` (`update`); `.get` and `.list` are only called "read", and `advancesOf({ customerId })` names none. They show a customer's money past the record rules. Say: `pay` or read on invoices of the legal entity and read on the customer; the portal sees only its own.

**S7. `advances.settle` posts an invoice for a person who has only `pay`.** Say that the job acts as the system with the receiver named in the audit, and that `receiveAdvance` needs `post` on invoices where a taxed advance is received.

**S8. Combining and runs.** `invoicing.sources.credit` frees the jobs when the credit note is posted, but a credit draft can be edited to a part: free only what is credited in full. State which header fields must be equal to combine (delivery day is the tax day). Posting extensions must also run in T15U's delayed completion for `us_sales_tax`, or a run leaves invoices half done; say what a run does with `waiting_tax_provider`.

**S9. Two truths for the purchase price.** `PurchaseFacts.paidToSeller` and TIP3's purchase cost can differ; TFIN12 books from TIP3, TFIN5 taxes from the facts. `unitLedgerOf` should name the difference (part 57 shows "a named difference as a note", `part-57.md:694`).

**S10. Voucher text sent outside.** TFIN7's `text` may carry a customer's name from the entry. Send our reference and the document number only, as a setting that is off for names.

**S11. Small errors in the text.** The assumption table says step 4 of TFIN5 writes the pack update; it is S08. Completeness: "Fortnox invoice-only" and "Visma Control export" of 12.08 are not built (D24 rejects sending invoices; SIE covers files) and should stand in the "not built" list with the reason. 11.07's direct price sync is out and says so.

**S12. Part 57 and the income.** Part 57 calls `saleIncome(ctx, saleIds)` (`part-57.md:693`) and `unitLedgerOf(ctx, unitIds)`; both names agree with 10.3. Part 53 states no limit for the ids of one call; part 49 limits its like to 50 (`part-49.md:402`). State a limit.

**S13. TSHO5.** Design 11 says TSHO5 should also need TFIN10; the catalog of part 56 has `[TSHO1, TSAL5, TFIN6, TLST6, TWS10]`. Record it as an order for that part, or it is lost.

## Checked and right

- Calculator: every payment, last payment, interest, total and both deposit steps of 4.1 to the cent; five of six effective rates; funding-rate interest 26,179.98; income example 2,767.36 and 6,767.36.
- Margin table, all five rows; credit example (tax falls by 1,000.00); a loss never lowers another unit's tax; `VATEX-EU-F` exists; `M25` (E, rate 0, class standard) passes the pack validator; boxes 07, 10, 42 with `schemes` work with T18V's selectors.
- Mixed invoices: the refusal beside ordinary exemption matches T15I's tax rows (one row per category and rate, one reason; `tax-engine.ts` on t15i).
- Advance ledger: receipt 10,000.00 = 8,000.00 + 2,000.00; final bill 90,000.00 + 8,000.00 = 80,000.00 + 18,000.00; over both documents base 80,000.00 and tax 20,000.00, nothing lost or twice, for whole sums. A full credit of the final bill books the advance back correctly.
- T15I allows a negative quantity and refuses an invoice total below zero (`compute.ts:151`, `:265`); the e-invoice refuses only a negative price, so the negative line must be quantity −1.
- Held money used as a payment brings `other_payment` to zero; refunds only while the open amount is negative agree with T15I.
- `/api/invoice-pay/<token>` is on the workspace host and stores only the token's hash; command ids hold no personal data (`packages/db/src/command-log.ts`); connector call rows hold no body.
- Names that agree across the designs: `purchaseFactsOf`, `PurchaseFacts` (49 creates `margin.ts` in TBUY1S01), `moveBilled`, `applyAdvances` as part 55 D18 uses it, `saleIncome`, `unitLedgerOf`, `moduleStopped`. Migration ranges 5300 to 5399 do not overlap with the neighbours.
- The three "call source" migrations follow the existing check; reused pieces exist on `main` (`seal.ts`, `qr.ts`, `system-file.ts`, `bulk.ts`, `hook-signature.ts`, `csv-parse`).

## Not checked

- Part 52 (no design file: TSAL2's side of `saleIncome`, `saleOf`, the calculator on an offer) and part 48 (no design).
- The law itself: Swedish tax pages, accounts 2616, 3211, 3212, the limits for new boats and aircraft, Directive (EU) 2023/2225 Annex III, US rules for deposits. The design's lines for the accountant and the lawyer stand.
- Suppliers' interfaces (Fortnox, Visma, Swish, lenders, insurers); only the design's own claims were read.
- T15S, T15Q, T17L, T16L, T18V code: these tracks have no branch; their designs and specs were read instead.
- The KPI commands and step gates of the twelve specs were read, not run. Part 55 was read partly from a working copy that another agent was changing.

## Repairs (by the designer, 23 December 2026)

| Finding | Repair | Where |
| --- | --- | --- |
| M1 | Effective rate 6.11 %, the interval halved until both ends round alike, nothing rounded between; for payments at the start the rest is `round(residual / (1 + i))`. 20,000 random leases end at the residual | design D2, D3, 4.1; Q53.2, Q53.3 |
| M2 | TFIN13 (T15I, T15Q) writes the shared functions; the stop is TBUY6, our migration is gone; drafts are T15Q's `createDraftInChange`; supplier side T17I | design D26, D28, 4.0; TFIN13; catalog |
| M3 | Money before a sale taxed on the margin is held money and becomes a payment; worked example through to zero | design D17, 4.7; Q53.101, Q53.107, Q53.108 |
| M4 | Advances kept as net and tax per tax code; a part is taken in steps with a whole tax, the last use takes the rest; 200,000 random lives, 0 differences in net and ledger; the money's last difference is stored | design D17a, 4.7; tables 5350 to 5353; Q53.103 to Q53.106, Q53.112 |
| M5 | The account of an advance line comes from a hook for line roles, not from a product anybody could use (differs from the finding: smaller); `vatRoleOf` goes by the role, before T17L's rule; applied charts get the roles; 2420 stays on its report line | design 4.7; Q53.108 |
| M6 | `invoice_credit_lines` written for every credit note; margin and unit cost read it; codes must be equal in both directions | design 4.0, 4.6, 4.12; Q53.87, Q53.214 |
| M7 | Payments have an origin that only their owner can undo; an advance invoice or line cannot be credited by hand | design 4.0, 4.7; Q53.113, Q53.211, Q53.212 |
| M8 | One row per payment at the provider; refunds name it; locked month: first open day with notice; hook on the workspace's host; all provider money on the clearing account | design D22, D23, 4.9; Q53.140, Q53.145 to Q53.150 |
| M9 | No payout procedure of ours. New track TFIN14 is part 49's sender, reads the payee again before the call and writes no supplier payment; a track of its own because it needs TBUY3 | design D29, 4.9; TFIN14 |
| M10 | Target `booked`: any untied line of the journal on the bank account, tied without an entry; one bank account per legal entity; the comparison names both sides | design 4.11; Q53.180, Q53.184, Q53.186, Q53.189 |
| M11 | Roles `unit_inventory`, `unit_cogs`; only a line with role `sale` moves stock; account read from the bill's entry; rounds for units bought again; start with an entry; no tax code | design D27, 4.12; Q53.201 to Q53.207 |
| M12 | The oldest draft stays and the lines of the others are moved into it with their ids; files on a second draft: refused | design D20a, 4.8; Q53.122 |
| M13 | `TaxSection.advances` in the country pack with source and day; without it only held money | design D17, 4.7; Q53.114 |
| M14 | `balances(month)` in the adapter; where a system cannot, a check per voucher | design 4.10; Q53.167, Q53.168 |
| M15 | Said as it is: the journal shows the margin; reading journal lines is a right to see costs, confirmed by an admin before the key goes on; the leak test covers lists, reports, exports, vouchers. Merging the income lines declined: the tax alone gives the margin away | design D14, 5; Q53.91 |
| M16 | Needs set as asked: TFIN5 TBUY1, TFIN13; TFIN6 TFIN13, T18V; TFIN9 TFIN13; the stop by TBUY6; the portal's button is TUI23's, not a need of TFIN10 | catalog; design 11 |
| S1 | Question C53-6, default built and off; the design decides nothing about the pause | design D24; TFIN7 |
| S2 | `start_before_last_sent`; with the same company, search by reference first | design 4.10; Q53.172 |
| S3 | `keep` or `guard` named for every table of money or personal data | design 3 |
| S4 | `newUnit` is a list per measure; `margin_new_unit_unknown` | design 4.6; Q53.84 |
| S5 | `M25` after `E`, for sales only, with a test | design 4.6; TFIN5 |
| S6, S7 | Rights to read and to receive written out (`post` too, where an invoice is posted); the job acts as the system and names the person | design 4.7; Q53.100 |
| S8 | A job is freed only when all its lines are credited in full; heads compared by list; `waiting_tax` in a run; extensions also in T15U's completion | design 4.0, 4.8; Q53.122, Q53.125, Q53.215 |
| S9 | `purchase_price_differs` | design 4.12; Q53.208 |
| S10 | Reference and document number only; names by a setting that is off | design 4.10; Q53.164 |
| S11 | Step numbers right; what is not built stands in section 1 | design 1, assumptions |
| S12 | At most 200 ids a call | design 10.3 |
| S13 | Order to part 56 in the shared lines | design 11; DECISIONS lines |
| Neighbours | `marginSold` per purchase; `consignmentPurchase` in `check`; `payer` may be a contact; calls from a job; `billableWork` and `claimBilling` are the claim; `registerStockHolds` not needed | design 4.6 to 4.8, 10 |
| Owner's rule | Every track builds its screens: section "Screens", 23 screens, steps in 13 specs | design; specs |

## Check of the repairs (an agent that did not see the work; 23 December 2026)

Read: design, the 14 specs, the catalog, parts 49, 55 and 57 as they stand in the working copy (part 55 as last committed), part 54 on its branch, T15I on `origin/claude/final-build-t15i` (its `creditAmounts` is built; payments and credit notes are plans, `part-15.md` 4.6), TWS9 on its branch. Numbers come from scripts of my own, not the designer's. Nothing was run against a database.

| Finding | State | What is left |
| --- | --- | --- |
| M7 undoing | **open** | N1: a bill paid with held money can never be credited once its month is locked. N6: "closing the bill" is not defined |
| M10 bank | **open** | N3: `booked` finds only one journal line of the same amount. N8: nothing says what a void does to a tie |
| M8 provider | **open** | Two payers, repeats, locked month and host route are right. N4: a refund reserves nothing. N5: no function for `unplaced`, none for a refund of an attempt on an advance |
| M6 credit link | **open for a consignment** | Right for own units. N2: a part credit counts with the old purchase price |
| M4 advances | right, one line wrong | The arithmetic holds. N7: Q53.110 undoes a mistake through the wrong account |
| M3 margin sale, money first | right | Ends at zero in an open month; its credit falls under N1 |
| M15 leak | right, one hole | N9: the entry's `total` and the lists of TFIN7 |
| M9 payout | right | One writer (part 49), read again before the call. N10: a payout that waits has no way out |
| M1 calculator | right | All six rows and both deposit steps recomputed: 6.11, 6.67, 6.58, 5.01, 5.01, 0.00 % |
| M2 shared functions | right | TFIN13 and TBUY6 exist, names agree in parts 49 and 55 |
| M5 tax base | right | Rule by role; `chartPlan` on the branch of T18L does add missing roles to an account that exists |
| M11 cost of a unit | right | Own roles, `sale` or `other`, account from the bill's entry |
| M12, M13, M14 | right | |
| M16 needs | right | Every need exists in the catalog; no cycle; outlines and `steps_estimate` agree for all 14; every requirement has a step; migrations inside 5300 to 5399 without overlap |
| S1 to S13 | right | S13 is an order only: TSHO5 still lacks TFIN10 in `part-56.json` |

**Recomputed by script.** 200,000 lives of advances (one or two advances on a bill, one to three receipts and codes, eight rates, part credits by hand, paybacks newest first, judged by T15I's credit rules): net per code, the account `customer_advances` and receivables always agree with the documents; largest last difference 0.06; the last difference can be negative. The seven worked rows are right. 100,000 margin invoices with three units and up to six part credits: 0 wrong. 100,000 unit costs with late, negative and returned costs: 0 wrong. 100,000 held sums in a foreign currency: `held_money` and `other_payment` end at 0. 50,000 links with up to three payers and repeated confirmations: 0 wrong.

### To repair (MUST)

**N1. A locked month makes a bill uncreditable.** Kind `advance_use` is `onCredit: 'refuse'`, so the use must be undone first; `unapplyAdvances` does it by `voidPaymentInChange`; T15I refuses a void when the payment's day is in a locked period (`part-15.md` 4.6). A margin sale of December paid with held money and cancelled in January stays `linked_payment` for ever, and a refund is no way out, because the open amount never falls below zero. The same holds for part 49's `settlement_line`. *Repair:* undoing in a locked month writes a counter-payment with the same origin, dated the first open day, and the reverse of the `held_money` entry on that day; TFIN13 allows it although the open amount is not negative. Test: sale in month 1, lock, full credit in month 2.

**N2. Part credit of a consignment.** Part 49 lowers the return and so the purchase price; design 4.6 uses the old price and 10.1 forbids new facts during a live sale. Sale 150,000.00, 8 %, costs 2,500.00, credit 10,000.00: old price 135,500.00 gives margin 4,500.00 and tax 900.00; the owner now gets 126,300.00, so margin 13,700.00 and tax 2,740.00: 1,840.00 too little. TBUY4 refuses such a credit until this is settled. *Repair:* for a unit on consignment `check` of a credit note asks `consignmentPurchase` with the price that is left, and `apply` counts with the facts `consignment` has just written; 10.1 names this one exception. Once the settlement is posted the old price stays, as part 49 says.

**N3. `booked` misses money that stands in several journal lines.** One bank line can be several payments: a receipt of 10,000.02 is 10,000.01 and 0.01; 30,000.00 on a request of 20,000.00 is 20,000.00 and 10,000.00 `unplaced`; a payback over two advance invoices is two refunds. No single line has the amount, so an open invoice is proposed without the warning, and a yes books the money twice: the fault of M10 again. *Repair:* `candidates` also offers the journal lines of one move (`advance_moves`, one settlement) as one group with its sum; a tie may hold several journal lines.

**N4. A refund on its way is not reserved.** `nothing_to_refund` is asked before the call and the refund is booked only when the provider confirms. In between the same `unplaced` 90,000.00 can be used on another bill or paid back by bank; the provider has paid, and the booking is refused (`advance_too_much`, `refund_exceeds`). *Repair:* the refund reserves the sum on the advance, or the credit on the invoice, in the change that writes `payment_refunds`; `failed` frees it. TWS9 does this for its own rows (`refunds.ts`).

**N5. TFIN10 and TFIN11 need functions that 10.2 does not have.** Both must write `unplaced` money, and a receipt on an advance, in **their** open change. `requestAdvance` knows only `advance` and `security`; `receiveAdvance` takes no open change; 4.9 names only `recordPaymentInChange`, which is wrong for `subject: 'advance'`. A refund of such an attempt cannot be booked either: a credit note on an advance invoice may come only from `payBackAdvance`, whose job books at once, not when the provider confirms, and a refund of the excess belongs on `advances`, not on the invoice. Undoing a bank match of target `advance` meets `linked_payment`, because the payment has origin `advance_move`. *Repair:* `receiveAdvanceInChange`, `recordUnplacedInChange`, `payBackAdvanceInChange` in 10.2, and one sentence each for refund and undo.

**N7. Q53.110 leaves two accounts wrong.** A receipt typed by mistake debits `bank`; paid back with method `other` it credits `other_payment`. For 10,000.00 the bank stays 10,000.00 too high and 1680 stays at -10,000.00, and the bank comparison never closes. *Repair:* the undo uses the method of the receipt, and TFIN11 counts the two as tied like an entry with its reversal.

### Worth repairing (SHOULD)

- **N6. `closesCredited`.** T15I calls a bill used up when every tax **row** is. On 80,000.00 net less an advance of 8,000.00 a person can credit 72,000.00 of goods without the advance line: the row is used up, the 8,000.00 stays sold. Freeing the advance then would part the table from the account. Say: the advance is freed only when its own line is credited, and the full credit (`'all'`) must hold it.
- **N11. A prepaid bill takes no part credit.** With the whole code covered by an advance the row is 0 and T15I answers `credit_exceeds`; with a part covered, only the rest can be credited. One returned item of a prepaid order needs a full credit and a new bill. Say so in 4.7 and to TSHO5.
- **N8.** Voiding a payment whose journal line is tied leaves the bank line tied to nothing: the comparison shows the amount as unexplained. Undo the tie, or refuse until `bank.matches.undo`.
- **N9.** `rt_ledger_entry.total` of a `unit_stock` entry is the unit's cost, and `accounting.postings.*` and `.links.compare` show accounts and sums. `roles_see_cost` and the leak test must also cover who reads journal **entries**; TFIN7 must say who may read its lists (only change rights are named, Q53.171).
- **N10.** TFIN14: design 4.9 lets a sum over the daily limit wait for a second yes, Q53.232 sends nothing even then. With the default 0 part 49's line stays in `sending` until an admin raises the limit: add a "do not send" that answers `failed`.
- **N12.** 4.11 lists "a payout" under `booked`; provider payouts have method `card` and stand on the clearing account, so their bank line is a `ledger_account`.
- **N13.** TFIN12 does not say what a cost does that comes after `released`; two advances used with `'all'` on one bill need a fixed order for the fall in tax.

### Neighbours that still say something else

| File, section | It says | Part 53 says |
| --- | --- | --- |
| `part-49.md` D22 (l. 174), section 11 (l. 444); `TBUY4/SPEC.md` "For the planner" | a part credit of a consignment has a new purchase price | the old one (N2): part 53 must change |
| `part-49.md` 4.4 point 7 (l. 317); `TBUY3/SPEC.md` Q49.50 | in a locked month the refusal is passed on | the same dead end as N1; needs TFIN13's answer |
| `part-49.md` 4.4 point 6 | the sender answers `paid`, `failed`, `unknown` | TFIN14 also has `waiting`, with no end (N10) |
| `TRNT2/SPEC.md` Q55.7 | `draft-sources.mjs` is TFIN9's | TFIN13's (Q53.216) |
| `part-55.md` section 11, TFIN9 (l. 609) | "We do not use `defineBillingSource`" | 4.8 "a rental period offers itself this way", 10.3 names TRNT5: part 53 must drop both |
| `TRNT3/SPEC.md` "For the planner" | asks whether `unapplyAdvances` undoes a `security` on a posted invoice | yes (4.7), but not in a locked month (N1) |
| `part-55.md` 5.4 | registers the draft source `rental`, without `moved` | the list in 4.8 lacks it |
| `part-54.md` 5.5 and 6.3, `TWRK2/SPEC.md` (branch `claude/part-54-design`) | TFIN6 combines jobs; `claimBilling(c, { orderIds, lineIds, invoice })`, refusal `line_billed`; no release for one credited job; needs neither T15Q nor TFIN13 | TFIN9; items with `part`, `already_billed`, `release`; `createDraftInChange` is T15Q's |

Part 57 (sections on TFIN2 and TFIN12, l. 228, 698, 699; TFIG2 Q57.35, Q57.42) agrees. So do part 49 on payments with an origin, `5335` and `4943`, `payeeForPayout`, method `card`, `marginSold`, `setLineUnit`, and part 55 on `createDraftInChange`, `creditedLines`, `moveBilled`, contact as payer and `source` from a job.

## Second repairs (by the designer, 23 December 2026)

| Finding | Repair | Where in the design and specs |
| --- | --- | --- |
| N1 | `reverseLinkedPayment`: a counter-payment with the same origin on the first open day, mirror entry; December and January example down to 0; pairs both by `counter`; the same rule asked of T17I | 4.0, 4.7; Q53.117, Q53.219 |
| N2 | A part credit counts with the facts `consignment` has just written; the credit note's margin row is their second version. 150,000.00 less 10,000.00: tax 2,740.00 | 4.6, 10.1; Q53.96 |
| N3 | `booked` offers groups of journal lines (`group_id`, `defineBookingGroup`); a tie holds several lines | 4.11; Q53.186; 5389 |
| N4 | The sum is held with the request, on the advance or the invoice, and freed when it fails | 4.0, 4.9; Q53.147, Q53.220; 5337 |
| N5 | `receiveAdvanceInChange`, `recordUnplacedInChange`, `payBackAdvanceInChange`; one rule for refund, one for undoing | 10.2; Q53.116 |
| N6 | `closesCredited` = every line credited through its links; a credit that uses up the bill and leaves an advance line is refused, because T15I would never let that line be credited | 4.0, 4.7; Q53.113, Q53.214 |
| N7 | `undoes`: the whole receipt, in its own method | 4.7; Q53.110 |
| N8 | A tie to a reversed entry stops counting at once; `bank.untie` opens the bank line | 4.11; Q53.192 |
| N9 | `roles_see_cost` and the leak test cover entries too; TFIN7's lists need reading of entries and lines | D14, 4.10, 5; Q53.91, Q53.171, Q53.206 |
| N10 | Over the daily sum it waits, no yes helps; `payouts.refuse` ends it as `not_sent` | 4.9; Q53.232, Q53.237 |
| N11 | Said in 4.7 and for TSHO5 in 10.2: credit in full, new bill | 4.7, 10.2 |
| N12 | Payouts are out of `booked`; the transfer is a `ledger_account` | 4.11 |
| N13 | A cost after `released` goes to `stock_adjustment`; several advances share the fall in tax in the order of the lines | 4.7, 4.12; Q53.105, Q53.203 |
| Part 49 (2) | T17I brings the supplier functions and columns; TBUY3 and TFIN11 only use them | 4.0, assumptions |
| Part 49 (3) | `payeeForPayout` gives `approvedBy`; the second yes is another person | 4.9; Q53.232 |
| Part 49 (4) | Payouts off where the pack has `vendor_1099`, until the IRS rule is read | 4.9; Q53.238 |
| Names | TRNT5 dropped, `rental` added, paragraph "Asked of part 54" | 4.8, 10.3 |

Checked by a new script: 200,000 random lives over locked months with uses, credits, refunds held, sent and refused, receipts by mistake and undoing, 97,024 counter-payments among them; 200,000 consignments with up to four part credits: 0 faults. Open for the planner, in the specs of TFIN6, TFIN9, TFIN13 and TFIN14: a bill of total 0 closed by a credit note of 0 in T15I, the built forms of T15I, T18A and TWRK2, and the United States rule for payouts.

## Fitted to part 48 (24 December 2026)

By the designer, after part 48 was designed (`docs/design/part-48.md`). "Assumes" became "What this part uses of part 48" in the design, and "What this track uses of part 48" in every spec; no assumption about part 48 is open. The names of design 4.0 and section 10 that other parts use are unchanged.

| Point | What changed | Where |
| --- | --- | --- |
| Module `sale_money` | Five record types (the text said a template with four), four roles, the pages of eight tracks, `when`, `tables`, rank 55; `module.json` by the first track that is merged | D7, D30, 3.1; Q53.14, Q53.21, Q53.32, Q53.70; specs of TFIN1 to TFIN4, TFIN8, TFIN11, TFIN12, TFIN14 |
| Module `billing` | "Money held", "To invoice", "Invoice runs"; shared with TRNT2 and TRNT6, in all three packs | D30, 3.1; TFIN6S10, TFIN9S08, TFIN9S09 |
| Outside accounting | A route of Settings, no module | D30, Screens; Q53.173 |
| Pack section `financing` | Its form; plans are starting plans that count after a person published them; no yearly rate is shipped; `financing.plans.starting`, `startKey`; a new step, so TFIN1 has 13 | D31, 4.1; Q53.13, TFIN1S08 |
| Milestones | The pack can hide some; a company renames them as options. The pack no longer renames them | 4.5; Q53.72 |
| Facts of the fit rules | Read from `class`, `maker`, `first_use_on`, `usage_amount`, `branch`, `legal_entity`; `brand` is now `maker`; hidden is unknown | 4.1; Q53.7 |
| Tax without a margin leak | `registerSaleNet('margin', saleNet)`; consigned units through `consignmentPurchase`; `null` for who may not see unit costs | 4.6, 10.3; Q53.97 |
| Which holding a line sells | Stored with the line, proposed, can be chosen; `setLineUnit` takes an optional `holdingId` | D32, 3, 4.6, 10.3; Q53.94 |
| Own cost of a cover | One entry, on the holding of the sale also after the delivery, taken back at a cancel | 4.3; Q53.52 |
| The unit on its way | Made at the order with `orderUnit` by a person; before, only at the arrival, so the maker's bill had no unit | D33, 4.5; Q53.79 |
| Portal role | `for: 'portal'`, only our two types, a condition on every rule, the updates through the order | 4.5; Q53.70 |
| Unit costs in the ledger | One row per holding instead of a counter of rounds; a late bill of the first time leaves the second alone; replaced purchase costs; units on their way apart; other legal entity, rate and sale price as named differences; an archived unit | D32, 3, 4.12; Q53.201 to Q53.209 |
| Consigned unit in the ledger | Never in stock; its costs become cost of goods sold with the sale, a credit gives each back to its own account. The earlier text booked only the purchase | 4.12; Q53.203 |
| Who sees costs | `canSeeUnitCosts` in place of an own question; without units the right to read supplier bills | 4.0, 4.4, 4.6, 4.12; Q53.66, Q53.95 |
| Panels | Ten, with places, keys and `needs` | Screens; the step of each screen |
| Order of locks | `lockUnits` for all units of a document before the number | 4.0; Q53.86 |
| Needs | Each track names the tracks of part 48 it uses; none starts before TIP2 and TIP8 are in | 11; the catalog |

**The second repairs read once more.** N1 to N13 stand in design and specs as the table above this section says. Checked by hand again: the example of N1 ends at 0 on every account; N2 gives 13,700.00 and 2,740.00, and 640.00 + 9,200.00 + 160.00 = 10,000.00. Two texts were made exact: N9 asks about people with all their roles together, not about single roles (D14); N13's late costs now go by holding (4.12).

## Second independent review, 24 December 2026

An agent that had not seen the work read parts 49 and 53 against part 48; another read parts 55 and 57 and found one point here. The findings for this part, shortened:

- **M1 (with part 49).** The row of a purchase and the unit are locked in two orders: a settlement's job holds the row and waits for the unit, a posting holds the unit and waits for the row. And `marginSold` is asked without the lock of the unit, so a sale can be posted with old facts.
- **M5 (with part 49).** The bill of a settlement can be paid by hand or through the bank's file, and then once more by "send"; the second payment is booked nowhere.
- **M6.** `TFIN12`: taking back a cost after a full credit of a consignment books 135,500.00 twice; costs from before the start day stand as one sum per unit, so a replaced purchase cost leaves 160,000.00 for a unit of 80,000.00.
- **M8.** `TFIN13` builds in `T18A` without needing it; `T15U` is no need either.
- **M9.** No track connects the packs' sections, so starting plans and hidden milestones never appear.
- **S1.** After a part credit the margin on the unit's page is too high: 18,960.00 instead of 8,960.00.
- **S5.** Nobody gives `T17I` the kinds of origins. **S7.** `TFIN1S08` says three packs, the design two. **S8.** The bank pages are neutral but stand in `sale_money`. **S9.** A cover can cost twice, once at activation and once by the insurer's bill. **S10.** A sale in the owner's name has a difference without a name. **S11.** `TFIN10`'s title names payouts.
- **S1 of the second report.** The ledger does not follow an own set that goes with a sold unit (part 55): the stock stays too high, and later the cost lands in the wrong account.

| Point | What changed | Where |
| --- | --- | --- |
| M1 | One order: consignments, purchases by id, identifiers, all units, the rest; `consignment.check` first; facts judged and written only under the lock of the unit; test with 20 callers | 4.0; Q53.86 |
| M5 | An owned bill is no target; `settlement_line` stands in its place and calls part 49; a payout on its way offers nothing; `TFIN11` needs `TBUY3`; `TFIN14` tests both orders | 4.9, 4.11; Q53.193, Q53.231 |
| M6 | Replaced by one rule: every cost has a place, worked out from the facts, and goes there from where it stands. The opening is a list of cost entries; a cost without a bill only when ticked; new table `unit_stock_costs` | 3, 4.12; Q53.200 to Q53.206, Q53.221 |
| M8 | The mirror moves to `TFIN6S07`, which needs `T18A`, so `TFIN13` starts after `T15I` and `T15Q`, not after the ledger. No hole: until then a counter-payment is refused where the ledger posts by itself. `T15U`: whoever comes later runs the tests | 4.0; Q53.118, Q53.215, Q53.219 |
| M9 | `TFIN2` needs `TIP4` and connects `ports/pack.ts` for the part, tested with cars and boats in one company. `TFIN2` and not `TFIN8`, because it comes earlier and `TFIN8` needs it | 11; Q53.33 |
| S1 | A posted line answers what is left of the line less its tax: 137,260.00 net, 8,960.00; for an own unit 12,000.00 | 4.6; Q53.97 |
| S5 | `TFIN11S05` connects the kinds; test with `bank_match` | 4.0; Q53.194 |
| S7, S11 | Corrected | TFIN1S08; the title of TFIN10 |
| S8 | The two bank pages, their key and table are in `billing`; `TFIN11` is the fifth track of that module. Payouts stay | D30, 3.1; Q53.191 |
| S9 | A smaller repair than asked: the own cost of a supplier's cover is an expected cost, so the insurer's bill cannot double it; part 49's split also offers to take the entry back, and a cancelling accepts that. A guarantee of our own is real at once | 4.3; Q53.52 |
| S10 | Named `sold_for_owner`, not compared | 4.12; Q53.208 |
| S1 of the second report | A pair of `goods` entries makes one holding carried by the other; its costs, later bills too, go where the other's go: 10,450.00 cost of goods sold, margin 1,550.00 | 4.12; Q53.222 |

Checked by a new script of the rule of 4.12: both cases of M6 and the set, in every order of the events, end as the examples say; 200,000 random lives with own and consigned holdings, sales, credits, releases, taken-back and rewritten costs, a set put into a unit and taken out again, events late, swapped and doubled: 0 differences between the accounts and the facts. The script leaves out days, locked months, currencies and several legal entities; KFN11 has them.

## Fitting to parts 52 and 56, review

25 December 2026, by an agent that wrote none of it. Read: the three commits after the files were brought over (the fitting of parts 49, 53, 55 and 57; the changes part 52 asked of parts 48, 50, 51 and 54; the repairs between the designs with the plan's numbers), against `docs/design/part-52.md` 5.4, `docs/design/part-56.md` 12 and the design each line stands in. The findings on parts 49, 55 and 57 stand here too, because the money of all four was read as one.

**Verdict.** Every change that 5.4 and 12 ask of the four parts is made, and in the meaning written there. Four places were wrong about money and are repaired; three small ones too. Three points were left for a decision and are decided below.

### Worked through with figures

| Case | Figures | Result |
| --- | --- | --- |
| Own unit, tax on the margin, part credit | bought 80,000.00, sold 100,000.00, tax 4,000.00; credit 5,000.00: part 52 sets the price to 95,000.00, tax 3,000.00, net 92,000.00, margin 12,000.00; a second 5,000.00: 90,000.00, 2,000.00, 88,000.00, 8,000.00 | right, and never taken off twice: `setSalePrice` writes the whole price that is left, with `was` |
| Two credits at once | both read 100,000.00; the second gets `price_changed` and reads again | right (part 48, 10.2) |
| Credit under the purchase price | 75,000.00 left: tax 0.00, margin -5,000.00 | right |
| Full credit, the price left standing | part 52 writes no zero; the line sells nothing any more | was open: the new wording could be read as 100,000.00 less 0.00 tax, a gain of 20,000.00 on a unit that is not sold. Repaired |
| Consignment in our own name | 150,000.00, commission 8 %, costs 2,500.00: owner 135,500.00, tax 2,900.00, kept 9,600.00; credit 10,000.00: owner 126,300.00, tax 2,740.00, kept 8,960.00; the credit note books 9,840.00 and 160.00 | right in 4.6, in part 49's 13.5 and in Q49.68, all three ways |
| Rounding | 18,666.50 gives 3,733.30; 2,345.67 gives 469.13 | right, half away from zero, once per line |
| Deposit in two parts | 10,000.00 asked, 5,000.00 and 5,000.00 received | was open, see M3 |
| Deposit, ordinary tax | 100,000.00 with tax, 10,000.00 paid: 8,000.00 and 2,000.00; final bill 72,000.00 net, 18,000.00 tax, 90,000.00 to pay | right; 10,000.02 leaves 0.01 in `rounding` |
| Deposit, tax on the margin or another currency | `advanceKind` answers `security`; a payment on the posted bill, no line | right; the three reasons are all that `requestAdvance` checks |
| Part payment | the sale invoice keeps price and tax, two payments set off | right: no credit, so the price of the unit does not move |
| A case from a deal | covered for the price it was opened with; price, seller and currency frozen from `agreed` | right, with S2 and S3 |

### MUST, repaired

- **M1. `marginAllowed` said no for every unit on consignment.** Such a unit has no facts of its own before the sale (4.6), and Q53.98 answered `false` without facts. The offer would then carry full tax: 30,000.00 on 150,000.00 instead of 2,900.00, and part 49 says such a unit is sold in our own name only with tax on the margin. Now the facts are those the `check` finds, `consignmentPurchase` included. Design 10.1; Q53.98.
- **M2. `marginAllowed` has no buyer, and its test said it equals `marginEligibility` over the twenty deals**, one of which has a buyer abroad. Now written: it answers for a sale at home to a private buyer on that day; the posting asks again and may refuse. Design 10.1; Q53.98. What is left: see "For a decision".
- **M3. The command id of `applyAdvances` for a sale named "the sum that was receivable".** Read as `left`, two equal parts of a deposit give the same id, and the second 5,000.00 is never used: the customer is asked for it again on the final bill. Now: the sum is all that was ever received (`received`), which only grows; tests for two equal parts and for a use a person took back. Design 10.2; Q53.104.
- **M4. A case linked to a sale could never pay for another.** `linkCaseToSale` frees the link only while the case is not `agreed`, and refuses another sale. A sale lost after the signature left the case tied to it also after `reopen`. Now `reopen` empties the link with the price and the terms. Part 49, 10; Q49.60.

### SHOULD, repaired

- **S1.** A line credited in full is answered as unsold (the full-credit row above). Design 4.6; Q53.97, with tests for the second credit, the loss and the full credit.
- **S2.** `reopen` and `decide` refuse a case from a deal in every state, also after `endAgreedCase`: else a deal that ended could be agreed again at its old price without an approval. Part 49, D9; Q49.40.
- **S3.** D9 said that nothing of the subject can change after the agreement, and `completeAgreedCase` writes identifier and class then. The exception is now written, with what it never touches. `docs/DECISIONS.md` said "a changed price needs its own approval" for a price that cannot be changed: corrected.

### Checked and right

- Needs: `TFIN2` and `TFIN4` need `TFIN1`, `TFIG2` needs `TBUY1`; `TSAL2` brings neither. All 285 tracks of parts 39 to 59 read by a script: no circle, also with `TWRK1` needing `TSAL0` (which needs `TUI01` only). No need in the four files that names a track of no file but those of the older catalog.
- Priorities: every track that `main` has keeps `main`'s; the new ones have 6.
- Steps: 20, 15, 16, 14, 9, 5 = 79 for part 49; each spec has as many step rows as its track says; the plan's 1,408 is the sum of parts 48 to 57.
- The eight new requirement ids are used once each; `EXTENSION_ORDER` has six keys everywhere; no place still says "what is left of the line" or that `TSAL2` brings `TBUY1`.
- Part 55: the purposes `rental` and `offer`, the source `offer_line` with `lineKey`, `sale.offer.accepted` and `sale.offer.line_removed`, `endAgreement` at the return and at the end of storage are part 52's names. Part 57: `undone` is counted by `decided_on` and with no amount; three, five and one more per period; 15 and 16 for the sellers.
- Ranks: `market` 87, `campaigns` 85, `recurring.billing` 42 beside `work_orders` 40.

### Decided by the chain session, written in with this review

- **`TWRK1` needs `TSAL0`.** `TSAL0` makes the core of followers, the erasers and the redactions first; `TWRK1` uses them and writes no core. Part 54 (4.4, 15), part 52 (4.5, A54-52-3), the specs of `TWRK1` and `TSAL0`, `autobuild/tracks/part-54.json`.
- **A part credit on an invoice that no sale of part 52 follows**: first kept as written (the price is not lowered, `TFIN12` names `sale_price_differs`, a person lowers the price), then changed by point 1 below, because the figures showed this: until a person acts, the unit's page and the report "outcome of one unit" (`figures.units.outcome`, which reads `unitMargin`) show the margin too high by the credit: 17,000.00 instead of 12,000.00 for the own unit, 18,960.00 instead of 8,960.00 for the consignment, which is S1 of the first review again for these invoices. No figure of sales or sellers is touched, because those read the sale's own fields. The name stands only in `unitStock.compare`.

### Decided after this review (the chain session of chain F, 25 December 2026), and written in

1. **The lower of the two.** The margin of a sold unit is counted with the lower of the price as it stands and what is left of its invoice line (`soldLineLeft`). Worked out again, prices with tax, bought for 80,000.00 and sold for 100,000.00: a credit of 5,000.00 without a sale of part 52 gives 12,000.00 (the price alone: 17,000.00); the consignment 8,960.00 (else 18,960.00); a person lowers the price to 95,000.00 before the credit: 11,000.00 and the page says that the invoice still bills 100,000.00, after the credit 12,000.00 and nothing is said; lowered after the credit: 12,000.00; two credits: 8,000.00; a credit taken back while the price stands at 95,000.00: 11,000.00 with the sentence, 16,000.00 once the price is set right; 10,000.00 EUR with 500.00 EUR credited: 9,500.00 EUR counts, compared in the currency of the line, and a price in another currency is not compared but said. In no row is a credit taken off twice, because nothing is subtracted from the price. The page says it in words and offers `units.salePrice.set`, a new procedure of `TIP3` (Q48.313), since no person could set the sale price of a sold unit before. Design 4.6, 4.12, 13; Q53.97, Q53.99, Q53.208; part 48, 4.4.
   Left open, not ours: the reader for ordinary tax is `T15K`'s. Until it asks `soldLineLeft`, a line with ordinary tax and no sale of part 52 shows the net of the old price (100,000.00 instead of 95,000.00 for 125,000.00 with 6,250.00 credited); `TFIN12` names it.
2. **`marginAllowed` takes the buyer as an optional argument** and answers `{ allowed, assumed }`: without a buyer `assumed` is `home_private`, which a caller must show. Design 10.1, 10.3; Q53.98. The callers of parts 52 and 56 still write `Promise<boolean>`; their sentences were handed to the agent that edits those parts.
3. **`openAgreedCase` with the same origin and another price, currency or seller is refused as `origin_differs`**; with the same ones it answers `repeated: true`. Part 49, 5 (case 18) and 10; Q49.40. Part 56's Q56.1510 is to be fitted by its own agent.

Each new promise has a test that fails without it: the rows of the table in 4.6 one by one (Q53.99), the type of the answer of `marginAllowed`, the refused second price with the first case unchanged.
