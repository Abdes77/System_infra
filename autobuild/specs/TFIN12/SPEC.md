# Spec of track TFIN12: the cost of a sold unit in the ledger

Part 53 (`docs/design/part-53.md`; read D27, D32, D33, section 3 (TFIN12), 3.1, 4.12 and 5). The cost of a unit stands on a stock account of its own while the company owns it and becomes cost of goods sold when the sale is posted, for units with normal tax and with tax on the margin alike, and comes back with the credit note. After that, a unit's margin and the accounts agree. Needs: TIP2, TIP3, TIP8, TIP9 (holdings, a unit's costs and margin, the page, `inStock` and `totalsOf`), T17L (how a supplier bill line was booked), T18A (automatic posting), TFIN5 (which unit and holding stand on an invoice line, and whether the line sells it; brings TFIN13 and TBUY6). Migrations 5395 to 5399. Feature key `ledger.unit_cost`. Branch `claude/final-build-tfin12`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- No track books this today: supplier bills of units go to the purchase accounts (T17L), sales to income (T18A), and nothing connects them. T16L books moves of **stock products** at a moving average; a unit has no stock move and its own cost, so it cannot do it.
- `defineLedgerSource({ key, topics, idOf, load, build })` and `packages/server/src/ledger/sources/index.ts` (T18A); one posting per source and id; the roles `inventory`, `cogs`, `stock_adjustment`, `purchases_goods`, `purchases_services`; a posting without an account waits on "Unposted documents" and is repeated.
- `tenant.invoice_line_units` (TFIN5): the unit of an invoice line, its `role` (`sale`, `other`) and the holding it sells, for either kind of tax. `tenant.invoice_credit_lines` (TFIN13): which line a credit line credits.
- T16L books stock products on the role `inventory` and proves its balance: this track never touches that role.
- `unit_stock_state` (by holding, design D32), `unit_stock_costs` and `unit_stock_moves` are new.
- Part 48: `unitCostEntries` gives each cost with its `holdingId`, `legalEntityId`, `source` and `reverses`; `unit.cost.added { unitId, costId }` reaches our outbox handler; the job reads with `unitsJobCtx`.
- TBUY5 (part 49) writes shares of a split bill to units as cost entries of TIP3, net of deductible tax.

## Reuse

T18A's posting with its queue, sweep and list of unposted documents; `mergeLines`, `checkEntry` of `@erp/ledger`. No package fits.

## Requirements

- **Q53.200 The rule.** Every cost has one place where it ought to stand (`bill`, `stock`, `sold`, `adjusted`), worked out from the facts as they are now; the job moves it there from where it stands (design 4.12). Pure `unitCostPlace(facts)` and `unitStockEntry` in `packages/ledger/src/rules/unit-stock.ts`: always balanced; a negative cost swaps the sides. No line carries a tax code (T17L would count it as a second purchase base; a test).
- **Q53.201 Which costs count.** A real cost entry whose source is a posted supplier bill with an entry in the journal, of the legal entity of its holding, not before the start day or in the opening. Until the bill's entry exists it waits. Amount and account come from **the bill's own journal entry** and stay on the row of `unit_stock_costs`. An expected cost, a cost without a bill, and one that another company of ours bore (`other_entity`) move nothing. The cost of a unit on its way counts like any other. A bill line a person booked on the account of `unit_inventory`: stands in `stock`, no entry.
- **Q53.202 Sold.** A posted invoice line that **sells** the unit (`role 'sale'`) moves every cost of the holding stored with the line to `unit_cogs`; a repair, a fee or a loan difference billed for the unit (`other`) moves nothing (a test with a purchase whose loan difference is billed on the same day). It is dated the invoice's day, for either kind of tax. Example: 84,000.00 (design 4.12); the income of 96,000.00 less 84,000.00 is the unit's margin after tax, 12,000.00.
- **Q53.203 Late, released, consigned.** A cost of a sold holding goes to cost of goods sold directly, one of a released holding to `stock_adjustment`, whichever event the job sees first; a cost new to the job walks the whole way with the days of its facts, so the end of a month is right. **A consigned unit** never stands in stock: its costs move at its sale from the bill's account, and a full credit gives each back to it; a second sale books them again.
- **Q53.204 Credit and buying again.** A full credit of the line, seen through its linked credit lines, brings the costs of an own unit back into stock, late ones included; a price reduction moves nothing. The unit can then be sold again. A unit bought again has a new holding and a new row: a bill for the first time, booked after the second purchase, is `late` for the first; stock value and margin of the second do not move (a test, with the bill dated before and after the second purchase).
- **Q53.205 Once.** `unit_stock_costs` holds place and number of the last move, `unit_stock_moves` is unique per cost and number; the rows of all holdings concerned are locked in the order of their ids; kills, repeated and swapped events change nothing.
- **Q53.221 Taking back.** An entry that was taken back goes from wherever it stands to the account of its bill, and nothing moves when it stands there already. So a purchase cost that part 49 replaces ends right before and after the sale. Tests, **in every order of the events**: (1) a consignment, bill of 135,500.00 posted, credited in full after the settlement, the cost taken back and written on the new own holding: purchases 0, cost of goods sold 0, stock 135,500.00; (2) bought in December for 80,000.00 with a cost from the case, start on 1 January, the bill in January replaces it, and a posted December repair of 4,000.00, in the opening, is credited in full in January: stock 80,000.00, purchases 0.
- **Q53.222 A unit that goes into another one.** Two entries of kind `goods` with one source, minus on one holding and plus on another (part 55, TRNT5), make the first holding `carried_to` the second: all its costs, later bills too, stand where those of the second stand. One legal entity only (`other_entity`). Both entries taken back: it ends. A carried holding is not listed as "to be taken out of stock". Test, in every order: a unit of 10,000.00 sold for 12,000.00 net with a set of 400.00, a bill of 50.00 for the set a week later: cost of goods sold 10,450.00, stock 0, 1,550.00 left in ledger and margin; the sale credited in full: 10,450.00 in stock, all of it on the unit.
- **Q53.206 Start and leaving.** `unitStock.start` with a day, the opening and the account it stands on. The opening is a list of cost entries: proposed are those before the day on open own holdings whose bill is posted; a cost without a bill is in only when the admin ticks it. One entry moves the sum to `unit_inventory`; without an account the sum must equal the balance there. Both roles must be mapped (`role_missing`), and the admin confirms the people who read journal lines or entries but no unit costs (`roles_see_cost`); `unitStock.release` for scrapped or taken into own use, and for an own unit that was archived and still holds a cost: the page lists it.
- **Q53.207 Beside T16L, never on it.** Roles `unit_inventory` and `unit_cogs`, optional in the pack format; Sweden gets a sub-account of each group (1461 and 4961 are the proposal), added to charts applied before. A line whose product is a stock product is left to stock (`booked_by_stock`). A test company with parts on stock and units: both proofs hold.
- **Q53.208 They agree.** `unitStock.compare` and `unitLedgerOf(ctx, unitIds)` (at most 200): for each holding the margin (`unitMargin` for the newest, the posted net less `totalsOf` for earlier ones), the ledger's income less cost, and the named differences of design 4.12, which add up exactly. A carried holding is counted with the one that carries it. A sale in the owner's name is `sold_for_owner`: not compared, in no sum. `sale_price_differs` is read from TFIN5's `soldLineLeft` (its Q53.99): the line names the price as it stands, what the invoice still bills and `units.salePrice.set`; test: 5,000.00 credited on an invoice without a sale of part 52: the margin beside the ledger is 12,000.00 on both sides, the difference is named with 100,000.00 and 95,000.00 and enters no sum twice. What the reader may not see is "not known": no difference, in no sum, never zero. Needs `canSeeUnitCosts`; the entries themselves name the unit only by its number, not the margin. Stop for all: `unit_stock`.
- **Q53.209 Screens.** Start: day, account, the costs of the opening per unit with their sum, those without a bill apart and not ticked. Units in the books: margin beside ledger, one line per time the unit was ours, each difference by name, units in stock and on their way with their own sums, take a unit out of stock with a reason. Only with the right to costs. The page is `sale_money_units` of the module `sale_money`, under `when` for the module `unit`.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). `unitStock.follow` waits and catches up, in the order of the facts, when the account is open. Test: the account goes `restricted`, then `shut`, then open again; costs and a sale posted just before `restricted`: nothing is booked meanwhile, afterwards the end is the same as without the stage.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN11 1,000 random lives of units: order, arrival, costs in any order, a purchase cost replaced, sale, late cost, part and full credit, bought back and sold again, passed to another own company, sold on consignment, a set gone into a unit, events late, swapped and doubled, kills | the same end for every order of the events; `unit_inventory` = sum of `held`, also with T16L on; ledger result = margin less named differences; 0 without a name | `pnpm test packages/server/test/ledger/sources/unit-stock.test.ts` |
| KFN9 the twenty deals of TFIN5 with their costs | result per unit equal to the cent | the same |
| Posting an invoice without a unit | no work after one indexed read | the same |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until an admin starts it for a legal entity. Then the result of a month holds the cost of what was sold in it, not of what was bought.

## Independent review

S07, on Opus at high effort: entries only, no money moves. It computes ten units by hand from bill to result.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: adds `packages/server/src/ledger/sources/unit-stock.ts`. `packages/blocks/src/contract.ts`: the optional member `unitStock`, with a `- CONTRACT` line.

## Out of scope

Own work in the stock value; writing old stock down to a lower market value (a person's entry); units used by the company itself as fixed assets beyond leaving the stock; stock products (T16L).

## Decisions taken by default

- It is a track of its own: companies without the margin scheme need this too.
- Costs move when they are known, so stock is right on every day, not only at the end of a month.
- Costs without a supplier bill are named as a difference, never booked by guess (accountant line in design section 8).

## What this track uses of part 48

`unitHoldings` and `unitsJobCtx` (TIP2); `unitCostEntries`, `unitSales`, `unitMargin`, `canSeeUnitCosts` and the event `unit.cost.added` (TIP3); `inStock` and `totalsOf` of `@erp/units` (TIP9); the module `sale_money`, one page (TIP8). Port `ports/unit.ts`. S01 uses nothing of it. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Units in the books; start; take out of stock | `unitStock.*` | S06 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03; S04; S05; S06; S07; S08.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN12S01 | The rule | build | `unitCostPlace` with a slow reference, `unitStockEntry`. `pnpm test packages/ledger` | sonnet, medium | opus, high | Q53.200 |
| TFIN12S02 | Tables and keys | build | 5395 to 5397, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.205 |
| TFIN12S03a | Following costs and sales | build | The job `unitStock.follow`: every cost to its place, sold, once, any order, kills; the account rule. `unit-stock.test.ts` | opus, high | opus, high | Q53.201, Q53.202, Q53.205 |
| TFIN12S03b | Late, released, credited | build | Late costs, released and consigned holdings, credit and buying again; the account read from the bill's entry. The same suite | opus, high | opus, high | Q53.203, Q53.204, Q53.207 |
| TFIN12S03c | Taking back, a unit in another | build | Taking back, a unit carried by another. The same suite | opus, high | opus, high | Q53.221, Q53.222 |
| TFIN12S04 | The ledger source, start, release | build | The source `unit_stock`, the two roles in the pack and in applied charts, `unitStock.start` with the opening per cost, `.release`. The same suite | opus, high | opus, high | Q53.202, Q53.206, Q53.207, Q53.221 |
| TFIN12S05 | Agreement | build | `unitStock.compare`, `unitLedgerOf`, KFN9, KFN11. The same suite | opus, high | opus, high | Q53.208 |
| TFIN12S06 | Screen: units in the books | build | Block `unit_stock.compare` with the start, page in the module. One path in `e2e/unit-stock.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.209, Q53.206, Q53.208 |
| TFIN12S07 | Independent review | review | Ten units by hand; costs seen without the right. `node tools/checks/findings.mjs --closed TFIN12S07` | opus, high | opus, high | all |
| TFIN12S08 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md`, `docs/RUNBOOK.md` (a unit's cost is not booked), the accountant line | sonnet, medium | sonnet, medium | all |
