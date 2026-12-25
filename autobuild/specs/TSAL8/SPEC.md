# Spec of track TSAL8: the sale

Part 52 (`docs/design/part-52.md`, sections 3 (D3 to D9, D15), 4, 4.2 to 4.7, 5.1 to 5.4, 6 (its head), 6.2, 6.11, 6.12, 7, 8, 9, 10, 11, 12 to 14, 16 (screens 2 and 3)). A sale is one customer buying one or more things, with a seller, a history and rights by branch. A unit is reserved for a buyer until a time; only one buyer can have it, and the end comes by itself. The sale is won, lost or handed over, and the unit's state, price and holder follow (build report 09.01, 09.06).

Step ids are `TSAL8S01` and so on; requirement ids `Q52.8<nn>`. Migrations 5205 to 5212. Feature key `sales.core`, off. Branch `claude/final-build-tsal8`.
Needs: TSAL1, TIP3, TIP8, TIP14 and TUI01 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSAL1: `holdUnit`, `holdUnits`, `changeHold`, `releaseUnit`, `askClaims`, `availabilityOf`, `registerHoldOwner`, the event `unit.hold.changed`.
- Part 48 (designed, `docs/design/part-48.md` 2.3, 3.2, 10.2, 18): `lockUnits`, `moveUnitState` (with `onlyFrom`; every answer has `from`), `openSalePeriod`, `closeSalePeriod`, `unitSales`, `unitMargin`, `changeUnitHolder`, `receiveUnit`, `registerSaleOwner({ module, isOn })`, `registerTableHook` (`fill`, `after`, `removing`), `unitsJobCtx`, `unitsJobChange`; the tag `unit_cost`; the event `unit.cost.added` for handlers in code.
- T15D (designed): the registry `packages/records/src/model/typed-tables.ts` with `mapAll` and system columns, `writeSystemColumns`, `insertSystemRows` of `@erp/records/system`. A money field is an amount column and `<column>_currency`.
- TIP8 (designed): `templates/modules/<key>/module.json`, `composeStack(['unit', 'sales'])` of `@erp/config/testing`, `defineWord`, `defineSection`, `packSection`; rank 50 is ours. TUI01: a page in the menu and an entry in Settings are one line each.
- In `main`: `defineModule`, `defineSetting` of `@erp/settings-registry`, the list `MODULE_SETTINGS` (`packages/server/src/settings-module/modules.ts`); a setting's key may hold only small letters, digits, `_` and `.`. `notify(tx, …)` and `defineNotificationKind` (`packages/server/src/notifications/`). `claimCommand`, `completeCommand` (`packages/db/src/command-log.ts`). `defineSchedule` (`@erp/jobs`).
- `docs/contracts/permissions.md` 6.1 and 6.2 name every file that may import `@erp/records/system`; the list is `packages/permissions/test/contract/system-importers.allow.json`.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Filters and conditions are JSON with closed fields.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); the named action; lock; look again; write through the area's `system.ts` (the only file of the area that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store. A command that can be sent twice carries `commandId`.
- **Locks, always in this order:** link row, sales by id, offers and lines, agreements by id, signature request, customer, identifiers, units, `unit_bookings`, `sale_units`, the rest. What is called from the change of an invoice, a unit or a stock balance takes no lock on a sale: it wants a follower. Nothing of part 15 is called while a unit is locked.
- What follows from a sale in another module goes through `sale_follow` (design 4.4): the row in the change, the work in the follower, which reads the world as it is. No job carries the work itself in its payload. A job may be killed at any point and may run twice; what leaves our house has a key of ours and is asked for before a second try.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its line in the eraser of design 4.5 in the same step, with a marked value in KSAL13.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class (design 6.12) in `packages/server/src/assistant/rules/` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through the area's `ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Cost, margin and margin share carry the tag `unit_cost`. No total, sort, filter, error, event, log, PDF or link gives them to who may not see them.
- Neutral words in code, data and keys (check `neutral-words`); an industry's word only in its pack. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or amounts.
- Lists are paged by id, never by a time alone (board orders 448, 460).
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

- **Q52.801 The sale.** `5205_sale.sql`: `tenant.rt_sale`, record type `sale`, restore `restore`, entry in `typed-tables/sales.ts` (new) with `mapAll`. "Sys": written only by the system. `cost` to `margin_state` and `extras_margin` carry the tag `unit_cost`.

| Columns | Field type | |
| --- | --- | --- |
| `customer`, `contact` | reference to company, person; `onDelete: block` | indexed |
| `seller`; `branch`; `legal_entity` (required) | user; orgUnit; legalEntity | defaults: who creates; their branch; its entity |
| `unit` | reference to `unit`, `onDelete: block`, `optional: true` | the main unit |
| `channel`, `category`; `invoice_to`; `buyer_entity`; `note` | choices; reference to company; legalEntity; longText | |
| `currency`; `origin_type`, `origin_id` | text, `^[A-Z]{3}$`, required; text, 60; uuid as text | default the entity's; who made the sale: a deal, an enquiry |
| `number`; `state` | text, `autoNumber` `S-000001` at creation; choice `open`, `won`, `lost`, `undone`, default `open` | sys |
| `planned_delivery`, `decided_on`, `signed_on`, `invoiced_on`, `delivered_on`, `chance_on`; `reserved_until` | date; dateTime | sys; `planned_delivery` is set only by `sales.reserveChange` and the answer to an offer (TSAL2); `reserved_until` is the earliest end of its reservations |
| `loss_reason`, `loss_note`; `undo_state`, `undo_reason` | text (key of the list), 2,000; choice `none`, `asked`, `credit_open`, `awaits_return`, `done`; text | sys; the undo is written by TSAL10 |
| `current_offer`, `accepted_offer` | uuid as text, no references | sys, written by TSAL2 |
| `amount`, `amount_with_tax`, `extras_amount`; `extras_count` | money; number | sys |
| `cost`, `margin`, `extras_margin`; `margin_share` | money; whole number of basis points | sys, tag |
| `margin_state` | choice `none`, `tax_open`, `expected`, `actual` | sys, tag |

  Indexes `(tenant_id, …) where deleted_at is null`: `(state, id)`, `(seller, state, id)`, `(branch, state, id)`, `(customer, id)`, `(contact, id)`, `(unit, id)`, `(decided_on, id)`, `(planned_delivery, id)`, `(reserved_until, id)`.
- **Q52.802 Its units.** `5206_sale_units.sql`: `tenant.sale_units`, restore `restore`; key `(tenant_id, sale_id, unit_id, role)`; `role` (`sold`, `into`), `line_key uuid`, `booking_id`, `period_id`, `holding_id` (uuid, may be empty), `state` (`wanted`, `reserved`, `sold`, `delivered`, `awaits_return`, `returned`, `released`), `price bigint` with tax, `currency`, both or neither, `updated_at`. No unique index over sales: whether a unit is free stands only in `unit_bookings`, whose index guards it. Index `(tenant_id, unit_id)`. At most 50 per sale (`too_many_units`).
- **Q52.803 Followers and watchers.** `5207_sale_follow.sql` as design 4.4, restore `transient`, **no foreign key to the sale**; `want` and `done` `bigint not null default 0`, `tries int`, `last_error` a code; index `(tenant_id, due_at) where want > done`. `5211_unit_watchers.sql`: `tenant.unit_watchers` (`unit_id`, `user_id`, `created_at`, `told_at`; key `(tenant_id, unit_id, user_id)`), restore `restore`.
- **Q52.804 Guard.** `5209_sale_guard.sql`: once `state` is not `open`, `customer`, `contact`, `legal_entity`, `currency`, `unit` and `buyer_entity` do not change (`sale_decided`); system columns only by the system's way. `erp_migrator`, computed values, a merge of records (TSAL6) and the eraser pass, the eraser only with `erp.sales_erase = on`, which it sets for its own statements.
- **Q52.805 Forgetting.** The eraser `sales` (design 4.5; made with `registerPersonEraser`): sales of the person without an accepted offer and not won have `contact`, `note`, `loss_note` emptied, also in search, index and history (`redactLater`); others stay (`retainOnErasure`). It takes the shared lock of the restore as part 54, 4.5; after a restore the swap empties the same rows again. The follower `erase` looks once more two minutes later. Of `packages/server/src/privacy/erasers.ts`, `tenant.redactions` with `redactLater` (5208) and `packages/server/src/jobs/after-restore.ts`, S02 makes what no track before it has made, in the form of part 50.

**The sale**

- **Q52.806 Module and pack.** `templates/modules/sales/` (`requires: {}`, field `unit` and unit columns `when` `unit` is there; without it everything about units is absent, and a sale is won by hand with typed amounts and handed over with a day): type, named actions `reserve`, `decide`, `deliver`, `override`, `bill`, pages `sales` and `sales_sale`, menu item, views, and three roles `for: choose` besides the one `for: admins`:

| | Seller | Sales leader | Delivery |
| --- | --- | --- | --- |
| Sales | own: read, create, change; the branch's: read | the branch's and below: all | the branch's: read |
| Tag `unit_cost` | hidden | seen | hidden |
| Actions | `reserve`, on own | all five | `deliver` |

  Word `sale` (`packages/industry-packs/src/words/sale.ts`, new). Section `sales` (`src/sections/sales.ts`, new) with `lossReasons`, `channels`, `categories`; later tracks add members. Neutral loss reasons: `price`, `bought_elsewhere`, `not_needed`, `no_answer`, `other`.
- **Q52.807 Making and changing a sale** is the ordinary way of records. The hook of `rt_sale`: `fill` sets the defaults; `after` refuses a sale without customer and contact (`no_customer`), keeps the row `wanted` of the main unit, and wants the follower `units` when `customer` or `contact` changed; the origins `online_order` and `market_deal` are refused from a person or an import (`origin_reserved`), also as a change; `removing` refuses anything but an open sale without an offer and without a live unit (`sale_in_use`) and asks `defineSaleHolder({ key, holds(tx, saleId) })`: true refuses with the key as the code (`has_agreement`, registered by the later of TSAL3 and this track). Seller and branch can change at any time, with history.
- **Q52.808 Reading for others.** `packages/server/src/sales/index.ts` (new): `saleOf(ctx, typeId, id)`, which gives a **list**, and `saleFacts(ctx, saleIds)` as design 5.3; `defineSaleLink({ typeId, find })` lets TSAL2, TSAL10 and TSAL3 answer for their types; here a sale and a unit (its newest sale with a live or delivered row). `customer` is a `Subject`: the company, else the person. Unreadable: null, left out.
- **Q52.809 Gates.** `askGates(c, { act: 'won' | 'invoice' | 'deliver', saleId, amount? })` in `gates.ts` → `{ state: 'ok' | 'open', reviewerId? }`; `decideSale` and `deliverSale` ask it themselves, before units are locked. The list is empty here; TSAL13's `registerCheckGate` fills it. `decideSale` hands on the `amount` of Q52.815, because the sale's own amount is still the old one at that moment. A gate that throws is `open`. For `deliver`, `open` refuses (`check_open`); for `won` see Q52.815.

**The unit**

- **Q52.810 `settleUnitState(c, unitId)`** decides from the rows as they are, under the unit's lock: (a) every row `reserved` whose sale has no live hold on the unit becomes `released`; (b) a live hold with purpose `sale` of an `open` sale: its row and the unit become `reserved`; (c) none, and the unit is `reserved` through (a): `back`. Else nothing. It never makes a unit `sold` and never touches a row `sold`: `decideSale` alone sells, and the undo (TSAL10) alone gives a sold one back: it calls `releaseUnit` and `moveUnitState` to `back` with `onlyFrom: ['sold']` itself and writes the row `released`. (a) comes before (b), so that no two sales show the unit as reserved. Released sales want `units`; no lock is taken on them.
- **Q52.811 A unit that is reserved or sold by hand.** When no row of ours was `reserved` or `sold` as the call began, the move uses `onlyFrom` with the states before a sale. From `reserved` or `sold`: refused as `without_sale`; from `delivered`, `archived`: `not_for_sale`. Any refusal of `holdUnits` or `moveUnitState` (`unit_taken`, `on_hold`, `not_ours`, `claim_refused`, `not_allowed`, `fields_missing`) refuses the whole act with its code.
- **Q52.812 Reserve.** `sales.reserve({ saleId, unitId, until, commandId })`: open sale (`sale_not_open`), action `reserve`; `until` later than now (`expires_in_past`) and at most `max_reserve_days` × 24 hours away, longer only with `decide` (`too_long`). `holdUnit` with purpose `sale`, `saleId`, company and contact, `from` the planned day when it is later than today, else now; then `settleUnitState`; `reserved_until`; event `sale.reserved`. Refused: `unit_taken` with the clash and `ask`: name and id of the seller of the sale in the way, never its customer or number. `sales.reserveChange({ saleId, unitId?, until?, plannedDelivery?, commandId })`: a new day is written to the sale and with `changeHold` to all its holds in one change, or refused with the clash; without a hold it is only written; the day can also move on a won sale that is not handed over; `sales.reserveRelease({ saleId, unitId, commandId })`. On a won sale only `sales.undo` (TSAL10) releases.
- **Q52.813 The end.** `registerHoldOwner` for the type `sale`: `ended` wants `units` and `totals`, nothing more. The follower `units` settles the unit, clears `reserved_until`, tells the seller once (`sales.reservation_ended`), and everybody in `unit_watchers` of a unit that is free now (`sales.unit_free`), with `told_at` in the same change. `sales.waitFor({ unitId, on })`: at most 20 untold a unit (`too_many_waiting`), only for a unit the person may read; asking again empties `told_at`.
- **Q52.814 The owner of sales.** `registerSaleOwner({ module: 'sales', isOn })`, on with `sales.core`. `sales.unowned({ cursor? })`, action `decide`: units `reserved` or `sold` without a row of ours, 50 a page by id. "Make a sale" creates one and then calls `sales.reserve` for a reserved unit, `sales.decide` for a sold one, both with `adopt: true` and the action `decide`: no `onlyFrom`; a sold one keeps its sale period with price and day, and `decided_on` is its `sold_on`. "Leave" does nothing.

**Won, lost, handed over**

- **Q52.815 `decideSale(c, { saleId, by: 'accepted' | 'signed' | 'hand', units: { unitId, price, lineKey? }[], amount? })`.** `amount` is the total with tax of the accepted version, services included; TSAL2, TSAL4 and TSAL13 pass it. Without an offer it is the sum of the prices, or the typed amount when there is no unit. Open sale with a customer; the gates; `askClaims` with each price (`claim_refused` with its code). In one change: (a) of Q52.810; all its units held without an end and from the planned day (`holdUnits`, `changeHold` for what it holds already), the state `won`, each unit moved to `sold` with its row, `openSalePeriod` when none is open, `closeSalePeriod` with reason `sold`, the price with tax and `internal` when `buyer_entity` is set, key `<sale>:<booking>`; `decided_on` today in the entity's zone; follower `totals`; event `sale.won`. A price is above zero and in the sale's currency (`wrong_price`). Rows of the role `sold` that are not named are released; rows `into` are written and held by TSAL2's answer and are left alone. Same call again: nothing. **A gate that is `open`**: the units are held without an end, prices stand in `sale_units`, the sale stays `open`, the answer is `waits_for_check`, and nothing is `sold`; the follower `agreements` (TSAL4, TSAL13) calls `decideSale` again after every decision. **Called again while it still waits**, with the same units and prices, it writes nothing: no row, version, event or audit row, so that nobody reads from the traces that a check was not passed.
- **Q52.816 When it is won.** Setting `won_when` (`accepted`, default; `signed`). With `signed`, the yes calls `takeUnits(c, { saleId, unitIds })`: the hold loses its end, the state stays `reserved`; `sales.nightly` tells the seller 7 days later and each week again (`sales.waits_for_signature`). By hand: `sales.decide({ saleId, units, amountWithTax?, amount?, commandId })`, action `decide`; the two amounts are needed and allowed only when there is no unit.
- **Q52.817 Lost.** `sales.lose({ saleId, reason, note?, chanceOn?, commandId })`: open sale only; a reason of the list (`unknown_reason`), a note for `other`; runs the list `defineSaleEnding({ key, run(c, { saleId, how }) })` (offers and handovers of later tracks); wants `links` and `agreements` where they are registered; releases its units; `decided_on` today; event `sale.lost`. On `chance_on` the seller is told once. `sales.reopen({ saleId, commandId })` within 90 days of `decided_on` (`too_late`): `open` again, rows `wanted`; the loss, `accepted_offer`, `signed_on`, `decided_on` and the prices in `sale_units` are emptied, so that nothing old can win it; no reservation comes back.
- **Q52.818 `deliverSale(c, { saleId, unitIds, on, at, source })`.** Won sale (`sale_not_won`); `on` from `decided_on` to today (`wrong_day`); the gates; units locked in one call; for each row `sold`: `changeUnitHolder` to the customer, then `moveUnitState('delivered')`, `releaseUnit`, row `delivered`. `not_arrived`, `on_hold`, `in_use` (`outWith` of TSAL1: a rental, a loan or a visit is out with somebody else) and `being_called_off` refuse all; the last means here a sale whose `undo_state` is neither `none` nor `done`, and TSAL10 narrows it to units with its `undo_at`. The last one, or a sale without units, writes `delivered_on`; event `sale.delivered`. Units already delivered are skipped. `sales.handOver({ saleId, unitIds?, on, commandId })`, action `deliver`.
- **Q52.832 Own customers.** `registerCustomerProof` of TSAL15 with the key `sales.won`: customer or contact of a sale that is `won`, at most 200 ids in one query. The later of TSAL15 and this track registers it, with the test.
- **Q52.819 Sold to a company of our own.** `buyer_entity` set: the holder becomes `own` of that entity, and after `delivered` the unit is taken in again in the same change with `receiveUnit` for it, so that it stands `received` in that company's stock, with its own `in_stock_since`.
- **Q52.820 Figures.** The follower `totals` writes amounts, cost and margin (design 4.2). Until an offer is accepted, or for a sale by hand: `amount_with_tax` is the sum of the prices; `amount` takes for each unit `unitMargin`'s `net` when its scheme is `ordinary` and in the sale's currency, else the whole price. Cost and margin in the entity's currency; `margin_state` as the worst of the units; a unit with `null` or `incomplete` gives `tax_open` and no figure. `margin_share` is empty when the net is not above zero. TSAL2 gives the lines later through `defineSaleLines`. Wanted by `sale.won`, `sale.delivered`, `unit.cost.added` and `unit.sale.changed` for the unit's newest sale.
- **Q52.821 The core of followers** as design 4.4, neutral, in `packages/server/src/follow/`. If TWRK1 has made it there, this track only registers its table; if TWRK1 has a core of its own (`work/follow.ts`), that stays and this track makes the neutral one. `wantFollow`, `defineFollower`, the job `sales.follow` (feature `core`; it asks for the key and the stop itself and leaves the row waiting), pauses of 1, 5, 15 minutes, 1, 2, 4, 8 and 8 hours, a savepoint around each run. Several wants in one change are written sorted by sale, then kind. A follower with `lock: 'none'` writes `done = greatest(done, seen)`. Only kinds that are registered get a row; here `units`, `totals`, `erase`. Whoever wants `others` wants every registered kind `others.<key>` (made by TSAL5 or TSAL9 with `defineOther`). After `tenant.restore.applied` every sale of the last two years wants every kind once, in pages of 500.
- **Q52.822 The night.** `defineNightly({ key, feature, run })` in `packages/server/src/follow/`, made by the first of TSAL8, TSAL11 and TSAL6. One job `sales.nightly` for every company with at least one registered feature on, spread over 4 hours by the company's id; each part runs only for its own feature, and one that fails stops no other. Our parts, feature `sales.core`: holds past their end, follow rows older than an hour, waiting signatures, `chance_on` (while `sales.follow_up` is on, TSAL17 tells of it instead).
- **Q52.823 Settings and stop.** Module `sales` in `packages/server/src/sales/settings.ts` (new): `won_when`, `max_reserve_days` (1 to 365, 14), `loss_reasons` (at most 30; empty: the pack's). `sales.settings.get`, `.save({ values, expectedVersion })`, grant `customize`. `defineModuleStop` for `sales` when TBUY6 is in `main`.
- **Q52.824 `sales.get({ saleId })`**: the sale, its units with state, price and end, what waits (kind and code; never the follower `agreements`, whose runs would show that a check was decided), the next act, `can`, and for who sees costs the stored figures, `unitMargin` now and whether they differ.
- **Q52.825 Screens.** Sales (screen 2) with "units without a sale", and the page `/settings/sales`; the sale (screen 3) with `module_panels` on `sale`, and our panel `sale` on `unit` (order 15), `customer`, `person` and, once A48-52-2 is built, `deal`. Blocks in `packages/blocks/src/blocks/sales/` (new). The board has six columns, each a fixed filter over stored columns: offer to make, waits for the answer, waits for the signature, to invoice, to hand over, done. Nothing is dragged: a state is an act.

## Questions answered

- **Q52.826 The customer of an open sale changes while a unit is reserved?** The follower `units` gives the hold the new company and contact. After the sale is won the customer does not change.
- **Q52.827 The planned day moves to before the end of a rental?** `sales.reserveChange` refuses with the clash; day and holds stay as they were. A later day always goes.
- **Q52.828 Two open sales want one unit, or the reservation ends while somebody presses "won"?** Both may have it `wanted`, one can reserve. Under the unit's lock: still live, it is won; just gone and nobody else came, `holdUnit` takes it anew; taken, `unit_taken` and nothing is written.
- **Q52.829 The key goes off with sales under way?** The sale's pages and procedures are gone, `isOn` is false, and people move the unit on its own page. On again: a unit found `delivered` while its row says `sold` is written as delivered on that day; one given back by hand makes the sale show "taken in without the sale".
- **Q52.830 The seller is gone?** Notices go to at most 20 members who have `decide` on this sale.
- **Q52.831 A line with `into`?** Its row has role `into`; the unit is held with purpose `offer` (TSAL2), and neither state nor holder is moved here.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate`.

| KPI | Target | Command |
| --- | --- | --- |
| KSAL2 | 500 rounds of 8 buyers for one unit while an old reservation lapses and its job is late, twice or never, and 200 rounds with two units in different order: exactly one holder, 0 deadlocks; the unit `reserved` or `sold` at the end; the 95th of 100 waits at most 1 s | `--only KSAL2` |
| KSAL4 (sale) | reserve, won, lost, reopened, handed over, each follower stopped after every write: all or nothing at once, whole after the next run | `--only KSAL4` |
| KSAL5 (sale) | 0 values of cost, margin, share and state of the margin in 14 ways out for the seller's role | `--only KSAL5` |
| KSAL11 | 2,000,000 sales, 100,000 units in one company: list of sales and page of a sale, 95 of 100 within 300 and 400 ms | `--only KSAL11` |
| KSAL12 (sales) | home page, list and a unit's page with the key off: the same number of queries; 0 jobs for a company without the key | `--only KSAL12` |
| KSAL13 (sales) | 0 marked contacts and notes of an erased person in open and lost sales, history and search, also after a restore | `--only KSAL13` |
| KSAL16 | `sales.nightly` over 5,000 companies, 500 with the module: ended within 4 hours with the workers of today, none longer than 60 s; the same night twice changes nothing | `--only KSAL16` |
| KSAL17 (sales) | key off for one company, module off for all: within 60 s no page, panel or letter; `deliverSale` and a release by other code still work; on again: nothing lost, nothing twice | `--only KSAL17` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `sales.core` is on. Then there is a page *Sales*, and on the unit's page nobody sets "reserved" or "sold" by hand: a button leads to the sale. Units already reserved or sold stand in a list, and nothing is made of them by itself.

## Independent review

**Fable, high**, for the new file that uses the system store, the roles, the figures and the price that is written: a seller who works out the margin from `amount`, a sort, an error or the difference shown; a system column written by a person; a clash that names the other customer; a unit freed by a late job; a sale won twice; the owner of sales gone round; the eraser. **Opus, high** for the locks and the followers.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1 (one more importer: `packages/server/src/sales/system.ts`) and 6.2 (the count), with `system-importers.allow.json` and a `CONTRACT` line in `docs/DECISIONS.md`. Reason: states, days and figures of a sale are written by the system only, and its reach is the module's own types. Reviewed in S05.

## Owns

`packages/server/src/sales/{proof,system,ports,index,hooks,units,reserve,decide,lose,deliver,totals,followers,gates,settings,erase,nightly,stops}.ts`, `packages/server/src/follow/**` (with TWRK1: Q52.821), `packages/api-contract/src/contract/sales.ts` and `src/schemas/sales.ts` (shared later), `packages/records/src/model/typed-tables/sales.ts`, `packages/industry-packs/src/{words/sale,sections/sales}.ts`, `templates/modules/sales/**`, `packages/blocks/src/blocks/sales/**`, `packages/server/src/assistant/rules/sales.ts`, `apps/client/src/views/settings/sales.tsx` (all new); shared, one line each or made by the first who needs it: the three things of Q52.805 and `packages/server-admin/src/restore/sales-erasures.ts` (with TSAL3); the type `sale`; the tables of Q52.801 to 803; migrations 5205 to 5212 (5210 and 5212 stay free, and 5208 when `tenant.redactions` is there); the key `sales.core`.

## Out of scope

Offers (TSAL2), extras (TSAL16), the invoice, credits and calling off (TSAL10), agreements (TSAL3, TSAL4), needs and receipt of a handover (TSAL5), customer checks (TSAL13). The reservation of a set with `into` (TSAL2).

## Decisions taken by default

- "Customer or contact" is a rule of the store and not of the table: an erased person leaves a sale with neither. `unit` and `buyer_entity` are fixed after the sale is won too: holder and price follow from them.
- A yes that waits for a check keeps its prices in `sale_units`, also when it was given by hand.
- `.lose` and `.reopen` need `reserve`: who may take a unit for a sale may give it up. `.decide` and a longer reservation need `decide`. The page proposes 7 days for a reservation.
- `sales.reserveChange` and `sales.reserveRelease` stand for the design's `sales.reserve.change` and `.release`: one name cannot be a procedure and a group. Settings are written `won_when`: the registry allows no capitals.

## Early starts

S01 to S04 need T15D and TIP8's `composeStack` only. S05 to S11 can be built against `createPretendedUnits` and a stand-in of TSAL1. S12 and S13 need TIP14 and TUI01. Nothing merges before the needs are in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL8S01 | Tables and guard | 5205 to 5207, 5209, 5211, `typed-tables/sales.ts`, manifest, factories | registry equals migration; protection; every fixed field after won; a system column by a person; restore and purge pass | opus, high | fable, high | Q52.801 to Q52.804 |
| TSAL8S02 | Erasure and restore | `erase.ts`; what is missing of `erasers.ts`, 5208 and `after-restore.ts` | an erased person in an open, a lost and a won sale: record, history, search; erased, restored, still erased; an erasure during a restore waits; the setting `erp.sales_erase` is empty afterwards | opus, high | fable, high | Q52.805 |
| TSAL8S03 | Module, roles, pack section | `templates/modules/sales`, word, section, `rules/sales.ts` | `module-layers`; with and without `unit`; each role against each action; a section with an unknown key | opus, high | fable, high | Q52.806 |
| TSAL8S04 | The core of followers and of the night | `follow/`, `defineNightly`, kind `erase`, 5207's sweep | wanted while it runs; killed; refused after a partial write; eight tries and one notice; `lock: 'none'` with a later want; restore; key off for a day; a part of the night for a feature that is off; one part fails | opus, high | opus, high | Q52.805, Q52.821, Q52.822 |
| TSAL8S05 | The sale and its system store | `system.ts`, `hooks.ts`, `index.ts`, `gates.ts`, `sales.get`; contract clauses | create by form, import and API; no customer; system column by a person; deletion of a used sale, and of one that a holder names; a reserved origin by API, import and change; `saleOf` and `saleFacts` with hidden fields; the store refuses every other type; K1 and K2 cases | opus, high | fable, high | Q52.807 to Q52.809, Q52.824 |
| TSAL8S06 | Reserve and settle | `units.ts`, `reserve.ts`, `settings.ts` with its three settings and procedures, `.reserve`, `.reserveChange`, `.reserveRelease` | 8 buyers; second buyer after a lapse nobody tidied; an offer's hold of the same sale; an earlier day that meets a rental: day and holds stay; by hand reserved; longer than allowed; the clash without the customer's name; the same command twice; two units in both orders | opus, high | opus, high | Q52.810 to Q52.812, Q52.823, Q52.827 |
| TSAL8S07 | The end of a reservation | follower `units`, our parts of the night, `.waitFor`, notices | the lapse late, twice and never; told once; the customer changes; the seller is gone; 21 who wait; the night twice | opus, high | opus, high | Q52.813, Q52.822, Q52.826, Q52.830 |
| TSAL8S08 | Won | `decide.ts`, `takeUnits`, `.decide`, `proof.ts` when TSAL15 is in `main` | both ways of `won_when`; end while deciding; two sales with the same two units in different order; an open gate: held, not sold, won after it; a gate that throws; called again while it waits: rows, versions, events and audit are the same; units 80,000 and services 50,000: the gate gets 130,000; a set with `into` keeps its hold; a customer's proof; price zero, other currency; a claim check by price; a unit not on sale; twice at once; no unit | opus, high | fable, high | Q52.815, Q52.816, Q52.828, Q52.832 |
| TSAL8S09 | Lost, opened again, units without a sale | `lose.ts`, `.lose`, `.reopen`, `.unowned`, `registerSaleOwner`, `stops.ts` | the 91st day; opened again: no old yes, signature or price is left and a check decided now wins nothing; unit taken meanwhile; unknown reason; on and off again with units reserved by hand; adopting a reserved and a sold unit | opus, high | opus, high | Q52.814, Q52.817, Q52.829 |
| TSAL8S10 | Handed over | `deliver.ts`, `.handOver` | not arrived; two of three; a person and a company as buyer; own company: in stock there with its days; a hold of part 48; out with a renter, and with the buyer; being called off; twice | opus, high | opus, high | Q52.818, Q52.819, Q52.831 |
| TSAL8S11 | Figures | `totals.ts` | margin scheme, ordinary tax, two currencies, no rate, a late cost after delivery; the seller's answers hold nothing; twice is once | opus, high | fable, high | Q52.820 |
| TSAL8S12 | Screen: sales, and settings | screen 2 of design section 16, `/settings/sales` | component tests of every state; `e2e/sales-list.spec.ts` (new); filters own, branch, waiting; units without a sale | opus, high | opus, high | Q52.814, Q52.823, Q52.825 |
| TSAL8S13 | Screen: sale | screen 3 of design section 16, panel `sale` | component tests of every state; `e2e/sales-sale.spec.ts` (new): reserve, won, handed over on a phone; taken by another | opus, high | opus, high | Q52.824, Q52.825 |
| TSAL8S14 | Measuring | KSAL2, KSAL4, KSAL5, KSAL11, KSAL12, KSAL13, KSAL16, KSAL17 in `tools/kpi/sales.mjs`; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL8S15 | Acceptance and documents | ARCHITECTURE, HOWTO "Add a follower of a sale", pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/sales/` (new) | opus, high | opus, high | all |
| TSAL8S16 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. A sale with customer, unit, seller and tasks is handed to another seller; the history shows both (09.01).
2. Two sellers reserve one unit in the same second: one has it, the other reads whom to ask. At the end of the reservation the next one gets it, with the job runner off (09.06).
3. A sale is won by hand: the unit is `sold`, its sale period has the price and the day, nobody can move it on its own page. It is handed over: the customer holds it and `delivered_on` stands.
4. A lost sale gives its unit back to the state it had, asks for a reason and can be opened again.
5. The seller's role finds cost and margin in no raw answer; the sales leader sees both.
6. A company without units wins and finishes a sale; one with ten units reserved by hand switches the key on and off and loses nothing.
7. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5205, 5206, 5207, 5209 and 5211 run; no variable is needed; nothing changes until `sales.core` is on.
