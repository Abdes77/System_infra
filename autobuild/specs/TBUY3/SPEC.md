# Spec of track TBUY3: a unit in part payment, its loan, and paying a private seller

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D10, D17 to D20, 3.3, 4.4, 5, 13.2, 13.3). A customer pays part of a purchase with a unit of their own. Its value is set off against the sale invoice, its loan is paid to the lender, the rest is paid out,
and a loan larger than the value is billed. The same settlement pays any private seller. Needs: TBUY1, T15I (sale invoices), T17I (supplier bills).
Migrations 4940 to 4959 are this track's. Step ids `TBUY3S01` and on. Branch `claude/final-build-tbuy3`. Held by the owner's order 61 until the interface of TIP1, TIP2 and TIP3 is in main or in the lane.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only. No screen is built.

## Where the track starts

- From TBUY1: the case, `agree` with `terms_hash`, `takeIn`, `buying.intake`, the ports, the guards, the stop.
- T15I: `postInvoice`, `creditInvoice`, `recordPayment(ctx, { documentId, paidOn, amount, method, reference?, note?, commandId })`, `voidPayment`; methods `bank`, `card`, `cash`, `other`; more than the open amount is refused. **There is no non-cash payment and no prepaid amount on an invoice.** T17I: `postPurchaseInvoice`, `creditPurchaseInvoice`, `recordSupplierPayment`, `voidSupplierPayment`; `supplier_invoice_number` is required and unique per entity, supplier and kind; the paper goes to `scan`. Both were plans when this was written: read the merged code first.
- T18A and T17L book these documents. Method `other` uses the account role `other_payment` on both sides (Sweden 1680, United States 1060). A product can carry `revenue_account` and `expense_account`.
- The Swedish pack has no purchase code for "no tax was charged": code category O is for sales only, category E is the exemption of health care and education.
- Pattern for "do it inside my change": part 16, `createMoveInChange`, `postMoveInChange`.

## Requirements

- **Q49.41 The arithmetic.** `settle({ value, loan, saleOpen })` in `@erp/buying` gives the lines `to_lender` min(value, loan), `set_off` min(rest, saleOpen), `to_seller` the rest, and `shortfall` = loan − value when positive. The lines always add up to the value. All numbers of design 13.2 and 13.3 are tests.
- **Q49.42 Tables.** `4940` to `4942` as design 3.3; an account, holder or party of a payee cannot be changed even with the system switch; a set-off line without both payments cannot be `recorded`.
- **Q49.43 The part payment.** A case of kind `part_payment` holds what it pays for (id of a unit or a sale, resolved through `ports/sale.ts`; empty for a purchase that stands alone), lender, reference, loan amount and the days it is valid. `partPayment.terms` gives value, loan, what it pays, shortfall and `termsHash` for the offer and the agreement.
- **Q49.44 One intake from the signature.** `agreement.signed` with the same `termsHash` takes the unit in with the agreed value: one unit, whatever number of events, workers or stops. Another hash: nothing is taken in and the responsible person is told (`terms_differ`). Without part 52: `takeIn` with the signed paper, the same function.
- **Q49.45 Setting off.** A `set_off` line writes one payment on the sale invoice and one on the seller's bill, both of method `other`, both naming the line, in one change. The sale invoice keeps its full price and tax. Refused with a code: other party, entity or currency, a draft, more than open on either side, no rule in the pack.
- **Q49.46 The documents.** `settlements.prepare` creates, with ids fixed before, the draft bill of the seller, and if needed the lender's bill and the invoice of the difference. Called again, or after a stop at any write, there is one of each. A business seller's own bill can be linked instead.
- **Q49.47 The lines.** At most 10, over several methods and payees; another sum than the value is refused with the difference; amounts above zero.
- **Q49.48 A loan larger than the value.** The seller's bill goes to the lender in full; the lender's second bill and the invoice to the seller are both over the difference, on the item "Loan settlement", outside the scope of tax; the account of that item is zero afterwards and the seller owes exactly the difference. The lender's figure of the payment day replaces the agreed one with its paper; the statement shows both.
- **Q49.49 Approve and record.** `approve` checks design 4.4 point 4 again and fixes `lines_hash`; `record` locks settlement, sale invoice, bill in this order; a line is recorded once, also with 100 calls at once; `done` when all are recorded.
- **Q49.50 Going back.** `reverseLine` voids both payments of a set-off or none. A closed period is refused by T15I or T17I and the answer passed on. TBUY1's `undoIntake` now also lists posted bills and recorded lines that stand in the way; after credit and void the unit's ownership ends, the expected costs are taken back and the case is `lost`.
- **Q49.51 Payees.** Design D20: new account = new payee; second person with a way of checking (setting `secondPersonForPayee`, on); IBAN and BIC checked with `ibantools`; a line is bound to the fingerprint; a replaced payee sends the line back to planned and tells finance and the responsible person. Account and identity number are masked everywhere but in `payees.list` for `payee_read`; reading them in full writes an audit row.
- **Q49.52 Own receipt and statement.** For a private seller: number from the case, print template with the facts the pack asks for, signed copy as `scan`; a payment statement for the seller. Without `buying.ownReceipt` in the pack it is refused (`country_rule_missing`).
- **Q49.53 The country pack.** A closed section `buying { partPayment, ownReceipt, consignment }` in `packages/country-packs/src/format.ts` and `validate.ts`; for Sweden filled, with the new purchase code `PNOTAX`; for the United States `partPayment` stays empty. The rules in the design are from memory: the step reads the official source (Skatteverket; for the receipt also Bokföringslagen), lists it under `sources` and raises `version`. What it cannot confirm stays off.
- **Q49.54 Payments inside a change.** `recordPaymentInChange(c, …)`, `voidPaymentInChange(c, …)` and both for supplier payments, cut out of T15I and T17I. The procedures call them; no test of T15I or T17I is edited.
- **Q49.55 Books, costs, facts.** With T18A and T17L in main the entries equal design 13.2 and 13.3, `other_payment` and the item's account end at zero, and the tax report is the same as without the part payment. Unit cost: from the posted bill (`cost_by = 'bill'`), key `purchase:<caseId>`, never also at intake. The purchase facts of TBUY1 then name the bill as their source; the price in them stays the agreed value with the loan in it, and they are replaced only while `marginSold` says no.
- **Q49.56 Isolation.** Attack cases 1, 9, 10 and 11 of design 5; a buyer without `settle` can prepare nothing and pay nothing.
- **Q49.57 Documents.** Assistant rows (payees `never`, settlements `always`), `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md` (changed bank details), `docs/RUNBOOK.md`, `docs/DECISIONS.md`, `THIRD_PARTY.md` where needed, section 10 of `docs/design/part-15.md` and `part-17.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY8 settlement | after every server test: lines = value, both payments of a set-off or none, clearing account zero; 100 parallel records without a double payment or a deadlock; a stop after each write | `pnpm test packages/server/test/buying/settlement` |
| Arithmetic | 100,000 random cases: sum exact, no negative line, shortfall right | `pnpm test packages/buying/test/settle.test.ts` |
| KBUY3 intake from a signature | 50 equal events at once: one unit | `pnpm test packages/server/test/buying/agreement.test.ts` |
| KBUY13 off | tenant: 60 s; all tenants: 10 s; recorded payments stay readable | `pnpm test packages/server/test/buying/off.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements | `pnpm kpi:k3`, `pnpm kpi:k6` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys `buying.part_payment` and `buying.settlements` are off and no screen exists. Recording a payment on an invoice or a supplier bill works as before.

## Reuse

Invoices, supplier bills, payments, print, notices as they are. npm: `ibantools` 4.5.4, "MIT or MPL-2.0" on the registry, taken under MIT; check licence and version again when adding it. Written new: the arithmetic, payees, the settlement.

## Assumptions about part 48 used here

A48-1 to A48-4, A48-49-2 (create with a given id), through `ports/unit.ts`. S01, S03, S04, S05 and S08 need nothing of part 48. Paying a private seller for a thing that is no unit works without it.

## Independent review

S13, Fable at high effort, before the merge: this moves money and guards bank details. It examines the four functions of Q49.54, `record`, `reverseLine`, the order of locks, payees and their masking, and the pack's rules against their sources.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (new tables) and `docs/contracts/permissions.md` 6.1 with `system-importers.allow.json` (`payees.ts`, `settlements.ts`), wording in design section 6; each with a `- CONTRACT` line and the review of its step.

## Out of scope

Sending money through a provider (TFIN6; `definePayoutSender` is the place for it); the offer and the agreement (TSAL2, TSAL3); tax on the margin (TFIN5); advances (TFIN6); setting off in two currencies.

## Decisions taken by default

- The value of the old unit is a payment, never a discount: full price and full tax on the sale invoice.
- Setting off is off in a country without a verified rule; buying, intake and paying work there.
- A new bank account needs a second person.
- Finance settles; the buyer does not.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Part payment on a case and in an offer: value, loan, what remains | `records.update`, `buying.partPayment.terms` |
| Settlement: documents, lines with the remaining amount, approve, record, reverse | `buying.settlements.*` |
| Payees: add, confirm with the way of checking, block | `buying.payees.*` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBUY3S01 | The arithmetic | build | `settle`, `checkLines`. `pnpm test packages/buying` | sonnet, medium | opus, high | Q49.41, Q49.47 |
| TBUY3S02 | Tables, keys | build | `4940` to `4942`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.42 |
| TBUY3S03 | Payments inside a change | build | Q49.54. The suites of T15I and T17I, unchanged | opus, high | opus, high | Q49.54 |
| TBUY3S04 | The country pack | build | Section, `PNOTAX`, sources. `pnpm test packages/country-packs` | opus, high | opus, high | Q49.53 |
| TBUY3S05 | Payees | build | `payees.*`, masking, notice. `payees.test.ts` | opus, high | opus, high | Q49.51 |
| TBUY3S06 | Part payment and signature | build | Case fields, `partPayment.terms`, `buying.agreement`. `agreement.test.ts` | opus, high | opus, high | Q49.43, Q49.44 |
| TBUY3S07 | The documents | build | `prepare`, receipt, statement. `settlement/prepare.test.ts` | opus, high | opus, high | Q49.46, Q49.48, Q49.52 |
| TBUY3S08 | Lines and approval | build | `setLines`, `approve`. `settlement/lines.test.ts` | opus, high | opus, high | Q49.47, Q49.49 |
| TBUY3S09 | Recording and going back | build | `record`, set-off, `reverseLine`; KBUY8. `settlement/record.test.ts` | opus, high | opus, high | Q49.45, Q49.49, Q49.50 |
| TBUY3S10 | Costs, undo, facts | build | `buying.bill`, `undoIntake` with documents, purchase facts from the bill. `settlement/costs.test.ts` | opus, high | opus, high | Q49.50, Q49.55 |
| TBUY3S11 | The books | test | Entries of design 13.2 and 13.3, tax report. `settlement/ledger.test.ts`; without T18A or T17L in main the entries are checked with the rules of those branches' specs and the step leaves a line for the track that comes later | opus, high | opus, high | Q49.48, Q49.55 |
| TBUY3S12 | Isolation, off, cost | test | Attack cases, assistant rows. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3` | opus, high | opus, high | Q49.56 |
| TBUY3S13 | Independent review | review | Design 5 for TBUY3; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY3S13` | opus, high | **fable, high** | all |
| TBUY3S14 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.57 |

Order: S01 to S04 first (independent); S05 and S06 after S02; S07 after S01, S04, S06; S08 after S05 and S07; S09 after S03 and S08; S10 after S09; S11 to S14 in order.
