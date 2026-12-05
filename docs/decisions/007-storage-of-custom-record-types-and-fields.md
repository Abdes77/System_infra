# 007. How custom record types and custom fields are physically stored

- **Status:** accepted, 5 December 2026
- **Reversibility:** very hard. Every feature reads and writes through this. The design therefore puts an abstraction in front of the storage so the *physical* form can change per record type without the rest of the platform noticing.
- **Covers:** Part 4 point 5 of the brief.

## In plain language

Clients and staff will invent new kinds of records (a "Project", an "Inspection") and add fields to existing ones, without a programmer. The platform must store that data so it can be listed, filtered, sorted, totalled, protected by permissions and trusted for money.

The choice: **custom data is stored as a flexible document (JSONB) inside one shared `records` table, with a small set of real, indexed "slot" columns for the fields a tenant marks as searchable or sortable. Money-critical documents (invoices, ledger entries, stock movements) are ordinary, strictly typed tables written by programmers, with a JSONB column for the tenant's custom fields. One component, the record engine, hides the difference**, and a very large custom record type can later be promoted to its own real table without changing anything built on top.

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
2. **Custom record types** are rows in the generic `records` table: common system columns (`tenant_id`, `record_type_id`, `id`, owner, org unit, legal entity, status, number, timestamps, `version`), a `data jsonb` document holding the fields, and a search column. **The first business module, CRM, is built entirely this way**, which proves the engine on real use.

Both kinds are described by the same metadata (record type, fields, relations) and are read and written **only through the record engine**. The engine turns a declarative query ("deals where stage is Won and amount > 10,000, newest first, page 2") into SQL, mapping each field to wherever it physically lives: a column, a path inside the JSONB document, or a slot.

### Making custom fields fast: slots

- The `records` table has a fixed set of typed, initially empty **slot columns**: 10 text/reference, 10 numeric, 6 date-time. Each slot has one shared partial index starting with `(tenant_id, record_type_id)`.
- When an admin marks a field **indexed** (needed for fast filter, sort, uniqueness or as a KPI date/dimension on large data), the platform assigns it a free slot of the right type and a background job copies existing values in. From then on the engine writes the value to both the document and the slot, and queries use the slot's index.
- **Named limit:** up to 26 indexed custom fields per record type in generic storage. Fields that are not indexed can still be filtered and sorted while the tenant has fewer than about 50,000 rows of that type; above that the engine requires an indexed field in the query. The threshold is deliberately conservative and is a setting, tuned from measurements.
- **Long text is kept apart.** PostgreSQL moves any row larger than about 2 kB out of the main table into side storage, and scanning documents stored that way is several times slower (measured at roughly ten times for large documents: https://www.evanjones.ca/postgres-large-json-performance.html). Long text, rich text and other bulky field types are therefore stored in a second column, `data_long`, so that the main `data` document stays small and fast to scan. Fields in `data_long` can be searched through the search index but not filtered or sorted.
- Slots are **added in the scale phase**, not in phase 1: adding nullable columns and indexes to an existing table is cheap in PostgreSQL. What must exist from day one is the engine's field-to-storage mapping.

### Integrity for custom records

- **Validation** on every write from the field metadata (type, required, allowed values, validation formulas), in the record engine, in the same transaction.
- **Uniqueness** through a side table `record_unique_keys (tenant_id, field_id, value)` with a real unique constraint.
- **Relations** through a side table `record_links` with real foreign keys, giving reverse lookups and a rule for deletes (block, clear, or cascade).
- **Money** is stored as exact decimals with a currency code, never as floating-point numbers.
- **Concurrency** through a `version` number on every record: an update that was based on a stale version is merged field by field when the changes do not overlap, and rejected otherwise.
- **History**: every change appends to `record_versions`; nothing is silently overwritten.
- **Physical mapping is not versioned with configuration.** Which slot a field uses is kept in a durable `field_storage` table, so publishing or rolling back configuration never moves or loses data. Removing a field hides it; data is purged only by a separate, explicit action.

### Computed fields, reports and KPIs

- Formulas that depend only on the record and its direct relations are **calculated at write time and stored**, so they can be indexed, filtered and totalled like any other field. Formulas that depend on "now" or on the current user are calculated when read and cannot be indexed.
- Aggregates run as SQL over stored values with the same tenant and permission conditions. For large types, rollup tables are added (decision 008).

### Escape hatch: promotion

A record type's metadata includes its **storage mode**: `generic` or `dedicated_table`. A staff action can promote a custom type to a real table with real columns and indexes, copy the data and flip the mode. The engine compiles the same queries against the new table. This is expected to be rare and is primarily for tenants on a dedicated database.

## Test against a worst-case tenant

*Tenant W: 3,000 users, 150 custom record types, 400 custom fields on system types, one custom type with 30 million rows, filters on any of 12 fields, three sort orders, monthly KPI by branch over five years, branch-scoped visibility, cost fields hidden from most roles.*

- 30 million rows of one type is 30–60 GB. W crosses the dedicated-database threshold (decision 008) long before that and lives in its own cell.
- The 12 filter fields and 3 sort fields fit within 26 slots: list pages are index range scans, tens of milliseconds.
- Branch scoping uses the real `org_unit_id` column, which is indexed; the permission condition is part of the same SQL.
- The monthly KPI by branch reads a rollup table: a few hundred rows.
- Hidden cost fields are removed by the record engine before data leaves the server and are refused as filter, sort or aggregate inputs.
- If W needs more than 26 indexed fields or heavier analytics on that one type, the type is promoted to a real table in W's dedicated database.
- 400 custom fields on system types live in each table's `custom` document; the busiest system tables get a smaller slot set by migration when a tenant needs it.

The design holds. The cost is one firm rule and three limits that must be explained to tenants: *indexed fields are limited per type*, *large types need indexed filters*, and *long-text fields cannot be used as filters*.

## Consequences

- No schema changes at run time; publishing configuration is instant and safe to roll back.
- One uniform isolation rule covers all custom data.
- The record engine is the most important piece of core code and must be tested exhaustively, including with generated (property-based) tests.
- Queries on unindexed document fields do not scale past the threshold; this is enforced, not left to chance.

## When to revisit

- More than a few tenants hit the 26-slot limit on the shared database.
- The planner picks poor plans for mixed tenants on the `records` table despite tenant-first indexes: partition `records` by hash of `tenant_id` (a contained change because keys already start with `tenant_id`).
