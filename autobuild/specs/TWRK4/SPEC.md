# Spec of track TWRK4: parts on a job

Part 54 (`docs/design/part-54.md`, sections 4, 6.6). Parts are held for a job, taken from stock and given back; quantity, cost and price stay right to the last unit (build report 14.01, 14.03, 14.04, 14.07).

Step ids are `TWRK4S01` and so on; requirement ids `Q54.<n>`. Migrations 5440 to 5449. Feature keys `work.parts`. Branch `claude/final-build-twrk4`.
Needs: TWRK2, T16C and T17S in `main`. TRNT4 is not needed (design section 5.4). This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK2: lines with prices, `claimBilling`; a line with an invoice is fixed.
- T16C: `createMoveInChange`, `postMoveInChange`; a move has a unique source while it is not reversed; posting locks the balance row of (warehouse, product). T17S: `reverseMoveInChange`. T16C has no holds.
- `packages/stock` is pure calculation. Quantities have at most the decimals of the product's unit.
- T15I brings the type `product` with unit, selling price and purchase cost.
- TRNT4 (chain C) will call `setPartPlaces(read)` so that a place can be shown.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours (parts 15 to 18, 48, 50, 52) are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each.
- Neutral words in code. Words of one trade only in a pack. Built-in text from the catalog; labels are language maps. No new screen: a line in `autobuild/UI_DEFERRED.md` instead.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2 with the current `main` merged in.

## Requirements

- **Q54.401 Choosing a part.** `fillPart(c, { productId, currency, branch })` copies name, unit, purchase cost and selling price into the line. Another currency than the order: the price stays empty (unpriced) instead of converted.
- **Q54.402 Rows.** `tenant.rt_work_part`: `held → taken → returned` or `held → released`; also straight to `taken`. Part of a row: the row is split. At most 50 rows per line.
- **Q54.403 Holding.** `work.parts.hold({ lineId, warehouseId, quantity })` locks the balance, compares on hand less other holds, refuses `not_enough` with the free quantity. Holds do not expire; `parts_held` stands in the way of `done`, and cancelling an order releases its holds in the same change.
- **Q54.404 Others cannot take what is held.** `registerStockHolds(read)` in T16C's posting: an issue that would go below the holds of others answers `reserved`. The order that holds is let through for its own quantity. A company without `work.parts` pays one check of a flag.
- **Q54.405 Taking.** `work.parts.take({ rowId } or { lineId, warehouseId, quantity }, commandId)`: one issue move with the row as source, posted in the same change; the move's unit cost is kept.
- **Q54.406 Giving back.** `work.parts.giveBack({ rowId, quantity })`: reverses that move; for a part of it, reverses and takes the rest again in the same change. Refused with `line_billed`.
- **Q54.407 Who holds it.** `work.parts.holds({ productId })`: per warehouse the quantity and the order's number, or "another order" if the reader may not see it.
- **Q54.408 Below cost.** `below_cost` of the line is true after discount below unit cost, seen only by those who see costs. The list of such lines is an ordinary list of lines with branch and order. A sale over the counter is an order of the type `counter` with part lines only, so it is in the same list.
- **Q54.409 Not from stock.** A part bought for the job is a line of kind `outside`: cost typed by someone who may see costs, supplier and reference as text.

## Questions answered

- **Q54.410 Which cost counts, the product's or the move's?** Before taking, the product's. After taking, the move's; the line shows the weighted cost of its rows.
- **Q54.411 What if stock is negative by the company's settings?** Then `take` follows T16C's rule. `hold` never goes below zero.
- **Q54.412 Serial numbers and batches?** Not in T16C, so not here.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK7 | 2,000 random holds, takes, returns and partial returns by 8 callers: stock, holds and cost of every order equal a second calculation; 0 holds above stock; one part followed from its purchase to the job | `node tools/kpi/work.mjs --only KWRK7 --gate` |
| KWRK3 | new procedures added; the worker who takes a part below cost gets no sign of it | `--only KWRK3` |
| KWRK9 | `take` and `giveBack` stopped after each write: all or nothing | `--only KWRK9` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.parts` is on. With it, an issue in stock can be refused with "held for another job".

## Independent review

**Fable, high** (stock value is money): double taking, returns after a change of the average cost, the hook in T16C, costs shown to workers.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/parts.ts`, migrations 5440 to 5449, type `work_part`; one hook in T16C's posting (one line in that track's file, agreed with chain C).

## Out of scope

Places (TRNT4), purchase orders (T17), suppliers' catalogues (TWRK9), batches, screens.

## Decisions taken by default

- Holds do not expire.
- A returned part comes back at the cost it left with.
- No exchange rate is used for a price.

## Screens for later

*Parts of a job*: choose, hold, take, give back; *held by*; *below cost*. Procedures: `work.parts.*` and lists of lines.

## Early starts

S01 when TWRK1 is in `main`: table and states only. The rest needs stock.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK4S01 | Table and states | 5440, type, pure transitions | all pairs; rows only by the system | opus, high | opus, high | Q54.402 |
| TWRK4S02 | Choosing a part | `fillPart` | other currency; product without price; hidden cost | sonnet, medium | opus, high | Q54.401 |
| TWRK4S03 | Holding | `.hold`, `.release` | 8 callers for the last piece; cancelled order releases | opus, high | opus, high | Q54.403 |
| TWRK4S04 | The hook | `registerStockHolds` in the posting | an ordinary issue is refused; the holder is not; no holds: unchanged results of T16C's tests | opus, high | fable, high | Q54.404 |
| TWRK4S05 | Taking | `.take` | same command twice; failure leaves neither move nor row | opus, high | opus, high | Q54.405 |
| TWRK4S06 | Giving back | `.giveBack` | whole, part, after new purchase prices, billed line | opus, high | opus, high | Q54.406 |
| TWRK4S07 | Lists | `.holds`, below cost, places | order not readable; counter sale in the list; no place reader set | sonnet, medium | opus, high | Q54.407, Q54.408 |
| TWRK4S08 | Not from stock | lines of kind `outside` | cost only by those who see costs | sonnet, medium | opus, high | Q54.409 |
| TWRK4S09 | Measuring | KWRK3, KWRK7, KWRK9 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK4S10 | Independent review | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |
| TWRK4S11 | Acceptance and documents | ARCHITECTURE, UI_DEFERRED, HOWTO where a pattern is new, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |

## Acceptance of the track

1. A chosen part brings its unit, cost and price (14.01).
2. A held part shows the order that holds it, and nobody else can take it (14.03).
3. A returned part restores quantity and cost exactly; a billed one cannot come back (14.04).
4. A part below cost is in the manager's list with branch and order, also from the counter (14.07).
5. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migration 5440 runs; no variable is needed; nothing changes until `work.parts` is on.
