# Spec of track T18L: the ledger core

Part 18 of `docs/plan/BUILD_ORDER.md`, the core of work group M5 of `docs/plan/ROADMAP.md`: a chart
of accounts, journal entries written as drafts and posted with a gap-free number, the database's
guarantee that a posted entry balances and never changes, monthly balances kept by the database,
reversal, ledger settings, the entry blocks and the template content. The design is
`docs/design/part-18.md` (D2 to D15, sections 3.1, 4.2, 5, 6, 7, 8, 9, 10 "Posting"); it holds the
exact names and this spec points at them. Step ids are `T18LS01` to `T18LS26`. Migrations: tenant
`1800_ledger_accounts.sql`, `1801_ledger_balances.sql`, `1802_ledger_journal.sql`,
`1803_ledger_settings.sql`. No online step. Branch `claude/final-build-t18l`. Needs: T15D
(document foundations), T12D (named actions), T18P (the ledger package), T14K (packs in a workspace,
which brings T14C) and T14S (the Sweden pack, for the seed and the Swedish fixtures).

Re-cut of 9 December 2026 (country packs; `docs/design/part-18.md` section "Country packs re-cut (9
December 2026)", L1, L3): the chart comes from the entity's country pack, and there is one chart per pack
in a tenant rather than one per tenant (design D3 changes, as its "what would change this" foresaw): every
account carries the `pack_id` of the chart it belongs to, account numbers are unique per tenant and pack,
and an entity posts only to accounts of its own pack. Every ledger procedure taking an entity calls
`requirePack(ctx, entity, 'accounting')`, so an entity in a country without a pack has no accounting
(`no_country_pack`; owner, 9 December 2026). There is no generic chart.

Words: *posting* turns a draft entry into a legal one; a *full ledger reader* is a person whose role
reads every line and account with no condition and no hidden amount (design D9); the *balances
engine* and the *records engine* are the two ways figures are summed (design D10). *Admin* means a
member holding the grant `customize`.

## Where the track starts

- From T15D: `TYPED_TABLES` with one file per module under `packages/records/src/model/typed-tables/`;
  `documentTypeOf`, `fieldOfColumn`, `isSystemField`; the trigger functions `tenant_fn.document_guard`
  and `tenant_fn.document_line_guard` with the arguments of `docs/design/part-15.md` 3.2; the setting
  `erp.document_write`; `lockDocument`, `readChildren`, `writeSystemColumns`, `insertSystemRows`,
  `takePostingNumber` in `@erp/records/system`; `autoNumber.at: 'post'`; `tenant.period_locks`,
  `assertPeriodOpen`, `finance.periods.*`; the store's map of database errors in
  `packages/records/src/store/write.ts`.
- From part 14 (through T15D): `getEntity`, `lockEntityCurrency`, `fiscalYearOf`, the `legalEntity`
  field, `{FY}` with `perFieldId`. From T03: `claimCommand`, `completeCommand`, the `attachment` field,
  unique fields. From T02B: `store.totals` on typed tables.
- From T12D: `TypeRule.actions`, `store.allows(typeId, action, recordId?)`; an absent key never allows.
- From T18P: `@erp/ledger` (`checkEntry`, `ACCOUNT_ROLES`, `REPORT_LINES`, `checkChart`, `splitRange`,
  `kindFitsReportLine`).
- From T14K and T14C: `entityPack`, `requirePack`, `definePackApplier`, `packRegistry`, `listPacks`;
  each pack's `chart` (accounts, roles, tax accounts, `reportLabels`, `statementLayout`);
  `REPORT_LINE_KEYS`, `ACCOUNT_ROLE_KEYS`; the fixture packs of `@erp/country-packs/testing`.
- The CRM template (`templates/crm/objects/`), `docs/HOWTO.md` "Add a record type to the CRM
  template", `pnpm seed:templates`. The role `finance` may already exist (T15I); if not, this track
  creates it, and the merge with T15I keeps both sides' rules in one role object.
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q18.20 Tables.** The four migrations of design 3.1 with every column, check, index, grant and
  trigger; `tenant_fn.ledger_account_guard`, `tenant_fn.ledger_balances_guard`,
  `tenant_fn.ledger_entry_check`, `tenant_fn.ledger_entry_balances`; Drizzle descriptions, row factories,
  extras lines; tenancy.md §1.4 with a record line.
- **Q18.21 Database guarantee.** As the client role: a posting of an entry with fewer than two lines,
  unequal sides, a line with both or no side, a negative amount, an amount in another currency, a copy
  column that differs from the header, an unknown, deleted or inactive account is refused; a posted
  entry or its lines cannot change or be deleted; `ledger_balances` cannot be written except by the
  posting trigger; a used account's number and kind cannot change and it cannot be removed (design D4,
  D5; KL2).
- **Q18.22 Registry and store.** `typed-tables/ledger.ts` with the three tables (design 4.2) and its
  line in `typed-tables.ts`; the store's error map gains `account_in_use`, `entry_unbalanced`,
  `entry_line`, `entry_account`; records.md (the clause T15D wrote for database refusals) with a record
  line.
- **Q18.23 Feature key and contract.** `ledger.core` in `packages/config/src/features.ts`, in no plan;
  `packages/api-contract/src/contract/ledger.ts` and its schemas with every procedure of design 4.2
  ("composed from one file per track": later tracks add an import and a member), the group in both
  indexes.
- **Q18.24 Template types.** `ledger_account.json`, `ledger_entry.json` (number with the `autoNumber`
  of design D6), `ledger_line.json`, `ledger_cost_center.json`, `ledger_project.json` (design 4.2),
  every declared column mapped; the template is sound and `pnpm seed:templates` publishes it.
- **Q18.25 Chart install.** `context.ts`, `accounts.ts`, `ledger.chart.install` (admin; `{ legalEntityId
  }`; installs the chart of the entity's pack: the accounts whose number is free within that pack, with
  `pack_id`; fills the entity's unmapped roles; repeat-safe; audited) and the `chart` applier registered
  with `definePackApplier` doing the same when T14K applies the pack. `ledger.chart.starters` is not built.
- **Q18.26 Posting.** `post.ts`: `postEntry`, `createSystemEntry`, `postManualEntry` with every check
  and code of design 4.2, the copy columns and `vat_role` of design D7 and D17, `assertPeriodOpen` for
  area `ledger`, `lockEntityCurrency`, the number at posting; `ledger.entries.post`,
  `ledger.entries.check`; event `ledger.entry.posted`; a repeated `commandId` returns the first answer.
- **Q18.27 Reversal.** `reverse.ts`: `reverseEntry` and `reverseSystemEntry` (design D13, 4.2);
  `ledger.entries.reverse`; event `ledger.entry.reversed`.
- **Q18.28 Figures.** `balances.ts`: `fullLedgerReader`, `ledgerSums` (both engines, the engine
  choice of design D10), `ledgerSumsSystem`, `verifyBalances`; permissions.md §5.2 (the sentence of
  design section 6) with a record line; `tools/ledger/verify-balances.mjs`.
- **Q18.29 System importers.** permissions.md §6.1, §6.2 and `system-importers.allow.json` with
  `packages/server/src/ledger/post.ts`, `reverse.ts`, `balances.ts`, with a record line.
- **Q18.30 Settings.** `settings.ts`, `ledger.settings.get`, `ledger.settings.set` (roles of
  `ACCOUNT_ROLES`, accounts of an allowed kind, `autopost_from`). The page
  `apps/client/src/views/settings/ledger.tsx` at `/settings/ledger` with route and menu line is
  deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q18.31 Blocks.** The optional hook member `ledger` (`check`, `post`, `reverse`, `settings`)
  in `packages/blocks/src/hooks.ts` and the runtime provider; catalog namespace `ledger`. The
  blocks `ledger.lines` and `ledger.summary` (design 4.2; feature `ledger.core`, lazy,
  `docs/BLOCKS.md`) are deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q18.32 Template pages and roles.** The role rules of design D12 and 4.2 (`admin`, `finance`
  with `post`; nothing for `sales`, `viewer`). `ledger_pages.json` and the navigation section
  "Accounting" are deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q18.33 Isolation and permissions.** K1 cases 1 to 5 and K2 cases 1 to 4 of design section 5;
  reviewer items 1 to 3 examined by an agent that did not see the work.
- **Q18.34 Upgrade.** A test that a tenant on the previous CRM template version, with its own changes,
  takes the upgrade and keeps its data and changes; the new types and roles arrive (the accounting pages, deferred with the screens, will appear only with the key).
- **Q18.36 Charts per pack.** `1800_ledger_accounts.sql` gives `rt_ledger_account` the column
  `pack_id text not null` (check `^[a-z]{2}(-[a-z0-9]{1,8})?$`, a system column) and the unique index
  `(tenant_id, pack_id, number) where deleted_at is null` in place of the unique number per tenant; an
  account created by a person takes the pack of the entity named in the save (or the only pack applied
  in the tenant; otherwise `VALIDATION` `pack_required`); posting refuses a line whose account belongs to
  another pack than the entry's entity (`account_other_pack`, in the store's error map and in the
  database check of `ledger_entry_check`); `ledger.settings.set` maps roles only to accounts of the
  entity's pack. A test proves the keys of `REPORT_LINES` and `ACCOUNT_ROLES` equal `REPORT_LINE_KEYS` and
  `ACCOUNT_ROLE_KEYS` of `@erp/country-packs`, and that every registered pack's chart passes `checkChart`.
- **Q18.35 Documents.** `docs/ARCHITECTURE.md` (the ledger), `docs/BLOCKS.md`, `docs/HOWTO.md` (none
  unless a recipe changed), `docs/RUNBOOK.md` (`verify-balances`; a posting refused for a locked period;
  closing a year by locking `all`), `docs/HUMAN_TODO.md` (the T18L line of design section 8),
  `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KL1 balances equal line sums | 0 differences after 2,000 random postings and reversals, three entities, two fiscal years, 50 at a time | `pnpm test packages/server/test/ledger/balances.test.ts` |
| KL2 database guarantee | 100 % of attack statements refused | `pnpm test packages/db/test/ledger/guards.test.ts` |
| KL3 gap-free numbers | 200 parallel postings in one scope, 20 unbalanced: 180 consecutive numbers, 0 duplicates | `pnpm test packages/server/test/ledger/gap-free.test.ts` |
| KL4 posting latency | 50 lines, p95 at most 800 ms over 100 runs on the build machine | `pnpm test packages/server/test/ledger/post-latency.test.ts` |
| K1 isolation leaks | 0; five tables, every `ledger.*` procedure of the track covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing, until staff apply the CRM upgrade and `ledger.core` is on. Then: an
"Accounting" section with Chart of accounts, Journal, Cost centres, Projects; Settings, Ledger per
company (starter chart, account roles); journal entries written line by line with the difference shown;
"Post" gives the next number and locks the entry; "Reverse" for manual entries. The periods page of
part 15 already offers the area `ledger`.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (five tables) | T18LS01 |
| `docs/contracts/records.md` | the database-refusal clause T15D wrote (§6.8 to §6.10) | T18LS04 |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` | T18LS09 |
| `docs/contracts/permissions.md` | §5.2 (ledger balances) | T18LS12 |

Each with a `- CONTRACT` line and the review report of its step naming the file. T18LS09 and T18LS12
both change permissions.md: each has its own record line with its own hash.

## Out of scope

- Automatic posting and tax accounts (T18A); reports (T18R); VAT (T18V); SIE (T18S); workflows (T18W).
- Closing entries, revaluation, budgets, consolidation, bank reconciliation (design section 1).

## Decisions taken by default

- Accounts, entries and lines are records in typed tables (design D2); one chart per tenant (D3).
- The database refuses unbalanced postings and keeps monthly balances (D4, D5).
- One gap-free series `JE-{FY}-{seq:6}` per entity and fiscal year (D6).
- Balances only for full ledger readers; everyone else through their own store (D9, D10).
- Only manual and opening entries are reversed by hand (D13).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T18LS12 (part) | Client `/settings/ledger` (account roles, accounts of an allowed kind, `autopost_from`; chart install), route and menu line | `ledger.settings.get`, `ledger.settings.set`, `ledger.chart.install`, `money.packs.status` |
| old T18LS15 (part), T18LS16 | Blocks `ledger.lines` and `ledger.summary` (design 4.2), feature `ledger.core`, lazy, `docs/BLOCKS.md` | the `ledger` hook → `ledger.entries.check`, `ledger.entries.post`, `ledger.entries.reverse`, `ledger.settings.get` |
| old T18LS17 (part) | Template `ledger_pages.json` and the navigation section "Accounting" | records procedures, the `ledger` hook |
| old T18LS19 | `e2e/ledger.spec.ts` (install the Swedish chart, map roles, an entry of three lines with its difference, post, its number, reverse); accessibility scans | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T18LS17 → T18LS16, T18LS18 → T18LS17, T18LS20 → T18LS18, T18LS21 → T18LS19, T18LS22 → T18LS20, T18LS23 → T18LS21, T18LS24 → T18LS22, T18LS25 → T18LS23, T18LS26 → T18LS24, T18LS27 → T18LS25; removed: T18LS16, T18LS19.

## Step outline

Tier and effort are suggestions. T18LS02, T18LS03, T18LS08, T18LS09, T18LS10, T18LS12 and T18LS15 change what
the database refuses, write records as the system, decide who may post or serve a copy of record data;
their review is by Fable at `high`, an agent that did not see the work. Each step leaves `pnpm verify`
green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T18LS01 | Accounts, balances, settings tables | build | `1800` (with `pack_id`, Q18.36), `1801`, `1803` with their functions and grants, Drizzle, factories, extras; tenancy.md §1.4 with its record line. Proven by `pnpm db:migrate`, `pnpm test packages/db` | opus, high | opus, high | Q18.20 |
| T18LS02 | Journal tables and triggers | build | `1802` (two typed tables, `ledger_entry_check`, `ledger_entry_balances`), Drizzle, factories, extras. Proven by `pnpm db:migrate`, `pnpm test packages/db` | opus, high | fable, high | Q18.20, Q18.21 |
| T18LS03 | Database guard tests | test | `packages/db/test/ledger/guards.test.ts` (KL2), as the client role. Proven by the test | opus, high | fable, high | Q18.21 |
| T18LS04 | Registry and error map | build | `typed-tables/ledger.ts`, the line in `typed-tables.ts`, the four codes in the store's map, records.md with its record line; tests. Proven by `pnpm test packages/records`, `pnpm test:contract` | opus, high | opus, high | Q18.22 |
| T18LS05 | Key and contract | build | `ledger.core`; `contract/ledger.ts`, schemas, the group in both indexes. Proven by `pnpm verify` | sonnet, high | opus, medium | Q18.23 |
| T18LS06 | Template types | build | The five type files; a test that the template is sound and every ledger column is mapped. Proven by `pnpm test packages/server/test/crm-template.test.ts`, `pnpm seed:templates` | opus, high | opus, high | Q18.24 |
| T18LS07 | Chart install | build | `context.ts`, `accounts.ts`, `ledger.chart.install`, the `chart` applier, tests (twice, free numbers, roles, fixture packs, `no_country_pack`). Proven by `pnpm test packages/server/test/ledger/accounts.test.ts` | opus, high | opus, medium | Q18.25 |
| T18LS08 | Charts per pack | build | The account-pack rule (the column `pack_id` and its index are written into `1800` by T18LS01) in saves, `account_other_pack` in `ledger_entry_check` and the store's map, the vocabulary and `checkChart` test; `packages/server/test/ledger/packs.test.ts` (a tenant with a Swedish and a US entity: both charts, numbers that overlap, a refused cross-pack line). Proven by the test, `pnpm test packages/db` | opus, high | fable, high | Q18.36 |
| T18LS09 | Posting | build | `post.ts`, `ledger.entries.post`, `.check`, permissions.md §6.1/§6.2 and the allow list with its record line; `post.test.ts` (every refusal, repeat-safe, copy columns, `vat_role`). Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q18.26, Q18.29 |
| T18LS10 | Reversal | build | `reverse.ts`, `ledger.entries.reverse`, tests (every refusal, dates, status). Proven by `pnpm test packages/server/test/ledger/reverse.test.ts` | opus, high | fable, high | Q18.27 |
| T18LS11 | Balances, numbers, latency | test | `balances.test.ts` (KL1), `gap-free.test.ts` (KL3), `post-latency.test.ts` (KL4). Proven by the three tests | opus, high | opus, high | Q18.21, Q18.26 |
| T18LS12 | Figures and the balances rule | build | `balances.ts` (both engines, `fullLedgerReader`, `verifyBalances`), permissions.md §5.2 with its record line; tests of both engines and of every policy shape. Proven by `pnpm test packages/server/test/ledger/sums.test.ts`, `pnpm test:contract` | opus, high | fable, high | Q18.28 |
| T18LS13 | Settings | build | `settings.ts`, the two procedures. Proven by `pnpm test packages/server/test/ledger/settings.test.ts` | sonnet, high | opus, medium | Q18.30 |
| T18LS14 | Handlers complete | build | Every procedure of design 4.2 wired in `procedures/ledger.ts` with feature, grant and action checks; procedure tests. Proven by `pnpm test packages/server/test/ledger` | sonnet, high | opus, medium | Q18.23 to Q18.30 |
| T18LS15 | Isolation and matrix | test | K1 cases 1 to 5 and K2 cases 1 to 4. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q18.33 |
| T18LS16 | Hook | build | The hook member and provider; tests. Proven by `pnpm test packages/blocks/test/ledger packages/runtime` | opus, high | opus, medium | Q18.31 |
| T18LS17 | Roles | build | `roles.json` rules, the `finance` role if absent. Proven by the template test, `pnpm seed:templates` | sonnet, high | opus, high | Q18.32 |
| T18LS18 | Upgrade test | test | The upgrade test of Q18.34. Proven by `pnpm test packages/server/test/ledger/upgrade.test.ts` | opus, medium | opus, medium | Q18.34 |
| T18LS19 | Verify tool and runbook lines | build | `tools/ledger/verify-balances.mjs` run against the seed; its runbook entry. Proven by `node tools/ledger/verify-balances.mjs` | sonnet, medium | opus, medium | Q18.28 |
| T18LS20 | Integration | integrate | The whole flow through the API and the template with period locks of part 15 and numbering of part 14; repairs. Proven by `pnpm verify` | opus, high | opus, high | all |
| T18LS21 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q18.20 to Q18.34, Q18.36 |
| T18LS22 | Upgrade measurement | test | `pnpm kpi:k4 --gate` with the four migrations; result in the report | sonnet, medium | none | Q18.20 |
| T18LS23 | Seed data | build | The local seed (`tools/seed/`) gives the demo tenant's Swedish entity the Sweden pack applied (chart and roles) and a dozen posted entries. Proven by `pnpm seed`, `node tools/ledger/verify-balances.mjs` | sonnet, medium | opus, medium | Q18.25 |
| T18LS24 | Bundle check | test | `pnpm kpi:k6 --gate`; repairs a regression by lazy loading. Result in the report | sonnet, medium | none | Q18.31 |
| T18LS25 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KL1 to KL4 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T18LS26 | Documents | docs | The lines of Q18.35. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q18.35 |

Order: T18LS01 first; T18LS02 after it; T18LS03 after T18LS02; T18LS04 after T18LS02; T18LS05 after
T18LS01; T18LS06 after T18LS04; T18LS07 after T18LS05 and T18LS06; T18LS08 after T18LS07; T18LS09 after
T18LS08; T18LS10 and T18LS11 after T18LS09; T18LS12 after T18LS09; T18LS13 after T18LS07; T18LS14 after
T18LS10, T18LS12 and T18LS13; T18LS15 after T18LS14; T18LS16 after T18LS14; T18LS17 after T18LS06;
T18LS18 after T18LS17; T18LS19 after T18LS12; T18LS23 after T18LS17; then T18LS20, T18LS21, T18LS22,
T18LS24, T18LS25, T18LS26 in that order.
