# Spec of track T06D: AI use beyond the allowance is billed

The usage part of work group F16 of `docs/plan/ROADMAP.md` ("limits by usage"), fourth track of
part 6 of `docs/plan/BUILD_ORDER.md`. The design is `docs/design/part-06.md` (sections 2.1, 3.4,
4.4, 5.4, 6, 8; the parts headed T06D). Where this spec names a table, a function or a file
without its full shape, the shape is in that design. Requirement ids are `Q6.49` to `Q6.53`;
step ids `T06DS01` and so on; migrations `0670` to `0679` (one is used: platform
`0670_billing_meter.sql`). No online step.

## Where the track starts

- The track needs T06B and T06C, both merged (and through them T01A, T01C and T02A).
- From T06C: the limit key `ai.tokens_month` and its quota in
  `packages/server/src/limits/quota.ts` (a tenant at its allowance is refused `ai.ask` with
  `QUOTA_EXCEEDED` in `enforce` mode); `packages/config/src/fair-use.ts`; `limits.status` and
  the view `apps/client/src/views/settings/usage.tsx`; `platform_api.usage_now`.
- From T06B: `platform_api.billing_state`; `packages/server/src/billing/stripe.ts` with the
  subscription calls; `tools/stripe-mock/server.mjs` with subscription update; `plans.setLimit`
  for staff; the `jobs` list of `packages/server/src/cron.ts` holds `billingAdvanceJob()`.
- `platform.usage_daily` holds `ai_tokens` per tenant and day, added when each AI request ends.
- No Stripe account exists; the mock has no meter.

## Requirements

- **Q6.49 The data.** Platform `0670` creates `platform.meter_reports` and the functions
  `meter_due` and `meter_reported` of design 3.4. `meter_due` lists a tenant only when its
  limits hold `ai.overage` = 1 and `ai.tokens_month`, its state is `active` or `past_due`, it
  has a subscription, and its use of the month beyond the allowance is above what was reported.
  `meter_reported` never lowers the stored value. `docs/contracts/tenancy.md` §3 lists both.
- **Q6.50 The Stripe calls.** `reportMeterEvent` and `ensureMeteredItem` exist in
  `packages/server/src/billing/stripe.ts`; the mock answers `POST /v1/billing/meter_events`
  (dropping a repeated `identifier`) and `POST /v1/subscription_items`, and lists what it got
  at `GET /mock/meter-events`. The builder checks both calls of design section 8 against
  Stripe's documentation if it can be reached; otherwise the mock stays as written and the line
  of design section 8 goes into `docs/HUMAN_TODO.md`.
- **Q6.51 The report.** `meterReportJob()` runs in the `jobs` list at most once an hour. For
  each due row it makes sure the subscription has the metered price with lookup key `<plan
  key>.ai`, sends one event `ai_tokens` with the units not yet reported and the identifier
  `<tenant id>:<month>:<reported before>`, then stores the new total. Run any number of times,
  with a crash at any point, Stripe's sum for a tenant and month equals the use beyond the
  allowance, and no unit is counted twice. A tenant's use goes to that tenant's customer only.
  A plan without the metered price is skipped and logged (`meter.no_price`), not failed.
- **Q6.52 Billed instead of stopped.** The limit key `ai.overage` (default 0) is in
  `packages/config/src/fair-use.ts`. A tenant with `ai.overage` = 1 and state `active` is not
  refused at `ai.tokens_month`; in any other state, and without the key, it is. `limits.status` says `billedBeyond` for that item and `usage.daily` gives what was reported for the month; showing them in the usage views is deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q6.53 Documents.** As listed in step T06DS05.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KM1 metering | 100 tenants over their allowance, the job run 20 times with 5 crashes: the mock's sum per tenant = use beyond the allowance; 0 units twice; 0 units for a tenant without `ai.overage` | `pnpm kpi:meter --gate` |
| K1 isolation leaks | 0; `meter_due` and `meter_reported` in the platform-function cases | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed requests | `pnpm kpi:k4 --gate` |
| K3, K5 to K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

`pnpm kpi:meter` is `tools/kpi/meter.mjs`; it writes KM1 into `autobuild/kpi.json` and
`docs/KPI_LOG.md` and is suite `kpi:meter` of `tools/accept/suites.json`.

## What changes for people using the app

Nothing until staff set `ai.overage` to 1 on a plan or a tenant. Such a tenant is no longer
stopped at its monthly AI allowance; Settings → Usage says that further use is billed.

## Frozen clauses changed

Design section 6, row T06D: `docs/contracts/tenancy.md` §3 gains `meter_due` and
`meter_reported` (step T06DS01), with the function list of
`packages/db/test/contract/platform-api.test.ts` if it has one; `pnpm contract:record`, the
record line and the review.

## Out of scope

Metering of API calls, webhooks and email (part 9); prices; invoices; a meter for anything but
AI tokens.

## Decisions taken by default

- Whether use is billed is a limit key, not a plan column, so staff can set it per tenant.
- The month is the calendar month in UTC, as the quota's.
- Use is reported hourly, not per request.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T06DS03 | Client usage view shows `billedBeyond` for an item; staff usage view shows the metered amounts reported for the month | `limits.status`, admin `usage.daily` |

## Step outline

Tier and effort are suggestions. Steps are in the order of what they depend on. The track
changes nothing in isolation, sign-in or permissions, so no step is reviewed by Fable. No step
is a design step.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T06DS01 | The meter table, the functions, the Stripe calls | build | Platform `0670_billing_meter.sql`, `PlatformApi`, extras, `reportMeterEvent`, `ensureMeteredItem`, the mock's endpoints, the documentation check of Q6.50, `tenancy.md` §3 with its record line, tests of both functions. Proven by `pnpm db:migrate`, `pnpm test packages/server/test/billing/meter.test.ts`, `pnpm test:contract` | opus, medium | opus, high | Q6.49, Q6.50 |
| T06DS02 | The report job and the lifted stop | build | `packages/server/src/billing/meter-job.ts` in the `jobs` list, `ai.overage` in `fair-use.ts` and in `quota.ts`, tests (repeat, crash between send and store, no price, a tenant without the key, a tenant that is `restricted`), the platform-function isolation cases. Proven by `pnpm test packages/server/test/billing/meter.test.ts`, `pnpm test packages/server/test/limits`, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q6.51, Q6.52 |
| T06DS03 | Procedures and measurement | build | `billedBeyond` in `limits.status`, `meter` in the staff procedure `usage.daily`, `tools/kpi/meter.mjs` (`pnpm kpi:meter`, suite `kpi:meter`). Proven by `pnpm kpi:meter --gate`, `pnpm test packages/server/test/limits`, `pnpm kpi:k2 --gate` | opus, medium | none | Q6.52, KM1 |
| T06DS04 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:meter --strict`, then `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T06DS05 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (metering), `docs/RUNBOOK.md` (switching billed use on for a plan, reading what was reported), `docs/HUMAN_TODO.md` (design section 8, row T06D), `docs/BUILD_REPORT.md` | sonnet, high | none | Q6.53 |

Order and dependencies: each step needs the one before it.

No later track needs this track. Files where another track of part 6 also adds lines: design 10.7.
