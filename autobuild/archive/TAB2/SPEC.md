# Spec of track TAB2: the figures

Part 43, tests of everything (`docs/REQUIREMENTS.md` section 17: a test "measures each version by figures set beforehand [...] For what is sold, the figure is revenue."). Design: `docs/design/part-43.md`; **read sections 3, 4, 5.2 to 5.4, 6, 7.2 to
7.6 and 8 of it, nothing else.** Branch `claude/final-build-tab2`. Needs TAB1 and TAB7 in `main`. Migrations 4310 to 4319. Steps `TAB2S01` to `TAB2S12`.

After this track an open test has figures and a verdict that is up to date within five minutes, and the platform knows for the first time what each company paid.

## Where the track starts

- From TAB1: the ticks `tick.ts` and `tenant-tick.ts` with an empty list of steps (this track adds its file and one line to each), tables `experiments`, `experiment_units` (`due_at`, `goals_done`), the kinds with `goals` and `measure`, `openTests`, the stores, `purgeUnits`. From TAB7: `verdictOf`, `verdictOfRates`, `leadOf`, `forecast`. **All rules are there; this track feeds them.**
- `packages/server/src/billing/events.ts`: `onBillingEvent` handles six Stripe events once per event id (`billing_event_once`), and `invoice.paid` only ends a past-due state. **No amount is stored anywhere.** The mark "once" is written before the work, so a process killed in
  between loses that event: revenue may not depend on it (Q43.205).
- Rates: `platformApi().fx_rates_on('ecb', day)`, `convertAmount` and `currencyDigits` of `@erp/money`; never a JavaScript number for a rate. Rows of `platform.signups` name `user_id` and `tenant_id`.
- Fleet tick: `packages/server-admin/src/fleet/tick.ts` (`FleetPart`, closed list `FleetPartName`), cursors and leases in `fleet/cursors.ts`; an admin cron route gives at most 12 seconds, the staff worker ticks every 30 seconds with 20.
- Tenant jobs: `defineJob`, `defineSchedule` (`@erp/jobs`); a schedule queues one job per tenant that has the job's feature.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange` (audit row and outbox entry in one
  transaction); ids from `newId()`; times in UTC; money in minor units with a currency code; conditions are JSON, never code; no
  `eval`. No SQL names a platform table and a tenant table together: they may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, never edited after it was applied. A tenant table
  starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a row
  factory in `packages/db/test/tenant-rows.ts` and its rights in `packages/db/test/client-role.extras.json`. A platform table that names a tenant goes
  into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the deletion of a tenant (`procedures/delete.ts`).
- A definer function in `platform_api`: `security definer set search_path = pg_catalog, platform, pg_temp`, every type and table with its
  schema, arguments `p_…`, rights by name; the interface and wrapper in `packages/db/src/{contract,platform-api}.ts`; an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`; the list of `packages/db/test/contract/platform-api.test.ts` (frozen: clause and reason
  to `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. New feature keys start off. Built-in text comes from a
  catalog. No screen is built. A job ends within 20 seconds; longer work is done in slices. Every job has its isolation case.
- Nothing this track adds may stop a hosted app from starting, and no page of the app asks the test engine (signup and the billing page excepted, TAB5).
- Before writing a piece that is not specific to this product, look for an installed or maintained package (MIT, Apache-2.0, BSD, ISC, Unlicense,
  PostgreSQL). Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this spec in one package with tests
  named: Sonnet, medium. A step on the database, on concurrency or across packages, or one that failed once: Opus, high. A review: an agent that did not
  see the work, Opus, high. **Review F**: Fable, high, before the merge, only while the account's Fable usage of the week is under 70 %; above that it
  runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track.
  Start the database with `pg_ctlcluster 16 main start`. The clock is an argument in every function that decides by time.
## Requirements

**Q43.201 Tables.** `4310_experiment_totals.sql`, `4311_tenant_experiment_totals.sql`, `4312_revenue_entries.sql` as in design 6; function `revenue_put(p_rows)`: inserts, `on conflict do nothing`, at most 500 rows, refuses a malformed row as a whole.

**Q43.202 Results of units.** A unit's goals are read in the order of `afterHours`; `due_at` is the time of the next one. A tick takes at most 500 due units of a test (`for update skip locked`), asks the kind's `measure`, and in **one transaction** adds
each value to the totals of its goal, stage and version and moves `goals_done` and `due_at` on. So a unit counts once, whatever is killed. A value of null is asked again after 6 hours, at most 7 days; then the goal is `missing` for that unit, counted in the report and not in the
totals. More than 2 % missing: no winner is named, alert `experiment_figures_missing`. A unit with `counted = false` is never measured. A result belongs to the version in the unit's row (the drawn one), also when the unit was given `a` for a refusal. Amounts are cut at `capMinor`; for a goal of measure `amount` the same transaction adds the value cut at `uncutCapMinor` to the second total, `<goal>:uncut`.

**Q43.203 Totals handed in.** `putPlatformTotals` and `putTenantTotals`: all rows of a source are set in one transaction; a lower `seq` changes nothing; a goal, stage or version the test does not have refuses the call, and so does an `amount` without its `<goal>:uncut` rows.

**Q43.204 The verdict on a schedule.** Per open test at most every five minutes, only when totals changed: sums over sources, `verdictOf` or `verdictOfRates` (goal of measure `rate`), stored as an event when it changed. The counts per stage at 200, 400, 800, … units are kept as events for the check of the split. `complete` is true when intake is over and no counted unit is
due any more. `reportOf` answers `TestReport` (design 7.4) with both leads and `leadsDiffer` and works for `watchedBy: 'kind'` too. In this track a verdict moves nothing: TAB3 acts on it. If TAB3 is already in `main`, step S10 runs its KTB 7 and KTB 8 again with real figures.

**Q43.205 What a company paid.** From `invoice.paid` for invoices of a subscription known to `auth.subscription`: one entry per invoice line: the line's amount after its discounts, without tax, times paid divided by total of the invoice (balance and credits lower it),
rounded so that the lines add up; the period of the line. From `charge.refunded`: one entry per refund and line, negative, without its share of tax. From `charge.dispute.funds_withdrawn` the same as a refund, and `charge.dispute.funds_reinstated` puts it back. `revenue_put` is called **before** `billing_event_once`, because it is safe to repeat. An invoice of another kind (advertising
budgets, TADY) is no subscription revenue. Each entry copies `user_id` and `created_at` of the tenant's signup (`signed_up_at`): when a tenant is deleted its signup is deleted too (`procedures/delete.ts`), and its revenue must still count in the test. A daily part sets `user_id` null 400 days after `paid_at`. A daily part reads the invoices, refunds and disputes of the last 3 days from Stripe and puts what is missing; `pnpm billing:revenue --from <date>` does the same for the past. Check field names against Stripe's documentation of the pinned API
version if it can be reached; else keep the stand-in and name the open check in the report.

**Q43.206 Revenue as a goal.** `measureRevenue(platform, goal, units)`: for a **person** (unit `user:<id>`) the entries with that `user_id` whose `signed_up_at` is at or after the unit's `seen_at`, so that companies the person had before do not count; for a **company** (unit is a tenant id) the entries of that tenant. Of each entry the part of its
period that lies in the goal's time after `seen_at`, by days; converted into the goal's currency at the ECB rate of the day of payment; whole minor units at the end. No entry: 0. No rate: null (asked again). A refund or dispute after a unit was measured changes nothing any more; `TestReport` names the day up to which revenue is settled
(`settledUntil`). Goal `revenue_60d`: `amount`, `afterHours` = 60 days plus the longest trial among the versions. Beside it, shown only: `signed_up`
(a workspace within 7 days) and `paid` (an entry above 0). An amount paid for a year counts 60 of 365 days.

**Q43.207 Baseline, spread, forecast.** `baselineOf(kind, subject)`: mean, spread, the 90th percentile of the amounts that are not zero (the cap), the 99th (`uncutCapMinor`) with the mean of the amounts cut there (`uncutBaseline`) and units per day from the units of the last 180 days of ended tests of the kind and, for signups, from `platform.signups` of the last 180 days. Fewer than 50: the
mean of what there is, and the forecast says `little_history`; without any paying company the caps are 20 and 100 seats at the price in use for the goal's time, and both baselines come from the price of one seat and the share expected to pay. `forecast` is stored when a test starts and answered by the procedure for a draft.

**Q43.208 The ticks.** `figures.ts` in each home, one line in the list of steps of TAB1's `tick.ts` and `tenant-tick.ts`, in the order of design 7.6. The tenant job ends after one query when no test is open. `tickTenantTest` does one
test. Each tick ends within its budget and goes on where it stopped. Old units are deleted (`purgeUnits`).

**Q43.209 Staff.** Procedures `experiments.report` and `experiments.forecast` (`experiments.read`). For a tenant's test the figures are read in the tenant.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KTB 10 revenue stored against generated invoices (months, years, seats changed in the middle, discounts, tax, balances, part refunds, disputes lost and won, a deleted tenant, a person with an older company, two currencies), with events repeated, out of order and missing | equal to the minor unit in 1,000 histories | `node tools/kpi/experiments.mjs --only KTB10 --gate` |
| KTB 4 the ticks at 5,000 tenants, 10,000 tenant tests, 200 platform tests, 10 million units | platform tick ≤ 2 s; tenant tick p95 ≤ 1 s; one hourly round of all tenants ≤ 15 min with two workers | `… --only KTB4 --part tick --gate` |
| Results counted twice or lost with killed ticks and two at once | 0 in 1,000 histories | `… --only KTB2 --part results --gate` |
| KB3 billing notices; K1 | as before; pass | `pnpm kpi:billing --gate`, `pnpm kpi:k1 --gate` |

## What changes for people using the app

Nothing.

## Frozen clauses changed

`packages/db/test/contract/platform-api.test.ts`: `revenue_put` is added. Reason: the webhook runs in the client process.

## Out of scope

Dropping, applying, returning, alerts of a verdict (TAB3); goals of sites and advertisements (TWS6, TADX); a revenue report for staff; prices (part 42).

## Decisions taken by default

Revenue without tax, spread over the days it pays for (design D7). Payments outside Stripe do not count. Tenants made by staff have no unit and do not count.

## Screens for later

The figures inside *One test*: `experiments.report`, `experiments.forecast`.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAB2S01 | Stories first | test | 25 generated invoice stories with the right entries, 15 stories of units and totals, worked out by hand; protected | Opus high | Opus high | Q43.202 to Q43.206 |
| TAB2S02 | Tables and function | build | 4310 to 4312, lists, wrapper, isolation input | Opus high | with S09 | Q43.201 |
| TAB2S03 | Results of units | build | `packages/server/src/experiments/measure.ts`, both homes | Opus high | Opus high | Q43.202 |
| TAB2S04 | Totals handed in, verdict, report | build | `totals.ts`, `report.ts` | Opus high | Opus high; `putTenantTotals` with S09 | Q43.203, Q43.204 |
| TAB2S05 | Revenue from Stripe | build | `billing/revenue.ts`, `billing/events.ts`, the daily part, the command | Opus high | Opus high (money figures; nothing is charged) | Q43.205 |
| TAB2S06 | Revenue as a goal, baseline, forecast | build | `goals/revenue.ts`, `baseline.ts` | Opus high | Opus high | Q43.206, Q43.207 |
| TAB2S07 | The ticks | build | `figures.ts` in both homes, isolation case with figures | Opus high | with S09 | Q43.208 |
| TAB2S08 | Staff procedures | build | contract, handlers, matrix rows | Sonnet medium | none | Q43.209 |
| TAB2S09 | Isolation and review | test, review | attack cases by an agent that did not see the work (totals and ticks with another tenant's test, `revenue_put` with another tenant); K1; then the review of S02, S04, S07 | Opus high (repairs) | **Review F** | K1 |
| TAB2S10 | KTB 10 and results with kills | test | generators, kills | Opus high | Opus high | KPIs |
| TAB2S11 | KTB 4, ticks | test | size run | Sonnet medium | none | KPIs |
| TAB2S12 | Acceptance and documents | accept | full `pnpm verify`; `ARCHITECTURE`, `RUNBOOK` "Revenue from Stripe", `HUMAN_TODO` 43-2, `DECISIONS` | Sonnet medium | none | all |
