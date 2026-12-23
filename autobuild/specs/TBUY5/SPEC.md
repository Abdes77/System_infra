# Spec of track TBUY5: one supplier bill over several units

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D16, D23, D24, 3.5, 4, 5, "Screens", 13.6). A supplier's bill, for ten units or for the transport of ten units, is split over them. The parts always add up to the bill, in both currencies, also after a credit note.
Needs: TBUY1 (package, ports, intake), TIP3 (unit costs), T17I (supplier bills). Migrations 4970 to 4979 are this track's. Step ids `TBUY5S01` and on. Branch `claude/final-build-tbuy5`. Held by the owner's order 61 until the interface of TIP1, TIP2 and TIP3 is in main or in the lane.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only.

## Where the track starts

- T17I: `rt_purchase_invoice` and its lines with `net_amount` (bill currency), `net_base` (base currency), `credited_line_id`; a posted bill cannot change; event `purchasing.invoice.posted { typeId, id, kind, legalEntityId }` for bills and credit notes; `supplier_invoice_number`. In the United States the supplier's tax is part of the line's cost already. Read the merged code first.
- `allocate(parts, target)` of `@erp/purchasing` puts the whole difference on the largest part. It stays for its purpose; it is not fair enough here (1,000.00 over 300 equal units would move cents onto one).
- From TBUY1: `ports/unit.ts` with the cost function of TIP3 and `receiveUnit`; `setPurchaseCost` and `takeBackPurchaseCost`, the only writers of a unit's purchase cost; `buying.sweep`.
- TBUY3 may be built at the same time. It has a job of its own (`buying.settlement.bill`); this track owns `buying.bill`.

## Requirements

- **Q49.81 The split.** `splitAmount(total, weights)`: whole minor units of the exact share, the missing ones to the largest remainders, earlier position first; negative totals alike; no weight above zero is refused. The sum is always the total and no part is off by a whole minor unit or more. Numbers of design 13.6 are tests.
- **Q49.82 The plan.** `bills.allocate` for lines of a draft or posted bill: rule `equal`, `weight`, `amount` or `cost` (by purchase cost), at most 500 units, a cost kind. `amount` must add up to the line (`parts_do_not_add_up` with the difference). An empty plan clears it. `preview` answers the same without writing and always shows what of the bill is not split. A line without shares is allowed: not every bill belongs to units. Refused: the bill of a settlement (`bill_of_settlement`; a bill whose id stands on a settlement, asked under the lock of the bill's row through a function that answers "none" while TBUY3 is not there; the other way round this track answers TBUY3 whether a bill has shares), and with cost kind `purchase` a unit whose purchase cost comes from **another** bill or bill line (`purchase_cost_exists`) or that belongs to somebody else (`on_consignment`). A unit without a row in `buying_purchases` is allowed: the job makes the row (Q49.83).
- **Q49.83 Posted.** `buying.bill` calculates the shares again from the posted lines and writes one cost entry per share, with the supplier's number as reference: cost kind `purchase` through `setPurchaseCost` with source `share` and the **bill line** as `sourceId` (it replaces a cost the case wrote; a unit without a purchase row gets one with the bill as source, the day of the bill and no facts), every other kind through TIP3 with the key `bill:<share id>`. Base currency is split by itself with the same weights. A part of `buying.sweep` finds posted bills whose shares are still `planned`, so a lost event or a time with the key off loses nothing. Run twice or stopped anywhere: the units' costs equal the bill once. When a typed `amount` no longer fits the posted line, nothing is written and the person is told (`buying.bill_needs_review`).
- **Q49.84 Changes and credit notes.** A new split of a posted bill writes the old set back and the new one, in one change per bill; for cost kind `purchase` the same line replaces its own amount (`setPurchaseCost`), and a unit that is no longer in the plan, or is credited in full, loses the cost (`takeBackPurchaseCost`; a row the job had made is withdrawn). A credit note can have a plan of its own (one returned unit gets all of it); without one it is given back by the cumulative rule of design D16; after a full credit every unit is at exactly zero. That a share can move by one minor unit the other way between two part credits is accepted and a test (weights 1, 3, 3). A closed period: the entries carry the day of the change, not of the bill.
- **Q49.85 Units from a bill.** `bills.createUnits` makes up to 100 units from lines through `receiveUnit`, under the lock of each identifier (design D10, in sorted order), with ids fixed before, the supplier's reference, the share of the cost and a row in `buying_purchases` with the purchase facts (seller a business; `normal` when the line has deductible tax, else what the person states), once also after a stop, one `unit.received` per unit; a unit with the same identifier, or one that a case is just taking in, is offered for linking instead. Test: `createUnits` and a case's `takeIn` with one identifier at the same moment make one unit.
- **Q49.86 Isolation and hidden costs.** Attack cases 1 and 14 of design 5: a person needs read of the bill and update of every unit named; without the right to costs there is no share, sum or number of them anywhere.
- **Q49.87 Documents.** Assistant rows, `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` (a bill that needs review), `docs/DECISIONS.md`.
- **Q49.88 Screen.** Block `buying.bill_split` on the page of a supplier bill: units and rule, parts and the rest while typing, change, clear, make units from lines. Without the right to costs the block is absent.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY10 split | 100,000 random splits and series of credits: sum exact, no part off by a whole minor unit or more, full credit gives zero | `pnpm test packages/buying/test/split.test.ts` |
| Bill and units | after every server test: shares + not split = bill, in both currencies; costs in TIP3 = shares; one purchase cost per purchase, also for a unit bought through a case; job stopped after each write and run 20 times at once | `pnpm test packages/server/test/buying/bills.test.ts` |
| 500 units | a bill over 500 units posted and written at most 10 s | the same suite, printed |
| KBUY13 off | tenant: 60 s; all tenants: 10 s; on again, bills posted meanwhile are caught up | `pnpm test packages/server/test/buying/off.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements; a bill without shares costs one queue entry | `pnpm kpi:k3`, `pnpm kpi:k6` |
| KBUY14 screens | 0 findings, right at 390 and 1,280 px, light and dark | `pnpm test:a11y`, component tests |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: `buying.bill_split` is off. Posting a supplier bill works as before.

## Reuse

Supplier bills, TIP3's costs, jobs. From npm nothing: the split is 30 lines on whole numbers. Written new: the split, the shares.

## Assumptions about part 48 used here

A48-1, A48-4 (one function adds cost entries, also negative ones, with a key), A48-49-2, through `ports/unit.ts`. Only S01 needs nothing of part 48.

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
| TBUY5S02 | Table, key | build | `4970`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.82 |
| TBUY5S03 | The plan | build | `preview`, `allocate`, `get`. `bills.test.ts` | opus, high | opus, high | Q49.82 |
| TBUY5S04 | Posted, changed, credited | build | `buying.bill`, its part of the sweep. The same suite | opus, high | opus, high | Q49.83, Q49.84 |
| TBUY5S05 | Units from a bill | build | `createUnits`. `bill-units.test.ts` | opus, high | opus, high | Q49.85 |
| TBUY5S06 | Isolation, off, measuring | test | Attack cases, assistant rows. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3` | opus, high | opus, high | Q49.86 |
| TBUY5S07 | Screen: split of a bill | build | Block `buying.bill_split`; one browser path. Component tests, `pnpm test:a11y` | opus, high | opus, high | Q49.88 |
| TBUY5S08 | Independent review | review | Design 5 for TBUY5; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY5S08` | opus, high | **fable, high** | all |
| TBUY5S09 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.87 |

Order: S01 and S02 first (independent); S03 after both; S04 after S03; S05 after S04; S06; S07 after S05; S08, S09.
