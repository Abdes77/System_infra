# Spec of track TBUY3: a unit in part payment, its loan, and paying a private seller

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D2, D10, D17 to D20, D24, 3.3, 4.4, 5, "Screens", 13.2, 13.3). A customer pays part of a purchase with a unit of their own. Its value is set off against the sale invoice, its loan is paid to the lender, the rest is paid out,
and a loan larger than the value is billed. The same settlement pays any private seller. Needs: TBUY1, T15I (sale invoices), T17I (supplier bills), TFIN13 (payments with an origin inside another change, draft sources; it brings T15Q), TIP8 (its record types and pages join the module's layer).
Migrations 4940 to 4959 are this track's. Step ids `TBUY3S01` and on. Branch `claude/final-build-tbuy3`. Held: no track of parts 49 to 57 starts before TIP2 and TIP8 are in main or in the lane as code.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only.

## Where the track starts

- From TBUY1: the case with its states (`ordered` is bought and not here yet), `agree` with `terms_hash`, `takeIn`, `arrived`, `undoIntake`, `purchases.ts`, the module's layer, the ports, the guards, the stop.
- T15I: `postInvoice`, `creditInvoice`, `recordPayment(ctx, { documentId, paidOn, amount, method, reference?, note?, commandId })`, `voidPayment`; methods `bank`, `card`, `cash`, `other`; more than the open amount is refused. **There is no non-cash payment and no prepaid amount on an invoice.** T17I: `postPurchaseInvoice`, `creditPurchaseInvoice`, `recordSupplierPayment`, `voidSupplierPayment`; `supplier_invoice_number` is required and unique per entity, supplier and kind; the paper goes to `scan`. Both were plans when this was written: read the merged code first.
- T18A and T17L book these documents. Method `other` uses the account role `other_payment` on both sides (Sweden 1680, United States 1060). A product can carry `revenue_account` and `expense_account`.
- The Swedish pack has no purchase code for "no tax was charged": code category O is for sales only, category E is the exemption of health care and education.
- TFIN13 (design 53, 4.0): `recordPaymentInChange` with `origin { kind, id }`, `definePaymentOrigin`, `reverseLinkedPayment`, `undoDayOf`, `defineDraftSource`, `removeDraftInChange`. T15Q: `createDraftInChange` with a fixed `id`, `customerId: null` and `buyer` for a private person. T17I (its Q17.57, step T17IS25): `recordSupplierPaymentInChange` with `origin`, `reverseLinkedSupplierPayment`, `undoDayOfSupplier`. Both answer `linked_payment` to everybody but the owner of the origin. This track writes none of them and has no migration for the origin.
- A private person stands on an invoice as `buyer_name`, `buyer_address`, `buyer_email`, `buyer_country` with an empty `customer`, **without a link to the contact**. A supplier bill demands a company as `supplier`; `supplier_name` and `supplier_country` are free fields.

## Requirements

- **Q49.41 The arithmetic.** `settle({ value, loan, saleOpen })` in `@erp/buying` gives, for the seller's bill, `to_lender` min(value, loan), `set_off` min(rest, saleOpen), `to_seller` the rest; for the lender's bill `to_lender` loan − value when positive (`shortfall`). `checkLines` demands both sums. All numbers of design 13.2 and 13.3 are tests.
- **Q49.42 Tables and types.** `4940` to `4942` as design 3.3; the types payee, settlement and settlement line, their rules in the module's roles and their pages in `templates/modules/buying/`, with the next version in `module.json`; an account, holder or party of a payee cannot be changed even with the system switch, only emptied as design D20; a set-off line without both payments cannot be `recorded`; the loan columns of the case are frozen with the others.
- **Q49.43 The part payment.** A case of kind `part_payment` holds what it pays for (id of a unit or a sale, resolved through `ports/sale.ts`; empty for a purchase that stands alone), lender, reference, loan amount and the days it is valid. `partPayment.terms` gives value, loan, what it pays, shortfall and `termsHash` for the offer and the agreement.
- **Q49.44 One intake from the signature.** `agreement.signed` with the same `termsHash` buys the unit for the agreed value: one unit, whatever number of events, workers or stops. It is `ordered` until it is handed over (`arrived`), or `taken_in` at once when it already stands in our house. Another hash: nothing is taken in and the responsible person is told (`terms_differ`). Without part 52: `takeIn` with the signed paper, the same function.
- **Q49.45 Setting off.** A `set_off` line writes one payment on the sale invoice and one on the seller's bill, both of method `other`, both with the line as `origin`, in one change. The sale invoice keeps its full price and tax. **Same party** as design D17: a company is the invoice's `customer`; for a private person `saleOf` names the contact, else a person confirms it at `approve` and is stored. When the sale record names another contact, a confirmation cannot overrule it. An invoice of our own made by the settlement of a consignment is proven by that settlement (`same_party_by` = `settlement`, used by TBUY4). Refused with a code: other party, entity or currency, a draft, more than open on either side, no rule in the pack.
- **Q49.46 The documents.** `settlements.prepare` works for a case in `ordered` or `taken_in`, compares `terms_hash`, and creates, with ids fixed before, the draft bill of the seller (a private one: supplier = the setting `privateSupplier`, the person's name and country in `supplier_name` and `supplier_country`), and if needed the lender's bill and the invoice of the difference (a private one with `buyer_*`). The contact stays on the settlement. Called again, or after a stop at any write, there is one of each. Refused before anything is written: `item_missing`, `item_accounts`, `private_supplier_missing`, `order_required`. A business seller's own bill can be linked instead, but not one with shares of TBUY5 (`bill_has_shares`, asked under the lock of the bill's row through a function that answers "none" while TBUY5 is not there). Invoices are made with `createDraftInChange`, bills through the store. The drafts are registered with `defineDraftSource({ key: 'settlement', owns, removed })`, without `moved`; `removeDraftInChange` with `by: 'settlement'` is the way to take one back.
- **Q49.47 The lines.** At most 10, over several methods and payees; the lines on each bill add up to value and shortfall, else refused with the difference; amounts above zero; every payee belongs to the right party (`payee_of_other_party`); cash only up to `cashPayoutLimit`.
- **Q49.48 A loan larger than the value.** The seller's bill goes to the lender in full; the lender's second bill and the invoice to the seller are both over the difference, on the settlement item, with `PNOTAX` and `NOSUPPLY`; the account of that item is zero afterwards and the seller owes exactly the difference. Where TFIN5 is merged, the line of that invoice gets `setLineUnit` with the role `other`: it sells no unit. `settlements.setLoan { id, amount, on, fileId, commandId }` replaces the agreed figure by the lender's of the payment day, before `approve` only and never without its paper (`loan_actual_file`); posted documents of the difference must be credited first (`difference_posted`). The statement shows both figures.
- **Q49.49 Approve, record, send.** `approve` refuses `not_arrived` while the case is `ordered` (setting `payBeforeArrival`, off): nothing is paid or set off for a thing that is not here. It checks design 4.4 point 4 again and fixes `lines_hash`; `record` locks settlement, sale invoice, bill in this order; a line is recorded once, also with 100 calls at once; `done` when all are recorded. `definePayoutSender`, `payeeForPayout` (account, payee id, fingerprint, approved fingerprint, `blocked`, `approvedBy`) and `payoutResult` as design 4.4 and 10: **only this track writes the supplier payment**, with method `card` for a payout through a provider, because it leaves the clearing account the provider pays from (design 53, 4.9); `waiting` (held by the sender, with its reason), `sending` and `unknown` block sending again, recording and reversing. `failed` puts the line back to `planned` with its reason (`not_sent`, `payee_changed`, the provider's); a payee replaced meanwhile does not do that by itself. A refused `send` (`payout_reporting_rule`) leaves the line `planned`, to be paid by bank transfer. A stop of the module blocks sending but never `payoutResult`: that money has already left. Tested with a stand-in that answers waiting, refused, paid, failed with each reason, late, twice and never.
- **Q49.50 Going back.** `reverseLine { lineId, reason, on? }` undoes both payments of a set-off or none; the line stays as `reversed` and a new one can be added. **Nothing else can undo one half**: `voidPayment`, `voidSupplierPayment` and a credit note that would bring a document under its linked payments answer `linked_payment`. **A locked month** (design D17): `undoDayOf` for the invoice and `undoDayOfSupplier` for the bill are asked first; if either month is locked, both halves are undone with `way: 'counter'` and the same `on` (chosen, else today, else the first open day after it); two different days in the answers: nothing is written (`undo_day_differs`). Tests: invoice's month locked, bill's month locked, both, none, the chosen day locked too; each time `other_payment` is 0 on every day, the locked month is unchanged, a second call undoes nothing more, and both documents can then be credited in full. TBUY1's `undoIntake` now also lists posted bills and recorded lines that stand in the way; after the reversal and the credit it runs as design D10 (the bill's cost was taken back by Q49.55) and the case is `lost`. A second settlement gets the number `…-2`.
- **Q49.51 Payees.** Design D20: new account = new payee; second person with a way of checking (setting `secondPersonForPayee`, on); IBAN and BIC checked with `ibantools`; a line is bound to the salted fingerprint; a replaced payee sends the line back to planned and tells finance and the responsible person. Account and identity number are masked everywhere but in `payees.list` for `payee_read`; reading them in full writes an audit row. A payee that is `replaced` or `blocked` can be erased through the platform's erasure (tag `personal`); recorded lines keep their fingerprint.
- **Q49.52 Own receipt and statement.** For a private seller: number from the case, print template with the facts the pack asks for, signed copy as `scan`; a payment statement for the seller. Without `buying.ownReceipt` in the pack it is refused (`country_rule_missing`).
- **Q49.53 The country pack.** A closed section `buying { partPayment, ownReceipt, consignment }` in `packages/country-packs/src/format.ts` and `validate.ts` (`consignment` with one entry per way of selling, filled by TBUY4); for Sweden `partPayment` and `ownReceipt` filled, with the new codes `PNOTAX` (purchases) and `NOSUPPLY` (sales), each with a text of its own; for the United States all empty. The rules in the design are from memory: the step reads the official source (Skatteverket; for the receipt also Bokföringslagen), lists it under `sources` and raises `version`. What it cannot confirm stays off. Two tests: neither code reaches a box of the tax report; and `NOSUPPLY` stands **after** `O`, so that `findTaxCode` with category O still gives `O` (it takes the first code in pack order) and a service sold outside the EU prints its text as before.
- **Q49.54 The pair.** The kind `settlement_line`, registered with `definePaymentOrigin({ kind, onCredit: 'refuse' })`. `settlement/pair.ts` is the only file that calls the payment functions of both sides: `recordPair` and `undoPair`, each in the change of its caller, locks in the order of Q49.49. Tests of both sides against the real code of TFIN13 and T17I: `invoicing.payments.void`, `purchasing.payments.void`, another origin, and a credit note on the invoice or the bill answer `linked_payment`; an error in the second half leaves nothing of the first. No test of T15I, T17I or TFIN13 is edited.
- **Q49.55 Books, costs, facts.** With T18A and T17L in main the entries equal design 13.2 and 13.3, `other_payment` and the item's account end at zero, and the tax report is the same as without the part payment. The job `buying.settlement.bill` gives the unit its purchase cost from the posted bill, in base currency as booked, through TBUY1's `setPurchaseCost` (source `bill`), on the holding of the purchase: never twice, also when the case had already written one, when the bill is posted before the unit arrives, and when the bill is older than the intake. On a posted credit note of that bill the same job takes the cost back (`takeBackPurchaseCost`, full credit) or lowers it (part credit); a second settlement of the case then sets its own. The purchase facts keep the agreed value with the loan in it, and are replaced only while `marginSold(ctx, [purchaseId])` (TFIN5; the id is `facts.source.id`, at most 200 a call) does not name this purchase; before TFIN5 is merged the port answers "none".
- **Q49.56 Isolation.** Attack cases 1, 3, 10, 11 and 12 of design 5; a buyer without `settle` can prepare nothing and pay nothing.
- **Q49.57 Documents.** Assistant rows (payees `never`, settlements `always`), `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md` (changed bank details, a set-off torn apart), `docs/RUNBOOK.md` (an unknown or waiting payout, a set-off undone in a locked month), `docs/DECISIONS.md`, `THIRD_PARTY.md` where needed.
- **Q49.58 Screen: part payment and settlement.** Block `buying.settlement` as the design's table: what still has to be placed is always visible; the lender's figure of the day with its paper; the same-party check shows both names; a `waiting`, `failed` or `unknown` payout says why and what to do; before a reversal the way and the day are shown. A list of open settlements for finance.
- **Q49.59 Screen: payees.** Block `buying.payees`: add, confirm with the way of checking, block; the typist sees why they cannot confirm.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY8 settlement | after every server test: lines on the seller's bill = value, on the lender's = shortfall, both payments of a set-off or none, clearing account zero, one purchase cost per holding and none after a full credit of the bill; 100 parallel records without a double payment or a deadlock; a stop after each write; a payout leaves the bank account untouched and lowers the account of `card` | `pnpm test packages/server/test/buying/settlement` |
| Arithmetic | 100,000 random cases: sum exact, no negative line, shortfall right | `pnpm test packages/buying/test/settle.test.ts` |
| KBUY3 intake from a signature | 50 equal events at once: one unit | `pnpm test packages/server/test/buying/agreement.test.ts` |
| KBUY13 off | tenant: 60 s; all tenants: 10 s; recorded payments stay readable | `pnpm test packages/server/test/buying/off.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements | `pnpm kpi:k3`, `pnpm kpi:k6` |
| KBUY14 screens | every screen: 0 findings, right at 390 and 1,280 px, light and dark | `pnpm test:a11y`, component tests |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: the keys `buying.part_payment` and `buying.settlements` are off. Recording and voiding a payment works as before; only a payment made by a set-off is voided on its settlement.

## Reuse

Invoices, supplier bills, payments, print, notices as they are. npm: `ibantools` 4.5.4, "MIT or MPL-2.0" on the registry, taken under MIT; check licence and version again when adding it. Written new: the arithmetic, payees, the settlement.

## What it uses of part 48

The module's layer (TIP8); units only through TBUY1's `purchases.ts` and `intake.ts`. Only S01 needs nothing of part 48. Paying a private seller for a thing that is no unit works without the module `unit`.

## Independent review

S15, Fable at high effort, before the merge: this moves money and guards bank details. It examines the pair (Q49.54) and its undoing in a locked month, `record`, `payoutResult`, `reverseLine`, the order of locks, payees and their masking, and the pack's rules against their sources.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (new tables) and `docs/contracts/permissions.md` 6.1 with `system-importers.allow.json` (`payees.ts`, `settlements.ts`), wording in design section 6; each with a `- CONTRACT` line and the review of its step.

## Out of scope

Sending money through a provider (TFIN14; it registers a `definePayoutSender` and writes no payment for our lines); the offer and the agreement (TSAL2, TSAL3); tax on the margin (TFIN5); advances (TFIN6); setting off in two currencies.

## Decisions taken by default

- The value of the old unit is a payment, never a discount: full price and full tax on the sale invoice.
- Setting off, and the own receipt, are off in a country without a verified rule. There, purchase, intake and paying a business seller on its bill work.
- Private sellers share one supplier record; the person is kept on the settlement.
- A new bank account needs a second person.
- Finance settles; the buyer does not.
- Nothing is paid or set off before the thing is here; a company can switch that off.

## Screens

Look: `autobuild/designs/vanyre/`; states, phone and the rule for new blocks: section "Screens" of the design. Words from the catalog and the pack's terms, `start/end`, design tokens, data only through the hooks of `@erp/blocks`. One short browser path per group, the rest as component tests; the time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Part payment on a case; settlement; list of open settlements | `records.*`, `buying.partPayment.terms`, `buying.settlements.*` | S13 |
| Payees | `buying.payees.*` | S14 |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBUY3S01 | The arithmetic | build | `settle`, `checkLines`. `pnpm test packages/buying` | sonnet, medium | opus, high | Q49.41, Q49.47 |
| TBUY3S02 | Tables, types, keys | build | `4940` to `4942`, module objects. `pnpm check`, `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.42 |
| TBUY3S03 | The pair of payments | build | `settlement_line`, `recordPair`, `undoPair` with a locked month. The suites of T15I, T17I and TFIN13, unchanged; `settlement/pair.test.ts` | opus, high | opus, high | Q49.50, Q49.54 |
| TBUY3S04 | The country pack | build | Section, `PNOTAX`, `NOSUPPLY`, sources. `pnpm test packages/country-packs` | opus, high | opus, high | Q49.53 |
| TBUY3S05 | Payees | build | `payees.*`, masking, erasing, notice. `payees.test.ts` | opus, high | opus, high | Q49.51 |
| TBUY3S06 | Part payment and signature | build | Case fields, `partPayment.terms`, `buying.agreement`. `agreement.test.ts` | opus, high | opus, high | Q49.43, Q49.44 |
| TBUY3S07 | The documents | build | `prepare`, `setLoan`, receipt, statement. `settlement/prepare.test.ts` | opus, high | opus, high | Q49.46, Q49.48, Q49.52 |
| TBUY3S08 | Lines and approval | build | `setLines`, `approve`, same party. `settlement/lines.test.ts` | opus, high | opus, high | Q49.45, Q49.47, Q49.49 |
| TBUY3S09 | Recording, sending, going back | build | `record`, set-off, payout port, `reverseLine`; KBUY8. `settlement/record.test.ts` | opus, high | opus, high | Q49.45, Q49.49, Q49.50 |
| TBUY3S10 | Costs, undo, facts | build | `buying.settlement.bill`, `undoIntake` with documents. `settlement/costs.test.ts` | opus, high | opus, high | Q49.50, Q49.55 |
| TBUY3S11 | The books | test | Entries of design 13.2 and 13.3, tax report. `settlement/ledger.test.ts`; without T18A or T17L in main the entries are checked with the rules of those branches' specs and the step leaves a line for the track that comes later | opus, high | opus, high | Q49.48, Q49.55 |
| TBUY3S12 | Isolation, off, cost | test | Attack cases, assistant rows. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3` | opus, high | opus, high | Q49.56 |
| TBUY3S13 | Screen: settlement | build | Block `buying.settlement`, list; one browser path. Component tests, `pnpm test:a11y` | opus, high | opus, high | Q49.58 |
| TBUY3S14 | Screen: payees | build | Block `buying.payees`. Component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q49.59 |
| TBUY3S15 | Independent review | review | Design 5 for TBUY3; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY3S15` | opus, high | **fable, high** | all |
| TBUY3S16 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.57 |

Order: S01 to S04 first (independent); S05 and S06 after S02; S07 after S01, S04, S06; S08 after S05 and S07; S09 after S03 and S08; S10 after S09; S11 and S12 after S10; S13 after S09; S14 after S05; S15, S16.
