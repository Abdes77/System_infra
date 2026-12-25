# Spec of track TBUY4: consignment

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D2, D10, D21, D22, D24, 3.4, 4, 5, "Screens", 13.5). The company sells a unit for its owner: agreed return or commission, term, notice, renewal, costs, loan, and a final statement of what was agreed and what came of it.
Needs: TBUY3 (settlement, payees, country rules), TFIN5 (tax on the margin: without it no unit of a private owner can be sold in our own name), TSAL4 (signed agreements; only events and functions, no migration), TSAL1 (`registerClaimCheck`, where this track registers `buying.consignment`), and of part 48 TIP2 (holdings), TIP3 (expected cost, `registerSaleNet`) and TIP8 (its type joins the module's layer). Migrations 4960 to 4969 are this track's. Step ids `TBUY4S01` and on. Branch `claude/final-build-tbuy4`. Held: no track of parts 49 to 57 starts before TIP2 and TIP8 are in main or in the lane as code.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only.

## Where the track starts

- From TBUY3: `rt_buying_settlement` with `consignment_id`, `settlements.*`, payees, the pack section `buying.consignment` (closed format, empty), `buying.agreement`. From TFIN13 (through TBUY3): `definePostingExtension` with the key `consignment`, which stands before `margin` in `EXTENSION_ORDER`; `removeDraftInChange`. From TFIN5: `marginEligibility`, `marginTax`, the extension `margin`, the unit of an invoice line with its role.
- From TBUY1: a case of kind `consignment`, whose intake needs no calculation, makes the unit with a `consigned` holding of its owner, here or on its way, and writes no purchase and no cost; `setPurchaseCost`, `takeBackPurchaseCost`; the guards, `buying.sweep`, the stop.
- `localDay` gives the day in the entity's time zone. Schedules: `defineSchedule`, at least 60 s.
- Part 52 owns the sale. It asks `consignmentOf(ctx, unitId)` before selling, through `registerClaimCheck` (part 52, 6.1), where this track registers it with the key `buying.consignment`. An invoice always names the company as seller today.

## Requirements

- **Q49.61 Terms and days.** Pure functions: last day = start + days − 1; renewal adds `renewal_days` to the last day; notice on day X ends an agreement that renews on X + notice days, one that does not on the earlier of that day and its last day. Defaults 45 days, notice 14, renewal on with 45; all settings, all changeable per agreement. The dates of design 13.5 and leap years, month ends and both changes of the clock are tests.
- **Q49.62 Return and commission.** `percent` with a minimum, `fixed_commission`, `fixed_return`; owner's costs and loan taken off. **All amounts include tax.** `consignmentResult` gives return, tax and what the company keeps, for each of the three ways; with the numbers of design 13.5 all three give the owner 135,500.00 and leave 11,600.00, of which **9,600.00 (6.40 %) are kept**: the owner's costs without tax (2,000.00) are money given back, no gain, and the floor sees only the 9,600.00. A return below zero is no payout and no loan difference: the owner gets an invoice over it with the tax of the commission; the example of 13.5 (−2,500.00) leaves the company 10,000.00 in all three ways.
- **Q49.63 Never ours while for sale.** The holding is `consigned`; in stock means `own` and received, so the unit counts in no stock, value or age; no purchase and no real purchase cost is written before the sale; in own name `activate` writes an expected cost of kind `purchase`: the expected return **less the tax we deduct on it** (design 13.5: 144,700.00 with tax on the margin, 115,760.00 with full tax; expected margin 10,240.00 both times), none for a return of zero or less; `amend` replaces it and `end` takes it back, with `reverseUnitCost`; what the sale and credit notes do with it: Q49.66, Q49.74, Q49.75; the examples of TBUY2 count its sale like any other.
- **Q49.64 Activation.** From the signature event with the same terms hash, or by a person with the signed paper; once. When one event carries the case and the consignment, the case comes first. Refused: a way without a rule in the pack (`country_rule_missing`), so also own name with ordinary tax for a private owner; what the company keeps (Q49.62) under 0 at the asked or lowest price (`at_a_loss`); under the floor of the settings it warns. Afterwards no term can be changed, by nobody and through no way; `amend` makes new terms that count when signed. One live consignment per unit; only a draft can be deleted.
- **Q49.76 The agreement of a consignment** (part 52, 5.3 and 5.4, A49-52-2). This track defines the kind `consignment` with `defineAgreementKind` (`runs: true`, `termsNow` the terms hash of the consignment); a value that is a cost, a commission or a return carries its own tag (`buying_money`, or `buying_margin` for what only the company may know), so an author who may not see it is refused (`values_hidden`). Made and signed with `createAgreementInChange`, `signAgreementInChange`; `amend` uses `amendAgreementInChange`; a draft given up `cancelAgreementInChange`. **When the consignment ends, by its last day, by notice, by a settled sale or by hand, `endAgreement(c, { agreementId, on })` is called in the same change**; without it the time to keep the papers never begins. Tests: a hidden value; ended twice: one end; a paper signed by hand has no agreement and nothing is called.
- **Q49.65 Notice, renewal, end.** `giveNotice` by either side, with who and why; `renew`; `end`. Its part of `buying.sweep` renews or ends what is due in the entity's time zone and reminds once before (setting, 7 days). It moves a date only from the value it read; two runs, or 90 missed days, give the same as one run a day. A unit with a signed sale does not end.
- **Q49.66 Sold.** `consignmentOf` gives the lowest price before the sale, `consignmentPurchase(ctx, unitId, salePrice)` the owner's return and the purchase facts; **for a sold consignment at the price that is left**, those a part credit down to it will leave; once a document of the settlement is posted, the facts as they stand. The posting extension `consignment` has the two phases of design 53, 4.0. `check` writes nothing and refuses a price under the lowest without the owner's consent (`below_lowest_price`) and a sale line whose tax code the pack does not list for the consignment's `way` (`tax_code_of_way`; test: a private owner's unit in own name with the ordinary code). **It takes the locks** in the order of design D24: consignments and purchase rows of the document's units, then `lockUnits`, before `margin.check` runs; TFIN5's `margin` reads the facts of a unit on consignment from `consignmentPurchase` in its own `check`. Only lines with the role `sale` count. The id of the purchase is fixed at activation and is the `source.id` of the facts in both phases (else TFIN5 answers `margin_facts_changed`). `apply` runs before that of `margin` and writes, in the change that posts the sale invoice: sale price, day, commission, return, state `sold`, and in own name the purchase with facts and cost (`setPurchaseCost`, source `consignment`, **on the `consigned` holding**, to which the sale period belongs; the holder does not change), and **replaces the expected purchase cost with the actual one** (135,500.00; with full tax 108,400.00), because part 48 counts the larger of the two. Tests: a unit on consignment is posted with tax on the margin in one go; both figures of `unitMargin`, so far and expected, are 9,600.00 for both taxes; 20 callers at once (`buying.settlement.bill`, a posting, a credit note, `amend`, `end`): no deadlock.
- **Q49.74 The owner's consent, and credit notes.** `consignments.consent { id, price, fileId, commandId }` (right `agree`, state `active` or `notice`) stores the owner's signed paper and the price it allows, and answers what the company keeps at it; it covers prices from that one up. **A part credit** comes through the same extension. While no document of the settlement is posted it is a lower price: commission, return, facts, real and expected cost are calculated again, the return at least as for the lowest price or the one agreed to; the settlement's drafts, the owner's bill among them, are taken back with new ids (Q49.46 of TBUY3) and `prepare` makes them again. `check` of TFIN5's `margin` and our `apply` use the same function, so the facts agree. Test with the numbers of design 13.5, the same as design 53, 4.6: 150,000.00 less 10,000.00: owner 126,300.00, margin 13,700.00, tax 2,740.00, both figures of `unitMargin` 8,960.00, with full tax (cost 101,040.00) too; prepare, part credit, prepare, post, approve; two part credits, then a full one: purchase, cost and tax at zero. Once a document is posted, a part credit changes nothing for the owner and stands on the statement as the company's own reduction.
- **Q49.75 A full credit note, by the state of the unit** (design D22). No document of the settlement posted: sale, purchase and real cost are taken back (`takeBackPurchaseCost`), the expected cost of `activate` stands again, the drafts are taken back, the consignment is active. One posted, in own name: the unit stays ours, the purchase with its cost moves to the new `own` holding, the expected cost is taken back. **Still `sold`:** `apply` calls `moveUnitState` with `back` first (not when part 52 already did), then `changeUnitHolder`, then the cost. **`delivered`:** holder, holding and what moves with them wait; `awaiting_return` says for whom, `consignmentOf` allows no sale; `consignments.returned { id, onDate, commandId }` calls `receiveUnit` and puts purchase and cost on the `holdingId` it answers, in one change; taken in on part 48's screen, `buying.intake` does it on `unit.received` with `how: 'return'`. Tests, each before and after a posted document: `sold` (afterwards the unit can go on sale again and `unitSales` gives the period as `undone`), `sold` with part 52's `back` before, `delivered` with both ways of return. On the holding the unit is in then stand, once, the real 135,500.00 after a posted document, and only the expected 144,700.00 before one; a second return changes nothing.
- **Q49.67 Settlement.** Only when the sale invoice is paid (setting, on). Own name: a bill of the owner over the return, without tax or with the business owner's deductible tax; it replaces the source of the purchase cost and adds none. `owner_name`: the buyer's document and the owner's bill over the settlement item, **both over the proceeds** (the settlement's `value`: 150,000.00 in 13.5), an invoice for commission and costs on the item of the setting `commissionItem`, set off, made with `createDraftInChange`, its lines with `setLineUnit` and the role `other`; lines 40,000.00 + 14,500.00 + 95,500.00. The commission invoice is of the same party because this settlement made it (`settlement`). Return below zero: no bill of the owner in own name, the invoice of Q49.62 on `commissionItem`, and a loan difference on an invoice of its own. Then the lines, approval and payments of TBUY3, unchanged. The clearing account ends at zero.
- **Q49.68 The statement.** Shows agreed and actual sale price, commission, each cost, return, loan, payouts and **every difference**, on the procedure and as a print template; the figures equal the posted documents. **The margin on the unit's page** is what the company keeps, 9,600.00 in all three ways: in own name through the purchase cost, in the owner's name through a reader registered with part 48's `registerSaleNet`, which gives commission and costs without tax (11,600.00) as our part of the price; else the owner's whole price would be shown as gain. After a part credit all three show 8,960.00: our reader takes the commission that is left, not the unit's sale price; for own name TFIN5's reader takes the unit's sale price as it stands, which part 52's follower `price` has lowered. The books show such a unit's sale over 150,000.00 on the settlement item, so TFIN12 does not compare it.
- **Q49.69 Per country.** `buying.consignment` in the pack has one entry per way (`own_margin`, `own_full_tax`, `owner_name`) with tax codes, texts and source, or none. The Swedish rules (sale in own name for another counts as purchase and sale; selling in the owner's name is a service) are from memory: S02 reads the official source, lists it and fills only what it confirms. `owner_name` stays empty in every pack until S02 has also read what the buyer's document must state **and** an invoice can name the owner as seller; its settlement is built and tested with a test pack. A way without an entry is off.
- **Q49.70 Papers.** Attachments of the terms and own words of an agreement (`terms_files`, `note`); they are part of the terms hash.
- **Q49.71 Isolation.** Attack cases 1 and 13 of design 5; commission hidden with `buying_margin`; an owner's data hidden from other branches.
- **Q49.72 Documents.** Assistant rows, `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Allow a way of consignment in a country"), `docs/RUNBOOK.md`, `docs/DECISIONS.md`.
- **Q49.73 Screens.** List with "ends soon", form for the terms, page with block `buying.consignment`: what the owner gets and what the company keeps at the asked and the lowest price, activate, consent to a lower price, amend, notice, renew, end, "it has come back", settle, statement with every difference.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). The consignment part of `buying.sweep` waits: no consignment is renewed or ended and `endAgreement` is not called while the account is not open, so the time to keep the papers does not start while nobody could renew. Open again, a consignment whose last day fell into that time is **not ended**: it is listed as "ran out while the account was closed" with one notice to the responsible person, who renews or ends it. Test: the account goes `restricted`, then `shut`, then open again; a consignment whose last day passes while `shut` is `active` afterwards, listed, with one notice; the same day in an open account ends it as Q49.65 says.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY9 terms | 10,000 random agreements against a day-by-day model, 0 differences; 90 missed days caught up in one run | `pnpm test packages/server/test/buying/consignments.test.ts` |
| KBUY12 5,000 tenants | one hour of `buying.sweep` for 5,000 tenants with 20 consignments, 5 waiting approvals and 5 planned shares each ends within 10 minutes on one worker; an empty tenant costs at most 5 statements | `node tools/perf/buying.mjs --tenants 5000` |
| KBUY8 settlement | as TBUY3, for all three ways of selling; one purchase cost per holding | `pnpm test packages/server/test/buying/settlement` |
| KBUY13 off | tenant: 60 s; all tenants: 10 s; on again, missed days are caught up | `pnpm test packages/server/test/buying/off.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements | `pnpm kpi:k3`, `pnpm kpi:k6` |
| KBUY14 screens | every screen: 0 findings, right at 390 and 1,280 px, light and dark | `pnpm test:a11y`, component tests |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: `buying.consignment` is off.

## Reuse

Settlement, payees, invoices, bills, print, notices, schedules. From npm nothing: the date arithmetic is a few lines on calendar days. Written new: terms, the part of the sweep, the ways of selling, one block.

## What it uses of part 48

`unitHoldings`, `lockUnits`, `moveUnitState` (only `back`), `changeUnitHolder`, `receiveUnit` (a delivered unit that comes back), `addUnitCost` (expected only), `reverseUnitCost`, `registerSaleNet`, through `ports/unit.ts` (design section 10); the module's layer. S01 and S02 need nothing of part 48.

## Independent review

S12, Fable at high effort, before the merge: it moves other people's money. It examines the three ways of selling with their entries, the posting extension and its locks, a full credit in each state of the unit, the frozen terms, the sweep under two workers, and the pack's rules against their sources.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (new table) and `docs/contracts/permissions.md` 6.1 with `system-importers.allow.json` (`consignments.ts`), wording in design section 6; each with a `- CONTRACT` line and the review of its step.

## Out of scope

The sale, its offer and agreement (part 52); the tax on the margin (TFIN5); a page on which the owner follows the sale (portal, later); storage fees (TRNT5).

## Decisions taken by default

- 45 days, renewed by itself, notice 14 days, reminder 7 days before; settings.
- The owner is paid after the buyer has paid.
- Off in every country without a verified rule, the United States included; `owner_name` off everywhere at first.
- Commission, minimum, fixed amounts and costs include tax; the owner gets the same whichever way the unit is sold. The owner's costs are not counted as gain.

## For the planner of the track

- **A purchase at zero** (return zero or below, own name): S02 finds out whether the country asks for a purchase receipt all the same.
- **The tax the company deducts on the owner's costs** is taken as fully deductible in the 9,600.00; a company that cannot deduct it keeps less. S01 takes the costs without tax as an input, not a rate.
- **Which reader answers first.** The order must be: margin scheme, ours for the owner's name, ordinary tax; else the ordinary reader answers for the owner's whole price (118,000.00 instead of 9,600.00). Part 48 is asked to keep it as a list in one file; if TIP3's merged code has none, S09 says so on the board.

## Screens

Look: `autobuild/designs/vanyre/`; states, phone and the rule for new blocks: section "Screens" of the design. Words from the catalog and the pack's terms, `start/end`, design tokens, data only through the hooks of `@erp/blocks`. One short browser path per group, the rest as component tests; the time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Consignments: list, terms, page with actions and statement | `records.*`, `buying.consignments.*` | S11 |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBUY4S01 | Days and commission | build | `lastDay`, `endAfterNotice`, `consignmentResult`. `pnpm test packages/buying` | sonnet, medium | opus, high | Q49.61, Q49.62 |
| TBUY4S02 | The country rules | build | Pack data per way with sources. `pnpm test packages/country-packs` | opus, high | opus, high | Q49.69 |
| TBUY4S03 | Table, type, key, settings | build | `4960`, type and rules in the module's layer. `pnpm check`, `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.64, Q49.70 |
| TBUY4S04 | Activate and amend | build | By signed paper; `consignmentOf`, `preview`. `consignments.test.ts` | opus, high | opus, high | Q49.63, Q49.64, Q49.70 |
| TBUY4S05 | Notice, renewal, end | build | Procedures and the part of the sweep; KBUY9. The same suite; the account rule | opus, high | opus, high | Q49.65 |
| TBUY4S06a | Sold at posting | build | `consignmentPurchase`, the posting extension in both phases with TFIN5, its locks; the pair test with TFIN5's `margin` (TFIN5's `pending:TBUY4`), which this step owns. `sold.test.ts` | opus, high | opus, high | Q49.66 |
| TBUY4S06b | The owner's consent | build | `consent`: given, missing, withdrawn, for another price. `consent.test.ts` | opus, high | opus, high | Q49.74 |
| TBUY4S07 | The signature event | build | `buying.agreement` for terms and amendments, the kind `consignment`, `endAgreement`, against TSAL4. `agreement.test.ts` | opus, high | opus, high | Q49.64, Q49.76 |
| TBUY4S08 | Settlement in own name | build | Both tax cases. `settlement/own-name.test.ts` | opus, high | opus, high | Q49.62, Q49.67, Q49.74 |
| TBUY4S09 | Settlement in the owner's name, statement | build | With a test pack; the reader for the margin. `settlement/owner-name.test.ts`, print template | opus, high | opus, high | Q49.67, Q49.68 |
| TBUY4S10 | Isolation, off, measuring | test | Attack cases, assistant rows; KBUY12. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/perf/buying.mjs --tenants 5000` | opus, high | opus, high | Q49.71 |
| TBUY4S11 | Screen: consignments | build | Module objects, block `buying.consignment`; one browser path. Component tests, `pnpm test:a11y` | opus, high | opus, high | Q49.73 |
| TBUY4S12 | Independent review | review | Design 5 for TBUY4; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY4S12` | opus, high | **fable, high** | all |
| TBUY4S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.72 |
| TBUY4S14 | Credit notes | build | Part and full credit, before and after a posted document, `returned`, its half of `buying.intake`. `credits.test.ts` | opus, high | opus, high | Q49.74, Q49.75 |

Order: S01 to S03 first (independent); S04 after them; S05, S06 and S07 after S04; S08 after S02 and S06; S14 after S08; S09 after S14; S10 after S05, S07, S09; S11 after S09; S12, S13. A step with letters (S09a, S09b, S09c) is built in that order wherever the step without the letter is named.
