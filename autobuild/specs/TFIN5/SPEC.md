# Spec of track TFIN5: tax on the margin for second-hand units

Part 53 (`docs/design/part-53.md`; read D13 to D16, D20a, D26, D32, section 3 (TFIN5), 4.0, 4.6, 5 and 10.1). A unit bought without deductible tax can be sold with tax on the margin only. The rule is data of the country pack; it is computed, posted, reported and written on the invoice, and the margin itself never leaves the company. Needs: TBUY1 (creates `packages/tax/src/margin.ts`, keeps the purchase facts; brings TBUY6), TFIN13 (posting extensions, links of credit lines; brings T15I), T15K, T15S (PDF and e-invoice), T18A (posting), T18V (tax report), TIP2, TIP3, TIP14 (the unit and its holdings, who sees costs and the reader of the margin, the panels). Migrations 5340 to 5349. Feature key `invoicing.margin`. Branch `claude/final-build-tfin5`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Country packs: `packages/country-packs/src/format.ts` (`PackTaxCode`, `TaxSection`, `BoxDef`, `FigureSelector`; every object is closed), `validate.ts`, `vocabulary.ts` (`ACCOUNT_ROLE_KEYS`), `report.ts` (`TaxFigure`, `matches`), data `packs/se/{tax,chart,reports}.json`. `VATEX-EU-F` is already in `packages/tax/src/categories.ts`.
- `determineSaleTax` keeps a chosen code that is not of category `S`, also for a buyer abroad: the refusals below are this track's own.
- `packages/server/src/invoicing/{compute,tax-engine,amounts}.ts` (T15I): tax rows are keyed by category and rate, so two reasons for `E|0` cannot stand on one invoice.
- `packages/ledger/src/rules/invoice.ts` (`invoiceEntry`), the invoice source of T18A, `vatRoleOf` in `packages/server/src/ledger/lines.ts` (T18L).
- T18V: `ledger.vat.report` adds ledger lines by tax code and role through the pack's boxes. In Sweden box 42 takes categories E and Z, and box 07 is not built.
- `packages/tax/src/margin.ts` exists (TBUY1S01) with `PurchaseFacts`, its schema and `marginTax`; this track adds `marginEligibility` and changes nothing there.
- TFIN13: `definePostingExtension` with the fixed order (`consignment` before `margin`), `creditedLineId` on every credit line, `defineDraftSource`.
- Part 48: `registerSaleNet(scheme, reader)` is empty for the scheme `margin`; `unitMargin` asks this reader before the one for ordinary tax. `unitHoldings` tells whose a unit is and was.
- `findTaxCode` (`packages/country-packs/src/lookups.ts`) takes the first sales code of a category: `M25` stands after `E`.
- Part 49: `purchaseFactsOf(db, unitIds)` gives the newest purchase; `consignmentPurchase(ctx, unitId, salePrice)` (TBUY4) gives the facts a consigned unit will have when it is sold.

## Reuse

`@erp/tax`, `@erp/country-packs`, `@erp/ledger`, the posting of T15I. No package was found that calculates this tax with these rules; new are `marginEligibility` and the ledger rule.

## Requirements

- **Q53.80 The pack format.** `PackTaxCode.margin`, `TaxSection.marginScheme`, `FigureSelector.schemes`, `TaxFigure.scheme` and the optional roles `sales_margin`, `sales_margin_loss` as in design 4.6; `newUnit` is a list with one rule per measure; validator rules and tests. A pack without them loads and reports exactly as before (every existing test unchanged).
- **Q53.81 Sweden.** A new version of pack `se` with code `M25` (after `E`, `appliesTo: 'sales'`; a test that an ordinary exempt sale still gets `E`), accounts 2616, 3211, 3212, box 07 and the changed boxes 10 and 42. The step checks at skatteverket.se: the invoice text, the kinds of sellers, "new" means of transport (within six months of first use or at most 6,000 km), boxes 07, 10, 42; and at bas.se the accounts. It writes source and day into the pack. If the text or a rule differs, the source wins.
- **Q53.82 Other countries.** No code, no section; `margin_not_offered` for the United States and for every country without verified data. No tax is lowered anywhere because of a unit taken in part payment (design D16).
- **Q53.83 Purchase facts.** Port `purchase-facts.ts`: part 49's `purchaseFactsOf` first, then `tenant.unit_purchase_facts` (5342, the newest day counts) with `margin.facts.get` and `.set`, for units bought without part 49. `marginSold(ctx, purchaseIds)` (at most 200) answers **per purchase**: a unit that was sold, bought back and sold again has two.
- **Q53.84 Does it qualify?** `marginEligibility` with the signature of design 10.1: pure, without a unit record, so that part 49 can ask it for a bid. It gives every reason, not only the first. The refusals of design 4.6, each with a test, among them a unit counted in hours without a rule for hours (`margin_new_unit_unknown`).
- **Q53.85 The calculation.** `marginTax` of TBUY1: by unit, never below zero, in the legal entity's own currency; an invoice in another currency is converted with the document's rate first. The five rows of the table in design 4.6 are tests to the cent.
- **Q53.86 Posting.** Through the extension `margin`: `check`, then in `apply` the row in `invoice_margin_lines` with a copy of the facts and the row of `margin_live`. The order of locks is that of design 4.0: `consignment.check` has locked consignments, purchases and all units of the document before; `margin.check` calls `lockUnits` for all units itself, so it holds in a company without part 49 too, and asks `marginSold` only then. Test with 20 callers: posting a sale and its credit note against a pretended job that locks a purchase row and then its unit, and replaces the facts: 0 deadlocks, 0 sales with old facts. Two invoices for one purchase at the same moment: one is refused (`margin_already_sold`). **A unit on consignment** has no facts yet: `check` asks `consignmentPurchase`; `apply`, which runs after `consignment`, reads the written facts and refuses if they differ (`margin_facts_changed`).
- **Q53.94 The unit of a line.** `invoice_line_units` holds unit and `role` (`sale`, `other`) of a line for either kind of tax; `setLineUnit(c, { invoiceLineId, unitId, role, holdingId? })` and `margin.line.setUnit` work with either of the keys `invoicing.margin` and `ledger.unit_cost`. A margin line needs `sale`. With `sale` the line also keeps the holding it is sold from: the newest own or consigned one of the invoice's legal entity (`unitHoldings`), another one when a person chooses it, `unit_not_ours` when there is none; `apply` fixes it. A consignment keeps its `consigned` holding, also when it is sold in our own name. The draft source `units` keeps these rows when drafts are combined.
- **Q53.87 Credit notes.** Part and whole, with the example of design 4.6 (tax falls by 1,000.00), and an invoice with two margin units of which one is credited in part: only that one changes. Each credit line finds its unit through `invoice_credit_lines`; refused (`margin_credit_line`): a margin line without a link, another code than the credited line's in either direction, more than the price that is left. Under the purchase price the tax is 0, never below. Several part credits together never give back more tax than was booked.
- **Q53.96 A part credit of a unit on consignment** counts with the owner's new return (design 4.6). `check` asks `consignmentPurchase` with the price that is left; `apply` reads the facts `consignment` has just written, refuses if they differ, and keeps them as `facts` of the credit note's row: the second version. The newest row of a sale line counts; earlier rows stay. Example: 150,000.00 at 8 % with costs of 2,500.00, credit 10,000.00: tax from 2,900.00 to 2,740.00, not 900.00; the entry is 640.00 + 9,200.00 on 3211 and 160.00 on 2616. After the settlement is posted the old price stays; for a unit of our own the facts never change under a live sale.
- **Q53.88 The ledger.** `marginLines` in `@erp/ledger`; the entry of the example (100,000.00 = 16,000.00 + 80,000.00 + 4,000.00) and of a loss (75,000.00 on 3212, no tax); always balanced.
- **Q53.89 The tax report.** Box 07 = 16,000.00 and box 10 = 4,000.00 for the example; box 42 without it; a period with only losses shows 0.
- **Q53.90 The invoice.** One row of category `E`, rate 0, the full price, code `VATEX-EU-F` and the text of the pack in the invoice's language, no tax amount for the line; the UBL file passes `checkInvoice`; the step compares with the published Peppol rules of that day. Beside a line of ordinary exemption: refused.
- **Q53.91 No leak.** None of purchase price, margin, tax or base appears in the invoice record, portal, public link, PDF, UBL, CSV, search, events, e-mail or an answer to a member who may not see unit costs, `saleNet` and `unitMargin` included (design section 5, case 6). The journal does carry them (design D14): the test proves that a member without reading of journal lines finds none in ledger lists, reports, exports or voucher texts, and that the key can be switched on only after an admin confirmed the roles that read journal lines or entries (an entry's total says as much) but no costs (`roles_see_cost`).
- **Q53.92 Off means off.** With the key off, `finance.tax.codes.list` leaves the code out and posting refuses it (`margin_not_enabled`). The stop for all has the key `margin`.
- **Q53.93 Twenty deals** (12.02) in `packages/server/test/margin/deals/`, written with their expected invoice, journal and report by an agent that does not build S06 to S08, from the official examples, before S06: normal and margin, mixed, loss, discount, credit, other currency, business and private sellers, a buyer abroad.
- **Q53.95 Screens.** On an invoice line: which unit, does the line sell it, does it qualify and every reason why not, the tax that would be due, the choice of the code; on a unit: how it was bought. They are the panels `invoice_units` and `unit_purchase`. Without `canSeeUnitCosts` the second is absent, and the first shows only which unit a line sells: tax, facts and reasons are not in the answer of the server.
- **Q53.97 The margin on the unit's page.** `registerSaleNet('margin', saleNet)` with the rules of design 4.6: a posted line of the newest purchase up to the day gives the lower of `gross`, the unit's sale price as it stands, and what is left of the line with tax (`soldLineLeft`, Q53.99), less the booked tax, credits included in the tax. A part credit does change the sale price: part 52's follower `price` lowers it (`setSalePrice`), and this track writes no price (part 52, A53-52-1); a line credited in full sells nothing and is answered as unsold; a line with another code gives `null`; unsold, the preview when `marginEligibility` says yes; `null` without `canSeeUnitCosts`; with the key off only what is posted. Tests: bought 80,000.00, asked 100,000.00: 96,000.00; sold and 5,000.00 credited, the sale price then 95,000.00 (the test calls `setSalePrice` as part 52 does): 92,000.00, margin 12,000.00; **the same without that call, the price still 100,000.00: 92,000.00 and 12,000.00, never 97,000.00 and 17,000.00**; a second credit of 5,000.00, price 90,000.00 or still 100,000.00: 88,000.00, margin 8,000.00; credited down to 75,000.00: tax 0.00, margin -5,000.00; credited in full with the price still 100,000.00: 96,000.00 as before the sale, not 100,000.00; the consignment of Q53.96 after its credit: 137,260.00, margin 8,960.00; the deals of Q53.93 before and after posting and after a part credit; a unit bought back; a price in another currency; a unit with ordinary tax falls through to the reader of T15K; a consigned unit in our own name through `consignmentPurchase`, one in the owner's name `null`, so that part 49's reader answers.
- **Q53.99 What the invoice still bills, and saying so.** `soldLineLeft(ctx, { unitId, holdingId?, onDate })` as design 4.6: the posted `sale` line of the holding with what is left after its posted credit lines (`gross`, `net`, `tax`); `null` without a line, for one credited in full, and for a caller who may not read the invoice. `saleNet` and `margin.preview` use it; `TFIN12` reads it for `sale_price_differs`. The panels `unit_purchase` and `invoice_units` say the sentence of design 4.6 with both sums when price and line differ, with the button that calls part 48's `units.salePrice.set` (absent while that procedure is not in `main`, and while a sale of part 52 follows the unit: then the sentence says that the sale sets the price). Tests, one per row of the table "The lower of the two" in design 4.6, each with the margin and with whether the sentence is there: no sale of part 52 (12,000.00); the consignment (8,960.00, not 18,960.00); a person lowers the price before the credit (11,000.00 with the sentence, then 12,000.00 without); after it; 90,000.00 typed by mistake (7,000.00 with the sentence); two credits (8,000.00); a credit line taken out of the test's data again (11,000.00 with the sentence, 16,000.00 after the button); 10,000.00 EUR with 500.00 EUR credited (9,500.00 EUR counts); a price in another currency than the line (not compared, said); two units on one invoice, one credited: the other says nothing. A test that swaps the lower for the price alone, and one that takes the credit off the price, must fail on these rows.
- **Q53.98 Allowed, yes or no.** `marginAllowed(db, { unitId, day, buyer? }): Promise<{ allowed: boolean; assumed: 'home_private' | null }>`, server only (design 10.1), from the same function as `marginEligibility`: for a seller who may not see costs (TSAL2) and for a sale made from a deal of the marketplace (TSHO15). No price, margin or reason leaves with it, and no procedure gives it out; a unit without facts, or with the key off: `false`. `buyer` (`country`, `vatNumber`, `export`) is optional: with it the answer is for that buyer and `assumed` is `null`; without it the sale is taken as one at home to a private buyer on that day and `assumed` is `home_private`, which a caller must show; the posting asks again with the real buyer. A unit on consignment sold in our own name has its facts from `consignmentPurchase` (through the port, as the module, with the asking price; no rule reads an amount), as the `check` of design 4.6 has them; one sold in the owner's name: `false`. Tests: with each deal's own buyer, `allowed` equals `marginEligibility` over the twenty deals and `assumed` is `null`, so `false` for the buyer abroad; without a buyer it equals `marginEligibility` with `sale: null`, `assumed` is `home_private`, and that same deal answers `true` while its posting is refused; a type test: the answer cannot be used as a boolean; a consigned unit of a private owner in our own name: `true`; in the owner's name: `false`; the leak test asks through the offer's port.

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

S12, on **Fable at high effort** (`COORDINATION.md` section 13, point 2: this code decides an amount of tax that is posted and owed), including the leak cases.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: adds `packages/server/src/invoicing/margin/posting.ts`. `packages/blocks/src/contract.ts`: the optional member `margin`. If a contract test pins the pack format, the change and its reason go to `docs/DECISIONS.md` and are reviewed.

## Out of scope

Totals per period instead of per unit; art, antiques and collectors' items; the lower rates 12 % and 6 %; goods bought for parts; tax filing; the purchase itself (part 49); the cost of the sold unit in the ledger (TFIN12); a lower taxed price in the United States.

## Decisions taken by default

- Normal tax unless a person chooses the margin code; never switched by the program.
- The purchase share is booked without a tax code (accountant line in design section 8).
- Goods without a unit record cannot use the scheme: each one must be identifiable.
- The Swedish rules may change on 1 January 2028 (a government draft); `validTo` and a new version handle it.

## What this track uses of part 48

The fields `first_use_on`, `usage_amount`, `usage_measure` and `unitHoldings` (TIP2; a consigned unit has no facts of its own yet), `canSeeUnitCosts` and `registerSaleNet` (TIP3), `lockUnits`, the panels on the invoice and the unit (TIP14). Port `ports/unit.ts`. This track has no page and touches no module. S01, S02, S04 and S07 use nothing of it. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Tax of a unit on an invoice; how a unit was bought | `margin.preview`, `margin.facts.*`, `margin.line.setUnit` | S11 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03; S04 and S05 beside each other; S06; S07; S08; S09; S10; S11; S12; S13.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN5S01 | The pack format | build | Q53.80. `pnpm test packages/country-packs`, all old tests unchanged | opus, high | opus, high | Q53.80 |
| TFIN5S02 | The Swedish data | build | Q53.81, Q53.82, sources in the report. `pnpm test packages/country-packs`, `pnpm check` | opus, high | opus, high | Q53.81, Q53.82 |
| TFIN5S03 | Facts, eligibility, calculation | build | `marginEligibility` with a slow reference, the port, `marginSold`, `marginAllowed`. `pnpm test packages/tax` | sonnet, medium | opus, high | Q53.83, Q53.84, Q53.85, Q53.98 |
| TFIN5S04 | Twenty deals written first | test | Q53.93, by an agent that does not build S06 to S08; sums checked by script. The files and their check | opus, high | opus, high | Q53.93 |
| TFIN5S05 | Tables and the unit of a line | build | 5340 to 5343, `setLineUnit` with the holding, the draft source `units`, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.83, Q53.86, Q53.94 |
| TFIN5S06 | Posting and credit | build | The extension `margin`, `soldLineLeft` (Q53.99), preview, credit notes with two units, two at once, a part credit of a consignment, a unit on consignment with the stand-in of `consignmentPurchase`; `saleNet` from the same inner function. `pnpm test packages/server/test/margin` | opus, high | opus, high | Q53.84, Q53.86, Q53.87, Q53.92, Q53.96, Q53.97 |
| TFIN5S07 | The ledger rule | build | `marginLines`. `pnpm test packages/ledger` | sonnet, medium | opus, high | Q53.88 |
| TFIN5S08 | Ledger source and tax report | build | T18A's invoice source gives margin lines to the rule; T18V reads `scheme`; the pack update on an applied chart. KFN9 | opus, high | opus, high | Q53.88, Q53.89 |
| TFIN5S09 | Invoice, PDF, e-invoice | build | Q53.90. `pnpm test packages/server/test/margin packages/einvoice` | opus, high | opus, high | Q53.90 |
| TFIN5S10 | No leak, all ways | test | `leak.test.ts`, `cost.test.ts`, attack cases 3, 4, 6, 7, 9; `roles_see_cost` | opus, high | opus, high | Q53.91 |
| TFIN5S11 | Screen: tax of a unit | build | Block `invoicing.margin` as two panels, on the invoice and the unit, with the sentence and the button of Q53.99. One path in `e2e/margin.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.95, Q53.94, Q53.99 |
| TFIN5S12 | Independent review | review | The tax of each deal computed again by hand, leaks, two at once, credits; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN5S12` | opus, high | **fable, high** | all |
| TFIN5S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add a margin scheme for a country"), `docs/DECISIONS.md`, `docs/HUMAN_TODO.md` lines checked | sonnet, medium | sonnet, medium | all |
