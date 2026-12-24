# Spec of track TSAL10: invoice, credit, calling off

Part 52 (`docs/design/part-52.md`, sections 3 (D7 to D9, D13), 4.3, 4.4, 5.1 (1, 2), 5.3, 5.4 (A53-52-1 to A53-52-3), 6 (its head), 6.5 to 6.7, 9, 16 (screen 8)). The invoice is made from what was agreed, without typing a line twice. A credit lowers the price of the thing and never frees it by itself. A won sale is called off by a person, and the app does what must follow and says what still waits (build report 09.03, and the money side of 10.08).

Step ids are `TSAL10S01` and so on; requirement ids `Q52.<n>`. Migrations 5226 to 5229 (5228 and 5229 are spare). Feature key `sales.invoicing`, off. Branch `claude/final-build-tsal10`.
Needs: TSAL2, T15Q and TFIN13 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSAL8 (designed): `rt_sale` with `undo_state`, `undo_reason`, `invoiced_on`; `tenant.sale_units` with `period_id` and `holding_id`; `settleUnitState(c, unitId)`; `sale_follow`, `wantFollow`, `defineFollower`; the kinds `units` and `totals`; `packages/server/src/sales/{system,ports}.ts`; `defineSaleLink({ typeId, find })` for `saleOf`; `askGates(c, { act, saleId })` in `sales/gates.ts`; `defineSaleEnding`; `decideSale`; the module's layer `templates/modules/sales`.
- TSAL2 (its spec, Q52.208, Q52.222, Q52.224): `rt_offer`, `rt_offer_line` with `line_key`; `toInvoiceLines(lines)` in `@erp/sales` gives the lines in the shape of the invoice, the discount inside the price; `lineTotalsWithTax`, a line's price with tax; `openSaleInChange` with `invoice`, and `cancelSaleInChange` with the port `askUndo`, which this track connects; the port `taxOf`; `sales.offers.start`, `.saveLines`, `.answer`, which accepts a **draft** without a letter when staff write down a yes; the follower `totals` with `defineSaleLines`, to which this track adds invoices and credits.
- T15Q (designed): `createDraftInChange(c, { id?, legalEntityId, currency, customerId | null, buyer?, deliveryDate?, orderReference?, ownerId?, orgUnitId?, lines })` answers `{ id, lineIds, events }`, `lineIds` in the order of `lines`; it writes through the store of `c`.
- TFIN13 (designed): `creditInvoiceInChange(c, { invoiceId, lines: 'all' | { creditedLineId, quantity, unitPrice }[] })`, a draft, and a person needs the action `post` for it; `creditedLines(db, creditInvoiceId)`; `defineDraftSource({ key, owns, moved?, removed? })`; `removeDraftInChange(c, { id, by? })`. Drafts that are put together keep the ids of their lines.
- T15I (designed): types on `rt_invoice`, `rt_invoice_line`; event `invoicing.document.posted` for invoices and credit notes. The record store raises `record.deleted` (`packages/records/src/store/write.ts`).
- Part 48, 10.2 (designed): `unitSales`, `unitHoldings`, `setSalePrice(c, { periodId, was, price, source, key })`, refused as `price_changed`; `receiveUnit(c, { …, undoesSale, source, key })` answers `how: 'return'`; refusals `sale_not_last`, `internal_sale`; `unitsJobCtx(tx, why)`.
- Through ports, connected by whichever comes second: TFIN5 `setLineUnit`; TFIN6 `advancesOf`, `applyAdvances` (it opens a change of its own, so only a follower calls it); TSAL4 the kind `agreements`; TBUY3 the case of a part payment.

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

- **Q52.1001 What stands on an invoice.** Migration 5226, `tenant.sale_invoice_lines` (restore): `tenant_id`, `id uuid`, `sale_id uuid`, `offer_id uuid`, `line_key uuid`, `unit_id uuid null`, `invoice_id uuid`, `invoice_line_id uuid`, `created_at timestamptz`, `released_at timestamptz null`, `release_reason text null` (`draft_gone`, `credited`; empty exactly when `released_at` is). Primary key `(tenant_id, id)`. Unique `(tenant_id, sale_id, line_key) where released_at is null` and `(tenant_id, invoice_line_id) where released_at is null`; index `(tenant_id, invoice_id)`. No foreign key and no reference to an invoice: a reference would stop the deletion of a draft. Rows are never deleted.
- **Q52.1002 Columns for calling off.** Migration 5227. On `rt_sale`, system columns with their fields in the layer and in the typed table of the sale: `undo_on date null`, `undo_note text null` (at most 2,000 characters), `undo_part boolean not null default false`, `auto_invoice boolean not null default false`. On `tenant.sale_units`: `undo_at timestamptz null` (this unit is being called off), and `needs_person` added to the check of `state`.
- **Q52.1003 Who is invoiced.** In this order: `invoice_to` (a company): `customerId`. `buyer_entity`: `buyer` from that legal entity, with its VAT number. `customer`: `customerId`. `contact`: `customerId: null` and `buyer` with name, address, country and e-mail as the caller may read them; what is missing is `buyer_incomplete` with the names of the fields. None: `no_customer`. The invoice has no link to a private person; the sale has.
- **Q52.1004 Preview.** `sales.invoicePreview({ saleId, lineKeys? })` → `{ lines: { lineKey, text, net, tax, invoiceId | null }[], buyer, total, offerTotal, differs: null | { reason: 'tax_changed', was, now }, stops: code[], onAccount: { advanceId, kind, left }[] }`. It settles in memory first (Q52.1008) and writes nothing. An invoice the caller may not read is named "on an invoice", without its number.
- **Q52.1005 Making the invoice.** `sales.invoice({ saleId, lineKeys?, commandId })`, action `bill` on the sale and the right to create invoices. In one change: lock the sale; settle (Q52.1008), so a draft deleted a second ago does not count; take the lines of the accepted offer that stand on no live row, or those named; ask the gate `invoice` (Q52.1007); `toInvoiceLines`; `createDraftInChange` through the caller's own store with the sale's legal entity, currency, seller, branch, `orderReference` = the sale's number, `deliveryDate` = `delivered_on`, else `planned_delivery`; `setLineUnit(role: 'sale')` for every line with a unit, with the `holding_id` of its `sale_units` row; the rows of Q52.1001; wants `invoice`. Refused: `not_won`, `being_called_off` (for a part: only the lines of its units), `already_billed` (with the invoice's id when readable), `nothing_to_bill`, `check_open`, `prices_hidden`, `no_customer`, `buyer_incomplete`, `margin_not_available` (a line taxed on the margin while TFIN5 is not in `main` or off). For the same lines the invoice's total is the offer's, to the minor unit.
- **Q52.1006 Money on account.** The follower `invoice` calls `applyAdvances` for the advances whose source is this sale: on a draft of ours for the kind `advance`, and again when it is posted for money that is held (`security`). It asks `advancesOf` for what can be used now and makes one call for each advance; the command id is `<advance>:<invoice>`, so twice is once and one that becomes usable later is not taken for a repetition. **Woken also by `advances.changed` with a sale as its source**: where money is taxed at receipt an `advance` can be used only after its own bill is posted, often after our draft was made. As long as an advance of the sale waits for its bill, the card and the preview of posting say "a deposit is not set off yet"; when our invoice was posted before, the responsible gets one notice with the way that is left (a credit, or the money paid back). `applyAdvances` opens its own change: the follower reads, commits and so leaves the sale's lock, calls it, and writes `done` in a second change. Until it ran, the card says "money on account: being set off". A refusal of TFIN6 leaves the invoice as it is and shows the sum with a link to the invoice.
- **Q52.1007 The gate.** `sales.invoice` asks `askGates(c, { act: 'invoice', saleId })` of TSAL8 under the sale's lock, before it makes the draft; `open` is refused as `check_open` with the reviewer. Nobody registered: ok. A gate that throws counts as open.
- **Q52.1008 Settling.** The follower `invoice` and the pure function `settleInvoices` in `@erp/sales`. It reads in **one** statement our live rows, their invoice lines, the invoices these stand on now and all posted credit lines that point at them (`creditedLines`), then writes by the table below. *Credited in full* for a line: the net of the posted credit lines that point at it, added over all credit notes, reaches its net, and at least one such line exists. For the sale: every live line **of this sale**, whatever else stands on the invoice.

| It finds | It writes |
| --- | --- |
| the invoice line is gone, or its draft deleted | row released, `draft_gone` |
| the line stands on another draft now | the new `invoice_id` |
| line credited in full | row released, `credited`; wants `totals`; the sale credited in full and no undo open: one notice (Q52.1011) |
| an invoice or a credit posted since the last look | wants `price` and `totals`; `invoiced_on` = the earliest invoice day that still has a live row of ours; none: empty |
| money on account that is not set off | Q52.1006 |
| an undo is open | wants `units` |
| the sale is `undone` and a posted line of ours is not credited in full | `undo_state = 'credit_open'` and one notice to the seller and the branch's leader |
- **Q52.1009 Who wants it.** `defineDraftSource({ key: 'sales', owns, moved, removed })` (A53-52-2): `owns` answers the drafts on which one of our invoice lines **stands now**, joined through the invoice line, never by the stored `invoice_id`; `moved` writes the new `invoice_id` into our rows, `removed` releases them (`draft_gone`); both want `invoice` and take no lock on a sale. The jobs `sales.on_invoicing` (`invoicing.document.posted`) and `sales.on_records` (`record.deleted` of an invoice or an invoice line) find our sales by index and want `invoice`, sorted by sale; both are defined with the feature `core`, because the runner drops a job whose feature is off.
- **Q52.1010 The price that is left.** The follower `price`, wanted at **every** posting of an invoice or a credit of the sale: for each live row with a unit, the price that is left is the share of `lineTotalsWithTax` of what is posted on the line less its posted credits. Then lock the unit, read the period with `unitSales`, and when it differs `setSalePrice` with `was` from the period, `source` the sale, `key` = `<invoice line id>:<id of the newest posted document on it>`. `price_changed`: read again, at most 5 times, then the next try. A price that is right already is left alone. Zero is never written: that is a line credited in full. Nothing of part 15 is read after the unit is locked.
- **Q52.1011 Credited in full without an undo.** Nothing is moved: the unit keeps its hold, the sale stays `won`. One notice to the seller (`sales.credited_in_full`), once per released set, and the card asks "This sale was credited in full. Was it called off, or is it invoiced again?" with both buttons. *Called off* opens the undo. *Invoiced again* is `sales.invoice`, whose lines are free at once. A unit of our own stayed `sold`. One on consignment was given `back` by part 49 in the change of the credit: the sale shows "taken back by the credit", no follower makes it `sold` again, and *invoiced again* first calls `sellAgain(c, { saleId, unitId })` (new, beside `decideSale` and out of its parts): the owner's terms (`askClaims`) and the gate `won` are asked again, the unit is `sold` anew and a new sale period begins; a refusal refuses the invoice with its code.
- **Q52.1012 What an undo would do.** `sales.undoPreview({ saleId, unitIds? })` → `{ firstOpen: null | 'draft_shared' | 'linked_payment' | 'credit_open' | 'awaits_return', agreements, drafts: { id, shared }[], invoices: { id, paid, open }[], partPayments, covers, financing, units: { unitId, where, what }[], staysOn: lineKey[], canCredit }`; it reads facts and writes nothing. `linked_payment`: a set-off with a part payment (part 49) stands in the way of posting the credit, so it is named first. Each list holds only what the caller may read, and a count of the rest.
- **Q52.1013 Calling off.** `sales.undo({ saleId, unitIds?, reason, note?, commandId })`, action `decide`. `reason`: `customer_withdrew`, `not_paid`, `defect`, `not_delivered`, `mistake`, `other` (then `note` is required). In one change: lock the sale; settle; **first the drafts**: every draft with lines to be called off is removed with `removeDraftInChange(…, by: 'sales')`, and one that also holds lines of another sale or lines that stay refuses the whole call as `draft_shared`, with its link; then `undo_state = 'asked'`, `undo_on`, `undo_reason`, `undo_note`, `undo_at` of each unit; the draft of the credit (Q52.1014); want `units`, `invoice`, `price`, `totals`; for the whole sale also the list `defineSaleEnding` with `how: 'undone'` and the kinds `agreements`, `links`, `others`. Refused: `not_won`, `reason_missing`, `unknown_unit`. An undo that is open: the same call makes only what is missing.
- **Q52.1031 A part of the units.** With `unitIds`, `undo_part` is true: only the lines whose `unit` is one of them are credited, extras and services stay (`staysOn` names them before), and the sale stays `won`. Without `unitIds` the whole sale is called off.
- **Q52.1032 Called off by another module.** The port `askUndo(c, { saleId, reason, by: { module, id } })` for `cancelSaleInChange` (TSAL2): the core of Q52.1013 for the whole sale with the reason `customer_withdrew`, the module as author in the audit row, no credit drafted; the notice of Q52.1014 goes out. A shared draft is not removed there: the undo stays `asked` and the notice names it.
- **Q52.1014 The draft of the credit.** With `creditInvoiceInChange` for every posted invoice, **with the lines of this sale**: one entry per line with quantity 1 and `unitPrice` = the net that is left; `'all'` only when every line of the invoice is ours and called off and nothing was credited yet. A credit draft that already points at our lines is not made again. The caller has no `post` on the invoice type: no draft is made, the undo goes on, and one notice goes to who has `bill` on the sale and `post`. A person posts it, never we.
- **Q52.1015 The units follow.** The follower `units` (TSAL8's) gets the branch *undo* for rows with `undo_at`. All units of the sale are locked in one call; each goes by the state it is found in:

| Where the unit is | What it does |
| --- | --- |
| reserved, or sold and nothing posted | booking released, `settleUnitState` gives it `back` |
| sold, not handed over, line posted | nothing until this line is credited in full; then released, `back` |
| the same, but part 49 has given it back | only the booking is released |
| handed over | row `awaits_return` |
| `sale_not_last` or `internal_sale` refuses the return | row `needs_person`, with the way that is left |

  `undo_state` shows the first thing still open: `credit_open`, then `awaits_return` (also for `needs_person`), then `done`. **`undone` is written only when both are true**: every unit is back or released, and every posted line of the sale is credited in full; a sale without units waits for its credit too. Then `sale.undone` is raised once. After a part: `done`, and the sale stays `won`.
- **Q52.1016 The thing comes back, or stays.** `sales.returned({ saleId, unitIds, outcome: 'returned' | 'stays', on, reading?, reason?, commandId })`, action `decide`. *returned*: units locked in one call; `receiveUnit` with `undoesSale` = the period of `sale_units`, holder and party of the sold holding, the sale's branch and legal entity; the reading through `addUnitReading`; row `returned`; wants `units`. *stays* needs a reason and is the way out of `needs_person`: `undo_at` empty, row `delivered` again, and this unit's part of the sale is not undone, so a whole undo becomes a part (`undo_part`) and the sale stays `won`. Its credit is a matter of the invoice: the card names a draft that is left over. Refused: `not_awaited`, `reason_missing`, and what part 48 refuses.
- **Q52.1017 Nobody takes it in past us.** The member `awaitsReturn(tx, unitIds)` of `registerSaleOwner` (A48-52-3) answers the units of sales that stand at `awaits_return`. Part 48 without that member: the sale shows "taken in without the sale", and the follower repairs nothing.
- **Q52.1018 Lines without an offer.** A company that makes no offers types what was agreed on the sale's page: `sales.offers.start`, `.saveLines`, then `sales.offers.answer` on the draft (TSAL2, Q52.222; approval included). This track adds only the button "Write down what was agreed" on the card, and the test that such a sale is invoiced like any other. `sales.invoice` has no lines of its own. A sale that was **won by hand** has no accepted offer, and TSAL2 refuses a first offer on it (`sale_over`): this track lets `.start`, `.saveLines` and the staff's yes through for a won sale without an accepted offer. That yes does not decide the sale again; it needs a line for every sold unit at the price with tax of its `sale_units` row (`price_differs`).
- **Q52.1019 Which sales an invoice belongs to.** `defineSaleLink` for the invoice type through Q52.1001, released rows too: `saleOf` answers a **list**, one entry a sale, sorted by id, only those the caller may read. Panel of the sale on the place `invoice`.
- **Q52.1020 Forgetting.** `undo_note` is emptied by the eraser `sales`, also of a kept sale; `sale_invoice_lines` holds no person. A marked value in KSAL13.
- **Q52.1033 An invoice that another module wants.** `openSaleInChange` with `invoice: true` writes `auto_invoice` (one line in TSAL2's file). The follower `invoice` makes the draft with the core of Q52.1005 and the system's store when the sale is won, `auto_invoice` is true and `sale_invoice_lines` holds no row of it, released ones included: a draft that a person deleted is not made again. A stop of Q52.1005 is one notice to the seller.
- **Q52.1021 Screen.** Invoice and calling off (screen 8).

## Questions answered

- **Q52.1022 Is a posted invoice a must for `won`, or the other way?** Won comes first: `not_won` else. A deposit before that is TFIN6's.
- **Q52.1023 A person changed the draft before posting it.** The invoice is right. The follower `price` brings the unit's sale price to what was posted; the offer stays as the customer saw it, and the card says "differs from the offer".
- **Q52.1024 Our draft was put together with another order's.** Allowed (`moved`). An undo credits only our lines. While it is a draft, `draft_shared` asks the person to take our lines out first.
- **Q52.1025 One thing of three comes back.** `sales.undo` with its id. A credit note alone frees the line, never the unit.
- **Q52.1026 The credit is posted before the thing came back.** The sale stands at `awaits_return`. The other way round it stands at `credit_open`. The order does not matter.
- **Q52.1027 The customer had paid.** We pay nothing back. The credit makes the invoice's open amount negative; the card names the sum and links to the invoice (part 15) and to money held (TFIN6).
- **Q52.1028 Two people press "invoice", or one presses "invoice" while another calls it off.** The sale's lock: the second gets `already_billed` or `being_called_off`. A draft that is posted while the undo removes it: `removeDraftInChange` refuses, the undo reads again and drafts the credit.
- **Q52.1029 The feature is off with an undo open.** The procedures are gone, the followers go on (design 9). A thing that comes back is taken in on the unit's page; when the key is on again the follower `units` sees it and goes on from there.
- **Q52.1030 An undone sale is wanted again.** A new sale. `undone` is an end.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate`.

| KPI | Target | Command |
| --- | --- | --- |
| KSAL3 (invoice) | 10,000 random offers in 5 currencies, prices typed with tax, tax on the margin: 0 minor units between offer and invoice | `--only KSAL3` |
| KSAL4 (invoice, undo, return) | each stopped after every write and started again: all or nothing at once, whole after the next run; 0 lines billed twice, 0 credits drafted twice | `--only KSAL4` |
| KSAL5 (preview, card, undo) | 0 values of cost, margin and approval in 14 ways out for who may not see them | `--only KSAL5` |
| KSAL13 (`undo_note`) | 0 marked values after erasing, also after a restore | `--only KSAL13` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `sales.invoicing` is on. Then a won sale has a card with "Make the invoice", what is invoiced and what is not, and "Call off the sale", which first lists what will happen.

## Independent review

**Fable, high** (money): a line billed twice or never; a credit that frees a unit; two credits at once and the price that is left; an undo stopped half-way; `undone` with a line not credited or a unit still out; a credit on another sale's line; two sales with the same two units in other order; the lock order between sale, invoice and unit; a credit drafted by who may not post; a margin read from the preview.

## Frozen clauses changed

None. `sales/system.ts` is TSAL8's entry in `docs/contracts/permissions.md` 6.1. If the work needs a clause after all, record it and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/sales/{invoice,invoice-settle,price,undo}.ts` (new), `sellAgain` in TSAL8's `sales/decide.ts`, the port `askUndo`, `packages/sales/src/{invoice-settle,undo}.ts` (new), migrations 5226 to 5229, `tenant.sale_invoice_lines`, the follower kinds `invoice` and `price`, the draft source `sales`, the jobs `sales.on_invoicing` and `sales.on_records`, invoices and credits in the follower `totals`, the notice `sales.credited_in_full`, the key `sales.invoicing`.

## Out of scope

Posting, paying, refunds (part 15, TFIN6, TFIN14); one invoice for several sales by itself (TFIN9 puts drafts together); cancelling the agreement's papers (TSAL4); the settlement of a part payment (TBUY3); calling off a single extra or service (a credit by hand).

## Decisions taken by default

- `needs_person` becomes a state of the row in `sale_units`: design 6.7 names it for a unit, and no list of design 4.2 has it. `undo_state` keeps its five values.
- `undo_at` says which units are being called off: with `unitIds` the state of a unit alone does not show it.
- `auto_invoice` keeps the wish of `openSaleInChange`: the follower carries no data, and without the column it would invoice every sale.
- Who has `decide` and not `post` can still call a sale off; the credit is then drafted by somebody else, because `creditInvoiceInChange` needs `post` even for a draft (TFIN13, Q53.218).
- A sale won by hand may get its lines afterwards; otherwise it could never be invoiced from the sale.
- "It stays with the buyer" is `sales.returned` with `outcome: 'stays'`; the design names no procedure for it.

## Early starts

S01, S05 (pure half) and S08 (preview, pure half) against stand-ins once TSAL8 is in `main`; S02 and S03 once TSAL2 and T15Q are there. S06 to S09 wait for TFIN13.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL10S01 | Table, and whose invoice it is | 5226, `defineSaleLink` for an invoice | both unique indexes; released rows still answer; an invoice with two sales, one unreadable | opus, high | opus, high | Q52.1001, Q52.1019 |
| TSAL10S02 | What would be invoiced | `sales.invoicePreview`, buyer, the question to the gate | company, person, lender, own company, none; missing address; tax rate changed since; an invoice one may not read; no cost in the answer; a gate that throws | opus, high | opus, high | Q52.1003, Q52.1004, Q52.1007 |
| TSAL10S03 | Making the invoice | `sales.invoice`, `setLineUnit` through the port | two at once; same command twice; error after the draft leaves nothing; some lines, then the rest; each refusal; missing right on invoices; 1,000 random offers equal | opus, high | fable, high | Q52.1005, Q52.1022, Q52.1028 |
| TSAL10S04 | Money on account, agreed sales, invoices for modules | 5227, `applyAdvances` in the follower, `auto_invoice` | stopped between the two changes; draft, then posted; advance whose own bill is posted after the draft, and after the posting; two advances; advance of another sale; TFIN6 refuses; an agreed draft offer, invoiced; won by hand, lines afterwards, another price refused; a module's sale: one draft, deleted, not made again, waits for a check first | opus, high | fable, high | Q52.1002, Q52.1006, Q52.1018, Q52.1033 |
| TSAL10S05 | Settling | `settleInvoices`, follower `invoice` | every row of the table; two part credits that make the whole; a line at 0.00; other sale's lines on the invoice; posted after `undone`; consigned, invoiced again; stopped after each write; notice once | opus, high | fable, high | Q52.1008, Q52.1011 |
| TSAL10S06 | Who asks for it | `defineDraftSource`, `sales.on_invoicing`, `sales.on_records` | draft deleted, line deleted, put together and the emptied draft removed in the same change, posted, credited, each twice and at once with `sales.invoice`; feature off that day; no lock on the sale taken inside a posting | opus, high | opus, high | Q52.1009, Q52.1023, Q52.1024 |
| TSAL10S07 | The price that is left | follower `price` | two credits at once; run twice; full credit writes no zero; price changed on the draft; consignment; other currency | opus, high | fable, high | Q52.1010 |
| TSAL10S08 | Calling off | `sales.undoPreview`, `sales.undo`, `askUndo`, credit drafts, eraser line | draft only; shared draft; posted; posted at the same second; paid; set-off in the way; two sales on one invoice; credited in part before; one unit of three; no `post`; pressed twice; by a module; stopped after each write | opus, high | fable, high | Q52.1012 to Q52.1014, Q52.1020, Q52.1027, Q52.1028, Q52.1031, Q52.1032 |
| TSAL10S09 | The units, and the return | branch *undo* of `units`, `sales.returned`, `awaitsReturn` | every row of the table; part 49 was first; somebody else had it since; sold between own companies; one stays, two come back; sale without units; credit before and after the return; two undos with the same units at once; feature off | opus, high | fable, high | Q52.1015 to Q52.1017, Q52.1025, Q52.1026, Q52.1029, Q52.1030 |
| TSAL10S10 | Screen: invoice and calling off | screen 8 of design section 16, the panel on the invoice | component tests of every state; `e2e/sales-invoice.spec.ts` (new); invoice, delete the draft, invoice again, call off | opus, high | opus, high | Q52.1021 |
| TSAL10S11 | Measuring | KSAL3, KSAL4, KSAL5, KSAL13 (this track's parts) in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL10S12 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/sales/` | sonnet, medium | opus, high | all |
| TSAL10S13 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. The boat yard makes the invoice of a won sale with one press; its total is the offer's; pressed twice there is one (09.03).
2. The installer does the same with services and no unit, for a private person without a company record.
3. A draft is deleted: the lines can be invoiced again. A part credit lowers the unit's sale price once. A full credit leaves the unit sold and asks what it was.
4. A won sale with a posted invoice is called off: the credit is drafted with this sale's lines only, the unit is free only when it is posted, the old papers stay (10.08). One unit of three can be called off alone.
5. A unit that was handed over comes back through the sale: its former holding and costs go on, and the sale is `undone`.
6. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5226 and 5227 run; no variable is needed; nothing changes until `sales.invoicing` is on.
