# 007. How custom record types and custom fields are physically stored

**Status (7 December 2026): Superseded in part.** Built: custom values in a JSON column, `data`, of one shared table, `tenant.records`, keyed by permanent field ids, with system values as real columns; a storage setting per record type, `json` or `table`, where a `table` type lives in a typed table made by a migration (today only the sample `tenant.rt_sample`); and one resolver, `fieldSql`, that turns every field into SQL (R35, R36; `docs/contracts/records.md`; `docs/ARCHITECTURE.md` section 6). The slot columns were not built, and the `indexed` flag has no effect yet. For speed, the owner chose a shared index table for filtered fields (tenant, type, field, value, record), added before launch so that a filtered, sorted list over 2,000,000 records answers within 300 ms at p95; the MVP measured about 570 ms without it (`docs/DECISIONS.md`, `OWNER:` line on K3; `docs/REQUIREMENTS.md` section 14, D2). Whether slots still follow is for roadmap group S1 (`docs/plan/ROADMAP.md`). Also changed: money is whole minor units with a currency code (R43), and a save based on a stale version is refused (R23), not merged; the field-by-field merge is roadmap group F1. Not built yet: the guard on unindexed filters, long text in its own column and the 32 parts (S1), moving a large type to its own table, which the owner decided is automatic, with at most one click from staff (S10; D2), uniqueness, relations, history and repeat-safe saves (F1), computed fields (F4), and erasing one person's history (F12).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** very hard. Every feature reads and writes through this. The design therefore puts an abstraction in front of the storage so the *physical* form can change per record type without the rest of the platform noticing.
- **Covers:** custom record types and custom fields (`docs/REQUIREMENTS.md` section 4).

## In plain language

Clients and staff will invent new kinds of records (a "Project", an "Inspection") and add fields to existing ones, without a programmer. The platform must store that data so it can be listed, filtered, sorted, totalled, protected by permissions and trusted for money.

The choice: **custom data is stored as a flexible document (JSONB) inside one shared `record` table, with a small set of real, indexed "slot" columns for the fields a tenant marks as searchable or sortable. Money-critical documents (invoices, ledger entries, stock movements) are ordinary, strictly typed tables written by programmers, with a JSONB column for the tenant's custom fields. One component, the record engine, hides the difference**, and a very large custom record type can later be promoted to its own real table without changing anything built on top. The slots were not built: the MVP uses the JSON column and typed tables, and adds a shared index table for filtered fields (Status above).

This storage is comfortable up to **roughly one to five million rows of one record type in one tenant**. Beyond that, the type is promoted to a real table. That ceiling is stated here on purpose: the first draft claimed more than the design can promise.

*JSONB* is PostgreSQL's format for storing a structured document inside a single column.

## Options considered

| Option | How it works | Why not (as the main choice) |
| --- | --- | --- |
| **A. A real table per custom record type per tenant** (as Odoo, ERPNext and Twenty do) | The platform runs `CREATE TABLE` / `ALTER TABLE` when a tenant edits its model | Best raw speed, but those products give each customer its own database or schema. In a shared database, 5,000 tenants × dozens of types means hundreds of thousands of tables: catalogue bloat, slow planning and backups, schema changes that lock tables during working hours, and one uniform security rule becomes thousands. |
| **B. Entity-attribute-value (EAV)** | One row per field value | A record with 30 fields becomes 30 rows; hundreds of millions of records become billions of rows; every filter on two fields is a self-join. Weak integrity. |
| **C. JSONB only** | One row per record, all fields in one document | Simple and flexible, and fast enough while a tenant has up to some tens of thousands of rows of a type. Beyond that, range filters and sorting on document fields cannot use an ordinary index without creating one index per tenant per field, which brings back the "too many objects" problem. |
| **D. Fixed "flex" columns** (the Salesforce approach) | One wide table with generic typed columns; metadata maps each field to a column | Proven at very large scale, but everything depends on slot management, and wide rows of mostly empty columns are awkward. |
| **E. C + a limited form of D + an escape hatch to A** | JSONB as the store of record, typed slot columns only for fields marked indexed, promotion to a real table for the rare huge type | **Chosen.** |

## Decision

### Two kinds of record type, one interface

1. **System record types** are real PostgreSQL tables defined in code and migrations. A record type is made a system type **only** if it needs database-enforced financial integrity (invoices, payments, journal entries, stock ledger) or will hold extreme volumes. Each has typed columns, constraints, and a `custom jsonb` column for tenant-defined fields.
2. **Custom record types** are rows in the generic `record` table: common system columns (`tenant_id`, `record_type_id`, `id`, owner, org unit, legal entity, status, number, timestamps, `version`), a `data jsonb` document holding the fields, and a search column. **The first business module, CRM, is built entirely this way**, which proves the engine on real use.

Both kinds are described by the same metadata (record type, fields, relations) and are read and written **only through the record engine**. The engine turns a declarative query ("deals where stage is Won and amount > 10,000, newest first, page 2") into SQL, mapping each field to wherever it physically lives: a column, a path inside the JSONB document, or a slot.

### The table is split into 32 parts from the first day

`record` and its side tables `record_link` and `record_unique_key` are to be split into 32 physical parts by a hash of `tenant_id` (decision 006; not built in the MVP, now S1). A tenant's rows always sit in one part, so each part's indexes are about one thirty-second of the size, routine database maintenance works on parts in parallel, and nobody ever has to split a terabyte-sized table while customers are working. The combination of the 32 parts, row-level security and the connection pooler is measured on the real host in S1.

### Making custom fields fast: slots

- The `record` table has a fixed set of typed **slot columns**: 10 text/reference (`k1…k10`), 10 numeric (`n1…n10`), 6 date-time (`d1…d6`). **The columns and their indexes were to be created, empty, before any data; the MVP did not create them (Status above).** An empty slot costs nothing: each slot's index only contains rows where that slot is filled.
- Each slot index is `(tenant_id, record_type_id, slot, id)`, limited to rows that are not deleted. The trailing `id` makes "next page" exact (keyset pagination, decision 008).
- A small fixed set of combined indexes serves the commonest lists without using a slot: by status, by owner and by org unit, each ordered by creation time.
- When an admin marks a field **indexed** (needed for fast filtering, sorting, or as a KPI date or dimension on large data), the platform assigns it a free slot of the right type and a background job copies existing values in. This makes the publish a "needs a data job" publish (decision 009). From then on the engine writes the value to both the document and the slot.
- **Indexing is not free.** Every indexed field adds one index entry to every save of that record type. The builder shows how many indexed fields a type has and advises indexing only what lists actually filter or sort by.
- **Long text is kept apart.** PostgreSQL moves any row larger than about 2 kB out of the main table into side storage, and scanning documents stored that way is several times slower (measured at roughly ten times for large documents: https://www.evanjones.ca/postgres-large-json-performance.html). Long text, rich text and other bulky field types are therefore stored in a second column, `data_long`, so that the main `data` document stays small and fast to scan. Fields in `data_long` can be searched through the search index but not filtered or sorted.

### What is and is not promised for lists on large record types

| Situation | Behaviour |
| --- | --- |
| Fewer than 25,000 rows of the type in the tenant | Any field can be filtered and sorted. No indexing needed. |
| 25,000 to 50,000 rows | Still works. The builder and the API warn and name the fields worth indexing. Queries on unindexed fields are stopped after 2 seconds. |
| More than 50,000 rows | A filter or sort on an unindexed field is refused, with a message naming the field to index. |
| Indexed filter, sorted by the same field or by creation time | Fast at any size within the ceiling: the database walks one index. |
| Several indexed filters at once, or a sort on a different indexed field | Fast when the most selective filter narrows the result to about 10,000 rows or fewer. Otherwise stopped after 2 seconds with advice. This is the honest limit of one index per field. |
| A type that needs many filter and sort combinations over millions of rows | Promote it to a real table with indexes made for those combinations (below). |

Row counts per type and tenant are refreshed periodically, not counted on every request. List totals above 10,000 are shown as "10,000+".

**Named limits:** 26 indexed custom fields per record type (only if S1 builds slots: with the shared index table added before launch, `docs/DECISIONS.md` `OWNER:` line on K3, an indexed field is one whose values are also written to that table as tenant, type, field, value and record, and the 26 slots do not apply); indexed filters required on large types; long text not filterable; about one to five million rows per type before promotion.

### Integrity for custom records

- **Validation** on every write from the field metadata (type, required, allowed values, validation formulas), in the record engine, in the same transaction.
- **Uniqueness** through the side table `record_unique_key (tenant_id, field_id, value)` with a real unique constraint. It does not use a slot. Deleting a record frees its key; restoring it checks the key again.
- **Relations** through the side table `record_link`. Links between two custom records are guarded by real foreign keys, with a rule for deletes (block, clear, or cascade). Links between a custom record and a strictly typed document cannot be guarded by one generic database rule; they are checked by the record engine on every write and by a nightly consistency job that reports any dangling link.
- **Money** is never a floating-point number. It is stored as whole minor units (for example cents) with a currency code, in the JSON document and in typed tables alike (R43; `docs/contracts/records.md` section 2). This record first planned a decimal written as text, and PostgreSQL's `numeric` in slots and typed tables.
- **Dates:** a calendar date (an invoice date, a birthday) is its own type with no time zone, distinct from a moment in time.
- **Concurrency** through a `version` number on every record: in the MVP an update based on a stale version is refused with a conflict reply (R23). This record planned to merge it field by field when the changes do not overlap; that merge is roadmap group F1.
- **Repeat-safe commands:** the result of every named command is remembered under its idempotency key in `command_log`, so a request sent twice returns the first answer instead of acting twice.
- **History**: every change appends to `record_version`; nothing is silently overwritten.
- **Erasing one person's data** (a GDPR request) without destroying history: the history of fields tagged `personal` is encrypted with a key kept per record (`record_key`). Destroying that key makes those history entries permanently unreadable while the rest of the audit trail stays intact (decision 025).
- **Physical mapping is not versioned with configuration.** Which slot a field uses is kept in a durable `field_storage` table, so publishing or rolling back configuration never moves or loses data. Removing a field hides it; data is purged only by a separate, explicit action.

### What one save writes

The record row, the index entries of its filled slots, one history row, one change-feed row and one outbox row. Nothing else happens inside the save. The amount written per save is measured in S1 and has a budget, because it decides database cost at scale.

### Computed fields, reports and KPIs

- Formulas that depend only on the record's own fields are **calculated at write time and stored**, so they can be indexed, filtered and totalled like any other field.
- Formulas that read other records are calculated when read, with the reader's permissions, unless the builder explicitly declares them stored; a stored one is recomputed by a background job when its inputs change (decision 017).
- Formulas that depend on "now" or on the current user are always calculated when read and cannot be indexed.
- Aggregates run as SQL over stored values with the same tenant and permission conditions. For large types, rollup tables are added (decisions 008 and 022).

### Escape hatch: promotion

A record type's metadata includes its **storage mode**: `generic` or `dedicated_table` (built as the storage setting `json` or `table`, R36). A custom type can be promoted to a real table with real columns and indexes, the data copied and the mode flipped. The owner decided this is automatic (`docs/REQUIREMENTS.md` section 14, D2): the platform detects a type nearing the ceiling, creates its table through a generated, additive migration and copies the data, and staff confirm the switch with at most one click (roadmap group S10). The engine compiles the same queries against the new table. This is the answer for any type that outgrows the ceiling, and it is expected mainly for tenants on a dedicated database, where one tenant's tables do not multiply across thousands of tenants.

## Test against a worst-case tenant

*Tenant W: 3,000 users, 150 custom record types, 400 custom fields on system types, one custom type with 30 million rows, filters on any of 12 fields, three sort orders, monthly KPI by branch over five years, branch-scoped visibility, cost fields hidden from most roles.*

- W crosses the dedicated-database threshold (about 50 GB, decision 008) long before 30 million rows and is moved to its own database.
- **The 30-million-row type does not stay in generic storage.** It passes the ceiling at a few million rows and is promoted to a real table in W's database, with combined indexes for its 12 filters and three sort orders. In generic storage those combinations would not all be fast; this is the limit named in the table above.
- W's other 149 types stay generic and behave as described.
- Branch scoping uses the real `org_unit_id` column, which is indexed; the permission condition is part of the same SQL.
- The monthly KPI by branch reads a rollup table (a few hundred rows), which is allowed because W's branch scope matches the rollup's dimensions (decision 022).
- Hidden cost fields are removed by the record engine before data leaves the server, are refused as filter, sort or aggregate inputs, and are kept out of search and history views (decision 012; in the MVP's search, a match found only through a hidden field is dropped).
- 400 custom fields on system types live in each table's `custom` document; the busiest system tables get a smaller slot set by migration when a tenant needs it.

The design holds for W, with one automatic promotion (at most one staff click) and with W on a dedicated database. It would **not** hold if W stayed in the shared database with that one type in generic storage.

**A second test is run for real in S1:** a synthetic shared database with 2,000 tenants of mixed sizes and several hundred million rows in `record`, measuring list and save times, the amount written per save and maintenance behaviour. The numbers in this record are estimates until that test replaces them. The MVP measured a smaller case (K3: one tenant with 2,000,000 records of one type among 1,000 small tenants, on local PostgreSQL): a filtered, sorted list page took about 570 ms at p95 against a 300 ms target (`docs/KPI_LOG.md`).

## Consequences

- No schema changes at run time. Publishing configuration never alters tables; a publish that needs existing data to be copied or checked says so and runs a background job first (decision 009).
- One uniform isolation rule covers all custom data.
- The record engine is the most important piece of core code and must be tested exhaustively, including with generated (property-based) tests.
- Queries on unindexed document fields do not scale past the threshold; this is enforced, not left to chance.
- Four limits must be explained to tenants: *indexed fields are limited per type* (only if S1 builds slots, see "Named limits"), *large types need indexed filters*, *long-text fields cannot be used as filters*, and *very large types are moved to their own table automatically, with at most one click from staff*.

## When to revisit

- More than a few tenants hit the 26-slot limit on the shared database (only if S1 builds slots; the shared index table added before launch has no slots).
- The S1 test shows the ceiling is lower than one million rows per type, or the amount written per save is over budget: reduce what each save writes (for example history only for changed fields above a size) before building further.
- Promotions become frequent on shared databases: allow promoted tables there for selected tenants, with a cap.
