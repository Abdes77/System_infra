# Spec of track T17S: goods receipts into stock and reorder suggestions

Part 17 of `docs/plan/BUILD_ORDER.md`, the link between work groups M4 and M3 of `docs/plan/ROADMAP.md`:
a posted goods receipt posts a part-16 stock receipt in the same change, at the order's price; reversing
the receipt takes the stock back out; orders and receipts of stock items need a set-up warehouse of the
order's legal entity; reorder levels become suggested draft orders. The design is
`docs/design/part-17.md` (D4, D19 to D21, sections 4.9, 5, 6, 9, 10); part 16's design
(`docs/design/part-16.md` D5, D14, 4.5, section 10 "For part 17") defines what this track calls. Step ids
are `T17SS01` to `T17SS11`. No migration, no online step. Branch `claude/final-build-t17s`. Needs: T17O
(orders, receipts and the four neutral hooks in `packages/server/src/purchasing/stock-hooks.ts`) and T16C
(stock moves, posting inside a caller's change, balances, reorder rules, warehouses).

Words: *stock is on* when the inventory types are installed (`inventoryTypes(schema)` not null) and
`inventory.core` is on for the tenant; a *stock item* is a product whose `kind` is not `service`; a
*warehouse* is an org unit of kind `warehouse` with a row in `tenant.inventory_warehouses`, tied to one
legal entity; GRNI is goods received not invoiced, which part 16's T16L credits for a stock receipt with
reason `purchase`.

## Where the track starts

- From T17O: `stock-hooks.ts` with `checkOrderStock`, `receiptStock`, `reverseReceiptStock`, `stockItems`
  and `PurchasingChangeCtx` (neutral bodies), called by `placeOrder`, `postReceipt`, `reverseReceipt` (and
  by T17I's posting, if merged); `rt_purchase_receipt.stock_move_id`, `rt_purchase_receipt_line.stock_value`,
  `rt_purchase_order_line.received_value_base`; the contract group composed per file; the blocks and hook
  member `purchasing`; `purchasing_pages.json`; the K1 and K2 files of part 17.
- From T16C: `inventoryTypes` (`packages/server/src/inventory/context.ts`), `warehouseSettings`
  (`warehouses.ts`), `InventoryCtx`, `StockChangeCtx`, `createMoveInChange`, `postMoveInChange`,
  `reverseStockMove` (`post.ts`, `reverse.ts`); the stock move line's `value` and `source_line_id`;
  `rt_stock_balance` with `below_minimum`, `rt_stock_reorder`; the `warehouse` role in `roles.json`.
- From T17P: `suggestQuantity`. From part 14: `getEntity` (time zone), `rateSourceFor`.
- The planner compares every name above with the merged code; where one differs, the merged name is used
  and the behaviour of the design stays.

## Requirements

- **Q17.57 Order checks.** `checkOrderStock` (design 4.9): with stock on and a stock item on the order,
  `warehouse_required`, `not_warehouse`, `entity_mismatch` at `deliver_to`, `unit_mismatch` at the line's
  `unit`; nothing when stock is off.
- **Q17.58 Receipts post stock.** `receiptStock` (design D19, 4.9): the receipt's warehouse checked; one
  stock move of kind `receipt`, reason `purchase`, source the receipt, each line's `source_line_id` the
  receipt line, reference the receipt's number, dated the receipt date, unit cost the order line's net unit
  price rounded half away from zero, in the order's currency, converted at the receipt date's rate or the
  typed `exchangeRate` (`no_rate`); posted inside the receipt's change through `createMoveInChange` and
  `postMoveInChange`; each line's stock value read back and returned; part 16's refusals become the
  receipt's refusals; lines of non-stock items move nothing.
- **Q17.59 Reversals take stock back.** `reverseMoveInChange` split out of part 16's `reverseStockMove`
  (design D20), which keeps its signature and behaviour (part 16's tests unchanged and passing);
  `reverseReceiptStock` reverses the receipt's move in the receipt reversal's change, dated today in the
  entity's time zone; a stock refusal refuses the reversal.
- **Q17.60 Stock items.** `stockItems` returns the stock items among the named products when stock is on.
- **Q17.61 Suggestions.** `purchasing-stock.ts` with `purchasing.suggestions.list` and `.createOrders`
  (design D21, 4.9; feature `purchasing.stock`, "Goods receipts post stock, reorder suggestions", in no
  plan): everything through the caller's store; on-order from placed order lines with an open quantity;
  draft orders grouped by supplier, entity and warehouse; `not_warehouse`, `not_supplier`,
  `price_currency`; one change with `claimCommand`.
- **Q17.62 System importer.** permissions.md §6.1 and §6.2 and `system-importers.allow.json` with
  `packages/server/src/purchasing/stock-hooks.ts`, with a record line.
- **Q17.63 Stock and purchasing agree.** KP6 of design section 9 at target; and, when T17I is merged, Σ
  `grni_base` of a fully received and fully invoiced line equals its `received_value_base`.
- **Q17.64 Isolation, permissions, client.** K1 case 12 and K2 case 7 of design section 5; reviewer item 5
  examined by an agent that did not see the work. The hook functions and the `warehouse` role's rules (design 4.9). The block `purchasing.suggestions`, the page "Reorder suggestions" and `e2e/purchasing-stock.spec.ts` are deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q17.65 Documents.** `docs/ARCHITECTURE.md` (receipts and stock in one change, suggestions),
  `docs/BLOCKS.md`, `docs/RUNBOOK.md` (a receipt refused by stock: a locked inventory period, a warehouse not
  set up), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KP6 stock and purchasing agree | after receipts, reversals (and invoices, with T17I): `received_value_base` = Σ `stock_value` = Σ stock entry values per order line; 0 differences | `pnpm test packages/server/test/purchasing/stock` |
| KS2 (part 16) ledger consistency | still 0 differences between balances and entries after every test of this track | `pnpm test packages/server/test/inventory packages/server/test/purchasing/stock` |
| K1 isolation leaks | 0; the new procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

With `inventory.core` on: a purchase order of stock items needs a warehouse of its company; posting a goods
receipt puts the goods in stock at the order's price in the same moment, and reversing it takes them out.
With `purchasing.stock` on: Purchasing gains Reorder suggestions, which turns products below their minimum
into draft orders per supplier. Warehouse staff can receive goods for their own warehouses without seeing
prices.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` (`stock-hooks.ts`) | T17SS02 |

With a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- Stock accounts in the ledger (T16L books stock receipts; T17L books supplier invoices).
- Returns to suppliers as a flow; landed costs; revaluing stock to invoice prices; units conversion (design
  section 1, D13).
- Placing orders automatically.

## Decisions taken by default

- The receipt and its stock move are one change; a stock refusal refuses the receipt (design D19).
- Stock enters at the order line's net unit price, converted at the receipt date's rate (D19).
- `reverseStockMove` is split, not copied (D20).
- Suggestions only create drafts (D21).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T17SS06 (part), T17SS07 | Block `purchasing.suggestions` and the template page "Reorder suggestions", `docs/BLOCKS.md`; `e2e/purchasing-stock.spec.ts` (a receipt raises the stock level, its reversal lowers it, a suggestion becomes a draft order); accessibility scan | `purchasing.suggestions.list` and the suggestion-to-order procedure through the `purchasing` hook |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T17SS08 → T17SS07, T17SS09 → T17SS08, T17SS10 → T17SS09, T17SS11 → T17SS10, T17SS12 → T17SS11; removed: T17SS07.

## Step outline

Tier and effort are suggestions. T17SS02, T17SS03 and T17SS07 write stock and records as the system inside
another document's change, change part 16's reversal, or prove isolation and permissions; their review is
by Fable at `high`, an agent that did not see the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T17SS01 | Order checks and stock items | build | `checkOrderStock`, `stockItems` bodies, tests with stock on and off. Proven by `pnpm test packages/server/test/purchasing/stock/order.test.ts` | opus, high | opus, high | Q17.57, Q17.60 |
| T17SS02 | Receipts post stock | build | `receiptStock` body; the allow-list line with its record line; `receipt.test.ts` (a receipt, a foreign currency, mixed lines, each refusal passed through, KP6 on receipts). Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q17.58, Q17.62 |
| T17SS03 | Reversals | build | `reverseMoveInChange` in part 16's `reverse.ts`, `reverseReceiptStock` body; `reverse.test.ts`; part 16's reversal tests unchanged. Proven by `pnpm test packages/server/test/inventory packages/server/test/purchasing/stock` | opus, high | fable, high | Q17.59 |
| T17SS04 | Agreement | test | `agree.test.ts` (KP6 over a random sequence of receipts and reversals; with T17I merged, invoices and the GRNI equality). Proven by `pnpm test packages/server/test/purchasing/stock` | opus, high | opus, high | Q17.63 |
| T17SS05 | Suggestions | build | `purchasing-stock.ts` contract member, the two handlers, `purchasing.stock`, `suggestions.test.ts`. Proven by the test | opus, high | opus, high | Q17.61 |
| T17SS06 | Hook functions and role | build | Hook functions, the `warehouse` role's rules; tests. Proven by `pnpm test packages/blocks/test/purchasing`, the template test, `pnpm seed:templates` | sonnet, high | opus, medium | Q17.64 |
| T17SS07 | Isolation and permissions | test | K1 case 12, K2 case 7. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q17.64 |
| T17SS08 | Integration | integrate | Order, receipts into two warehouses (one refused), a reversal, a suggestion placed, with inventory's period locks, through the API; with T16L merged, the stock receipt's journal entry against GRNI; repairs. Proven by `pnpm verify` | opus, high | opus, high | all |
| T17SS09 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, medium | opus, medium | Q17.57 to Q17.64 |
| T17SS10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; KP6 in the report | sonnet, medium | none | all |
| T17SS11 | Documents | docs | The lines of Q17.65. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q17.65 |

Order: T17SS01 first; T17SS02 after T17SS01; T17SS03 after T17SS02; T17SS04 after T17SS03; T17SS05 after
T17SS01; T17SS06 after T17SS05; T17SS07 after T17SS05 and T17SS03; then
T17SS08 to T17SS11 in order.
