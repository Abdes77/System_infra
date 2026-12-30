# Spec of track T18L: the ledger core

Part 18 of `docs/plan/BUILD_ORDER.md`, the core of work group M5 of `docs/plan/ROADMAP.md`: a chart
of accounts, journal entries written as drafts and posted with a gap-free number, the database's
guarantee that a posted entry balances and never changes, monthly balances kept by the database,
reversal, ledger settings, the entry blocks and the template content. The design is
`docs/design/part-18.md` (D2 to D15, sections 3.1, 4.2, 5, 6, 7, 8, 9, 10 "Posting"); it holds the
exact names and this spec points at them. Step ids are `T18LS01` to `T18LS26` (26 steps; some numbers are split, merged or gone, see "Step outline"). Migrations: tenant
`1800_ledger_accounts.sql`, `1801_ledger_balances.sql`, `1802_ledger_journal.sql`,
`1803_ledger_settings.sql`, `1804_ledger_guard_repair.sql` (T18LS03), `1805_rt_ledger_entry_posted_idx.sql` (the merge
of `main`); platform `4174_retained_kinds.sql` (T18LS08c, numbered after 4172 of `main`); a further repair is 1807. No online step. Branch `claude/final-build-t18l`. Needs: T15D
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
  `packages/records/src/store/system-fields.ts`. There is no `tenant_fn.period_open`: the period rule is
  inside `document_guard`. Reads by the system inside a change are not T15D's: T18LS04b adds `systemReads`.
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

- **Q18.20 Tables.** The four migrations of design 3.1 and the repairs 1804 and 1805 with every column, check, index, grant and
  trigger; `tenant_fn.ledger_account_guard`, `tenant_fn.ledger_balances_guard`,
  `tenant_fn.ledger_entry_check`, `tenant_fn.ledger_entry_balances`; Drizzle descriptions, row factories,
  extras lines; tenancy.md §1.4 with a record line.
- **Q18.21 Database guarantee.** As the client role: a posting of an entry with fewer than two lines,
  unequal sides, a line with both or no side, a negative amount, an amount in another currency, a copy
  column that differs from the header (`entry_number` included), an unknown, deleted or inactive account is refused; an entry cannot be inserted
  as posted or reversed; a posted entry or its lines cannot change or be deleted; `ledger_balances` cannot be written except by the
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
  and code of design 4.2, the copy columns (with the entry's number on each line, for the account statement) and `vat_role` of design D7 and D17, `assertPeriodOpen` for
  area `ledger`, `lockEntityCurrency`, the number at posting; `ledger.entries.post`,
  `ledger.entries.check`; event `ledger.entry.posted`; a repeated `commandId` returns the first answer.
- **Q18.27 Reversal.** `reverse.ts`: `reverseEntry` and `reverseSystemEntry` (design D13, 4.2; the latter
  takes optional balanced `extraLines` for T18A, never open to the manual reversal);
  `ledger.entries.reverse`; event `ledger.entry.reversed`.
- **Q18.28 Figures.** `balances.ts`: `fullLedgerReader`, `ledgerSums` (both engines, the engine
  choice of design D10; each answer is one snapshot and never an incomplete sum, also above 1,000
  accounts), `ledgerSumsSystem`, `verifyBalances`; permissions.md §5.2 (the sentence of design section 6 and
  one on the statement in `packages/records/src/store/ledger-sums.ts`) with a record line; `tools/ledger/verify-balances.mjs`.
- **Q18.29 System importers.** permissions.md §6.1, §6.2 and `system-importers.allow.json` with
  `packages/server/src/ledger/accounts.ts`, `post.ts`, `reverse.ts`, `balances.ts` and the exact list in
  `system-importers.test.ts`, with record lines.
- **Q18.30 Settings.** `settings.ts`, `ledger.settings.get`, `ledger.settings.set` (roles of
  `ACCOUNT_ROLES`, accounts of an allowed kind, `autopost_from`). The page
  `apps/client/src/views/settings/ledger.tsx` at `/settings/ledger` with route and menu line is
  deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q18.31 Blocks.** Moved to TUI15 by `docs/design/part-60.md`, R-A: D11 there allows no new hook member, and
  the views and operations that take its place need TBLK2 and TBLK3 in `main`, which are not there (29 December
  2026). T18LS16 left the plan. Here only a list in `docs/ARCHITECTURE.md` of what the server offers to the row
  T18L of part 60, and what has no procedure yet (T18LS26). The blocks `ledger.lines` and `ledger.summary` stay in
  UI_DEFERRED.md (owner, 9 December 2026).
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
- **Q18.37 Kept books.** When a tenant is deleted, its kept posted and reversed entries can be read from the kept files alone: the chart of
  accounts is kept too (`RETAINED_ON_DELETION`, kind `ledgeraccounts`, platform migration 4174), only the columns bookkeeping needs, and
  no shorter than the entries. Entries and lines are kept by T15D's path already; `ledger_balances` is not kept (sums of kept lines).
- **Q18.35 Documents.** `docs/ARCHITECTURE.md` (the ledger), `docs/BLOCKS.md`, `docs/HOWTO.md` (none
  unless a recipe changed), `docs/RUNBOOK.md` (`verify-balances`; a posting refused for a locked period;
  closing a year by locking `all`), `docs/HUMAN_TODO.md` (the T18L line of design section 8),
  `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KL1 balances equal line sums | 0 differences after 2,000 random postings and reversals, three entities, two fiscal years, 50 at a time | `KL_RUN=1 pnpm test packages/server/test/ledger/balances.test.ts` through `t18l-checks.mjs kl KL1` |
| KL2 database guarantee | 100 % of attack statements refused | `KL_RUN=1 pnpm test packages/db/test/ledger/guards.test.ts` through `kl KL2` |
| KL3 gap-free numbers | 200 parallel postings in one scope, 20 unbalanced: 180 consecutive numbers, 0 duplicates | `KL_RUN=1 pnpm test packages/server/test/ledger/gap-free.test.ts` through `kl KL3` |
| KL4 posting latency | 50 lines, p95 at most 800 ms over 100 runs on the build machine | `KL_RUN=1 pnpm test packages/server/test/ledger/post-latency.test.ts` through `kl KL4` |
| K1 isolation leaks | 0; five tables, every `ledger.*` procedure of the track covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000, with 1800 to 1805 and 4174 applied under load | `pnpm kpi:k4 --gate` |
| K6 bundle | targets 150 ms and 350 kB; not worse than at the start (at most 1.0 kB and 30 ms more; start = median of three runs) | `pnpm kpi:k6 --gate` through `k6 start`, `k6 compare` |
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
| `docs/contracts/records.md` | §3.2 (option ids may hold dots) | T18LS04a |
| `docs/contracts/records.md` | the database-refusal clause T15D wrote (§6.8 to §6.10) | T18LS04 |
| `docs/contracts/records.md`, `docs/contracts/permissions.md` | §3.5; §6.1 (`systemReads` belongs to the system module) | T18LS04b |
| `docs/contracts/permissions.md`, `packages/permissions/test/contract/system-importers.allow.json`, `system-importers.test.ts` | §6.1, §6.2 (four importers) | T18LS07b |
| `docs/contracts/permissions.md` | §5.2 (ledger balances), §6.1 (`balances.ts`) | T18LS12b |
| `docs/contracts/records.md` | §6.1 (the store's member `systemValues`), §6.8 (`systemValues`, `legalEntityId` of a create) | T18LS08b |

Each with a `- CONTRACT` line and the review report of its step naming the file by full path; several steps
change the same file, each with its own record line and hash. T18LS09, T18LS10 and T18LS21 correct a
sentence of permissions.md §6.1 only when the code differs from it.

## Out of scope

- Automatic posting and tax accounts (T18A); reports (T18R); VAT (T18V); SIE (T18S); workflows (T18W).
- Closing entries, revaluation, budgets, consolidation, bank reconciliation (design section 1).

## Decisions taken by default

- Accounts, entries and lines are records in typed tables (design D2); one chart per pack in a tenant (D3 as re-cut).
- The database refuses unbalanced postings and keeps monthly balances (D4, D5).
- One gap-free series `JE-{FY}-{seq:6}` per entity and fiscal year (D6).
- Balances only for full ledger readers; everyone else through their own store (D9, D10).
- Only manual and opening entries are reversed by hand (D13).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are. Since then `docs/design/part-60.md` gives them to TUI15 (rule R-A), which
registers views and operations where this table says "the `ledger` hook". No step here builds a screen or adds a row to `UI_DEFERRED.md`.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T18LS12 (part) | Client `/settings/ledger` (account roles, accounts of an allowed kind, `autopost_from`; chart install), route and menu line | `ledger.settings.get`, `ledger.settings.set`, `ledger.chart.install`, `money.packs.status` |
| old T18LS15 (part), T18LS16 | Blocks `ledger.lines` and `ledger.summary` (design 4.2), feature `ledger.core`, lazy, `docs/BLOCKS.md` | the `ledger` hook → `ledger.entries.check`, `ledger.entries.post`, `ledger.entries.reverse`, `ledger.settings.get` |
| old T18LS17 (part) | Template `ledger_pages.json` and the navigation section "Accounting" | records procedures, the `ledger` hook |
| old T18LS19 | `e2e/ledger.spec.ts` (install the Swedish chart, map roles, an entry of three lines with its difference, post, its number, reverse); accessibility scans | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T18LS17 → T18LS16, T18LS18 → T18LS17, T18LS20 → T18LS18, T18LS21 → T18LS19, T18LS22 → T18LS20, T18LS23 → T18LS21, T18LS24 → T18LS22, T18LS25 → T18LS23, T18LS26 → T18LS24, T18LS27 → T18LS25; removed: T18LS16, T18LS19.

## Step outline

The steps as planned on 23 December 2026 after the first review, corrected on 29 December after `main` 4117a9995; `autobuild/plan.json` and the briefs in
`autobuild/steps/` hold the detail, `autobuild/steps/NEEDS.md` the reasons and the merges. Every review is by
Opus at `high`, an agent that did not see the work; those the first outline gave to Fable, and those that decide
isolation or rights, are in `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Build | Covers |
| --- | --- | --- | --- | --- |
| T18LS01 | Account, balance and settings tables (1800, 1801, 1803), their lists, tenancy.md 1.4, start readings | build | opus, high | Q18.20, Q18.36 |
| T18LS05 | Feature key ledger.core and the contract of the six ledger procedures (defined, not joined yet) | build | opus, high | Q18.23 |
| T18LS07a | Ledger types by key, the pure rules of posting and of the chart install, and the vocabulary proof | build | sonnet, medium | Q18.25, Q18.26, Q18.36 |
| T18LS04a | Option ids of choice fields may hold dots (records.md 3.2), needed by the report lines of an account | build | opus, high | Q18.24 |
| T18LS13 | Ledger settings: read and set the account roles, automatic posting and its start day | build | opus, high | Q18.30, Q18.36 |
| T18LS12a | The full-ledger-reader rule against every shape of policy | build | opus, high | Q18.28 |
| T18LS02 | Journal tables and triggers (1802): entries, lines, the posting check, the balances, the account guard; K4 | build | opus, high | Q18.20, Q18.21, Q18.36 |
| T18LS03 | Attack tests of the database guarantee (KL2) | test | opus, high | Q18.21 |
| T18LS04 | Typed-table registry of the ledger, its database refusals in the store, records.md | build | opus, high | Q18.22, Q18.36 |
| T18LS04b | System reads inside a transaction (`systemReads` in `@erp/records/system`) | build | opus, high | Q18.25, Q18.26, Q18.28 |
| T18LS06 | The five record types of the ledger in the CRM template | build | opus, high | Q18.24 |
| T18LS17 | Roles of the ledger: admin and finance hold post, sales and viewer nothing | build | sonnet, medium | Q18.32 |
| T18LS07b | Chart install from the country pack, the chart applier, and the system importers of the ledger | build | opus, high | Q18.25, Q18.29 |
| T18LS08c | A deleted tenant's kept books can be read: the chart of accounts is kept too | build | opus, high | Q18.37 |
| T18LS09 | Posting: postEntry, createSystemEntry, postManualEntry, checkEntryFor | build | opus, high | Q18.26 |
| T18LS12b | Ledger figures: both engines, system sums, verifyBalances, permissions.md 5.2 | build | opus, high | Q18.28 |
| T18LS10 | Reversal of an entry; balances (KL1), gap-free numbers (KL3) and posting latency (KL4) | build | opus, high | Q18.21, Q18.26, Q18.27 |
| T18LS08b | Charts per pack: which pack an account saved by a person belongs to | build | opus, high | Q18.36 |
| T18LS14 | The six ledger procedures joined to the API, with their isolation inputs | build | opus, high | Q18.23, Q18.25, Q18.26, Q18.27, Q18.30 |
| T18LS15 | Isolation cases 1 to 5 and permission cases 1 to 4 of part 18 | test | opus, high | Q18.33 |
| T18LS18 | Upgrade test: a tenant on the previous CRM template takes the ledger; tools/ledger/verify-balances.mjs with its runbook entry; the seed: the demo tenant keeps books | build | sonnet, medium | Q18.25, Q18.28, Q18.34, Q18.35 |
| T18LS20 | Integration: the whole flow with period locks and numbering; repairs | integrate | opus, high | Q18.21, Q18.25, Q18.26, Q18.27, Q18.28, Q18.30, Q18.33 |
| T18LS21 | Harden: attacks across the track, open review points, threat model | harden | opus, high | Q18.20, Q18.21, Q18.26, Q18.33, Q18.36, Q18.37 |
| T18LS25 | Acceptance run of track T18L (one full verify, started by the orchestrator; suites and KPIs by the gate) | accept | sonnet, medium | Q18.20, Q18.21, Q18.22, Q18.23, Q18.24, Q18.25, Q18.26, Q18.27, Q18.28, Q18.29, Q18.30, Q18.32, Q18.33, Q18.34, Q18.36, Q18.37 |
| T18LS26 | Documents: architecture, runbook, human to-do, build report | docs | sonnet, medium | Q18.31, Q18.35 |

Changed against the first outline: T18LS07 is split into S07a (pure rules) and S07b (writes), T18LS08 into the
vocabulary proof (in S07a) and S08b (saves), T18LS12 into S12a (reader rule) and S12b (figures); new are S04a (dots in
option ids) and S04b (system reads), and S08c (29 December 2026: found by the review of the merge of `main`); T18LS19 went into S23, T18LS22 (K4) into S02's gate, T18LS24 (K6) into S25's gate. T18LS16 (the hook) went to TUI15 on
29 December 2026 (Q18.31). On 30 December 2026 T18LS11 was joined to T18LS10 and T18LS23 to T18LS18: one build, one review and one whole
`pnpm verify` for each pair, with the checks and tests of both.

T18LS25 runs `pnpm accept:run --only test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6
--strict` (split over gate commands), KL1 to KL4 and `node tools/accept/run.mjs --floor`. The suite `verify` is **not** in
that list (its limit there is 1,000 s, shorter than a full run; no limit is raised): the step's own full run, started by the orchestrator, is named
in the report and in the build report, and the track is ready only after one more full `pnpm verify` after the last merge
of `main` (`docs/DECISIONS.md`, "Final build, track T18L").

Order: the order of the table. The steps are built one after another: all worktrees share one test database.
