# Design of part 16: inventory and warehouses

Part 16 of `docs/plan/BUILD_ORDER.md`, work group M3 of `docs/plan/ROADMAP.md`. Requirement ids
are `Q16.<n>`, numbered across the five specs (T16V `Q16.1`-`Q16.8`, T16C `Q16.9`-`Q16.30`, T16I
`Q16.31`-`Q16.36`, T16W `Q16.37`-`Q16.40`, T16L `Q16.41`-`Q16.45`). Migrations use the numbers `1600` to `1699`; this part
has no online step. The code was read on `claude/final-build` (the MVP plus T00, TCI and T01C);
the designs of parts 8, 12, 14 and 15 were read for what they build first, and the design of part
18 (written at the same time) for what it expects of this part.

| Track | What it builds | Needs | Steps | Numbers | Spec |
| --- | --- | --- | ---: | --- | --- |
| T16V | The package `@erp/stock`: exact quantities, moving average valuation, the posting plan of a stock move and of its reversal | none | 8 | none | `autobuild/archive/T16V/SPEC.md` |
| T16C | Stock in warehouses: warehouses, the five typed tables, posting, reversal, the stock ledger and balances, reorder levels, counts, template content, blocks and pages | T15I, T16V | 25 | tenant `1600` to `1603` | `autobuild/specs/T16C/SPEC.md` |
| T16I | Posted invoices take goods out of stock: settings per legal entity, a warehouse on the invoice, the issue job | T16C | 10 | tenant `1620` | `autobuild/specs/T16I/SPEC.md` |
| T16W | Stock in workflows: the step `inventory.post` and a low-stock alert in the template | T16C, T08E | 6 | none | `autobuild/specs/T16W/SPEC.md` |
| T16L | Stock moves in the general ledger: the posting rule `stockEntry` and the ledger source `stock` | T16C, T18A | 6 | none | `autobuild/specs/T16L/SPEC.md` |

Words used below.

- A **product** is a record of the CRM template's type `product` (made by T15I, a `json` type).
  A product whose `kind` is `service` never has stock.
- A **warehouse** is an org unit (part 12, `tenant.org_units`) of kind `warehouse` that has a row
  in `tenant.inventory_warehouses`, which ties it to one legal entity.
- A **stock move** is a document (part 15, D2) of type `stock_move`: a draft until it is
  **posted**, after which it never changes. Its **kind** is `receipt` (goods come in), `issue`
  (goods go out), `transfer` (from one warehouse to another), `adjustment` (a signed correction)
  or `count` (a counted quantity replaces what the books say).
- The **stock ledger** is the table of **entries**: one row per change of the quantity or value
  of one product in one warehouse, written only by posting, never changed.
- A **balance** is the current quantity on hand and value of one product in one warehouse. It is
  always the sum of its entries.
- **Moving average cost** (also "weighted average"): the value of the stock of one product in one
  warehouse divided by its quantity. Goods that go out are valued at it; goods that come in at
  their own cost, which moves the average.
- **Base currency** is the legal entity's (part 14). Every value in the ledger is in it, in whole
  minor units.
- A **reorder rule** says "keep at least this much of this product in this warehouse".

## 1. What this part delivers

A tenant's admin switches inventory on, marks org units as warehouses and ties each to a legal
entity, and staff apply the template upgrade that brings the types Stock move, Stock move line,
Stock entry, Stock balance and Reorder rule, their pages and a `warehouse` role. People write
stock moves of five kinds with lines; a preview shows, line by line, what is on hand now and
after. Posting checks the move, takes the next number of a gap-free series per legal entity and
fiscal year, refuses a date in a locked `inventory` period, refuses to take a warehouse below zero
(unless that warehouse allows it), values every line at moving average cost per warehouse, writes
the ledger entries, updates the balances and makes the move unchangeable; the database refuses
any later change. A posted move is undone only by a reversal, a new move with the opposite
entries. A count is filled from the balances with one click. A balance knows its reorder level
and says when it is below it. Lists of stock levels and of the ledger are ordinary record lists:
filters, totals ("stock value by warehouse at a date"), CSV export, role rules such as "only the
stock of my warehouses" and hidden cost fields all work as they do for any record. With T16I, a
posted invoice can take its goods lines out of stock by itself, as a draft or posted issue. With
T16W, a workflow can post a move, and the template ships a low-stock alert. Everything visible is
behind feature keys that start off; template content reaches a tenant only when staff apply the
upgrade. With T16L, every posted move becomes a journal entry in part 18's general ledger
(stock against cost of goods sold, goods received not invoiced, or stock adjustments). Part 17
creates and posts receipts through this part's functions.

What stays out:

- Lots, serial numbers, expiry dates, bins and locations inside a warehouse: the tables leave room
  (a later column on lines and entries, additively).
- Units of measure other than the product's one unit, and conversions (a box of 12): part 17
  decides whether purchasing needs them; a line always counts in the product's `unit`.
- FIFO and standard costing; landed costs; revaluing stock to a new price by hand (done today as
  an adjustment out and in). The ledger's shape allows a FIFO method per entity later.
- Goods in transit: a transfer moves stock at once.
- Reservations, quantities promised to customers, "available to promise"; incoming quantities from
  purchase orders (part 17 computes those from its own tables).
- Returns from credit notes (a person posts a receipt with reason `return`); manufacturing and
  kits; barcode scanning.
- A number token per branch or warehouse (`{UNIT}`): section 2, D17.
- The general ledger itself, its accounts and settings (part 18); purchase orders and receipts
  (part 17).

## 2. Design decisions

### Tracks

**D1. Five tracks.** The work splits by what each piece needs.

- T16V is pure code: quantities, cost arithmetic and the posting plan, with no workspace import
  and no tenant data. It needs nothing and starts today. It holds the part's hardest arithmetic,
  which is best proven alone with generated cases (KV1), as T15T did for tax.
- T16C needs T15I: the `product` type (`templates/crm/objects/product.json`), and through T15I
  everything below it: T15D (typed document tables, guards, system writes, numbers at posting,
  period locks), T12D (named actions such as `post`) and through it T12C (the `orgUnit` field
  type and the role variable `user.orgUnitsBelow`) and T12B (org units of kind `warehouse`),
  part 14 (entities, base currency, rates), T03 (history, repeat-safe commands) and T02A (jobs).
  It needs T16V for the arithmetic. T12C, named in `autobuild/tracks.json` today, is implied by
  T15I (T15I needs T12D, which needs T12C) and is not listed again.
- T16I needs T16C (posting) and T15I's event `invoicing.document.posted`, which T16C already
  brings. It touches the invoice template, an event job and one settings table, none of T16C's
  logic, so it runs beside T16W and part 17 once T16C is merged.
- T16W needs T16C and T08E (step runners, the template workflow format). A low-stock alert is
  only a workflow, so it lives here, not in T16C, which would otherwise wait for T08E.
- T16L needs T16C (the entries and the event `inventory.move.posted`) and T18A (part 18's
  automatic posting: `defineLedgerSource`, `createSystemEntry`, the account roles `inventory`,
  `cogs`, `stock_adjustment`, `grni`; T18A brings T18L and T18P). Part 18's design asks each part
  that posts to the ledger to add its own source file and rule (its section 10). Keeping it out of
  T16C means stock does not wait for the ledger, and the ledger does not wait for stock.

Rejected: one track of about 50 steps (T16V would wait behind T15I for nothing, and the invoice
job and the workflow step would hold the core). Rejected: cutting T16C into a server track and a
client track: the blocks need the record types and procedures, so the second would wait for the
first and only add a closing.

Files where two tracks of this part add lines (a later track adds to what an earlier one merged):

| File | Tracks | What each adds |
| --- | --- | --- |
| `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` | T16V | the package `stock`; T16C lets `server` and `blocks` import it |
| `packages/config/src/features.ts` | T16C, T16I, T16W | `inventory.core`; `inventory.invoicing`; `inventory.workflows` |
| `packages/api-contract/src/contract/inventory.ts`, `schemas/inventory.ts`, `packages/server/src/procedures/inventory.ts` | T16C creates; T16I adds | procedures |
| `packages/db/src/schema/tenant.ts`, `packages/db/test/tenant-rows.ts`, `client-role.extras.json` | T16C, T16I | tables |
| `packages/server/test/isolation-inputs/inventory.ts`, `isolation/part-16.test.ts`, `packages/permissions/test/matrix/part-16.test.ts` | T16C, T16I, T16W | the cases of section 5 |
| `templates/crm/objects/` | T16C (types, `inventory_pages.json`, `roles.json`), T16I (one field in `invoice.json`), T16W (`inventory_workflows.json`) | each its own files or one field |
| `apps/client/src/views/settings/inventory.tsx` | T16C creates; T16I adds a section | settings |
| `registerServerJobs()` | T16C, T16I | jobs |
| `permissions.md` §6.1, `system-importers.allow.json` | T16C, T16I | importers of `@erp/records/system` |
| `packages/i18n/locales/*` | T16C, T16I, T16W, T16L | namespace `inventory` |

Files shared with tracks of other parts, where a merge keeps both sides:
`packages/records/src/model/typed-tables.ts`, `packages/records/src/store/documents.ts` (T15D),
the history writer of T03 (`packages/records/src/store/history.ts`); `templates/crm/objects/product.json`,
`invoicing_pages.json`, `invoice.json` (T15I, T15S, T15Q); `packages/ledger/src/rules/`,
`packages/server/src/ledger/sources/index.ts` (T18P, T18A, part 17); `docs/contracts/*.md` (record
lines).

### Data shape

**D2. Moves are documents in typed tables; the ledger and the balances are records too.** Part 15
(D2) made invoices records of `table` types so that every platform feature works on them. The
same holds here, and it goes one step further: the ledger and the balances are record types on
typed tables whose rows only the system writes (`rows: 'system'`, part 15 D4). So a stock list,
a stock card (the ledger of one product), "stock value per warehouse on 31 December" (`totals`
of `value` on the ledger with a date filter), a KPI block, a CSV export and the AI chat all read
them through the record store, with role rules, field rules and hidden fields. That also answers
the `CLAUDE.md` rule on copies of record data: a balance is not a copy beside the store, it is a
record read through it. Rejected: plain tables with their own procedures (every list, filter,
total, export and permission rule rebuilt for stock, and the "hide cost" and "my warehouses" rules
would need code of their own); computing on-hand quantities by summing the ledger at every read
(a sum over millions of entries per screen).

**D3. Warehouses are org units with a settings row.** Decision 024 and part 12 (2.5, section 10)
make a warehouse an org unit of kind `warehouse`. What inventory needs on top, the legal entity
the stock belongs to, whether stock may go below zero and an address, lives in
`tenant.inventory_warehouses`, keyed `(tenant_id, org_unit_id)`. Part 14 (section 10) expected a
table keyed `(tenant_id, legal_entity_id, …)`; keying by unit is the adaptation, because a unit
belongs to exactly one entity and the role rules work on units. A record points at a warehouse
through an `orgUnit` field (part 12, 2.6); posting checks that the unit has a settings row
(`not_warehouse`). Rejected: a `warehouse` record type (role rules "my warehouses" work on org
units, not on records); a column on `tenant.org_units` (part 12's table, for one module).

**D4. One move table for five kinds.** `tenant.rt_stock_move` holds every kind, as `rt_invoice`
holds invoices and credit notes (part 15, D6): one number series, one list, one posting path.
Lines are `tenant.rt_stock_move_line`. A transfer is one document with a source and a destination
warehouse; it posts two entries per line. Rejected: a table per kind (five guards and five
series for one idea).

**D5. Moving average cost per product and warehouse.** Each balance carries its quantity and its
value; goods going out take `value × quantity out / quantity on hand`, rounded half away from
zero, and the last unit takes the whole remaining value, so no rounding dust stays. IAS 2 and the
Swedish K3 rules allow the weighted average formula. Per warehouse, because each balance row then
holds all the state its posting needs and is locked alone; a transfer carries the source's cost
into the destination. Rejected: one average per product and legal entity (a receipt into one
warehouse would revalue the stock in every other one, or every posting would read and lock a
second cost row); FIFO (a table of cost layers consumed in order; can be added as a method per
entity later, with the same ledger); standard cost (needs price-variance accounts that only part
18 has).

**D6. Exact arithmetic in a pure package.** Quantities are decimals with at most 6 digits after
the point and less than 1,000,000,000 in size (columns `numeric(15,6)`), so every quantity a
`number` field carries is exact in a JavaScript number (at most 15 significant digits) and
matches T15T's limit for invoice quantities. Values are whole minor units of the base currency
(`bigint`). The exact average is kept as a decimal string with 12 digits after the point (minor
units per unit), because a `number` field would lose digits. All arithmetic is `BigInt` in
`@erp/stock` (T16V), proven against a slow reference on 5,000 generated sequences (KV1). The
package imports nothing (it does not wait for `@erp/money`); conversion of a foreign-currency cost
into the base currency is done by the server with part 14's `convertAmount` before the package
sees it.

**D7. Values in the ledger, and the zero rule.** Every entry carries a signed quantity and a
signed value (positive adds to stock value). The value of a move is the sum of its entries
(`total_value`). When a balance reaches quantity 0 with a value that is not 0 (possible only after
negative stock, D8), posting writes one more entry with quantity 0 and the opposite value,
`entry_type = 'revaluation'`, so a balance of nothing is always worth nothing. Part 18 books
those to a price-difference account. Rejected: letting the value drift (a warehouse with no goods
and a value on the balance sheet).

**D8. Negative stock is refused unless the warehouse allows it.** Default: posting refuses a line
that would take a balance below zero (`insufficient_stock`). A warehouse with `allow_negative`
accepts it; goods going out beyond what is on hand are valued at the last average (`cost_rate`),
else the product's `standard_cost`, else the line is refused `no_cost`. Many small companies post
an issue before the receipt is entered; others want the hard stop. Rejected: always refuse (a
shop cannot sell what arrived this morning but is not entered yet); always allow (wrong stock
values without anyone noticing).

**D9. A cost for goods that come in without a price.** Receipts need `unit_cost` on every line
(`cost_required`), in the move's currency. Adjustments and counts that add stock use the line's
`unit_cost` when given (base currency only, `currency_mix` otherwise), else the balance's average,
else the product's `standard_cost` when it is in the base currency, else `no_cost`. A transfer
needs no cost. `standard_cost` is a new money field of the `product` type, used only as this
fallback.

**D10. Balances are made by posting, one row per product and warehouse.** A balance row is created
the first time a posting touches the pair, inside the posting, by a new system write
`lockSystemRowByKey` (4.2): select the row by its key `for update`, or insert it (`on conflict do
nothing` on the unique index) and select again. Posting locks every pair it touches in one order
(warehouse id, then product id) before it computes, so two postings on the same goods wait for each
other and never deadlock, and an issue never reads a quantity another posting is changing.
Rejected: one statement `update … set on_hand = on_hand + x` without a read (the average needs the
state before the change); advisory locks (a second lock space to reason about).

**D11. The ledger has no history rows.** T03 writes one `record_versions` row for every record
write (records.md §6.13). A ledger entry is written once and never changes, so its history row
would be a copy of the row, on the part's largest table (`docs/plan/DATA_MODEL.md` section 10
lists stock movements among the tables that grow large). The registry (part 15, D3) gains
`history?: boolean` (default `true`); `rt_stock_entry` is registered `history: false`, and the
system writes skip the history row for it. Balances keep their history: it is what lets a workflow
trigger on a changed field (T08E reads history for `fields`) and shows who moved the number.
This changes records.md §6.13 (section 6). Rejected: history on the ledger (doubles its size for
no information); no history on balances (the low-stock workflow could not trigger on the change
of one field).

**D12. Grants follow the role of each table.** `rt_stock_entry`: `SELECT, INSERT` for the app
roles: an entry is never updated or deleted, by anyone. `rt_stock_balance`: `SELECT, INSERT,
UPDATE`. `rt_stock_move` and `rt_stock_move_line`: no `DELETE` (as invoices). `rt_stock_reorder`:
the default grants (it is ordinary user data, soft-deleted by the store).
`inventory_warehouses`: `SELECT, INSERT, UPDATE`.

### Posting

**D13. Posting is one change, in part 15's shape.** Part 15 (section 10) fixed the order:
`claimCommand`, `lockDocument`, checks, `assertPeriodOpen`, `lockEntityCurrency`,
`takePostingNumber`, system writes, `completeCommand`, all in one `commitChange`. Stock adds the
balance locks and the plan between the checks and the writes (4.5). Numbers: `STK-{FY}-{seq:6}` per
legal entity, taken at posting (`autoNumber.at: 'post'`), one series for every kind. The legal
entity is not chosen by the person: posting writes it from the warehouse (D3) before it takes
the number, and a transfer between warehouses of two entities is refused (`entity_mismatch`; that
is a sale between companies). Period area `inventory` (part 15 reserved it).

**D14. A posted move is undone by a reversal.** `inventory.moves.reverse` creates and posts, in
one change, a move of the same kind with `reverses` pointing at the original, whose lines copy
the original's and whose entries are the original's entries with both signs turned (so the
value undone is exactly the value booked), and sets the original's `status` to `reversed`. The
reversal is dated the day given (default today) in an open period, and is refused when it would
take a warehouse below zero that does not allow it. A reversal cannot be reversed
(`is_reversal`); a move is reversed once (`already_reversed`). Rejected: editing a posted move
(decision 024); a reversal valued at today's average (the books would not return to where they
were).

**D15. Who may post.** The named action `post` on the type `stock_move` (part 12, 2.14; T12D),
checked with `store.allows(type, 'post', id)` against the stored move; the template's `warehouse`
role holds it with the condition `warehouse in [user.orgUnitsBelow]`, so a warehouse worker posts
only from their warehouses. Reading the products named on lines goes through the poster's store
(`unknown_product` when the poster cannot read one). Balances, warehouse settings, reorder rules
and costs are read with system reads inside the posting (they must be the locked truth); what a
refusal tells the poster is limited by what they may read (4.5, `insufficient_stock`).

**D16. Reorder levels are a user record type; the balance knows when it is below.** Rules live
in `tenant.rt_stock_reorder` (user rows: warehouse, product, minimum, reorder quantity), so they
are listed, imported and permitted like any record. Every balance carries `min_quantity` (the
highest minimum of the live rules of its pair) and `below_minimum`. Posting sets both for the
pairs it touches; the job `inventory.reorder.sync` sets them when a rule is created, changed or
deleted (for the rule's pair and, after a change of warehouse or product, the old pair read from
history). A workflow can then trigger on `below_minimum` turning true (T16W). Rejected: an event
of its own for low stock (a workflow triggers on record events; a second path would need its own
recipients and settings); a minimum column the person edits on the balance (balance rows are
system rows).

**D17. No number token per warehouse or branch in this part.** Parts 12 and 14 left a `{branch}`
token to this part. Stock moves do not need it (one series per entity; the warehouse is on the
move). A per-branch series for invoices needs a second scope field in T07D's counters (today
`<period>|<per>` with one `perFieldId`), which is numbering work, not inventory. When a customer
asks: a field option `perUnitFieldId` naming an `orgUnit` field, the token `{UNIT}` (the unit's
`code`), scope `<period>|<entity>|<unit>`, in `packages/records/src/store/numbers.ts`. Recorded in
section 11.

### Invoices and workflows

**D18. A posted invoice may take its goods out of stock (T16I).** Per legal entity,
`tenant.inventory_settings.issue_on_invoice` is `off` (default), `draft` or `post`. The job
`inventory.invoice.issue` listens to `invoicing.document.posted`; for an invoice (not a credit
note) whose entity setting is not `off`, it creates one issue move with a line per invoice line
whose `supply` is `goods` and whose product is not a `service`, from the warehouse in the
invoice's new field `warehouse` (an `orgUnit` field kept in `extra`, no migration on
`rt_invoice`), else the entity's `default_warehouse_id`; with `post` it then posts it. The move
records its source (`source_type_id`, `source_id`; lines `source_line_id`) and a unique index on
the source makes a second issue for one invoice impossible. The job acts as the system (system
store, no user), and its result is visible: a draft that could not be posted stays a draft with
the refusal in its audit detail. Credit notes are not turned into receipts (section 1).
Rejected: posting the issue inside the invoice's posting transaction (stock refusals would block
invoicing, and T15I's posting would import inventory code); taking stock out at a draft invoice.

**D19. The workflow step posts as the run's principal (T16W).** `inventory.post` takes the move
of the trigger or of a variable and calls `postStockMove` with the run's principal store and the
step run's command id, so its rights are the run's (part 8, 10.4). The low-stock alert is a
template workflow on `stock_balance` updates with `fields: [below_minimum]` and `when:
below_minimum = true`, and one `notify` step.

**D20. Template content in the CRM template.** As part 15 (D20): the types, pages, navigation
section "Inventory", the `warehouse` role and the rules of existing roles are files under
`templates/crm/objects/`; pages carry `feature: 'inventory.core'`. Server code finds its types by
table (`documentTypeOf`, `fieldOfColumn`, part 15 section 10) and the product type as the target
of the line's `product` field, never by a name of the template.

**D21. Stock reaches the ledger through part 18's automatic posting (T16L).** Part 18 (D16 of its
design) posts documents of other modules with a job after their event, one source file per module,
recording a posting row per source so nothing is booked twice, and listing refusals on its
"Unposted documents" page. Stock uses exactly that: a source `stock` on the topic
`inventory.move.posted`, and a pure rule `stockEntry` in `@erp/ledger`. The rule maps each entry to
two account roles, the stock account and a counter role chosen by the move's kind, reason and the
entry type (4.10), sums per role and emits one line per role on the side its sign gives. A
transfer inside one entity nets to nothing and is skipped. A reversal's entries already carry
turned signs, so the same rule books the exact opposite of the original. Rejected: booking inside
the stock posting (every ledger refusal, an unmapped account or a locked ledger period, would
refuse a stock move, and T16C would need the ledger); reading balances instead of entries (a
balance has no date or kind).

## 3. Data

All migrations are additive. Tenant tables start their primary key with `tenant_id`, call
`select tenant_fn.protect('tenant.<name>')` in the creating migration, have no foreign key, get a
Drizzle description in `packages/db/src/schema/tenant.ts`, a row factory in
`packages/db/test/tenant-rows.ts` and their grant line in `packages/db/test/client-role.extras.json`.
Typed tables follow part 15's recipe (section 10 of `docs/design/part-15.md`): the ten system
columns of records.md §1.1 in the same order, `extra jsonb not null default '{}'` last, the two
indexes of records.md §1.3, the checks `version >= 1` and `extra` object, a money pair check per
money column. Quantities are `numeric(15,6)`. "Sys" marks a system column, "op" an operational
one (also system).

### 3.1 T16C: tables

**`1600_inventory_warehouses.sql`**: `tenant.inventory_warehouses`:

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | |
| `org_unit_id` | `uuid not null` | a unit of kind `warehouse` (checked in code) |
| `legal_entity_id` | `uuid not null` | |
| `allow_negative` | `boolean not null default false` | D8 |
| `address` | `text not null default ''` | check `length(address) <= 1000` |
| `version` | `integer not null default 1` | |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |
| `updated_by` | `uuid` | |

Primary key `(tenant_id, org_unit_id)`; index `inventory_warehouses_entity_idx on (tenant_id,
legal_entity_id)`. Grants: `revoke delete … from erp_client, erp_admin`.

**`1601_inventory_moves.sql`**: two typed tables.

`tenant.rt_stock_move` (document table; trigger `tenant_fn.document_guard('inventory',
'move_date', 'legal_entity_id', <sys>, <op>)`; `revoke delete`):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `kind` | `text not null default 'receipt'`, check in `('receipt','issue','transfer','adjustment','count')` | `kind`, choice, required | |
| `status` | `text not null default 'draft'`, check in `('draft','posted','reversed')` | `status`, choice | op |
| `number` | `text` | `number`, text, `autoNumber` at post | sys |
| `legal_entity_id` | `uuid` | `legal_entity`, legalEntity (not required) | sys |
| `warehouse_id` | `uuid` | `warehouse`, orgUnit, required, indexed | |
| `to_warehouse_id` | `uuid` | `to_warehouse`, orgUnit | |
| `move_date` | `date` | `move_date`, date, default `TODAY()` | |
| `reason` | `text`, check in `('purchase','sale','return','production','scrap','internal_use','correction','count','other')` | `reason`, choice | |
| `reference` | `text` | `reference`, text | |
| `note` | `text` | `note`, longText | |
| `currency` | `text`, check `^[A-Z]{3}$` | `currency`, text (empty: the base currency) | |
| `exchange_rate` | `numeric(24,12)` | `exchange_rate`, number | sys |
| `total_value` | `bigint` + `total_value_currency text` | `total_value`, money | sys |
| `reverses_id` | `uuid` | `reverses`, reference to `stock_move`, indexed | sys |
| `source_type_id` | `text` | `source_type`, text | sys |
| `source_id` | `text` | `source`, text | sys |
| `posted_at` | `timestamptz` | `posted_at`, dateTime | sys |
| `posted_by` | `uuid` | `posted_by`, user | sys |

Further indexes: unique `rt_stock_move_number_key on (tenant_id, legal_entity_id, number) where
number is not null`; `rt_stock_move_warehouse_idx on (tenant_id, warehouse_id, move_date) where
deleted_at is null`; unique `rt_stock_move_source_key on (tenant_id, source_type_id, source_id)
where source_id is not null and reverses_id is null and deleted_at is null`; unique
`rt_stock_move_reverses_key on (tenant_id, reverses_id) where reverses_id is not null and
deleted_at is null`.

`tenant.rt_stock_move_line` (line table; trigger `tenant_fn.document_line_guard('rt_stock_move',
'move_id', <sys>)`; `revoke delete`):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `move_id` | `uuid` | `move`, reference to `stock_move`, required, indexed | |
| `position` | `numeric` | `position`, number | |
| `product_id` | `uuid` | `product`, reference to `product`, required, indexed | |
| `quantity` | `numeric(15,6)` | `quantity`, number | |
| `counted_quantity` | `numeric(15,6)`, check `>= 0` | `counted_quantity`, number | |
| `unit_cost` | `bigint` + `unit_cost_currency text` | `unit_cost`, money | |
| `note` | `text` | `note`, text | |
| `unit` | `text` | `unit`, text (the product's unit at posting) | sys |
| `expected_quantity` | `numeric(15,6)` | `expected_quantity`, number (counts: on hand at posting) | sys |
| `quantity_delta` | `numeric(15,6)` | `quantity_delta`, number (signed effect on `warehouse`) | sys |
| `value` | `bigint` + `value_currency text` | `value`, money (signed, base currency, effect on `warehouse`) | sys |
| `source_line_id` | `text` | `source_line`, text | sys |

Index `rt_stock_move_line_parent_idx on (tenant_id, move_id) where deleted_at is null`;
`rt_stock_move_line_product_idx on (tenant_id, product_id) where deleted_at is null`.

**`1602_inventory_ledger.sql`**: two typed tables of system rows, no trigger (only the system
writes them; the grants keep entries unchangeable).

`tenant.rt_stock_entry` (`rows: 'system'`, `history: false`; grants `revoke update, delete … from
erp_client, erp_admin`):

| Column | SQL | Field key, type |
| --- | --- | --- |
| `move_id` | `uuid not null` | `move`, reference to `stock_move`, indexed |
| `line_id` | `uuid` | `line`, reference to `stock_move_line` (null for none) |
| `legal_entity_id` | `uuid not null` | `legal_entity`, legalEntity |
| `warehouse_id` | `uuid not null` | `warehouse`, orgUnit, indexed |
| `product_id` | `uuid not null` | `product`, reference to `product`, indexed |
| `entry_date` | `date not null` | `entry_date`, date, indexed |
| `kind` | `text not null` (same check as the move) | `kind`, choice |
| `entry_type` | `text not null default 'move'`, check in `('move','revaluation')` | `entry_type`, choice |
| `reason` | `text` (same check as the move) | `reason`, choice |
| `quantity` | `numeric(15,6) not null` | `quantity`, number (signed) |
| `value` | `bigint not null` + `value_currency text not null` | `value`, money (signed, base) |
| `quantity_after` | `numeric(15,6) not null` | `quantity_after`, number |
| `value_after` | `bigint not null` + `value_after_currency text not null` | `value_after`, money |
| `source_type_id`, `source_id` | `text` | `source_type`, `source`, text |

Indexes: `rt_stock_entry_card_idx on (tenant_id, product_id, warehouse_id, entry_date, id) where
deleted_at is null`; `rt_stock_entry_move_idx on (tenant_id, move_id)`;
`rt_stock_entry_entity_idx on (tenant_id, legal_entity_id, entry_date) where deleted_at is null`.

`tenant.rt_stock_balance` (`rows: 'system'`; grants `revoke delete`):

| Column | SQL | Field key, type |
| --- | --- | --- |
| `warehouse_id` | `uuid not null` | `warehouse`, orgUnit, indexed |
| `legal_entity_id` | `uuid not null` | `legal_entity`, legalEntity |
| `product_id` | `uuid not null` | `product`, reference to `product`, indexed |
| `on_hand` | `numeric(15,6) not null default 0` | `on_hand`, number |
| `value` | `bigint not null default 0` + `value_currency text not null` | `value`, money |
| `average_cost` | `bigint` + `average_cost_currency text` | `average_cost`, money (rounded, for display) |
| `cost_rate` | `text`, check `~ '^-?[0-9]{1,20}\.[0-9]{12}$'` | `cost_rate`, text (exact average, minor units per unit) |
| `min_quantity` | `numeric(15,6)` | `min_quantity`, number |
| `below_minimum` | `boolean not null default false` | `below_minimum`, boolean |
| `last_entry_at` | `timestamptz` | `last_entry_at`, dateTime |

Unique `rt_stock_balance_key on (tenant_id, warehouse_id, product_id) where deleted_at is null`;
index `rt_stock_balance_low_idx on (tenant_id, warehouse_id) where below_minimum and deleted_at
is null`.

**`1603_inventory_reorder.sql`**: `tenant.rt_stock_reorder` (user rows; default grants):
`warehouse_id uuid` (`warehouse`, orgUnit, required, indexed), `product_id uuid` (`product`,
reference to `product`, required, indexed), `min_quantity numeric(15,6)` (number, required, check
`>= 0`), `reorder_quantity numeric(15,6)` (number, check `>= 0`), `note text` (text). Index
`rt_stock_reorder_pair_idx on (tenant_id, warehouse_id, product_id) where deleted_at is null`.
No unique index: two rules for one pair are allowed and the higher minimum counts (D16).

Every typed table is registered in `packages/records/src/model/typed-tables/inventory.ts` with
`mapAll: true`: `rt_stock_move` as a document table (`document: { area: 'inventory', dateColumn:
'move_date', entityColumn: 'legal_entity_id' }`), `rt_stock_move_line` with `parent: { table:
'rt_stock_move', column: 'move_id' }`, `rt_stock_entry` with `rows: 'system', history: false,
keys: []`, `rt_stock_balance` with `rows: 'system', keys: [['warehouse_id', 'product_id']]`,
`rt_stock_reorder` as user rows. A test compares each trigger's column arguments with the
registry, as T15D's test does for invoices.

### 3.2 T16I: settings

**`1620_inventory_settings.sql`**: `tenant.inventory_settings`: `tenant_id`, `legal_entity_id uuid
not null`, `issue_on_invoice text not null default 'off'` (check in `('off','draft','post')`),
`default_warehouse_id uuid`, `version integer not null default 1`, `updated_at timestamptz not
null default now()`, `updated_by uuid`. Primary key `(tenant_id, legal_entity_id)`. Default grants
minus `DELETE`.

### 3.3 Existing tenants

Nothing is converted and no online step runs. Existing tenants get the tables empty. The registry
gains members with defaults (`history` true, `keys` none), so every registered table behaves as
before. Nothing is visible until `inventory.core` is on and staff apply the template upgrade. The
upgrade adds `standard_cost` to `product` and a stock node to the Product page; a tenant's own
changes to those objects are kept by the upgrade path (T15I's upgrade test is repeated, Q16.27).

## 4. Server, API and client

### 4.1 T16V: `@erp/stock`

`packages/stock` (`@erp/stock`), entry `src/index.ts`, no dependency, `"sideEffects": false`,
browser-safe. Files: `quantity.ts`, `cost.ts`, `state.ts`, `plan.ts`, `index.ts`.

```ts
export const QTY_SCALE = 6;                      // digits after the point
export const QTY_LIMIT = 10n ** 15n;             // exclusive, scaled: 1,000,000,000.000000
export const RATE_SCALE = 12;                    // cost_rate digits after the point
export class StockMathError extends Error { readonly code: 'not_a_number' | 'too_precise' | 'out_of_range' }
export function parseQty(v: number | string): bigint;      // scaled by 10^6; a number through its shortest decimal form; no exponent in the result
export function formatQty(q: bigint): string;               // shortest decimal, '-' for negatives
export function qtyToNumber(q: bigint): number;             // exact under QTY_LIMIT
export function parseRate(s: string): bigint;               // '123.000000000000' -> scaled by 10^12
export function formatRate(r: bigint): string;              // always 12 digits after the point
export function roundDiv(n: bigint, d: bigint): bigint;     // half away from zero, d != 0
export function valueOf(qty: bigint, unitMinor: bigint): bigint;   // roundDiv(qty * unitMinor, 10^6)
export function valueAtRate(qty: bigint, rate: bigint): bigint;    // roundDiv(qty * rate, 10^18)
export function rateOf(value: bigint, qty: bigint): bigint;        // roundDiv(value * 10^18, qty), qty != 0
export function rateFromUnit(unitMinor: bigint): bigint;           // unitMinor * 10^12

export interface StockState { qty: bigint; value: bigint; rate: bigint | null }
export type MoveKind = 'receipt' | 'issue' | 'transfer' | 'adjustment' | 'count';
export interface PlanLine {
  key: string;                // the line id
  product: string;
  qty?: bigint;               // receipt, issue, transfer: > 0; adjustment: != 0
  counted?: bigint;           // count: >= 0
  value?: bigint;             // receipt: the line's value in base minor units (the caller converted it)
  unitCost?: bigint | null;   // adjustment, count: base minor units per unit, when the line gives one
}
export interface PlanInput {
  kind: MoveKind;
  warehouse: string;
  toWarehouse?: string;                                   // transfer
  lines: readonly PlanLine[];
  balances: Readonly<Record<string, StockState>>;         // key `${warehouse}|${product}`; absent: { 0, 0, null }
  allowNegative: Readonly<Record<string, boolean>>;       // by warehouse
  fallbackRate: Readonly<Record<string, bigint | null>>;  // by product: standard cost as a rate, or null
}
export interface PlanEntry { line: string | null; warehouse: string; product: string; qty: bigint; value: bigint;
  type: 'move' | 'revaluation'; qtyAfter: bigint; valueAfter: bigint }
export interface PlanIssue { line: string; code: 'insufficient_stock' | 'no_cost' | 'quantity_required'
  | 'quantity_positive' | 'quantity_nonzero' | 'counted_required' | 'cost_required' | 'same_warehouse'
  | 'to_warehouse_required' | 'out_of_range'; available?: bigint }
export interface PlanResult {
  entries: PlanEntry[];                                   // in application order
  balances: Record<string, StockState>;                   // every touched key, after the move
  lines: Record<string, { delta: bigint; value: bigint; expected?: bigint }>;  // effect on `warehouse`
  total: bigint;                                          // sum of entries' value
  issues: PlanIssue[];                                    // empty: the plan may be written
}
export function planMove(input: PlanInput): PlanResult;
export function planReversal(input: { entries: readonly Omit<PlanEntry, 'qtyAfter' | 'valueAfter'>[];
  balances: PlanInput['balances']; allowNegative: PlanInput['allowNegative'] }): PlanResult;
export function stockKey(warehouse: string, product: string): string;
```

Rules (D5 to D9), applied line by line in order, each line seeing the state the earlier lines
left:

1. **Out** (issue; transfer at the source; adjustment or count with a negative delta) of `q` from
   state `(Q, V, r)`: when `q > Q` and the warehouse does not allow negative stock:
   `insufficient_stock` with `available = Q`. Value: `q = Q > 0`: `V`; `q < Q`: `roundDiv(q × V, Q)`;
   `q > Q`: the `Q` on hand (when `Q > 0`) at `V`, the rest at `r`, else at the product's fallback
   rate, else `no_cost`. The entry is `(−q, −value)`.
2. **In** of `q` with value `v` (receipt: the line's `value`; transfer at the destination: the value
   that left the source; adjustment or count: `valueOf(q, unitCost)`, else `valueAtRate(q, r)`
   when `r` is known, else at the fallback rate, else `no_cost`): the entry is `(q, v)`.
3. **Applying** an entry: `Q' = Q + q`, `V' = V + v`. Rate: `Q' > 0`: `rateOf(V', Q')`; `Q' <= 0`
   after an in-entry: `rateOf(v, q)`; otherwise unchanged. **Zero rule:** `Q' = 0` and `V' ≠ 0`:
   one more entry `(0, −V')`, type `revaluation`, line null, and `V' = 0`.
4. Count: `delta = counted − Q` at the moment the line applies; `expected = Q`; a zero delta writes
   no entry. Adjustment: `delta = qty`.
5. Bounds: every quantity, `Q'` and `|value|` within limits (`QTY_LIMIT`, `Number.MAX_SAFE_INTEGER`
   minor units), else `out_of_range`.
6. `planReversal` applies each given entry with both signs turned, last first (revaluation entries
   included), with the rate rule of rule 3 after each. The negative-stock check of rule 1 and the
   zero rule run once per key, on its state after all its turned entries; checking them midway
   would let a turned revaluation entry trigger a new one and the reversal would not return to
   the state before the move.

### 4.2 T16C: the record store

In T15D's files, additive:

- `TypedTableDef` (`packages/records/src/model/typed-tables.ts`) gains `history?: boolean` (default
  `true`) and `keys?: readonly (readonly string[])[]` (column lists covered by a unique index
  `where deleted_at is null`). `schemaIssues` is unchanged: both are facts about the table.
- T03's history writer skips the `record_versions` row for a type whose table is registered
  `history: false`; `store.history` returns no entry for it (records.md §6.13, section 6).
- `packages/records/src/store/documents.ts`, exported from `@erp/records/system`:

```ts
lockSystemRowByKey(c: SystemCtx, typeId: string, key: Record<string, FieldValue>,   // field id -> stored value
  init: Record<string, FieldValue | null>): Promise<{ row: RecordRow; created: boolean }>;
readSystemRows(c: SystemCtx, typeId: string, where: Record<string, FieldValue | readonly FieldValue[]>,
  opts?: { limit?: number; forUpdate?: boolean }): Promise<RecordRow[]>;   // equality or `in` on columns; default and max 1,000
```

`lockSystemRowByKey`: the key's fields must map exactly to one entry of the table's `keys`
(`InvalidChangeError` otherwise). It runs `select … for update` on the key; when no row exists it
inserts one with `init` and the key (as `insertSystemRows` does: index entries, history unless
`history: false`, event `record.created`) using `on conflict … do nothing`, then selects `for
update` again. `readSystemRows` reads rows of any registered table without a policy, inside the
given transaction, deleted rows excluded. Both write and read only inside the given tenant
transaction (`c.tx`), like the rest of the file.

### 4.3 T16C: procedures

Group `inventory` in `packages/api-contract/src/contract/inventory.ts`, schemas in
`schemas/inventory.ts`, handlers in `packages/server/src/procedures/inventory.ts`; feature
`inventory.core` ("Stock in warehouses: stock moves, balances, the stock ledger, reorder levels")
for all. "Admin" is `grant: 'customize'`. Quantities travel as decimal strings
(`^-?[0-9]{1,9}(\.[0-9]{1,6})?$`); money as `{ amount, currency }`.

| Procedure | Who, effect | Input | Output |
| --- | --- | --- | --- |
| `inventory.warehouses.list` | member, read | `{}` | `{ warehouses: { orgUnitId, code, name, archived, legalEntityId \| null, allowNegative, address, version \| null }[] }`: every org unit of kind `warehouse`, set up or not |
| `inventory.warehouses.set` | admin, change | `{ orgUnitId, legalEntityId, allowNegative, address?, expectedVersion? }` | the warehouse |
| `inventory.moves.preview` | member, read | `{ id }` | `{ lines: { id, delta: string, onHand: string \| null, after: string \| null, value: Money \| null, issue: string \| null }[]; totalValue: Money \| null; issues: { path, code }[] }` |
| `inventory.moves.post` | action `post`, change | `{ id, expectedVersion, commandId, exchangeRate? }` | `RecordRow` |
| `inventory.moves.reverse` | action `post`, change | `{ id, commandId, date? }` | `{ id }` (the posted reversal) |
| `inventory.moves.fillCount` | member, change | `{ id }` | `{ added: number }` |

Validation codes: `warehouses.set`: `not_warehouse` (no unit, or not of kind `warehouse`),
`archived_unit`, `unknown_entity`, `archived_entity`, `warehouse_in_use` (the entity changes while
a balance row of the unit exists), `CONFLICT` on version. `moves.*`: section 4.5.

### 4.4 T16C: server files (`packages/server/src/inventory/`)

- `context.ts`: `inventoryTypes(schema): InventoryTypes | null` with `move`, `line`, `entry`,
  `balance`, `reorder` (by table, `documentTypeOf` and the registry) and `product` (the target type
  of the line's `product` field) and `productKind` (the product type's field with key `kind`, if
  any, whose option `service` marks a service); `null` answers `NOT_FOUND` with reason
  `inventory_not_installed`. `fields(types)`: each column's field id, through `fieldOfColumn`.
- `warehouses.ts`: `listWarehouses(db)`, `warehouseSettings(tx | db, orgUnitIds)`,
  `saveWarehouse(ctx, input)` (one `commitChange`, action `inventory.warehouse.save`, object
  `{ kind: 'warehouse', id: orgUnitId }`, event `inventory.warehouse.saved { orgUnitId }`).
- `plan-input.ts`: `toPlanLines(types, lines, move, rate)`: converts line values into `@erp/stock`
  inputs; a receipt line's value is `valueOf(qty, unit_cost.amount)` in the move currency, then
  `convertAmount(…, currency, base, rate)` (`@erp/money`) when the currency differs.
- `preview.ts`: `previewMove(ctx, id)`: everything through `ctx.store` (the caller's view):
  balances the caller cannot read count as unknown (`onHand` and `after` null, no stock check for
  that line); `value` and `totalValue` are null when the caller cannot see the line's `value`
  field.
- `post.ts`: `postStockMove`, `postMoveInChange`, `createStockMove` (section 10), 4.5.
- `reverse.ts`: `reverseStockMove`, D14.
- `reorder.ts`: `minimumsFor(c, pairs)` (system read of live rules, highest minimum per pair);
  `syncReorder(c, pair)`; job `inventory.reorder.sync` (queue `interactive`,
  `onEvent('record.*')`, feature `inventory.core`): returns at once unless the event's type is the
  reorder type; reads the rule (and, after an update, its previous version from T03's history) and
  in one `commitChange` (action `inventory.reorder.sync`, request id
  `inventory.reorder.sync:<delivery id>`) locks each pair's balance when it exists (it does not
  create one) and writes `min_quantity` and `below_minimum` when they changed.
- `count.ts`: `fillCount(ctx, id)`: the move is a readable `count` draft the caller may update;
  through `ctx.store` it lists the balances of the move's warehouse with `on_hand` not zero (at
  most 1,000) and creates, in one change, a line for each product not already on the move
  (`counted_quantity` empty, `position` after the last). Refusals: `not_draft`, `not_count`,
  `FORBIDDEN` without create on the line type.

### 4.5 T16C: posting, step by step

`postStockMove(ctx, { id, expectedVersion, commandId, exchangeRate? })`:

1. `inventoryTypes`; `ctx.store.get(move, id)` (else `NOT_FOUND`); for a person,
   `ctx.store.allows(move, 'post', id)` (else `FORBIDDEN`).
2. Before the transaction: the settings of `warehouse` and `to_warehouse` (no row or archived unit:
   `not_warehouse` at that field's path); the entity (`getEntity`; archived: `archived_entity`);
   when the move's currency is set and differs from the base currency, the rate from
   `rateSourceFor(tenantId).rateOn({ from: currency, to: base, day: move_date })` unless
   `exchangeRate` is given (none: `no_rate`).
3. One `commitChange`, action `inventory.move.post`, object `{ kind: 'record', id }`:
   `claimCommand`; then `postMoveInChange`:
   1. `lockDocument` (not `draft`: `not_draft`; version: `CONFLICT`); `readChildren` of lines
      (none: `no_lines`).
   2. Checks: `move_date` set (`move_date_required`); transfer: `to_warehouse` set
      (`to_warehouse_required`), different (`same_warehouse`), same entity (`entity_mismatch`);
      every line's product readable through `ctx.store` (`unknown_product`) and not a service
      (`not_stock_item`); receipt lines `unit_cost` in the move's currency, empty move currency
      meaning base (`currency_mix`); adjustment and count costs in the base currency
      (`currency_mix`).
   3. `assertPeriodOpen(tx, entity, 'inventory', move_date, 'move_date')`;
      `lockEntityCurrency(tx, entity)`.
   4. The pairs (warehouse, product) of every line (a transfer: both warehouses), sorted by
      warehouse id then product id; `lockSystemRowByKey` on the balance type for each, `init`:
      entity, `on_hand` 0, `value` 0 in the base currency, `below_minimum` false.
   5. Products' `standard_cost` by system read where a fallback may be needed; `planMove` (or, for
      a reversal, `planReversal`). Plan issues become `VALIDATION` with path
      `lines.<line id>.<field key>`; `insufficient_stock` carries `available` only when the caller
      may read that balance's `on_hand` (D15).
   6. Writes, in this order: the header's `legal_entity_id` (`writeSystemColumns`);
      `takePostingNumber` with the row as written; the entries (`insertSystemRows` on the entry
      type: move, line, entity, warehouse, product, `entry_date` = `move_date`, kind, type, reason,
      quantities and values, `source_*` of the move); each touched balance (`writeSystemColumns`:
      `on_hand`, `value`, `average_cost` = `roundDiv(rate, 10^12)` or null when the quantity is not
      positive, `cost_rate`, `min_quantity` and `below_minimum` from `minimumsFor`,
      `last_entry_at`); the lines (`unit` from the product, `expected_quantity`,
      `quantity_delta`, `value`); the header (`status` `posted`, `number`, `posted_at`,
      `posted_by`, `exchange_rate`, `total_value`, `reason` when empty: receipt `purchase`, issue
      `sale`, adjustment `correction`, count `count`).
   7. Events: `inventory.move.posted { typeId, id, kind, legalEntityId, reversesId }`;
      `record.updated` for the header and every balance written (`record.created` for balances
      made in 4).
   `completeCommand`.
4. Returns `ctx.store.get(move, id)`.

`reverseStockMove(ctx, { id, commandId, date? })`: the move readable (else `NOT_FOUND`), `post`
allowed (else `FORBIDDEN`), posted (`not_posted`), not a reversal (`is_reversal`), not reversed
(`already_reversed`); `date` (default today in the entity's time zone) in an open period
(`period_locked`); the caller may create moves and lines (else `FORBIDDEN`). One
change: `claimCommand`; `lockDocument` of the original; a new move through `ctx.store` (kind,
warehouses, currency, reference "<number>", reason) with `reverses` and `source_*` set by a system
write; its lines copied; the original's entries read by system read (`move_id`); then
`postMoveInChange` with `planReversal`; the original's `status` to `reversed` (an operational
column); `completeCommand`.

### 4.6 T16C: template content (`templates/crm/objects/`, ids made once with `newId()` and kept)

- `stock_move.json`, `stock_move_line.json`, `stock_entry.json`, `stock_balance.json`,
  `stock_reorder.json`: types `stock_move` (`storage: 'table'`, label `number`), `stock_move_line`,
  `stock_entry`, `stock_balance`, `stock_reorder` on their tables, every declared column mapped.
  `number` has `autoNumber: { pattern: 'STK-{FY}-{seq:6}', perFieldId: <legal_entity>,
  dateFieldId: <move_date>, at: 'post' }`. Fields `unit_cost`, `value`, `total_value`,
  `average_cost`, `cost_rate`, `value_after` carry the tag `financial` (part 12, 2.12).
- `product.json` (T15I's): one field `standard_cost` (money, tag `financial`).
- `inventory_pages.json`: pages "Stock moves" (list: number, kind, warehouse, move date, status,
  total value; filters by kind, status, warehouse), "Stock move" (header form, `inventory.lines`,
  `inventory.summary`), "Stock levels" (list of balances: product, warehouse, on hand, average
  cost, value, below minimum; grouped by warehouse; a total of value), "Stock ledger" (list of
  entries: date, product, warehouse, kind, quantity, value, quantity after; filters by product,
  warehouse, date range), "Reorder rules" (list and drawer); navigation section "Inventory"; every
  page `feature: 'inventory.core'`. `invoicing_pages.json` (T15I's): the Product page gains one
  list node of balances filtered by the product (`feature: 'inventory.core'`).
- `roles.json`: `admin` everything on the five types and `actions: { post }` on `stock_move`; a
  new role `warehouse` (`grants: {}`): read products; read, create, update and delete
  `stock_move` and its lines where `warehouse in [user.orgUnitsBelow]` (update and delete also
  `status = 'draft'`), `post` with the same condition; read `stock_balance`, `stock_entry` and
  `stock_reorder` where `warehouse in [user.orgUnitsBelow]`, create and update reorder rules there;
  every `financial` field hidden. `finance` (T15I's): read all five types, `post`. `sales`: read
  balances, `financial` fields hidden. `viewer`: read.

### 4.7 T16C: client

`BlockHooks` (`packages/blocks/src/hooks.ts`) gains the optional member `inventory` (`preview`,
`post`, `reverse`, `fillCount`), filled by the runtime's provider through the procedures above.
Blocks (feature `inventory.core`, lazily loaded, registered in `packages/blocks/src/standard.ts`):

> **Overruled on 25 December 2026** (order 935 of the board, `docs/REQUIREMENTS.md` section 4.2): the blocks named for this module below, their "settings: none" and the new member of `BlockHooks` are not built. `docs/design/part-60.md`, section 11, says what is built instead: the general blocks `lines`, `summary` and `list` on the views and operations this module registers.

- `inventory.lines` (settings: none; the page's record is the move): an editable table of lines
  through the record hooks (add, change, reorder by `position`, remove), a product picker, the
  quantity column that fits the kind (quantity, signed quantity, counted quantity), `unit_cost` for
  receipts and adjustments, the on-hand quantity at the warehouse read from balances through the
  record hooks; "Fill from stock" for a count; read-only once posted.
- `inventory.summary`: kind, warehouses, the preview's line effects and issues, total value when
  visible; "Post" (a confirmation naming the number series and the period) and "Reverse", shown
  with the action.

Page `apps/client/src/views/settings/inventory.tsx` at `/settings/inventory`: the org units of kind
`warehouse`, each with its entity, "Allow negative stock" and address; "New warehouse" creates the
unit with T12B's `org.unitSave` (kind `warehouse`) and then calls `inventory.warehouses.set`. A
menu line in the settings section. Catalog namespace `inventory`.

### 4.8 T16I: invoices take goods out of stock

- `packages/server/src/inventory/settings.ts`: get and set per entity; `default_warehouse_id` must be
  a set-up warehouse of the same entity (`not_warehouse`, `entity_mismatch`).
- `packages/server/src/inventory/invoice-issue.ts`: job `inventory.invoice.issue` (queue
  `interactive`, `onEvent('invoicing.document.posted')`, feature `inventory.invoicing`): returns at
  once unless `kind` is `invoice` and the entity's `issue_on_invoice` is not `off`; reads the invoice
  and its lines with the system store; lines with a `product`, `supply` = `goods`, a product that
  is not a service and a positive quantity; none: returns. Warehouse: the invoice's `warehouse`
  field, else `default_warehouse_id`, else an audit row `inventory.invoice.issue_skipped` with
  reason `no_warehouse` and nothing else. Then `createStockMove` (system store, command id
  `inventory.invoice.issue:<invoice id>`, kind `issue`, reason `sale`, `move_date` = the invoice's
  `issue_date`, `reference` = the invoice number, source the invoice, each line `source_line_id`);
  with `post`, `postStockMove` with command id `inventory.invoice.post:<invoice id>`; a refusal
  leaves the draft and writes the audit row `inventory.invoice.issue_failed` with the issues. A
  second delivery of the event changes nothing (command ids and the unique source index).
- Template: `invoice.json` gains the field `warehouse` (orgUnit, no column: stored in `extra`).
- Procedures `inventory.settings.get` (member, read, `{ legalEntityId }`) and
  `inventory.settings.set` (admin, change, `{ legalEntityId, expectedVersion?, patch: {
  issueOnInvoice?, defaultWarehouseId? } }`), feature `inventory.invoicing` ("Posted invoices take
  their goods lines out of stock"). `set` writes one change (action `inventory.settings.set`,
  event `inventory.settings.changed { legalEntityId }`). The settings page gains a section per
  entity.

### 4.9 T16W: workflows

- Step type `inventory.post`, as T15W's `invoicing.post` (`docs/design/part-15.md` 4.8): the
  definition `packages/workflow/src/steps/inventory-post.ts` (a line in its index; schema `{ type:
  'inventory.post'; target: { kind: 'trigger' } | { kind: 'var'; name: string } }`; feature
  `inventory.workflows`, "Workflows can post stock moves"); the runner
  `packages/server/src/workflows/steps/inventory-post.ts` calls `postStockMove` with
  `ctx.principal`'s store, `person: true` and `commandId: ctx.stepRun.command_id`; outcomes:
  posted, or failed with `not_found`, `forbidden` or the validation code; the form
  `packages/builder/src/workflows/steps/inventory-post.tsx`. If T15W is merged first, the three
  files follow its layout.
- `templates/crm/objects/inventory_workflows.json`: "Low stock alert": trigger `{ kind: 'record',
  typeId: <stock_balance>, on: ['updated'], fields: [<below_minimum>], when: { formula:
  'below_minimum = TRUE' } }` (written in the formula syntax T07B merged), `runAs: { kind: 'role',
  roleId: <admin> }`, one `notify` step to the roles `warehouse` and `admin` with the record.

### 4.10 T16L: stock moves in the general ledger

- `packages/ledger/src/rules/stock.ts` (in part 18's package, exported from its index):

  ```ts
  interface StockPostingInput {
    entries: { kind: MoveKind; reason: string | null; entryType: 'move' | 'revaluation'; value: number }[]; // base minor units, signed
  }
  function stockEntry(input: StockPostingInput, map: AccountMap): RuleResult;
  ```

  Counter role per entry: `entryType = 'revaluation'`: `stock_adjustment`; `receipt` with reason
  `purchase` or empty: `grni`; `receipt` with reason `return`: `cogs`; `issue` with reason `sale`
  or empty: `cogs`; `issue` with reason `return` (goods sent back to a supplier): `grni`;
  `transfer`: `inventory` (nets to zero); every other kind and reason: `stock_adjustment`. For each
  entry: `inventory` += value, counter −= value. Then one line per role whose sum is not zero:
  debit when positive, credit when negative (`mergeLines`). No line left: `{ ok: true, lines: []
  }`, which the source turns into `skip`. An unmapped role: `account_missing` with the role.
- `packages/server/src/ledger/sources/stock.ts` with `defineLedgerSource({ key: 'stock', topics:
  ['inventory.move.posted'], idOf: (p) => p.id, load, build })` and its line in
  `packages/server/src/ledger/sources/index.ts`: `load` reads the move and its entries with system
  reads (`readSystemRows` on the move type by id, on the entry type by `move_id`); returns `null`
  without inventory types or when the move is not posted; `legalEntityId` and `date` (the move's
  `move_date`) from the move, `documentId` null. `build`: `stockEntry`; entry kind `stock`; source
  reference the move's number; description from the catalog (`inventory:ledger.description`,
  "Stock {kind} {number}"); empty lines: `{ skip: 'no_value' }`. The entry kind `stock` is added to
  the `kind` choice of `ledger_entry.json`, as part 18 asks.
- If the merged `LedgerSource` has a member that lists recent sources for the hourly sweep and
  `ledger.reconcile`, the stock source implements it: posted moves by `posted_at`, at most the
  limit it is given.

### 4.11 Staff-only code

None. Staff switch the keys and apply the upgrade with the tools that exist.

## 5. Isolation, sign-in and permissions

Sign-in does not change. No grant key changes. New: seven tenant tables (five typed; one of them,
`inventory_settings`, in T16I); system writes and reads of record tables from server code (`lockSystemRowByKey`,
`readSystemRows`, the history exception); a named action `post` on a new type; two jobs on events; a ledger source (T16L) that part
18's job runs.

**K1 cases** (inputs in `packages/server/test/isolation-inputs/inventory.ts`, cases in
`packages/server/test/isolation/part-16.test.ts`; A attacks, B is the victim):

| # | Track | Case |
| ---: | --- | --- |
| 1 | T16C | Row factories for `inventory_warehouses` and the five typed tables (the table-driven suite proves A cannot read, insert, update or delete B's rows) |
| 2 | T16C | `inventory.warehouses.set` in A with B's org unit or B's entity: `not_warehouse` or `unknown_entity`; B unchanged; `warehouses.list` in A lists none of B's units |
| 3 | T16C | `inventory.moves.preview`, `post`, `reverse`, `fillCount` in A with B's ids: `NOT_FOUND`, the same answer as for a random id; B unchanged |
| 4 | T16C | A draft in A whose line names B's product, or whose warehouse is B's unit: posting refused `unknown_product` or `not_warehouse` |
| 5 | T16C | Raw rows in B with the same `warehouse_id` and `product_id` as A's (possible, the key starts with `tenant_id`): A's posting creates its own balance, B's balance and entries unchanged; `lockSystemRowByKey` and `readSystemRows` in A with B's ids find nothing |
| 6 | T16C | As the client role in A: a line naming B's move refused `DOCUMENT_PARENT`; an `UPDATE` or `DELETE` of any entry refused by the grant, also on A's own rows |
| 7 | T16C | Job `inventory.reorder.sync` run with A's event naming B's rule id: nothing of B read or written (`tenant job inventory.reorder.sync`) |
| 8 | T16C | Counters: A and B with the same pattern; postings in A do not advance B's series |
| 9 | T16I | Job `inventory.invoice.issue` with A's event naming B's invoice: nothing read or written (`tenant job inventory.invoice.issue`); `inventory.settings.*` in A with B's entity: `NOT_FOUND` |
| 10 | T16W | The step `inventory.post` in A whose target is B's move: the step fails `not_found`; B unchanged |
| 11 | T16L | The source `stock` run by `ledger.autopost` with A's event naming B's move id: `load` returns null, no entry and no posting row in A or B |

**K2 cases** (`packages/permissions/test/matrix/part-16.test.ts`):

1. (T16C) `warehouses.set` without `customize`: `FORBIDDEN`; every procedure with `inventory.core`
   off: `NOT_FOUND`.
2. (T16C) `records.create`, `update`, `remove` on `stock_entry` and `stock_balance`: `FORBIDDEN`;
   `records.update` of a posted move or its line: `VALIDATION` `document_posted`; values for system
   fields of a move are dropped; the same with the system policy.
3. (T16C) `post` and `reverse` without the action `post`: `FORBIDDEN`; with it but without read:
   `NOT_FOUND`; the `warehouse` role posting a move of a warehouse outside `user.orgUnitsBelow`:
   `FORBIDDEN`; inside: posted.
4. (T16C) The `warehouse` role lists only balances and entries of its units; every `financial`
   field is absent from its rows; `preview` gives `value` null; `insufficient_stock` carries no
   `available` for a balance it cannot read; posting succeeds and its returned row has no
   `financial` field.
5. (T16C) A tenant draft that adds a type on `rt_stock_entry` or tombstones the template's
   `quantity` field of `stock_entry`: `invalid_storage` or `invalid_column`, publish refused.
6. (T16C) `fillCount` by a role without create on lines: `FORBIDDEN`; it adds no line for a
   balance the caller cannot read.
7. (T16I) `inventory.settings.set` without `customize`: `FORBIDDEN`.
8. (T16W) A workflow running as a role without `post`: the step fails `forbidden`.

**What the independent reviewer must examine** (an agent that did not see the work; Fable at
`high`, `docs/REQUIREMENTS.md` section 12):

1. (T16C) `1600` to `1603`: grants (entries unchangeable, no deletes), triggers and their column
   arguments against the registry, `tenant_fn.protect` on each table.
2. (T16C) `history: false`, `keys`, `lockSystemRowByKey`, `readSystemRows`: writes and reads only
   inside the given tenant transaction, the key must be a declared unique key, the insert race,
   index entries and events kept; no other table loses history.
3. (T16C) `post.ts`, `reverse.ts`: the action check against the stored move, products through the
   caller's store, locks in one order, every write a system write inside one change, refusals that
   reveal no quantity the caller cannot read; `reorder.ts` and its job's type filter; the
   permissions.md §6.1 additions.
4. (T16I) `invoice-issue.ts`: the job reads only its event's invoice in its own tenant, acts once.
5. (T16W) the runner uses only the run's principal store.
6. (T16L) `sources/stock.ts`: system reads only of its event's move in its own tenant; the rule's
   mapping against 4.10.
7. Every changed frozen clause of section 6 against the code.

## 6. Frozen contract clauses changed

Each change is made by the step that needs it, which runs `pnpm contract:record` and appends its
`- CONTRACT` line to `docs/DECISIONS.md`; its review report names the file;
`node tools/checks/frozen.mjs --reviewed` passes at the track's end.

| Track | File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- | --- |
| T16C | `docs/contracts/records.md` | §1.5 (as T15D left it) | "The registry also says whether a table keeps history (`history`, default true) and which column lists are unique among live rows (`keys`)." | D10, D11 |
| T16C | | §6.13 (T03's history clause) | "… except a type whose table is registered `history: false`: its writes add no `record_versions` row and `history` returns no entry." | D11 |
| T16C | `docs/contracts/tenancy.md` | §1.4 | `rt_stock_entry`: `SELECT, INSERT` only; `rt_stock_balance`, `inventory_warehouses`: `SELECT, INSERT, UPDATE`; `rt_stock_move`, `rt_stock_move_line`: no `DELETE`. | D12 |
| T16C | `docs/contracts/permissions.md` | §6.1, §6.2 | Three more importers of `@erp/records/system`: `packages/server/src/inventory/post.ts`, `reverse.ts`, `reorder.ts`; `system-importers.allow.json` with them. | D10, D15, D16 |
| T16I | `docs/contracts/permissions.md` | §6.1, §6.2 | One more importer: `packages/server/src/inventory/invoice-issue.ts`. | D18 |
| T16I | `docs/contracts/tenancy.md` | §1.4 | `inventory_settings`: no `DELETE`. | 3.2 |
| T16L | `docs/contracts/permissions.md` | §6.1, §6.2 | One more importer: `packages/server/src/ledger/sources/stock.ts`. | D21 |

If T03 numbered its history clause differently, the step uses that number. No frozen test is
expected to change: the sample schema and `rt_sample` keep their registry entry unchanged.

## 7. What people using the app notice

At each release: nothing. The migrations add empty tables; no key is on; no template object
arrives before staff apply the upgrade; the registry members have defaults.

With `inventory.core` on and the upgrade applied: an "Inventory" section with Stock moves, Stock
levels, Stock ledger and Reorder rules; a stock list on each product; Settings gains Inventory.
A posted move cannot be edited or deleted; the screen offers a reversal. Numbers appear only at
posting. Posting into a locked month, or below zero in a warehouse that does not allow it, is
refused with the month or the line named. With T16I and the setting on, a posted invoice makes an
issue a few seconds later. With T16W, the alert arrives in the inbox when a product falls below
its minimum. With T16L and the ledger's automatic posting on, each posted move appears as a
journal entry a few seconds later, or on "Unposted documents" with the reason.

Kept small by: no stored data changed; no interruption; blocks and the settings page lazily
loaded (K6); the reorder job returns at once for other types; posting locks only the balances it
touches, one transaction per move.

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

No outside service and no vendor detail written from memory: no stand-in.

Lines (each marked with its track, written by that track's documents step):

- T16C, section 1 (owner decisions): "Decide which plans get `inventory.core` (and
  `inventory.invoicing`, `inventory.workflows`), then apply the CRM upgrade that carries
  inventory."
- T16C, section 1: "Have an accountant confirm that moving average cost per warehouse, and the
  revaluation entry when a warehouse empties after negative stock, suit the tenants you sell to
  (IAS 2 and K3 allow the weighted average formula)."
- T16L, section 1: "Have the same accountant confirm the stock accounts: receipts against goods
  received not invoiced, sales issues to cost of goods sold, other changes to stock adjustments
  (`packages/ledger/src/rules/stock.ts`)."

## 9. Tests and measurements

| Track | Suite | Proves |
| --- | --- | --- |
| T16V | `packages/stock/test/` | quantities (parse, format, bounds, numbers round-trip); every rule of 4.1 on at least 80 fixed cases; 5,000 generated move sequences against a slow reference with exact fractions (KV1): equal states, `Σ entries = V_end − V_start`, quantity 0 implies value 0, a full issue leaves no value |
| T16C | `packages/records/test/documents/stock-keys.test.ts` | `lockSystemRowByKey` (create, lock, a race of two inserts, undeclared key refused), `readSystemRows`, `history: false` |
| T16C | `packages/db/test/documents/stock-guards.test.ts` | as the client role, a posted move and its lines refuse every change; entries refuse update and delete |
| T16C | `packages/server/test/inventory/` | warehouses; preview; posting of each kind (every refusal; foreign-currency receipt; negative stock allowed and refused; counts; the zero rule); reversal; reorder job; fill count; `post-latency.test.ts` (KS1); `consistency.test.ts` (KS2: after every test, each balance equals the sum of its entries); `concurrency.test.ts` (KS3); upgrade test |
| T16C | `packages/blocks/test/inventory/`, `e2e/inventory.spec.ts` | the blocks; a warehouse set up, a receipt, a transfer, an issue refused below zero, a count, a reversal; the pages in the accessibility scans |
| T16C | `tools/perf/stock-ledger.ts` (`pnpm perf:stock`) | KS4 |
| T16I | `packages/server/test/inventory/invoice-issue.test.ts`, `e2e/inventory-invoice.spec.ts` | each setting, skipped lines, no warehouse, a refused post, a repeated event |
| T16W | `packages/server/test/workflows/inventory-post.test.ts` | the step; the template workflow fires once when a balance falls below its minimum |
| T16L | `packages/ledger/test/rules/stock.test.ts`, `packages/server/test/ledger/sources/stock.test.ts` | every kind and reason; a reversal books the opposite; a transfer is skipped; an unmapped role fails the posting row; a repeated event books once; KL1 |
| all | `isolation/part-16.test.ts`, `matrix/part-16.test.ts` | section 5 |

KPIs of the part: K1 0 leaks, every new table, procedure, job and ledger source covered (T16C,
T16I, T16W, T16L). K2
100 % (same tracks). K3 not worse than `main` (T16C changes the store's system writes only). K4 0
failed requests (T16C, T16I add migrations). K5 unchanged. K6 not worse. Part KPIs:

- **KV1** valuation arithmetic: 100 % of fixed and generated cases (T16V).
- **KS1** posting a move of 50 lines: p95 at most 800 ms on the build machine over 100 runs (T16C).
- **KS2** ledger consistency: every balance equals the sum of its entries (quantity and value)
  after every server test of the track: 0 differences (T16C).
- **KS3** concurrency: 200 parallel postings on one product in two warehouses (receipts, issues,
  transfers), 20 of them refused: final balances equal a sequential replay of the accepted ones
  and the sum of entries; no deadlock error (T16C).
- **KS4** stock card speed: the ledger list of one product in one warehouse, newest first, page 1
  and page 21, at 1,000,000 entries in one tenant: p95 at most 300 ms (the K3 bound) (T16C).
- **KI3** issue once: a repeated `invoicing.document.posted` (100 deliveries per invoice) gives
  exactly one issue per invoice, posted once (T16I).
- **KL1** stock and ledger agree: after a mixed sequence of moves (every kind, a reversal, a
  revaluation), the movement of the `inventory` account per entity equals Σ `value` of the
  entries, to the minor unit (T16L).
- **KW1** alert once: a balance falling below its minimum, then three more postings below it, gives
  one workflow run and one notification per recipient (T16W).

Each spec names its acceptance commands; the common form is
`pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`
with the suites that apply to the track.

## 10. Interfaces other parts rely on

Stable from the merge of the named track.

**For part 17 (purchasing; receipts update stock), from T16C.**

- Types by table: `rt_stock_move` (key `stock_move`), `rt_stock_move_line` (`stock_move_line`),
  `rt_stock_entry` (`stock_entry`), `rt_stock_balance` (`stock_balance`), `rt_stock_reorder`
  (`stock_reorder`); `inventoryTypes(schema)` from `packages/server/src/inventory/context.ts`.
- Creating and posting a receipt:

  ```ts
  // packages/server/src/inventory/post.ts
  export interface InventoryCtx { db: TenantDb; store: RecordStore; schema: SchemaView; actor: Actor;
    requestId: string; person: boolean }        // person: false for jobs and system callers (no action check)
  export interface NewMoveLine { productId: string; quantity?: string; countedQuantity?: string;
    unitCost?: { amount: number; currency: string }; sourceLineId?: string; note?: string }
  export interface NewMove { kind: MoveKind; warehouseId: string; toWarehouseId?: string; moveDate: string;
    currency?: string; reason?: string; reference?: string; source?: { typeId: string; id: string };
    lines: NewMoveLine[] }                      // at most 1,000 lines
  export function createStockMove(ctx: InventoryCtx, input: NewMove & { commandId: string }): Promise<{ id: string }>;
  export function postStockMove(ctx: InventoryCtx, input: { id: string; expectedVersion: number;
    commandId: string; exchangeRate?: string }): Promise<RecordRow>;
  export function reverseStockMove(ctx: InventoryCtx, input: { id: string; commandId: string; date?: string }): Promise<{ id: string }>;
  // Inside a change the caller opened (its own claimCommand), for a purchase receipt posted atomically with stock:
  export function createMoveInChange(c: StockChangeCtx, input: NewMove): Promise<{ id: string }>;
  export function postMoveInChange(c: StockChangeCtx, input: { id: string; exchangeRate?: string }):
    Promise<{ row: RecordRow; events: OutboxEvent[] }>;   // `exchangeRate` required when the currency is not the base
  ```

  `StockChangeCtx` is `InventoryCtx` plus the change's transaction as T15D's `SystemCtx` holds
  it. A receipt from a purchase receipt sets `source` to that document and each line's
  `sourceLineId`; the unique source index allows one live receipt per source document (a
  reversal is not counted). The value booked is `valueOf(quantity, unitCost)` in the move
  currency converted at the rate given: part 17 passes its own document's rate so stock and the
  purchase agree to the minor unit.
- Reading stock: balances and entries through any record store (role rules apply); a balance is
  identified by `(warehouse_id, product_id)`; `on_hand`, `value`, `average_cost`, `cost_rate`,
  `min_quantity`, `below_minimum`. Reorder rules: `rt_stock_reorder` with `min_quantity` and
  `reorder_quantity`; `minimumsFor(c, pairs)` from `reorder.ts`. Part 17's "suggest a purchase
  order" reads balances where `below_minimum` and the rules' `reorder_quantity`.
- Warehouses: `listWarehouses(db)`, `warehouseSettings(db, orgUnitIds)` from `warehouses.ts`;
  every warehouse belongs to one legal entity; a purchase order's warehouse must be a set-up
  warehouse of the order's entity.
- Units: one unit per product (`product.unit`, T15I's codes); a receipt line counts in it.
  Conversions, if part 17 needs them, are its own (a factor on its line, converted before
  `NewMoveLine.quantity`).
- Reasons: `purchase` for receipts from purchases, `return` for goods sent back to a supplier as an
  `issue`.
- Feature keys: part 17 keeps its own (`purchasing.*`) and checks `inventory.core` before it
  creates a move.

**For part 18 (accounting; stock valuation postings), from T16C and T16L.**

- Event `inventory.move.posted { typeId, id, kind, legalEntityId, reversesId }` after the commit,
  for every posted move, reversals included.
- The entries of a move (`rt_stock_entry`, read by `move_id`, system read): `legal_entity_id`,
  `warehouse_id`, `product_id`, `entry_date` (the move's date, the date to post at), `kind`,
  `entry_type` (`move`, `revaluation`), `reason`, `quantity`, `value` (signed, positive increases
  stock value, base currency of the entity, minor units), `source_type_id`, `source_id`. Σ `value`
  of a move = its header's `total_value`. A reversal's entries are the original's with both signs
  turned.
- T16L adds, as part 18's section 10 asks, `packages/ledger/src/rules/stock.ts` (`stockEntry`, the
  role mapping of 4.10: `inventory` against `grni`, `cogs` or `stock_adjustment`) and the source
  `stock` (`packages/server/src/ledger/sources/stock.ts`, topic `inventory.move.posted`, entry kind
  `stock`, date `move_date`, `documentId` null). It uses the roles part 18 already lists
  (`inventory`, `cogs`, `stock_adjustment`, and part 17's `grni`) and adds none. Part 17's purchase
  invoice clears `grni` against payables; an issue made by T16I carries the invoice in `source_*`
  for any later matching of cost of goods sold to revenue.
- Value of stock at a date: Σ `value` of entries with `entry_date <= date` per entity (and per
  warehouse or product); the balances' `value` is today's figure and equals Σ of all entries.
- Period area `inventory` in `tenant.period_locks`; part 18 may lock `all` at year end. A move is
  never posted into a locked inventory period, so a ledger figure for a locked period stays.
- Products: `product.standard_cost` is a fallback cost, not an accounting standard cost.

**Names.** Feature keys, procedures, events, jobs and audit actions start with `inventory.`;
catalog namespace `inventory`; block types `inventory.lines`, `inventory.summary`; step type
`inventory.post`; record types `stock_*`; package `@erp/stock`; role `warehouse`.

**Assumed about parts not merged.**

- T15D: the registry and its helpers, `document_guard`, `document_line_guard`, `lockDocument`,
  `readChildren`, `writeSystemColumns`, `insertSystemRows`, `takePostingNumber`,
  `assertPeriodOpen`, `autoNumber.at`, the error mapping, as `docs/design/part-15.md` 4.4 and 10.
- T15I: `product.json` with `kind` (`goods`, `service`) and `unit`; the event
  `invoicing.document.posted { typeId, id, kind, legalEntityId }`; invoice lines `product_id`,
  `supply`, `quantity`; `invoicing_pages.json` with a Product page; roles `finance`, `sales`.
- T12B, T12C, T12D: `tenant.org_units` with `kind` and `code`, `org.unitsList`, `org.unitSave`,
  the `orgUnit` field type and `checkOrgUnitValues`, `user.orgUnitsBelow`, tags and tag rules,
  `TypeRule.actions`, `store.allows`.
- Part 14: `getEntity`, `lockEntityCurrency`, `rateSourceFor`, `convertAmount`, `{FY}` with
  `perFieldId`, the entity's time zone.
- T03: `claimCommand`, `completeCommand`, the history writer and `store.history` (previous
  versions of a reorder rule), `commandIdOf`.
- T02A: `defineJob`, `onEvent` with a topic, `runJobsUntilIdle`, a K1 case per job. T08B, T08E:
  `defineStepType`, `defineStepRunner`, `StepContext.principal`, `stepRun.command_id`, the template
  workflow format, the `fields` filter of record triggers read from history.
- T01B, T02B: flagging `warehouse`, `product` and `entry_date` of `stock_entry` and `warehouse`,
  `product` of `stock_balance` as `indexed` lets the planner and the large-type guard serve the
  stock lists; the typed tables carry their own SQL indexes as well. KS4 judges the result.
- T18P, T18L, T18A (`docs/design/part-18.md` 4.1, 4.3, 10): `AccountMap`, `RuleResult`,
  `mergeLines`, the roles `inventory`, `cogs`, `stock_adjustment`, `grni` in `ACCOUNT_ROLES`;
  `defineLedgerSource`, `LedgerSource` (`key`, `topics`, `idOf`, `load`, `build`), the job
  `ledger.autopost` with its posting rows, `ledger_entry.json`'s `kind` choice. Used by T16L only.
- T11F (if merged): T16C adds those of the five typed tables to `RETAINED_ON_DELETION`
  that are no document table or line table of one: these the registry keeps without an entry
  (T15D, step S5a; `docs/HOWTO.md`, "Add a document table", point 6). T12I (if merged):
  the template marks `stock_move` and `stock_entry` `retainOnErasure: true`. Each is rule 10 of
  `autobuild/CHAIN.md`, not a need.

If an assumption does not hold when a step starts, the step uses the merged name and keeps the
behaviour described here; if the behaviour is missing, it stops and reports.

## 11. Corrections

- `autobuild/tracks.json`: replace T16 (19 steps, needs T15I and T12C) by five tracks:
  - `T16V`, part 16, "Stock valuation library", groups "M3: package @erp/stock", `needs: []`,
    8 steps.
  - `T16C`, part 16, "Stock in warehouses", groups "M3: warehouses, stock moves, ledger,
    balances, reorder levels, counts, blocks", `needs: ["T15I", "T16V"]`, 25 steps.
  - `T16I`, part 16, "Invoices take goods out of stock", groups "M3", `needs: ["T16C"]`, 10 steps.
  - `T16W`, part 16, "Stock in workflows", groups "M3, F5", `needs: ["T16C", "T08E"]`, 6 steps.
  - `T16L`, part 16, "Stock moves in the general ledger", groups "M3, M5", `needs: ["T16C",
    "T18A"]`, 6 steps.
  55 steps in place of 19. Branches `claude/final-build-t16v`, `-t16c`, `-t16i`, `-t16w`, `-t16l`.
  T16V starts today. T12C is dropped from the needs: T15I implies it (T15I → T12D → T12C).
- `T17`: `needs` "T16" becomes "T16C" (receipts, balances, reorder rules). No track of part 18 needs
  part 16: the stock postings are T16L's, which needs T18A (part 18's correction "a part that posts
  its documents to the ledger needs T18A" holds for T16L only; T16C does not post to the ledger).
- `docs/plan/BUILD_ORDER.md`, part 16: "Needs first" is L2 and M2's product type (T15D through
  T15I), F10 (T12B to T12D, through T15I), L1 (through T15I), and F5 only for workflows (T16W).
  Size about 9 thousand lines of code and 8 thousand of tests, 55 steps (table: 19), because the
  part holds a pure arithmetic package, five typed tables with posting, reversal and concurrency
  proofs, template content with two blocks, its ledger source, and five track closings. "Needs
  first" gains M5 (T18A) for T16L only.
- `docs/plan/ROADMAP.md`, M3: "Needs first L2, F5, F10" holds for the part; the core needs no F5.
- `docs/design/part-14.md` section 10 ("Warehouses … are such tables keyed `(tenant_id,
  legal_entity_id, …)`"): a warehouse is an org unit with a settings row keyed by the unit that
  carries the entity (D3).
- `docs/design/part-12.md` section 10 and part 14 ("a `{branch}` number token … left to part 16"):
  not built here (D17); a small numbering track when a customer needs per-branch series.
- `docs/plan/DATA_MODEL.md` section 10 ("stock movements" among large tables): the large table is
  `tenant.rt_stock_entry`, kept without history rows (D11); `rt_stock_move` grows with documents.
