# Design of part 55: rental and storage

Design of 23 December 2026. What the owner asked: `docs/REQUIREMENTS.md` section 24 (also 1, 4, 6, 7, 8, 12, 23). Source of the
features: `docs/research/dealership/inventory.md`, rows B 15.01 to 15.08 and 16.02 to 16.08. Home: chain C. Numbers: migrations 5500
to 5599, requirements `Q55.<n>`, measurements `KRS<n>`, tracks `TRNT<n>`. A track session reads `CLAUDE.md`, its own
`autobuild/specs/<track>/SPEC.md` and only the sections of this file its spec names.

## In plain language

- A company rents out a unit: who takes it, from when to when, at which price, with how much use included. What was signed stays as
  it was signed, whatever the company changes in its standard terms later.
- Anything that repeats (rent, a season of storage, a service contract) is billed by one engine: **one draft invoice per agreement and
  period; the database refuses a second one**. A person posts the drafts.
- At handover and return the state is recorded with photos, also by the customer's phone through a link for that rental only. The final
  bill is calculated from what was signed and recorded.
- A company keeps goods of its customers beside its own. Every set has an owner, measured pieces, a place, a label to scan and a history.
  A customer's goods can never be sold or valued as own stock.
- Two stored sets change places in one step that happens completely or not at all.
- The engine and the passing on of costs work for a company that has no units at all.

Words. A *unit* is one identifiable thing (part 48). An *agreement* is what a customer signed. A *billing agreement* is the engine's
own record of what is billed by period. A *period* is a stretch of days billed at once. A *charge* is one amount that waits for the next
draft. A *set* is what a customer brings in to store; it has one or more *pieces*. A *place* is where a set stands. A *port* is one file
of ours that holds every call to a neighbour, with a stand-in for tests. An *exclusive end*: every range here is `from` up to but not
including `to`, so a period of March is `2027-03-01` to `2027-04-01`; people are shown the last day.

## 1. What this delivers, and what stays out

| Track | Delivers | Needs | Steps | Numbers | Requirements |
| --- | --- | --- | ---: | --- | --- |
| TRNT2 | The billing engine, neutral, and the signed terms: periods, proration, one draft per period, changes, charges, stop for all | T15I | 14 | 5500 to 5514 | Q55.1 to Q55.29 |
| TRNT1 | Rental agreements: people, terms, price, booking, signing, start, extension, exchange of the unit, return; billed through TRNT2 | TSAL1, TSAL4, TRNT2 | 13 | 5515 to 5529 | Q55.30 to Q55.49 |
| TRNT6 | Costs of supplier bills passed on to a customer | TRNT2, T17I | 8 | 5530 to 5539 | Q55.50 to Q55.59 |
| TRNT3 | State at handover and return, the customer's link, damage, final bill, deposit | TRNT1, TPREP1, TPREP4, TFIN6 | 13 | 5540 to 5554 | Q55.60 to Q55.79 |
| TRNT4 | Stored goods, pieces, measurements, places, labels, scan, photos, counting | TIP6, T16C | 14 | 5555 to 5569 | Q55.80 to Q55.104 |
| TRNT5 | Storage agreements per season, exchange in one step, goods that fit a unit | TRNT2, TRNT4, TWRK1, TSAL2, TSAL4 | 13 | 5570 to 5584 | Q55.105 to Q55.124 |

5585 to 5599 stay free. **The engine is its own track** (TRNT2 without TRNT1 and T17I): it needs no unit, no agreement of part 52 and no
supplier bill, so it can be built as soon as invoices are in. Costs passed on became TRNT6 for the same reason.

Out: posting or sending invoices by itself (a person posts; T15W's workflow step can later); saved cards and direct debit; an online
rental shop or booking by the customer (part 56); planning of a whole fleet; telling a unit's position; splitting one supplier line over
several customers; rent that follows a price index by itself (a change of price is entered); selling goods a customer never fetches (law
differs per country); bins with quantities for products (TWRK4 uses our places); all screens (section 7).

### What exists and is used

| Need | Used | Where |
| --- | --- | --- |
| Records, rules, hidden fields, history, search | the record store | `packages/records` |
| Typed tables with columns only the system writes; several rows in one transaction | `insertSystemRows`, `writeSystemColumns`, `lockDocument`, `readChildren`, `documentStatus`, registry `typed-tables` | T15D (branch `final-build-t15d`, step T15DS08) |
| Draft invoice, credit note, tax, posting, payments | types `invoice`, `invoice_line`; `postInvoice`, `computeInvoice` | T15I (branch) |
| Jobs, schedules, slices | `defineJob`, `defineSchedule`, `{ again }` | `@erp/jobs` |
| Supplier bills | `purchase_invoice`, `purchase_invoice_line` | T17I (planned) |
| Codes and labels | `barcodeSvg`, blocks of `packages/print/src/blocks` | main |
| Counting products | move kind `count`, `inventory.moves.fillCount` | T16C (planned) |

New packages, pure as `packages/stock` (no I/O, no clock, no workspace import): `@erp/recurring` (periods, proration, bill of a period),
`@erp/rental` (rent, usage, delay, damage, statement), `@erp/storage` (measurements, fit, label data). Looked at and not taken: `rrule`
(BSD-3-Clause) skips a month that has no 31st, where a bill must fall on its last day; `date-fns` and `temporal-polyfill` (both MIT)
are sound, but four functions on whole days are enough, and a pure package here imports nothing.

## 2. Decisions

**D1. The engine's tables are module tables, not record types.** A billing agreement always belongs to a **source record** (a rental, a
storage agreement, or any record of the tenant, in the simplest case the customer's own record). Its rows are keyed by tenant, type and
record id, and an answer holds a row only after the caller's store found the source record (`getMany`), as `CLAUDE.md` asks for data beside
records. *Reason:* it needs a key per period, a pointer that only moves forward and row locks, and must work without part 48 and
a template. *Rejected:* record types: a role could be given the right to write periods.

**D2. One draft per agreement and period is held by the database.** `tenant.recurring_periods` has the key `(tenant_id, agreement_id,
period_from)`. The agreement row holds `next_from`, the first day not yet billed. A trigger on inserting a period accepts only
`period_from = next_from` and moves `next_from` to `period_to` in the same statement; nothing else may move it. So periods never overlap,
never have a hole, and cannot be made twice by two workers, a repeated job or a person pressing twice. The period row, the draft invoice, its
lines and the charges it takes are **one transaction**. *Rejected:* an exclusion constraint on date ranges (it needs the extension
`btree_gist`, which no migration uses, and it does not forbid a hole); a command id made from the period (forgotten after 14 days).

**D3. What a billing agreement says.** Customer, legal entity, currency, a period rule, billed in advance or afterwards (`timing`), days
ahead (`lead_days`), first day, optional end, and lines. A line has a description, quantity, amount in minor units, what the amount is for (`per`:
`period`, `day`, `once`), whether a part of a period is prorated (`proration`: `days`, `none`), a tax code of the country pack or none
(then T15I's default holds; a rate is never typed), an optional product (it carries the revenue account), and the days it holds for.

**D4. Period rules.** All are dates in the legal entity's time zone; no clock time takes part.

| Rule | Period | Full length for proration |
| --- | --- | --- |
| `{ kind: 'days', count }` | every `count` days from the first day (1 = daily, 7 = weekly, 30) | `count` |
| `{ kind: 'calendar_month', every }` | from the 1st; `every` 3 = calendar quarter; the first one starts at the agreement's first day | the days of the whole month or quarter |
| `{ kind: 'same_date', every }` | the same date each month; `every` 12 = a year | the days from that date to the next |
| `{ kind: 'season', starts: ['04-15','10-15'] }` | from one yearly date to the next; one entry = a fixed year. 29 February is refused | the days of the whole season |
| `{ kind: 'whole' }` | the whole agreement at once; needs an end; an extension is a second period | the period itself |

The k-th date of `same_date` is always counted from the **first day of the agreement**, never from the period before: 31 January, 28 February,
31 March, 30 April. *Rejected:* counting on from the last date (after February it would stay on the 28th for ever).

**D5. Proration and rounding.** `amount × days covered / full days`, rounded half away from zero (as `@erp/tax`), once per line. What was
billed and not used is always `billed − used`, never calculated a second way, so the two add up to the cent.

**D6. A draft is made once and never touched again by the engine.** People may edit it: it is their draft. The engine keeps its own
calculation in the period row (`calc`). *Consequences:* a price change that touches a period already drafted becomes an **adjustment charge**
on the next draft (new amount minus the engine's own old amount). A person who prefers a new draft deletes the old one and asks for it again
(D7). *Rejected:* rewriting "untouched" drafts: an invoice someone just checked would change under their eyes.

**D7. What happens to a period when its invoice changes.** Nothing is stored about it; the state is read from the invoice when asked
(`documentStatus`), so it cannot go stale.

| The invoice is | The period is | What can be done |
| --- | --- | --- |
| a draft, edited or not | billed | post it |
| posted | billed | |
| posted, then credited in part | billed | |
| posted and credited in full (`reversed`) | **to decide** | `recurring.bill.make` (a new draft) or `.periods.skip` with a reason |
| a deleted draft | **to decide** | the same; its charges wait with it |
| refused at posting (locked period, missing tax code, no exchange rate) | billed; the draft stays | repair the draft and post it; the engine does nothing |

Nothing is billed again by itself, and nothing disappears: "to decide" is a list, and a rental or storage agreement cannot be closed while it has
an entry. `recurring.bill.make` locks the period row and checks in the same transaction that the old invoice is gone or reversed, so there are
never two live invoices for a period. (A deleted record cannot be brought back today: `remove` is final for the store, `records.md` 6.10.) It calculates the period anew with the lines of today: adjustments of that period still pending are waived (`replaced`), adjustments
already on a live invoice are taken off as a line, so a change is never counted twice. A change that touches a period "to decide" makes no adjustment. Earlier invoice ids stay in `earlier_invoice_ids`.

**D8. After downtime every missed period gets its own draft,** oldest first, dated today, with its own days in the line text. A
stopped job is not a reason to merge periods. When an agreement is **started** with first periods already in the past, `create` answers
`past_periods` with their number, and makes them only after `confirmPast`; or the person gives the last day already billed elsewhere.

**D9. Tax date.** Billed in advance: the draft's `delivery_date` stays empty and T15I takes the issue date. Billed afterwards: the last day of
the period. The field `tax_date` (`issue`, `period_start`, `period_end`) on the agreement can say otherwise. The days are always in the line text.
This is from memory, not from a checked source: TRNT2S01 checks Sweden and the EU rule at the official pages, and an accountant confirms it per country (section 8).

**D10. Currency and legal entity.** One of each per agreement; a change is a new agreement. A charge in another currency is converted when
the draft is made, at the rate of that day (`rateOn`); without a rate it waits with `no_rate` and the draft is made without it.

**D11. The signed terms are a copy that cannot change.** `tenant.contract_terms` holds the terms of a rental or storage agreement as data,
one row per version. From the moment it is offered for signing the content is locked by a trigger. Calculations read only the signed version, never the
standard terms. A change after signing is a new version with its first day, agreed as TSAL4 asks. The table is neutral (a module registers its
schema), so it belongs to TRNT2. *Rejected:* reading the locked PDF of TSAL4: it is evidence, not data.

**D12. A rental is a typed record.** `rt_rental` and `rt_rental_unit` are typed tables of the record store, so lists, filters, branch rules,
hidden fields and history work; state, dates and money are system columns, because a role that may edit a note must not be able to edit
"returned" or the price. Extra people and standard price lists are ordinary record types.

**D13. Availability is asked in the same transaction.** Offer, signing, extension, exchange and return call TSAL1 inside our change. The offer
holds the unit until the signing link ends; signing confirms the hold; an extension that meets another confirmed booking is refused with that
booking's kind and times (its details only if the caller may read it). If a signature arrives after the hold ran out and the unit is taken,
the rental gets `conflict` and a notification: the paper is signed, so a person decides (other unit, or cancel).

**D14. Rent by day, week and month is the cheapest cover of the days.** With a day, a week and a 30-day price, the rent of n days is the lowest sum of
day, week and month prices that covers them. So 13 days never cost more than two weeks. It is used for rentals billed at once
(`whole`). A rental billed by period uses the price of its period.

**D15. Rent ends at the agreed end; after it only the delay rule counts.** So a late day is never charged twice. Delay: nothing within the grace
time; then per started hour with a most per day of 24 hours. Times are instants, so a change to summer time costs or saves nobody an hour.

**D16. The customer's phone gets a TPREP4 link, not the portal.** The person at the counter is often not the customer on the bill and has no
account; the portal (T20B) would ask for an invitation and a code first. TPREP4 has a link with an end date on which an outsider uploads. One link is for one unit of one rental and one moment (handover or
return). It shows the photos asked for and those sent through it, and no price, name, remark, other moment or other
rental. *What changes if TPREP4's links can only serve its own steps:* `ports/evidence.ts` uses T20D's token with one procedure of our own.

**D17. The final bill is one transaction and can be made once.** It calculates, writes a settlement row, ends the billing agreement, and makes at
most two kinds of draft: a **credit note** on the invoice that billed the unused days, and **one closing invoice** with everything still open.
Unused rent is credited on its own invoice and not as a minus line, because the tax then goes back by the invoice that carried it, and T15I refuses an
invoice below zero. A credit goes first to the invoice of the period, then to the invoices that carried its adjustments; a period billed outside (`linked` without an invoice) is only listed, for a person to settle. If the running period's invoice is still a draft, the final bill asks to delete it first; the used days are then on the closing invoice.

**D18. The deposit is TFIN6's** (part 53, 10.2: kind `security`, source = the rental). When a person has posted **every** document of the final bill, a job uses the
deposit on the closing invoice and then, oldest first, on other open invoices of the same rental. It waits for the credit notes, or it would pay rent that is about to be credited. Paying the rest back is a person's act; we show the amount.

**D19. Own risk caps damage per incident.** Covered: the customer pays the lower of cost and own risk, once per incident, however many damages it has. Not
covered: the cost. Every damage needs a decision by a person with the action `bill`; the final bill refuses an undecided one.

**D20. Stored goods are units.** A set is a `unit` of a class the pack marks as storable (A48-3). Its ownership period says whose it is. So photos,
search, scanning and branches come from part 48, and a customer's goods are kept out of selling and valuing by the same rule that holds for every
unit not owned. Checked: `docs/design/part-16.md` lines 63 to 74 leave out serial numbers, lots, bins and scanning, and allow one live move
per source document; the branch `final-build-t16c` holds only warehouses so far. *Rejected:* a product per set in stock: it would have a value
and could be sold. Own goods counted by quantity stay products of T16C; own goods worth following one by one are units, owned by the company.

**D21. Where a set stands is one system table.** `rt_storage_placement` holds every stay: in a place, or on a unit (a set that is mounted).
Unique keys: one live stay per set, one live or reserved stay per place that holds one set. Rows are ended, never changed or deleted. It is a record
type written only by the system, so lists and rules work. A place where something ever stood cannot be deleted, only `blocked`, so the history stays readable.

**D22. The exchange is one transaction over system rows.** The store of today commits each write alone (`packages/records/src/store/write.ts`: every method is
one `commitChange`), but one `commitChange` can write many rows, and T15D's system writes run inside it. So everything the exchange must keep together (who left, who came in, which place is reserved, which job) lives in typed
system rows and is written in one change; nothing of it is on the unit record. Killed half-way, nothing has happened. Work that belongs to other
modules (closing the job's task) follows by an event and can be repeated. *Rejected:* a chain of saves with a way back: the way back can be killed too.

**D23. A move to an occupied place needs an answer in the same call.** The refusal `place_taken` names the set there (if the caller may read it); the
caller sends where that set goes, and both moves are one transaction, a straight swap of two sets included.

**D24. Counting stored goods is about presence, not value.** A count compares what should stand where with what was scanned. Each difference
gets a decision by a named person; "missing" ends the stay and marks the count line. Nothing is booked in stock or ledger. Products are counted by
T16C's count move; we only add filling its quantities by scanning.

**D25. Seasons bill through the engine.** A storage agreement is a billing agreement with the rule `season` and, by default, no proration: one price for
the season however late it starts. Taking one set out and another in changes nothing in the billing.

**D26. Using an own set in a sale is a small saga.** Offer line accepted, set taken from its place, set's cost moved to the unit sold:
three modules, so three commits, each safe to repeat, with a row that remembers which are done. Before that the set is held through TSAL1, so
two offers cannot both win it.

**D27. One stop for all.** `platform.module_stops` (key, reason, who, when), read every 5 seconds per process, stops the jobs and changing procedures of
`recurring`, `rental` or `storage` for every tenant without a deployment. Any later module may use it.

## 3. Data

All tenant tables start their key with `tenant_id`, are protected with `tenant_fn.protect`, and get a Drizzle definition, a line in `TENANT_TABLES`,
a row factory in `packages/db/test/tenant-rows.ts` and rows in `client-role.extras.json`. All migrations are additive. Existing tenants:
nothing is converted, no online step. App roles may not delete rows of any table below (`revoke delete`).

### 3.1 TRNT2

**`tenant/5500_recurring_agreements.sql`**, `tenant.recurring_agreements`, key `(tenant_id, id)`:

| Column | Type | Rule |
| --- | --- | --- |
| `source_type_id`, `source_id` | `uuid not null` | the source record (D1) |
| `source_kind` | `text not null` | `rental`, `storage`, `other` |
| `reference` | `text` ≤ 80 | printed on the draft (`order_reference`) |
| `customer_id`, `legal_entity_id` | `uuid not null` | |
| `currency` | `text not null` | three capitals |
| `rule` | `jsonb not null` | D4, checked by the schema and by a check on `kind` |
| `timing` | `text not null` | `advance`, `arrears` |
| `lead_days` | `smallint not null default 0` | 0 to 60 |
| `tax_date` | `text not null` | D9 |
| `starts_on`, `next_from` | `date not null` | `next_from` moved by the trigger only |
| `ends_before` | `date` | null: until told otherwise |
| `next_draft_on` | `date` | `next_from − lead_days` (advance), period's `to − lead_days` (arrears); null when nothing is left |
| `auto` | `boolean not null default true` | false: only on request |
| `state` | `text not null` | `active`, `paused`, `ended` |
| `issue` `text`, `retry_on` `date` | | why the last try failed; when the next is |
| `replaces_id` | `uuid` | after a change of rule |
| `version`, `created_*`, `updated_*` | | |

Index `(tenant_id, legal_entity_id, next_draft_on) where state = 'active' and auto and next_draft_on is not null`; index
`(tenant_id, source_type_id, source_id)`. `tenant.recurring_lines`, key `(tenant_id, id)`: `agreement_id`, `position`, `description` ≤ 500,
`quantity numeric(15,6) default 1`, `amount bigint`, `per`, `proration`, `tax_code`, `product_id`, `supply`, `valid_from date not null`,
`valid_to date`, `created_*`. A line is never changed; a trigger allows only `valid_to` to be set once.

**`tenant/5501_recurring_periods.sql`**, `tenant.recurring_periods`, key `(tenant_id, agreement_id, period_from)`: `period_to date not null`
(check `> period_from`), `full_days int`, `state` (`billed`, `linked`, `skipped`), `invoice_id uuid`, `external_ref text` ≤ 80,
`earlier_invoice_ids uuid[] not null default '{}'`, `calc jsonb` (`{ lineId, days, amount, invoiceLineId }[]`), `net bigint`, `credited_from date`,
`credit_invoice_id uuid`, `reason text`, `command_id uuid`, `created_*`, `updated_at`. Check: `billed` has an `invoice_id`, `linked` an `invoice_id` or an
`external_ref`, `skipped` a `reason`. Index `(tenant_id, invoice_id)`. Trigger `tenant_fn.recurring_period_insert` (D2): `update
tenant.recurring_agreements set next_from = new.period_to where … and next_from = new.period_from`; no row: error `period_out_of_order`.
Trigger `tenant_fn.recurring_pointer_guard` on the agreement refuses a changed `next_from` outside the first one.

**`tenant/5502_recurring_charges.sql`**, `tenant.recurring_charges`, key `(tenant_id, id)`: `customer_id`, `legal_entity_id`, `agreement_id uuid` (null: any next draft
of this customer), `kind` (`adjustment`, `cost`, `usage`, `delay`, `damage`, `other`), `source_type_id`, `source_id`, `source_part text not null default ''`,
`for_period date` (adjustments), `description`, `quantity`, `unit`, `unit_price bigint`, `currency`, `tax_code`, `supply`, `product_id`,
`charge_date date`, `state` (`pending`, `billed`, `waived`), `issue text`, `invoice_id`, `invoice_line_id`, `reason`, `created_*`, `updated_at`. **Unique
`(tenant_id, source_type_id, source_id, source_part)`**: one thing is charged once. Index `(tenant_id, customer_id) where state = 'pending'`.

**`tenant/5503_contract_terms.sql`**, `tenant.contract_terms`, key `(tenant_id, id)`: `source_type_id`, `source_id`, `kind`, `version int`, `terms jsonb` ≤ 64 kB,
`hash text`, `state` (`draft`, `offered`, `signed`, `void`), `agreement_id uuid` (TSAL3's), `valid_from date`, `offered_at`, `signed_at`, `created_*`. Unique
`(tenant_id, source_type_id, source_id, version)`. Trigger: `terms`, `kind`, `version`, `valid_from` change only in `draft`; `signed` goes only to `void`.

**`platform/5504_module_stops.sql`**: `platform.module_stops` (`key text primary key`, `reason`, `set_by`, `set_at`); definer function
`platform_api.module_stopped(key text) returns boolean`, execute for `erp_client` and `erp_admin`; a second one, `module_stop_set`, for `erp_admin` only. Part 49 uses the same names (its 4.6); whichever track comes first builds it.

Restore kinds: `recurring_periods` and `recurring_charges` `guard`, as T15D's `rt_invoice`: a snapshot that would forget a billed period is refused. The others `restore`.

### 3.2 TRNT1: `tenant/5515_rentals.sql`

`tenant.rt_rental` (typed, record type `rental`): user columns `customer_id`, `legal_entity_id`, `branch_id`, `customer_reference`, `note`; system columns `number`,
`state` (`draft`, `offered`, `signed`, `out`, `returned`, `settled`, `closed`, `cancelled`), `conflict boolean`, `unit_id` (the present one), `planned_start`, `planned_end`,
`actual_start`, `actual_end` (`timestamptz`), `rate`, `deposit`, `own_risk` (`bigint` + currency, shown from the present terms), `terms_id`, `billing_agreement_id`.
Trigger `tenant_fn.rental_guard`: customer, entity and branch change only in `draft`. Money fields carry the tag `financial`.

`tenant.rt_rental_unit` (typed, rows `system`, record type `rental_unit`): `rental_id`, `unit_id`, `position`, `hold_id`, `from_at`, `to_at`, `usage_out numeric(15,3)`, `usage_in`, `reason`,
`handover_report_id`, `return_report_id`. Unique `(tenant_id, rental_id) where to_at is null`.

Record types stored as `json`: `rental_person` (`rental`, `person` reference to a contact, `name`, `phone`, `role`: `main`, `extra`; `checked_by`, `checked_at`, and the
fields the pack adds) and `rental_rate` (a price list: `name`, `class_key`, `unit`, `day`, `week`, `month`, `usage_included`, `usage_per`, `usage_price`, `usage_step`, `deposit`, `own_risk`,
`grace_minutes`, `late_hour`, `late_day_max`, `refuel_text`, `conditions`, `active`).

### 3.3 TRNT6: `tenant/5530_recurring_recharges.sql`

`tenant.recurring_recharges`, key `(tenant_id, purchase_line_id)`: `purchase_invoice_id`, `billable boolean not null`, `customer_id`, `agreement_id`, `charge_id`, `cost_net bigint`,
`cost_currency`, `markup_percent numeric(7,4) not null default 0`, `reason`, `decided_by`, `decided_at`, `version`. The key is the proof that a line of a bill is passed on once.

### 3.4 TRNT3

**`tenant/5540_rental_damage.sql`**, `tenant.rt_rental_damage` (typed, record type `rental_damage`): user columns `rental_id`, `rental_unit_id`, `section_key`, `description`, `photos`,
`incident int`, `cost` (money); system `decision` (`open`, `charge`, `waive`, `outside`), `covered boolean`, `charged` (money), `decided_by`, `decided_at`, `settlement_id`. Trigger: nothing changes once `settlement_id` is set.
**`tenant/5541_rental_settlements.sql`**, `tenant.rental_settlements`, key `(tenant_id, id)`: `rental_id`, `state` (`made`, `void`), `input jsonb`, `result jsonb`, `closing_invoice_id`,
`credit_invoice_ids uuid[]`, `advance_id` (TFIN6), `deposit_state` (`none`, `waiting`, `used`, `failed`), `deposit_used bigint`, `currency`, `command_id`, `created_*`. Unique `(tenant_id, rental_id) where state = 'made'`.
**`tenant/5542_rental_evidence_links.sql`**, `tenant.rental_evidence_links`, key `(tenant_id, id)`: `rental_unit_id`, `moment` (`handover`, `return`), `report_id`, `link_id` (TPREP4's), `expires_at`, `revoked_at`, `created_*`.

### 3.5 TRNT4

**`tenant/5555_storage_places.sql`**, `tenant.rt_storage_place` (typed, record type `storage_place`): `name`, `kind` (`room`, `rack`, `shelf`, `slot`), `parent_id`, `branch_id`, `holds` (`one`, `many`, `none`), `code`
(automatic, unique), `blocked boolean`, `note`. Unique `(tenant_id, branch_id, coalesce(parent_id, zero uuid), lower(name)) where deleted_at is null`. Depth at most 5, no circle (trigger).
**`tenant/5556_storage_pieces.sql`**, `tenant.rt_storage_piece` (typed, `storage_piece`): `unit_id`, `position_key`, `code` (automatic, unique), `condition`, `photos`, `note`; the measurements are fields of the type, kept in `extra` (D20, A48-55-2).
`tenant.rt_storage_placement` (typed, rows `system`, `storage_placement`): `unit_id`, `place_id`, `on_unit_id`, `state` (`in`, `reserved`), `exclusive boolean`, `from_at`, `until` (a reservation's end), `ended_at`, `reason` (`intake`, `move`, `exchange`,
`checkout`, `sale`, `count`, `release`), `source_type_id`, `source_id`, `by_user`. Check: exactly one of `place_id`, `on_unit_id`. Unique partial indexes, all `where ended_at is null`: `(tenant_id, place_id) … and exclusive`; `(tenant_id, unit_id) … and state = 'in'`; `(tenant_id, unit_id) … and state = 'reserved'`.
**`tenant/5557_storage_counts.sql`**, `tenant.rt_storage_count` (typed, `storage_count`): `number`, `branch_id`, `place_id` (the part counted), `older_than date`, `owner_kind`; system `state` (`open`, `closed`), `started_at`, `closed_at`, `closed_by`, `expected`, `found`, `differences`.
`tenant.rt_storage_count_line` (rows `system`, `storage_count_line`): `count_id`, `unit_id`, `expected_place_id`, `found_place_id`, `result` (`open`, `ok`, `elsewhere`, `not_expected`, `missing`, `moved_meanwhile`), `by_hand boolean`, `scanned_by`, `scanned_at`, `resolution` (`move_here`, `mark_missing`, `leave`), `note`, `resolved_by`, `resolved_at`. Unique `(tenant_id, count_id, unit_id)`.

### 3.6 TRNT5

**`tenant/5570_storage_agreements.sql`**, `tenant.rt_storage_agreement` (typed, `storage_agreement`): user `customer_id`, `legal_entity_id`, `branch_id`, `note`; system `number`, `state` (`draft`, `offered`, `signed`, `ended`, `closed`, `cancelled`), `starts_on`, `ends_before`, `renews` (`ask`, `auto`, `no`), `notice_days`, `price` (money),
`terms_id`, `billing_agreement_id`. `tenant.rt_storage_agreement_unit` (rows `system`): `agreement_id`, `unit_id`, `from_on`, `to_on`; unique `(tenant_id, unit_id) where to_on is null`.
**`tenant/5571_storage_exchanges.sql`**, `tenant.storage_exchanges`, key `(tenant_id, id)`: `agreement_id`, `work_order_id`, `on_unit_id`, `out_unit_id`, `in_unit_id`, `in_place_id`, `state` (`planned`, `done`, `cancelled`), `planned_for`, `done_at`, `done_by`, `command_id`. Unique `(tenant_id, work_order_id, out_unit_id) where state <> 'cancelled'`.
**`tenant/5572_storage_uses.sql`**, `tenant.storage_uses`, key `(tenant_id, offer_line_id)`: `offer_id`, `unit_id` (the set), `for_unit_id`, `hold_id`, `state` (`held`, `accepted`, `done`, `released`), `placed_out_at`, `cost_moved_at`, `sold_at`, `attempts`, `issue`.

## 4. The calculations, with numbers

Each table below is a test with these numbers (checked by a script on 23 December 2026). Amounts in euro.

**E1. Periods and proration**, price 600.00 per period (620.00 for the calendar month):

| Rule, first day, end | Periods (last day shown), days, amount |
| --- | --- |
| same date, 31 Jan 2027, open | 31 Jan–27 Feb (28/28) 600.00; 28 Feb–30 Mar (31/31) 600.00; 31 Mar–29 Apr (30/30) 600.00; 30 Apr–30 May 600.00 |
| same date, 31 Jan 2028 (leap year) | 31 Jan–28 Feb (29/29); 29 Feb–30 Mar (31/31) |
| same date, 30 Jan 2027 | 30 Jan–27 Feb (29/29); 28 Feb–29 Mar (30/30); 30 Mar–29 Apr |
| same date, 29 Jan 2028 | 29 Jan–28 Feb (31/31); 29 Feb–28 Mar (29/29); 29 Mar–28 Apr |
| same date, 31 Jan 2027, last day 10 Mar | 600.00; 28 Feb–10 Mar 11/31 = 212.90 |
| calendar month, 17 Jan 2027, last day 31 Mar | 17–31 Jan 15/31 = 300.00; Feb 620.00; Mar 620.00 |
| calendar quarter at 900.00, 10 Feb 2027, last day 30 Jun | 10 Feb–31 Mar 50/90 = 500.00; 900.00 |
| 30 days, 31 Jan 2027, open | 31 Jan–1 Mar; 2 Mar–31 Mar; 1 Apr–30 Apr; 1 May–30 May, 600.00 each |
| 30 days, 31 Jan 2027, last day 10 Mar | 600.00; 9/30 = 180.00 |
| daily at 40.00 over 28 Mar 2027 (summer time starts) | 27, 28 and 29 Mar, 40.00 each |
| season 15 Apr and 15 Oct at 80.00, from 20 Oct 2026, `none` | to 14 Apr 2027 80.00; to 14 Oct 80.00; to 14 Apr 2028 80.00 |
| the same with `days` | first 177/182 = 77.80; then 80.00 |
| year from 29 Feb 2028 at 365.00 | to 27 Feb 2029; to 27 Feb 2030; to 27 Feb 2031; to 28 Feb 2032; each 365.00 |

**E2. A change in the middle.** 600.00 a month, April 2027 already drafted. From 11 April the price is 750.00: 10/30 × 600 = 200.00 plus 20/30 × 750 = 500.00 makes 700.00;
the next draft gets an adjustment of **+100.00**. Down to 450.00 instead: 200.00 + 300.00 = 500.00, adjustment **−100.00**. In March with 620.00 rising to 700.00 from 13 March:
12/31 × 620 = 240.00 plus 19/31 × 700 = 429.03 makes 669.03, adjustment +49.03. A minus that would bring a draft below zero stays pending (`credit_left`) for the next one; with no next period it
becomes a credit note on the invoice of its own period.

**E3. Rent by the cheapest cover (D14)**, day 40.00, week 160.00, month (30 days) 480.00: 1 day 40; 3 days 120; 4 to 7 days 160; 8 days 200; 10 days 280; 13 and 14 days 320; 20 and 27 days 480; 30 days 480; 31 days 520; 45 days 840.
Booked 10 days (280.00), back after 8: 200.00, credit 80.00; back after 6 (or 4): 160.00, credit 120.00. Extended from 8 to 10 days: a second period with 280 − 200 = 80.00.

**E4. Usage.** Included 40 a day, used 2,450 in 53 days: 2,120 included, 330 extra at 0.25 = **82.50**. Included 1,000 per calendar month over 15/31, 28/28 and 10/31: 1,806.45, rounded up for the customer to 1,807.
After an exchange, the use of all units is added first. A reading lower than at handover needs a reason and counts as 0 for that unit.

**E5. Delay**, grace 60 minutes, 15.00 per started hour, at most 90.00 per 24 hours: 60 minutes 0; 61 minutes 30.00; 23 hours 90.00; 27 h 20 min = one full day 90.00 + 4 started hours 60.00 = **150.00**.

**E6. A whole rental with an early return.** Calendar month in advance at 620.00, 17 January to 31 March 2027, deposit 500.00, own risk 300.00, usage as E4, tax 25 % on rent and usage, damage outside tax.

| | Net | With tax |
| --- | ---: | ---: |
| Billed: January 300.00, February 620.00, March 620.00 | 1,540.00 | 375.00, 775.00, 775.00 |
| Returned on 10 March: used 10/31 × 620 = 200.00; **credit note on the March invoice** | 420.00 | **525.00** |
| Closing invoice: extra usage 82.50 (tax 20.63), damage 450.00 covered, own risk 300.00 | 382.50 | **403.13** |
| All three paid: 403.13 of the deposit is used, 96.87 of it and 525.00 of rent go back | | to pay back **621.87** |
| March not paid: 775.00 − 525.00 + 403.13 − 500.00 | | still due **153.13** |

If a person gave a discount on the March draft (558.00 instead of 620.00), the used part has the same discount: 200 × 558/620 = 180.00, credit 378.00.

**E7. Cost passed on.** A bill line of 180.00 with 10 % added: 198.00. A line of SEK 1,250.00 on an agreement in euro at 0.0885: 110.63.

## 5. Server, API, client

Feature keys, all off and in no plan: `recurring.billing` (works only with `invoicing.core`), `recurring.recharge` (with `recurring.billing`, `purchasing.invoices`), `rental.core` (with `recurring.billing`), `rental.returns`,
`rental.evidence_link`, `storage.core`, `storage.agreements` (with `recurring.billing`), `storage.fit`. All procedures are of scope `tenant`; "asks" is the assistant's class `always` of part 46, "saves" its class `write`.

### 5.1 The engine: `packages/server/src/recurring/`

```ts
// @erp/recurring (pure)
export function periodAt(rule: PeriodRule, startsOn: Day, from: Day, endsBefore: Day | null): Period; // { from, to, fullFrom, fullTo }
export function billPeriod(lines: readonly BillingLine[], p: Period): { lines: BilledLine[]; net: bigint };
export function adjust(billed: readonly BilledLine[], lines: readonly BillingLine[], p: Period): BilledLine[];
export function unused(billed: readonly BilledLine[], lines: readonly BillingLine[], p: Period, usedTo: Day): BilledLine[];
// server, for other modules, inside the caller's commitChange
export function createBillingAgreement(c: RecurringCtx, i: NewBillingAgreement): Promise<{ id: string }>;
export function changeBillingLines(c, i: { id; from: Day; end: string[]; add: NewLine[]; reason: string }): Promise<{ adjustments: string[] }>;
export function setBillingEnd(c, i: { id; endsBefore: Day | null }): Promise<void>;
export function addCharge(c, i: NewCharge): Promise<{ id: string; created: boolean }>;
export function settleBilling(c, i: { id; usedTo: Day }): Promise<Settlement>;   // unbilled periods, unused parts, pending charges, "to decide"
export function makeBill(c, i: BillInput): Promise<{ invoiceId: string | null; creditInvoiceIds: string[] }>;
export function moveBilled(c, i: { from: string[]; to: string; lines: Map<string, string> }): Promise<void>; // for TFIN9
export const terms: { define(kind: string, schema: ZodType): void; draft(c, …); offer(c, …); sign(c, …); current(c, source, day): Promise<Terms | null> };
```

`packages/server/src/invoicing/draft.ts` is the one place that writes a draft invoice for other code: `createInvoiceDraftInChange(c, { kind, creditsId?, customerId, legalEntityId, currency, issueDate, deliveryDate?, orderReference?, lines: { productId?,
description, quantity, unit?, unitPrice, taxCode?, supply }[] })` → `{ id, lineIds, events }`. T15I plans only `createCreditDraft` in `post.ts` for its own use; TRNT2 or TFIN9 (part 53, `invoicing.sources.draft`), whichever is built first, adds this file, and the other uses it.

**One draft** (`draftNext`), one `commitChange`: lock the agreement (`for update skip locked` in the job, `for update` for a person); check state, end and `next_draft_on` again; compute the period; lock its pending charges; write the draft and its lines; insert the period (D2);
mark the charges; set `next_draft_on`. A period with nothing to bill is stored as `skipped`, `nothing_to_bill`. A refusal (customer deleted, entity archived) rolls back, then a change of its own writes `issue` and `retry_on` (tomorrow), so one bad agreement holds up nobody.
Lock order everywhere: agreements by id, periods, charges by id, documents by id.

**The job** `recurring.draft` (queue `automation`, `defineSchedule` every 3,600 s): per legal entity its own today (`localDay`), one indexed query for due agreements, 50 at a time, one transaction per period, `{ again }` after 4 seconds. After a run with drafts one notification per tenant and day to the holders of `post` on invoices.

| Procedure | Class |
| --- | --- |
| `recurring.agreements.list { state?, customerId?, issue?, cursor? }`, `.get { source or id }`, `.preview { id or draft, periods ≤ 24 }`; `recurring.periods.list { agreementId or decide: true }`; `recurring.charges.list`; `recurring.invoices.origin { invoiceId }` | read |
| `recurring.agreements.create`, `.change`, `.changeRule`, `.setEnd`, `.pause`, `.resume`; `recurring.run { agreementIds ≤ 200 }`; `recurring.bill.make { periods, charges }`; `recurring.periods.skip`, `.link { from, to, invoiceId or externalRef }`; `recurring.charges.add`, `.waive`, `.reopen` | asks |

A changing call needs: the source record readable and updatable, and create on the invoice type. Every one takes `commandId`. `.link` ties an old or outside invoice to the next period in order, so history can be entered. `recurring.bill.make` joins periods "to decide" and charges of one customer, entity and currency in one draft; that is also how two drafts are combined: delete them, then make one.
Staff: `moduleStops.list`, `.set` in `packages/server-admin` (permission `jobs.manage`). Events: `recurring.period.billed { agreementId, from, invoiceId }`, `recurring.agreement.changed { id }`, `recurring.charge.changed { id }`.

### 5.2 Rental: `packages/server/src/rental/`

Terms (`kind: 'rental'`): price per day, week, month or period; billing rule, timing, lead; usage (measure of the pack, included amount per day, period or whole, extra price per step of 1, 10, 100 or 1,000); deposit; own risk and what is covered; delay; early return (`credit`, `none`, `noticeDays`); refuelling; own clauses; files.

| Procedure (feature `rental.core`) | Does | Class |
| --- | --- | --- |
| `rental.price { rateId or price, from, to }`, `rental.check { unitId, from, to }`, `rental.terms.get`, `rental.terms.defaults { unitId }`, `rental.agreements.get` | read | read |
| `rental.agreements.create { customerId, unitId, from, to?, rateId?, persons, commandId }`, `rental.terms.set` | a draft with its copy of the terms | saves |
| `rental.offer { id, expiresAt }`, `.withdraw`, `.cancel` | holds the unit, makes the paper through TSAL3 and TSAL4 | asks |
| `rental.start { id, at, usage }`, `.extend { id, to }`, `.exchangeUnit { id, unitId, at, usageIn, usageOut }`, `.changeTerms { id, from, … }`, `.return { id, at, usage }` | the life of the rental | asks |

On TSAL4's event "signed" (electronic or paper), one change: terms `signed`, hold confirmed, billing agreement made, state `signed`. `rental.extend` checks and changes the hold, moves the end of the billing agreement, and writes a new version of the terms; whether that needs a signature is the setting `rental.extensionNeedsSignature` (default no).
`rental.return` ends the hold once: the second call answers the first one's result and TSAL1 is not called again.

### 5.3 Costs passed on (TRNT6)

`recurring.recharge.candidates { purchaseInvoiceId?, customerId?, undecided? }` (read), `recurring.recharge.decide { lines: { purchaseLineId, billable, customerId?, agreementId?, markupPercent?, taxCode?, productId?, reason? }[] ≤ 200, commandId }` (asks). Only lines of a **posted** bill can be decided, so the amount cannot change afterwards. No row means undecided; `billable: false` is a decision and never reaches a draft.
Tax: the sales code of the seller's pack with the same category and rate class as the bill's line on the charge's day (`findTaxCode`); none, or a purchase kind such as import or reverse charge: `tax_code_required`, a person chooses. Account: `productId`, default the setting `recurring.costProduct`; the product holds the revenue account (T18A). A credit note from the supplier for a line sets its pending charge to `issue: 'cost_credited'`; if it was billed, the person who decided gets a notification.
The supplier's bill itself is not sent to the customer (it shows the purchase price); the charge keeps a link to it for staff.

### 5.4 Return and final bill (TRNT3)

`rental.condition.start { rentalUnitId, moment }`, `.complete`, `.compare { rentalUnitId }` (pairs handover and return by section and photo of the same checklist, and lists what has no partner), `rental.evidence.linkCreate { rentalUnitId, moment }` → `{ url, expiresAt }`, `.linkRevoke`, `rental.damage.decide { id, decision, covered, charged? }`,
`rental.finalBill.preview { id }`, `.make { id, commandId }`, `.void { id, reason }`, `rental.close { id }`. Compare and preview are `read`; the rest asks. `make` refuses with: `damage_undecided`, `open_draft` (with ids), `to_decide`, `not_returned`, `usage_missing`. `void` only while the closing invoice and the credit notes are drafts that were deleted, or were credited in full.
Job `rental.deposit.use`, on `invoicing.document.posted` of a settlement's document: waits until all of them are posted, then calls `applyAdvances` once per open invoice with the command id `<settlement>:<invoice>`; five tries, then `failed` and a notification. Nothing owed: state `none`.
Photos of the customer are marked as such, cannot be deleted by staff (only marked "not relevant" with a reason) and are scanned as every upload.

### 5.5 Storage (TRNT4), `packages/server/src/storage/`

| Procedure (feature `storage.core`) | Class |
| --- | --- |
| `storage.codes.resolve { code }` → set, piece, owner kind, present place; `storage.places.tree { branchId }`, `storage.places.free { branchId, kind? }`, `storage.sets.get`, `storage.counts.get` | read |
| `storage.intake { unitId or unit, unitCommandId, pieces, placeId, fromUnitId?, commandId }`, `storage.pieces.set`, `storage.photos.add { code, fileId }`, `storage.reserve { unitId, placeId, until }`, `storage.release` | saves |
| `storage.move { unitId, placeId, occupant?: { unitId, placeId }, commandId }`, `storage.checkout { unitId, onUnitId? or to: 'owner' }`, `storage.counts.start { branchId, placeId?, olderThan?, ownerKind? }`, `.scan { countId, code, placeId, byHand? }`, `.resolve`, `.close`, `storage.stockScan { moveId, code, quantity? }` | asks |

A code is what the automatic number gives (`S` and digits); the printed square code is the workspace's address with it, so any phone opens it. The code is no secret: after sign-in the caller's own rights decide. New print block `print.labels` (`packages/print/src/blocks/labels.ts`): one label per child record of the printed one, with code, chosen fields and date, on a sheet of set size; places use the existing `print.barcode`.
The measurements of a class come from the pack: per piece, per group of pieces or per set. A value for a group is stored on every piece of it, so front and rear stay apart and each can be filtered.

### 5.6 Storage agreements, exchange, fit (TRNT5)

`storage.agreements.create`, `.offer`, `.renew { ids ≤ 200 }`, `.end`, `.close`; `storage.agreements.due { season }` (read: not billed yet); `storage.exchange.plan { agreementId?, workOrderId, onUnitId, outUnitId, inUnitId, inPlaceId, plannedFor }` (reserves the place), `.make { id, commandId }`, `.cancel`; `storage.fit.find { unitId, branchId?, ownerKind }` (read),
`storage.fit.addToOffer { offerId, unitId, price }`. "Create drafts for the season" is `recurring.run` with the ids of `.due`.
`exchange.make`, one change: lock the exchange, then both sets' stays and the place by id; check that the outgoing set stands where planned and the place is reserved for the incoming one; end the outgoing stay and open one on the unit; end the incoming set's stay on the unit and open one in the place; the exchange `done`; event `storage.exchange.done`. If the old place is wanted for the incoming set, the plan names it and no reservation is needed: the ends are written before the new rows.
`storage.renewals` (daily job) asks in time: a notification `notice_days` before the end; `ask` (default) ends the agreement when nobody renews it.

### 5.7 Client

Hooks `useRecurring`, `useRental`, `useStorage` in `packages/blocks` with the procedures above; no blocks, no pages (section 7). The three pack sections `rental`, `storage` and `recurring` have Zod schemas in the module (`rental/pack.ts`, `storage/pack.ts`), with neutral defaults: one piece per set, no measurements, seasons 1 April and 1 October.

## 6. Isolation, sign-in and permissions

**What changes.** Twenty new tenant tables; system writes from three new files; one new way in for outsiders (the link, through TPREP4); a new named action `bill` on `rental` and `storage_agreement`.

- Amounts of the engine are shown only to a caller for whom the invoice type is readable and its field `total` is not hidden. Cost and markup of a passed-on cost only to a caller who may read `net_amount` of the bill's line; the customer's charge never holds the cost. Hidden rental money fields are left out of terms, price, preview and settlement too, in the API, lists, export, PDF and the assistant.
- Sets of other branches: the unit's own rules decide. `codes.resolve`, `place_taken` and `check` say "taken" without naming what the caller may not read.
- `packages/server/src/invoicing/draft.ts`, `rental/writes.ts` and `storage/writes.ts` are the only new importers of `@erp/records/system`.

| # | Case | Must hold | Track |
| --- | --- | --- | --- |
| 1 | Tenant A's agreement, period, charge, terms, rental, damage, settlement, link, place, piece, stay, count, exchange id used by B | `NOT_FOUND` | each |
| 2 | A source record the caller cannot read; a customer or invoice of another branch given in `create`, `link`, `bill.make` | `NOT_FOUND` | TRNT2 |
| 3 | A member without create on invoices starts, changes, bills or waives | `FORBIDDEN` | TRNT2 |
| 4 | A role with hidden `total` calls list, preview, origin, terms, statement | no amount anywhere | TRNT2, TRNT1, TRNT3 |
| 5 | Setting `state`, `actual_end`, `rate`, a stay or a count result through `records.update` or `importCsv` | dropped or refused | TRNT1, TRNT4 |
| 6 | Changing signed terms by any path, SQL as the app role included | refused by the trigger | TRNT2 |
| 7 | The link of rental X with the report, file or unit of rental Y of the same tenant and of the same unit; a changed, ended or revoked link; the handover link used at return | nothing found, nothing written | TRNT3 |
| 8 | What the link shows: price, names, remarks, staff photos, earlier customer's photos of the unit | none | TRNT3 |
| 9 | A file through the link that is no picture, over size, over number, infected | refused; not shown before the scan | TRNT3 |
| 10 | Someone without rights on purchasing decides or lists costs; markup read from a charge, an invoice, an export | refused; absent | TRNT6 |
| 11 | A customer's set offered for sale, added to an offer, given a stock move, counted in stock value | refused; value 0 | TRNT4, TRNT5 |
| 12 | A code of another tenant scanned; codes tried one after another | not found, and the same answer for "hidden" | TRNT4 |

**What the independent reviewers examine** (Fable, high; `autobuild/COORDINATION.md` section 13): TRNT2: `draftNext`, `makeBill`, the triggers, amounts hidden (money). TRNT1: the price, the change at signing, the guard of `rt_rental` (money). TRNT6: cost never leaks, a line passed once (money, permissions). TRNT3: the link and its cases, the settlement, the deposit job (isolation, money). TRNT4: `storage/writes.ts` as a new system writer (permissions). TRNT5 has no such change; Opus.

**Frozen clauses changed.** `docs/contracts/permissions.md` 6.1 and 6.2 and `system-importers.allow.json`: three entries (`packages/server/src/invoicing/draft.ts` by TRNT2, `packages/server/src/rental/writes.ts` by TRNT1, `packages/server/src/storage/writes.ts` by TRNT4), each with what it writes: "draft invoices and credit notes for a module whose caller was checked by it"; "the state, dates and money of rentals"; "where stored goods stand and what a count found". `docs/contracts/tenancy.md` 1.4: "no `DELETE`" on the tables of section 3, because a period, charge, signed term or stay is ended and never removed. `docs/contracts/tenancy.md` 3: two rows, "`module_stopped(key text)` | `boolean` | true while `platform.module_stops` has the key" and "`module_stop_set(key text, stopped boolean, reason text, actor uuid)`; `erp_admin` only" (TRNT2, unless part 49 added them). Each with its `- CONTRACT` line and the review of its step.

## 7. What people notice, and how it is kept small

At release nothing: every key is off and no screen of today changes. New screens wait for the mock-ups (`docs/REQUIREMENTS.md` section 23); each spec lists them. The engine can be tried through lists, T15I's invoice page and the API. A page load makes no more requests and loads no more code (KRS6).

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

No supplier of our own. Signing is part 52's, deposits and payments part 53's, partner links part 50's; every port has a stand-in (`ports/*.stand-in.ts`) that keeps the neighbour's promises (for example refuses a second overlapping hold). Lines: an accountant confirms, per country in use, the tax date of rent billed ahead (D9), the tax on damage, own risk and delay (I believe damages are often outside tax; the build sends them with the pack's "outside scope" code and marks it "to confirm"),
and how a held deposit is booked; a lawyer confirms, per country, terms for private customers (own risk, delay, renewal, notice, goods not fetched); one real label printer and one real phone.

## 9. Scale and reliability (`autobuild/COORDINATION.md`, section 15)

| Question | Answer | Proof |
| --- | --- | --- |
| 5,000 tenants | One small job per tenant and hour; with nothing due, one indexed query per legal entity. Peak on the 1st: 100,000 drafts at an estimated 60 ms are 25 minutes for one worker with four places; at KRS4's limit of 100 ms, 42 minutes. | KRS3, KRS4 |
| Killed half-way, run twice, two at once | Each draft, exchange, final bill and return is one transaction; the keys of section 3 hold what code could forget. The deposit and the use of a set repeat with fixed keys. | KRS1, KRS7, KRS8 |
| Down for days | D8: every missed period, in order, once | KRS1 |
| Cost for normal pages | none | KRS6 |
| Off for one tenant | the feature key, 30 s; open links stop, jobs stop, nothing is lost: periods are made up when it is back | KRS9 |
| Off for all | `platform.module_stops`, 10 s, no deployment | KRS9 |
| A neighbour is down or off | the port answers `not_available`; what does not need it goes on (a final bill without a deposit says `failed` and is repeated) | tests of each port |

### Measurements

| KPI | What | Target | Track, command |
| --- | --- | --- | --- |
| KRS1 | 200 agreements of all rules over 24 periods, four workers at once, killed at each of 8 points, every run twice, one gap of 40 days | 0 double, 0 missing, 0 drafts without a period | TRNT2, `pnpm test packages/server/test/recurring/once.test.ts` |
| KRS2 | 20,000 generated agreements against a slow reference that walks day by day; E1 to E3 | 0 differences | TRNT2, `pnpm test packages/recurring/test` |
| KRS3 | The job with nothing due, tenant with 1,000 agreements | ≤ 20 ms at p95, 1 query per entity, index only | TRNT2, `pnpm kpi:recurring --only KRS3 --gate` |
| KRS4 | One draft with 5 lines, in a database with 5,000 tenants and 100,000 agreements | ≤ 100 ms at p95 | TRNT2, `… --only KRS4 --gate` |
| KRS5 | 10,000 generated final bills: billed − credited + closing equals the rent, usage, delay and damage of the signed terms | 0 differences | TRNT3, `pnpm test packages/rental/test` |
| KRS6 | Normal pages | 0 more requests, 0 kB more at start; K3, K5, K6, K7 as before | every track, `pnpm kpi:k5`, `pnpm kpi:k6` |
| KRS7 | 300 exchanges, moves and swaps on 50 places by 8 at once, killed at each point | 0 sets in two places, 0 places with two sets, 0 half exchanges | TRNT5, `pnpm test packages/server/test/storage/exchange.test.ts` |
| KRS8 | 100 final bills and returns, each sent three times and killed in between | 1 settlement, 1 use of the deposit, 1 release each | TRNT3, `pnpm test packages/server/test/rental/final-bill.test.ts` |
| KRS9 | Nothing is written later than | 30 s (one tenant), 10 s (all) after switching off | TRNT2, TRNT1, TRNT4, their `stop.test.ts` |
| KRS10 | Scan of a code: `storage.codes.resolve` with 200,000 pieces | ≤ 60 ms at p95 | TRNT4, `pnpm kpi:storage --only KRS10 --gate` |

K1, K2 and K4 stay at their gates in every track.

## 10. Examples

| Company | How it uses the part | Needs the unit record |
| --- | --- | --- |
| Caravan rental firm | E6: calendar month in advance; usage in distance; two extra drivers; photos by the customer's phone; exchange of a caravan that broke down | yes |
| Tool hire company | E3: day, week, month; measure hours or none; deposit; delay per hour; no sale module at all | yes |
| Boat yard that stores masts and sails | class "mast and sails": pieces mast, mainsail, headsail with length, area and year; one season price; a sail taken out for repair with its job | yes |
| Furniture store that keeps customers' goods | class "furniture": pieces with a photo; places room and rack; 45.00 per calendar month by `quantity` of places used | yes; no selling module |
| Tyre hotel | class "wheel set": four positions in groups front and rear; size, rim, tread depth; two seasons; exchange with its job | yes |
| Cleaning firm (not a dealer) | service contract on the customer's record: 30 days, 600.00; materials of supplier bills passed on with 10 % | **no**: TRNT2 and TRNT6 only |

Without the unit record work: all of TRNT2 and TRNT6; of TRNT4 the places, their labels and `storage.stockScan`.

## 11. What this part assumes

### Of part 48

The designs of parts 49, 53, 55 and 57 share these: **A48-1** (a unit is a record), **A48-2** (class, identifiers, usage, ownership periods), **A48-3** (goods not owned are units and never own stock), **A48-4** (TIP3's one function for costs), **A48-5** (a module's section in the pack), **A48-6** (words), **A48-7** (keys stay off). Otherwise: for A48-1 or A48-2 `rental/ports/units.ts` and `storage/ports/units.ts` change; for A48-3 D20 falls and TRNT4 gets its own record type `storage_set`; for A48-4 `storage/ports/costs.ts`; for A48-5 to A48-7 `rental/pack.ts` and `storage/pack.ts`.

- **A48-55-1.** The record types of a module are kept as template objects in `templates/modules/<module>/objects/*.json` with permanent ids, and part 48 brings them into a workspace whose industry uses the module. (Today a workspace is made from one template; and T15D's branch adds to `docs/contracts/configuration.md` 4.2 that only a template brings a type on a typed table that is mapped in full.) Otherwise: the files move; our code finds types by their table or id, as T15I does.
- **A48-55-2.** A pack can add fields to a module's record type that says so (`storage_piece`, `rental_person`), by class. Otherwise the measurements become rows of a record type `storage_measure` (`piece`, `key`, `number`, `text`), and only `storage/measures.ts` changes.
- **A48-55-3.** The unit has a filterable field for the present ownership (own or not, and who), and `ownershipOf(c, unitIds)` on the server. Otherwise `ports/units.ts` computes it from the periods, and the list "own and customers' goods in one view" filters by owner only.
- **A48-55-4.** TIP2 has a server function that takes in a unit with a `commandId`. Otherwise `storage.intake` accepts existing units only.

### Of other parts not built yet

- **T15D**: the six functions of its step T15DS08 as written there, and `documentStatus`. Its text names system tables, documents and their lines; we also need `insertSystemRows` and `writeSystemColumns` on a typed table that is no document (`rt_rental`, `rt_storage_place`). If they refuse it, the first step that needs it extends `store/documents.ts` by that one case, with a test, as part 17 plans to do. **T15I**: negative lines allowed, a total below zero refused (`compute.ts`, `total_negative`), a credit note keeps the tax of the invoice. **T17I**: `purchase_invoice_line` with `tax_code`, `tax_category`, `net_amount`; event `purchasing.invoice.posted`.
- **TSAL1** (`rental/ports/availability.ts`): `check`, `hold { unitId, kind, from, to | null, state, expiresAt?, source }`, `change`, `release` **inside the caller's transaction**, an open end allowed, a refusal that lists the clashes, a second release answering `false`. If it commits by itself: the hold is taken first with our source id, and a sweep releases holds without a rental.
- **TSAL3, TSAL4** (`ports/agreements.ts`): an agreement of a type we name, filled from values we give, with a link's end; the event "signed" with our source for electronic and paper signing; amend and cancel.
- **TPREP1** (`ports/condition.ts`): a report for a unit from a named checklist, tied to a subject of ours, with stable section and photo keys and readings. **TPREP4** (`ports/evidence.ts`): a link for a subject of another module with an end, a limit on files, and an uploader mark.
- **TFIN6** (`ports/advances.ts`), names of `docs/design/part-53.md` 10.2: `requestAdvance({ kind: 'security', … })`, `receiveAdvance`, `applyAdvances` (on a posted invoice it records a payment), `payBackAdvance`, `advancesOf`; safe to repeat with the same `commandId`.
- **TFIN9** (part 53, 4.8) puts drafts together and removes the old ones. A period of ours would then look like "draft deleted" and could be billed a second time. So its transaction that moves the links must also call our `moveBilled(c, { from: invoiceIds, to: invoiceId, lines })`; until it does, `invoicing.sources.combine` must refuse a draft that `recurring.invoices.origin` knows. Whichever of the two tracks comes second connects them and tests it. We do not register periods with `defineBillingSource`: our key must be written in the same transaction as the draft.
- **TWRK1** (`ports/jobs.ts`): read a work order by the caller's store; it listens to `storage.exchange.done`. **TSAL2** (`ports/offers.ts`): add a line with a unit, price and cost; event "accepted" with line ids. **TIP6**: reading a code by the camera in the app; we only answer what the code is.

### For others

`createBillingAgreement`, `addCharge`, `makeBill`, `terms`, `createInvoiceDraftInChange`, `module_stops` (any module); `rt_storage_place` and `storage.places.*` (TWRK4 puts its own table "product, warehouse, place" beside it); `ownKind` of `codes.resolve`; `settleBilling` (TBUY4 could use it). Events as named above; they carry ids only.

## 12. Inventory row, requirement, track

| Row | Its check, in our words | Requirement | Track |
| --- | --- | --- | --- |
| 15.01 | A customer's stored set cannot be offered as own stock | Q55.80, Q55.81, Q55.98 | TRNT4 |
| 15.02 | A set with different sizes per group keeps each group's measurements | Q55.82, Q55.83 | TRNT4 |
| 15.03 | An accepted sale takes one set out and changes the unit's margin, once | Q55.115 to Q55.118 | TRNT5 |
| 15.04 | A move to an occupied place needs an answer for the set there | Q55.84 to Q55.88 | TRNT4 |
| 15.05 | Each scan opens the right set and its present place | Q55.89 to Q55.92 | TRNT4 |
| 15.06 | A difference in a count leaves a record of who decided what | Q55.93 to Q55.97 | TRNT4 |
| 15.07 | A failed exchange leaves owners and places as they were | Q55.110 to Q55.114 | TRNT5 |
| 15.08 | A second run bills no season twice | Q55.105 to Q55.109 | TRNT5, TRNT2 |
| 16.02 | The agreement shows every person; clashes are checked before signing | Q55.30 to Q55.37 | TRNT1 |
| 16.03 | A changed standard leaves signed terms as they are | Q55.12, Q55.33, Q55.34 | TRNT2, TRNT1 |
| 16.04 | A booking at a month's end follows its rule across February | Q55.1 to Q55.4 | TRNT2 |
| 16.05 | Running again cannot bill a period twice | Q55.5 to Q55.11 | TRNT2 |
| 16.06 | A customer's link adds evidence to its own rental only | Q55.60 to Q55.65 | TRNT3 |
| 16.07 | A cost marked "not billable" stays off the customer's invoice | Q55.50 to Q55.56 | TRNT6 |
| 16.08 | An early return credits only unused rent and frees the unit once | Q55.40, Q55.66 to Q55.74 | TRNT1, TRNT3 |

## 13. Corrections

1. **TRNT2** does not need TRNT1 or T17I; it needs T15I alone (which brings T15D, T14F, T15K). It is first in the part, not second. **TRNT1** needs TRNT2, because signing starts the billing.
2. **TRNT6** is new: costs passed on, cut out of TRNT2, because it alone waits for supplier bills.
3. **TRNT3** needs TRNT1 (which brings TRNT2). **TRNT5** also needs TSAL4: row 15.08 asks for signing, and neither TRNT2, TRNT4 nor TSAL2 brings it.
4. The part is 75 steps, not 57: the engine's own proofs, the link's cases and TRNT6.
5. Every track is held by the owner's order 61 until the unit record's interface (TIP1, TIP2; TIP3 for TRNT5) is in `main` or in the lane. **TRNT2 and TRNT6 truly need nothing of part 48**, nor do the first three building steps of TRNT4 (places).
6. `docs/design/part-15.md` lines 64 and 65 leave recurring invoices "to a workflow". A workflow cannot prove one invoice per period; this engine replaces that remark.
