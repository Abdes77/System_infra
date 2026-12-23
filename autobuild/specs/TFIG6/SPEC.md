# Spec of track TFIG6: targets, budgets and scenarios

Part 57, figures and advice (`docs/design/part-57.md`; read D1, D3, D4, D10, D12, 3.1 (5710, 5711), 4.1, 4.2, 4.6, 5.2). A company types or copies what it wants to reach per person, branch, legal entity or as a whole, sees the gap to real
results, and tries what-if values that touch nothing. The track also makes the package `@erp/figures` and the setting that says what a "sale" is; the later tracks stand on both. Inventory row: targets, budgets and scenarios (18.05).
Needs: TFIG1 (the registry of incomplete sources, and the shared stop if TFIG1 brings it). Migrations 5710, 5711; numbers 5710 to 5719 are this track's. Step ids `TFIG6S01` and on. Branch `claude/final-build-tfig6`. Feature keys `figures.core` (the setting that says what a sale is) and `figures.plans`, both off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** Like every track of part 57 it is held by the owner's order 61 until the unit record's interface (part 48: TIP1, TIP2) is in `main` or in the lane. Every step of it needs nothing of part 48.

## Where the track starts

- `store.totals({ typeId, filter?, groupBy?, thenBy?, measures })` applies the caller's rights, sums money per currency, gives at most 1,000 groups and `truncated`. From 25,000 records a statement has 2 seconds, then `QueryLimitError('QUERY_TOO_SLOW')`.
- Finding a tenant's type and fields by key and storing their ids: `packages/server/src/binding/by-keys.ts` (used by the inbox and `packages/server/src/schedule/binding.ts`).
- Module settings: `defineModule`, `defineSetting` (`@erp/settings-registry`), listed in `packages/server/src/settings-module/modules.ts`, read with `moduleSettingsFor(ctx).value(module, key)`; documents by `pnpm settings:docs`.
- `tenant.legal_entities.fiscal_year_start_month`, `base_currency`, `time_zone` (T14E, in `main`). `convertAmount`, `roundHalfAway`, `fiscalYearOf`, `localDay` in `@erp/money`; `rateSourceFor(...).rateOn` for rates.
- The pattern of a pure package: `packages/stock` (`sideEffects: false`, one `src/index.ts`, `test/imports.test.ts`).
- The field type `legalEntity` comes with T14F. Until it is in `main`, the role `legalEntity` of the setting cannot be filled and plans per legal entity answer `role_missing`.

## Reuse

The record store for every actual; `commitChange` for every write; `by-keys` for the setting. New: the package `@erp/figures` (sums in `bigint`; no npm package needed, rounding is that of `@erp/money`) and two tables, because the record store has no key over
several fields and no change over several records (design D10).

## Requirements

- **Q57.20 The package.** `packages/figures` (`@erp/figures`) with `distribute`, `copyMonths`, `monthsFrom`, `scenario`, `projection`, `shareBps`, `rankBy` as design 4.1. No dependency, no clock, no input or output. `test/worked.test.ts` holds the numbers of design 4.6 for these functions.
- **Q57.21 Rounding.** `distribute` gives parts whose sum is exactly the total, for 10,000 generated totals and weights, also negative totals and weights of 0. 1,000,000.00 over twelve equal months is 83,333.33, 83,333.34, 83,333.33 and so on.
- **Q57.22 What a sale is.** Feature `figures.core`. Setting `figures.sales_source` with the roles of design D4. `figures.source.set` (grant `customize`) checks type and field types, stores ids, and refuses with `role_missing`, `role_type` or `state_option`. `figures.source.get` says `ok`, `unset` or `stale`. A stale or unset source answers `SOURCE_STALE` or `SOURCE_UNSET` from every figure; never 0. `ports/pack.ts` may propose it; an admin confirms.
- **Q57.23 Measures.** `defineMeasure({ key, unit, needs, actual })` in `packages/server/src/figures/measures.ts`. First: `sales_count` (won), `revenue` (sum of `amount`), `margin`, `extras`. Each reads through the caller's store only. Money in several currencies is converted to the plan's currency at the rate of the last day of each month (today's for the running month); a missing rate gives a note and leaves the amount out, named by currency.
- **Q57.24 Saving a plan.** `figures.plans.save` writes header and at most 2,400 lines in one change, with `expectedVersion` (`CONFLICT` otherwise); more lines go in further calls with `replace: false`. At most 20,000 lines. Money only in the plan's currency. A person, branch or entity of another workspace is refused. Two saves at once: one wins, nothing is mixed.
- **Q57.25 One plan in force.** At most one active plan per kind (`target`, `budget`), legal entity and first month. Making another active archives the first in the same change.
- **Q57.26 Fiscal year.** Months run from the entity's `fiscal_year_start_month`; for the whole workspace from that of the default entity. A plan for a year that starts in May has May as its first month.
- **Q57.27 Copy.** `figures.plans.copy` takes a plan, or the real results of the twelve months before, with a change in basis points, and makes a draft. Lines of people who left are not copied; the answer names how many. Copying results uses the copier's own rights and says so.
- **Q57.28 Plan against result.** `figures.plans.compare` gives per month plan, actual and gap, the year, `atPlan` and `atPace` (design 4.6: 11,700,000 and 10,800,000), and for every actual the `filter` with which `records.list` returns exactly the sales behind it. A manager gets from a missed target to the sales in two calls.
- **Q57.29 Who sees which line.** Rules of design 5.2. A measure whose field is hidden from the reader is absent, also in `.list`, `.get`, `.copy` and `.save` (`measure_hidden`). Actuals carry `basis: 'own_access'`.
- **Q57.30 Scenario.** `figures.scenarios.evaluate({ basePlanId?, assumptions })`: volume, average price, margin share and the spread over the months for the months left, plus results so far. Design's numbers: gap -140,000 and +20,000. Storing it (`kind: 'scenario'`) writes only the two plan tables. A test takes a hash of every record table, every ledger table and the active plan before and after 100 evaluations and saves: unchanged.
- **Q57.31 A yearly target typed as one number** may be spread with equal weights, with the shares of last year's results, or with typed weights.
- **Q57.32 Stop, documents, clause.** Every `figures.*` procedure, reading too, asks `moduleStopped('figures.pages')` of the shared stop (`docs/design/part-55.md`, D27) and is refused while it is set, with the refusal the shared stop uses. The permission clause of design section 6. Settings `figures.plan_editors` and `figures.plan_readers` (role ids).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFG5 worked numbers | all, to the minor unit | `pnpm test packages/figures` |
| KFG6 actuals reconcile | the actual equals the sum over the records of its `filter`, 500 generated cases | `pnpm test packages/server/test/figures/reconcile.test.ts` |
| Scenario isolation | 0 changed rows outside the plan tables | `pnpm test packages/server/test/figures/scenario.test.ts` |
| Save of 2,400 lines | at most 1,000 ms at p95 | printed by `packages/server/test/figures/plans.test.ts` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until the key is on. No screen yet; plans are reached through the assistant and the API.

## Independent review

Step S10, on Fable at high effort, for the reading rule only (design 5.1 case 4, the row "plans" of 5.2, Q57.29); the rest of the same step on Opus. Question: can a line, a missing measure, a version or a refusal tell a reader another person's target?

## Frozen clauses changed

`docs/contracts/permissions.md`: a new clause after the last of section 5, wording in design section 6. With its `CONTRACT` line and an independent review.

## Out of scope

Approval of budgets in several rounds; budgets per ledger account; forecasts by a model; a target on a stage of a sale that is not decided.

## Decisions taken by default

- Only holders of `customize` edit plans until the admin names more roles.
- Whole-company lines are visible to editors only, until `figures.plan_readers` names roles.
- Conversion of actuals at the month's last rate; good enough for management, and the same rule as TFIG8.
- A target for a share (margin in percent) is worked out from the amounts, never averaged.

## Screens for later

None is built here (`docs/REQUIREMENTS.md` section 23).

| What the screen must do | Procedures |
| --- | --- |
| Say what a sale is, with a check and a preview of the numbers found | `figures.source.get`, `figures.source.set` |
| Edit a plan as a grid of months, copy, spread, make active | `figures.plans.*` |
| Compare plan and result, open the sales behind a number | `figures.plans.compare`, `records.list` |
| Try what-if values with sliders beside the real result | `figures.scenarios.evaluate` |
| A block `report.figures` that puts a named figure on a report page, and so into the scheduled PDF | every `figures.*` read |

## Assumptions about part 48 used here

A48-5 (the pack may propose the sale source) through `ports/pack.ts`; without a pack an admin sets it. Nothing else. A company without units uses all of it.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG6S01 | The package | build | `@erp/figures`, first group, worked numbers, generated cases. `pnpm test packages/figures` | sonnet, medium | opus, high | Q57.20, Q57.21 |
| TFIG6S02 | Tables and key | build | 5710, 5711, Drizzle, factories, `figures.core`, `figures.plans`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q57.24, Q57.25 |
| TFIG6S03 | What a sale is | build | Setting, binding, two procedures, `ports/pack.ts`. `pnpm test packages/server/test/figures/source.test.ts`, `pnpm settings:docs` | opus, high | opus, high | Q57.22 |
| TFIG6S04 | Measures | build | Registry, four measures, conversion, notes. `measures.test.ts` | opus, high | opus, high | Q57.23 |
| TFIG6S05 | Saving and copying | build | `save`, `copy`, `setStatus`, `remove`, two at once. `plans.test.ts` | opus, high | opus, high | Q57.24 to Q57.27, Q57.31 |
| TFIG6S06 | Comparing | build | `list`, `get`, `compare` with the reading rule and filters. `compare.test.ts` | opus, high | opus, high | Q57.28, Q57.29 |
| TFIG6S07 | Scenarios | build | `evaluate`, storing, the hash test. `scenario.test.ts` | sonnet, medium | opus, high | Q57.30 |
| TFIG6S08 | Clause and matrix | test | The clause, `packages/permissions/test/matrix/part-57.test.ts`, attack cases. `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q57.29, Q57.32 |
| TFIG6S09 | Reconciling | test | KFG6 on generated data for both example companies. `reconcile.test.ts` | opus, high | opus, high | Q57.23, Q57.28 |
| TFIG6S10 | Independent review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG6S10` | opus, high | **fable, high** for Q57.29, else opus, high | all |
| TFIG6S11 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md`, `autobuild/UI_DEFERRED.md`, settings documents | sonnet, medium | sonnet, medium | Q57.32 |

Order: S01, S02 and S03 are independent; S04 after S03; S05 after S01 and S02; S06 after S04 and S05; S07 after S01 and S05; S08 after S06; S09 after S06; S10, S11.
