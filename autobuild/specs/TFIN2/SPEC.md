# Spec of track TFIN2: applications to lenders, and the income from them

Part 53 (`docs/design/part-53.md`; read D7 to D11, section 3 (TFIN2), 3.1, 4.0, 4.2, 5 and 10.3). An application goes to a lender behind an adapter with a stand-in and is followed to its decision and expiry. Expected and received income is kept where the customer can never see it. This track also writes the shared code for suppliers of a sale, which TFIN3 and TFIN8 use. Needs: TFIN1 (`ports/pack.ts`, `fitOf`, the module `sale_money`), TSAL2 (the offer), TBUY6 (the stop for all), TIP1, TIP2, TIP4, TIP8, TIP14 (the purpose `lender`, the unit, the packs' sections, the module, the panels). Migrations 5305 to 5314. Feature key `financing.applications`, and `connectors.lender_demo`. Branch `claude/final-build-tfin2`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Connections with sealed secrets per tenant: `defineConnector` (`packages/server/src/connectors/registry.ts`), `callConnector` (`call.ts`), `sealSecret`/`openSecret` (`packages/db/src/seal.ts`). The allowed values of `tenant.connector_calls.source` stand in `tools/checks/connector-call-sources.mjs`.
- Open routes: `packages/server/src/routes/`; signature check in `packages/server/src/workflows/hook-signature.ts` (`timingSafeEqual`); every new one goes behind the route limiter (`docs/HOWTO.md`).
- Typed tables with system columns: `packages/records/src/model/typed-tables.ts` (T15D): a migration, a file `typed-tables/sale-money.ts`, a row factory.
- Jobs: `defineJob`, `defineSchedule`, `onEvent`; at most 20 s per run.
- The offer (`TSAL2`) with its versions and our `Snapshot`; reached through `ports/sale.ts`.

## Reuse

Connectors, egress, the outbox and jobs, `storeSystemAttachment`, `notify`, `claimCommand`. No npm package fits: each lender has its own interface. New: the adapter interface, the state table, the income rows.

## Requirements

- **Q53.20 Suppliers of a sale.** `packages/server/src/sale-suppliers/`: `defineSaleSupplier`, the route `POST /api/hooks/sale-suppliers/<connection id>` on the workspace's own host only (the host gives the tenant, the id is looked up inside it; any other host answers as for an unknown id), table `sale_supplier_events`, job `saleSuppliers.read`, the stop for all tenants with the keys `financing` and `supplier.<key>` (`defineModuleStop` of TBUY6). A call back is stored once by its id and only starts a reading (design D10).
- **Q53.21 The record type** `financing_application` in the module `sale_money` over `rt_financing_application`; the columns of design 3. A person can write only the user columns. The field `unit` stands under `when` for the module `unit`, its column is `optional: true`; without that module the types are valid and work with a sale and a customer.
- **Q53.22 States.** `nextState(state, event)` is pure and covers every pair; an event that does not fit is `ignored`. An approved application is linked to the customer, the unit (or none) and the planned delivery day of the sale it came from (11.03); a lender's answer cannot change these links.
- **Q53.23 Sending once.** The state `sending` is committed before the call with our reference; after a lost answer `find(ref)` is asked before sending again. A lender that cannot search leaves the application to a person (`needs_person`).
- **Q53.24 Expiry and change.** `valid_until` ends an approval at the end of that day in the legal entity's time zone (`financing.expire`). A changed price, amount, months or customer after submission answers `application_outdated` on `signed` and asks for a new application.
- **Q53.25 Personal data.** Mode `hosted` by default. In mode `direct` the applicant's data goes into `financing_sealed`, is returned by no procedure, stands in no log, event, audit row or error report, and is deleted at acceptance and at the latest 24 hours after it was written (`financing.sweep`). **A deletion of personal data is never stopped**: the deleting part of `financing.sweep` carries no `stop` and runs in every stage of the account (`account: 'records'`); the stop `financing` stops sending and expiring only. Test: the stop set for three days, and the account `shut`: the row is gone after 24 hours. The table is `keep` at a restore (a restore must not bring back what was deleted; `transient` is the restore's own rows only, `docs/HOWTO.md`). `forgetApplicant(ctx, customerId)` clears the customer link of closed applications. No score and no reason is stored. Closed applications without a sale lose their customer link after a set number of days (default 90, 30 to 365).
- **Q53.26 Income.** Record type `sale_income` over `rt_sale_income`; one row per source and kind (unique). Expected income by the formula and the example of design 4.2 (6,767.36). Realised income is entered with its source once.
- **Q53.27 Once in the result.** `saleIncome(ctx, saleIds)` (at most 200 ids) is the only function that reports it; a test compares it with the rows. No code of this track calls `addUnitCost`, so no income stands among the unit's costs; a test over the source holds that (11.04).
- **Q53.28 Hidden on every way out.** For a role without the right to read `sale_income`, and for a portal customer, a public link and the website, no amount of commission, funding rate or income appears in any answer, PDF, e-mail, export, total, search or assistant output (11.04).
- **Q53.29 Stand-in** `lender_demo`: approves, declines, asks, is silent, answers twice, answers late, loses the answer after accepting; chosen by the amount. It exists only outside production or with `LENDER_SOURCE=fixture`.
- **Q53.30 Documents**: `docs/THREAT_MODEL.md` (the open route, personal data), `docs/RUNBOOK.md` (a supplier is down), `docs/HOWTO.md` ("Add a lender").
- **Q53.31 Screens.** Application: list by state, send, open the lender's page, expiry, withdraw; after a change of price it says that a new one is needed. Income, only for who may read `sale_income`: expected and realised per sale and lender, entering what came, rules. Both also stand on the sale as panels (`financing_application`, `sale_income`), absent for who may not read the type. The restore kinds of design section 3 hold for the tables; after a restore no sealed row is back.
- **Q53.32 Roles of the module.** `sale_money_manager` (`admins`), `sale_money_seller` and `sale_money_income` (`choose`) as in design 3.1, with rules for the types of this track; no member gets one but by the rules of part 48, and the role set `seller` of the packs names `sale_money.sale_money_seller`. A seller with that role and nothing else finds no trace of `sale_income`.
- **Q53.33 The packs' sections are connected.** `ports/pack.ts` (TFIN1) calls part 48's `packSection(ctx, 'financing', { classKey })` and `packSections(ctx, 'financing')`, for the whole part. Test in a company with `vehicles` active and `boats` offered: the starting plans of both, the active pack first; the programmes and hidden milestones of a boat come from the pack `boats`, those of a car from `vehicles`; without a pack the neutral value; still no offer from a plan nobody published.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). `saleSuppliers.read` is `records` (a supplier's answer is taken in); `financing.expire` waits, so no application expires by our clock while the account is not open; `financing.sweep` goes on deleting sealed rows past their time. Test: the account goes `restricted`, then `shut`, then open again; an answer that comes while `shut` is stored; an application past its day is not expired until the account is open.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN3 hidden income | 0 numbers found over all ways out | `pnpm test packages/server/test/sale-money/hidden.test.ts` |
| KFN4 kills and lost answers at each point | 0 applications sent twice in 1,000 runs | `pnpm test packages/server/test/financing/sending.test.ts` |
| Sealed rows past their time | 0 after one round of the sweep | the same suite |
| Sweeps over 5,000 tenants, 50 active | one round under 60 s, no query over 50 ms | `pnpm kpi:sale-money --scale` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys are off.

## Independent review

S11, on **Fable at high effort** (`COORDINATION.md` section 13, point 1): an open route that names a tenant's record, personal data, and income hidden by rights.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: adds `packages/server/src/financing/applications.ts` and `packages/server/src/sale-money/income.ts`. `packages/blocks/src/contract.ts`: more members under `financing`. With a `- CONTRACT` line in `docs/DECISIONS.md`.

## Out of scope

A real lender (each is a later step of its own once the contract exists: a connector file, its recorded answers, a feature key); credit reports; paying out by us; signing the loan agreement (the lender does it, or TSAL4).

## Decisions taken by default

- The lender's own page is preferred to typing personal data into our app.
- Declined applications stay visible with their state only.
- Realised income is typed or confirmed by a person; it is never booked by this track. The bill to the lender is an ordinary invoice.

## What this track uses of part 48

The purpose `lender` of the section `suppliers` (TIP1), `packSection` and `packSections` (TIP4), `unitType` and the field `unit` (TIP2), the module `sale_money` with its types and roles (TIP8), panels on the sale (TIP14). The adapters are ours and do not wait for TIP7. S01 and S02 use nothing of it. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Application: list, page, send, follow, withdraw | `records.*`, `financing.applications.*` | S09 |
| Income and its rules | `financing.income.*` | S10 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01 to S04 (S02 and S04 beside the others); S05 after S03, S04; S06, S07; S08; S09 after S05; S10 after S07; S11; S12.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN2S01 | Suppliers of a sale | build | Q53.20: 5308, 5309, route, job, limiter, the stop. `pnpm test packages/server/test/sale-suppliers`, `pnpm check` | opus, high | opus, high | Q53.20 |
| TFIN2S02 | States | build | `nextState` with a full table. `pnpm test packages/server/test/financing/states.test.ts` | sonnet, medium | opus, high | Q53.22 |
| TFIN2S03 | Record types and tables | build | 5305, 5306, 5307, 5310, the types and roles in the module, factories, matrix, `composeStack` with and without `unit`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q53.21, Q53.26, Q53.32 |
| TFIN2S04 | Adapter, stand-in, the packs' sections | build | `LenderAdapter`, `lender_demo` with all its behaviours; `ports/pack.ts` connected, `pack.test.ts` with two packs. The financing suite | sonnet, medium | opus, high | Q53.29, Q53.33 |
| TFIN2S05 | Sending and following | build | submit, refresh, withdraw, expiry, KFN4. `sending.test.ts`; the account rule | opus, high | opus, high | Q53.22, Q53.23, Q53.24 |
| TFIN2S06 | Personal data | build | Sealed row, sweep, `forgetApplicant`, a test that searches logs, audit and events. The financing suite | opus, high | opus, high | Q53.25 |
| TFIN2S07 | Income | build | Rules, expectation, realised, `saleIncome`. `pnpm test packages/server/test/sale-money` | opus, high | opus, high | Q53.26, Q53.27 |
| TFIN2S08 | Hidden on every way out | test | KFN3, attack cases 1, 3, 4, 5, 8. `hidden.test.ts` | opus, high | opus, high | Q53.28 |
| TFIN2S09 | Screen: application | build | Record pages, block `financing.application` and its panel. One path in `e2e/financing.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.31, Q53.22 |
| TFIN2S10 | Screen: income | build | Block `financing.income` and its panel; a test that it is absent without the right. Component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q53.31, Q53.28 |
| TFIN2S11 | Independent review | review | Design section 5, cases 1, 3, 4, 5, 8; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN2S11` | opus, high | **fable, high** | all |
| TFIN2S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; Q53.30; `tools/kpi/sale-money.mjs` with its scale run | sonnet, medium | sonnet, medium | Q53.30 and all |
