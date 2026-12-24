# Spec of track TWRK4: parts on a job

Part 54 (`docs/design/part-54.md`, sections 4, 5.3, 5.4, 6.6, 6.12, 16 (screens 14, 15)). Parts are held for a job, taken from stock and given back; quantity, cost and price stay right to the last unit (build report 14.01, 14.03, 14.04, 14.07).

Step ids are `TWRK4S01` and so on; requirement ids `Q54.<n>`. Migrations 5440 to 5449. Feature keys `work.parts`. Branch `claude/final-build-twrk4`.
Needs: TWRK2 and T16C in `main`. TRNT4 and T17S are not needed. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK2: lines with prices, `claimBilling`; a line with an invoice is fixed; a line with more taken than given back goes to the invoice without `productId`, one that nobody took keeps it (design 6.6).
- T16C: `createMoveInChange(c, NewMove)`, `postMoveInChange(c, { id, exchangeRate? })`; the source of a move is unique, **also after it was reversed**; an issue leaves at the average of the moment and takes no price; a receipt line takes `unitCost` per unit in whole minor units, only the pure plan has a `value`; posting locks the balance row of (warehouse, product); a closed month of the area `inventory` is refused (`period_locked`). It reads types and products through `ctx.store`. T16C has no holds. T16L: `issue`/`sale` and `receipt`/`return` meet on the same account, every other reason on `stock_adjustment`.
- T16I takes goods of a posted invoice out of stock by itself where a company chose it: it looks at lines with a product only (A16-54-2).
- T15I brings the type `product` with unit, selling price and purchase cost. `packages/stock` is pure calculation. Quantities have at most the decimals of the product's unit.
- TRNT4 (part 55) will call `setPartPlaces(read)` with ids only, so that a place can be shown.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- **Locks, always in this order:** person (time only), orders by id, their lines, stock balances, identifiers, units, the rest. Nothing of part 15 or 50 is called while a unit is locked.
- What follows from an order goes through `work_follow` (design 4.4): `wantFollow` in the change, the work in the follower, which reads the order as it is. Wanting takes no lock on an order; what is called from an invoice's or a unit's change wants and does nothing else. No job of ours carries the work itself in its payload.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its lines in the erasers of design 4.5 in the same step, with a marked value in KWRK15.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Neutral words in code, data and keys (check `neutral-words`). An industry's word only in its pack. Keys of the module's objects begin with `work_`. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

- **Q54.401 Choosing a part.** `fillPart(c, { productId, currency, branch })` copies name, unit, purchase cost and selling price into the line, read and written by the module's own stores after the caller's right on the line was asked; the answer holds nothing the caller may not see (design 6.6). Another currency than the order: the price stays empty (unpriced) instead of converted.
- **Q54.402 Rows.** `tenant.rt_work_part`: `held → taken` or `held → released`; also straight to `taken`. A return is a row of its own, `returned`, that names the taken one. Part of a held row: the row is split. At most 50 rows per line.
- **Q54.403 Holding.** `work.parts.hold({ lineId, warehouseId, quantity })` locks the order, then the balance, compares on hand less other holds, refuses `not_enough` with the free quantity. Holds do not expire; `parts_held` stands in the way of `done`, and cancelling an order releases its holds in the same change.
- **Q54.404 Others cannot take what is held.** `registerStockHolds(read)` in T16C's posting (A16-54-1): an issue or a transfer that would go below the holds of others answers `reserved`; a count and an adjustment pass, and the lists then show the holds as short. The order that holds is let through for its own quantity. The reader looks at rows, not at the feature (design 6.12). A company without such rows pays one indexed read per posting.
- **Q54.405 Taking.** `work.parts.take({ rowId } or { lineId, warehouseId, quantity }, commandId)`: one issue move with the row as source, posted in the same change with the store `stock` of `system.ts` (design 20), after our own checks of right, warehouse (`partsWarehouses`) and legal entity (design 6.6); the cost at which it left is kept as money.
- **Q54.406 Giving back.** `work.parts.giveBack({ rowId, quantity, commandId })`: a new row `returned` and one receipt with that row as source, dated today, with its share of the cost of the taken row as the line's `value` (A16-54-3; `NewMoveLine` has only a price per unit today); the last piece brings the rest, so the sums are exact. More than was taken is refused (`more_than_taken`), a billed line too (`line_billed`). For a finished internal order the follower `own_costs` is wanted.
- **Q54.414 What goes on the bill.** `hold`, `take` and `giveBack` run `settle` first and refuse `line_billed`, also for a draft, under the order's lock; a line with held rows stops billing with `parts_held`, which nobody can accept away. `left_with` on a line: billing, `hold` and `take` stop with `goods_back_unknown` until `work.parts.goodsBack` has answered (design 6.6). `.release` belongs to `work.orders`. TWRK4 registers `partsTaken` (rows, not the feature). Billing checks `part_not_taken` and `part_quantity_differs` (taken less returned against the line's quantity); `work.parts.toLine({ lineId, commandId })` sets the quantity to it, not on a billed or approved line.
- **Q54.407 Who holds it.** `work.parts.holds({ productId })`: per warehouse the quantity and the order's number, or "another order" if the reader may not see it.
- **Q54.408 Below cost.** `below_cost` of the line is true after discount below unit cost, seen only by those who see costs. A sale over the counter is an order of the type `counter` with part lines only, so it is in the same list. `partsSalesTotals(ctx, { from, to, by, orgUnitId? })` for part 57, `by: 'orgUnit' | 'month'`: amount, cost and count of billed part lines; without the tag `cost` the cost is absent, never zero.
- **Q54.409 Not from stock.** A part bought for the job is a line of kind `outside`: cost typed by someone who may see costs, supplier and reference as text. It is never booked on a unit from here (D16).
- **Q54.413 Screens.** Parts of a job; below cost (screens 14, 15).

## Questions answered

- **Q54.410 Which cost counts, the product's or the move's?** Before taking, the product's. After taking, the move's: the system column `part_cost` is the weighted cost of the line's rows, and `below_cost` prefers it. `unit_cost` stays what a person entered.
- **Q54.411 What if stock is negative by the company's settings?** Then `take` follows T16C's rule. `hold` never goes below zero.
- **Q54.412 Serial numbers and batches?** Not in T16C, so not here.

## KPIs of this track

All with `node tools/kpi/work.mjs --only <KPI> --gate`.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK7 | 2,000 random holds, takes, returns and partial returns by 8 callers, a third of them billed with T16I on: stock, holds and cost of every order equal a second calculation; 0 holds above stock; one part followed from its purchase to the job | `--only KWRK7` |
| KWRK3 | new procedures added; the worker who takes a part below cost gets no sign of it | `--only KWRK3` |
| KWRK9 | `take` and `giveBack` stopped after each write: all or nothing | `--only KWRK9` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.parts` is on. With it, an issue in stock can be refused with "held for another job".

## Independent review

**Fable, high** (stock value is money): double taking, returns after a change of the average cost, goods that leave twice, the hook in T16C, costs shown to workers.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/parts.ts`, migrations 5440 to 5449, type `work_part` (new); one hook in T16C's posting (one call in that track's file, asked in A16-54-1).

## Out of scope

Places (TRNT4), purchase orders (T17), suppliers' catalogues (TWRK9), batches.

## Decisions taken by default

- Holds do not expire.
- A returned part comes back at the cost it left with.
- No exchange rate is used for a price.

## Early starts

S01 and S02 need TWRK2 only.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK4S01 | Table and states | 5440, type, pure transitions | all pairs; rows only by the system | opus, high | opus, high | Q54.402 |
| TWRK4S02 | Choosing a part | `fillPart`, lines of kind `outside` | picked by a mechanic: price and cost are on the line, not in the answer; other currency; product without price; hidden cost; cost only by those who see costs | sonnet, medium | opus, high | Q54.401, Q54.409 |
| TWRK4S03 | Holding | `.hold`, `.release` | 8 callers for the last piece; cancelled order releases | opus, high | opus, high | Q54.403 |
| TWRK4S04 | The hook | `registerStockHolds` in the posting | an ordinary issue is refused; the holder is not; feature off: still refused; a count that finds less than is held; no holds: unchanged results of T16C's tests | opus, high | fable, high | Q54.404 |
| TWRK4S05 | Taking | `.take` | a worker without rights on stock; warehouse not allowed or of another entity; same command twice; failure leaves neither move nor row; closed month | opus, high | opus, high | Q54.405 |
| TWRK4S06 | Giving back | `.giveBack`, `value` on a receipt line, 5442 | take 3 for 10.00, give 2 back, then 1; 2.5 litres; take 4 at 10.00, buy at 20.00, give 1 back, then 3: exact; two at once; closed month; billed line; internal and customer order on their accounts | opus, high | fable, high | Q54.406 |
| TWRK4S07 | Lists, checks and figures | `.holds`, `.toLine`, the two billing checks, below cost, places, `partsSalesTotals` | billed untaken, then *Take* is pressed before the draft is posted: refused, and the stock moves once; billed untaken, credited in full, billed again: with *No* the stock has moved once, with *Yes* and a receipt it is right too; a draft deleted with `work.billing` off, then taken; a held part stops the bill and can be released with `work.parts` off; all taken and all given back, then billed: the invoice takes them out, once; one line taken and one not, both billed, `work.parts` switched off between: each leaves the stock exactly once; taken 4, one back, billed; 3 of 5 taken; order not readable; counter sale in the list; no place reader set; cost absent without the tag | sonnet, medium | opus, high | Q54.407, Q54.408, Q54.414 |
| TWRK4S08 | Screen: parts of a job | screen 14 of design section 16 | component tests of every state; `e2e/work-parts.spec.ts` (new); hold, take, give back on a phone | opus, high | opus, high | Q54.413 |
| TWRK4S09 | Screen: below cost | screen 15 of design section 16 | component tests of every state; `e2e/work-below-cost.spec.ts` (new); absent for who sees no costs | opus, high | opus, high | Q54.413 |
| TWRK4S10 | Measuring | KWRK3, KWRK7, KWRK9 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK4S11 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |
| TWRK4S12 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Carried into the steps

From the reading of the design on 24 December 2026; the step named does it and tests it.

- S02: the procedure is `work.parts.choose({ orderId, lineId?, productId, quantity?, commandId })`; it calls `fillPart`. Acceptance 1 goes through it, as a mechanic.
- S03: `releaseHolds` for staff, and its line in the runbook: with the whole module off nobody else can release a held part.
- S05: read T16C's posting code first and correct the type list of the store `stock` if it needs another type (design 20, same review).
- S05, S06: T16I, T16L and T17S are no needs. Their cases run when they are in `main`, else against stand-ins, and are repeated by the closing step of whichever is later.
- S01: a part keeps its order and its line from being removed (`onDelete: block`).

## Acceptance of the track

1. A chosen part brings its unit, cost and price (14.01).
2. A held part shows the order that holds it, and nobody else can take it (14.03).
3. A returned part restores quantity and cost exactly; a billed one cannot come back (14.04).
4. A part below cost is in the manager's list with branch and order, also from the counter (14.07).
5. A taken part is billed and the invoice posted with T16I on: the stock moved once.
6. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5440 and, if T16C has not brought it, 5442 run; no variable is needed; nothing changes until `work.parts` is on.
