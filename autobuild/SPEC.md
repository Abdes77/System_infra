# Spec of track T17O: purchase orders and goods receipts

Part 17 of `docs/plan/BUILD_ORDER.md`, the first half of work group M4 of `docs/plan/ROADMAP.md`:
suppliers, purchase orders written as drafts and placed with a gap-free number, goods receipts made from
an order and posted against it, closing and cancelling orders, reversing receipts, the draft
recalculation job, and the template content, blocks and pages that show them. Stock is reached only
through four neutral hooks that track T17S fills. The design is `docs/design/part-17.md` (D2 to D10,
sections 3.1, 3.3, 4.2, 4.3, 4.5, 4.6, 5, 6, 7, 8, 9, 10); it holds the exact names and this spec points
at them. Step ids are `T17OS01` to `T17OS22`. Migrations: tenant `1700_purchasing_line_guard.sql`,
`1701_purchasing_orders.sql`, `1702_purchasing_receipts.sql`. No online step. Branch
`claude/final-build-t17o`. Needs: T15I (invoices: the `company` and `product` types and, through it,
T15D, T15K, T15T, T12D, T12C, T12B, part 14, T03, T07D, T02A) and T17P (`@erp/purchasing`).

Words: a *supplier* is a company with `is_supplier`; an *order* is a document of type `purchase_order`,
*placed* when posted (status `posted`, shown "Ordered"), *cancelled* when reversed; a *receipt* is a
document of type `purchase_receipt` posted against one order; an order line's *operational counters*
(`received_quantity`, `invoiced_quantity`, `cancelled_quantity`, `open_quantity`, `received_value_base`,
`grni_cleared_base`) change after placing by system writes only. *Admin* means a member holding the grant
`customize`.

## Where the track starts

- From T15D: `TYPED_TABLES`, `typedTable`, `documentTypeOf`, `fieldOfColumn`, `isSystemField`
  (`packages/records/src/model/typed-tables.ts`, one file per module under `typed-tables/`);
  `tenant_fn.document_guard`, `document_line_guard`, `period_open` (migration `1510`); `lockDocument`,
  `readChildren`, `writeSystemColumns`, `insertSystemRows`, `takePostingNumber` in
  `packages/records/src/store/documents.ts` (`@erp/records/system`); `autoNumber.at: 'post'`;
  `assertPeriodOpen` (`packages/server/src/finance/periods.ts`); the store's error mapping.
- From T15I: `templates/crm/objects/company.json` (with `country`, `vat_number`, `billing_email`),
  `product.json` (`kind`, `unit`, `unit_price`, `tax_code`), `invoicing_pages.json` (the Product page),
  `roles.json` with `admin`, `finance`, `sales`, `viewer`; `packages/server/src/invoicing/` as the model
  for posting, the recalc job and the K1 and K2 files of part 15.
- From T15T: `lineNet`, `CURRENCY_CODES` placement (`@erp/tax`, `@erp/money`). From part 14: `getEntity`,
  `{FY}` with `perFieldId`. From T12B to T12D: the `orgUnit` field type, field tags (`financial`),
  `TypeRule.actions`, `store.allows`. From T03: `claimCommand`, `completeCommand`, history. From T02A:
  `defineJob`, `onEvent`, `runJobsUntilIdle`, a K1 case per job.
- From T17P: `@erp/purchasing` (`checkReceipt`, `checkReceiptReversal`, `closeLine`, `openQuantity`,
  `receiptStateOf`, `invoiceStateOf`, `QTY_ONE`). From T16V, if merged, `parseQty` and `formatQty` of
  `@erp/stock`; otherwise the server parses quantity strings with the same rule (six decimals, below
  10^9) in `packages/server/src/purchasing/qty.ts` and the step says so in its report.
- The CRM template (`templates/crm/objects/`), `docs/HOWTO.md` "Add a record type to the CRM template",
  `pnpm seed:templates`, the upgrade path staff use.
- The planner compares every name above with the merged code; where one differs, the merged name is used
  and the behaviour of the design stays.

## Requirements

- **Q17.10 Line guard with operational columns.** `1700_purchasing_line_guard.sql` with
  `tenant_fn.document_line_guard_op` exactly as design 3.1 (every rule and error code); T15D's
  `document_line_guard` untouched; `packages/db/test/documents/purchasing-guards.test.ts` proves each rule
  as the client role.
- **Q17.11 Tables.** `1701` and `1702` exactly as design 3.1 (columns, checks, indexes, triggers and their
  arguments, grants, `tenant_fn.protect`); Drizzle descriptions, row factories, extras lines;
  `packages/records/src/model/typed-tables/purchasing.ts` and its line in `typed-tables.ts` (operational
  columns of the order line table declared); a test that each trigger's column arguments equal the
  registry; tenancy.md §1.4 with a record line. As the client role: a placed order and its lines, a posted
  receipt and its lines refuse every change and every delete outside D6's exception.
- **Q17.12 Operational writes on lines.** `writeSystemColumns` writes operational columns of an order line
  whose order is posted (extending `documents.ts` by that one case if the merged helper refuses it, with a
  test); records.md §6.10 (the clause T15D wrote on documents and their lines) with the sentence of design
  section 6 and a record line.
- **Q17.13 Feature key and package access.** `purchasing.orders` in `packages/config/src/features.ts`
  ("Purchase orders and goods receipts"), in no plan; the dependency rules let `server` and `blocks` import
  `@erp/purchasing`.
- **Q17.14 Template types.** `purchase_order.json`, `purchase_order_line.json`, `purchase_receipt.json`,
  `purchase_receipt_line.json` and the fields of design 4.6 in `company.json` and `product.json` (every
  declared column mapped; `PO-{FY}-{seq:6}` and `GR-{FY}-{seq:6}` at post; tags `financial`; the indexed
  flags). Template object ids made once with `newId()`. The template is sound (`stackIssues` empty) and
  `pnpm seed:templates` publishes it.
- **Q17.15 Contract.** `packages/api-contract/src/contract/purchasing.ts` and `schemas/purchasing.ts` with the
  seven procedures of design 4.2, the group `purchasing` in both indexes, built so that later tracks add a
  member from their own file (`purchasing-invoices.ts`, `purchasing-stock.ts`, `purchasing-send.ts`).
- **Q17.16 Context and hooks.** `context.ts` (`purchasingTypes` with the invoice members null,
  `purchasing_not_installed`); `stock-hooks.ts` with the four functions and the `PurchasingChangeCtx` of
  design 4.3 and their neutral bodies; a test that each body does nothing.
- **Q17.17 Calculation and recalc.** `orders.ts` `calculateOrder` and `purchasing.orders.calculate`
  (`FORBIDDEN` when `net_amount` or `net_total` is hidden); `recalc.ts` and the job `purchasing.recalc`
  (design 4.3: type filter first, drafts only, writes only what changed, its own events end the loop),
  registered in `registerServerJobs()`.
- **Q17.18 Placing.** `placeOrder` and `purchasing.orders.place`: every step, check and refusal of design 4.3
  (`purchasing_not_installed`, `archived_entity`, `unknown_supplier`, `not_supplier`, `not_draft`, `CONFLICT`,
  `no_lines`, `order_date_required`, `currency_required`, `quantity_positive`, `currency_mix`,
  `unknown_product`, the hook's issues, `period_locked` in area `purchase_orders`), the writes and events;
  a repeated `commandId` returns the first answer.
- **Q17.19 Closing and cancelling.** `closeOrder`, `cancelOrder` and their procedures (`not_placed`,
  `unknown_line`, `has_receipts`, `has_invoices`), counters and states as design 4.3, events.
- **Q17.20 Receipts.** `receiptFromOrder`, `postReceipt`, `reverseReceipt` and their procedures: every check
  and refusal of design 4.3 (`order_not_open`, `nothing_open`, `unknown_order`, `order_line_mismatch`,
  `duplicate_line`, `over_receipt` with `available`, `receipt_date_required`, `period_locked` in area
  `purchases`, `not_posted`, `already_reversed`, `already_invoiced`), the order locked after the receipt, the
  hooks called at their place, the counters, states and events; one change each; repeat-safe.
- **Q17.21 System importers.** permissions.md §6.1 and §6.2 and `system-importers.allow.json` with
  `packages/server/src/purchasing/orders.ts`, `receipts.ts`, `recalc.ts`, with a record line.
- **Q17.22 Consistency, concurrency, latency.** KP2 (placing and receipt posting), KP3 and KP4 of design
  section 9 at target, for orders and receipts.
- **Q17.23 Isolation and permissions.** K1 cases 1 to 7 and K2 cases 1 to 4 of design section 5; reviewer
  items 1 to 3 examined by an agent that did not see the work.
- **Q17.24 Hook and blocks.** The optional hook member `purchasing` with T17O's functions
  (`packages/blocks/src/hooks.ts`, the runtime provider), built so that T17I adds its functions.
  The blocks `purchasing.lines` and `purchasing.summary` with `document: 'order' | 'receipt'`
  (design 4.5; feature `purchasing.orders`, lazy, registered in `standard.ts`, `docs/BLOCKS.md`)
  are deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q17.25 Template pages and roles.** `roles.json` with the role `purchasing` and the rules of
  design 4.6. `purchasing_pages.json` (the six pages of design 4.6), the navigation section
  "Purchasing" and the Product page's node of open order lines are deferred to UI_DEFERRED.md
  (owner, 9 December 2026).
- **Q17.26 Browser test.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/purchasing.spec.ts`: a supplier marked, an order drafted and placed,
  received in two receipts (the second refused beyond what is open), a receipt reversed, the
  order closed; a `viewer` cannot place; the pages in the accessibility scans; `minPassed`
  raised.
- **Q17.27 Speed and upgrade measurements.** `pnpm kpi:k3` not worse than at the start; `pnpm kpi:k4 --gate`
  with the three migrations.
- **Q17.28 No stock without T17S.** With `inventory.core` on and T17S absent, a receipt of a product of kind
  `goods` moves no stock and writes no `stock_value` (a test that the hooks are the only stock path).
- **Q17.29 Upgrade.** A test that a tenant on the previous CRM template version, with its own changes
  (including one to `company` and one to `product`), takes the upgrade and keeps its data and changes; the new types and roles arrive (the purchasing pages, deferred with the screens, will appear only with the key).
- **Q17.30 Retention and erasure (rule 10).** When T11F or T12I is merged, the four typed tables join
  `RETAINED_ON_DELETION` and `purchase_order` and `purchase_receipt` are marked `retainOnErasure: true`, as
  design section 10 says; otherwise nothing.
- **Q17.31 Documents.** `docs/ARCHITECTURE.md` (purchasing: tables, placing, receipts, the line guard, the
  stock hooks), `docs/BLOCKS.md`, `docs/HOWTO.md` ("Add a typed table": a line table with operational
  columns uses `document_line_guard_op`), `docs/RUNBOOK.md` (a receipt refused beyond the order; closing
  an order), `docs/THREAT_MODEL.md` (operational line columns only by system writes), `docs/HUMAN_TODO.md`
  (the T17O line of design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KP2 posting latency | placing an order and posting a receipt of 50 lines: p95 at most 800 ms each over 100 runs | `pnpm test packages/server/test/purchasing/post-latency.test.ts` |
| KP3 order consistency | 0 differences between order-line counters and posted receipt lines after every server test of the track | `pnpm test packages/server/test/purchasing` |
| KP4 concurrency | 100 parallel receipt postings on one order, some beyond what is open: no over-receipt, counters equal a sequential replay, no deadlock | `pnpm test packages/server/test/purchasing/concurrency.test.ts` |
| K1 isolation leaks | 0; four tables, every `purchasing.*` procedure, job `purchasing.recalc` covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K3 list speed | not worse than at the start | `pnpm kpi:k3` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing, until staff apply the CRM upgrade and `purchasing.orders` is on. Then: a
"Purchasing" section with Purchase orders, Goods receipts, On order and Suppliers; a company can be marked
as a supplier; a product shows its open order lines. "Place" gives an order its number and freezes it;
"Receive" makes a receipt from what is open; a receipt beyond the order is refused with the quantity still
open; "Close" cancels what is still open; "Cancel" works while nothing was received or invoiced.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (the four tables' grants) | T17OS02 |
| `docs/contracts/records.md` | §6.10 (operational columns of line tables) | T17OS03 |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` | T17OS07 (`recalc.ts`), T17OS08 (`orders.ts`), T17OS10 (`receipts.ts`) |

Each with a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- Supplier invoices, matching, payments, purchase VAT, settings (T17I).
- Stock moves from receipts, warehouse checks, reorder suggestions (T17S); the hooks stay neutral here.
- Workflows (T17W); sending orders (T17E); ledger postings (T17L).
- Changing a placed order; receipts covering several orders; over-delivery tolerances; unit conversions
  (design section 1, D5, D7, D10).

## Decisions taken by default

- Orders and receipts are records of typed tables (design D2); suppliers are companies with a flag (D3).
- A placed order never changes except its operational counters, guarded by a new line guard (D5, D6).
- One receipt covers one order (D7); receipts never exceed what is ordered (D10).
- Series `PO-{FY}-{seq:6}` and `GR-{FY}-{seq:6}` per legal entity; orders in the period area
  `purchase_orders`, receipts in `purchases` (D8).
- `post` is a named action on both types; the role `purchasing` holds it (D9).
- Stock is reached through four hooks with neutral bodies (D4).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T17OS12 (part), T17OS13 | Blocks `purchasing.lines` and `purchasing.summary` for orders and receipts (design 4.5), feature `purchasing.orders`, lazy, `docs/BLOCKS.md` | the `purchasing` hook → `purchasing.orders.calculate`, `purchasing.orders.place`, close, cancel, the receipt procedures |
| old T17OS14 (part) | Template `purchasing_pages.json` (six pages of design 4.6), navigation "Purchasing", the Product page's node of open order lines | records procedures, the `purchasing` hook |
| old T17OS18 | `e2e/purchasing.spec.ts` (supplier marked, order drafted and placed, two receipts with the second refused beyond what is open, a receipt reversed, the order closed; a `viewer` cannot place); accessibility scans | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T17OS14 → T17OS13, T17OS15 → T17OS14, T17OS16 → T17OS15, T17OS17 → T17OS16, T17OS19 → T17OS17, T17OS20 → T17OS18, T17OS21 → T17OS19, T17OS22 → T17OS20, T17OS23 → T17OS21, T17OS24 → T17OS22; removed: T17OS13, T17OS18.

## Step outline

Tier and effort are suggestions. T17OS01, T17OS02, T17OS03, T17OS07, T17OS08, T17OS10, T17OS14 and T17OS15
change what the database or the store allows, write records as the system, or prove isolation and
permissions; their review is by Fable at `high`, an agent that did not see the work. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T17OS01 | Line guard | build | `1700`, `purchasing-guards.test.ts` for the function on a scratch pair of tables made by the test. Proven by `pnpm db:migrate`, `pnpm test packages/db` | opus, high | fable, high | Q17.10 |
| T17OS02 | Tables and key | build | `1701`, `1702`, Drizzle, factories, extras, the registry file, the trigger-argument test, the guard cases on the real tables; tenancy.md §1.4 with its record line; `purchasing.orders`; the dependency rule for `@erp/purchasing`. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm test packages/records` | opus, high | fable, high | Q17.11, Q17.13 |
| T17OS03 | Operational writes | build | `writeSystemColumns` on operational line columns of a posted order (only if needed), its test; records.md §6.10 with its record line. Proven by `pnpm test packages/records`, `pnpm test:contract` | opus, high | fable, high | Q17.12 |
| T17OS04 | Template types | build | The four type files, the `company` and `product` fields; a test that the template is sound and every purchasing column is mapped. Proven by `pnpm test packages/server/test/crm-template.test.ts`, `pnpm seed:templates` | opus, high | opus, high | Q17.14 |
| T17OS05 | Contract | build | `purchasing.ts` contract and schemas, the group in both indexes, composed for later members. Proven by `pnpm verify` | sonnet, high | opus, medium | Q17.15 |
| T17OS06 | Context and hooks | build | `context.ts`, `stock-hooks.ts`, `qty.ts` when `@erp/stock` is absent; tests. Proven by `pnpm test packages/server/test/purchasing/context.test.ts` | opus, medium | opus, medium | Q17.16 |
| T17OS07 | Calculation and recalc | build | `calculateOrder`, the handler, `recalc.ts`, the job and its registration; the allow-list line with its record line; tests (loop ends, other types ignored). Proven by `pnpm test packages/server/test/purchasing/recalc.test.ts` | opus, high | fable, high | Q17.17, Q17.21 |
| T17OS08 | Placing | build | `placeOrder`, the handler, the allow-list line with its record line; `place.test.ts` (every refusal, repeat-safe). Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q17.18, Q17.21 |
| T17OS09 | Closing and cancelling | build | `closeOrder`, `cancelOrder`, the handlers, `close.test.ts`. Proven by the test | sonnet, high | opus, high | Q17.19 |
| T17OS10 | Receipts | build | `receipts.ts` with the three functions and handlers, the allow-list line with its record line; `receipts.test.ts` (every refusal, two receipts, reversal on a closed order, hooks called). Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q17.20, Q17.21, Q17.28 |
| T17OS11 | Consistency, concurrency, latency | test | `consistency.test.ts` hooked after every purchasing server test (KP3), `concurrency.test.ts` (KP4), `post-latency.test.ts` (KP2). Proven by `pnpm test packages/server/test/purchasing` | opus, high | opus, high | Q17.22 |
| T17OS12 | Hook member | build | The `purchasing` hook member and provider; tests. Proven by `pnpm test packages/blocks/test/purchasing packages/runtime` | opus, high | opus, medium | Q17.24 |
| T17OS13 | Roles | build | `roles.json` with `purchasing`. Proven by the template test, `pnpm seed:templates` | sonnet, high | opus, high | Q17.25 |
| T17OS14 | Isolation cases | test | K1 cases 1 to 7 with their inputs (the job case included). Proven by `pnpm kpi:k1 --gate` | opus, high | fable, high | Q17.23 |
| T17OS15 | Permission matrix | test | K2 cases 1 to 4. Proven by `pnpm kpi:k2 --gate` | opus, high | fable, high | Q17.23 |
| T17OS16 | Upgrade test | test | The upgrade test of Q17.29. Proven by `pnpm test packages/server/test/purchasing/upgrade.test.ts` | opus, medium | opus, medium | Q17.29 |
| T17OS17 | Integration | integrate | The whole flow with period locks, numbering, two roles, the template and the recalc job through the API; rule 10 items of Q17.30 when their tracks are merged; repairs. Proven by `pnpm verify` | opus, high | opus, high | all, Q17.30 |
| T17OS18 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q17.10 to Q17.29 |
| T17OS19 | Speed and upgrade measurement | test | `pnpm kpi:k3` against the start, `pnpm kpi:k4 --gate` with the three migrations; results in the report | sonnet, medium | none | Q17.27 |
| T17OS20 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KP2 to KP4 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T17OS21 | Documents | docs | The lines of Q17.31. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q17.31 |
| T17OS22 | Closing check | docs | `node tools/checks/findings.mjs --closed T17OS18`, `node tools/checks/e2e-gate.mjs --reviewed`; the report lists what later tracks (T17I, T17S, T17E) rely on and where it is | sonnet, medium | none | all |

Order: T17OS01, then T17OS02; T17OS03 after T17OS02; T17OS04 and T17OS05 after T17OS02; T17OS06 after
T17OS04 and T17OS05; T17OS07 after T17OS06 and T17OS03; T17OS08 after T17OS07; T17OS09 and T17OS10 after
T17OS08; T17OS11 after T17OS09 and T17OS10; T17OS12 after T17OS08; T17OS13 after T17OS04; T17OS14 and T17OS15 after T17OS10; T17OS16 after T17OS13;
then T17OS17 to T17OS22 in order.

Note of 29 December 2026: T17OS06 is built in two parts, T17OS06b (the KP3 check and a posted receipt made in SQL) before the template and T17OS06 after it; the requirements are unchanged. The order, the needs and the reasons are in `autobuild/PLAN_REVIEW.md`.
