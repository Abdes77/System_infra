# Spec of track TFIN6: advances and money held for a customer

Part 53 (`docs/design/part-53.md`; read D17 to D20a, D23, D26, section 3 (TFIN6), 3.1, 4.0, 4.7, 5 and 10.2). A company asks for an advance or a security deposit, receives it, uses it on the final bill and pays back the rest, with the right tax and the right entries at each moment. Rental (TRNT3), the shop (TSHO5) and jobs call the functions of design 10.2. Needs: TFIN13 (payments and credit notes inside our change; brings T15I and T15Q), T18A, T18V (the tax report), TBUY6 (the stop), TIP8, TIP14 (the page and the panel; only steps S09 and S10 use them). Migrations 5350 to 5359. Feature key `advances.core`. Branch `claude/final-build-tfin6`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- T15I: `postInvoice`, `creditInvoice`, `recordPayment`, `voidPayment`; a payment needs a posted document and is refused above the open amount; a refund only while the open amount is below zero; a line may have a negative quantity, an invoice total may not be below zero. `product.revenue_account` (T18A) sets a line's account.
- T15Q: `createDraftInChange`. TFIN13: `recordPaymentInChange` and `voidPaymentInChange` with an origin, `creditInvoiceInChange`, `definePostingExtension`, `defineDraftSource`, `removeDraftInChange`.
- `packages/tax/src/calculate.ts`: tax is rounded once per category and rate on a document, never per line.
- T18A's invoice source takes a line's account from the product (`revenue_account`) or from roles by category.
- T18A: `defineLedgerSource({ key, topics, idOf, load, build })`, one posting per source and id.
- `vatRoleOf(kind, reportLine, taxCode)` (T18L, `packages/server/src/ledger/lines.ts`) gives no role to a line on a liability account that is not a tax account.
- Sweden's chart has 2420 "Advance payments from customers" and 2890, both on `bs.liabilities.other_current`; there is no role for either. `chartPlan` skips an account that exists but adds a missing role to it. T17L makes a tax code on a liability account a purchase base (`docs/design/part-17.md` D23): our rule stands before it.
- `assertPeriodOpen(tx, entityId, 'sales', day, path)` (T15D). `claimCommand`, `completeCommand`.

## Reuse

Invoices, credit notes, payments, ledger sources, period locks, the functions of T15Q and TFIN13. No second way to a document or an entry.

## Requirements

- **Q53.100 The functions** of design 10.2 in `packages/server/src/advances/index.ts` with exactly those names, inputs, answers and refusals, for a request and for a job (then `source` is required and must match), and the procedures and rights of design 4.7 (`pay`; also `post` where a receipt posts an invoice).
- **Q53.101 Asking.** A request has no invoice number and no tax and reports nothing. `advance` needs `taxParts` that add up to the amount, the pack's member `TaxSection.advances` (`advance_rule_missing`), codes of category S without `margin` (`advance_tax_case`), and the legal entity's currency. `security` refuses tax parts and takes any currency. The payer is a company or a contact; a contact's name, address and country must be there (`buyer_incomplete`).
- **Q53.102 Receiving an advance.** Each receipt gives one posted invoice for exactly the sum received, dated the day it came, with its payment (origin `advance_move`), in the three idempotent stages of design 4.7. For a contact `customer` is empty and the `buyer_*` fields are filled. Part receipts are allowed; what comes above the request becomes `unplaced`. `advance_parts` takes net and tax as the posted document has them.
- **Q53.103 The split of a receipt.** By the shares of the request, the last code takes the rest; each code at the nearest lower sum that has an exact net; the rest, at most one minor unit per code, stands in `rounding` and goes to the role `rounding`. Example: 10,000.02 at 25 % gives 8,000.01 + 2,000.00 and 0.01.
- **Q53.112 A part of an advance** (design D17a). `advanceStep(rate)` is the smallest net whose tax is a whole minor unit (0.04 at 25 %, 0.25 at 12 %, 0.50 at 6 %, 2.00 at 5.5 %). A named sum is rounded down to it, for a use and for a payback; the rest stays on the advance, and the answer shows asked, taken and left. Example: 3,333.33 asked, 2,666.64 + 666.66 = 3,333.30 taken, 6,666.70 left. The last use, `'all'`, and `'rest'` take exactly the net that is left.
- **Q53.104 On the final bill** (14.08). `applyAdvances` on a draft reserves and adds one line per tax code (quantity -1, price = net), linked in `advance_uses`; never more than the advance has left or the bill has of that code. At posting the extension `advances` compares lines and reservations (`advance_line_changed`) and writes the tax the bill fell by. Example: 80,000.00 net less 8,000.00: 72,000.00 net, 18,000.00 tax, 90,000.00 to pay. A deleted draft frees the reservation. The draft source `advances` keeps it when drafts are combined. For a sale the caller is part 52's follower `invoice`, after the draft exists, on `advances.changed` and at posting (design 10.2); the sum in the command id is all that was ever received on the advance (`received`), never `left`. Tests: one deposit received in two parts, called after each with command ids that name that sum, is used once each; two equal parts of 5,000.00: both used, 10,000.00 in all; called twice after one receipt: used once; after `unapplyAdvances` and the same call again: nothing is used until more money comes.
- **Q53.105 It adds up to the cent.** Per code: net received = used + credited + reserved + left, and the same check in the database. In money: received = returned + used + left; a last difference, at most one minor unit per receipt and code and per bill that an advance emptied, plus or minus, stands in `closing_difference` and is never spread over an entry. Several advances on one code share the fall in tax line by line, in the order of the lines. The seven worked rows of design 4.7 are tests.
- **Q53.106 Paying back** (14.08: credit unused amounts). For `advance`: credit notes on its invoices, newest first, by `creditInvoiceInChange`, posted, and a repayment; never above the invoice. `'rest'` pays back exactly the money left and books a difference to the credit notes on `rounding` (example: 6,000.02 = 6,000.01 + 0.01). For held money a plain repayment. The money leaves through a person's bank or cash.
- **Q53.113 Nobody goes round it.** Refused at posting: a credit note on an advance invoice that `payBackAdvance` did not make (`advance_credit_by_hand`); a credit note that credits an advance line without `closesCredited`, or uses up the whole bill and leaves an advance line (`advance_line_credit`). Example: 80,000.00 net less 8,000.00; a credit of 72,000.00 of goods alone is refused. A credit that closes the bill frees net and tax as they were used; a part credit without the advance line frees nothing; what an advance has covered takes no part credit at all (T15I: `credit_exceeds`), so the bill is credited in full and made anew. A payment made by a use of held money can be undone only by `unapplyAdvances` (`linked_payment`), and no credit note may bring the bill under it.
- **Q53.116 Inside an open change** (design 10.2): `requestAdvanceInChange` (the inside of `requestAdvance`, for TSHO5; the payer's record may be made in the same change), `receiveAdvanceInChange`, `recordUnplacedInChange`, `payBackAdvanceInChange` with the states `held`, `sent`, `dropped`; the functions for a request open a change and call them. What is held cannot be used, reserved or paid back by anybody else. All moves of one sum share `group_id`, and `defineBookingGroup` tells TFIN11.
- **Q53.119 The choice of the kind** (part 56, A56-53-1). `advanceKind(db, { legalEntityId, currency, taxParts })` → `advance`, or `security` with the reason `advance_tax_case`, `advance_rule_missing` or `advance_currency`: the checks of `requestAdvance` as one function, asked before anything is written, so that no caller has a rule of its own. `requestAdvance` uses the same one. Tests: a line on the margin among others; a country without the rule; another currency; the answer equals what `requestAdvance` then does.
- **Q53.117 Undoing in a locked month.** `unapplyAdvances` on a posted invoice uses `reverseLinkedPayment`; the source `held_money` books the mirror on the same day; the sum is left on the advance again. Test: the example of design 4.0, all seven rows, every account 0 at the end.
- **Q53.118 The mirror of a counter-payment** (TFIN13's Q53.219) in T18A's payment source: a row with `reverses_id` is booked as the posted entry of that row with its sides swapped and its base amounts, on its own day; no rate, no exchange difference; the first entry not posted yet: it waits. `setCounterPaymentLedger` tells TFIN13 that it is there, so `counter_not_booked` ends. For every kind of origin, not only ours. Tests: 75,000.00 in a foreign currency at 11.50, undone at 11.60: 862,500.00 both times; together with T17L's Q17.97 and TBUY3's set-off `other_payment` ends at 0: that pair test is owned by **TBUY3S09c**, the later of the two, since TBUY3 needs this track and T17L.
- **Q53.107 Money held** (`security`, `unplaced`). No tax, no document, role `held_money`. Also the way for a sale taxed on the margin. Used only as a payment on a posted invoice of the same payer, legal entity and currency; the use and its payment are one change. **A contact as payer:** the invoice has no link to a person, so the call carries the advance's `source`, or the user confirms `samePerson`, which the audit row keeps and which is taken only when the invoice's `buyer_name` equals the contact's name after normalising, or from a holder of `pay` who neither made the invoice nor recorded the money; with exactly one holder of `pay` and `sale_money.allowSelfApproval` on that holder alone, audited as `self_approved`; else `advance_other_payer`. Test: 5,000.00 held for contact A, an invoice for buyer B: refused for the person who made the invoice, also with the tick; taken for the same name written in another case; taken from a second person with `pay`. It cannot be kept without an invoice.
- **Q53.108 The ledger.** Roles `customer_advances`, `held_money` (optional in the format; Sweden 2420 and 2890; no account moves to another report line), added to charts applied before. `defineInvoiceLineRole` in T18A's invoice source gives our lines, and credit lines linked to them, the account of `customer_advances`; there is no product for it. `vatRoleOf` gets the account's role and gives `sales_base` for a tax code on `customer_advances`, before the rule of T17L; the test stands in both tracks. Source `held_money`, also for `rounding` and exchange differences. The tax report shows 8,000.00 and 2,000.00 in the month of the advance, 72,000.00 and 18,000.00 in the month of the bill. `other_payment` ends at zero after held money was used. The margin sale of design 4.7 is a test.
- **Q53.109 Locked period, other entity, other currency**: refused as in design 10.2. A person's receipt in a locked month is recorded on the first open day only if they say so; money from a provider (TFIN10) always, with the real day kept in `moved_on`. **A month that got locked after the receipt**: when `advances.settle` finds the day locked at posting, it posts in the first open month and keeps the true date in `moved_on`, as for money from a provider; after 5 refusals of any kind the holders of `pay` are told once, and `advances.list` shows receipts `pending` for more than an hour first. Test: received on 30 January, January locked on 2 February before the job ran: one invoice dated the first open day, `moved_on` 30 January, tax reported once; a job refused five times: one notice, the receipt on top of the list.
- **Q53.110 A receipt typed by mistake** is taken back whole by `payBackAdvance` with `undoes`, in the receipt's own method: a receipt of 10,000.00 by bank leaves bank, 1680 and `held_money` or advances at 0. Refused when a part was used, credited or is on its way (`advance_receipt_used`). Dated today; nothing is deleted.
- **Q53.111 The set-off of a unit** taken in part payment is not done here (TBUY3); a test shows that no function takes a unit as payment.
- **Q53.114 Country data.** `TaxSection.advances` in the pack format with validator and tests; Sweden's member is filled only from the official page read in S03, with source and day; else it stays empty and only held money works. None for the United States.
- **Q53.115 Screens.** On a sale, rental, job or invoice: ask, record a receipt, what is left, use it on this bill with asked, taken and left, pay back. A list of all advances and money held, with age, money that fits nothing first, and last differences. The first is the panel `advances` on those four pages, the second the page `billing_money_held` of the module `billing`: a company without units has both.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). `advances.settle` is `records`: money that came is invoiced and booked also for an account that is not open. Test: the account goes `restricted`, then `shut`, then open again; a receipt recorded before the stage gets its invoice and payment while `shut`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN5 money kept over 10,000 random steps with kills and two callers at once | 0 differences per code in net and tax between parts, documents and ledger; money as Q53.105 | `pnpm test packages/server/test/advances/money.test.ts` |
| KFN15 random lives over locked months: uses, credits, paybacks held, sent and dropped, receipts by mistake, undoing | a locked month never changes; `other_payment` 0 after every step; at the end every account 0 | `pnpm test packages/server/test/advances/money.test.ts` |
| 200,000 random lives in the pure code (1 to 3 receipts, 1 to 3 codes of 8 rates, uses and paybacks in any order) against a slow model with whole documents | 0 differences; no credit note above its invoice; account and table equal after every step | `pnpm test packages/server/test/advances/split.test.ts` |
| Receiving to `done` | under 60 s at p95 with an empty queue | `pnpm test packages/server/test/advances` |
| Posting without an advance | one indexed read more | the same |
| Stop with the key `advances` | no write 10 s after it, all rows go on afterwards | the same |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing while the key is off. No figure of a report changes.

## Independent review

S11, on **Fable at high effort** (`COORDINATION.md` section 13, point 2: money received, used and paid back).

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: adds `packages/server/src/advances/posting.ts`. `packages/blocks/src/contract.ts`: the optional member `advances`, with a `- CONTRACT` line.

## Out of scope

Setting off a unit (TBUY3); paying by link and sending money (TFIN10); interest on deposits; taxed advances for building work with reverse charge, for goods to other EU countries, for sales taxed on the margin (`advance_tax_case`) and in a foreign currency: these are taken as held money; the prepaid amount in the e-invoice.

## Decisions taken by default

- The advance invoice is made at receipt, not at the request.
- If a payment does not say what it is for, it is `unplaced`, never guessed.
- Tax on an advance at receipt is a rule of a country, never of the program.
- A few minor units stay on the advance rather than being rounded into the bill.

## For the planner of the track

- A bill that an advance covers to the last cent has the total 0. T15I must let a credit note of total 0 close it and set it `reversed`; if its built form does not, TFIN6S06 asks for that change in T15I with a test.
- How part 14's money fields show a negative `closing_difference` in the list.

## What this track uses of part 48

The module `billing`: its `module.json` if none of TRNT2, TRNT6, TFIN9 and TFIN11 has made it (then also its line in the three packs), else our lines in it; the page `billing_money_held` in a file of its own in `objects/`, with the feature key `advances.core` (TIP8). The panel on the invoice, the sale, the rental and the work order (TIP14); where a page is not built yet the panel waits for it. A sale, agreement, unit or job is only `{ typeId, id }`. S01 to S08 use nothing of it. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Advance or deposit of a record: ask, receive, use, pay back | `advances.request`, `.receive`, `.get`, `.apply`, `.unapply`, `.payBack` | S09 |
| Money held and unplaced, all of it | `advances.list`, `.apply`, `.payBack` | S10 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01; S02, S03; S04; S05; S06; S07; S08; S09; S10; S11; S12.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN6S01 | Splitting and taking a part | build | Pure `packages/server/src/advances/split.ts` (`splitReceipt`, `advanceStep`, `takePart`, `takeRest`) with the slow model. `split.test.ts` | sonnet, medium | opus, high | Q53.103, Q53.112 |
| TFIN6S02 | Tables and keys | build | 5350 to 5353, sums and checks, keys, restore kinds, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.105 |
| TFIN6S03 | Roles, tax role, country data | build | Pack format and Swedish data with source, `line-roles.ts`, `vatRoleOf`, the update of applied charts, old reports unchanged. `pnpm test packages/country-packs packages/server/test/ledger` | opus, high | opus, high | Q53.108, Q53.114 |
| TFIN6S04a | Asking | build | Request (also inside a change), `advanceKind` with its three reasons, kills between stages. `pnpm test packages/server/test/advances` | opus, high | opus, high | Q53.100, Q53.101, Q53.116, Q53.119 |
| TFIN6S04b | Receiving | build | Receive, the job `advances.settle`, a month locked after the receipt (posted in the first open month, the true date kept), the notice after 5 refusals, kills between stages. The same suite | opus, high | opus, high | Q53.102, Q53.109 |
| TFIN6S05 | On the final bill | build | `applyAdvances`, `unapplyAdvances`, the extension, the draft source. The same suite; the pair test with TFIN9's combined invoice (TFIN9's `pending:TFIN6`) is owned by the later of the two tracks, here when TFIN9 is in `main` | opus, high | opus, high | Q53.104, Q53.105, Q53.112 |
| TFIN6S06 | Paying back | build | Credit note, repayment, `held`, `sent`, `dropped`, `undoes`, release after a credit. The same suite | opus, high | opus, high | Q53.106, Q53.110, Q53.113, Q53.116 |
| TFIN6S07a | Money held | build | `security`, `unplaced`, contacts as payers with `samePerson`, the source `held_money` with exchange differences. The same suite | opus, high | opus, high | Q53.107, Q53.108 |
| TFIN6S07b | Jobs, locked months, the mirror | build | Calls from a job, undoing in a locked month, the mirror in T18A's payment source. The same suite, T18A's payment tests unchanged | opus, high | opus, high | Q53.117, Q53.118 |
| TFIN6S08 | All of it together | test | KFN5, two callers at once, attack cases 3, 7, 9, 11; a rental deposit of a private person used by a job, a job, the margin sale of design 4.7. `money.test.ts`; the account rule | opus, high | opus, high | Q53.100, Q53.105, Q53.111, Q53.113, Q53.116, Q53.117 |
| TFIN6S09 | Screen: advance or deposit of a record | build | Block `advances.panel` and its panels, hook member `advances`. One path in `e2e/advances.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.115, Q53.112 |
| TFIN6S10 | Screen: money held | build | Block `advances.list`, page and menu line in the module `billing`. Component tests, `pnpm check` (`module-layers`), `composeStack(['billing'])`, `pnpm test:a11y` | sonnet, medium | opus, high | Q53.115, Q53.107 |
| TFIN6S11 | Independent review | review | Money that appears, vanishes, is used twice or taxed twice; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN6S11` | opus, high | **fable, high** | all |
| TFIN6S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Take money in advance from another module") | sonnet, medium | sonnet, medium | all |
