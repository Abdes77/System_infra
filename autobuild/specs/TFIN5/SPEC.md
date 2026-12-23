# Spec of track TFIN5: tax on the margin for second-hand units

Part 53 (`docs/design/part-53.md`; read D13 to D16, D20a, D26, section 3 (TFIN5), 4.0, 4.6, 5 and 10.1). A unit bought without deductible tax can be sold with tax on the margin only. The rule is data of the country pack; it is computed, posted, reported and written on the invoice, and the margin itself never leaves the company. Needs: TIP3, T15K, T15I, T15S (PDF and e-invoice), T18A (posting), T18V (tax report). Migrations 5340 to 5349. Feature key `invoicing.margin`. Branch `claude/final-build-tfin5`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. No screen is built. The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Country packs: `packages/country-packs/src/format.ts` (`PackTaxCode`, `TaxSection`, `BoxDef`, `FigureSelector`; every object is closed), `validate.ts`, `vocabulary.ts` (`ACCOUNT_ROLE_KEYS`), `report.ts` (`TaxFigure`, `matches`), data `packs/se/{tax,chart,reports}.json`. `VATEX-EU-F` is already in `packages/tax/src/categories.ts`.
- `determineSaleTax` keeps a chosen code that is not of category `S`, also for a buyer abroad: the refusals below are this track's own.
- `packages/server/src/invoicing/{compute,tax-engine,amounts}.ts` (T15I): tax rows are keyed by category and rate, so two reasons for `E|0` cannot stand on one invoice.
- `packages/ledger/src/rules/invoice.ts` (`invoiceEntry`), the invoice source of T18A, `vatRoleOf` in `packages/server/src/ledger/lines.ts` (T18L).
- T18V: `ledger.vat.report` adds ledger lines by tax code and role through the pack's boxes. In Sweden box 42 takes categories E and Z, and box 07 is not built.
- `packages/tax/src/margin.ts` may already exist (TBUY1); then its names stay.
- `packages/server/src/invoicing/posting-extensions.ts`: if it does not exist, S05 writes it word for word from design 4.0 and calls it in `postInvoice`.

## Reuse

`@erp/tax`, `@erp/country-packs`, `@erp/ledger`, the posting of T15I. No package was found that calculates this tax with these rules; new are `packages/tax/src/margin.ts` (about 150 lines) and the ledger rule.

## Requirements

- **Q53.80 The pack format.** `PackTaxCode.margin`, `TaxSection.marginScheme`, `FigureSelector.schemes`, `TaxFigure.scheme` and the optional roles `sales_margin`, `sales_margin_loss` as in design 4.6; validator rules and tests. A pack without them loads and reports exactly as before (every existing test unchanged).
- **Q53.81 Sweden.** A new version of pack `se` with code `M25`, accounts 2616, 3211, 3212, box 07 and the changed boxes 10 and 42. The step checks at skatteverket.se: the invoice text, the kinds of sellers, "new" means of transport (within six months of first use or at most 6,000 km), boxes 07, 10, 42; and at bas.se the accounts. It writes source and day into the pack. If the text or a rule differs, the source wins.
- **Q53.82 Other countries.** No code, no section; `margin_not_offered` for the United States and for every country without verified data. No tax is lowered anywhere because of a unit taken in part payment (design D16).
- **Q53.83 Purchase facts.** `PurchaseFacts`, `purchaseFactsIssues` in `packages/tax/src/margin.ts` word for word as design 10.1. Port `purchase-facts.ts`: part 49's `purchaseFactsOf` first, then `tenant.unit_purchase_facts` (5342) with `margin.facts.get` and `.set`. `marginSold(ctx, unitIds)`.
- **Q53.84 Does it qualify?** `marginEligibility` with the signature of design 10.1: pure, without a unit record, so that part 49 can ask it for a bid. It gives every reason, not only the first. The refusals of design 4.6, each with a test.
- **Q53.85 The calculation.** `marginTax`: by unit, never below zero, in the legal entity's own currency; an invoice in another currency is converted with the document's rate first. The five rows of the table in design 4.6 are tests to the cent.
- **Q53.86 Posting.** In the transaction of the invoice, through the extension `margin`: check, then the row in `invoice_margin_lines` with a copy of the facts. Two invoices for one unit at the same moment: one is refused (`margin_already_sold`). `invoice_line_units` holds the unit of a line for either kind of tax; TFIN12 reads it, so `margin.line.setUnit` and `setLineUnit` work with either of the keys `invoicing.margin` and `ledger.unit_cost`. When drafts are combined, the draft source `units` moves these rows (design 4.8; if TFIN9 is not built, TFIN9 registers it).
- **Q53.87 Credit notes.** Part and whole, with the example of design 4.6 (tax falls by 1,000.00). Several part credits together never give back more tax than was booked.
- **Q53.88 The ledger.** `marginLines` in `@erp/ledger`; the entry of the example (100,000.00 = 16,000.00 + 80,000.00 + 4,000.00) and of a loss (75,000.00 on 3212, no tax); always balanced.
- **Q53.89 The tax report.** Box 07 = 16,000.00 and box 10 = 4,000.00 for the example; box 42 without it; a period with only losses shows 0.
- **Q53.90 The invoice.** One row of category `E`, rate 0, the full price, code `VATEX-EU-F` and the text of the pack in the invoice's language, no tax amount for the line; the UBL file passes `checkInvoice`; the step compares with the published Peppol rules of that day. Beside a line of ordinary exemption: refused.
- **Q53.91 No leak.** None of purchase price, margin, tax or base appears in the invoice record, portal, public link, PDF, UBL, CSV, search, events, e-mail or an answer to a member who may not see the unit's cost (design section 5, case 6).
- **Q53.92 Off means off.** With the key off, `finance.tax.codes.list` leaves the code out and posting refuses it (`margin_not_enabled`). The stop for all has the key `margin`.
- **Q53.93 Twenty deals** (12.02) in `packages/server/test/margin/deals/`, written with their expected invoice, journal and report by an agent that does not build S06 to S08, from the official examples, before S06: normal and margin, mixed, loss, discount, credit, other currency, business and private sellers, a buyer abroad.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN9 twenty deals | invoice, journal and report equal to the cent | `pnpm test packages/server/test/margin/deals.test.ts` |
| KFN3 margin found outside | 0 | `pnpm test packages/server/test/margin/leak.test.ts` |
| 100,000 random sales and credits against a slow reference | 0 differences; tax per unit never below zero in total | `pnpm test packages/tax/test/margin.test.ts` |
| Posting an invoice without such a line | at most 5 ms slower at p95 | `pnpm test packages/server/test/margin/cost.test.ts` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing while the key is off. After the pack update the reports of existing companies are the same to the cent (a test on the seed company).

## Independent review

S11, on **Fable at high effort** (`COORDINATION.md` section 13, point 2: this code decides an amount of tax that is posted and owed), including the leak cases.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: adds `packages/server/src/invoicing/margin/posting.ts`. If a contract test pins the pack format, the change and its reason go to `docs/DECISIONS.md` and are reviewed.

## Out of scope

Totals per period instead of per unit; art, antiques and collectors' items; the lower rates 12 % and 6 %; goods bought for parts; tax filing; the purchase itself (part 49); the cost of the sold unit in the ledger (TFIN12); a lower taxed price in the United States.

## Decisions taken by default

- Normal tax unless a person chooses the margin code; never switched by the program.
- The purchase share is booked without a tax code (accountant line in design section 8).
- Goods without a unit record cannot use the scheme: each one must be identifiable.
- The Swedish rules may change on 1 January 2028 (a government draft); `validTo` and a new version handle it.

## Assumptions about part 48 used here

A48-1, A48-2 (first use, usage), A48-3 (a unit that is not ours cannot be sold with it), A48-4 (the right to see costs), A48-53-2. Port `ports/unit.ts`. **S01 to S04 and S07 need nothing of part 48**; the track stays held by order 61.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Member with rights to costs: does this unit qualify, why not, what tax would be due | `margin.preview`, `margin.facts.get` |
| Member: record how a unit was bought | `margin.facts.set` |
| Member: choose the unit and the code on an invoice line | `margin.line.setUnit`, the invoice's own procedures |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03; S04 and S05 beside each other; S06; S07; S08; S09; S10; S11; S12.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN5S01 | The pack format | build | Q53.80. `pnpm test packages/country-packs`, all old tests unchanged | opus, high | opus, high | Q53.80 |
| TFIN5S02 | The Swedish data | build | Q53.81, Q53.82, sources in the report. `pnpm test packages/country-packs`, `pnpm check` | opus, high | opus, high | Q53.81, Q53.82 |
| TFIN5S03 | Facts, eligibility, calculation | build | `packages/tax/src/margin.ts`, slow reference. `pnpm test packages/tax` | sonnet, medium | opus, high | Q53.83, Q53.84, Q53.85 |
| TFIN5S04 | Twenty deals written first | test | Q53.93, by an agent that does not build S06 to S08; sums checked by script. The files and their check | opus, high | opus, high | Q53.93 |
| TFIN5S05 | Tables and the extension point | build | 5340 to 5342, `posting-extensions.ts` if missing, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.83, Q53.86 |
| TFIN5S06 | Posting and credit | build | The extension `margin`, preview, credit notes, two at once. `pnpm test packages/server/test/margin` | opus, high | opus, high | Q53.84, Q53.86, Q53.87, Q53.92 |
| TFIN5S07 | The ledger rule | build | `marginLines`. `pnpm test packages/ledger` | sonnet, medium | opus, high | Q53.88 |
| TFIN5S08 | Ledger source and tax report | build | T18A's invoice source gives margin lines to the rule; T18V reads `scheme`; the pack update on an applied chart. KFN9 | opus, high | opus, high | Q53.88, Q53.89 |
| TFIN5S09 | Invoice, PDF, e-invoice | build | Q53.90. `pnpm test packages/server/test/margin packages/einvoice` | opus, high | opus, high | Q53.90 |
| TFIN5S10 | No leak, all ways | test | `leak.test.ts`, `cost.test.ts`, attack cases 3, 4, 6, 7 | opus, high | opus, high | Q53.91 |
| TFIN5S11 | Independent review | review | The tax of each deal computed again by hand, leaks, two at once, credits; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN5S11` | opus, high | **fable, high** | all |
| TFIN5S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add a margin scheme for a country"), `docs/DECISIONS.md`, `docs/HUMAN_TODO.md` lines checked | sonnet, medium | sonnet, medium | all |
