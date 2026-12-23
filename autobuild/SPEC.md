# Spec of track T18A: automatic posting of invoices and payments

Part 18 of `docs/plan/BUILD_ORDER.md`, work group M5 of `docs/plan/ROADMAP.md`: posted invoices,
credit notes, payments and voided payments of part 15 become ledger entries by themselves, with
exchange differences booked; tax codes are mapped to VAT accounts; documents that could not be posted
wait in a list with Retry and Skip. The design is `docs/design/part-18.md` (D15 to D18, sections 3.2,
4.3, 5, 6, 8, 9, 10 "Automatic posting"); it holds the exact names and this spec points at them. Step
ids are `T18AS01` to `T18AS17`. Migrations: tenant `1810_ledger_tax_accounts.sql`,
`1811_ledger_postings.sql`. No online step. Branch `claude/final-build-t18a`. Needs: T18L (the ledger
core, which brings T14K), T15I (invoices, payments and their events).

Re-cut of 9 December 2026 (country packs; `docs/design/part-18.md` section "Country packs re-cut (9
December 2026)", L4): tax codes are the codes of the entity's country pack, not rows of a tenant table,
so `tenant.ledger_tax_accounts` is keyed by pack and code text; its starting content comes from the
pack's `chart.taxAccounts` (filled by the `chart` applier of T18L and by `ledger.taxAccounts.fromPack`).
US invoices book their sales tax on the account the US pack maps to `US_ST` (one account; jurisdictions
stay on the invoice tax rows, T15R). Nothing else of the posting rules changes.

Words: a *source* is a document from which an entry is made; a *posting row* records what happened to
one source (`posted`, `failed`, `skipped`); the *receivable* is what a customer owes on an invoice, in
the entity's base currency. *Admin* means a member holding the grant `customize`.

## Where the track starts

- From T18L: `createSystemEntry`, `reverseSystemEntry`, `ledgerTypes`, `ledgerSettings` (with
  `auto_post` and `autopost_from`), the `ledger` contract file composed per track, the hook member
  `ledger`, the settings page `/settings/ledger`, the template's "Accounting" section, the K1 and K2
  files of part 18.
- From T15I: `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` (`docs/design/part-15.md` 3.2 and
  section 10 "Invoices"), `tenant.invoicing_payments`, the events `invoicing.document.posted`,
  `invoicing.payment.recorded`, `invoicing.payment.voided`; the `product` type and the "Invoice" page
  in the template. From T15K: `taxCodesAt(db, legalEntityId, day)` (pack codes with category and rate
  class). From T14K: `entityPack`. From part 14: `rateSourceFor`, `convertAmount`.
- From T18P: `invoiceEntry`, `paymentEntry`, `settlementLine`, `AccountMap`; the pack's `chart.taxAccounts` (T14C format).
- From T02A: `defineJob`, `onEvent`, `defineSchedule`, `jobEvent`, queue `automation`, `again`,
  `runJobsUntilIdle`, a K1 case per job.
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q18.40 Tables.** `1810` and `1811` as design 3.2, with `tenant.ledger_tax_accounts` keyed
  `(tenant_id, pack_id, tax_code)` (`pack_id` and `tax_code` text, the latter checked
  `^[A-Z0-9_]{1,12}$`) in place of `tax_code_id` (design L4); Drizzle, factories, extras; tenancy.md §1.4 with a
  record line.
- **Q18.41 Feature key and contract.** `ledger.autopost` in `packages/config/src/features.ts`, in no
  plan; `packages/api-contract/src/contract/ledger-autopost.ts` with every procedure of design 4.3,
  joined to the `ledger` group with one import and one member.
- **Q18.42 Source registry.** `packages/server/src/ledger/sources/index.ts` with `defineLedgerSource`,
  `ledgerSources`, `loadAccountMap` (roles from the settings, tax accounts by the entity's pack and the
  code) as design 4.3 and L4.
- **Q18.43 Invoice source.** `sources/invoice.ts`: invoices and credit notes as design 4.3 and the rule
  of design 4.1, product revenue accounts, `document_id`, `receivable_base`, the settlement line when a
  credit closes the invoice.
- **Q18.44 Payment sources.** `sources/payment.ts` (rate of the day, cleared at the invoice's rate,
  gain or loss, refunds, settlement, `no_rate`) and `sources/payment-void.ts` (the reversal dated the
  payment's day, `nothing_posted`).
- **Q18.45 The job.** `autopost.ts` and job `ledger.autopost` (queue `automation`, `onEvent` for each
  topic of the registry): the early returns, the posting row by source, the refusal path writing
  `failed` without throwing, `before_start`; registered in `registerServerJobs()`.
- **Q18.46 The sweep.** Schedule `ledger.autopost.sweep` every 3,600 s (design 4.3): last seven days, at
  most 500 per run, `again`.
- **Q18.47 Procedures.** `ledger.postings.list`, `.retry` (with `rate` and `date`), `.skip` (audited),
  `ledger.reconcile`, `ledger.postNow`, `ledger.taxAccounts.list`, `.set`, `.fromPack` (fills the unmapped codes of the entity's pack from
  its `chart.taxAccounts`; repeat-safe) with the
  rights of design 4.3.
- **Q18.48 System importers.** permissions.md §6.1, §6.2 and `system-importers.allow.json` with
  `packages/server/src/ledger/autopost.ts` and the three source files, with a record line.
- **Q18.49 Template and blocks.** `product.json` gains `revenue_account`; hook functions under
  the `ledger` member. The block `ledger.postingState` on the "Invoice" page, the page "Unposted
  documents" with block `ledger.postings` (feature `ledger.autopost`, lazy, `docs/BLOCKS.md`)
  and "Tax accounts" on the settings page are deferred to UI_DEFERRED.md (owner, 9 December
  2026).
- **Q18.50 Completeness.** `complete.test.ts` as design section 9 (KA1, KA2).
- **Q18.51 Isolation and permissions.** K1 cases 6 to 8 (the job and the sweep included) and K2 case 5 of
  design section 5; reviewer item 4 examined by an agent that did not see the work.
- **Q18.52 Documents.** `docs/ARCHITECTURE.md` (automatic posting, the source registry as an extension
  point), `docs/HOWTO.md` (a new recipe "Add a ledger source"), `docs/BLOCKS.md`, `docs/RUNBOOK.md` (a
  failed posting; finding missing ones), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KA1 complete automatic posting | 500 random documents in three currencies, every event twice: one entry each, 0 missing, 0 duplicates | `pnpm test packages/server/test/ledger/autopost/complete.test.ts` |
| KA2 closed receivables | every fully paid or credited invoice leaves 0 on receivables in base currency | same test |
| KL1 balances equal line sums | 0 differences after the completeness test | `node tools/ledger/verify-balances.mjs` in the test |
| K1 isolation leaks | 0; two tables, every procedure, the job and the sweep covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing, until `ledger.autopost` is on and the upgrade applied. Then: a posted invoice
gets its ledger entry within seconds, and its page says which; payments and voids too; "Unposted
documents" lists what failed, with the reason, Retry and Skip; Settings, Ledger gains "Tax accounts".

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (two tables) | T18AS01 |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` | T18AS04 |

Each with a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- Stock and purchase sources (parts 16, 17). Revaluing open foreign-currency invoices at period end.
- Changing part 15's posting code.

## Decisions taken by default

- Posting is a job after the source's event, never inside the invoice's transaction (design D16).
- Exchange differences when a payment or credit closes an invoice (design D18).
- Sources before `autopost_from` are skipped (design D15).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T18AS10 (part), T18AS11 (part) | Block `ledger.postingState` on the "Invoice" page; page "Unposted documents" with block `ledger.postings` (feature `ledger.autopost`, lazy, `docs/BLOCKS.md`); "Tax accounts" section on the ledger settings page | `ledger.postings.list`, `ledger.postNow`, `ledger.taxAccounts.list` and its save, through the `ledger` hook |
| old T18AS13 | `e2e/ledger-autopost.spec.ts` (an invoice posted and its entry; a payment; an unmapped role fails, mapped, retried); accessibility scans | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T18AS14 → T18AS13, T18AS15 → T18AS14, T18AS16 → T18AS15, T18AS17 → T18AS16, T18AS18 → T18AS17; removed: T18AS13.

## Step outline

`autobuild/plan.json` supersedes this outline (steps split, joined, reordered). T18AS04, T18AS06 and
T18AS12 read records as the system for another part's documents and decide who may retry; their
review is on opus at `high`, by an agent that did not see the work, with one line for the later Fable
review in `autobuild/FABLE_OWED.md`. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T18AS01 | Tables | build | `1810`, `1811`, Drizzle, factories, extras, tenancy.md §1.4 with its record line. Proven by `pnpm db:migrate`, `pnpm test packages/db` | opus, high | opus, high | Q18.40 |
| T18AS02 | Key and contract | build | `ledger.autopost`; `ledger-autopost.ts`, schemas, the member in `ledger.ts`. Proven by `pnpm verify` | sonnet, high | opus, medium | Q18.41 |
| T18AS03 | Source registry | build | `sources/index.ts`, `loadAccountMap`, tests. Proven by `pnpm test packages/server/test/ledger/autopost/registry.test.ts` | opus, high | opus, high | Q18.42 |
| T18AS04 | Invoice source | build | `sources/invoice.ts`, permissions.md §6.1/§6.2 and the allow list with its record line (all four files); tests (every category, credit notes, product accounts, settlement). Proven by `pnpm test packages/server/test/ledger/autopost/invoice.test.ts`, `pnpm test:contract` | opus, high | opus, high | Q18.43, Q18.48 |
| T18AS05 | Payment sources | build | `sources/payment.ts`, `sources/payment-void.ts`, tests (rates, gains, losses, refunds, `no_rate`, voids). Proven by `pnpm test packages/server/test/ledger/autopost/payment.test.ts` | opus, high | opus, high | Q18.44 |
| T18AS06 | The job | build | `autopost.ts`, the job and its registration, tests (repeats, refusals, `before_start`). Proven by `pnpm test packages/server/test/ledger/autopost/job.test.ts` | opus, high | opus, high | Q18.45 |
| T18AS07 | The sweep | build | The schedule and its tests. Proven by `pnpm test packages/server/test/ledger/autopost/sweep.test.ts` | sonnet, high | opus, medium | Q18.46 |
| T18AS08 | Procedures | build | Every procedure of design 4.3 with its rights; tests. Proven by `pnpm test packages/server/test/ledger/autopost` | opus, high | opus, high | Q18.47 |
| T18AS09 | Completeness | test | `complete.test.ts` (KA1, KA2) with `verifyBalances`. Proven by the test | opus, high | opus, high | Q18.50 |
| T18AS10 | Template | build | `revenue_account` on `product`. Proven by the template test, `pnpm seed:templates` | sonnet, high | opus, medium | Q18.49 |
| T18AS11 | Hook functions | build | The hook functions; tests. Proven by `pnpm test packages/blocks/test/ledger` | sonnet, high | opus, medium | Q18.49 |
| T18AS12 | Isolation and matrix | test | K1 cases 6 to 8 and K2 case 5. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q18.51 |
| T18AS13 | Integration | integrate | Invoices from part 15 through to the trial balance figures of `ledgerSums`; repairs. Proven by `pnpm verify` | opus, high | opus, high | all |
| T18AS14 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q18.40 to Q18.51 |
| T18AS15 | Upgrade measurement | test | `pnpm kpi:k4 --gate` with the two migrations; result in the report | sonnet, medium | none | Q18.40 |
| T18AS16 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KA1, KA2 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T18AS17 | Documents | docs | The lines of Q18.52. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q18.52 |

Order: T18AS01 and T18AS02 first (either order); T18AS03 after both; T18AS04 and T18AS05 after
T18AS03; T18AS06 after T18AS04 and T18AS05; T18AS07 and T18AS08 after T18AS06; T18AS09 after
T18AS08; T18AS10 after T18AS02; T18AS11 after T18AS08 and T18AS10; T18AS12 after T18AS08; then T18AS13 to T18AS17 in order.
