# Spec of track T15U: US sales tax on invoices

Part 15 of `docs/plan/BUILD_ORDER.md`, work group M2, added by the country packs re-cut of 9 December
2026. The design is `docs/design/part-15.md`, section "Country packs re-cut (9 December 2026)" (R1, R2,
R4, R5 "The provider engine and waiting drafts", R7 isolation, R8); it holds the exact names and this
spec points at them. Step ids are `T15US01` to `T15US14`. Migrations: tenant
`1540_invoicing_us_tax.sql`, `1541_invoicing_tax_waits.sql`, `1542_tax_provider_accounts.sql`. No
online step. Branch `claude/final-build-t15u`. Needs: T15I (invoices and the tax-engine seam), T15J
(`determineSaleTax`), T15P (the adapter), T14U (the US pack).

Words: the *provider engine* computes the tax of an invoice of a US entity by calling the tax provider;
a *waiting draft* is an invoice whose posting was asked while the provider was unavailable: it stays a
draft and a background job retries the posting; it is never posted with a guessed or typed rate (owner,
9 December 2026, correction). The *ship-to* is the buyer's address used for the destination.

## Where the track starts

- From T15I: `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` (T15D's tables and guards), `post.ts`
  and `invoicing.documents.post`, `invoicing.documents.calculate`, `credit.ts`, the `tax-engine.ts` seam
  (`defineTaxEngine`, `taxEngineFor(pack)`; an engine returns per line the code, rate and tax rows),
  `invoicing.recalc`, the command ids, the K1 and K2 files of part 15, the template files
  `invoice.json`, `invoice_tax.json`, `product.json`, `company.json`.
- From T15K: `taxCodesAt(db, legalEntityId, day)` (pack codes), `tenant.tax_registrations` with
  `region` and scheme `us_sales_tax`. From T14K: `requirePack`, `entityPack`.
- From T15J: `determineSaleTax`. From T15P: `taxProviderAdapter()`, `TaxCalcAnswer`,
  `setTaxProviderForTests` and the fake. From T14U: the `us` pack (`US_ST`, `US_EX`, `US_NT`, tax
  classes and their provider codes, required buyer fields).
- From T02A: `defineJob`, schedules, `runJobsUntilIdle`, a K1 case per job.
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q15.130 Tables.** `1540_invoicing_us_tax.sql`: `rt_invoice` gains `buyer_line1`, `buyer_city`,
  `buyer_region`, `buyer_postal_code` (text; ship-to, copied at posting like the other buyer fields),
  `tax_state` (operational, check in `('none','waiting','failed')`, default `none`),
  `tax_calculation_ref` and `tax_transaction_ref` (system text); `rt_invoice_tax` gains
  `jurisdiction_level` (check in `('country','state','county','city','district')`),
  `jurisdiction_region`, `jurisdiction_name`, `jurisdiction_code`, `taxability_reason` (system text);
  the guard triggers are re-created with the new column lists in the same migration; the registry of
  typed tables maps the new columns. `1541_invoicing_tax_waits.sql` and `1542_tax_provider_accounts.sql`
  as design R5. Drizzle, factories, extras. `pnpm db:migrate` passes twice.
- **Q15.131 Template.** `invoice.json` gains the four ship-to fields and `tax_state`; `invoice_tax.json`
  the jurisdiction fields; `company.json` gains `address_line1`, `city`, `region`, `postal_code` if
  T15I did not add them, and `tax_exempt` (boolean, for the provider's exemption); `product.json` gains
  `tax_class` (a choice whose options are the tax classes of the packs in use, default empty: the
  pack's default for the supply). The template is sound; every column mapped.
- **Q15.132 The provider engine.** `packages/server/src/invoicing/tax-provider-engine.ts` registered
  with `defineTaxEngine('provider', …)`: `determineSaleTax` per line; lines answered `provider` go in one
  `calculate` call, made outside any transaction, for the entity's connected account; the answer becomes
  per line `tax_code` `US_ST` (or `US_EX` when the provider taxed nothing because of the class or the
  buyer's exemption) with the line's combined rate, and tax rows per jurisdiction (one `rt_invoice_tax`
  row per jurisdiction and code, its `taxable`, `tax`, rate and jurisdiction columns); lines answered
  `none` get `US_NT` and no tax; base amounts balance as T15I's KI2 requires.
- **Q15.133 Posting never guesses.** In `post.ts` (T15I's file), for an entity whose pack engine is
  `provider`: a missing ship-to field required by the pack is `VALIDATION` at its path; an
  `invalid_address` answer is `VALIDATION` `invalid_address`; `not_registered` is `VALIDATION`
  `provider_not_registered` at the line; `unavailable` leaves the invoice a draft, sets `tax_state =
  'waiting'`, writes a `tenant.invoicing_tax_waits` row with the requester and the command id, and
  answers `{ status: 'waiting_tax_provider' }` (no number taken, no rate typed anywhere). An invoice whose
  calculation is older than the provider's `expires_at` is calculated again.
- **Q15.134 Retry job.** Schedule `invoicing.taxRetry` every 300 s: waits due (`next_attempt_at`
  passed), at most 100 per run, each posted as its requester (the requester's role and the action
  `post` checked again; a lost right ends the wait as `failed`, `not_allowed`); backoff 5 minutes doubled
  up to 6 hours; after 48 attempts the wait is `failed` and event `invoicing.tax.failed` is emitted; a
  draft edited since the request ends its wait (`changed`); success clears `tax_state`. Registered in
  `registerServerJobs()`.
- **Q15.135 Transactions.** Job `invoicing.taxRecord` on `invoicing.document.posted` for provider
  invoices: `recordTransaction` with the invoice id as reference, the transaction id kept in
  `tax_transaction_ref`; for a credit note `reverseTransaction` (full or by lines); unavailable is
  retried by the job's own retry; repeat-safe.
- **Q15.136 Provider account.** Procedures `finance.taxProvider.get` (admin, read) and
  `finance.taxProvider.set` (admin, change; `{ legalEntityId, accountRef }` with `accountRef`
  `^acct_[A-Za-z0-9]{8,64}$`, only for an entity whose pack engine is `provider`, `not_provider_pack`
  otherwise), feature `finance.taxProvider` (off). An entity without an account answers
  `provider_account_missing` when posting.
- **Q15.137 Drafts and quotes.** `invoicing.recalc` never calls the provider: a provider draft keeps
  `tax_total` `null` with `taxPending: true` in `invoicing.documents.calculate`; that procedure calls
  the provider only with `quote: true`, at most `ctx.limits['finance.taxQuotesPerDay'] ?? 2000` per
  tenant per UTC day (`VALIDATION` `too_many`).
- **Q15.138 Workflows.** The workflow step `invoicing.post` (T15W, if merged) treats
  `waiting_tax_provider` as a successful step whose output says so; otherwise T15W's own spec takes the
  line.
- **Q15.139 Isolation and permissions.** K1 cases of design R7 (both jobs; waits and accounts read and
  written only through the tenant's database; a retried posting runs as its requester in the
  requester's tenant); K2: `finance.taxProvider.*` need `customize`; posting a provider invoice needs the
  action `post` at the request and again at the retry.
- **Q15.140 Documents.** `docs/ARCHITECTURE.md` (US sales tax on invoices), `docs/RUNBOOK.md` (waiting
  drafts, failed waits, a missing account), `docs/HUMAN_TODO.md` (design R8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KU1 US invoices | 100 % of the posting cases; an unavailable provider never yields a posted invoice; every waiting draft posts after recovery | `pnpm test packages/server/test/invoicing/us-tax` |
| KI2 balanced base amounts | holds for provider invoices | `pnpm test packages/server/test/invoicing` |
| K1 isolation leaks | 0; two jobs, two tables, two procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 with the three migrations | `pnpm kpi:k4 --gate` |

## What changes for people using the app

With the US pack applied and `finance.taxProvider` on: a US company's invoices get the sales tax of the
buyer's state, county and city from Stripe Tax; when Stripe Tax cannot be reached, "Post" answers that
the invoice waits for the tax and it is posted by itself once the provider answers; nobody types a tax
rate.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (`tenant.invoicing_tax_waits` and `tenant.tax_provider_accounts` grants) | T15US01 |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` (the retry job posts through the requester's store) | T15US05 |

With a `- CONTRACT` line each and the review report of the step naming the file.

## Out of scope

- Connect onboarding of a tenant's Stripe account (a later track with mockups). Exemption certificates.
- The jurisdiction report (T15R) and nexus tracking (T15N). Filing.

## Decisions taken by default

- One provider call per invoice, outside the posting transaction, like the VIES check (part 15 D13).
- The rate on each posted line is the provider's answer, stored with the invoice; a credit note reuses
  the credited invoice's stored figures and reverses the provider transaction.
- A waiting draft keeps its place: the number is taken only when the retry posts it.

## Screens for later

| Step | What the screen must do | API procedures |
| --- | --- | --- |
| T15U (new) | On the invoice page: the "waiting for sales tax" state with the next attempt, the jurisdiction breakdown of a posted US invoice; ship-to fields on the invoice and company forms; the tax class on the product form | records procedures, `invoicing.documents.calculate` (`quote`), `invoicing.documents.post` |
| T15U (new) | In Settings, Tax: the company's Stripe account id and its status | `finance.taxProvider.get`, `finance.taxProvider.set` |

## Step outline

Tier and effort are suggestions. T15US01, T15US04, T15US05, T15US07 and T15US09 add tenant tables, post
as a stored principal or decide rights; their review is by Fable at `high`, an agent that did not see
the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15US01 | Tables | build | `1540` to `1542`, triggers re-created, registry lines, Drizzle, factories, extras, guard cases as the client role, tenancy.md §1.4 with its record line. Proven by `pnpm db:migrate` (twice), `pnpm test packages/db`, `pnpm test packages/records` | opus, high | fable, high | Q15.130 |
| T15US02 | Template fields | build | The fields of Q15.131; the template test. Proven by `pnpm test packages/server/test/crm-template.test.ts`, `pnpm seed:templates` | sonnet, high | opus, medium | Q15.131 |
| T15US03 | Provider engine | build | `tax-provider-engine.ts`, its registration, `us-tax/engine.test.ts` (fake: three states, exempt class, export, no registration, mixed lines, balances). Proven by the test | opus, high | opus, high | Q15.132 |
| T15US04 | Posting refusals and waits | build | The provider path in `post.ts`, `us-tax/post.test.ts` (each refusal, unavailable → waiting draft, expired calculation). Proven by the test | opus, high | fable, high | Q15.133 |
| T15US05 | Retry job | build | `tax-retry.ts`, the schedule, permissions.md §6.1/§6.2 and the allow list with its record line; `us-tax/retry.test.ts` (recovery after n failures, lost right, edited draft, 48 attempts). Proven by the test | opus, high | fable, high | Q15.134 |
| T15US06 | Transactions | build | `tax-record.ts`, the job, credit-note reversal, tests. Proven by `pnpm test packages/server/test/invoicing/us-tax/record.test.ts` | opus, high | opus, medium | Q15.135 |
| T15US07 | Provider account | build | The two procedures, contract, schemas, feature key, isolation inputs, tests. Proven by `pnpm test packages/server/test/finance/tax-provider.test.ts` | sonnet, high | fable, high | Q15.136 |
| T15US08 | Drafts and quotes | build | The `taxPending` answer, `quote`, the daily cap, tests. Proven by `pnpm test packages/server/test/invoicing/us-tax/calculate.test.ts` | sonnet, high | opus, medium | Q15.137, Q15.138 |
| T15US09 | Isolation and matrix | test | K1 cases of R7 (both jobs), K2 cases. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q15.139 |
| T15US10 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q15.130 to Q15.139 |
| T15US11 | Integration | integrate | A US entity with the `us` pack applied, two registrations, invoices to taxed, untaxed and foreign buyers, the provider down then back, a credit note; through the API; repairs. Proven by `pnpm verify` | opus, high | opus, high | all |
| T15US12 | Upgrade measurement | test | `pnpm kpi:k4 --gate` with the three migrations; result in the report | sonnet, medium | none | Q15.130 |
| T15US13 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KU1, KI2 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T15US14 | Documents | docs | The lines of Q15.140. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.140 |

Order: T15US01 first; T15US02 after it; T15US03 after T15US02; T15US04 after T15US03; T15US05 and
T15US06 after T15US04; T15US07 after T15US01; T15US08 after T15US03; T15US09 after T15US05 to T15US08;
then T15US10 to T15US14 in order.
