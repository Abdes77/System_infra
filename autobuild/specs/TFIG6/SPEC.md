# Spec of track TFIG6: targets, budgets and scenarios

Part 57, figures and advice (`docs/design/part-57.md`; read D1, D3, D4, D10, D12, 3.1 (5710, 5711), 4.1, 4.2, 4.6, 4.7, 5.1, 5.2). A company types or copies what it wants to reach per person, branch, legal entity or as a whole, sees the gap to real
results, and tries what-if values that touch nothing. The track also makes the package `@erp/figures`, the setting that says what a "sale" is, and the one way in which a figure reaches a page, a PDF, a sheet and a scheduled report (`defineFigure` and the block `report.figures`); the later tracks stand on all three. Inventory row: targets, budgets and scenarios (18.05).
Needs: TFIG1 (the registry of incomplete sources, the scheduled file), TUI10 (the parameter bar and the screen halves of the report blocks), TIP1 (the pack section and the word `sale`), TIP8 (the module's layer), TIP11 (the industry's words in built-in texts). TBUY6 comes with TFIG1. Wanted, not needed: TUI08 (its form for the settings of every module, step 9), where `figures.people`, `figures.plan_editors` and `figures.plan_readers` are edited; until then `settings.module.*` and the assistant. Migrations 5710, 5711; numbers 5710 to 5719 are this track's. Step ids `TFIG6S01` and on. Branch `claude/final-build-tfig6`. Feature keys `figures.core` (the setting that says what a sale is) and `figures.plans`, both off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** No track of parts 49 to 57 starts before TIP2 and TIP8 of part 48 are in `main` or in the lane as code. S01, S02 and S04 to S11 need nothing of part 48; S03 needs TIP1 for the section, the screens need TIP8 (their pages) and TIP11 (their words).

## Where the track starts

- `store.totals({ typeId, filter?, groupBy?, thenBy?, measures })` applies the caller's rights, sums money per currency, gives at most 1,000 groups and `truncated`. From 25,000 records a statement has 2 seconds, then `QueryLimitError('QUERY_TOO_SLOW')`.
- Finding a tenant's type and fields by key and storing their ids: `packages/server/src/binding/by-keys.ts` (used by the inbox and `packages/server/src/schedule/binding.ts`).
- Module settings: `defineModule`, `defineSetting` (`@erp/settings-registry`), listed in `packages/server/src/settings-module/modules.ts`, read with `moduleSettingsFor(ctx).value(module, key)`; documents by `pnpm settings:docs`.
- `tenant.legal_entities.fiscal_year_start_month`, `base_currency`, `time_zone` (T14E, in `main`). `convertAmount`, `roundHalfAway`, `fiscalYearOf`, `localDay` in `@erp/money`; `rateSourceFor(...).rateOn` for rates.
- The pattern of a pure package: `packages/stock` (`sideEffects: false`, one `src/index.ts`, `test/imports.test.ts`).
- Report blocks: the print halves in `packages/print/src/report/` (settings, `needs`, `print`, `sheet`; pattern in its `index.ts`), needs loaded by `packages/server/src/print/load.ts`, the export rule and its store by `exportAccess` (`packages/server/src/print/access.ts`), parameters by `report.params`. Block guide: `docs/BLOCKS.md`.
- `actionPolicy(policy, key)` (`@erp/permissions`; permissions.md 2.13): what one may do with the named action, among what one may read.
- A module is a folder `templates/modules/<key>/` with `module.json` and `objects/` (`docs/design/part-48.md`, 10.3); it is tested with `composeStack` of `@erp/config/testing` and judged by the check `module-layers`.
- The field type `legalEntity` comes with T14F. Until it is in `main`, the role `legalEntity` of the setting cannot be filled and plans per legal entity answer `role_missing`.

## Reuse

The record store for every actual; `commitChange` for every write; `by-keys` for the setting. New: the package `@erp/figures` (sums in `bigint`; no npm package needed, rounding is that of `@erp/money`), three blocks (design 4.7 says why none fits; for the grid the step looks first for a maintained table editor under an allowed licence, and at what the import preview uses) and two tables, because the record store has no key over
several fields and no change over several records (design D10).

## Requirements

- **Q57.20 The package.** `packages/figures` (`@erp/figures`) with `distribute`, `copyMonths`, `monthsFrom`, `scenario`, `projection`, `shareBps`, `rankBy` as design 4.1. No dependency, no clock, no input or output. `test/worked.test.ts` holds the numbers of design 4.6 for these functions.
- **Q57.21 Rounding.** `distribute` gives parts whose sum is exactly the total, for 10,000 generated totals and weights, also negative totals and weights of 0. 1,000,000.00 over twelve equal months is 83,333.33, 83,333.34, 83,333.33 and so on.
- **Q57.22 What a sale is.** Feature `figures.core`. Setting `figures.sales_source` with the roles of design D4. `figures.source.set` (grant `customize`) checks type and field types, stores ids, and refuses with `role_missing`, `role_type` or `state_option`. It gives the issue `family_split` when a role of the workspace hides one bound field of the money family (design D4) and not the others; a measure of the family is given only when all of it is visible. `figures.source.get` says `ok`, `unset` or `stale`. A stale or unset source answers `SOURCE_STALE` or `SOURCE_UNSET` from every figure; never 0. The pack section `figures` may hold a proposal, `salesSource`, by the keys of type, fields and options; `figures.source.get` gives it when it fits this workspace, and it counts only when an admin has saved it.
- **Q57.23 Measures.** `defineMeasure({ key, unit, needs, actual })` in `packages/server/src/figures/measures.ts`. First: `sales_count` (won), `revenue` (sum of `amount`), `margin`, `extras`. Each reads through the caller's store only. Money in several currencies is converted to the plan's currency at the rate of the last day of each month (today's for the running month); a missing rate gives a note and leaves the amount out, named by currency. Every actual is asked by month, as `store.totals` can: one subject by month in one statement; many subjects one statement per month, grouped by the subject.
- **Q57.24 Saving a plan.** `figures.plans.save` writes header and at most 2,400 lines in one change, with `expectedVersion` (`CONFLICT` otherwise); more lines go in further calls with `replace: false`. At most 20,000 lines. Money only in the plan's currency. A person, branch or entity of another workspace is refused. Two saves at once: one wins, nothing is mixed.
- **Q57.25 One plan in force.** At most one active plan per kind (`target`, `budget`), legal entity and first month. Making another active archives the first in the same change.
- **Q57.26 Fiscal year.** Months run from the entity's `fiscal_year_start_month`; for the whole workspace from that of the default entity. A plan for a year that starts in May has May as its first month.
- **Q57.27 Copy.** `figures.plans.copy` takes a plan, or the real results of the twelve months before, with a change in basis points, and makes a draft. Lines of people who left are not copied; the answer names how many. Copying results uses the copier's own rights and says so; lines of persons are copied only for someone who may see figures of people (Q57.29). The audit entry names measures and number of lines. Results are read month by month, grouped by one subject, so 300 people over twelve months are twelve statements of 300 groups. Only a month with more than 1,000 people (`truncated`) stops the copy with `TOO_MANY_RECORDS`; nothing is copied in part. Test with 300 people.
- **Q57.28 Plan against result.** `figures.plans.compare` gives per month plan, actual and gap, the year, `atPlan` and `atPace` (design 4.6: 11,700,000 and 10,800,000), and for every actual the `filter` with which `records.list` returns exactly the sales behind it. A manager gets from a missed target to the sales in two calls.
- **Q57.29 Who sees which line.** Rules of design 5.2. A line, target or actual about a person other than the caller is given only with the action `people_figures` on the sale type **and** the setting `figures.people`; this binds plan editors too. The actuals are read through `f.people` (Q57.33), so an action for one branch gives that branch. An editor may type a target for somebody; `.save` leaves lines they cannot see as they are, and `.get` and `.save` say how many there are. A measure whose field is hidden from the reader is absent, also in `.list`, `.get`, `.copy` and `.save` (`measure_hidden`). Actuals carry `basis: 'own_access'`. The setting `figures.people` (off) is made here; turning it on returns the text about informing and consulting employees and keeps date and person.
- **Q57.30 Scenario.** `figures.scenarios.evaluate({ basePlanId?, assumptions })`: up to 20 lines, one per kind, each with volume, average price and margin share, and the spread over the months left, plus results so far. So volume, price, margin and mix can each be varied. Design's numbers: gap -140,000 and +20,000; for the mix -130,400 and -72,800. Storing it (`kind: 'scenario'`) writes only the two plan tables. A test takes a hash of every record table, every ledger table and the active plan before and after 100 evaluations and saves: unchanged.
- **Q57.31 A yearly target typed as one number** may be spread with equal weights, with the shares of last year's results, or with typed weights.
- **Q57.32 Stop, documents, clause.** The key `figures.pages` of TBUY6, declared here with `defineModuleStop` and `reading: 'stops'`, claims every `figures.*` feature except `figures.statistic` (TFIG9 has a key of its own; a feature under two keys fails at start). Each later track adds its feature to that list. The refusal is that track's. Files are covered by `runFigure` (Q57.33). The permission clause of design section 6. Settings `figures.plan_editors` and `figures.plan_readers` (role ids).
- **Q57.33 One function per figure.** `defineFigure({ key, feature, params, run(f, params) })` in `packages/server/src/figures/figures.ts`. `f` is a `FigureCtx` (database, access, store, `people`, person, language, zone, time), never the request. `f.people` is `{ policy, store }` for figures of other persons, or `null` when `figures.people` is off; the only way to such a figure. On screen its policy is `actionPolicy(p, 'people_figures')`, `p` being the person's own policy, then `effectivePolicy` as `exportAccess` does, so that computed fields over hidden ones are hidden too.
  The result is a `FigureTable`: typed columns with the kinds of Q57.12, rows (each with an optional `filter` or entries behind it), notes, sentences that must always be shown. `runFigure` is the only caller of `run`: it asks for the figure's feature and `moduleStopped` for the key that claims it. Procedures and the print loader use it. `figures.read({ figure, params })` runs one for the caller; unknown, switched off and not allowed all give `NOT_FOUND`. First figures: sales measures by month (S08), plan against result (S06).
- **Q57.34 A figure in print.** Print half of `report.figures` in `packages/print/src/report/figures.ts` with a sheet, and the need `{ source: 'figure', figure, params }` in `PrintNeed`, loaded in `packages/server/src/print/load.ts` through `runFigure` with an `f` built from `exportAccess` (export rule, store without memory). Its `f.people` has the policy `intersectPolicies(actionPolicy(p, 'export'), actionPolicy(p, 'people_figures'))` from the person's own policy `p`: the export policy itself has no named actions, so asking it would refuse everybody. A refused figure leaves the block out and counts in the notices; a stopped one does the same and says so.
  One generic test runs over **all** registered figures, in this track and every later one, with four readers: export rule equal to the read rule (file equals `figures.read`), export rule narrower (file holds less), the action `people_figures` for one branch (the file has exactly that branch's people), no action (own row only). It also checks that every column has a kind and that a figure with people in it marks them `person`. KFG2 is extended to it.
- **Q57.122 The module `figures`.** `templates/modules/figures/module.json` as design 4.7: rank 90, `requires` empty, no roles, the table `figure_plans` in `tables`, the keys `figures.core` and `figures.plans` in `features`; keys of objects begin with `figures_`. Later tracks add their pages, menu items, keys and `when`. Tested with `composeStack` on `crm` alone, with `unit` and with `work`; `pnpm check` (`module-layers`).
  The section `figures` lies in `packages/industry-packs/src/sections/figures.ts`; this track makes it with `salesSource`, TFIG7 and TFIG9 add their members, each with a neutral value, so that a pack without them stays valid. The word `sale` in `src/words/figures.ts`, English and Swedish; the pack `services` says "assignment". `ports/pack.ts` is the only reader: the neutral value until TIP4 has built `packSection`, then that.
- **Q57.117 The block on screen.** Block `report.figures`: settings (figure, its parameters bound to page variables, table, tiles or bars, columns to leave out); hook `useFigure`; a row opens its list or folds out its entries; notes and sentences always visible; bars carry their table for a screen reader.
- **Q57.118 Screens: what counts as a sale, and targets.** The two rows of design 4.7. Settings: choose type and fields, issues beside the field, the last three months as a check. Targets: the block `figures.plan`, a grid of months with keyboard and paste of a column of numbers, copy, spread, make active, `CONFLICT` shown with a choice to load the newer one; plan against result with `report.figures`.
- **Q57.119 Screen: what if.** Block `figures.scenario`: up to 20 lines, gap beside the real result, "changes nothing" always visible, kept only when the person presses "Keep as scenario".

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFG5 worked numbers | all, to the minor unit | `pnpm test packages/figures` |
| KFG6 actuals reconcile | the actual equals the sum over the records of its `filter`, 500 generated cases | `pnpm test packages/server/test/figures/reconcile.test.ts` |
| Scenario isolation | 0 changed rows outside the plan tables | `pnpm test packages/server/test/figures/scenario.test.ts` |
| Save of 2,400 lines | at most 1,000 ms at p95 | printed by `packages/server/test/figures/plans.test.ts` |
| KFG2 in files | 0 differences to the reader's own rights, over all registered figures | `pnpm test packages/server/test/figures/print.test.ts` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until a key is on. Then an admin says what a sale is, and editors find the page "Targets", where the module `figures` is.

## Independent review

Step S16, on Fable at high effort, before the merge: this track holds the way out for every figure of the part (design 5.1 cases 4 and 9; 5.2, first row and "plans"; Q57.29, Q57.33, Q57.34). Questions: can a line, a missing measure, a version, a count of lines or a refusal tell a reader another person's target? Does a file ever hold more than the export rule allows?

## Frozen clauses changed

`docs/contracts/permissions.md`: a new clause after the last of section 5, wording in design section 6. With its `CONTRACT` line and an independent review.

## Out of scope

Approval of budgets in several rounds; budgets per ledger account; forecasts by a model; a target on a stage of a sale that is not decided.

## Decisions taken by default

- Only holders of `customize` edit plans until the admin names more roles.
- Whole-company lines are visible to editors only, until `figures.plan_readers` names roles.
- Conversion of actuals at the month's last rate; good enough for management, and the same rule as TFIG8.
- A target for a share (margin in percent) is worked out from the amounts, never averaged.

## Screens

Built here, after the API, from the table of design 4.7 (states empty, loading, no right, error, locked; phone). Look: `autobuild/designs/vanyre/`. Existing blocks and tokens first; words from the catalogs and the pack; `start` and `end`; data only through the hooks of `@erp/blocks`; a hidden field or a refused figure leaves no trace. One short browser path in one spec file, the states as component tests, and `pnpm test:a11y`; the suite's limit is not raised.

| Screen | Built of | Procedures | Requirement | Step |
| --- | --- | --- | --- | --- |
| Any page with a figure | new block `report.figures` (board 26) | `figures.read` | Q57.117 | S12 |
| What counts as a sale | settings frame and form (boards 21, 25); `apps/client/src/views/settings/figures.tsx` | `figures.source.get`, `.set`, `figures.read` | Q57.118 | S13 |
| Targets and budgets, plan against result | new block `figures.plan`, list, `report.figures` (boards 13, 26); `templates/modules/figures/objects/targets.json` | `figures.plans.*`, `figures.read` | Q57.118 | S14 |
| What if | new block `figures.scenario` (board 26), on the same page | `figures.scenarios.evaluate`, `figures.plans.save` | Q57.119 | S15 |

Browser path: `e2e/figures-plans.spec.ts`: an editor types a target, makes the plan active, sees the gap, opens the sales behind it.

## For the planner of the track

Not settled by the design; look at the code first and write the answer into the plan.

- Whether statements of one request may run at the same time on the tenant's connection (`getTenantDb`), or one after another; the design counts statements, not time.
- A copy from results may take 36 statements (people, branches, companies, twelve months each). If it takes longer than 10 seconds on 2,000,000 sales, make it a job.
- Which list of page blocks and print types must learn `report.figures`; `docs/BLOCKS.md` is the guide.

## Used of part 48

The module's layer (TIP8), the section and the word (TIP1), words in built-in texts (TIP11), `packSection` when TIP4 is there. The settings page is a route and needs no module. Nothing of the unit. A company without units, or without a pack, uses all of it.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG6S01 | The package | build | `@erp/figures`, first group, worked numbers, generated cases. `pnpm test packages/figures` | sonnet, medium | opus, high | Q57.20, Q57.21 |
| TFIG6S02 | Tables and key | build | 5710, 5711, Drizzle, factories, `figures.core`, `figures.plans`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q57.24, Q57.25 |
| TFIG6S03 | What a sale is | build | Setting, binding, two procedures; section `figures` with `salesSource`, the word `sale`, `ports/pack.ts`. `pnpm test packages/server/test/figures/source.test.ts packages/industry-packs`, `pnpm settings:docs` | opus, high | opus, high | Q57.22, Q57.122 |
| TFIG6S04 | Measures | build | Registry, four measures, conversion, notes. `measures.test.ts` | opus, high | opus, high | Q57.23 |
| TFIG6S05 | Saving and copying | build | `save`, `copy`, `setStatus`, `remove`, two at once. `plans.test.ts` | opus, high | opus, high | Q57.24 to Q57.27, Q57.31 |
| TFIG6S06 | Comparing | build | `list`, `get`, `compare` with the reading rule and filters. `compare.test.ts` | opus, high | opus, high | Q57.28, Q57.29 |
| TFIG6S07 | Scenarios | build | `evaluate`, storing, the hash test. `scenario.test.ts` | sonnet, medium | opus, high | Q57.30 |
| TFIG6S08 | A figure as one function | build | `defineFigure`, `FigureCtx` with `people`, `runFigure`, `figures.read`, the stop's key, the sales measures as first figure. `figures.test.ts` | opus, high | opus, high | Q57.32, Q57.33 |
| TFIG6S09 | A figure in print | build | Print half and sheet, the new need under the export rule, the generic test with four readers. `pnpm test packages/print packages/server/test/figures/print.test.ts packages/server/test/report-schedules/rights.test.ts` | opus, high | opus, high | Q57.34 |
| TFIG6S10 | Clause and matrix | test | The clause, `packages/permissions/test/matrix/part-57.test.ts`, attack cases. `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q57.29, Q57.32 |
| TFIG6S11 | Reconciling | test | KFG6 on generated data for both example companies. `reconcile.test.ts` | opus, high | opus, high | Q57.23, Q57.28 |
| TFIG6S12 | Screen: the block `report.figures` | build | Block, hook, gallery page, component tests; `module.json` of the module `figures`. `pnpm test packages/blocks/test/figures packages/config`, `pnpm check`, `pnpm test:a11y` | opus, high | opus, high | Q57.117, Q57.122 |
| TFIG6S13 | Screen: what counts as a sale | build | Settings page with its check. `pnpm test apps/client` | sonnet, medium | opus, high | Q57.118 |
| TFIG6S14 | Screen: targets | build | Block `figures.plan`, page and menu item in the module's layer. `pnpm test packages/blocks/test/figures-plan`, `pnpm test:e2e e2e/figures-plans.spec.ts` | opus, high | opus, high | Q57.118 |
| TFIG6S15 | Screen: what if | build | Block `figures.scenario`. `pnpm test packages/blocks/test/figures-scenario`, `pnpm test:a11y` | opus, high | opus, high | Q57.119 |
| TFIG6S16 | Independent review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG6S16` | opus, high | **fable, high** | all |
| TFIG6S17 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md`, settings documents | sonnet, medium | sonnet, medium | Q57.32 |

Order: S01, S02 and S03 are independent; S04 after S03; S08 after S04; S09 and S12 after S08; S05 after S01 and S02; S06 after S05 and S08; S07 after S01 and S05; S10 and S11 after S06 and S09; S13 after S12; S14 after S06 and S12; S15 after S07 and S14; S16, S17. S08, S09 and S12 come before the plans, because TFIG7, TFIG8 and TFIG9 stand on them (S12 also for the module's layer).
