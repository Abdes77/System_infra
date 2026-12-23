# Spec of track TBUY4: consignment

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D2, D10, D21, D22, D24, 3.4, 4, 5, "Screens", 13.5). The company sells a unit for its owner: agreed return or commission, term, notice, renewal, costs, loan, and a final statement of what was agreed and what came of it.
Needs: TBUY3 (settlement, payees, country rules), TFIN5 (tax on the margin: without it no unit of a private owner can be sold in our own name) and TSAL4 (signed agreements; only events and functions, no migration). Migrations 4960 to 4969 are this track's. Step ids `TBUY4S01` and on. Branch `claude/final-build-tbuy4`. Held by the owner's order 61 until the interface of TIP1, TIP2 and TIP3 is in main or in the lane.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only.

## Where the track starts

- From TBUY3: `rt_buying_settlement` with `consignment_id`, `settlements.*`, payees, the pack section `buying.consignment` (closed format, empty), `buying.agreement`. From TFIN13 (through TBUY3): `posting-extensions.ts`. From TFIN5: `marginEligibility`, `marginTax`, the extension `margin`, the unit of an invoice line.
- From TBUY1: a case of kind `consignment`, whose intake needs no calculation, makes the unit with an ownership period of the owner and writes no purchase and no cost; `setPurchaseCost`; the guards, `buying.sweep`, the stop.
- `localDay` gives the day in the entity's time zone. Schedules: `defineSchedule`, at least 60 s.
- Part 52 owns the sale. It asks `consignmentOf(ctx, unitId)` before selling. An invoice always names the company as seller today.

## Requirements

- **Q49.61 Terms and days.** Pure functions: last day = start + days − 1; renewal adds `renewal_days` to the last day; notice on day X ends an agreement that renews on X + notice days, one that does not on the earlier of that day and its last day. Defaults 45 days, notice 14, renewal on with 45; all settings, all changeable per agreement. The dates of design 13.5 and leap years, month ends and both changes of the clock are tests.
- **Q49.62 Return and commission.** `percent` with a minimum, `fixed_commission`, `fixed_return`; owner's costs and loan taken off. **All amounts include tax.** `consignmentResult` gives return, tax and what the company keeps, for each of the three ways; with the numbers of design 13.5 all three give the owner 135,500.00 and the company 11,600.00. A return below zero is no payout but an amount the owner owes, billed like the difference of TBUY3.
- **Q49.63 Never ours while for sale.** The unit counts as own stock in no list, total or value; no purchase and no cost is written before the sale; the examples of TBUY2 count its sale like any other.
- **Q49.64 Activation.** From the signature event with the same terms hash, or by a person with the signed paper; once. When one event carries the case and the consignment, the case comes first. Refused: a way without a rule in the pack (`country_rule_missing`), so also own name with ordinary tax for a private owner; a result under 0 after tax at the asked or lowest price (`at_a_loss`); a result under the floor of the settings warns. Afterwards no term can be changed, by nobody and through no way; `amend` makes new terms that count when signed. One live consignment per unit; only a draft can be deleted.
- **Q49.65 Notice, renewal, end.** `giveNotice` by either side, with who and why; `renew`; `end`. Its part of `buying.sweep` renews or ends what is due in the entity's time zone and reminds once before (setting, 7 days). It moves a date only from the value it read; two runs, or 90 missed days, give the same as one run a day. A unit with a signed sale does not end.
- **Q49.66 Sold.** `consignmentOf` gives the lowest price before the sale, `consignmentPurchase(ctx, unitId, salePrice)` the owner's return and the purchase facts. The posting extension `consignment` runs before TFIN5's `margin` and writes, in the change that posts the sale invoice: sale price, day, commission, return, state `sold`, and in own name the purchase with facts and cost (`setPurchaseCost`, source `consignment`). A price under the lowest without the owner's consent refuses the posting (`below_lowest_price`). A credit note on the sale takes it all back while nothing is settled; after that, in own name, the unit stays ours.
- **Q49.67 Settlement.** Only when the sale invoice is paid (setting, on). Own name: a bill of the owner over the return, without tax or with the business owner's deductible tax; it replaces the source of the purchase cost and adds none. `owner_name`: the buyer's document and the owner's bill over the settlement item, an invoice for commission and costs, set off. Then the lines, approval and payments of TBUY3, unchanged. The clearing account ends at zero.
- **Q49.68 The statement.** Shows agreed and actual sale price, commission, each cost, return, loan, payouts and **every difference**, on the procedure and as a print template; the figures equal the posted documents.
- **Q49.69 Per country.** `buying.consignment` in the pack has one entry per way (`own_margin`, `own_full_tax`, `owner_name`) with tax codes, texts and source, or none. The Swedish rules (sale in own name for another counts as purchase and sale; selling in the owner's name is a service) are from memory: S02 reads the official source, lists it and fills only what it confirms. `owner_name` stays empty in every pack until S02 has also read what the buyer's document must state **and** an invoice can name the owner as seller; its settlement is built and tested with a test pack. A way without an entry is off.
- **Q49.70 Papers.** Attachments of the terms and own words of an agreement (`terms_files`, `note`); they are part of the terms hash.
- **Q49.71 Isolation.** Attack cases 1 and 13 of design 5; commission hidden with `buying_margin`; an owner's data hidden from other branches.
- **Q49.72 Documents.** Assistant rows, `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Allow a way of consignment in a country"), `docs/RUNBOOK.md`, `docs/DECISIONS.md`.
- **Q49.73 Screens.** List with "ends soon", form for the terms, page with block `buying.consignment`: what the owner gets and what the company keeps at the asked and the lowest price, activate, amend, notice, renew, end, settle, statement with every difference.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY9 terms | 10,000 random agreements against a day-by-day model, 0 differences; 90 missed days caught up in one run | `pnpm test packages/server/test/buying/consignments.test.ts` |
| KBUY12 5,000 tenants | one hour of `buying.sweep` for 5,000 tenants with 20 consignments, 5 waiting approvals and 5 planned shares each ends within 10 minutes on one worker; an empty tenant costs at most 5 statements | `node tools/perf/buying.mjs --tenants 5000` |
| KBUY8 settlement | as TBUY3, for all three ways of selling; one purchase cost per purchase | `pnpm test packages/server/test/buying/settlement` |
| KBUY13 off | tenant: 60 s; all tenants: 10 s; on again, missed days are caught up | `pnpm test packages/server/test/buying/off.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements | `pnpm kpi:k3`, `pnpm kpi:k6` |
| KBUY14 screens | every screen: 0 findings, right at 390 and 1,280 px, light and dark | `pnpm test:a11y`, component tests |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: `buying.consignment` is off.

## Reuse

Settlement, payees, invoices, bills, print, notices, schedules. From npm nothing: the date arithmetic is a few lines on calendar days. Written new: terms, the part of the sweep, the ways of selling, one block.

## Assumptions about part 48 used here

A48-1 to A48-3 (a unit of somebody else is a unit and never own stock), A48-4 for costs charged to the owner, all through `ports/unit.ts`. S01 and S02 need nothing of part 48.

## Independent review

S12, Fable at high effort, before the merge: it moves other people's money. It examines the three ways of selling with their entries, the posting extension, the frozen terms, the sweep under two workers, and the pack's rules against their sources.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (new table) and `docs/contracts/permissions.md` 6.1 with `system-importers.allow.json` (`consignments.ts`), wording in design section 6; each with a `- CONTRACT` line and the review of its step.

## Out of scope

The sale, its offer and agreement (part 52); the tax on the margin (TFIN5); a page on which the owner follows the sale (portal, later); storage fees (TRNT5).

## Decisions taken by default

- 45 days, renewed by itself, notice 14 days, reminder 7 days before; settings.
- The owner is paid after the buyer has paid.
- Off in every country without a verified rule, the United States included; `owner_name` off everywhere at first.
- Commission, minimum, fixed amounts and costs include tax; the owner gets the same whichever way the unit is sold.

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
| TBUY4S03 | Table, type, key, settings | build | `4960`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.64, Q49.70 |
| TBUY4S04 | Activate and amend | build | By signed paper; `consignmentOf`, `preview`. `consignments.test.ts` | opus, high | opus, high | Q49.63, Q49.64, Q49.70 |
| TBUY4S05 | Notice, renewal, end | build | Procedures and the part of the sweep; KBUY9. The same suite | opus, high | opus, high | Q49.65 |
| TBUY4S06 | Sold at posting | build | `consignmentPurchase`, the posting extension with TFIN5, credit. `sold.test.ts` | opus, high | opus, high | Q49.66 |
| TBUY4S07 | The signature event | build | `buying.agreement` for terms and amendments, against TSAL4. `agreement.test.ts` | opus, high | opus, high | Q49.64 |
| TBUY4S08 | Settlement in own name | build | Both tax cases. `settlement/own-name.test.ts` | opus, high | opus, high | Q49.62, Q49.67 |
| TBUY4S09 | Settlement in the owner's name, statement | build | With a test pack. `settlement/owner-name.test.ts`, print template | opus, high | opus, high | Q49.67, Q49.68 |
| TBUY4S10 | Isolation, off, measuring | test | Attack cases, assistant rows; KBUY12. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/perf/buying.mjs --tenants 5000` | opus, high | opus, high | Q49.71 |
| TBUY4S11 | Screen: consignments | build | Module objects, block `buying.consignment`; one browser path. Component tests, `pnpm test:a11y` | opus, high | opus, high | Q49.73 |
| TBUY4S12 | Independent review | review | Design 5 for TBUY4; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY4S12` | opus, high | **fable, high** | all |
| TBUY4S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.72 |

Order: S01 to S03 first (independent); S04 after them; S05, S06 and S07 after S04; S08 after S02 and S06; S09 after S08; S10 after S05, S07, S09; S11 after S09; S12, S13.
