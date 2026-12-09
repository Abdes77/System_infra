# Spec of track T15K: tax setup

Part 15 of `docs/plan/BUILD_ORDER.md`, the tenant side of the tax interface of work group L2 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-15.md` (D11, D13, sections 3.1, 4.5, 5,
6, 8, 9, 10 "Tax"); it holds the exact names and this spec points at them. Step ids are
`T15KS01` to `T15KS11`. Migrations: tenant `1500_tax_codes.sql`, `1501_tax_registrations.sql`,
`1502_tax_vat_checks.sql`. No online step. Branch `claude/final-build-t15k`. Needs: T14E (legal
entities), T15T (`@erp/tax`), T15V (the VIES adapter).

Words: a *tax code* is a tenant's named tax treatment (`S25`) with *dated rates*; a *registration*
is a VAT registration of a legal entity outside its home country, or in the EU one-stop shop
(`oss`). A *VAT check* is one VIES answer kept as evidence. *Admin* means a member holding the
grant `customize`.

## Where the track starts

- From T14E: `tenant.legal_entities`, `getEntity`, `listEntities` (`@erp/records/entities`), the
  `money` procedures and the settings pages `company.tsx`, `currencies.tsx` as the pattern for a
  settings page; `packages/server/test/isolation/part-14.test.ts` as the pattern for K1 files.
- From T15T: `@erp/tax` (`normalizeVatNumber`, `TAX_CATEGORIES`, `EXEMPTION_CODES`,
  `categoryNeedsExemption`, `starterCodes`, `STARTER_CHECKED_ON`).
- From T15V: `viesAdapter()` and its fixture (the default outside production).
- Procedures name a feature key and may name `grant: 'customize'` (`packages/api-contract/src/meta.ts`);
  every write is one `commitChange` on `getTenantDb(tenantId)`.
- Checks other tracks added (rule 10 of `autobuild/CHAIN.md`): `effect` on procedures (T01A), K2
  reading `packages/permissions/test/matrix/*.test.ts` (T03), the grant set of T04.

## Requirements

- **Q15.30 Tables.** The three migrations of design 3.1 with every column, check, key, index and
  grant; Drizzle descriptions; row factories; extras lines. `pnpm db:migrate` and the migration
  check pass.
- **Q15.31 Tax codes and rates.** `packages/server/src/finance/tax.ts` (design 4.5): changes,
  `taxCodesAt(db, day)`, `installStarter(ctx, country)` adding only free codes; the rules of 4.5
  (`exemption_required`, `rate_category`, `unknown_entity`, shapes, lengths, `CONFLICT` `code_taken`,
  `expectedVersion`); `category` fixed once a rate exists; every write one `commitChange` with
  audit and event `finance.tax.changed`.
- **Q15.32 Registrations.** Create, update, remove per entity as design 3.1 and 4.5.
- **Q15.33 VAT checks.** `packages/server/src/finance/vat.ts` `checkVatNumber` (design 4.5, D13):
  normalization, the stored answer younger than `maxAgeDays`, the adapter outside any transaction,
  the daily cap `finance.vatChecksPerDay` (default 200), `unavailable` returned unstored, the
  requester from the entity's VAT number when `legalEntityId` is given.
- **Q15.34 Procedures.** The `finance` group (`packages/api-contract/src/contract/finance.ts`,
  `schemas/finance.ts`, `packages/server/src/procedures/finance.ts`, each listed in its `index.ts`)
  with the procedures of design 4.5 and their feature, grant, effect, input and output; feature key
  `finance.tax` in `packages/config/src/features.ts`, in no plan.
- **Q15.35 Screen.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `apps/client/src/views/settings/tax.tsx` at `/settings/tax`, lazily loaded, in
  the menu only with the feature and `customize`: codes with the current rate, rate history,
  starter set per country, registrations per entity, a VAT-number check box; catalog namespace
  `tax`; logical directions; passes the accessibility scan.
- **Q15.36 Isolation and permissions.** K1 cases 1 to 3 and K2 case 1 (the T15K part) of design
  section 5; tenancy.md §1.4 with the wording of design section 6 and a record line; reviewer item 1
  examined by an agent that did not see the work.
- **Q15.37 Documents.** `docs/ARCHITECTURE.md` (tax setup), `docs/HOWTO.md` ("Add a tax starter set
  for a country"), `docs/HUMAN_TODO.md` (none new beyond T15T's and the plans line of T15I),
  `docs/RUNBOOK.md` (VIES unavailable: what posting does), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; three tables and every `finance.tax.*`, `finance.vat.*` procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 (three migrations) | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing. With `finance.tax` on, an admin finds Tax under Settings: adds the
Swedish starter set in one click, changes a rate from a date, records VAT registrations of each
company, and checks a customer's VAT number against VIES.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (`tax_vat_checks` `SELECT, INSERT`; `tax_codes` without `DELETE`) | T15KS01 |

With a `- CONTRACT` line and the review report of the step naming the file.

## Out of scope

- Using the codes on documents (T15I); period locks (T15D).
- A platform-wide cache of VIES answers (design D13 rejects it).
- Tax returns; US and Canadian sales tax.

## Decisions taken by default

- Codes are archived, never deleted; rates are dated rows (design D11).
- VIES answers kept per tenant with the requester; `unavailable` never stored (design D13).
- At most 200 VIES calls per tenant per day unless staff raise the limit.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T15KS07, T15KS08 | Client `/settings/tax`, lazy, menu with the feature and `customize`: codes with the current rate, rate history, starter set per country, registrations per entity, a VAT-number check box; namespace `tax`; `e2e/finance-tax.spec.ts` (install the Swedish set, change a rate from a date, add a registration, check a fixture number valid and one unavailable); accessibility scan | the `finance.tax.*` procedures of design 4 (codes, rates, starter sets, registrations, VAT-number check) |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T15KS09 → T15KS07, T15KS10 → T15KS08, T15KS11 → T15KS09, T15KS12 → T15KS10, T15KS13 → T15KS11; removed: T15KS07, T15KS08.

## Step outline

Tier and effort are suggestions. Steps T15KS01, T15KS03 and T15KS04 add tenant tables and
procedures reading and writing tenant data; their review is by Fable at `high` (an agent that did
not see the work). Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15KS01 | Tables | build | `1500` to `1502`, Drizzle, factories, extras, tenancy.md §1.4 with its record line. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `node tools/checks/frozen.mjs` | opus, high | fable, high | Q15.30, Q15.36 |
| T15KS02 | Contract and schemas | build | `finance.ts` contract and schemas for every procedure of 4.5, the feature key, the group in both indexes (handlers answer `NOT_FOUND` until built). Proven by `pnpm verify` | sonnet, high | opus, medium | Q15.34 |
| T15KS03 | Codes, rates, starter sets | build | `finance/tax.ts`, the handlers, `packages/server/test/finance/tax.test.ts`, isolation inputs and K1 cases 1 and 2. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q15.31, Q15.34, Q15.36 |
| T15KS04 | VAT checks | build | `finance/vat.ts`, the handlers, `vat.test.ts` (cache, cap, unavailable, requester), K1 case 3. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q15.33, Q15.36 |
| T15KS05 | Registrations | build | Their changes and handlers, tests. Proven by `pnpm test packages/server/test/finance` | sonnet, high | opus, medium | Q15.32 |
| T15KS06 | Permission matrix | test | `packages/permissions/test/matrix/part-15.test.ts` with case 1 for this track. Proven by `pnpm kpi:k2 --gate` | sonnet, high | opus, medium | Q15.36 |
| T15KS07 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q15.31 to Q15.36 |
| T15KS08 | Integration | integrate | Codes and checks together with entities through the API (an entity, its starter set, a registration, a check with the entity as requester). Proven by `pnpm verify` | opus, medium | opus, medium | all |
| T15KS09 | Upgrade measurement | test | `pnpm kpi:k4 --gate` with the three migrations; result in the report. | sonnet, medium | none | Q15.30 |
| T15KS10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T15KS11 | Documents | docs | The lines of Q15.37. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.37 |

Order: T15KS01, then T15KS02; T15KS03 and T15KS04 after T15KS02 in either order; T15KS05 after
T15KS03; T15KS06 after T15KS05; then T15KS07 to
T15KS11 in order.
