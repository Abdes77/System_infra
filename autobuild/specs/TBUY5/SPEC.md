# Spec of track TBUY5: one supplier bill over several units

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D16, D23, D24, 3.5, 4, 5, "Screens", 13.6). A supplier's bill, for ten units or for the transport of ten units, is split over them. The parts always add up to the bill, in both currencies, also after a credit note.
Needs: TBUY1 (package, ports, intake), T17I (supplier bills), and of part 48 TIP2 (units, holdings, locks), TIP3 (their costs), TIP8 (its type joins the module's layer, and `packSection`, which this track connects for all of part 49) and TIP14 (the panel on the bill). Migrations 4970 to 4979 are this track's. Step ids `TBUY5S01` and on. Branch `claude/final-build-tbuy5`. Held: no track of parts 49 to 57 starts before TIP2 and TIP8 are in main or in the lane as code.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only.

## Where the track starts

- T17I: `rt_purchase_invoice` and its lines with `net_amount` (bill currency), `net_base` (base currency), `credited_line_id`; a posted bill cannot change; event `purchasing.invoice.posted { typeId, id, kind, legalEntityId }` for bills and credit notes; `supplier_invoice_number`. In the United States the supplier's tax is part of the line's cost already. Read the merged code first.
- `allocate(parts, target)` of `@erp/purchasing` puts the whole difference on the largest part. It stays for its purpose; it is not fair enough here (1,000.00 over 300 equal units would move cents onto one).
- From TBUY1: `ports/unit.ts`; `setPurchaseCost` and `takeBackPurchaseCost`, the only way to a unit's purchase cost; `buying.sweep`; the module's layer.
- Part 48: `unitHoldings(ctx, unitIds)` (at most 200 ids); `addUnitCost` with `amount: { amount, currency }`, `date` = the day of the work or delivery, and `holdingId`; `reverseUnitCost(c, { costId, key })` takes back a whole entry, once; `lockIdentifiers`, then `lockUnits`, before the first write of a change on several units.
- TBUY3 may be built at the same time. It has a job of its own (`buying.settlement.bill`); this track owns `buying.bill`.

## Requirements

- **Q49.81 The split.** `splitAmount(total, weights)`: whole minor units of the exact share, the missing ones to the largest remainders, earlier position first; negative totals alike; no weight above zero is refused. The sum is always the total and no part is off by a whole minor unit or more. Numbers of design 13.6 are tests.
- **Q49.82 The plan.** `bills.allocate` for lines of a draft or posted bill: rule `equal`, `weight`, `amount` or `cost` (by purchase cost), at most 500 units, a cost kind. **Every share names a holding:** `preview` proposes the one of the line's day (delivery, else the bill's date); a unit with more than one own or consigned holding needs the person's choice (`holding_needed`); it is stored with the share and shown with its days ("bought 3 March 2027"). `amount` must add up to the line (`parts_do_not_add_up` with the difference). An empty plan clears it. `preview` answers the same without writing and always shows what of the bill is not split. A line without shares is allowed: not every bill belongs to units. Refused: the bill of a settlement (`bill_of_settlement`; a bill whose id stands on a settlement, asked under the lock of the bill's row through a function that answers "none" while TBUY3 is not there; the other way round this track answers TBUY3 whether a bill has shares), and with cost kind `purchase` a holding whose purchase cost comes from **another** bill or bill line (`purchase_cost_exists`) or that belongs to somebody else (`on_consignment`). A unit without a row in `buying_purchases` is allowed: the job makes the row (Q49.83). **A cost that is there already:** beside a share of kind `cover`, `preview` shows every cost of that kind that stands on the holding, with its source, and offers to replace it; the choice is stored with the share (`replaces_cost_id`).
- **Q49.83 Posted.** `buying.bill` calculates the shares again from the posted lines and writes one cost entry per share, with the supplier's number as reference: cost kind `purchase` through `setPurchaseCost` with source `share` and the **bill line** as `sourceId` (it replaces a cost that a case, a person or an import wrote; a holding without a purchase row gets one with the bill as source, the day of the bill and no facts), every other kind through `addUnitCost` with the share's holding, the line's day and the key `bill:<share id>`. Base currency is split by itself with the same weights, and **the cost is written in base currency as the bill was booked** (design D23), so that part 48 does not convert it again. The job locks its purchase rows by id, then all units of the change (`lockUnits`), before the first write (design D24). A share with `replaces_cost_id` takes that cost back in the same change (`reverseUnitCost`; nothing when it is taken back already). Test: a cover of 3,000.00 written at activation, then the insurer's bill of 3,100.00: 3,100.00 stand on the unit, not 6,100.00; and `buying.bill` against `buying.settlement.bill`, 20 at once, without a deadlock. A part of `buying.sweep` finds posted bills whose shares are still `planned`, so a lost event or a time with the key off loses nothing. Run twice or stopped anywhere: the units' costs equal the bill once. Test: a unit sold in March and bought back in May, its transport bill of March posted in June: the cost lands on the first holding, and the totals of the present one do not move. When a typed `amount` no longer fits the posted line, nothing is written and the person is told (`buying.bill_needs_review`).
- **Q49.84 Changes and credit notes.** A new split of a posted bill takes the old set back (`reverseUnitCost` for every entry that still stands) and writes the new one, in one change per bill; **cost never leaves, and never comes onto, a holding with a posted sale without the right to correct a closed outcome**: the named action `purchase_cost` on the unit and a reason, else `outcome_closed`; the answer names the sales whose margin moves, and their outcome is worked out again (the sale's stored margin through part 52's follower `totals`, the unit's through `unitMargin`), so the figures of the month show it; test: 3,000.00 moved from a unit sold last month with a margin of 9,000.00 to another: refused without the action; with it the margin is 12,000.00 on the unit, on the sale and in `figures.sales.summary` of that month, and the audit row has the reason; for cost kind `purchase` the same line replaces its own amount (`setPurchaseCost`), and a unit that is no longer in the plan, or is credited in full, loses the cost (`takeBackPurchaseCost`; a row the job had made is withdrawn). A credit note can have a plan of its own (one returned unit gets all of it); without one it is given back by the cumulative rule of design D16. **A credit goes to the holding of the share it credits**, also when the unit has been sold since. A part credit is a negative entry; the credit that brings a share to zero reverses all its entries instead, so after a full credit every unit is at exactly zero in every currency. That a share can move by one minor unit the other way between two part credits is accepted and a test (weights 1, 3, 3). The new entry carries the line's day like the old one; when it was written stands in the entry itself, and which open day the books use is TFIN12's.
- **Q49.85 Units from a bill.** `bills.createUnits` makes up to 100 units from lines: `receiveUnit` for those that are here, **`orderUnit` for those that are bought and still to come** (the person says which, per line; they are ours, not in stock, and arrive on part 48's intake screen). One call of `lockIdentifiers` with all identifiers, then `lockUnits`, before the first write; ids fixed before, the supplier's reference, the share of the cost on the `holdingId` that is answered, and a row in `buying_purchases` with the purchase facts (seller a business; `normal` when the line has deductible tax, else what the person states), once also after a stop, one `unit.received` per unit when it comes; a unit that already has the identifier is offered for linking instead, also one that a case has ordered. Test: `createUnits` and a case's `takeIn` with one identifier at the same moment make one unit.
- **Q49.86 Isolation and hidden costs.** Attack cases 1 and 14 of design 5: a person needs read of the bill and update of every unit named; without the right to costs there is no share, sum or number of them anywhere.
- **Q49.89 The packs' section is connected.** `ports/pack.ts` of TBUY1 gave the neutral value; now it calls TIP8's `packSection(ctx, 'buying', { classKey })` (without a class: the active pack) and, for the names in the report of refusals, `packSections(ctx, 'buying')`. Test with two packs in one company: a boat gets the boat pack's keys, links and reasons, a car the other's, a class without a pack the neutral value.
- **Q49.87 Documents.** Assistant rows, `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` (a bill that needs review), `docs/DECISIONS.md`.
- **Q49.88 Screen.** `buying.bill_split`, registered as a panel for the place `supplier_bill` (design, "Screens"); T17I has the block `module_panels` on the page of the bill, and nobody edits that page here: units and rule, parts and the rest while typing, change, clear, choose the holding, replace a cost that is there already, make units from lines, here or on their way. Who may not read bill shares has no panel; who may, but sees no costs of units, gets a refusal of the procedure and the panel draws nothing.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY10 split | 100,000 random splits and series of credits: sum exact, no part off by a whole minor unit or more, full credit gives zero | `pnpm test packages/buying/test/split.test.ts` |
| Bill and units | after every server test: shares + not split = bill, in both currencies; costs in TIP3 = shares; one purchase cost per holding, also for a unit bought through a case; job stopped after each write and run 20 times at once | `pnpm test packages/server/test/buying/bills.test.ts` |
| 500 units | a bill over 500 units posted and written at most 10 s | the same suite, printed |
| KBUY13 off | tenant: 60 s; all tenants: 10 s; on again, bills posted meanwhile are caught up | `pnpm test packages/server/test/buying/off.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements; a bill without shares costs one queue entry | `pnpm kpi:k3`, `pnpm kpi:k6` |
| KBUY14 screens | 0 findings, right at 390 and 1,280 px, light and dark | `pnpm test:a11y`, component tests |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: `buying.bill_split` is off. Posting a supplier bill works as before.

## Reuse

Supplier bills, TIP3's costs, jobs. From npm nothing: the split is 30 lines on whole numbers. Written new: the split, the shares.

## What it uses of part 48

`unitHoldings`, `lockIdentifiers`, `lockUnits`, `receiveUnit`, `orderUnit`, `addUnitCost`, `reverseUnitCost`, `canSeeUnitCosts`, `registerRecordPanel`, through `ports/unit.ts`, and `packSection`, `packSections` through `ports/pack.ts` (design section 10); the module's layer. Only S01 needs nothing of part 48.

## Independent review

S08, Fable at high effort, before the merge: system writes that set what a unit cost. It examines the job under a stop and in parallel, the credit rule, and the rights on every unit named.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (new table) and `docs/contracts/permissions.md` 6.1 with `system-importers.allow.json` (`bills.ts`), wording in design section 6; each with a `- CONTRACT` line and the review of its step.

## Out of scope

Reading a bill from a file (T17O); landed costs of ordinary goods (part 17); splitting sale invoices; entries in the ledger (the bill is booked by T17L as always).

## Decisions taken by default

- Only the net amount goes to units; tax that can be deducted is no cost.
- What is not split is shown, not refused.
- The split can be changed after posting; the bill cannot.
- Costs go to the unit in base currency, as the bill was booked.

## Screens

Look: `autobuild/designs/vanyre/`; states, phone and the rule for new blocks: section "Screens" of the design. Words from the catalog and the pack's terms, `start/end`, design tokens, data only through the hooks of `@erp/blocks`. One short browser path per group, the rest as component tests; the time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Split of a supplier bill; units from its lines | `buying.bills.*` | S07 |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBUY5S01 | The split | build | `splitAmount`, `creditShares`; KBUY10. `pnpm test packages/buying` | sonnet, medium | opus, high | Q49.81 |
| TBUY5S02 | Table, type, key | build | `4970`, type and rules in the module's layer; `ports/pack.ts` calls TIP8's `packSection`, with two packs in one company. `ports.test.ts`, `pnpm check`, `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.82, Q49.89 |
| TBUY5S03 | The plan | build | `preview`, `allocate`, `get`. `bills.test.ts` | opus, high | opus, high | Q49.82 |
| TBUY5S04 | Posted, changed, credited | build | `buying.bill`, its part of the sweep. The same suite | opus, high | opus, high | Q49.83, Q49.84 |
| TBUY5S05 | Units from a bill | build | `createUnits`. `bill-units.test.ts` | opus, high | opus, high | Q49.85 |
| TBUY5S06 | Isolation, off, measuring | test | Attack cases, assistant rows. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3` | opus, high | opus, high | Q49.86 |
| TBUY5S07 | Screen: split of a bill | build | Panel `buying.bill_split`; one browser path. Component tests, `pnpm test:a11y` | opus, high | opus, high | Q49.88 |
| TBUY5S08 | Independent review | review | Design 5 for TBUY5; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY5S08` | opus, high | **fable, high** | all |
| TBUY5S09 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.87 |

Order: S01 and S02 first (independent); S03 after both; S04 after S03; S05 after S04; S06; S07 after S05; S08, S09.
