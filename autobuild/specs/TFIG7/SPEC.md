# Spec of track TFIG7: stock age, tied-up money and the calculators

Part 57, figures and advice (`docs/design/part-57.md`; read D1, D3, D12, 4.1, 4.2, 4.6, 4.7, 5.2). How old the stock is, what it ties up and costs a day, which kinds stand still, and what faster turnover or more billed hours would bring.
Inventory rows: stock age and tied-up money (18.08), return calculator (18.11).
Needs: TFIG6 (package, ports), TIP3 (cost total and days held on the unit). Wanted, not needed: TUI08 (the settings form of every module, step 9), where limits and rates are edited; until then `settings.module.*` and the assistant. Migrations: none planned; numbers 5730 to 5739 are this track's. Step ids `TFIG7S01` and on. Branch `claude/final-build-tfig7`. Feature keys `figures.stock`, `figures.calculators`, both off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** Like every track of part 57 it is held by the owner's order 61 until the unit record's interface (part 48: TIP1, TIP2 and TIP3) is in `main` or in the lane. S01 and S02 need nothing of part 48.

## Where the track starts

- From TFIG6: `@erp/figures`, module settings of the module `figures`, `ports/pack.ts`, `defineFigure`, the block `report.figures`. From TFIG2 if merged: `ports/unit.ts`, `ports/unit-costs.ts`, `defineTotalsDemand`; else this track writes the two ports as the design describes and TFIG2 takes them over.
- `store.totals` groups by a date field per day, at most 1,000 groups. `store.list` pages by an indexed field.
- Local days of a legal entity: `localDay` of `@erp/money`.
- The financing calculator (TFIN1) is a separate pure package; nothing of it is repeated here.
- `demandOf(ctx, filter, period)` of TBUY2 (`docs/design/part-49.md`, section 10): stock, sold and days of supply of one profile. Wanted, not needed.

## Reuse

The record store for all numbers; `records.list` for the lists. New: pure functions in `@erp/figures`. No npm package is needed.

## Requirements

- **Q57.50 Own stock only.** A unit counts when `holding` is `own`, it has `acquired_on` and no `disposed_on`. Units of customers, on consignment or stored never count (a test holds one of each).
- **Q57.51 Age and value.** `figures.stock.summary`: number, number per life-cycle state of the unit (what is available, reserved, being prepared: 18.08), sum of the asked prices, value (`cost_total`), average age in days (today in the entity's zone less `acquired_on`), and buckets. Totals by day of `acquired_on` are read in windows of 500 days, so that no group is cut off. Design's seven units: 1,010,000, 98.6 days.
- **Q57.52 Limits are settings.** `figures.age_limits` (days, rising, 1 to 6 of them; default 30, 60, 90) and `figures.age_limits_by_class` (at most 20 classes). With the defaults the seven units give 2, 1, 0, 4. After changing the last limit to 150 the next call gives 2, 1, 3, 1, the list of `figures.stock.units` for each bucket has exactly those units, and TFIG4's rule reads the same setting.
- **Q57.53 Holding cost.** `figures.capital_rate` (basis points a year; no default) and `figures.day_cost` (money per unit and day; no default). Per day for the stock: 193.70 and 280.00. Per unit, each cost entry from its own date: 2,172.49 and 2,920.00. Without the rate the capital part is absent with the note `rate_unset`, never 0.
- **Q57.54 Turnover.** Counts at thirteen month ends come from two totals, by month of `acquired_on` and by month of `disposed_on`, and a running sum; sold in twelve months; times a year and days. Design's numbers: 58.46, 4.11, 88.9. A company younger than twelve months gets the months it has, and the answer says how many.
- **Q57.55 Standing still.** `figures.stock.slow`: per value of the pack's `stockGroupField` (default: class) stock, sold in the last `days`, average `days_held` of those sold, days of supply (stock over sold per day; two in stock and nine sold in 90 days is 20 days; none sold: null, listed first). When `ports/market.ts` has `demandOf`, the days of supply of the shown kinds come from there, so that this list, the advice and the buyer's view show one number.
- **Q57.56 Rights.** With cost hidden: value, holding cost and the calculators' prefilled values are absent, and asked prices when their own field is hidden; number, age and buckets stay. A reader of one branch sees that branch.
- **Q57.57 Turnover calculator.** `turnoverGain` and `figures.calculators.turnover`: inputs sales a year, units in stock, average value, margin per sale, target days, rate, cost per day, cost of the change. Results with every step: 91.25 days, 39.45 units, 3,082,191.78 freed, 515,753.42 a year, payback 4.65 months; and apart from it 125 more sales, 1,500,000. The two are labelled as alternatives; no field adds them.
- **Q57.58 Work calculator.** `workGain` and `figures.calculators.work`: people, hours, billed share now and wanted, price per hour, parts per hour and their margin share. 80 hours, 95,000 a month, 1,140,000 a year. Works for a company without units.
- **Q57.59 Nothing is changed.** The calculators write nothing; posted entries and units are the same before and after (hash test). `fromStock: true` fills the inputs from Q57.51 and Q57.54 with the caller's rights. Invalid inputs (a target of 0 days, negative stock) are refused with the field's name.
- **Q57.60 Screen: stock.** The page "Stock" of design 4.7 from `report.figures`: number by state, value, asked prices, age by bucket, cost a day, turnover, kinds that stand still. A bucket opens its units. Without a rate it says so and links to the setting; the limits and rates are edited on the settings form of every module (TUI08).
- **Q57.61 Screen: the calculators.** Block `figures.calculator` (`turnover`, `work`): inputs, every step, results; "fill from our stock"; the two gains of Q57.57 side by side with the word "or". Nothing is saved.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFG5 worked numbers of stock and calculators | all, to the minor unit | `pnpm test packages/figures` |
| Threshold in force | the first call after the change | `pnpm test packages/server/test/figures/stock.test.ts` |
| `figures.stock.summary` with 100,000 units, of which 20,000 in stock | p95 at most 500 ms | the same test, printed |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until a key is on; then the pages "Stock" and "Calculators".

## Independent review

Step S10 on Opus at high effort: no access rule changes; it checks the rows "stock" of design 5.2 and the arithmetic against 4.6.

## Frozen clauses changed

None.

## Out of scope

Market value (TBUY2); advice (TFIG4); loans on single units (part 49); changing a price.

## Decisions taken by default

- No rate and no cost per day are assumed; a wrong default would look like a fact.
- Value is the booked cost of the unit now, without a write-down.
- The year has 365 days.

## Screens

Built here, after the API, from the table of design 4.7 (states empty, loading, no right, error, locked; phone). Look: `autobuild/designs/vanyre/`. Existing blocks and tokens first; words from the catalogs and the pack; `start` and `end`; data only through the hooks of `@erp/blocks`; a hidden field or a refused figure leaves no trace. One short browser path in one spec file, the states as component tests, and `pnpm test:a11y`; the suite's limit is not raised.

| Screen | Built of | Procedures | Requirement | Step |
| --- | --- | --- | --- | --- |
| Stock | `report.params`, `report.figures`, list (boards 26, 13); `templates/modules/figures/objects/stock.json` and a builder's starter | `figures.read` | Q57.60 | S08 |
| Calculators | new block `figures.calculator` (board 26): no record is behind it, so no block fits | `figures.calculators.turnover`, `.work` | Q57.61 | S09 |

Browser path: `e2e/figures-stock.spec.ts`: open Stock, open the oldest bucket, change the calculator's target days and read the gain.

## Assumptions about part 48 used here

- A48-1, A48-2, A48-3 through `ports/unit.ts`; A48-4 through `ports/unit-costs.ts`; A48-5 for limits and the group field.
- A48-57-1: `holding`, `acquired_on`, `disposed_on`, class, branch and legal entity are indexed, groupable fields. A48-57-2: `cost_total` and `days_held` are stored. If not, S04 cannot answer for large stock and the track says so to the keeper of part 48 before it goes on.
- S01 and S02 need nothing of part 48.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG7S01 | Calculators, pure | build | `turnoverGain`, `workGain`, `holdingCost`, `ageBuckets`, `averageStock` with the worked numbers. `pnpm test packages/figures` | sonnet, medium | opus, high | Q57.53, Q57.57, Q57.58 |
| TFIG7S02 | Calculator procedures | build | Two procedures, refusals, the key. `calculators.test.ts` | sonnet, medium | opus, high | Q57.57 to Q57.59 |
| TFIG7S03 | Ports and settings | build | `ports/unit.ts`, `ports/unit-costs.ts` with stand-ins, five settings. `pnpm settings:docs`, `ports.test.ts` | opus, high | opus, high | Q57.50, Q57.52, Q57.53 |
| TFIG7S04 | Stock summary | build | Windows, buckets, cost a day. `stock.test.ts` | opus, high | opus, high | Q57.50 to Q57.53 |
| TFIG7S05 | Lists behind the buckets | build | `figures.stock.units`; list equals bucket for generated stock. `stock.test.ts` | sonnet, medium | opus, high | Q57.52 |
| TFIG7S06 | Turnover and slow kinds | build | Month ends, `slow`, `fromStock`. `turnover.test.ts` | opus, high | opus, high | Q57.54, Q57.55, Q57.59 |
| TFIG7S07 | Real unit, matrix, speed | test | Ports joined to TIP2 and TIP3; matrix; 100,000 units; shapes on demand when TFIG2 is merged; `demandOf` when TBUY2 is. `pnpm kpi:k2 --gate` | opus, high | opus, high | Q57.56 |
| TFIG7S08 | Screen: stock | build | Template page, starter, component tests. `pnpm test packages/blocks packages/builder`, `pnpm test:e2e e2e/figures-stock.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q57.60 |
| TFIG7S09 | Screen: calculators | build | Block `figures.calculator`. `pnpm test packages/blocks/test/figures-calculator`, `pnpm test:a11y` | opus, high | opus, high | Q57.61 |
| TFIG7S10 | Review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG7S10` | opus, high | opus, high | all |
| TFIG7S11 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md` | sonnet, medium | sonnet, medium | all |

Order: S01, then S02; S03 is independent; S04 after S01 and S03; S05 and S06 after S04; S07; S08 after S06; S09 after S02; S10, S11.
