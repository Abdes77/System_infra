# Spec of track TFIN11: bank statements matched to payments and entries

Part 53 (`docs/design/part-53.md`; read D25, D23, section 3 (TFIN11), 4.0, 4.11 and 5). A person loads the bank's file; the program proposes which money already in the books, which invoice, bill, advance or account each line belongs to; a person says yes, and the line is tied, or the payment or entry is made. Needs: TFIN6 (advances, unplaced money; brings TFIN13, T15I and TBUY6), T17I (supplier payments), T18A (entries). Migrations 5385 to 5394. Feature key `bank.statements`. Branch `claude/final-build-tfin11`. **Nothing here needs part 48**; the track stays held by the owner's order 61.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Payments are typed by hand: `recordPaymentInChange` (TFIN13), `recordSupplierPaymentInChange` (T17I). Both refuse a payment above the open amount.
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
- **Q53.184 Proposals** (`bank.lines.propose`): first `booked`, money that is in the books already: a line of the journal on the bank account with the same amount, not tied, at most 10 days away; then documents. `sure`, `likely`, none, with the reasons, by the rules of design 4.11; only targets the caller may read. An open invoice beside a fitting `booked` carries a warning. Nothing is matched by itself.
- **Q53.185 A person's yes** (`bank.matches.confirm`, at most 500): each match is one change with its payment, entry or advance; the bank line is locked; its parts never exceed it. Two people on one line: one wins (`line_changed`).
- **Q53.186 Targets** through `defineMatchTarget`: `booked`, `invoice`, `supplier_bill`, `advance`, `ledger_account`. **`booked` writes no entry, only the tie**; a line of the journal can be tied once. Example: a payment of 90,000.00 typed on Monday and the bank's line on Tuesday: after the yes the bank account of the ledger holds 90,000.00 once. A provider's transfer goes against the account of the role `card`, the fee as its own part. Payments made here carry the origin `bank_match`. The supplier side uses `recordSupplierPaymentInChange` (T17I; if it is missing there and TBUY3 is not merged, S05 cuts it out with that name). Another currency: only when the line names the original amount, else by hand.
- **Q53.187 Too much, too little, unknown.** Too much: the rest becomes `unplaced`. Too little: a part payment. Unknown: stays open or is `set_aside` with a reason.
- **Q53.188 Undo.** `bank.matches.undo` voids the payment (with its origin), reverses the entry, or removes the tie; refused in a locked period.
- **Q53.189 Agreement.** `bank.accounts.compare` `{ day }`: bank balance less ledger balance = open bank lines less journal lines on that account that are not tied; both lists by name; the rest is 0 or shown as unexplained. Entries before the start day, and an entry with its reversal, count as tied. The line of a payment made here is tied as soon as its entry is posted.
- **Q53.190 Personal data.** Names and accounts of payers are seen only with `pay` on invoices; they stand in no log and no event. Files are kept as accounting material, as long as the entries.
- **Q53.191 Screens.** Bank file: load, lines with proposal and reason, yes to all sure ones, split, set aside, undo; what will be booked is said before the yes, and `booked` says that nothing is. Bank against books: both balances on a day, open lines of both sides, the rest.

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

S11, on Opus at high effort: it records money that has moved and moves none. It looks for a line used twice, a wrong legal entity and unsafe XML.

## Frozen clauses changed

`packages/blocks/src/contract.ts`: the optional member `bank`, with a `- CONTRACT` line.

## Out of scope

A second bank account per legal entity (needs a ledger account on the payment, a change of T18A); reading the bank through an interface (needs a licensed partner); payment files; MT940 (the CSV map covers old banks); matching without a person; SIE (T18S).

## Decisions taken by default

- `sure` needs the exact reference and the exact amount; an equal amount alone is never more than `likely`.
- The day of the payment is the bank's booking day.
- One yes may confirm many `sure` lines at once.

## Assumptions about part 48 used here

None.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Words from the catalog and the pack's terms, `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Bank file and its lines | `bank.statements.*`, `bank.lines.*`, `bank.matches.*` | S09 |
| Bank against books | `bank.accounts.*` | S10 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03; S04, S05; S06; S07; S08; S09; S10; S11; S12.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN11S01 | Reading the files | build | `@erp/bank-files` with example files made by us. `pnpm test packages/bank-files`, `pnpm check` | sonnet, medium | opus, high | Q53.181, Q53.182 |
| TFIN11S02 | Tables, keys, file kind | build | 5385 to 5388, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.180, Q53.190 |
| TFIN11S03 | Importing | build | The job `bank.import`, overlaps. `pnpm test packages/server/test/bank` | opus, high | opus, high | Q53.182, Q53.183 |
| TFIN11S04 | Proposals | build | Rules, 300 examples. `propose.test.ts` | opus, high | opus, high | Q53.184 |
| TFIN11S05 | Targets | build | `defineMatchTarget` and the five targets, preview only. The same suite | sonnet, medium | opus, high | Q53.186 |
| TFIN11S06 | A person's yes | build | Confirm, split, unplaced, two at once, kills. The same suite | opus, high | opus, high | Q53.185, Q53.187 |
| TFIN11S07 | Undo and agreement | build | Q53.188, Q53.189. The same suite | opus, high | opus, high | Q53.188, Q53.189 |
| TFIN11S08 | Large files | test | KFN10. `large.test.ts` | sonnet, medium | opus, high | Q53.181 |
| TFIN11S09 | Screen: bank file | build | Block `bank.lines`, hook member `bank`. One path in `e2e/bank.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.191, Q53.184, Q53.185 |
| TFIN11S10 | Screen: bank against books | build | Block `bank.compare`. Component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q53.191, Q53.189 |
| TFIN11S11 | Independent review | review | A line used twice, another entity, unsafe XML. `node tools/checks/findings.mjs --closed TFIN11S11` | opus, high | opus, high | all |
| TFIN11S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add a bank file format", "Add a match target") | sonnet, medium | sonnet, medium | all |
