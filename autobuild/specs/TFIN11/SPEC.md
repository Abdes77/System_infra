# Spec of track TFIN11: bank statements matched to payments and entries

Part 53 (`docs/design/part-53.md`; read D25, D23, section 3 (TFIN11), 4.0, 4.11 and 5). A person loads the bank's file; the program proposes which invoice, bill, advance or account each line belongs to; a person says yes, and the payment or entry is made. Needs: TFIN6 (advances, unplaced money), T17I (supplier payments), T18A (entries); through them T15I. Migrations 5385 to 5394. Feature key `bank.statements`. Branch `claude/final-build-tfin11`. **Nothing here needs part 48**; the track stays held by the owner's order 61.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. No screen is built. The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Payments are typed by hand: `recordPayment`, `recordSupplierPayment` and their `InChange` halves (part 49, D17; if missing, S06 makes that cut with these names). Both refuse a payment above the open amount.
- `createSystemEntry`, `reverseSystemEntry` (T18L); methods map to the roles `bank`, `card`, `cash`, `other_payment`.
- Invoice references: `payment_reference` (`swedishOcr`, `ocrOk` in `@erp/einvoice`), invoice number, supplier bill's `payment_reference`.
- Files: `packages/server/src/files/`, at most 25 MB; XML is not among the types yet (`files.uploadStart`), so S02 adds the kind "bank statement" (`docs/HOWTO.md`, "Store a file of a new kind").
- Provider transfers: the money of cards stands on the account of the role `card` until the bank shows it.

## Reuse

`saxen` 12.1.0 (MIT; TIMPR brings it) and `csv-parse` 7.0.3 (MIT, in the catalog). Looked at: `camt-parser` 2.1.0 (MIT) reads the whole document into memory and checks no sums; `@financica/camt053` 0.4.0 (MIT, 2026) is young and made by one author. The mapping of about 30 fields is ours, with the public message definition as its source.

## Requirements

- **Q53.180 Bank accounts** per legal entity with currency and ledger account.
- **Q53.181 Reading** `camt.053.001.02` and `.08`, and CSV with a saved map of columns: pure `packages/bank-files` (`@erp/bank-files`), one entry, no reading or clock. Entities, external files and more than 50 MB or 100,000 lines are refused.
- **Q53.182 Checked.** Opening + lines = closing, account and currency known; else the file is refused with the difference. A file without balances (CSV) is marked `unchecked`.
- **Q53.183 Never twice.** The same file answers `already_imported`; lines of overlapping files are recognised by day, amount, reference, text and their count that day; what is only similar is shown, not dropped.
- **Q53.184 Proposals** (`bank.lines.propose`): `sure`, `likely`, none, with the reasons, by the rules of design 4.11; only targets the caller may read. Nothing is matched by itself.
- **Q53.185 A person's yes** (`bank.matches.confirm`, at most 500): each match is one change with its payment, entry or advance; the bank line is locked; its parts never exceed it. Two people on one line: one wins (`line_changed`).
- **Q53.186 Targets** through `defineMatchTarget`: `invoice`, `supplier_bill`, `advance`, `ledger_account`. A provider's transfer goes against the account of the role `card`, the fee as its own part. Another currency: only when the line names the original amount, else by hand.
- **Q53.187 Too much, too little, unknown.** Too much: the rest becomes `unplaced`. Too little: a part payment. Unknown: stays open or is `set_aside` with a reason.
- **Q53.188 Undo.** `bank.matches.undo` voids the payment or reverses the entry through the same functions; refused in a locked period.
- **Q53.189 Agreement.** `bank.accounts.compare` `{ day }`: bank balance, ledger balance, open lines, and a difference that is explained to the last minor unit or shown as unexplained.
- **Q53.190 Personal data.** Names and accounts of payers are seen only with `pay` on invoices; they stand in no log and no event. Files are kept as accounting material, as long as the entries.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN10 statement of 10,000 lines | imported in at most 60 s; proposals for 100 lines at most 500 ms at p95 with 200,000 open invoices | `pnpm test packages/server/test/bank/large.test.ts` |
| Wrong `sure` proposals in the examples (300 lines written by hand) | 0 | `pnpm test packages/server/test/bank/propose.test.ts` |
| Import killed at each slice, run twice | every line once | `pnpm test packages/server/test/bank` |
| Matches by two callers with kills | payments equal matches, 2,000 runs | the same |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the key is off.

## Independent review

S09, on Opus at high effort: it records money that has moved and moves none. It looks for a line used twice, a wrong legal entity and unsafe XML.

## Frozen clauses changed

None.

## Out of scope

Reading the bank through an interface (needs a licensed partner); payment files; MT940 (the CSV map covers old banks); matching without a person; SIE (T18S).

## Decisions taken by default

- `sure` needs the exact reference and the exact amount; an equal amount alone is never more than `likely`.
- The day of the payment is the bank's booking day.
- One yes may confirm many `sure` lines at once.

## Assumptions about part 48 used here

None.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Member: load a file; see lines with proposals; confirm, split, set aside, undo | `bank.statements.*`, `bank.lines.*`, `bank.matches.*` |
| Member: does the bank agree with the books on this day | `bank.accounts.compare` |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03; S04, S05; S06; S07; S08; S09; S10.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN11S01 | Reading the files | build | `@erp/bank-files` with example files made by us. `pnpm test packages/bank-files`, `pnpm check` | sonnet, medium | opus, high | Q53.181, Q53.182 |
| TFIN11S02 | Tables, keys, file kind | build | 5385 to 5388, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.180, Q53.190 |
| TFIN11S03 | Importing | build | The job `bank.import`, overlaps. `pnpm test packages/server/test/bank` | opus, high | opus, high | Q53.182, Q53.183 |
| TFIN11S04 | Proposals | build | Rules, 300 examples. `propose.test.ts` | opus, high | opus, high | Q53.184 |
| TFIN11S05 | Targets | build | `defineMatchTarget` and the four targets, preview only. The same suite | sonnet, medium | opus, high | Q53.186 |
| TFIN11S06 | A person's yes | build | Confirm, split, unplaced, two at once, kills. The same suite | opus, high | opus, high | Q53.185, Q53.187 |
| TFIN11S07 | Undo and agreement | build | Q53.188, Q53.189. The same suite | opus, high | opus, high | Q53.188, Q53.189 |
| TFIN11S08 | Large files | test | KFN10. `large.test.ts` | sonnet, medium | opus, high | Q53.181 |
| TFIN11S09 | Independent review | review | A line used twice, another entity, unsafe XML. `node tools/checks/findings.mjs --closed TFIN11S09` | opus, high | opus, high | all |
| TFIN11S10 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add a bank file format", "Add a match target") | sonnet, medium | sonnet, medium | all |
