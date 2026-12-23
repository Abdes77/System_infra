# Spec of track TBUY1: the purchase case, the highest bid and the approval

Part 49, buying and intake (`docs/design/part-49.md`; read "In plain language", D1 to D11, 3.1, 4, 5, 13.1). A thing offered by a seller becomes a case with one
responsible person; the app calculates the highest price the company may pay; a margin under the limit needs an approval that no later edit can step around; a
bought thing becomes a unit exactly once; a refused one keeps its reason. Needs: TIP3 (unit costs) and T15D (columns only the system writes).
Migrations 4900 to 4919 are this track's. Step ids `TBUY1S01` and on. Branch `claude/final-build-tbuy1`. Held by the owner's order 61 until the interface of TIP1, TIP2 and TIP3 is in main or in the lane.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. Texts come from the catalog in every language file.
Neutral words only: no word of one trade outside a pack or an example. No screen is built.

## Where the track starts

- T15D: typed tables (`packages/records/src/model/typed-tables.ts`: `system`, `rows: 'system'`, `mapAll`), system writes `@erp/records/system` (`writeSystemColumns`, `insertSystemRows`), the database switch `erp.document_write`. Read its merged code first: its design allows these writes for documents; this track uses them on a type that is no document.
- Workflows: `startRun(db, tx, { workflowId, trigger: { kind: 'button', recordId, commandId }, startedBy, depth: 1 })` in `packages/server/src/workflows/runs.ts` returns `{ runId }` or `{ skipped }`; the step `approval` writes `tenant.workflow_approvals` and `workflow_approval_assignees`; `decideApproval` sends `approval.decide { approvalId, runId, state }`; `cancelRun`. An approver who caused the run is asked like everybody else, so a person can approve their own case unless D8 stops it. Old runs are deleted by `workflows.cleanup`.
- Comments with mentions, history, files, reports: `comments.*`, the record store, `report.*`. Exchange rates: `rateSourceFor().rateOn`, `convertAmount`, `localDay`.
- Settings: `defineModule`, `defineSetting`; example `packages/server/src/shell/settings.ts`; registered in `packages/server/src/settings-module/modules.ts`. Jobs: `packages/server/src/jobs/index.ts`.
- Nothing for purchase cases exists on main or on a branch.

## Requirements

- **Q49.1 The calculation.** Package `packages/buying` (`@erp/buying`), pure, no I/O. `calculateBid(input)` gives tax, finance cost, margin, margin share and the highest bid: the largest whole minor unit B in 0…P with `margin(B) ≥ wanted`, found by halving; `null` when even 0 is too much. Tax rules `margin`, `on_price`, `none`; basis `resale` or `own_use` (budget minus costs). Rounding half away from zero, whole-number arithmetic. All numbers of design 13.1 are tests.
- **Q49.2 Tables.** `4900` (two guard functions), `4901` (`rt_buying_case`), `4902` (`rt_buying_calculation`), `4903` (`buying_matches`), `4905` (`buying_purchase_facts`) as design 3.1: `tenant_fn.protect`, `TENANT_TABLES`, Drizzle, row factories, `client-role.extras.json`. A direct SQL update of a system column without the switch is refused; a stored calculation cannot be changed even with it.
- **Q49.3 Types as data.** `buying_case`, `buying_calculation`, `buying_wish` (`json`), field tags `buying_money` and `buying_margin`, roles `buyer`, `stock`, `finance`, named actions `work`, `calculate`, `agree`, `intake`, the workflow "Approve a purchase", print template of the case. Nothing in `templates/crm`. Code finds types by table or key, never by a CRM name; the party type through `buying/party.ts`.
- **Q49.4 Opening.** A case opens through `records.create` or `openCase(ctx, input)`; it gets number `BUY-…`, entity, branch, currency; evidence up to 20 files; comments work with mentions. The three keys follow the pack's `buying.profile`, else maker, model, variant.
- **Q49.5 One responsible person.** `take`: of two at the same time one wins and the other gets `already_taken` with the name. `handOver` with a reason, also to another branch; the first branch stays readable. Two buyers looking at the case see the same responsible person.
- **Q49.6 Trail.** `contacted` stores when, who and channel; refused when contact is forbidden (`contact_refused`). State, responsible person, decision and prices change only through procedures (design D3); every change is in the history with person and time.
- **Q49.7 Saved calculations.** `preview` stores nothing. `save` writes a new revision with all values used, `changed_defaults`, rate and day of a foreign currency, subject hash; it replaces the current one and withdraws a waiting approval. Later changes of the settings change no revision.
- **Q49.8 Reasons for approval.** `below_floor`, `above_limit`, `price_over_value`, `cost_under_default`, `no_value` as design D7, computed by the server from the stored row.
- **Q49.9 Approval.** `submit` starts the workflow of the setting in the same change; without a usable workflow it is refused with `no_approval_workflow`. Result exactly as design D8. A price with a margin under the floor lands with the person the workflow names; before the decision `agree` is refused.
- **Q49.10 The gate.** `assertCovered` inside `offer` and `agree`, under a lock of the case: current calculation, same subject, age, price not above, state `not_needed` or `approved`. Codes `calculation_missing`, `calculation_outdated`, `calculation_expired`, `price_above_calculation`, `approval_needed`, `approval_refused`. With `calculationRequired` off the gate still applies to a case that has a calculation.
- **Q49.11 Refusing.** `decide` with `declined` or `lost` needs a reason of the choice list; it stores reason, note, person, time and the responsible person at that moment. These stay readable for ever, also after `reopen` (history) and after that person has left the company.
- **Q49.12 Intake once.** `takeIn` and the job `buying.intake` as design D10. A stop after every single write, two calls at once and the same source twice end in one unit, one ownership period and one set of expected costs. An existing unit with the same identifier is linked, not doubled. The purchase facts for the margin tax are written in the same change that fixes the unit's id: `packages/tax/src/margin.ts` with the type `PurchaseFacts` exactly as `docs/design/part-53.md` 10.1 (create the file if TFIN5 has not), and `purchaseFactsOf(db, unitIds)`. Tax status `unknown` or a seller who is not identified gives the warning `margin_tax_not_possible`, not a refusal. `undoIntake` withdraws the facts and ends the ownership while no bill or payment stands in the way. `own_use` without the unit record ends as `taken_in` without a unit. Real purchase cost: written here only when no supplier bill will come (`cost_by = 'case'`).
- **Q49.13 Wishes.** `buying.follow` matches cases and wishes both ways by class, keys, first use, usage, price and area; one row per pair, one notice per pair to the person of the wish; `matches.list` answers through the caller's store; a pair with a record the caller cannot read is absent. The count of pairs in state `new` is available for a figure.
- **Q49.14 Refusals compared.** `refusals` groups by reason, class, responsible person or branch for a period and gives the same length before it.
- **Q49.15 Keys, settings, stop.** `buying.cases` off, in no plan; settings of design 4.2; the stop for all with the names of part 55's design D27 (`platform.module_stops`, `platform_api.module_stopped`, `moduleStops.list`, `.set`; key `buying`). If it is on main, only connect to it and write no `4904`.
- **Q49.16 Isolation and hidden values.** Attack cases 1 to 6 of design 5. A role without `buying_margin` finds expected price, costs, margin, highest bid and reasons in no list, export, print, report, search, workflow value, event or assistant answer; `preview` is then `FORBIDDEN`, and `save` answers only whether approval is needed.
- **Q49.17 Documents.** Assistant rows with the classes of design 4.2 (part 46's check), `registerRecordReaction` for `buying.follow`; `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Bind a neighbour of buying": the ports), `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md` (the stop, a case left in `taking_in`), `docs/DECISIONS.md`, `docs/plan/UI_DEFERRED.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KBUY1 calculation | 0 differences in 100,000 random cases against a slow model that tries every price; the margin never rises with the price | `pnpm test packages/buying/test/bid.test.ts` |
| KBUY2 gate | 0 of 10,000 random sequences of edits, approvals and agreements reach `agreed` without cover; the expected answers come from a model written by the reviewer | `pnpm test packages/server/test/buying/cover.test.ts` |
| KBUY3 intake | 200 at once and a stop after every write: one unit, one set of costs | `pnpm test packages/server/test/buying/intake.test.ts` |
| KBUY4 matching | a new case against 5,000 wishes at most 2 s; each pair reported once | `pnpm test packages/server/test/buying/matching.test.ts` |
| KBUY11 ordinary pages | 0 more requests and statements; the job runs 0 statements for a foreign type | `pnpm test packages/server/test/buying/cost.test.ts`, `pnpm kpi:k3`, `pnpm kpi:k6` |
| KBUY13 off | tenant: 60 s; all tenants: 10 s | `pnpm test packages/server/test/buying/off.test.ts` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the key is off and no screen exists. With the key on, approvals appear in the usual list and the new notices can arrive.

## Reuse

Record store, comments, workflow approval, notices, settings, exchange rates, print, reports. From npm: nothing; the calculation is 150 lines and special to this product. Written new: `@erp/buying`, the gate, the matching.

## Assumptions about part 48 used here

A48-1 to A48-4, A48-5 (section `buying`), A48-49-1 (template layer for module types), A48-49-2 (create a unit with a given id, find by identifier), A48-49-4. All behind `buying/ports/unit.ts`; the tests run against its stand-in. S01, S02, S05 and S07 need nothing of part 48.

## Independent review

S14, Fable at high effort, before the merge: it is a permission gate and it limits money. It examines `assertCovered`, `approval.ts`, both triggers, the drop of system columns by the store, intake under a stop, and every way a hidden margin could be worked out.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (new tables) and `docs/contracts/permissions.md` 6.1 with `system-importers.allow.json` (`cases.ts`, `calculations.ts`, `intake.ts`), wording in design section 6; each with a `- CONTRACT` line and the review of its step.

## Out of scope

Values from sales (TBUY2: until then `price_over_value` and `no_value` never fire); part payment and payouts (TBUY3); the public form for sellers (part 56, calls `openCase`); condition reports (TPREP1); the tax rule on the margin itself (TFIN5: until then `on_price` with the warning `margin_tax_unknown`).

## Decisions taken by default

- A person cannot be the only approver of their own calculation (`allowSelfApproval` off).
- Wanted margin 10 %, floor 5 %, calculation valid 30 days, price more than 5 % over the valuation or costs more than 20 % under the assumption need approval. All are settings.
- Any price up to the calculated one is covered; paying less needs no new approval.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| List of cases by state and person; take, hand over, note a contact | `records.list`, `buying.cases.take`, `.handOver`, `.contacted` |
| Calculate while typing; save; send for approval; show the reasons | `buying.calculations.preview`, `.save`, `.submit` |
| Offer, agree, refuse with a reason, take in | `buying.cases.offer`, `.agree`, `.decide`, `.reopen`, `.takeIn`, `.undoIntake` |
| Wishes and the units offered that fit | `buying.matches.list`, `.mark` |
| Refusals against the period before | `buying.cases.refusals` |
| Staff: stop the module for all | `moduleStops.list`, `.set` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBUY1S01 | The calculation | build | `@erp/buying`, KBUY1. `pnpm test packages/buying` | sonnet, medium | opus, high | Q49.1, Q49.8 |
| TBUY1S02 | Tables and guards | build | `4900` to `4903`, `4905`, typed tables, system writes on a non-document. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q49.2 |
| TBUY1S03 | Types, roles, keys, settings, ports | build | Template files, `context.ts`, `party.ts`, ports with stand-ins. `pnpm check`, `context.test.ts` | opus, high | opus, high | Q49.3, Q49.15 |
| TBUY1S04 | The case and its trail | build | `openCase`, `take`, `handOver`, `contacted`, `decide`, `reopen`. `cases.test.ts` | opus, high | opus, high | Q49.4 to Q49.6, Q49.11 |
| TBUY1S05 | The stop for all | build | `4904` and staff procedures, or only the connection. `off.test.ts`, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q49.15 |
| TBUY1S06 | Calculations stored | build | `preview`, `save`, assumptions, currency. `calculations.test.ts` | opus, high | opus, high | Q49.7, Q49.8 |
| TBUY1S07 | The approval | build | `submit`, `buying.approval`, sweep, template workflow. `approval.test.ts` | opus, high | opus, high | Q49.9 |
| TBUY1S08 | The gate | build | `assertCovered`, `offer`, `agree`; KBUY2. `cover.test.ts` | opus, high | opus, high | Q49.10 |
| TBUY1S09 | Intake | build | `takeIn`, `buying.intake`, `undoIntake`, purchase facts; KBUY3. `intake.test.ts` | opus, high | opus, high | Q49.12 |
| TBUY1S10 | Wishes | build | `buying.follow`, `matches.*`; KBUY4. `matching.test.ts` | opus, high | opus, high | Q49.13 |
| TBUY1S11 | Refusals and print | build | `refusals`, print template. `refusals.test.ts` | sonnet, medium | opus, high | Q49.14 |
| TBUY1S12 | Isolation and hidden values | test | Attack cases 1 to 6, case inputs, assistant rows. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q49.16, Q49.17 |
| TBUY1S13 | Measuring | test | KBUY11, KBUY13, a scenario of each example company. `cost.test.ts`, `pnpm kpi:k3`, `pnpm kpi:k6` | sonnet, medium | opus, high | Q49.15 |
| TBUY1S14 | Independent review | review | Design 5 for TBUY1; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TBUY1S14` | opus, high | **fable, high** | all |
| TBUY1S15 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q49.17 |

Order: S01, S02 and S05 first (independent); S03 after S02; S04 after S03; S06 after S01 and S04; S07 after S06; S08 after S07; S09 after S08; S10 and S11 after S04; S12 after S05, S09 to S11; S13, S14, S15.
