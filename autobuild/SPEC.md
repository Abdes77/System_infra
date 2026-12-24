# Spec of track T16C: stock in warehouses

Part 16 of `docs/plan/BUILD_ORDER.md`, the core of work group M3 of `docs/plan/ROADMAP.md`:
warehouses, stock moves of five kinds that are written as drafts and posted with a gap-free
number, a stock ledger and balances valued at moving average cost per warehouse, reversals,
reorder levels, counts, and the template content, blocks and pages that show them. The design is
`docs/design/part-16.md` (D2 to D17, D20, sections 3.1, 3.3, 4.2 to 4.7, 5, 6, 7, 8, 9, 10); it
holds the exact names and this spec points at them. Step ids are `T16CS01` to `T16CS22`.
Migrations: tenant `1600_inventory_warehouses.sql`, `1601_inventory_moves.sql`,
`1602_inventory_ledger.sql`, `1603_inventory_reorder.sql`. No online step. Branch
`claude/final-build-t16c`. Needs: T15I (invoices: the `product` type, and through it T15D, T15K,
T12D, T12C, T12B, part 14, T03, T07D, T02A) and T16V (`@erp/stock`).

Words: a *warehouse* is an org unit of kind `warehouse` with a row in
`tenant.inventory_warehouses`; a *move* is a stock document of kind `receipt`, `issue`,
`transfer`, `adjustment` or `count`; *posting* makes it a legal, unchangeable record and writes
its *entries* (the stock ledger) and updates the *balances* (on hand and value per product and
warehouse); a *reversal* is a new move with the original's entries turned; the *base currency*
is the legal entity's. *Admin* means a member holding the grant `customize`.

## Where the track starts

State on 24 December 2026: T15DS01 to T15DS07 and T12D are in this branch. `documents.ts` (T15DS08),
`takePostingNumber` and `autoNumber.at` (T15DS09) are not built; T15I is not merged. `autobuild/steps/WAITS.md` says which step waits for what.

- From T15D: `TYPED_TABLES` and `typedTable`, `documentTypeOf`, `fieldOfColumn`, `isSystemField`
  (`packages/records/src/model/typed-tables.ts`); `tenant_fn.document_guard`,
  `document_line_guard`, `period_guard` and the table `tenant.period_locks`; `lockDocument`, `readChildren`, `writeSystemColumns`,
  `insertSystemRows`, `takePostingNumber` in `packages/records/src/store/documents.ts`
  (`@erp/records/system`); `autoNumber.at: 'post'`; `assertPeriodOpen` and the `finance.periods`
  page listing the area `inventory`; the error mapping of the store.
- From T15I: `templates/crm/objects/product.json` (fields `kind` with `goods`/`service`, `unit`),
  `invoicing_pages.json` with the Product page, the roles `finance`, `sales`, `viewer`, `admin`;
  the shape of `packages/server/src/invoicing/` (posting, `invoicingTypes`), the K1 and K2 files of
  part 15 as models.
- From T12B to T12D: `tenant.org_units` (`kind`, `code`, `archived_at`), `org.unitsList`,
  `org.unitSave`; the `orgUnit` field type, `checkOrgUnitValues`; the role variable
  `user.orgUnitsBelow`; field tags and tag rules; `TypeRule.actions` and
  `store.allows(typeId, action, recordId?)`.
- From part 14: `getEntity`, `lockEntityCurrency`, `rateSourceFor`, `convertAmount`, `{FY}` with
  `perFieldId`, the entity's time zone. From T03: `claimCommand`, `completeCommand`, the history
  writer (`packages/records/src/store/history.ts`) and `store.history`. From T02A: `defineJob`,
  `onEvent`, `runJobsUntilIdle`, a K1 case per job.
- From T16V: `@erp/stock` (`parseQty`, `formatQty`, `valueOf`, `planMove`, `planReversal`, …).
- The CRM template (`templates/crm/objects/`), `docs/HOWTO.md` "Add a record type to the CRM
  template", `pnpm seed:templates`, the upgrade path staff use.
- The planner compares every name above with the merged code; where one differs, the merged name
  is used and the behaviour of the design stays.

## Requirements

- **Q16.9 Registry members.** `TypedTableDef` gains `history?: boolean` (default `true`) and
  `keys?` (design 4.2); T03's history writer skips the `record_versions` row for a table registered
  `history: false` and `store.history` returns no entry for its types; every other table keeps its
  history. Such a table's rows are written once and never changed, so background writes leave them alone.
  records.md §1.5 and §6.13 (T03's history clause, under the number T03 gave it) with
  record lines (design section 6).
- **Q16.10 System rows by key.** `lockSystemRowByKey` and `readSystemRows` in `documents.ts`,
  exported from `@erp/records/system` (design 4.2): an undeclared key is `InvalidChangeError`;
  two transactions inserting the same key end with one row and both holding it in turn; index
  entries and history (when kept) as `insertSystemRows` writes them; no event of its own, as T15D's
  system functions have none: it answers `created`, and the caller's change emits `record.created`;
  everything inside the given tenant transaction.
- **Q16.11 Tables.** `1600` to `1603` exactly as design 3.1 (columns, checks, indexes, triggers,
  grants, `tenant_fn.protect`); Drizzle descriptions, row factories, extras lines;
  `packages/records/src/model/typed-tables/inventory.ts` and its line in `typed-tables.ts`; a test
  that each trigger's column arguments equal the registry; tenancy.md §1.4 with a record line.
  As the client role: a posted move and its lines refuse every change and every delete, and an
  entry refuses update and delete.
- **Q16.12 Feature key and package access.** `inventory.core` in `packages/config/src/features.ts`
  ("Stock in warehouses: stock moves, balances, the stock ledger, reorder levels"), in no plan;
  the dependency rules let `server` and `blocks` import `@erp/stock`.
- **Q16.13 Template types.** The five type files and the `standard_cost` field of design 4.6
  (every declared column mapped; `STK-{FY}-{seq:6}` at post; tags `financial`; `warehouse`,
  `product`, `entry_date` of `stock_entry` and `warehouse`, `product` of `stock_balance` flagged
  `indexed`). Template object ids made once with `newId()`. The template is sound (`stackIssues`
  empty) and `pnpm seed:templates` publishes it.
- **Q16.14 Contract.** `packages/api-contract/src/contract/inventory.ts` and `schemas/inventory.ts`
  with the six procedures of design 4.3, the group `inventory` in both indexes.
- **Q16.15 Warehouses.** `packages/server/src/inventory/warehouses.ts` and
  `inventory.warehouses.list`, `.set` with every validation code of design 4.3, one change per
  save (action `inventory.warehouse.save`, event `inventory.warehouse.saved`).
- **Q16.16 Preview.** `context.ts` (`inventoryTypes`, `inventory_not_installed`),
  `plan-input.ts`, `preview.ts` and `inventory.moves.preview` (design 4.4): everything through the
  caller's store; `onHand`, `after` null for a balance the caller cannot read; `value`,
  `totalValue` null when the line's `value` field is hidden for the caller.
- **Q16.17 Posting.** `post.ts` (`postStockMove`, `postMoveInChange`, `createStockMove`, design 4.5
  and section 10) and `inventory.moves.post`: every step, check and refusal code of design 4.5
  (`inventory_not_installed`, `not_warehouse`, `archived_entity`, `no_rate`, `not_draft`,
  `CONFLICT`, `no_lines`, `move_date_required`, `to_warehouse_required`, `same_warehouse`,
  `entity_mismatch`, `unknown_product`, `not_stock_item`, `currency_mix`, `period_locked`, and the
  plan's issues at `lines.<line id>.<field key>`), balances locked in one order, the writes in the
  order of 4.5 step 6, the events of 4.5 step 7, the history entry naming the poster; a repeated
  `commandId` returns the first answer.
- **Q16.18 Ledger and balances.** After every posting: one entry per plan entry with the columns of
  design 3.1; each touched balance's `on_hand`, `value`, `average_cost`, `cost_rate`,
  `last_entry_at` equal to the plan; the zero rule's revaluation entry; the header's `total_value`
  = Σ entries' value; a foreign-currency receipt's value converted at the rate used, stored in
  `exchange_rate`.
- **Q16.19 Reversal.** `reverse.ts` and `inventory.moves.reverse` (design D14, 4.5): the refusals
  `not_posted`, `is_reversal`, `already_reversed`, `period_locked`, `insufficient_stock`; entries
  exactly turned; the original `reversed`; one change; repeat-safe.
- **Q16.20 Reorder levels.** `reorder.ts` (`minimumsFor`, `syncReorder`), the minimums and
  `below_minimum` written at posting, and the job `inventory.reorder.sync` (design D16, 4.4):
  type filter first; the pair of the rule and, after a change of warehouse or product, the old
  pair; no balance created by the job; writes only what changed; registered in
  `registerServerJobs()`.
- **Q16.21 Counts.** `count.ts` and `inventory.moves.fillCount` (design 4.4): lines for products
  with a readable, non-zero balance not yet on the count, at most 1,000, one change; `not_draft`,
  `not_count`, `FORBIDDEN`.
- **Q16.22 System importers.** permissions.md §6.1 and §6.2 and `system-importers.allow.json` with
  `packages/server/src/inventory/post.ts`, `reverse.ts`, `reorder.ts`, with a record line.
- **Q16.23 Isolation and permissions.** K1 cases 1 to 8 and K2 cases 1 to 6 of design section 5;
  reviewer items 1 to 3 and 6 examined by an agent that did not see the work.
- **Q16.24 Hook and blocks.** The optional hook member `inventory`
  (`packages/blocks/src/hooks.ts`, the runtime provider); catalog namespace `inventory`; no CRM
  word. The blocks `inventory.lines`, `inventory.summary` of design 4.7 (registration in
  `standard.ts` with feature `inventory.core`, lazy loading, `docs/BLOCKS.md`) are built by track
  TUI13 ("Screens" below).
- **Q16.25 Settings page.** Built by track TUI13, not here: `apps/client/src/views/settings/inventory.tsx` at `/settings/inventory`
  with a menu line (design 4.7).
- **Q16.26 Template pages and roles.** `roles.json` with the `warehouse` role and the rules of
  design 4.6. `inventory_pages.json`, the navigation section and the Product page's stock node
  are built by track TUI13. The rules of the role `finance` follow T15IS14, which makes the role.
- **Q16.27 Upgrade.** A test that a tenant on the previous CRM template version, with its own
  changes (including one to `product`), takes the upgrade and keeps its data and changes; the new types and roles arrive (the inventory pages of TUI13 will appear only with the key).
- **Q16.28 Speed.** KS1 and KS4 (design section 9) at target; `tools/perf/stock-ledger.ts` and the
  script `perf:stock` in `package.json`.
- **Q16.29 Consistency and concurrency.** KS2 and KS3 (design section 9) at target.
- **Q16.30 Documents.** `docs/ARCHITECTURE.md` (inventory: tables, posting, valuation, the
  registry members), `docs/BLOCKS.md`, `docs/HOWTO.md` ("Add a typed table" gains `history` and
  `keys`), `docs/RUNBOOK.md` (a posting refused below zero; reading a stock card; why a
  revaluation entry exists), `docs/THREAT_MODEL.md` (entries unchangeable by grant; system rows by
  key), `docs/HUMAN_TODO.md` (the two T16C lines of design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KS1 posting latency | 50 lines, p95 at most 800 ms over 100 runs on the build machine | `pnpm test packages/server/test/inventory/post-latency.test.ts` |
| KS2 ledger consistency | 0 differences between any balance and the sum of its entries after every server test of the track | `pnpm test packages/server/test/inventory` |
| KS3 concurrency | 200 parallel postings, 20 refused: balances equal a sequential replay and Σ entries; no deadlock | `pnpm test packages/server/test/inventory/concurrency.test.ts` |
| KS4 stock card speed | p95 at most 300 ms, page 1 and page 21, at 1,000,000 entries in one tenant | `pnpm perf:stock` |
| K1 isolation leaks | 0; six tables, every `inventory.*` procedure, job `inventory.reorder.sync` covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K3 list speed | not worse than at the start | `pnpm kpi:k3` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; the stock screens and their suite are track TUI13) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing, until staff apply the CRM upgrade, `inventory.core` is on and track TUI13 has built the screens. Then: an
"Inventory" section with Stock moves, Stock levels, Stock ledger and Reorder rules; a stock list on
each product; Settings, Inventory to set up warehouses. A draft move shows what will be on hand
after it; "Post" gives the next number and locks the move; "Reverse" undoes it with a new move;
a count is filled from the books with one click.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/records.md` | §1.5 (`history`, `keys`), §6.13 (the history exception) | T16CS01a |
| `docs/contracts/tenancy.md` | §1.4 (the six tables' grants) | T16CS02 |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` | T16CS07 (`post.ts`), T16CS08 (`reverse.ts`), T16CS09 (`reorder.ts`) |

Each with a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- Invoices taking goods out of stock (T16I); the workflow step and the low-stock alert (T16W).
- Lots, serials, bins, unit conversions, FIFO, landed cost, goods in transit, reservations,
  returns from credit notes, a `{UNIT}` number token (design section 1, D17).
- Ledger postings (part 18); purchase orders and receipts (part 17).

## Decisions taken by default

- Moves, ledger and balances are records of typed tables (design D2); warehouses are org units
  with a settings row (D3); one move table for five kinds (D4).
- Moving average per product and warehouse (D5); negative stock refused unless the warehouse
  allows it (D8); the zero rule (D7).
- No history rows for the ledger; balances keep theirs (D11).
- One number series `STK-{FY}-{seq:6}` per legal entity for every kind; the entity comes from the
  warehouse (D13).
- `post` is a named action; the `warehouse` role holds it for its own units (D15).

## Screens: built by track TUI13

Rule 16 of `autobuild/RULES.md` (owner, 23 December 2026) builds screens with their feature and ended the
rule of 9 December 2026. The board gives the stock screens to track **TUI13** (part 59, chain C;
`autobuild/tracks/part-59.json`), which waits for this track. So T16C builds none and adds no row to
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs the screens call stay in the steps above,
and T16CS22 writes down what TUI13 needs. Existing screens keep working and their tests stay as they are.
The table is what TUI13 builds.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T16CS14 (part), T16CS15 | Blocks `inventory.lines` and `inventory.summary` (design 4.7), registered with feature `inventory.core`, lazy, `docs/BLOCKS.md` | the `inventory` hook → `inventory.moves.preview`, `inventory.moves.post`, `inventory.moves.reverse`, `inventory.moves.fillCount`, `inventory.warehouses.list` |
| old T16CS16 | Client `/settings/inventory` (warehouses, reorder settings; design 4.7) with a menu line | `inventory.warehouses.list`, `inventory.warehouse.save`, `inventory.reorder.sync` |
| old T16CS17 (part) | Template `inventory_pages.json`, the navigation section, the Product page's stock node | records procedures, the `inventory` hook |
| old T16CS19 | `e2e/inventory.spec.ts` (warehouse, receipt, transfer, issue refused below zero, count filled and posted, reversal; a `warehouse` user sees only its unit and no cost); accessibility scans | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T16CS17 → T16CS15, T16CS18 → T16CS16, T16CS20 → T16CS17, T16CS21 → T16CS18, T16CS22 → T16CS19, T16CS23 → T16CS20, T16CS24 → T16CS21, T16CS25 → T16CS22; removed: T16CS15, T16CS16, T16CS19.

## Step outline

The plan (`autobuild/plan.json`) split and reordered these steps; `autobuild/steps/WAITS.md` maps them. Reviews named
Fable run on Opus at high and are owed.

Tier and effort are suggestions. T16CS01, T16CS02, T16CS07, T16CS08, T16CS09, T16CS12 and T16CS13
change what the store or the database allows, write records as the system, or prove isolation and
permissions; their review is by Fable at `high`, an agent that did not see the work. Each step
leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T16CS01 | Registry members and system rows by key | build | `history`, `keys` in the registry; the history exception in T03's writer; `lockSystemRowByKey`, `readSystemRows`; records.md §1.5, §6.13 with record lines; `stock-keys.test.ts` (on a scratch typed table registered by the test). Proven by `pnpm test packages/records`, `pnpm test:contract` | opus, high | fable, high | Q16.9, Q16.10 |
| T16CS02 | Tables and key | build | `1600` to `1603`, Drizzle, factories, extras, the registry file, the trigger-argument test, `stock-guards.test.ts`; tenancy.md §1.4 with its record line; `inventory.core`; the dependency rule for `@erp/stock`. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm test packages/records` | opus, high | fable, high | Q16.11, Q16.12 |
| T16CS03 | Template types | build | The five type files, `standard_cost`; a test that the template is sound and every inventory column is mapped. Proven by `pnpm test packages/server/test/crm-template.test.ts`, `pnpm seed:templates` | opus, high | opus, high | Q16.13 |
| T16CS04 | Contract | build | `inventory.ts` contract and schemas, the group in both indexes. Proven by `pnpm verify` | sonnet, high | opus, medium | Q16.14 |
| T16CS05 | Warehouses | build | `warehouses.ts`, the two handlers, `warehouses.test.ts`. Proven by `pnpm test packages/server/test/inventory/warehouses.test.ts` | opus, high | opus, high | Q16.15 |
| T16CS06 | Context and preview | build | `context.ts`, `plan-input.ts`, `preview.ts`, the handler, `preview.test.ts` (hidden balances and values). Proven by `pnpm test packages/server/test/inventory/preview.test.ts` | opus, high | opus, high | Q16.16 |
| T16CS07 | Posting | build | `post.ts`, the handler, permissions.md §6.1/§6.2 and the allow list with a record line; `post.test.ts` (every refusal, each kind, foreign-currency receipt, negative stock allowed and refused, counts, the zero rule, repeat-safe). Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q16.17, Q16.18, Q16.22 |
| T16CS08 | Reversal | build | `reverse.ts`, the handler, the allow-list line with its record line, `reverse.test.ts`. Proven by the test | opus, high | fable, high | Q16.19, Q16.22 |
| T16CS09 | Reorder levels | build | `reorder.ts`, the job and its registration, the minimums at posting, the allow-list line with its record line, `reorder.test.ts` (loop ends, other types ignored, old pair after a change). Proven by `pnpm test packages/server/test/inventory/reorder.test.ts` | opus, high | fable, high | Q16.20, Q16.22 |
| T16CS10 | Counts | build | `count.ts`, the handler, `count.test.ts`. Proven by the test | sonnet, high | opus, high | Q16.21 |
| T16CS11 | Consistency, concurrency, latency | test | `consistency.test.ts` hooked after every inventory server test (KS2), `concurrency.test.ts` (KS3), `post-latency.test.ts` (KS1). Proven by `pnpm test packages/server/test/inventory` | opus, high | opus, high | Q16.28, Q16.29 |
| T16CS12 | Isolation cases | test | K1 cases 1 to 8 with their inputs (the job case included). Proven by `pnpm kpi:k1 --gate` | opus, high | fable, high | Q16.23 |
| T16CS13 | Permission matrix | test | K2 cases 1 to 6. Proven by `pnpm kpi:k2 --gate` | opus, high | fable, high | Q16.23 |
| T16CS14 | Hook | build | The `inventory` hook member and provider; tests. Proven by `pnpm test packages/blocks/test/inventory packages/runtime` | opus, high | opus, medium | Q16.24 |
| T16CS15 | Roles | build | `roles.json` with `warehouse`. Proven by the template test, `pnpm seed:templates` | sonnet, high | opus, high | Q16.26 |
| T16CS16 | Upgrade test | test | The upgrade test of Q16.27. Proven by `pnpm test packages/server/test/inventory/upgrade.test.ts` | opus, medium | opus, medium | Q16.27 |
| T16CS17 | Stock card speed | test | `tools/perf/stock-ledger.ts` (seeds 1,000,000 entries for one tenant beside the K3 data, measures the list), the `perf:stock` script; KS4 in the report. Proven by `pnpm perf:stock` | opus, high | opus, medium | Q16.28 |
| T16CS18 | Integration | integrate | The whole flow with period locks, numbering, a foreign-currency receipt, the template and two roles through the API; repairs. Proven by `pnpm verify` | opus, high | opus, high | all |
| T16CS19 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q16.9 to Q16.29 |
| T16CS20 | Speed and upgrade measurement | test | `pnpm kpi:k3` against the start, `pnpm kpi:k4 --gate` with the four migrations; results in the report | sonnet, medium | none | Q16.11 |
| T16CS21 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KS1 to KS4 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T16CS22 | Documents | docs | The lines of Q16.30. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q16.30 |

Order: T16CS01, then T16CS02; T16CS03 after T16CS02; T16CS04 after T16CS02; T16CS05 after
T16CS04; T16CS06 after T16CS03 and T16CS05; T16CS07 after T16CS06; T16CS08 and T16CS09 after
T16CS07; T16CS10 after T16CS06; T16CS11 after T16CS08 and T16CS09; T16CS12 and T16CS13 after
T16CS09 and T16CS10; T16CS14 after T16CS07; T16CS15 after T16CS03; T16CS16 after T16CS15; T16CS17 after T16CS11; then T16CS18 to T16CS22 in order.
