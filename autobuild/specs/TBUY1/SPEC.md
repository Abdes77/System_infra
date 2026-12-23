# Spec of track TBUY1: the purchase case, the highest bid and the approval

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D1 to D11, D24, 3.1, 4, 5, "Screens", 13.1). A thing offered by a seller becomes a case with one
responsible person; the app calculates the highest price the company may pay; a margin under the limit, a typed price or another tax code needs an approval that no later edit can step around; a
bought thing becomes a unit exactly once; a refused one keeps its reason. Needs: TIP3 (unit costs), T15D (columns only the system writes) and TBUY6 (the stop for all tenants).
Migrations 4900 to 4919 are this track's. Step ids `TBUY1S01` and on. Branch `claude/final-build-tbuy1`. Held by the owner's order 61 until the interface of TIP1, TIP2 and TIP3 is in main or in the lane.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only: no word of one trade outside a pack or an example.

## Where the track starts

- T15D: typed tables (`packages/records/src/model/typed-tables.ts`: `system`, `rows: 'system'`, `mapAll`), system writes `@erp/records/system` (`writeSystemColumns`, `insertSystemRows`), the database switch `erp.document_write`. Read its merged code first: its design allows these writes for documents; this track uses them on a type that is no document.
- Workflows: `startRun(db, tx, { workflowId, trigger: { kind: 'button', recordId, commandId }, startedBy, depth: 1 })` in `packages/server/src/workflows/runs.ts` returns `{ runId }` or `{ skipped }`; the step `approval` writes `tenant.workflow_approvals` and `workflow_approval_assignees`; `decideApproval` sends `approval.decide { approvalId, runId, state }`; `cancelRun`. An approver who caused the run is asked like everybody else, so a person can approve their own case unless D8 stops it. Old runs are deleted by `workflows.cleanup`.
- Comments with mentions, history, files, reports: `comments.*`, the record store, `report.*`. Exchange rates: `rateSourceFor().rateOn`, `convertAmount`, `localDay`.
- Settings: `defineModule`, `defineSetting`; example `packages/server/src/shell/settings.ts`; registered in `packages/server/src/settings-module/modules.ts`. Jobs: `packages/server/src/jobs/index.ts`.
- The stop: `defineModuleStop`, `moduleStopped`, `stop` in `defineJob` (TBUY6). Report blocks: `report.table`, `report.compare` in `packages/print/src/report/`.
- `packages/tax` exists and is pure; `margin.ts` does not.
- Nothing for purchase cases exists on main or on a branch.

## Requirements

- **Q49.1 The calculation.** Package `packages/buying` (`@erp/buying`), pure, no I/O. `calculateBid(input)` gives tax, finance cost, margin, margin share and the highest bid: the largest whole minor unit B in 0…P with `margin(B) ≥ wanted`, found by halving; `null` when even 0 is too much. The tax is a function passed in: `marginTax`, on the price, or none. Basis `resale` or `own_use` (budget minus costs). Rounding half away from zero, whole-number arithmetic. All numbers of design 13.1 are tests. The step also creates `packages/tax/src/margin.ts` with `PurchaseFacts`, its schema and `marginTax`, word for word as `docs/design/part-53.md` 10.1.
- **Q49.2 Tables.** `4900` (two guard functions), `4901` (`rt_buying_case` with its frozen columns and open states), `4902` (`rt_buying_calculation`), `4903` (`buying_matches`), `4904` (`buying_purchases`) as design 3.1: `tenant_fn.protect`, `TENANT_TABLES`, Drizzle, row factories, `client-role.extras.json`, the indexes named there (also `unit_id`, for part 57). A direct SQL update of a system column, or of a frozen column after `agreed`, is refused without the switch; a stored calculation cannot be changed even with it.
- **Q49.3 Types as data.** `buying_case`, `buying_calculation`, `buying_wish` (`json`), field tags `buying_money` and `buying_margin`, roles `buyer`, `purchase_approver`, `stock`, `finance`, named actions `work`, `calculate`, `agree`, `intake`, the workflow "Approve a purchase" with one approval step, print template of the case; all in `templates/modules/buying/objects/`, nothing in `templates/crm`. Code finds types by table or key; person and company type through `buying/party.ts` (design D2). A record with both or neither party reference is refused.
- **Q49.4 Opening.** A case opens through `records.create` or `openCase(ctx, input)`; it gets number `BUY-…`, entity, branch, currency; evidence up to 20 files; comments work with mentions. The three keys follow the pack's `buying.profile`, else maker, model, variant. A second open case with the same identifier warns `identifier_in_other_case`. A case is deleted only in `open` without a submitted calculation (`case_in_use`).
- **Q49.5 One responsible person.** `take`: of two at the same time one wins and the other gets `already_taken` with the name. `handOver` with a reason, also to another branch; the first branch stays readable. Two buyers looking at the case see the same responsible person.
- **Q49.6 Trail.** `contacted` stores when, who and channel; refused when contact is forbidden (`contact_refused`). State, responsible person, decision and prices change only through procedures (design D3); every change is in the history with person and time.
- **Q49.7 Saved calculations.** `preview` stores nothing. `save` writes a new revision with all values used, `changed_defaults`, the floor and limits of that moment, tax code and rate, rate and day of a foreign currency, subject hash; it replaces the current one and withdraws a waiting approval. **Floor, limits, percentages and the valuation to compare with come from the server only**; a request that holds one is refused by the schema. Later changes of the settings change no revision. The tax code is the case's, else the entity's default sales code.
- **Q49.8 Reasons for approval.** The eleven of design D7, computed by the server from the stored row, the settings, the case and the loan: `below_floor`, `above_limit`, `price_typed`, `price_over_value`, `examples_left_out`, `value_not_visible`, `tax_code_changed`, `cost_under_default`, `no_assumptions`, `no_value`, `loan_over_value`. A valuation with source `typed` counts as a typed price. A tax code other than the entity's default always needs an approval: at 170,000.00 in design 13.1 a code without tax (18,323.29, over the floor) as well as ordinary tax (−21,676.71). Empty limits count as 0: in a company without settings every purchase needs an approval. The reasons about a valuation come through a port that answers "none" until TBUY2 fills it (Q49.24).
- **Q49.9 Approval.** `submit` starts the workflow of the setting in the same change; without one `no_approval_workflow`, when the engine skips the start `approval_not_started` with its reason. Result exactly as design D8: at least one approval by somebody who is neither submitter, author nor the responsible person. A price with a margin under the floor lands with the person the workflow names; before the decision `agree` is refused. The module tells the buyer the result.
- **Q49.10 The gate.** `assertCovered` inside `offer` and `agree`, under a lock of the case: current calculation, same subject, age, price not above, state `not_needed` or `approved`, and the money that leaves against `amountLimit`. Codes `calculation_missing`, `calculation_outdated`, `calculation_expired`, `price_above_calculation`, `approval_needed`, `approval_refused`. With `calculationRequired` off a case without a calculation passes only up to `amountLimit`. Kind `consignment` needs neither calculation nor price, and `agree` takes `price` as optional for it only; a test shows its way from `open` to `agreed`.
- **Q49.11 Refusing.** `decide` with `declined` or `lost` needs a reason of the choice list; it stores reason, note, person, time and the responsible person at that moment. These stay readable for ever, also after `reopen` (history) and after that person has left the company.
- **Q49.12 Intake once.** `takeIn` and the job `buying.intake` as design D10: `terms_hash` compared; **the advisory lock on tenant and normalised identifier taken, held until the change ends**, and under it the identifier searched in the units, in cases in `taking_in` and `taken_in`, and in live purchases without a unit; one row in `buying_purchases` under the final unit id; then part 48's `receiveUnit`, which raises the one `unit.received { unitId, classKey, orgUnitId }`. A stop after every single write, two calls at once, the same source twice, and two cases with one identifier at the same moment (also while the job of the first still waits) end in one unit, one event, one ownership period and one set of expected costs. `already_ours`, `on_consignment`, `intake_running`, `terms_differ` are refusals. Kind `consignment`: the owner's ownership period, no purchase row, no cost. `own_use` without the unit record ends as `taken_in` without a unit. `undoIntake` takes the case's own cost back, withdraws the purchase row and ends the ownership while no bill or payment stands in the way.
- **Q49.20 One purchase cost.** `buying/purchases.ts` as design D24 is the only writer of unit costs of kind `purchase`; a repository test finds no second one. `setPurchaseCost(c, { purchaseId, amount, source, sourceId })`: the same source may replace its own amount, higher or lower; `bill` and `share` may replace `case` and `consignment`; only a different live bill or share is refused (`purchase_cost_exists`). `takeBackPurchaseCost(c, { purchaseId, sourceId })` leaves the row without a cost, runs twice without harm, and any source may follow. Tests: set, replace, lower, take back, set by another source; after each the sum of the entries equals the row. The setting `purchaseCostFrom` (`bill` or `case`, per entity; unset: `bill` while `purchasing.invoices` is on) says whether the case writes its price at intake. `purchaseFactsOf(db, unitIds)` gives the newest purchase that is not withdrawn; `source.id` in the facts is the id of the row in `buying_purchases`, which is what TFIN5's `marginSold` takes: a unit bought, sold and bought again has two rows and the right facts at the second sale. The mapping of the tax status is that of design 3.1.
- **Q49.13 Wishes.** `buying.follow` matches cases and wishes both ways by class, keys, first use, usage, price and area; one row per pair, one notice per pair to the person of the wish, and none when that person may not read the case; `matches.list` and the count of `new` pairs go through the caller's store.
- **Q49.14 Refusals compared.** A report page of the template (`report.table`, `report.compare` on `buying_case`) shows refused and lost cases by reason, class, responsible person or branch for a period against the one before. No procedure.
- **Q49.15 Keys, settings, sweep, stop.** `buying.cases` off, in no plan; the settings of design 4.2 for this track; `buying.sweep` with `defineSweepPart` and the parts "waiting approvals" and "cases left in `taking_in`"; `defineModuleStop({ key: 'buying', features: the seven keys, reading: 'goes_on' })`.
- **Q49.16 Isolation and hidden values.** Attack cases 1 to 7 of design 5. A role without `buying_margin` finds expected price, costs, margin, highest bid and reasons in no list, export, print, report, search, workflow value, event or assistant answer; `preview` is then `FORBIDDEN`, and `save` answers only whether approval is needed.
- **Q49.17 Documents.** Assistant rows with the classes of design 4.2 (part 46's check), `registerRecordReaction` for `buying.follow`; `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Bind a neighbour of buying": the ports), `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md` (a case left in `taking_in`), `docs/DECISIONS.md`.
- **Q49.18 Screens: cases.** List and board of cases, page with tabs, forms for case and wish; from standard blocks. A second buyer sees at a glance who is responsible and when the seller was last contacted.
- **Q49.19 Screens: calculation, next step, fits, refusals.** New blocks `buying.calculation`, `buying.case_actions`, `buying.matches`, and the report page, as the design's table. A refused action shows its reason in words and what to do. Without `buying_margin` the calculation block shows no figure of it and no gap.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY1 calculation | 0 differences in 100,000 random cases against a slow model that tries every price; the margin never rises with the price | `pnpm test packages/buying/test/bid.test.ts` |
| KBUY2 gate | 0 of 10,000 random sequences of edits, setting changes, approvals and agreements reach `agreed` without cover; the expected answers come from a model written by the reviewer | `pnpm test packages/server/test/buying/cover.test.ts` |
| KBUY3 intake | 200 at once and a stop after every write: one unit, one `unit.received`, one set of costs | `pnpm test packages/server/test/buying/intake.test.ts` |
| KBUY4 matching | a new case against 5,000 wishes at most 2 s; each pair reported once | `pnpm test packages/server/test/buying/matching.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements; the job runs 0 statements for a foreign type | `pnpm test packages/server/test/buying/cost.test.ts`, `pnpm kpi:k3`, `pnpm kpi:k6` |
| KBUY13 off | tenant: 60 s; all tenants: 10 s; after the release nothing is missing | `pnpm test packages/server/test/buying/off.test.ts` |
| KBUY14 screens | every screen: 0 findings, right at 390 and 1,280 px, light and dark | `pnpm test:a11y`, component tests in `packages/blocks/test/buying-*` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: the key is off. With the key on: the screens below, approvals in the usual list, new notices.

## Reuse

Record store, comments, workflow approval, notices, settings, exchange rates, print, reports, the standard blocks. From npm: nothing; the calculation is 150 lines and special to this product. Written new: `@erp/buying`, the gate, the matching.

## Assumptions about part 48 used here

A48-1 to A48-4, A48-5 (section `buying`), A48-49-1 (how a module's types reach a workspace; without an answer the track can be built and tested but not closed), A48-49-2 (`receiveUnit`, `findUnits`), A48-49-4. All behind `buying/ports/unit.ts`; the tests run against its stand-in. S01 and S02 need nothing of part 48.

## Independent review

S16, Fable at high effort, before the merge: it is a permission gate and it limits money. It examines `assertCovered`, `approval.ts`, both triggers, the drop of system columns by the store, `purchases.ts`, the lock of the identifier, intake under a stop, and every way a hidden margin could be worked out.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (new tables) and `docs/contracts/permissions.md` 6.1 with `system-importers.allow.json` (`cases.ts`, `calculations.ts`, `intake.ts`), wording in design section 6; each with a `- CONTRACT` line and the review of its step.

## Out of scope

Values from sales (TBUY2: until then `price_over_value`, `examples_left_out`, `value_not_visible` and `no_value` never fire, and `price_typed` does the work); part payment and payouts (TBUY3); the public form for sellers (part 56, calls `openCase`); condition reports (TPREP1); the tax rule on the margin itself (TFIN5: until then `on_price` with the warning `margin_tax_unknown`).

## Decisions taken by default

- Nobody who submitted, wrote or is responsible for a case can be its only approver (`allowSelfApproval` off).
- Assumptions and limits start empty, and empty means "needs an approval". Calculation valid 30 days, price more than 5 % over the valuation or costs more than 20 % under the assumption need approval; so does every tax code other than the default. The numbers are settings.
- Any price up to the calculated one is covered; paying less needs no new approval.

## For the planner of the track

- **A unit made by hand in part 48** does not pass our lock of the identifier. Look whether TIP1 refuses a second unit with one identifier or takes the same lock; if neither, ask chain D for it. Until then the second unit is found by the warning only.
- **How identifiers are normalised** is part 48's rule once it exists; ours (upper case, no spaces and hyphens) is the stand-in in `ports/unit.ts`.

## Screens

Look: `autobuild/designs/vanyre/`; states, phone and the rule for new blocks: section "Screens" of the design. Words from the catalog and the pack's terms, `start/end`, design tokens, data only through the hooks of `@erp/blocks`. One short browser path per group, the rest as component tests; the time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Purchase cases: list, board, page with tabs, new case, wishes | `records.*`, `comments.*` | S12 |
| Calculation, highest bid, reasons, send for approval | `buying.calculations.*` | S13 |
| Next step: take, hand over, contact, offer, agree, refuse, reopen, take in, undo | `buying.cases.*` | S14 |
| What fits; refusals against the period before | `buying.matches.*`, `report.*` blocks | S15 |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBUY1S01 | The calculation | build | `@erp/buying`, `packages/tax/src/margin.ts`, KBUY1. `pnpm test packages/buying packages/tax` | sonnet, medium | opus, high | Q49.1, Q49.8 |
| TBUY1S02 | Tables and guards | build | `4900` to `4904`, typed tables, system writes on a non-document. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.2 |
| TBUY1S03 | Types, roles, keys, settings, ports, sweep | build | Module objects, `context.ts`, `party.ts`, ports with stand-ins, `sweep.ts`, the stop key. `pnpm check`, `context.test.ts` | opus, high | opus, high | Q49.3, Q49.15 |
| TBUY1S04 | The case and its trail | build | `openCase`, `take`, `handOver`, `contacted`, `decide`, `reopen`. `cases.test.ts` | opus, high | opus, high | Q49.4 to Q49.6, Q49.11 |
| TBUY1S05 | Calculations stored | build | `preview`, `save`, assumptions, limits, currency. `calculations.test.ts` | opus, high | opus, high | Q49.7, Q49.8 |
| TBUY1S06 | The approval | build | `submit`, `buying.approval`, module workflow. `approval.test.ts` | opus, high | opus, high | Q49.9 |
| TBUY1S07 | The gate | build | `assertCovered`, `offer`, `agree`; KBUY2. `cover.test.ts` | opus, high | opus, high | Q49.10 |
| TBUY1S08 | Intake and purchases | build | `takeIn`, `buying.intake`, `undoIntake`, `purchases.ts`; KBUY3. `intake.test.ts`, `purchases.test.ts` | opus, high | opus, high | Q49.12, Q49.20 |
| TBUY1S09 | Wishes | build | `buying.follow`, `matches.*`; KBUY4. `matching.test.ts` | opus, high | opus, high | Q49.13 |
| TBUY1S10 | Isolation and hidden values | test | Attack cases 1 to 7, case inputs, assistant rows. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q49.16, Q49.17 |
| TBUY1S11 | Measuring | test | KBUY11, KBUY13, a scenario of each example company. `cost.test.ts`, `off.test.ts`, `pnpm kpi:k3`, `pnpm kpi:k6` | sonnet, medium | opus, high | Q49.15 |
| TBUY1S12 | Screen: cases and wishes | build | Pages, lists, board, forms as module objects; one browser path. `pnpm test:a11y` | sonnet, medium | opus, high | Q49.18 |
| TBUY1S13 | Screen: calculation | build | Block `buying.calculation`. Component tests, `pnpm test:a11y` | opus, high | opus, high | Q49.19 |
| TBUY1S14 | Screen: next step | build | Block `buying.case_actions`; one browser path from offer to intake. Component tests, `pnpm test:a11y` | opus, high | opus, high | Q49.19 |
| TBUY1S15 | Screen: what fits, refusals | build | Block `buying.matches`, report page, print template. Component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q49.14, Q49.19 |
| TBUY1S16 | Independent review | review | Design 5 for TBUY1; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY1S16` | opus, high | **fable, high** | all |
| TBUY1S17 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.17 |

Order: S01 and S02 first (independent); S03 after S02; S04 after S03; S05 after S01 and S04; S06, S07, S08 in order; S09 after S04; S10 after S08 and S09; S11 after S10; S12 after S04; S13 after S06; S14 after S08; S15 after S09; S16 after S10 to S15; S17.
