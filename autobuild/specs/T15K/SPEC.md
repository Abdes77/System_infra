# Spec of track T15K: tax setup from the country pack

Part 15 of `docs/plan/BUILD_ORDER.md`, the tenant side of the tax interface of work group L2 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-15.md` (D13, sections 3.1, 4.5, 5, 8, 9, 10
"Tax", as changed by the section "Country packs re-cut (9 December 2026)", R1); it holds the exact names
and this spec points at them. Step ids are `T15KS01` to `T15KS12`. Migrations: tenant
`1500_tax_entity_settings.sql`, `1501_tax_registrations.sql`, `1502_tax_vat_checks.sql`. No online step.
Branch `claude/final-build-t15k`. Needs: T14E (legal entities), T15T (`@erp/tax`), T15V (the VIES
adapter), T14K (packs in a workspace, which brings T14C), T14S (the Sweden pack: the integration
step and the removal of the superseded starter set need it merged).

Re-cut of 9 December 2026 (owner, correction): a tenant never types a tax rate. Tax codes and their
dated rates come only from the entity's country pack (or, in the US, from the tax provider, T15U). This
track no longer builds `tenant.tax_codes`, `tenant.tax_rates`, code or rate procedures, or starter sets:
an admin picks options the pack defines (which of its codes the forms offer, the defaults, exemption
options) and records registrations. An entity in a country without a pack gets no tax setup:
`no_country_pack` (T14K).

Words: a *tax code* is a code of the pack (`S25`), read with its rate on a day; a *registration* is a VAT
registration of a legal entity outside its home country, the EU one-stop shop (`oss`), or a US state
sales-tax registration (`us_sales_tax` with a `region`). A *VAT check* is one VIES answer kept as
evidence. *Admin* means a member holding the grant `customize`.

## Where the track starts

- From T14E: `tenant.legal_entities`, `getEntity`, `listEntities` (`@erp/records/entities`);
  `packages/server/test/isolation/part-14.test.ts` as the pattern for K1 files.
- From T14K: `entityPack`, `requirePack`, `definePackApplier`; from T14C: `taxCodesOn`, `findTaxCode`,
  `rateOn`, `fixtureRegistry` (tests use the Sweden pack and the fixture packs `xa`, `xu`).
- From T15T: `@erp/tax` (`normalizeVatNumber`, `TAX_CATEGORIES`, `isEuCountry`); its `starter.ts`
  (`starterCodes`, `STARTER_CHECKED_ON`) is superseded by the packs and removed here (T15KS06).
- From T15V: `viesAdapter()` and its fixture (the default outside production).
- Procedures name a feature key and may name `grant: 'customize'` (`packages/api-contract/src/meta.ts`);
  every write is one `commitChange` on `getTenantDb(tenantId)`.
- Checks other tracks added (rule 10 of `autobuild/CHAIN.md`): `effect` on procedures (T01A), K2
  reading `packages/permissions/test/matrix/*.test.ts` (T03), the grant set of T04.

## Requirements

- **Q15.30 Tables.** The three migrations of design R1: `tenant.tax_entity_settings` (per entity: the
  pack, the offered codes, default sales and purchase codes, chosen exemption options; no rate column),
  `tenant.tax_registrations` (with `region` and scheme in `('vat','oss','us_sales_tax')`),
  `tenant.tax_vat_checks` as design 3.1; every column, check, key, index and grant; Drizzle
  descriptions; row factories; extras lines. `pnpm db:migrate` and the migration check pass.
- **Q15.31 Codes from the pack.** `packages/server/src/finance/tax.ts` (design R1): `taxCodesAt(db,
  legalEntityId, day)` answers the entity's pack codes offered by its settings, each with the pack's
  rate on `day` (`'0'` with `providerRated: true` for a provider-rated code, whose rate only the provider gives), `packId` and `packVersion`; `taxFind(db,
  legalEntityId, day)` the `find` of `determineTax` (foreign codes from the EU layer for OSS). No
  procedure creates a code or sets a rate.
- **Q15.32 Settings and registrations.** `finance.tax.settings.get` and `.set` (offered codes and
  defaults must be codes of the pack: `unknown_code`; exemption options of the pack: `unknown_exemption`;
  `expectedVersion`); registrations create, update, remove per entity, the scheme one of the pack's
  `registrationSchemes` (`scheme_not_in_pack`), `region` required for `us_sales_tax` and one of the
  pack's regions with sales tax (`region_required`, `unknown_region`), a VAT number passing
  `normalizeVatNumber` for `vat`. Every write one `commitChange` with audit and event
  `finance.tax.changed` `{ kind, id }`.
- **Q15.33 VAT checks.** `packages/server/src/finance/vat.ts` `checkVatNumber` (design 4.5, D13):
  normalization, the stored answer younger than `maxAgeDays`, the adapter outside any transaction, the
  daily cap `finance.vatChecksPerDay` (default 200), `unavailable` returned unstored, the requester from
  the entity's VAT number when `legalEntityId` is given.
- **Q15.34 Procedures.** The `finance` group (`packages/api-contract/src/contract/finance.ts`,
  `schemas/finance.ts`, `packages/server/src/procedures/finance.ts`, each listed in its `index.ts`):
  `finance.tax.codes.list` (member, read; `{ legalEntityId, day? }` → the codes of `taxCodesAt`, marked
  `source: 'pack'`), `finance.tax.settings.get`, `.set`, `finance.tax.registrations.list`, `.create`,
  `.update`, `.remove`, `finance.vat.check`, `finance.vat.history`, with the feature, grant, effect,
  input and output of design R1; every procedure taking a `legalEntityId` calls `requirePack(ctx, id,
  'invoicing')` first. Feature key `finance.tax` in `packages/config/src/features.ts`, in no plan.
- **Q15.35 The tax applier.** `definePackApplier({ part: 'tax' })`: applying a pack writes the
  settings row with the pack's defaults when none exists, and adds codes new in the pack to an offered
  list that is not "all"; never removes; repeat-safe.
- **Q15.36 Isolation and permissions.** K1 cases 1 to 3 of design section 5 as changed by R7 (settings,
  registrations, checks; the applier in the caller's transaction); K2 case 1 (the T15K part);
  tenancy.md §1.4 with the wording of R1 and a record line; reviewer item 1 examined by an agent that did
  not see the work.
- **Q15.37 The superseded starter set.** `packages/tax/src/starter.ts` and its exports are removed with
  the tests of that code only (`packages/tax/test/starter.test.ts`, the starter cases of
  `edge.test.ts`, `edge.node.test.ts` and `categories.test.ts`) and the equality case of T14S's
  `packages/country-packs/test/packs/se.test.ts` that compared the pack with it (the pack's own rate
  cases stay); a `docs/DECISIONS.md` line names the packs as the source; nothing else imports it.
- **Q15.38 No typed rates.** A test proves no `finance.*` procedure accepts a `rate` member, and that
  `taxCodesAt` answers the pack's new rate from its `validFrom` day without any tenant write.
- **Q15.39 Documents.** `docs/ARCHITECTURE.md` (tax setup from the pack), `docs/HOWTO.md` ("Add a
  country pack" gains the tax part), `docs/RUNBOOK.md` (VIES unavailable: what posting does; a rate
  changed by a new pack version), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; three tables and every `finance.tax.*`, `finance.vat.*` procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 (three migrations) | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing. With `finance.tax` on and the company's pack applied, an admin chooses which of
the pack's tax codes the forms offer and the defaults, records the company's VAT, OSS or US state
registrations, and checks a customer's VAT number against VIES. Rates are never typed: they follow the
pack, and a rate change arrives with a pack update on its day.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (`tax_vat_checks` `SELECT, INSERT`) | T15KS01 |

With a `- CONTRACT` line and the review report of the step naming the file.

## Out of scope

- Using the codes on documents (T15I); the provider engine (T15U); nexus (T15N); period locks (T15D).
- Any tenant-made code or rate (owner, 9 December 2026, correction). A platform-wide VIES cache (D13).
- Tax returns (T18V, T15R).

## Decisions taken by default

- Codes and rates are pack data read live; the tenant keeps only its choices among them (design R1).
- VIES answers kept per tenant with the requester; `unavailable` never stored (design D13).
- At most 200 VIES calls per tenant per day unless staff raise the limit.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T15KS07, T15KS08 (re-cut 9 December 2026) | Client `/settings/tax`, lazy, menu with the feature and `customize`: per company the pack's codes with today's rate (read only) and the offered ones, defaults, exemption options, registrations (VAT, OSS, US states), a VAT-number check box; namespace `tax`; `e2e/finance-tax.spec.ts` (offer codes, add a registration, check a fixture number valid and one unavailable); accessibility scan | `finance.tax.codes.list`, `finance.tax.settings.*`, `finance.tax.registrations.*`, `finance.vat.check`, `finance.vat.history` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones), and
again by the re-cut of 9 December 2026: the starter-set step became the applier and the removal step.

## Step outline

Tier and effort are suggestions. Steps T15KS01, T15KS03, T15KS04 and T15KS05 add tenant tables and
procedures reading and writing tenant data; their review is by Fable at `high` (an agent that did not see
the work). Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15KS01 | Tables | build | `1500` to `1502`, Drizzle, factories, extras, tenancy.md §1.4 with its record line. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `node tools/checks/frozen.mjs` | opus, high | fable, high | Q15.30, Q15.36 |
| T15KS02 | Contract and schemas | build | `finance.ts` contract and schemas for every procedure of R1, the feature key, the group in both indexes (handlers answer `NOT_FOUND` until built). Proven by `pnpm verify` | sonnet, high | opus, medium | Q15.34 |
| T15KS03 | Codes from the pack and settings | build | `finance/tax.ts` (`taxCodesAt`, `taxFind`, settings), the handlers, `packages/server/test/finance/tax.test.ts` (fixture packs; rate-change days; `no_country_pack`), isolation inputs, K1 cases 1 and 2. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q15.31, Q15.34, Q15.36, Q15.38 |
| T15KS04 | VAT checks | build | `finance/vat.ts`, the handlers, `vat.test.ts` (cache, cap, unavailable, requester), K1 case 3. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q15.33, Q15.36 |
| T15KS05 | Registrations and the applier | build | Registration changes and handlers (schemes and regions from the pack), the `tax` applier, tests. Proven by `pnpm test packages/server/test/finance` | opus, high | fable, high | Q15.32, Q15.35 |
| T15KS06 | Remove the superseded starter set | build | `packages/tax/src/starter.ts`, its export and test removed; the `docs/DECISIONS.md` line. Proven by `pnpm test packages/tax`, `pnpm verify` | sonnet, medium | opus, medium | Q15.37 |
| T15KS07 | Permission matrix | test | `packages/permissions/test/matrix/part-15.test.ts` with case 1 for this track. Proven by `pnpm kpi:k2 --gate` | sonnet, high | opus, medium | Q15.36 |
| T15KS08 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q15.30 to Q15.38 |
| T15KS09 | Integration | integrate | Through the API: an entity with the Sweden pack applied, its offered codes, an OSS registration, a check with the entity as requester; an entity of the fixture pack `xu` (US-style, provider engine) with a state registration; an entity in a country without a pack refused. Proven by `pnpm verify` | opus, medium | opus, medium | all |
| T15KS10 | Upgrade measurement | test | `pnpm kpi:k4 --gate` with the three migrations; result in the report. | sonnet, medium | none | Q15.30 |
| T15KS11 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T15KS12 | Documents | docs | The lines of Q15.39. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.39 |

Order: T15KS01, then T15KS02; T15KS03 and T15KS04 after T15KS02 in either order; T15KS05 after
T15KS03; T15KS06 after T15KS03; T15KS07 after T15KS05; then T15KS08 to T15KS12 in order.
