# Spec of track TBUY2: value, comparable units, demand and outlook

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D12 to D15, 3.2, 4, 5, 13.4). The app says what a unit is worth from the company's own sales, how sure that is, which sales it used, how fast such units sell and what they may cost
later; it checks itself against the real prices. Bought market data can be added through an adapter with a stand-in. No figure ever comes from another tenant.
Needs: TBUY1 (package, ports, case) and TIP3 (sale and asked prices). Migrations 4920 to 4939 are this track's. Step ids `TBUY2S01` and on. Branch `claude/final-build-tbuy2`. Held by the owner's order 61 until the interface of TIP1, TIP2 and TIP3 is in main or in the lane.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only. No screen is built.

## Where the track starts

- From TBUY1: `@erp/buying`, `packages/server/src/buying/` with `context.ts` and `ports/unit.ts`, the profile (class, three keys, first use, usage), the job `buying.follow`, the settings module `buying`, the guard `tenant_fn.buying_frozen`.
- The record store: `store.getMany` takes at most 200 ids and applies rights and hidden fields; `store.totals` has count, sum and average, no median; so a value is calculated in code from re-checked rows.
- `CLAUDE.md`, "Data": a copy of record data is keyed by tenant, type and record id and is returned only after the store re-checked the ids.
- Adapter pattern: `packages/server/src/adapters/vies.ts` (`…_SOURCE` = real, `fixture` or `off`); vendor calls through `vendor-http.ts`. Quotas: `meta.quota`, `effect: 'spend'`.
- Nothing for values exists on main or on a branch.

## Requirements

- **Q49.21 Examples.** `tenant.buying_examples` holds one row per unit and period on sale: ids, profile, dates, how it ended; **no price**. `buying.follow` keeps it right for every change of a unit, `buying.examples.fill` fills it in slices of 1,000 when the key goes on. A job run twice changes nothing; an older event never overwrites a newer version.
- **Q49.22 The method.** `estimateValue` in the pure package does exactly the five points of design D12 (method `v1`): same input, same output on every machine. The answer names the number of examples, how many keys matched, range, newest and oldest sale, every example left out with its reason. The numbers of design 13.4 are tests.
- **Q49.23 Too little data.** Under the minimum (setting, 5) there is **no number** but the warning `too_few_examples` and the possibility of a typed value with a reason. Other warnings: `no_curve`, `old_examples`, `wide_range`, `price_hidden`, `market_unavailable`.
- **Q49.24 Saving.** `values.save` stores a frozen row with every input of the method and the ids of the examples (at most 400); calculating it again from them gives the same value. A typed value has source `typed`, person and reason. A saved value can be the expected price of a calculation; TBUY1's reason `price_over_value` then works.
- **Q49.25 Comparable units.** `comparables.list` with a filter by class, keys, first use, usage, area, period, sold or on sale: every changed filter builds the set again and answers its **size**, price range, days on the market (median and range), curve, rows and left-out ones. Links to searches on outside sites come from the pack (`searchLinks`, `https` only, values encoded); the server never opens them. Above 2,000 units `truncated` is true and the figures say so.
- **Q49.26 Demand.** `demand.measure` for a set and a chosen period (default 45 days): on sale at the end, sold in the period, days of supply, grade `fast`, `normal` or `slow` (settings 30 and 60 days), expected days until sold, and the ids. The same question for a past period gives the same number on any later day, although units were sold or withdrawn since. No sale: no number, `no_sales`.
- **Q49.27 Outlook.** `outlook.prices` gives prices for up to 36 months ahead from the slopes of a saved valuation and an assumed usage per year; without a curve `no_curve` and no prices.
- **Q49.28 Accuracy.** When a unit is sold, `buying.sold` writes sale price, forecast for that day, error and horizon into its earlier valuations, once. `forecasts.accuracy` gives median error, share within 10 % and count by horizon, class or month.
- **Q49.29 Leaving out.** `examples.exclude` with a reason, and back; sales between own entities, credited sales, sales without a price or rate leave by themselves. Every value names them.
- **Q49.30 Bought data.** `MarketDataSource { search(query, signal): Promise<{ examples, keepHours }> }` in `adapters/market-data.ts`; `MARKET_DATA_SOURCE` = `fixture` or `off`, hosted default `off`. `market.fetch` has a quota per day and stores the answer per tenant for `keepHours`; `buying.market.cleanup` deletes it after. Nothing fetches by itself. Limit 5 s; when it fails the value comes from own sales with a warning. Market examples count half and never give more than `medium` with fewer than 5 own sales.
- **Q49.31 No other tenant.** Every read goes through `getTenantDb`. A test reads `packages/server/src/buying` and fails on any import of the platform client besides the stop of TBUY1; another seeds 1,000 sales in one tenant and asks from a second one: no number, no trace.
- **Q49.32 Hidden prices.** The candidates are re-checked with the caller's store and prices read with the caller's rights. Without the right to the sale price: `price_hidden`, no value, no range, no curve. A stored valuation is hidden by the tag `buying_money`.
- **Q49.33 Keys and settings.** `buying.valuation`, `buying.market_data` off, in no plan; the settings of design 4.2 for values and demand.
- **Q49.34 Large stocks.** With 1,000,000 rows of examples in one tenant the times of KBUY5 hold; the query plan uses the index (test reads the plan).
- **Q49.35 Documents.** Assistant rows (classes of design 4.2), `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Add a source of market data"), `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`, `docs/plan/UI_DEFERRED.md`; the method in plain words for the help texts.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY5 speed | value p95 at most 500 ms with 1,000,000 example rows in one tenant; demand over 2,000 units at most 1,000 ms | `node tools/perf/buying.mjs` |
| KBUY6 reproduction | every stored value and demand figure calculated again: 100 % equal | `pnpm test packages/server/test/buying/values.test.ts` |
| KBUY7 quality | invented market with a known curve, 30 examples, 10 % noise: median error at most 5 % over 1,000 units; under the minimum never a number | `pnpm test packages/buying/test/value.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements; saving a unit costs one queue entry, as before | `pnpm test packages/server/test/buying/cost.test.ts`, `pnpm kpi:k3`, `pnpm kpi:k6` |
| First fill | 100,000 units at most 10 minutes; stopped and started again without a gap or a double row | `pnpm test packages/server/test/buying/examples.test.ts` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys are off and no screen exists.

## Reuse

Record store, jobs, settings, adapter helpers. Looked at on npm: `simple-statistics` 8 (ISC) has no weighted median with our rule for ties and no Theil-Sen line; `ml-regression-theil-sen` 3 (MIT) takes one variable and is hardly maintained. The functions needed are about 200 lines, pure, and must give the same number everywhere: written new.

## Assumptions about part 48 used here

A48-1 to A48-5 and **A48-49-3**: periods on sale with end and reason, sale price incl. tax with currency and day, "sold between own entities", and an event on their change. If part 52 owns the sale price, only `ports/unit.ts` changes. S01, S02 and S09 need nothing of part 48.

## Independent review

S12, Fable at high effort, before the merge: a figure made of records is a way around permissions and tenant isolation. It examines that no price, count or range leaves without the re-check, the stored ids of examples, the market answers, and the test of Q49.31.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (new tables) and `docs/contracts/permissions.md` 6.1 with `system-importers.allow.json` (`values.ts`), wording in design section 6; each with a `- CONTRACT` line and the review of its step.

## Out of scope

A real supplier (needs a contract; then a small step of its own); public statistics of a trade (TFIG4); price rules and lists for selling (part 52); any value over several companies, for ever.

## Decisions taken by default

- Minimum 5 sales, window 365 days, half weight after 180 days, demand over 45 days; settings.
- With too little data the app gives no number instead of a bad one.
- Confidence is a word with fixed limits, not a percentage: a percentage would look more exact than it is.
- No machine-learned model and no AI estimate.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Value with range, confidence, freshness, warning; type one instead | `buying.values.estimate`, `.save` |
| Comparable units with filters, size, curve, links out, leave one out | `buying.comparables.list`, `buying.examples.exclude`, `buying.market.fetch` |
| Demand of a chosen period; outlook; how good the forecasts were | `buying.demand.measure`, `buying.outlook.prices`, `buying.forecasts.accuracy` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBUY2S01 | The value method | build | `estimateValue`, `priceOn`; KBUY7. `pnpm test packages/buying` | opus, high | opus, high | Q49.22, Q49.23 |
| TBUY2S02 | Demand arithmetic | build | `daysOfSupply`, `medianDaysToSell`, `forecastError`. The same suite | sonnet, medium | opus, high | Q49.26 to Q49.28 |
| TBUY2S03 | Tables, keys, settings | build | `4920` to `4922`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.21, Q49.33 |
| TBUY2S04 | The examples | build | `buying.follow` extended, `buying.examples.fill`. `examples.test.ts` | opus, high | opus, high | Q49.21, Q49.34 |
| TBUY2S05 | Estimate and save | build | `values.*`; KBUY6. `values.test.ts` | opus, high | opus, high | Q49.22 to Q49.24, Q49.32 |
| TBUY2S06 | Comparable units | build | `comparables.list`, `examples.exclude`, links. `comparables.test.ts` | opus, high | opus, high | Q49.25, Q49.29 |
| TBUY2S07 | Demand and outlook | build | `demand.measure`, `outlook.prices`. `demand.test.ts` | sonnet, medium | opus, high | Q49.26, Q49.27 |
| TBUY2S08 | Accuracy | build | `buying.sold`, `forecasts.accuracy`. `accuracy.test.ts` | opus, high | opus, high | Q49.28 |
| TBUY2S09 | Bought data | build | Adapter, stand-in, `market.fetch`, cleanup. `market.test.ts` | opus, high | opus, high | Q49.30 |
| TBUY2S10 | Isolation and hidden prices | test | Attack cases 1, 7, 8; assistant rows. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q49.31, Q49.32 |
| TBUY2S11 | Measuring | test | KBUY5, KBUY11. `node tools/perf/buying.mjs`, `pnpm kpi:k3`, `pnpm kpi:k6` | opus, high | opus, high | Q49.34 |
| TBUY2S12 | Independent review | review | Design 5 for TBUY2; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY2S12` | opus, high | **fable, high** | all |
| TBUY2S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.35 |

Order: S01, S02, S03 first (independent); S04 after S03; S05 after S01 and S04; S06 and S09 after S05; S07 after S02 and S04; S08 after S02 and S05; S10 after S06 to S09; S11, S12, S13.
