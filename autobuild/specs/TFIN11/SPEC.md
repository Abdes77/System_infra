# Spec of track TFIN11: bank statements matched to payments and entries

Part 53 (`docs/design/part-53.md`; read D25, D23, section 3 (TFIN11), 3.1, 4.0, 4.11 and 5). A person loads the bank's file; the program proposes which money already in the books, which invoice, bill, advance or account each line belongs to; a person says yes, and the line is tied, or the payment or entry is made. Needs: TFIN6 (advances, unplaced money; brings TFIN13, T15I and TBUY6), T17I (supplier payments), T18A (entries), TBUY3 (the lines of a settlement, for a bill it owns), TIP8 (the pages; only steps S09 and S10 use it). Migrations 5385 to 5394. Feature key `bank.statements`. Branch `claude/final-build-tfin11`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Payments are typed by hand: `recordPaymentInChange` (TFIN13), `recordSupplierPaymentInChange` (T17I). Both refuse a payment above the open amount. T17I brings its functions with `origin` itself (Q17.96, step T17IS25), and two seams: `defineBillOwner` (a payment on an owned bill by anybody else answers `owned_bill`) and `setSupplierPaymentOrigins(read)`, which this track connects.
- `createSystemEntry`, `reverseSystemEntry` (T18L); methods map to the roles `bank`, `card`, `cash`, `other_payment`.
- Invoice references: `payment_reference` (`swedishOcr`, `ocrOk` in `@erp/einvoice`), invoice number, supplier bill's `payment_reference`.
- Files: `packages/server/src/files/`, at most 25 MB; XML is not among the types yet (`files.uploadStart`), so S02 adds the kind "bank statement" (`docs/HOWTO.md`, "Store a file of a new kind").
- Provider transfers: the money of cards stands on the account of the role `card` until the bank shows it.

## Reuse

`saxen` 12.1.0 (MIT; TIMPR brings it) and `csv-parse` 7.0.3 (MIT, in the catalog). Looked at: `camt-parser` 2.1.0 (MIT) reads the whole document into memory and checks no sums; `@financica/camt053` 0.4.0 (MIT, 2026) is young and made by one author. The mapping of about 30 fields is ours, with the public message definition as its source.

## Requirements

- **Q53.180 One bank account** per legal entity, the one behind the role `bank`, in the entity's currency, with a start day; a second is refused (`bank_account_role_only`), because T18A books every payment of the method `bank` on that role.
- **Q53.181 Reading** `camt.053.001.02` and `.08`, and CSV with a saved map of columns: pure `packages/bank-files` (`@erp/bank-files`), one entry, no reading or clock. Entities, external files and more than 50 MB or 100,000 lines are refused.
- **Q53.182 Checked.** Opening + lines = closing, account and currency known; else the file is refused with the difference. A file without balances (CSV) is marked `unchecked`.
- **Q53.183 Never twice.** The same file answers `already_imported`; lines of overlapping files are recognised by day, amount, reference, text and their count that day; what is only similar is shown, not dropped.
- **Q53.184 Proposals** (`bank.lines.propose`): first `booked`, money that is in the books already: a line of the journal on the bank account with the same amount, or a group of lines with that sum, not tied, at most 10 days away; then documents. `sure`, `likely`, none, with the reasons, by the rules of design 4.11; only targets the caller may read. An open invoice beside a fitting `booked` carries a warning. Nothing is matched by itself.
- **Q53.185 A person's yes** (`bank.matches.confirm`, at most 500; rights as design 4.11: the actions `load`, `match`, `undo`, `set_aside` on the bank account's type, plus the target's own right; `ledger_account` needs create on the ledger entry type, only accounts of `bank.directAccounts` (`account_not_allowed`), and from `bank.secondPersonFrom` a second holder, `needs_second`, with no entry before; one holder alone only with `sale_money.allowSelfApproval` on, audited as `self_approved`, and the settings page says so; K2 has a row for each action and each target. Tests: a clerk who reads invoices can load, match, undo and set aside nothing; a clerk with `match` books 12,000.00 to "bank fees": refused without the ledger right, refused for an account not on the list, `needs_second` with it, and `bank.accounts.compare` still shows 12,000.00 unexplained; the same person confirming twice is refused; a second person: one entry): each match is one change with its payment, entry or advance; the bank line is locked; its parts never exceed it. Two people on one line: one wins (`line_changed`).
- **Q53.186 Targets** through `defineMatchTarget`: `booked`, `invoice`, `supplier_bill`, `settlement_line`, `advance`, `ledger_account`. **`booked` writes no entry, only the tie**; one tie can hold several lines (`bank_match_lines`, 5389), and a line of the journal can be tied once. Groups come from `defineBookingGroup` (TFIN6: the moves of one sum); a person can also choose several lines whose sum is equal. Tests: 10,000.02 as 10,000.01 and 0.01; 30,000.00 as 20,000.00 and 10,000.00 unplaced; a payback over two advance invoices; no open invoice is offered without the warning in any of them. Example: a payment of 90,000.00 typed on Monday and the bank's line on Tuesday: after the yes the bank account of the ledger holds 90,000.00 once. A provider's transfer goes against the account of the role `card`, the fee as its own part. Payments made here carry the origin `bank_match`. The supplier side uses `recordSupplierPaymentInChange` with the same origin. Another currency: only when the line names the original amount, else by hand.
- **Q53.187 Too much, too little, unknown.** Too much: the rest becomes `unplaced`. Too little: a part payment. Unknown: stays open or is `set_aside` with a reason.
- **Q53.188 Undo.** `bank.matches.undo` takes back what the yes made: `reverseLinkedPayment` (T17I's for a bill), `reverseSettlementLine` for a settlement's line, the reversal of an entry, `payBackAdvance` with `undoes` for target `advance`, or the release of the tie. In a locked month each is dated on the first open day, and the person sees that day before the yes.
- **Q53.189 Agreement.** `bank.accounts.compare` `{ day }`: bank balance less ledger balance = open bank lines less journal lines on that account that are not tied; both lists by name; the rest is 0 or shown as unexplained. Entries before the start day, and the pairs of Q53.192, count as tied. Money from and to a provider stands on the clearing account: its transfer is a `ledger_account`. The line of a payment made here is tied as soon as its entry is posted.
- **Q53.190 Personal data.** Names and accounts of payers are seen only with `pay` on invoices; they stand in no log and no event. Files are kept as accounting material, as long as the entries.
- **Q53.192 Undone by somebody else.** A tie to an entry that was reversed counts no more in the comparison at once; the job `bank.untie` opens the bank line and tells who had matched it. An entry and its reversal, a payment and its counter-payment, a receipt and its undoing count as tied from the day both stand in the books: the comparison of 31 December stays right after an undoing in January (a test).
- **Q53.193 A bill that a settlement owns** is never offered as `supplier_bill` (its owner is asked before proposing and again at the yes). In its place stands `settlement_line`: a line from part 49's `openSettlementLines` with the same amount, never the line of a set-off. The yes calls `recordSettlementLine` with the bank's booking day and `via` in the same change; undoing calls `reverseSettlementLine`; rights and refusals are part 49's (`not_approved`, `already_recorded`, `payout_running`, `bill_paid_elsewhere`, `line_differs`). A line in `waiting`, `sending` or `unknown`: nothing is offered but `booked`, with the note that a payout is on its way. Tests against the real TBUY3: 95,500.00 to the owner paid by bank: after the yes the line is `recorded` and `send` refuses; a payment by hand on that bill: `owned_bill`; two people, one here and one at the settlement: one wins.
- **Q53.194 Kinds of origin for bills.** `setSupplierPaymentOrigins` gets the kinds registered with TFIN13's `definePaymentOrigin`. Test: a bill paid through the bank's file (`bank_match`, `allow`) takes the supplier's credit note; one with a `settlement_line` (`refuse`) still answers `linked_payment`; a kind nobody registered refuses.
- **Q53.191 Screens.** Bank file: load, lines with proposal and reason, yes to all sure ones, split, set aside, undo; what will be booked is said before the yes, and `booked` says that nothing is. Bank against books: both balances on a day, open lines of both sides, the rest. They are the pages `billing_bank` and `billing_bank_compare` of the module `billing`, which every pack starts with: a company without units and without `sale_money` has them.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). `bank.import` of a file that is in and `bank.untie` are `records`. Test: the account goes `restricted`, then `shut`, then open again; a file taken in before the stage is read to its end while `restricted`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN10 statement of 10,000 lines | imported in at most 60 s; proposals for 100 lines at most 500 ms at p95 with 200,000 open invoices | `pnpm test packages/server/test/bank/large.test.ts` |
| Wrong `sure` proposals in the examples (300 lines written by hand) | 0 | `pnpm test packages/server/test/bank/propose.test.ts` |
| Import killed at each slice, run twice | every line once | `pnpm test packages/server/test/bank` |
| Matches by two callers with kills | payments equal matches, 2,000 runs | the same |
| A month with 500 payments, half of them typed before the file came, transfers of a provider and fees | bank = ledger, 0 unexplained, 0 booked twice | the same |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the key is off.

## Independent review

S11, on Opus at high effort: it records money that has moved and moves none. It looks for a line used twice, a bill paid twice, a wrong legal entity and unsafe XML.

## Frozen clauses changed

`packages/blocks/src/contract.ts`: the optional member `bank`, with a `- CONTRACT` line.

## Out of scope

A second bank account per legal entity (needs a ledger account on the payment, a change of T18A); reading the bank through an interface (needs a licensed partner); payment files; MT940 (the CSV map covers old banks); matching without a person; SIE (T18S).

## Decisions taken by default

- `sure` needs the exact reference and the exact amount; an equal amount alone is never more than `likely`.
- The day of the payment is the bank's booking day.
- One yes may confirm many `sure` lines at once.

## What this track uses of part 48

The module `billing` (TIP8), as the fifth track beside TRNT2, TRNT6, TFIN6 and TFIN9: two pages in a file of its own in `objects/`, with the feature key `bank.statements` and the table `bank_accounts`; its `module.json` and its line in the three packs if none of them has made them. S01 to S08 use nothing of it. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Bank file and its lines | `bank.statements.*`, `bank.lines.*`, `bank.matches.*` | S09 |
| Bank against books | `bank.accounts.*` | S10 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03; S04, S05; S06; S07; S08; S09; S10; S11; S12.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN11S01 | Reading the files | build | `@erp/bank-files` with example files made by us. `pnpm test packages/bank-files`, `pnpm check` | sonnet, medium | opus, high | Q53.181, Q53.182 |
| TFIN11S02 | Tables, keys, file kind | build | 5385 to 5389, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.180, Q53.190 |
| TFIN11S03 | Importing | build | The job `bank.import`, overlaps. `pnpm test packages/server/test/bank`; the account rule | opus, high | opus, high | Q53.182, Q53.183 |
| TFIN11S04 | Proposals | build | Rules, 300 examples. `propose.test.ts` | opus, high | opus, high | Q53.184 |
| TFIN11S05 | Targets | build | `defineMatchTarget`, `defineBookingGroup` and the six targets, preview only; `setSupplierPaymentOrigins` connected. The same suite | opus, high | opus, high | Q53.186, Q53.193, Q53.194 |
| TFIN11S06 | A person's yes | build | Confirm, split, unplaced, the line of a settlement, two at once, kills. The same suite; the actions and the second person of Q53.185, with their rows in K2 | opus, high | opus, high | Q53.185, Q53.187, Q53.193 |
| TFIN11S07 | Undo and agreement | build | Q53.188, Q53.189, Q53.192, the job `bank.untie`. The same suite | opus, high | opus, high | Q53.188, Q53.189, Q53.192 |
| TFIN11S08 | Large files | test | KFN10. `large.test.ts` | sonnet, medium | opus, high | Q53.181 |
| TFIN11S09 | Screen: bank file | build | Block `bank.lines`, page in the module, `composeStack(['billing'])`, hook member `bank`. One path in `e2e/bank.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.191, Q53.184, Q53.185 |
| TFIN11S10 | Screen: bank against books | build | Block `bank.compare`, page in the module. Component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q53.191, Q53.189 |
| TFIN11S11 | Independent review | review | A line used twice, a bill paid twice, another entity, unsafe XML. `node tools/checks/findings.mjs --closed TFIN11S11` | opus, high | opus, high | all |
| TFIN11S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add a bank file format", "Add a match target") | sonnet, medium | sonnet, medium | all |
