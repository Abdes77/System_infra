# Spec of track TFIG9: own sales against a public statistic of the trade

Part 57, figures and advice (`docs/design/part-57.md`; read D15, 3.1 (5770), 4.2, 4.6 "Statistic", 4.7, 5). A company compares its own sales with a public statistic that its industry pack names: a share of the market where the statistic is a count, growth against growth where it is an index. Period and market number always stand beside the result.
Inventory row: market share, in its general form (18.09).
Needs: TFIG6 (sale source, package, module), TIP1 (the pack section). Wanted, not needed: TUI08 (the settings form of every module, step 9) for `figures.statistic_map`. Migration 5770 (platform); numbers 5770 to 5779 are this track's. Step ids `TFIG9S01` and on. Branch `claude/final-build-tfig9`. Feature key `figures.statistic`, off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** No track of parts 49 to 57 starts before TIP2 and TIP8 of part 48 are in `main` or in the lane as code. Of itself the track needs of part 48 only TIP1 in S03 (its member of the pack section) and, through TFIG6, the module's layer for its page.

## Where the track starts

- The pattern of an adapter for public data: `packages/server/src/adapters/fx.ts` (`FX_SOURCE` = `ecb`, `fixture`, `off`), `packages/server/src/money/fx-fetch.ts`, the platform function `platform_api.fx_rates_on` and its method in `packages/db/src/platform-api.ts`. The check `egress-only` says where outgoing calls may stand.
- Eurostat, looked up on 23 December 2026: `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/{dataset}`, answers in JSON-stat, filters such as `geoLevel`, `time`, `sinceTimePeriod`; its page names no key and no limit. Reuse, also commercial, is allowed with the source named and changes stated; data marked as belonging to others is excluded. The step reads both pages again and writes the address of the notice into the adapter's file.
- Statistics Sweden has an open interface (PxWebApi) with a limit per address; its terms were not confirmed and it is not built here.
- `figures.sales.summary` is TFIG2's; this track asks the measures `sales_count` and `revenue` of TFIG6 itself.

## Reuse

`jsonstat-toolkit` (Apache-2.0, 2.2.2, no dependencies, 84 kB; looked up on 23 December 2026) reads the answers; it is used in the server only. The step checks licence and size again. New: the adapter interface, the table, the comparison.

## Requirements

- **Q57.98 The table.** `platform.trade_statistics` as design 3.1 and `platform_api.trade_statistic(...)`. Public data; no tenant id, no tenant's number is ever written there or sent out.
- **Q57.99 The adapter.** `TradeStatistic = { key; source(dataset): { name; url }; fetch(series, since): Promise<Observation[]> }` in `packages/server/src/adapters/trade-statistic.ts`; `TRADE_STATISTIC_SOURCE` = `eurostat`, `fixture`, `off` (default `off`; missing or wrong value: `off` and a line in the log). A second supplier is one file and one line. The host that is called and the page shown as the source stand in the adapter's code, never in a pack.
- **Q57.100 Series.** `{ key, supplier, dataset, filters, kind: 'count' | 'index', period, regions, own: { measure: 'sales_count' | 'revenue', categoryKeys? }, adjusted: { season: boolean, prices: boolean } }`, the member `statistics` of the pack section `figures` (`packages/industry-packs/src/sections/figures.ts`), validated by zod; `dataset` and the filters are letters, digits, `_` and `-` only, so no address fits in. A count goes with `sales_count`, a turnover index with `revenue`; another pair is refused. The neutral value is one series (Eurostat's turnover index of services, by country, with `revenue`). A company gets the series of all packs it uses (`packSections`, the active pack first, doubles dropped by key), so a dealer of cars and boats has both. The purpose `statistics` of the section `suppliers` is not read: a series names its own supplier, because a dataset is that supplier's.
- **Q57.101 Fetching.** Job `statistics.fetch`, daily, once for all companies, only series some active workspace with the key uses. One request at a time, 10 seconds each, back-off on 429 and 5xx. Killed or run twice: same rows. A revised value replaces the old one and raises `revision`. A failure keeps the old values and shows in the staff's `tradeStatistics.status`.
- **Q57.102 The comparison.** `figures.statistic.compare({ series, region, periods })`: per period own number and which measure it is, market number or index, share or the two growths, the statistic's name, address, `published_on` and `fetched_at`. Design's numbers: 2.50 % and 2.00 %; +20.00 % of revenue against +5.36 % of the trade's turnover index. The answer says whether the index is adjusted for season or prices, because the own number is not.
- **Q57.103 Same period, same region.** Own sales are counted over exactly the statistic's period and only from branches the setting `figures.statistic_map` assigns to the region (default: all branches to the country of the legal entity). A period not published yet is shown as "not published", never compared with an estimate. A market number of 0 gives no share.
- **Q57.104 No false share.** An index never gives a share. A count whose own number is larger than the market's gives `not_comparable`, because the definitions differ.
- **Q57.105 Rights and staff.** Own numbers come from the caller's store; `basis: 'own_access'` is said, since a reader of one branch gets that branch's share. Staff: `tradeStatistics.status`, `.fetchNow`; the key `figures.statistic` of TBUY6 (declared here with `defineModuleStop`, `reading: 'stops'`; only this key claims the feature `figures.statistic`) stops job and answers, in files through `runFigure`.
- **Q57.106 Screens: market, and series for staff.** Client page "Market" of design 4.7 from `report.figures`: own number, market number or growth, period, source with its address, the word "share" only for a count. Staff page: series with last fetch, last fault, "fetch now".

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Comparison right | the design's numbers and 200 generated periods | `pnpm test packages/server/test/figures/statistic.test.ts` |
| Fetch survives | 0 wrong or double rows with timeouts, 429, cut answers, a kill and a second run | `pnpm test packages/server/test/adapters/trade-statistic.test.ts` |
| Live supplier | one real answer read and stored, or the report says that the network refused it | `node tools/checks/trade-statistic-live.mjs`, by hand, not in `pnpm verify` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until the key is on; then the page "Market", where the module `figures` is.

## Independent review

Step S08 on Opus at high effort: public data and one read of the caller's own numbers; no access rule changes.

## Frozen clauses changed

`packages/db/test/contract/platform-api.test.ts`, only if its list of definer functions is exact: `trade_statistic` is added, with the `CONTRACT` line and the review of its step.

## Out of scope

Suppliers with a contract (registrations by make and district): a second adapter when the owner has one; market value; forecasts; comparing companies on this platform with each other (never).

## Decisions taken by default

- Eurostat first, because it covers every EU country without a contract (open question C57-3).
- With the default series a company sees growth beside growth and no share; a share needs a count by trade, which needs a contract.
- The key stays off although no contract is needed: a statistic of the wrong trade says nothing.

## Screens

Built here, after the API, from the table of design 4.7 (states empty, loading, no right, error, locked; phone). Look: `autobuild/designs/vanyre/`. Existing blocks and tokens first; words from the catalogs and the pack; `start` and `end`; data only through the hooks of `@erp/blocks`; a hidden field or a refused figure leaves no trace. One short browser path in one spec file, the states as component tests, and `pnpm test:a11y`; the suite's limit is not raised.

| Screen | Built of | Procedures | Requirement | Step |
| --- | --- | --- | --- | --- |
| Market | `report.params`, `report.figures` (board 26); `templates/modules/figures/objects/market.json` | `figures.read`, `figures.statistic.series` | Q57.106 | S07 |
| Statistic series (staff) | list and button (boards 27, 13) in `apps/admin` | `tradeStatistics.status`, `.fetchNow` | Q57.106 | S07 |

Browser path: `e2e/figures-market.spec.ts`: open Market with the fixture source, change the period, read the source.

## Used of part 48

The member `statistics` of the section `figures` (TIP1), read through `ports/pack.ts`: until TIP4 has built `packSections`, the neutral series. The layer of the module `figures` (TFIG6) for the page "Market". A company without units uses all of it.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG9S01 | Table and function | build | 5770, `trade_statistic`, method in `platform-api.ts`, key. `pnpm db:migrate` twice, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q57.98 |
| TFIG9S02 | Adapter, fixture, Eurostat | build | Interface, three sources, recorded answers. `trade-statistic.test.ts`, `pnpm check` | opus, high | opus, high | Q57.99 |
| TFIG9S03 | Series and map | build | Member `statistics` with its neutral series and lines in the packs, `ports/pack.ts`, setting. `pnpm settings:docs`, `statistic-series.test.ts`, `pnpm test packages/industry-packs` | sonnet, medium | opus, high | Q57.100, Q57.103 |
| TFIG9S04 | Fetching and staff | build | Job, revisions, back-off, staff procedures, the stop's key. `pnpm test packages/server-admin packages/server/test/figures` | opus, high | opus, high | Q57.101, Q57.105 |
| TFIG9S05 | Comparing | build | `againstCount`, `againstIndex`, the procedure. `statistic.test.ts` | opus, high | opus, high | Q57.102 to Q57.104 |
| TFIG9S06 | Isolation and failures | test | Isolation inputs, nothing of a tenant in outgoing calls, cut answers. `pnpm kpi:k1 --gate` | opus, high | opus, high | Q57.98, Q57.101 |
| TFIG9S07 | Screens: market, series for staff | build | Page and menu item in the module's layer, key added to `features`, staff page, component tests. `pnpm test packages/blocks packages/config apps/admin`, `pnpm check`, `pnpm test:e2e e2e/figures-market.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q57.106 |
| TFIG9S08 | Review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG9S08` | opus, high | opus, high | all |
| TFIG9S09 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md` | sonnet, medium | sonnet, medium | all |

Order: S01, S02; S03 after S02; S04 after S01 to S03; S05 after S03; S06; S07 after S04 and S05; S08; S09.
