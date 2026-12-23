# Spec of track TFIG2: results per sale and seller, and plan against outcome per unit

Part 57, figures and advice (`docs/design/part-57.md`; read D1 to D4, D11, D12, 4.2, 4.6, 4.7, 5.2). What was sold, by which channel, branch and seller, with margin, extras and conversion; and for one unit what was expected, what it became, and the entry that made the difference.
Inventory rows: sales and seller results (18.06), plan against outcome per deal (18.07).
Needs: TFIG6 (package, sale setting, measures), TIP3 (cost entries of a unit), TSAL2 (offers with margin and extras; it brings TBUY1, the expected figures of a purchase), TS9B (stored totals; S02 changes its file). Migrations: 5720 only if part 49 has no index on `(tenant_id, unit_id)` of `rt_buying_case` (one index, built without locking the table); numbers 5720 to 5729 are this track's.
Step ids `TFIG2S01` and on. Branch `claude/final-build-tfig2`. Feature keys `figures.sales`, `figures.units`, both off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** Like every track of part 57 it is held by the owner's order 61 until the unit record's interface (part 48: TIP1, TIP2 and TIP3) is in `main` or in the lane. Q57.36 to Q57.41 need nothing of part 48.

## Where the track starts

- From TFIG6: `figures.sales_source` with its roles, `defineMeasure`, `defineFigure`, the block `report.figures`, the setting `figures.people`, `@erp/figures` (`shareBps`, `rankBy`), `packages/server/src/figures/ports/`.
- `store.totals` as described there: no joins, two groupings, 1,000 groups, 2 seconds.
- TS9B: stored totals answer inside `store.totals` when they are provably the same. Shapes are collected in `wantedOf` (`packages/server/src/totals/plan-tenant.ts`) from blocks of published pages through `defineTotalsShapes` (`totals/shapes.ts`); planned from 40,000 live records; at most 8 per type, 24 per tenant.
- Named actions on a record type (docs/contracts/permissions.md 3.11): `store.allows(typeId, key)`; an absent key means nobody.
- The one K3 reading: 553 ms for one statement with a count and one sum over 2,000,000 records, live, measured once. No index helps a total. A statement has 2 seconds, which at that speed is reached near 7,000,000 records of a type.
- TIP3, TBUY1 and TSAL2 are read only through ports. Their shapes are those of the design's assumptions; check them in the code when the track starts and change the port, not the figures.

## Reuse

`store.totals`, `records.list`, stored totals of part 32, `outcome` arithmetic in `@erp/figures` (added here). New: the registration of shapes for modules. No npm package is needed.

## Requirements

- **Q57.35 Ports.** `ports/unit.ts`, `ports/unit-costs.ts` (`unitCostEntries(ctx, unitIds)`, at most 200), `ports/purchase-case.ts` (finds the case by `rt_buying_case.unit_id` through the caller's store, then `latestCalculation(ctx, caseId)` of TBUY1, `docs/design/part-49.md` section 10; its money fields carry the tag `buying_margin` and are absent when hidden), `ports/sale.ts` (with `saleIncome(ctx, saleIds)` of TFIN2 when present, `docs/design/part-53.md` 10.3: income from financing. It is a record type of its own that some may not read; the stored margin never contains it, so it stands apart and is never added), `ports/unit-ledger.ts` (`unitLedgerOf(ctx, unitIds)` of TFIN12 when present): an interface each and a stand-in for tests. No other file of the track imports TIP3, TBUY1 or TSAL2.
- **Q57.36 Shapes on demand.** `defineTotalsDemand(key, extract)` in `packages/server/src/totals/demand.ts`; `wantedOf` adds its shapes after those of the pages. The sale source asks for: month of `decidedOn` with state and each of seller, branch, channel, legal entity. A tenant without the key adds none. The plan stays within part 32's limits; what does not fit is dropped, and the answer is the same, only slower.
- **Q57.37 Summary.** `figures.sales.summary` by none, channel, branch, legal entity, category or month: won, lost, conversion, amount, cost, margin, margin share, extras (amount, count, margin), open sales now, and with `compare` the period before or the same period last year. Conversion is won / (won + lost), both decided in the period. The share of a total is margin over amount, never an average of shares. Empty groups are named "none", not dropped. With amounts in several currencies: `currency` converts as Q57.23; without it amounts stand per currency and there is no share.
  Statements, because `store.totals` has two groupings, no filter per measure and 1,000 groups: won by group with the money measures; lost by group; open now by group; with `compare` won and lost of the other period: three or five. Only when a currency other than the asked one appears in the first: one more per month of the period, won in that month by group, each converted at that month's rate. A test counts the statements.
- **Q57.38 It adds up.** The rows of any grouping add up to the total of the same period, and each row's `filter` returns exactly its sales. A sale without a channel stands under "none". Checked for channels with 500 generated cases.
- **Q57.39 Sellers.** `figures.sales.sellers`: per seller the figures of Q57.37. All rows only with the action `people_figures` on the sale type and the setting `figures.people`; the query runs through `f.people` (Q57.33), so an action for one branch gives that branch, on screen and in a file. Otherwise one row, the caller's own, and `rank: null`. Ranked by the chosen measure; equal values share a rank. Everything is converted to one `currency` (default: base currency of the default legal entity) before ranks and shares; a missing rate: a note, and no rank or share for anybody. Read as Q57.37 with the seller as the group; never grouped by seller and month at once, because that is refused from 84 sellers a year. More than 1,000 sellers: `TOO_MANY_RECORDS`, never a rank over a part. Test with 300 sellers, a year and two currencies: 15 statements. Test: Kim, Sam and Ali of design 4.6, in one currency and in two (Ali first with 59,500).
- **Q57.40 Hidden is absent.** With one field of the money family hidden (design D4): no such columns, no sort by them (`measure_hidden`), no rank by them, and nothing from which it can be worked out. The figures are registered with `defineFigure`, so the generic test of Q57.34 proves the same for the PDF, the sheet and the scheduled file; the assistant uses the procedures.
- **Q57.41 Figures about people are switched on knowingly.** With `figures.people` off nobody gets more than the own row, whatever action they hold.
- **Q57.42 Outcome of a unit.** `figures.units.outcome({ unitId })`: per kind expected, actual, difference; price expected and real; margin expected and real; entries of each kind with amount, date, source type and source id. Design's numbers: expected margin 16,000, real 7,800, preparation 5,400 over. Financing income stands on a line of its own, only for those `saleIncome` answers. When the ledger holds something else for the unit (`unitLedgerOf`), a note names the difference.
- **Q57.43 Down to the entry.** For an overrun in preparation the answer names the entry and its source, and `records.get` opens that source (a job line, a bill) when the caller may read it; when not, the entry is there without its source's id.
- **Q57.44 Money in another currency** is shown in the unit's legal entity's currency with the rate the entry was booked at; this track converts nothing again.
- **Q57.45 Too many.** A total stopped by the guard stops the figure at once (no further statement starts) with `TOO_MANY_RECORDS` and the reason `preparing` or `not_available` (design D1). It promises no help from a shorter period. Never an estimate.
- **Q57.46 Screen: results.** The page "Results" of design 4.7 from `report.figures`: by channel, branch, kind and month with the period before; sellers; each number opens its list. With figures of people off the seller sees the own row and one sentence why.
- **Q57.47 Screen: outcome of one unit.** A tab on the unit with `report.figures`, folding out to the entries; absent for those who may not see costs.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFG6 reconciles | 500 of 500 generated cases | `pnpm test packages/server/test/figures/reconcile.test.ts` |
| KFG7 speed with 2,000,000 sales | S03 measures the summary by channel over a year on the K3 data, live and from stored totals, in three cases: one currency (3 statements), with the period before (5), with a second currency (15). The targets are then written here as twice each live reading, the first at most 3,000 ms p95 | `pnpm kpi:k3` with this track's entry |
| Hidden margin | 0 of at least 80 generated answers hold a trace of it | `pnpm test packages/server/test/figures/hidden.test.ts` |
| Part 57 end to end | a branch manager gets from a missed target to its sales; group management compares two branches; the manager cannot read the other branch | `pnpm test packages/server/test/figures/part-57.test.ts` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until a key is on; then the page "Results" and a tab on the unit.

## Independent review

Step S10, on Fable at high effort, before the merge: margins and figures about people (section 13, point 1). Design 5.1 case 8, the rows "seller figures" and "unit outcome" of 5.2, and whether a rank, an order of rows or a refusal reveals another person's figure.

## Frozen clauses changed

None. The clause of TFIG6 covers it.

## Out of scope

Commission and pay; forecasts; the buying calculation; making the margin fields (TIP3, TSAL2); figures per customer.

## Decisions taken by default

- Everybody sees their own row; others need the action and the setting (open question C57-2).
- "Lost" counts in the period in which it was lost.
- Open sales are a count of now, not of the period's end; history is not kept for it.

## Screens

Built here, after the API, from the table of design 4.7 (states empty, loading, no right, error, locked; phone). Look: `autobuild/designs/vanyre/`. Existing blocks and tokens first; words from the catalogs and the pack; `start` and `end`; data only through the hooks of `@erp/blocks`; a hidden field or a refused figure leaves no trace. One short browser path in one spec file, the states as component tests, and `pnpm test:a11y`; the suite's limit is not raised.

| Screen | Built of | Procedures | Requirement | Step |
| --- | --- | --- | --- | --- |
| Results | `report.params`, `report.figures` (board 26); `templates/modules/figures/objects/results.json` and a builder's starter | `figures.read`, `records.list` | Q57.46 | S09 |
| Outcome of one unit | tab of the unit's detail page (board 24) with `report.figures`; `templates/modules/figures/objects/unit_outcome.json` | `figures.read` | Q57.47 | S09 |

Browser path: `e2e/figures-results.spec.ts`: a manager opens Results, changes the period, opens the sales of one channel; a seller sees one row.

## For the planner of the track

Not settled by the design; look at the code first and write the answer into the plan.

- The one known reading is 553 ms for one statement over everything. Whether a statement for one month reads only that month (an index on the sale's date field) decides what a second currency costs; measure it in S03, and say in the report when a year in two currencies is slower than 6 seconds.
- With TS9B: which of the statements are answered from stored totals.

## Assumptions about part 48 used here

- A48-1, A48-2, through `ports/unit.ts`; A48-4 through `ports/unit-costs.ts`.
- A48-57-2 and A48-57-3 (design): stored `cost_total`, `cost_expected`, `cost_over`; entries with source type and id. Without expected entries, expected figures come from `ports/purchase-case.ts` alone.
- A company without units uses Q57.36 to Q57.41 and Q57.45; its own sale type is set in TFIG6. The key `figures.units` stays off for it.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG2S01 | Ports and stand-ins | build | Five ports with invented data for a boat dealer and a consulting firm. `ports.test.ts` | sonnet, medium | opus, high | Q57.35 |
| TFIG2S02 | Shapes on demand | build | Registry, `wantedOf`, a test that pages come first. `pnpm test packages/server/test/totals` | opus, high | opus, high | Q57.36 |
| TFIG2S03 | Summary | build | Procedure, comparison, filters, the first KFG7 reading. `sales.test.ts`, `pnpm kpi:k3` | opus, high | opus, high | Q57.37, Q57.38, Q57.45 |
| TFIG2S04 | Sellers | build | Procedure, action, setting, currencies, rank. `sellers.test.ts` | opus, high | opus, high | Q57.39, Q57.41 |
| TFIG2S05 | Outcome, pure | build | `outcome` in `@erp/figures` with the worked numbers. `pnpm test packages/figures` | sonnet, medium | opus, high | Q57.42 |
| TFIG2S06 | Outcome of a unit | build | Procedure, sources, currency. `outcome.test.ts` | opus, high | opus, high | Q57.42 to Q57.44 |
| TFIG2S07 | The real neighbours | build | Ports joined to TIP3, TBUY1, TSAL2, and TFIN2 and TFIN12 when present; the same tests against them. `pnpm test packages/server/test/figures` | opus, high | opus, high | Q57.35 |
| TFIG2S08 | Hidden, reconciled, fast, end to end | test | Matrix, `hidden.test.ts`, KFG6, KFG7, `part-57.test.ts`. `pnpm kpi:k2 --gate`, `pnpm kpi:k3` | opus, high | opus, high | Q57.38, Q57.40, Q57.45 |
| TFIG2S09 | Screens: results, outcome of one unit | build | Two template pages, starter, component tests of the states. `pnpm test packages/blocks packages/builder`, `pnpm test:e2e e2e/figures-results.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q57.46, Q57.47 |
| TFIG2S10 | Independent review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG2S10` | opus, high | **fable, high** | all |
| TFIG2S11 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md` | sonnet, medium | sonnet, medium | all |

Order: S01, S02 and S05 are independent; S03 after S02; S04 after S03; S06 after S01 and S05; S07 after S06; S08 after S04 and S07; S09 after S04 and S06; S10, S11.
