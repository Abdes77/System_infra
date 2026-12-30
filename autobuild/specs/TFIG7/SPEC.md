# Spec of track TFIG7: stock age, tied-up money and the calculators

Part 57, figures and advice (`docs/design/part-57.md`; read D1, D3, D12, 4.1, 4.2, 4.6, 4.7, 5.2). How old the stock is, what it ties up and costs a day, which kinds stand still, and what faster turnover or more billed hours would bring.
Inventory rows: stock age and tied-up money (18.08), return calculator (18.11).
Needs: TFIG6 (package, ports, module), TIP2 (the unit and its holdings), TIP3 (its costs). Wanted, not needed: TUI08 (the settings form of every module, step 9), where limits and rates are edited; until then `settings.module.*` and the assistant. Migrations: none planned; numbers 5730 to 5739 are this track's. Step ids `TFIG7S01` and on. Branch `claude/final-build-tfig7`. Feature keys `figures.stock`, `figures.calculators`, both off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** No track of parts 49 to 57 starts before TIP2 and TIP8 of part 48 are in `main` or in the lane as code. S01 and S02 need nothing of part 48.

## Where the track starts

- From TFIG6: `@erp/figures`, module settings of the module `figures`, `ports/pack.ts`, `defineFigure`, the block `report.figures`. From TFIG2 if merged: `ports/unit.ts`, `ports/unit-costs.ts`, `defineTotalsDemand`; else this track writes the two ports as the design describes and TFIG2 takes them over. Tests use `createPretendedUnits()` of `@erp/units/testing` until S07.
- `store.totals` groups by a date field per day, at most 1,000 groups. `store.list` pages by an indexed field.
- Local days of a legal entity: `localDay` of `@erp/money`.
- The financing calculator (TFIN1) is a separate pure package; nothing of it is repeated here.
- `demandOf(ctx, filter, period)` of TBUY2 (`docs/design/part-49.md`, section 10): units **on sale** at the end of the period (also those not here yet), sold, days of supply. Another measure than stock (Q57.55). Wanted, not needed.

## Reuse

The record store for all numbers; `records.list` for the lists. New: pure functions in `@erp/figures`. No npm package is needed.

## Requirements

- **Q57.50 In stock.** A unit is in stock when `holding` is `own` and `received_on` is set (part 48, D19), and nothing else counts. Own without `received_on` is **on its way**: number and, with costs visible, the cost so far stand on a line of their own, in no count, value, age, bucket or cost per day. Units of customers, on consignment, stored or with nobody named never count. The test holds one of each, one ordered and already sold before it came (on its way) and one sold and still here as ours (in stock, state `sold`).
  **Age** counts from the later of `acquired_on` and `received_on` (`received_on` alone when the other is empty), as `days_held` does: a unit stored here for two years and then bought is 0 days old on the day we buy it. One place in `ports/unit.ts` holds this, `ageFrom(unit)` for one unit and `agedAtLeast(days)` as a filter (both days on or before that day); every age in this part, also in TFIG4, goes through it, so a stored day of part 48 can take its place later.
  **Not for selling.** `figures.not_for_sale` (default empty) says which units a company holds for something else, such as a rental fleet: a list of at most 10 conditions `{ field, values }`, JSON and no code, `field` a choice, reference or yes/no field of the unit; a unit that meets one of them counts. Such units stand on a line of their own (number and, with costs visible, value) and in no other figure of this track and no old stock. Test: a company with 40 rental units and 5 for sale has 5 in stock and 40 apart; with the setting empty 45.
- **Q57.51 Age and value.** `figures.stock.summary`: number, number per life-cycle state of the unit (what is available, reserved, being prepared: 18.08), sum of the asked prices, value (`cost_total`), average age in days (today in the entity's zone less the day of `ageFrom`), and buckets. One total by day of `received_on`, then of `acquired_on`; an answer that comes back `truncated` is asked again in two halves of its days, so that no group is cut off. Asked prices are the sum of the units that have one, with the number of those without. Units with `cost_incomplete` are counted in a note, because an amount without a rate is not in their total. Design's nine units: seven in stock, 1,010,000, 98.6 days; one on its way, 120,000; one on consignment, nowhere.
  **Several currencies.** `cost_total` is in the currency of the holding's legal entity. Value, asked prices, cost so far and cost a day stand per currency. With `currency` each is rounded to minor units in its own currency, converted at today's rate, rounded again and then added, as Q57.37 (the design's 258.10, not 258.14); a currency without a rate is left out and named in a note. Nothing in two currencies is ever added unconverted. Test: design's Swedish and Finnish company.
- **Q57.52 Limits are settings.** `figures.age_limits` (days, rising, 1 to 6 of them) and `figures.age_limits_by_class` (at most 20 classes). One function, `ageLimitsFor(ctx, classKey?)`, answers for screen, list and advice; the first that is there counts: the company's own for the class, the company's own for all, `ageLimits` of the pack the class comes from (without a class: of the active pack), 30, 60, 90. With 30, 60, 90 the seven units give 2, 1, 0, 4. After changing the last limit to 150 the next call gives 2, 1, 3, 1, the list of `figures.stock.units` for each bucket has exactly those units, and TFIG4's rule reads the same setting.
- **Q57.53 Holding cost.** `figures.capital_rate` (basis points a year; no default) and `figures.day_cost` (per unit and day, a list with one amount per currency; no default). A unit takes the amount in the currency of its legal entity; without one that part is absent for these units, with a note that names the currency. Per day for the stock: 193.70 and 280.00. Per unit, each real cost entry of the present holding from its own date, but not from before the day of `ageFrom` (an entry taken back and its counterpart are left out): 2,172.49 and 2,920.00. Without the rate the capital part is absent with the note `rate_unset`, without the cost per day the other part with `day_cost_unset`, never 0.
  **Starting value.** A pack may hold `dayCost` (`startingAmount()`). `figures.stock.startingValues` (grant `customize`) gives those of all packs in use whose currency is that of one of the company's legal entities. It is only a proposal: until a person has accepted or typed an amount, the setting is unset, the note stands, and neither figure nor advice nor calculator uses it. Accepting writes the amount of that currency into the setting; a later version of the pack changes nothing of it. Test: a pack with 40.00 and nobody who accepted gives no 280.00 anywhere.
- **Q57.54 Turnover.** Own units that were here at thirteen month ends, own units that left with a sale in twelve months; times a year and days. `received_on` is emptied when a unit leaves, so there are two sources: units in stock now by one total (month of `received_on`, then of `acquired_on`; the later of the two counts); units that left, from `store.list` by `disposed_on` within the window and then `unitHoldings`, 200 at a time: only holdings of kind `own` with `receivedOn`, from the later of `from` and `receivedOn` to `to`. **Sold** are those holdings that ended (`to`) within the twelve months, of a unit with `sold_on` and not `sold_internally`: the day it left counts, not the day of the contract, because until then it stands in the month ends. Test: sold on 28 December, handed over on 4 January: in stock at the end of December, sold once, in January; in no year twice and in none missing. Units not for selling (Q57.50, by their present fields) are in neither number.
  At most 2,000 units that left; with more the turnover is absent with the note `too_many_left`, the rest of the answer stands. A unit sold and bought back within the window counts with its last holding only; the help text says so. Design's numbers: 58.46, 4.11, 88.9; a unit ordered in December and received in January counts from January. A company younger than twelve months gets the months it has, and the answer says how many.
- **Q57.55 Standing still.** `figures.stock.slow`: per kind the units in stock but not yet sold (state `sold` left out), those on their way and not sold, sold in the last `days` (`sold_on`, not `sold_internally`; also units sold on consignment, because they show the demand), average `days_held` of those sold that have left, days of supply (those in stock over sold per day; two in stock and nine sold in 90 days is 20 days; none sold: null, listed first). A kind is a value of `stockGroupField` of the pack the class comes from, else the class itself: one question per field, over the classes that name it. The field is a choice, a reference or a text (`model`); the section's schema checks key and type with `PackRefs`. More than 1,000 kinds: the note `too_many_kinds` and no list.
  **Two measures.** Ours counts what is **here**, also in preparation; `demandOf` counts what is **on sale**, also not here yet. With `demandOf` present the days of the shown kinds come from there, so that this list, the advice and the buyer's view show one number; each row says which it is (`basis`: `in_stock` or `on_sale`), and so does the text. Nine sold in 90 days: two here and on sale, one on its way and advertised is 20 days by ours, 30 by `demandOf`; six in preparation and one on sale is 70 and 10.
- **Q57.56 Rights.** With cost hidden: value, holding cost and the calculators' prefilled values are absent, and asked prices when their own field is hidden, an absent amount never being added as zero; number, age and buckets stay. With `holding`, `received_on`, `acquired_on` or a field of `figures.not_for_sale` hidden there is no stock figure at all (`NOT_FOUND`). A reader of one branch sees that branch.
- **Q57.57 Turnover calculator.** `turnoverGain` and `figures.calculators.turnover`: inputs sales a year, units in stock, average value, margin per sale, target days, rate, cost per day, cost of the change. Results with every step: 91.25 days, 39.45 units, 3,082,191.78 freed, 515,753.42 a year, payback 4.65 months; and apart from it 125 more sales, 1,500,000. The two are labelled as alternatives; no field adds them.
- **Q57.58 Work calculator.** `workGain` and `figures.calculators.work`: people, hours, billed share now and wanted, price per hour, parts per hour and their margin share. 80 hours, 95,000 a month, 1,140,000 a year. Works for a company without units.
- **Q57.59 Nothing is changed.** The calculators write nothing; posted entries and units are the same before and after (hash test). `fromStock: true` fills the inputs from Q57.51 and Q57.54 with the caller's rights, in `currency` (default: base currency of the default legal entity). Invalid inputs (a target of 0 days, negative stock) are refused with the field's name.
- **Q57.60 Screen: stock.** The page "Stock" of design 4.7 from `report.figures`: number by state, value, asked prices, age by bucket, cost a day, turnover, kinds that stand still, and apart from them what is on its way and what is not for selling; amounts per currency, or in the one chosen. A bucket opens its units. Without a rate or a cost per day it says so and links to the setting; the limits and rates are edited on the settings form of every module (TUI08). The settings page of this part (TFIG6S13) gets the row "Holding cost": "Starting value for your industry: 40.00 per unit and day", with *Use it* or an amount of one's own.
- **Q57.61 Screen: the calculators.** Block `figures.calculator` (`turnover`, `work`): inputs, every step, results; "fill from our stock"; the two gains of Q57.57 side by side with the word "or". Nothing is saved.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFG5 worked numbers of stock and calculators | all, to the minor unit | `pnpm test packages/figures` |
| Threshold in force | the first call after the change | `pnpm test packages/server/test/figures/stock.test.ts` |
| `figures.stock.summary` with 100,000 units, of which 2,000 left in the last thirteen months | p95 without the turnover at most 500 ms with 2,000 in stock and 1,000 ms with 20,000 (age needs two days, so up to about 40 statements); 500 ms more with it | the same test, printed |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until a key is on; then the pages "Stock" (where the module `unit` is) and "Calculators", in the module `figures`.

## Independent review

Step S10 on Opus at high effort: no access rule changes; it checks the rows "stock" of design 5.2 and the arithmetic against 4.6.

## Frozen clauses changed

None.

## Out of scope

Market value (TBUY2); advice (TFIG4); loans on single units (part 49); changing a price.

## Decisions taken by default

- No rate and no cost per day are assumed; a wrong default would look like a fact. The pack's starting value waits for a person.
- Money paid for a unit on its way costs nothing in these figures until the unit is here; the sum is shown.
- Turnover counts a sale on the day the unit leaves; demand (Q57.55) on the day it is sold.
- Value is the booked cost of the unit now, without a write-down.
- The year has 365 days.

## Screens

Built here, after the API, from the table of design 4.7 (states empty, loading, no right, error, locked; phone). Look: `autobuild/designs/vanyre/`. Existing blocks and tokens first; words from the catalogs and the pack; `start` and `end`; data only through the hooks of `@erp/blocks`; a hidden field or a refused figure leaves no trace. One short browser path in one spec file, the states as component tests, and `pnpm test:a11y`; the suite's limit is not raised.

| Screen | Built of | Procedures | Requirement | Step |
| --- | --- | --- | --- | --- |
| Stock | `report.params`, `report.figures`, list (boards 26, 13); `templates/modules/figures/objects/stock.json` | `figures.read` | Q57.60 | S08 |
| Holding cost (settings) | a row on the settings page of TFIG6S13 (boards 21, 25) | `figures.stock.startingValues`, `settings.module.*` | Q57.53, Q57.60 | S08 |
| Calculators | new block `figures.calculator` (board 26): no record is behind it, so no block fits; `templates/modules/figures/objects/calculators.json` | `figures.calculators.turnover`, `.work` | Q57.61 | S09 |

Browser path: `e2e/figures-stock.spec.ts`: open Stock, open the oldest bucket, change the calculator's target days and read the gain.

## Used of part 48

- Through `ports/unit.ts` (TIP2): the fields `holding`, `received_on`, `acquired_on`, `disposed_on`, `sold_on`, `sold_internally`, `days_held`, `state`, `class`, `branch`, `legal_entity`, `asked_price`; `inStock` of `@erp/units`; `unitHoldings`.
- Through `ports/unit-costs.ts` (TIP3): `cost_total`, `cost_incomplete`, `unitCostEntries` (`base` is the amount that counts), `canSeeUnitCosts`.
- Members `stockGroupField`, `ageLimits` and `dayCost` of the pack section `figures` (S03), with lines in the packs `vehicles` and `boats`; read by class through `ports/pack.ts`.
- S01 and S02 need nothing of part 48.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG7S01 | Calculators, pure | build | `turnoverGain`, `workGain`, `holdingCost`, `ageBuckets`, `averageStock` with the worked numbers. `pnpm test packages/figures` | sonnet, medium | opus, high | Q57.53, Q57.57, Q57.58 |
| TFIG7S02 | Calculator procedures | build | Two procedures, refusals, the key. `calculators.test.ts` | sonnet, medium | opus, high | Q57.57 to Q57.59 |
| TFIG7S03 | Ports and settings | build | `ports/unit.ts`, `ports/unit-costs.ts` with stand-ins, `ageFrom` and `agedAtLeast`, five settings, three members of the pack section with lines in two packs, `ageLimitsFor`, `startingValues`. `pnpm settings:docs`, `ports.test.ts`, `pnpm test packages/industry-packs` | opus, high | opus, high | Q57.50, Q57.52, Q57.53 |
| TFIG7S04 | Stock summary | build | Totals in halves, buckets, cost a day, currencies, what is on its way or not for selling. `stock.test.ts` | opus, high | opus, high | Q57.50 to Q57.53 |
| TFIG7S05 | Lists behind the buckets | build | `figures.stock.units`; list equals bucket for generated stock. `stock.test.ts` | sonnet, medium | opus, high | Q57.52 |
| TFIG7S06 | Turnover and slow kinds | build | Month ends from both sources, `slow` by class and pack, `fromStock`. `turnover.test.ts` | opus, high | opus, high | Q57.54, Q57.55, Q57.59 |
| TFIG7S07 | Real unit, matrix, speed | test | Ports joined to TIP2 and TIP3; matrix; 100,000 units; shapes on demand when TFIG2 is merged; `demandOf` when TBUY2 is. `pnpm kpi:k2 --gate` | opus, high | opus, high | Q57.56 |
| TFIG7S08 | Screen: stock | build | Page and menu item in the module's layer with `when: unit`, key added to `features`, the settings row "Holding cost", component tests. `pnpm test packages/blocks packages/config apps/client`, `pnpm check`, `pnpm test:e2e e2e/figures-stock.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q57.53, Q57.60 |
| TFIG7S09 | Screen: calculators | build | Block `figures.calculator`, its page and menu item in the module's layer. `pnpm test packages/blocks/test/figures-calculator`, `pnpm check`, `pnpm test:a11y` | opus, high | opus, high | Q57.61 |
| TFIG7S10 | Review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG7S10` | opus, high | opus, high | all |
| TFIG7S11 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md` | sonnet, medium | sonnet, medium | all |

Order: S01, then S02; S03 is independent; S04 after S01 and S03; S05 and S06 after S04; S07; S08 after S06; S09 after S02; S10, S11.
