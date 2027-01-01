# Spec of track T15I: invoices

Part 15 of `docs/plan/BUILD_ORDER.md`, the core of work group M2 of `docs/plan/ROADMAP.md`:
invoices that are written as drafts, posted under the EU VAT rules with a gap-free number,
credited and paid. The design is `docs/design/part-15.md` (D11 to D16, D20, D21, sections 3.3,
4.6, 5, 6, 7, 8, 9, 10 "Invoices"); it holds the exact names and this spec points at them. Step
ids are `T15IS01` to `T15IS20`. Migrations: tenant `1520_invoicing_payments.sql`,
`1521_invoicing_settings.sql`. No online step. Branch `claude/final-build-t15i`. Needs: T15D
(document foundations), T15K (tax setup from the country pack, which brings T14K), T12D (named actions),
T15J (`determineSaleTax`).

Re-cut of 9 December 2026 (country packs; `docs/design/part-15.md` section "Country packs re-cut (9
December 2026)", R1, R2, R5): tax codes and rates come from the entity's country pack through T15K, never
from a tenant table; posting first calls `requirePack(ctx, entity, 'invoicing')`, so an entity in a
country without a pack cannot invoice (`no_country_pack`); tax is chosen per line by `determineSaleTax`
(seller entity, buyer location, item type) through a tax-engine seam whose `pack` engine this track
builds (EU VAT) and whose `provider` engine T15U adds (US sales tax).

Words: *posting* turns a draft into a legal document; a *credit note* cancels all or part of a
posted invoice; the *tax point* is the delivery date, or the issue date without one; the *base
currency* is the legal entity's. *Admin* means a member holding the grant `customize`.

## Where the track starts

- **Condition before anybody may post** (T15D, step S5b, design D12): every server (the admin project
  and the staff worker) runs a release that has `packages/server-admin/src/lifecycle/documents.ts`
  (T15D, step S5a). An older one that takes over the deletion of an account does not know of the posted
  documents and removes them. So the step that switches a feature with posting on for the first account
  names both servers' release in its report first; building and testing behind the switched-off
  feature need not wait. `docs/RUNBOOK.md`, "Posted documents of a deleted tenant".
- The three invoice tables and their files are kept after a deletion by the registry, without an entry
  in `RETAINED_ON_DELETION`; `tenant.invoicing_payments`, a plain table, needs one (`docs/HOWTO.md`,
  "Keep a table after deletion").
- From T15D: the tables `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` with their guards; the
  registry (`documentTypeOf`, `fieldOfColumn`, `isSystemField`); `lockDocument`, `readChildren`,
  `writeSystemColumns`, `replaceSystemRows`, `takePostingNumber` in `@erp/records/system`;
  `autoNumber.at`; `assertPeriodOpen`; the `finance` group; the K1 and K2 files of part 15.
- From T15K: `taxCodesAt(db, legalEntityId, day)` and `taxFind` (pack codes and rates),
  `checkVatNumber`, `finance.tax.codes.list`, `tenant.tax_registrations`; from T14K: `requirePack`,
  `entityPack`; `@erp/tax` (T15T, T15J): `determineSaleTax`, `determineTax`, `calculateDocument`,
  `lineNet`.
- From part 14: `getEntity`, `lockEntityCurrency`, `rateSourceFor`, `convertAmount`,
  `CURRENCY_CODES`, the `legalEntity` field and the default entity, `{FY}` numbering.
- From T12D: `TypeRule.actions`, `store.allows(typeId, action, recordId?)`; an absent key never
  allows (except `export`); the role editor lists action keys.
- From T03 and T07D: `claimCommand`, `completeCommand`, `defaultValue` formulas, the record hooks
  of `@erp/blocks`; from T02A: `defineJob`, `onEvent('record.*')`, `runJobsUntilIdle`, a K1 case per
  job.
- The CRM template (`templates/crm/objects/`), `docs/HOWTO.md` "Add a record type to the CRM
  template", `pnpm seed:templates`, and the upgrade path staff use.
- The planner compares every name above with the merged code; where one differs, the merged name
  is used and the behaviour of the design stays.

## Requirements

- **Q15.60 Template content.** The files and changes of design 4.6 "Template content": types
  `invoice`, `invoice_line`, `invoice_tax` on their tables (every declared column mapped), `product`,
  the company's invoicing fields, the role rules (`admin`, `sales`, `viewer`, new `finance`; `post` and `pay`
  only for `admin` and `finance`). (`invoicing_pages.json` with pages behind `invoicing.core` and the navigation section are deferred to UI_DEFERRED.md, owner 9 December 2026.) Template object ids made once with `newId()`. The template is
  sound (`stackIssues` empty) and `pnpm seed:templates` publishes it.
- **Q15.61 Feature key.** `invoicing.core` in `packages/config/src/features.ts`, in no plan.
- **Q15.62 Tables.** `1520_invoicing_payments.sql` (with its two triggers) and
  `1521_invoicing_settings.sql` as design 3.3; Drizzle, factories, extras; tenancy.md §1.4 with a
  record line.
- **Q15.63 Calculation.** `packages/server/src/invoicing/context.ts` and `calculate.ts`; procedure
  `invoicing.documents.calculate` (design 4.6), refused when the caller cannot see the totals.
- **Q15.64 Draft totals.** `recalc.ts` and the job `invoicing.recalc` (design D15, 4.6): type filter
  first, drafts only, no VIES call, writes only what changed, one change, request id
  `invoicing.recalc:<delivery id>`; registered in `registerServerJobs()`.
- **Q15.65 Posting.** `post.ts` and `invoicing.documents.post` with every step, check and refusal
  code of design 4.6 (`invoicing_not_installed`, `archived_entity`, `no_rate`, `not_draft`,
  `no_lines`, `currency_mix`, `unknown_tax_code`, `credit_exceeds`, `no_country_pack`,
  `entity_country_missing`, `pack_not_applied`, `tax_engine_missing`, the `determineSaleTax` issues at the
  line's path, `period_locked`, `CONFLICT` on version), buyer fields filled through the poster's
  store (design D16), base amounts that balance (design D14), the OCR reference, the events, the
  history entry naming the poster; a repeated `commandId` returns the first answer.
- **Q15.66 Credit notes.** `credit.ts` and `invoicing.documents.credit`; posting a credit note
  updates the credited invoice and reverses it when fully credited (design 4.6).
- **Q15.67 Payments.** `payments.ts` and `invoicing.payments.list`, `.record`, `.void` (design 4.6):
  the action `pay`, currency, `overpayment`, refunds, the period guard, `paid_amount`,
  `open_amount`, `payment_state`, events.
- **Q15.68 Settings.** `settings.ts`, `invoicing.settings.get` and `.set` (per entity: payment
  terms, accounts, OCR, own Peppol id, print and e-mail pages, footer). The page
  `apps/client/src/views/settings/invoicing.tsx` at `/settings/invoicing` is deferred to
  UI_DEFERRED.md (owner, 9 December 2026).
- **Q15.69 Blocks.** The optional hook member `invoicing` (`packages/blocks/src/hooks.ts`, the
  runtime provider); catalog namespace `invoicing`. The blocks `invoicing.lines`,
  `invoicing.summary`, `invoicing.payments` of design 4.6 (registration in `standard.ts` with
  feature `invoicing.core`, lazy loading, `docs/BLOCKS.md`) are deferred to UI_DEFERRED.md
  (owner, 9 December 2026).
- **Q15.74 The tax-engine seam.** `packages/server/src/invoicing/tax-engine.ts` (design R5):
  `defineTaxEngine(name, engine)`, `taxEngineFor(pack)` (the pack's `tax.engine`); the `pack` engine
  (`determineSaleTax` with the pack's regime and `taxFind`, then `calculateDocument` with the pack's
  rates on the tax point) used by `calculate.ts` and `post.ts`; an entity whose pack names an engine not
  registered is refused `tax_engine_missing`; posted lines and tax rows keep the code and the rate used,
  so a later pack update never changes a posted document.
- **Q15.70 System importers.** permissions.md §6.1 and §6.2 and `system-importers.allow.json` with
  `packages/server/src/invoicing/post.ts`, `recalc.ts`, `payments.ts`, with a record line.
- **Q15.71 Isolation and permissions.** K1 cases 8 to 11 and K2 cases 4 to 6 of design section 5;
  reviewer item 6 examined by an agent that did not see the work.
- **Q15.72 Upgrade.** A test that a tenant on the previous CRM template version, with its own
  changes, takes the upgrade and keeps its data and changes; the new types and roles arrive (the invoicing pages, deferred with the screens, will appear only with the key).
- **Q15.73 Documents.** `docs/ARCHITECTURE.md` (invoicing), `docs/BLOCKS.md`, `docs/HOWTO.md` (none
  unless a recipe changed), `docs/RUNBOOK.md` (a posting refused for VIES; a counter question),
  `docs/HUMAN_TODO.md` (the two T15I lines of design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KI1 posting latency | 50 lines, p95 at most 800 ms over 100 runs on the build machine | `pnpm test packages/server/test/invoicing/post-latency.test.ts` |
| KD2 gap-free through the procedure | 200 parallel posts of one scope, 20 refused: 180 consecutive numbers | `pnpm test packages/server/test/invoicing/gap-free.test.ts` |
| KI2 balanced base amounts | in every posting test, Σ line `net_base` per tax row = its `taxable_base`; Σ rows = `total_base` | `pnpm test packages/server/test/invoicing` |
| K1 isolation leaks | 0; two tables, every `invoicing.*` procedure, job `invoicing.recalc` covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (every browser test of merged main; this track adds no screen, see "Screens") | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing to see; the invoice screens come with track TUI12. With them, once staff
applied the CRM upgrade and `invoicing.core` is on:
an "Invoicing" section with Invoices and Products; invoicing fields on companies; a draft invoice
with lines whose amounts and VAT show as one types; "Post" gives the next number and locks the
invoice; "Create credit note"; payments with the open amount; Settings, Invoicing per company.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (`invoicing_payments`) | T15IS02 |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` | T15IS05 |

Each with a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- The PDF, the e-invoice, sending (T15S); workflows (T15W); quotes (T15Q).
- US sales tax (T15U, through the seam built here); other regimes; document-level allowances;
  recurring invoices; dunning fees.
- Ledger entries (part 18); stock (part 16).

## Decisions taken by default

- Invoicing content in the CRM template, pages behind the key (design D20).
- `post` and `pay` as named actions held by `admin` and `finance` (design D12).
- One number series `INV-{FY}-{seq:6}` per entity for invoices and credit notes (design D6).
- Buyer details copied at posting through the poster's store (design D16).
- A valid VIES check of at most 30 days, or 365 when VIES is unavailable (design D13).

## Screens: built by track TUI12

The rule of 9 December 2026 (no new UI until the mockups) ended on 23 December 2026 (board order 79,
`docs/REQUIREMENTS.md` section 23 in `main`). The screens below had been taken out of this track before
and are rows of `autobuild/UI_DEFERRED.md`; rows already there are built by the tracks of part 59, these
four by TUI12 (its steps 1 to 5). So this track builds none of them and adds no row; the data, logic,
procedures and jobs they call stay in the steps above. "Deferred" in this file means: built by TUI12.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T15IS10 (part) | Client `/settings/invoicing` (per entity: payment terms, accounts, OCR, own Peppol id, print and e-mail pages, footer), route, menu line | `invoicing.settings.get`, `invoicing.settings.set` |
| old T15IS12 (part), T15IS13 | Blocks `invoicing.lines`, `invoicing.summary`, `invoicing.payments` (design 4.6), registered with feature `invoicing.core`, lazy, `docs/BLOCKS.md` | the `invoicing` hook → `invoicing.documents.calculate`, `invoicing.documents.post`, `invoicing.documents.credit`, `invoicing.payments.*`, `finance.tax.codes.list` |
| old T15IS14 (part) | Template `invoicing_pages.json` (pages behind `invoicing.core`) and the navigation section | records procedures, the `invoicing` hook |
| old T15IS16 | `e2e/invoicing.spec.ts` (a product, a draft with three lines and two rates, post, the number, a payment, a credit note, a reverse-charge invoice to a fixture German VAT number); the pages in the accessibility scans | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T15IS14 → T15IS13, T15IS15 → T15IS14, T15IS17 → T15IS15, T15IS18 → T15IS16, T15IS19 → T15IS17, T15IS20 → T15IS18, T15IS21 → T15IS19; removed: T15IS13, T15IS16.

## Step outline

Tier and effort are suggestions. T15IS06, T15IS07, T15IS09, T15IS10 and T15IS12 decide who may
post and pay and write documents as the system; their review is by Fable at `high`, an agent
that did not see the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15IS01 | Template types | build | `invoice.json`, `invoice_line.json`, `invoice_tax.json`, `product.json`, the company fields; a test that the template is sound and every invoice column is mapped. Proven by `pnpm test packages/server/test/crm-template.test.ts`, `pnpm seed:templates` | opus, high | opus, high | Q15.60 |
| T15IS02 | Tables and key | build | `1520`, `1521`, Drizzle, factories, extras, tenancy.md §1.4 with its record line; `invoicing.core`. Proven by `pnpm db:migrate`, `pnpm test packages/db` | opus, high | opus, high | Q15.61, Q15.62 |
| T15IS03 | Contract | build | `invoicing.ts` contract and schemas for every procedure of 4.6, the group in both indexes. Proven by `pnpm verify` | sonnet, high | opus, medium | Q15.63 to Q15.68 |
| T15IS04 | Calculation | build | `context.ts`, `calculate.ts`, the handler, tests (every rule of design D11 through the fixtures, hidden totals refused). Proven by `pnpm test packages/server/test/invoicing/calculate.test.ts` | opus, high | opus, high | Q15.63 |
| T15IS05 | Tax-engine seam | build | `tax-engine.ts`, the `pack` engine, its use in `calculate.ts`; `tax-engine.test.ts` (fixture packs: each EU reason, a rate change on the tax point, an unregistered engine, an entity without a pack). Proven by `pnpm test packages/server/test/invoicing/tax-engine.test.ts` | opus, high | opus, high | Q15.74 |
| T15IS06 | Posting | build | `post.ts`, the handler, permissions.md §6.1/§6.2 and the allow list with a record line; `post.test.ts` (every refusal, every VAT case, foreign currency, OCR, repeat-safe). Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q15.65, Q15.70 |
| T15IS07 | Gap-free and latency | test | `gap-free.test.ts` (KD2), `post-latency.test.ts` (KI1), the balance assertions (KI2). Proven by both tests | opus, high | fable, high | Q15.65 |
| T15IS08 | Draft totals | build | `recalc.ts`, the job, its registration, tests (loop ends, drafts only, other types ignored). Proven by `pnpm test packages/server/test/invoicing/recalc.test.ts` | opus, high | opus, high | Q15.64 |
| T15IS09 | Credit notes | build | `credit.ts`, the handler, the credit branch of posting, tests. Proven by `pnpm test packages/server/test/invoicing/credit.test.ts` | opus, high | fable, high | Q15.66 |
| T15IS10 | Payments | build | `payments.ts`, the handlers, tests (overpayment, refund, void, locked period). Proven by `pnpm test packages/server/test/invoicing/payments.test.ts` | opus, high | fable, high | Q15.67 |
| T15IS11 | Settings | build | `settings.ts`, handlers. Proven by `pnpm test packages/server/test/invoicing/settings.test.ts` | sonnet, high | opus, medium | Q15.68 |
| T15IS12 | Isolation and matrix | test | K1 cases 8 to 11 (the job case included) and K2 cases 4 to 6. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q15.71 |
| T15IS13 | Hook | build | The `invoicing` hook member and provider; tests. Proven by `pnpm test packages/blocks/test/invoicing packages/runtime` | opus, high | opus, medium | Q15.69 |
| T15IS14 | Roles | build | `roles.json` rules with `post` and `pay`, the `finance` role. Proven by the template test, `pnpm seed:templates` | sonnet, high | opus, high | Q15.60 |
| T15IS15 | Upgrade test | test | The upgrade test of Q15.72. Proven by `pnpm test packages/server/test/invoicing/upgrade.test.ts` | opus, medium | opus, medium | Q15.72 |
| T15IS16 | Integration | integrate | The whole flow with tax setup, period locks and numbering through the API and the template; repairs. Proven by `pnpm verify` | opus, high | opus, high | all |
| T15IS17 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q15.60 to Q15.72, Q15.74 |
| T15IS18 | Upgrade measurement | test | `pnpm kpi:k4 --gate` with the two migrations; result in the report | sonnet, medium | none | Q15.62 |
| T15IS19 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KI1, KI2, KD2 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T15IS20 | Documents | docs | The lines of Q15.73. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.73 |

Order: T15IS01 and T15IS02 first (either order); T15IS03 after both; T15IS04 after T15IS03;
T15IS05 after T15IS04; T15IS06 after T15IS05; T15IS07 after T15IS06; T15IS08 after T15IS04; T15IS09 and T15IS10 after
T15IS06; T15IS11 after T15IS03; T15IS12 after T15IS08 to T15IS11; T15IS13 after T15IS04; T15IS14 after T15IS01; T15IS15 after T15IS14; then T15IS16 to T15IS20 in order.
