# Spec of track TBUY2: value, comparable units, demand and outlook

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D12 to D15, 3.2, 4, 5, "Screens", 13.4). The app says what a unit is worth from the company's own sales, how sure that is, which sales it used, how fast such units sell and what they may cost
later; it checks itself against the real prices. Bought market data can be added through an adapter with a stand-in. No figure ever comes from another tenant.
Needs: TBUY1 (package, ports, case) and of part 48 TIP3 (sale periods and prices), TIP8 (the page "Demand" lies in the module's layer) and TIP14 (the panel on a unit). Migrations 4920 to 4939 are this track's. Step ids `TBUY2S01` and on. Branch `claude/final-build-tbuy2`. Held: no track of parts 49 to 57 starts before TIP2 and TIP8 are in main or in the lane as code.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only.

## Where the track starts

- From TBUY1: `@erp/buying`, `packages/server/src/buying/` with `context.ts` and `ports/unit.ts`, the profile (class, three keys, first use, usage), the job `buying.follow`, the settings module `buying`, the guard `tenant_fn.buying_frozen`.
- Part 48: `unitSales(ctx, unitIds)` (at most 200 ids) gives the periods of sale with `id`, `from`, `to`, `endReason`, `internal`, `undone`, `soldOn`, `firstPrice`, `lastPrice`, `salePrice` (with tax). **A price that is absent is hidden from this caller; `null` means there is none.** Without the right to `for_sale_since` the periods themselves are missing. Event `unit.sale.changed { unitId, periodId }`.
- The record store: `store.getMany` takes at most 200 ids and applies rights and hidden fields; `store.totals` has count, sum and average, no median; so a value is calculated in code from re-checked rows.
- `CLAUDE.md`, "Data": a copy of record data is keyed by tenant, type and record id and is returned only after the store re-checked the ids.
- Adapter pattern: `packages/server/src/adapters/vies.ts` (`…_SOURCE` = real, `fixture` or `off`); vendor calls through `vendor-http.ts`. Quotas: `meta.quota`, `effect: 'spend'`.
- Nothing for values exists on main or on a branch.

## Requirements

- **Q49.21 Examples.** `tenant.buying_examples` holds one row per unit and period on sale: ids (the period's id is part 48's), profile, dates, how it ended (`sold`, `withdrawn`, `undone`); **no price**. `buying.follow` keeps it right for every change of a unit and every `unit.sale.changed`, `buying.examples.fill` fills it in slices of 1,000 when the key goes on. A job run twice changes nothing; an older event never overwrites a newer version.
- **Q49.22 The method.** `estimateValue` in the pure package does exactly the five points of design D12 (method `v1`), from at most 400 sales, a sale being a period that ended `sold` and still stands: same input, same output on every machine. The answer names the number of examples, how many keys matched, range, newest and oldest sale, every example left out with its reason. The numbers of design 13.4 are tests.
- **Q49.23 Too little data.** Under the minimum (setting, 5) there is **no number** but the warning `too_few_examples` and the possibility of a typed value with a reason. Other warnings: `no_curve`, `old_examples`, `wide_range`, `price_hidden`, `market_unavailable`.
- **Q49.24 Saving, and what a value does in a calculation.** `values.save` stores a frozen row in the module table `tenant.buying_valuations` (no record type) with every input of the method, the ids of the sales and who left one out; its audit row holds no figure. With unchanged sales and the same rights, calculating it again gives the same value. A typed value has source `typed`, person and reason, and stays a typed price for TBUY1. This track fills TBUY1's port for the reasons `price_over_value`, `examples_left_out`, `value_not_visible` and `no_value` as design D7: **the server picks** the newest valuation of this case, for its present profile, not older than `calculationDays`, source not `typed`, readable in full by the caller. When the caller may not see it, the answer of `preview` and `save` is "needs approval" without a reason, the same for every price; a test asks 30 prices around the upper end and gets one answer. "From the valuation" as expected price: the server fills in the exact value, and only for somebody who sees it in full.
- **Q49.25 Comparable units.** `comparables.list` with a filter by class, keys, first use, usage, area, period, sold or on sale: every changed filter builds the set again and answers its **size**, price range, days on the market (median and range), curve, rows and left-out ones. A filter on a field hidden from the caller is refused (`field_hidden`). Links to searches on outside sites come from the section `buying` of the pack the unit's class comes from (`searchLinks`, made with `outsideLink`): `https`, filled with maker, model, variant and year only, shown with their host, opened by a person in a new tab; our servers never call them. A test finds no identifier, price or party in any link. Above 2,000 units `truncated` is true and the figures say so.
- **Q49.26 Demand.** `demand.measure` for a set and a chosen period (default 45 days): on sale at the end, sold in the period, days of supply, grade `fast`, `normal` or `slow` (settings 30 and 60 days), expected days until sold, and the ids. The same question for a past period gives the same number on any later day, although units were sold or withdrawn since; only a sale that fell through changes it (its period then ended without a sale). A unit that is for sale before it has arrived counts as on sale. No sale: no number, `no_sales`.
- **Q49.27 Outlook.** `outlook.prices` gives prices for up to 36 months ahead from the slopes of a saved valuation and an assumed usage per year, only when `readValuation` gives the caller that valuation in full (else `price_hidden`); without a curve `no_curve` and no prices.
- **Q49.28 Accuracy.** When a unit is sold, `buying.sold` writes only the error of the forecast for that day and the distance in days into its earlier valuations, with the id of the period, once, never the price; an error whose sale fell through is not counted, and the next sale replaces it. `forecasts.accuracy` counts only valuations that `readValuation` gives the caller in full, of units whose sale price the caller may read, and gives median error, share within 10 % and number of units by horizon, class or month. A group needs at least 5 **different units**; a smaller one gives only their number. Test: five valuations of one unit give no error.
- **Q49.29 Leaving out.** `examples.exclude` (unit and period) with a reason, and back; sales between own entities (`internal`), sales that fell through (`undone`), sales without a price (`null`) or rate leave by themselves. **A hidden price is no missing price:** it never leaves a sale out quietly, it gives `price_hidden` (Q49.32). Every value names them.
- **Q49.30 Bought data.** `MarketDataSource { search(query, signal): Promise<{ examples, keepHours }> }` in `adapters/market-data.ts`; `MARKET_DATA_SOURCE` = `fixture` or `off`, hosted default `off`. `market.fetch` has a quota per day and stores the answer per tenant for `keepHours`; a part of `buying.sweep` deletes it after. A question holds profile, period and the first characters of a postal code, never identifier, seller or company; a test reads what is sent. Nothing fetches by itself. Limit 5 s; when it fails the value comes from own sales with a warning. Market examples count half and never give more than `medium` with fewer than 5 own sales.
- **Q49.31 No other tenant.** Every read goes through `getTenantDb`. A test reads `packages/server/src/buying` and fails on any import of the platform client besides the stop of TBUY1; another seeds 1,000 sales in one tenant and asks from a second one: no number, no trace.
- **Q49.32 Hidden prices.** Candidates are re-checked with the caller's store and prices read with `unitSales` and the caller's rights. A candidate whose `salePrice` is absent, or that is not given at all, is a hidden sale: `price_hidden`, no value, no range, no curve; an absent price is never added up or compared as zero. A **saved** valuation leaves only through `readValuation`, which re-checks the sales used for the reader: all readable with their prices: everything; **one or more not: `price_hidden` and no figure at all**, no rounding and no number of hidden sales that is enough. `values.get`, `outlook.prices`, `forecasts.accuracy`, `marketValueOf(ctx, unitIds)` (at most 50 units) and the reasons of Q49.24 use it; a repository test finds no other reader of the table. Tests with 0, 1 and 10 hidden sales, saved by one person and read by another, each with the unit hidden, the field `sale_price` hidden and the tag hidden; and beside them one sale without a price, which gives a value from the others.
- **Q49.33 Keys and settings.** `buying.valuation`, `buying.market_data` off, in no plan; the settings of design 4.2 for values and demand.
- **Q49.34 Large stocks.** With 1,000,000 rows of examples in one tenant the times of KBUY5 hold; the query plan uses the index (test reads the plan).
- **Q49.35 Documents.** Assistant rows (classes of design 4.2), `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Add a source of market data"), `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`; the method in plain words for the help texts.
- **Q49.36 Screen: value.** Block `buying.value`: value, range, confidence, freshness, warnings; with too few sales the warning and the field for a typed value with its reason; filters that rebuild the set and show its size; curve and days on the market; leave one out; links out; fetch bought data with its price in words. `price_hidden` shows a sentence, no number; in the calculation block of TBUY1 it shows only "needs approval". On a unit it is a panel (design, "Screens"), absent for who may not see sales and their prices.
- **Q49.37 Screen: demand.** Block `buying.demand`: period, days of supply, grade, the units behind it, prices ahead, accuracy.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY5 speed | value p95 at most 500 ms with 1,000,000 example rows in one tenant and 400 sales used; `readValuation` p95 at most 200 ms; demand over 2,000 units at most 1,000 ms | `node tools/perf/buying.mjs` |
| KBUY6 reproduction | with unchanged sales and a reader with the same rights, every stored value and demand figure calculated again: 100 % equal | `pnpm test packages/server/test/buying/values.test.ts` |
| KBUY7 quality | invented market with a known curve, 30 examples, 10 % noise: median error at most 5 % over 1,000 units; under the minimum never a number | `pnpm test packages/buying/test/value.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements; saving a unit costs one queue entry, as before | `pnpm test packages/server/test/buying/cost.test.ts`, `pnpm kpi:k3`, `pnpm kpi:k6` |
| First fill | 100,000 units at most 10 minutes; stopped and started again without a gap or a double row | `pnpm test packages/server/test/buying/examples.test.ts` |
| KBUY14 screens | every screen: 0 findings, right at 390 and 1,280 px, light and dark | `pnpm test:a11y`, component tests |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: the keys are off. With them, the two screens below.

## Reuse

Record store, jobs, settings, adapter helpers. Looked at on npm: `simple-statistics` 8 (ISC) has no weighted median with our rule for ties and no Theil-Sen line; `ml-regression-theil-sen` 3 (MIT) takes one variable and is hardly maintained. The functions needed are about 200 lines, pure, and must give the same number everywhere: written new.

## What it uses of part 48

`unitSales`, `unitsJobCtx`, `unit.sale.changed`, the section `buying` and `registerRecordPanel` (design section 10), through `ports/unit.ts` and `ports/pack.ts`. Only S01 and S02 need nothing of part 48.

## Independent review

S14, Fable at high effort, before the merge: a figure made of records is a way around permissions and tenant isolation. It examines `readValuation` and that everything made of a valuation goes through it, the constant answer of Q49.24, the residual of design D13 (the expected price in a calculation), that no price, count or range leaves without the re-check, the audit rows, the market answers, and the test of Q49.31.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (new tables), wording in design section 6, with a `- CONTRACT` line and the review of its step. No new system importer.

## Out of scope

A real supplier (needs a contract; then a small step of its own); public statistics of a trade (TFIG4); price rules and lists for selling (part 52); any value over several companies, for ever.

## Decisions taken by default

- Minimum 5 sales, window 365 days, half weight after 180 days, demand over 45 days; settings.
- With too little data the app gives no number instead of a bad one. A reader who may not see one of the sales used gets none either.
- Confidence is a word with fixed limits, not a percentage: a percentage would look more exact than it is.
- No machine-learned model and no AI estimate.

## Screens

Look: `autobuild/designs/vanyre/`; states, phone and the rule for new blocks: section "Screens" of the design. Words from the catalog and the pack's terms, `start/end`, design tokens, data only through the hooks of `@erp/blocks`. One short browser path per group, the rest as component tests; the time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Value and comparable units, on a case and as a panel on a unit | `buying.values.*`, `buying.comparables.list`, `buying.examples.exclude`, `buying.market.fetch` | S12 |
| Demand, prices ahead, accuracy | `buying.demand.measure`, `buying.outlook.prices`, `buying.forecasts.accuracy` | S13 |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBUY2S01 | The value method | build | `estimateValue`, `priceOn`; KBUY7. `pnpm test packages/buying` | opus, high | opus, high | Q49.22, Q49.23 |
| TBUY2S02 | Demand arithmetic | build | `daysOfSupply`, `medianDaysToSell`, `forecastError`. The same suite | sonnet, medium | opus, high | Q49.26 to Q49.28 |
| TBUY2S03 | Tables, keys, settings | build | `4920` to `4922`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.21, Q49.33 |
| TBUY2S04 | The examples | build | `buying.follow` extended, `buying.examples.fill`. `examples.test.ts` | opus, high | opus, high | Q49.21, Q49.34 |
| TBUY2S05 | Estimate, save, read | build | `values.*`, `readValuation`, `marketValueOf`; KBUY6. `values.test.ts` | opus, high | opus, high | Q49.22 to Q49.24, Q49.32 |
| TBUY2S06 | Comparable units | build | `comparables.list`, `examples.exclude`, links. `comparables.test.ts` | opus, high | opus, high | Q49.25, Q49.29 |
| TBUY2S07 | Demand and outlook | build | `demand.measure`, `outlook.prices`. `demand.test.ts` | sonnet, medium | opus, high | Q49.26, Q49.27 |
| TBUY2S08 | Accuracy | build | `buying.sold`, `forecasts.accuracy`. `accuracy.test.ts` | opus, high | opus, high | Q49.28 |
| TBUY2S09 | Bought data | build | Adapter, stand-in, `market.fetch`, its part of the sweep. `market.test.ts` | opus, high | opus, high | Q49.30 |
| TBUY2S10 | Isolation and hidden prices | test | Attack cases 1, 8, 9; assistant rows. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q49.31, Q49.32 |
| TBUY2S11 | Measuring | test | KBUY5, KBUY11. `node tools/perf/buying.mjs`, `pnpm kpi:k3`, `pnpm kpi:k6` | opus, high | opus, high | Q49.34 |
| TBUY2S12 | Screen: value | build | Block `buying.value` and its panel on the unit; one browser path. Component tests, `pnpm test:a11y` | opus, high | opus, high | Q49.36 |
| TBUY2S13 | Screen: demand | build | Block `buying.demand`, its page in the module's layer. Component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q49.37 |
| TBUY2S14 | Independent review | review | Design 5 for TBUY2; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY2S14` | opus, high | **fable, high** | all |
| TBUY2S15 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.35 |

Order: S01, S02, S03 first (independent); S04 after S03; S05 after S01 and S04; S06 and S09 after S05; S07 after S02 and S05; S08 after S02 and S05; S10 after S06 to S09; S11 after S10; S12 after S06 and S09; S13 after S07 and S08; S14, S15.
