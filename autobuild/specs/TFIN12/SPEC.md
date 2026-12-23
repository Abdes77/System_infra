# Spec of track TFIN12: the cost of a sold unit in the ledger

Part 53 (`docs/design/part-53.md`; read D27, section 3 (TFIN12), 4.12 and 5). The cost of a unit stands on a stock account of its own while the company owns it and becomes cost of goods sold when the sale is posted, for units with normal tax and with tax on the margin alike, and comes back with the credit note. After that, a unit's margin and the accounts agree. Needs: TIP3 (a unit's costs), T17L (how a supplier bill line was booked), T18A (automatic posting), TFIN5 (which unit stands on an invoice line, and whether the line sells it; brings TFIN13 and TBUY6). Migrations 5395 to 5399. Feature key `ledger.unit_cost`. Branch `claude/final-build-tfin12`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- No track books this today: supplier bills of units go to the purchase accounts (T17L), sales to income (T18A), and nothing connects them. T16L books moves of **stock products** at a moving average; a unit has no stock move and its own cost, so it cannot do it.
- `defineLedgerSource({ key, topics, idOf, load, build })` and `packages/server/src/ledger/sources/index.ts` (T18A); one posting per source and id; the roles `inventory`, `cogs`, `stock_adjustment`, `purchases_goods`, `purchases_services`; a posting without an account waits on "Unposted documents" and is repeated.
- `tenant.invoice_line_units` (TFIN5): the unit of an invoice line and its `role` (`sale`, `other`), for either kind of tax. `tenant.invoice_credit_lines` (TFIN13): which line a credit line credits.
- T16L books stock products on the role `inventory` and proves its balance: this track never touches that role.
- `unit_stock_state` and `unit_stock_moves` are new.
- TBUY5 (part 49) writes shares of a split bill to units as cost entries of TIP3, net of deductible tax.

## Reuse

T18A's posting with its queue, sweep and list of unposted documents; `mergeLines`, `checkEntry` of `@erp/ledger`. No package fits.

## Requirements

- **Q53.200 The rule.** Pure `unitStockEntry` in `packages/ledger/src/rules/unit-stock.ts`: the table of design 4.12, always balanced; a negative cost entry swaps the sides. No line carries a tax code (T17L would count it as a second purchase base; a test).
- **Q53.201 Costs in.** A real cost entry of an own unit whose source is a posted supplier bill moves the net amount from the account the bill line was booked on, **read from the bill's own journal entry**, to `unit_inventory`; until that entry exists the move waits. An expected cost, a cost without a bill, and a unit that is not ours move nothing. A bill line a person booked on the account of `unit_inventory`: noted, no entry.
- **Q53.202 Sold.** A posted invoice line that **sells** the unit (`role 'sale'`) moves all that is held to `unit_cogs`; a repair, a fee or a loan difference billed for the unit (`other`) moves nothing (a test with a purchase whose loan difference is billed on the same day). It is dated the invoice's day, for either kind of tax. Example: 84,000.00 (design 4.12); the income of 96,000.00 less 84,000.00 is the unit's margin after tax, 12,000.00.
- **Q53.203 Late costs** go to cost of goods sold directly, also when the sale's event is worked on before the purchase's. After `released` a late cost goes to `stock_adjustment`, where the unit went.
- **Q53.204 Credit.** A full credit of the line, seen through its linked credit lines, brings back everything that was booked out for it, late costs included; a price reduction moves nothing. The unit can then be sold again. A unit bought again after its sale starts a new round; a cost from before that day belongs to the old one.
- **Q53.205 Once.** Unique keys on the cost entry and the invoice line; one lock per unit; kills and repeated events change nothing.
- **Q53.206 Start and leaving.** `unitStock.start` with a day, the opening amounts and the account they stand on: one entry moves the sum to `unit_inventory`; without an account the sum must equal the balance there. Both roles must be mapped (`role_missing`), and the admin confirms the roles that read journal lines or entries but no costs (`roles_see_cost`); `unitStock.release` for scrapped or taken into own use.
- **Q53.207 Beside T16L, never on it.** Roles `unit_inventory` and `unit_cogs`, optional in the pack format; Sweden gets a sub-account of each group (1461 and 4961 are the proposal), added to charts applied before. A line whose product is a stock product is left to stock (`booked_by_stock`). A test company with parts on stock and units: both proofs hold.
- **Q53.208 They agree.** `unitStock.compare` and `unitLedgerOf(ctx, unitIds)` (at most 200): for each unit the margin of TIP3, the ledger's income less cost, and named differences that add up exactly, among them `purchase_price_differs` when TIP3's purchase cost is not the price in the purchase facts. Needs the right to see costs; the entries themselves name the unit only by its number, not the margin. Stop for all: `unit_stock`.
- **Q53.209 Screens.** Start: day, account, opening amounts per unit with their sum. Units in the books: margin beside ledger, each difference by name, take a unit out of stock with a reason. Only with the right to costs.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN11 1,000 random lives of units: costs in any order, sale, late cost, part and full credit, second sale, kills | `unit_inventory` = sum of `held`, also with T16L on; ledger result = margin less named differences; 0 without a name | `pnpm test packages/server/test/ledger/sources/unit-stock.test.ts` |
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

## Assumptions about part 48 used here

A48-1, A48-3 (own or not), A48-4 (cost entries with their source), A48-53-3 (the event and the bill line). Port `ports/unit.ts`. **S01 needs nothing of part 48.**

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Words from the catalog and the pack's terms, `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Units in the books; start; take out of stock | `unitStock.*` | S06 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03; S04; S05; S06; S07; S08.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN12S01 | The rule | build | `unitStockEntry`. `pnpm test packages/ledger` | sonnet, medium | opus, high | Q53.200 |
| TFIN12S02 | Tables and keys | build | 5395, 5396, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.205 |
| TFIN12S03 | Following costs and sales | build | The job `unitStock.follow`, all kinds of moves, any order, kills; the account read from the bill's entry. `unit-stock.test.ts` | opus, high | opus, high | Q53.201 to Q53.205, Q53.207 |
| TFIN12S04 | The ledger source, start, release | build | The source `unit_stock`, the two roles in the pack and in applied charts, `unitStock.start`, `.release`. The same suite | opus, high | opus, high | Q53.202, Q53.206, Q53.207 |
| TFIN12S05 | Agreement | build | `unitStock.compare`, `unitLedgerOf`, KFN9, KFN11. The same suite | opus, high | opus, high | Q53.208 |
| TFIN12S06 | Screen: units in the books | build | Block `unit_stock.compare` with the start. One path in `e2e/unit-stock.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.209, Q53.206, Q53.208 |
| TFIN12S07 | Independent review | review | Ten units by hand; costs seen without the right. `node tools/checks/findings.mjs --closed TFIN12S07` | opus, high | opus, high | all |
| TFIN12S08 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md`, `docs/RUNBOOK.md` (a unit's cost is not booked), the accountant line | sonnet, medium | sonnet, medium | all |
