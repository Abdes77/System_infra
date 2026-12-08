# Spec of track T11C: service credits

Work group S8 of `docs/plan/ROADMAP.md` (the service-credit item), part 11 of
`docs/plan/BUILD_ORDER.md`. The design is `docs/design/part-11.md`: sections 2.25, 3.3, 4.3, 5
(T11C), 8, 10. Requirement ids `Q11.30` to `Q11.39`; step ids `T11CS01` and so on; platform
migration `1105`. Branch `claude/final-build-t11c`. This track needs no other track and starts at
once.

The owner decided (`docs/REQUIREMENTS.md` section 8, B3 and B7): 99.9 % availability is promised
in contracts from launch, with service credits when it is missed; the credit for one month is
capped at that month's fee; availability is measured from outside (Better Stack, checklist item
12.12). The roadmap: credits are worked out each month from the measured uptime and applied to
the next invoices.

## Where the track starts

- `main` holds the MVP and track T00.
- Stripe: `packages/server/src/billing/stripe.ts` (`stripeClient()`, `usesStripeMock()`),
  `store.ts` (`customerOfTenant`, the organization's `stripe_customer_id`); the local stand-in
  `tools/stripe-mock/server.mjs` answers prices, checkout and portal sessions, nothing for
  invoices or balances. Track T06B (prepared) also extends the stand-in and the billing files:
  merge by keeping both sides.
- No uptime figure is stored anywhere. `tools/uptime/monitors.json` (track T01C) lists the
  monitors to create at Better Stack by hand.
- Staff permissions are constants in `packages/api-contract-admin/src/roles.ts`; the K2 staff
  matrix covers every staff procedure.

## Requirements

- **Q11.30 Tables.** `1105_service_credits.sql` creates `platform.uptime_months`,
  `platform.credit_schedule` (with the three default bands) and `platform.service_credits`
  exactly as design 3.3.
- **Q11.31 Uptime source.** `uptimeSource()` (`packages/server-admin/src/credits/uptime.ts`)
  reads a month's availability from Better Stack (`BETTERSTACK_API_TOKEN`,
  `BETTERSTACK_MONITOR_IDS`; the lowest availability of the listed monitors) or from
  `UPTIME_SOURCE=file:<path>` (JSON `{ "YYYY-MM": <percent> }`); with neither, staff type the
  figure (`credits.setUptime`). The Better Stack call is written from memory: the builder checks
  Better Stack's API documentation if it can be reached, otherwise keeps the code behind the
  file stand-in and the line of design section 8.
- **Q11.32 Computing.** `computeCredits(month)`: for every tenant with a Stripe customer, the fee
  is the sum, excluding tax, of its `paid` invoices created in that month (UTC); the credit is
  `floor(fee × pct / 100)` with `pct` the largest `credit_pct` of the bands whose `below_pct` is
  above the availability, never more than the fee; rows `computed` or `none` (fee 0 or
  availability at or above every band). A recomputation changes only rows that are neither
  `applied` nor `waived`. Tests cover each band edge (99.9 exactly gives nothing), a cap, two
  currencies, a tenant without a customer.
- **Q11.33 Applying.** `applyCredits(month, actor)` creates for each `computed` row with a credit
  a Stripe customer balance transaction of minus the credit, idempotency key
  `credit:<tenant id>:<YYYY-MM>`, description "Service credit <YYYY-MM>", metadata tenant id and
  month; stores the transaction id, `applied_at`, `applied_by`; a failure leaves the row
  `computed` and is reported. Running it twice credits once. The stand-in answers `GET
  /v1/invoices` and `POST /v1/customers/:id/balance_transactions` and honours the idempotency
  key.
- **Q11.34 The monthly run.** `runMonthlyCredits(now)` computes last month on day 2 or later if
  not computed, and applies it on day 5 or later unless `held`; it is idempotent. `pnpm
  credits:run [--month YYYY-MM] [--apply]` (`tools/credits/run.mjs`) runs the same. (The daily
  call comes with track T11D.)
- **Q11.35 Staff procedures.** The nine `credits.*` procedures of design 4.3 with their inputs,
  outputs and permissions; permissions `credits.read` (owner, support) and `credits.manage`
  (owner) in `roles.ts`; every write leaves a staff audit row.
- **Q11.36 Staff page.** `apps/admin/src/routes/credits`: the months, one month's tenants, the
  schedule, the buttons for the `credits.manage` actions; text from the catalog; logical
  directions; a browser test against the stand-in.
- **Q11.37 Permissions proved.** K2 rows for the nine procedures (owner, support, no session).
- **Q11.38 Documents.** `docs/ARCHITECTURE.md` (sections 12, 13), `docs/RUNBOOK.md` (the monthly
  credits, a held month, a waived tenant), `docs/HUMAN_TODO.md` (design section 8, T11C),
  `docs/BUILD_REPORT.md`; added lines only.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K2 permission matrix | 100 %, the nine `credits.*` procedures included | `pnpm kpi:k2 --gate` |
| K1 isolation leaks | 0 | `pnpm kpi:k1 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5 to K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass | `pnpm test:e2e` |

## What changes for people using the app

A customer whose month fell below 99.9 % sees "Service credit <month>" taken off its next invoice.
Staff get the page Service credits.

## Frozen clauses changed

None. If a frozen test fails because of the new permissions, it is changed under its own record
line and reviewed.

## Out of scope

- The daily automatic call (track T11D's fleet tick calls `runMonthlyCredits`).
- Drafting the terms of service (checklist item 12.3); credits for anything but availability.
- Refunds in money; credits for tenants without a Stripe customer.

## Decisions taken by default

- The bands 99.9 → 10 %, 99.0 → 25 %, 95.0 → 50 % until the owner's terms say otherwise
  (`docs/HUMAN_TODO.md`, item 12.3).
- A month's fee is what Stripe invoiced and was paid in that month, without tax.
- Availability is one figure for all tenants: the platform is one deployment.
- Credits are applied automatically on day 5 unless held; staff can apply earlier.
- `service_credits` rows have no foreign key and outlive a deleted tenant (the owner's financial
  record).

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T11CS01 | Tables and uptime source | build | `1105`; `uptime.ts` with the Better Stack and file sources; tests. Proven by `pnpm db:migrate`, `pnpm test packages/server-admin/test/credits` | opus, medium | none | Q11.30, Q11.31 |
| T11CS02 | Compute, apply, monthly run | build | `compute.ts`, `apply.ts`, `run.ts`, `pnpm credits:run`, the stand-in routes; tests of Q11.32 to Q11.34. Proven by `pnpm test packages/server-admin/test/credits` | opus, high | opus, high (money) | Q11.32 to Q11.34 |
| T11CS03 | Staff procedures, permissions and page | build | The nine procedures, two permissions, K2 rows, `apps/admin/src/routes/credits`, components in `packages/blocks-staff`, `e2e/admin/credits.spec.ts`. Proven by `pnpm kpi:k2 --gate`, `pnpm test:e2e` | opus, medium | fable, high (permissions) | Q11.35 to Q11.37 |
| T11CS04 | Integration | build | A whole month end to end against the stand-in (file uptime, three tenants, one capped, one without customer, apply twice); the stack's admin cron untouched. Proven by `pnpm test packages/server-admin/test/credits/month.test.ts` | opus, medium | none | Q11.32 to Q11.34 |
| T11CS05 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T11CS06 | Documents | docs | Q11.38 | sonnet, high | none | Q11.38 |

Order: T11CS02 needs T11CS01; T11CS03 needs T11CS02; T11CS04 after T11CS03.
