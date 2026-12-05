# 008. Large tables, and the per-user database question

- **Status:** accepted, 5 December 2026
- **Reversibility:** medium. Indexes, archives and rollups can be added later; the rule that every key starts with `tenant_id` cannot.
- **Covers:** Part 4 point 4 of the brief; reporting and KPI aggregation over large data.

## In plain language

**The direct answer to the owner's question: no. A database per user, tables per user, or tables per group of users would not make long tables faster, and would make the platform slower to operate and easier to break.** What makes a long table fast is that every lookup jumps straight to one tenant's rows through an index, so the size of everybody else's data does not matter. The useful form of "grouping users" already exists in this design: a tenant is the group, a cell is a group of tenants, and a very large tenant gets a database to itself.

## Why per-user storage does not help

- **Users of one company share the same data.** A deal, an invoice or a stock movement is read by many colleagues. Splitting by user would mean either copying shared data into every user's database (and keeping the copies consistent) or joining across databases for every screen. Both are slower and far more fragile than one table.
- **An index already does what the owner is hoping for.** An index is a sorted lookup structure, like the index of a book. Every index in this platform starts with `tenant_id`. Finding 50 deals for tenant X in a table of 300 million rows costs about the same as finding them in a table of 300 thousand, because the database walks directly to tenant X's section.
- **Many small tables cost more than one big one.** PostgreSQL keeps internal bookkeeping per table and per index. At hundreds of thousands of tables, planning queries, taking backups, running upgrades and automatic cleanup all degrade. Schema changes would have to be applied tens of thousands of times.
- **Connections do not scale that way.** Each database needs its own connections. Thousands of databases mean thousands of mostly idle connection pools.

## What is used instead, in order

1. **Tenant-first indexes and keyset pagination.** Every query is tenant-scoped and uses an index; lists page by "rows after this one", never by "skip 100,000 rows". Cost: nothing extra. In place from phase 1.
2. **Guardrails in the query engine.** The record engine knows roughly how many rows each tenant has in each record type. Past a threshold (default 50,000 rows of one type in one tenant) it refuses to filter or sort on a field that is not indexed and tells the admin to mark the field as indexed (decision 007). This prevents a slow query from ever being issued.
3. **Time partitioning for append-only logs.** *Partitioning* splits one logical table into physical pieces. The audit log, record history, change feed and usage events are split by month, so old months can be archived to file storage or dropped according to each tenant's retention policy without touching live data. Business tables are **not** partitioned in v1.
4. **Pre-computed totals (rollups).** For KPIs on large record types, a background job maintains small summary tables (for example "sum of amount per day, per owner, per branch"). A KPI for any period is then a sum over a few hundred summary rows. Built when the first record type crosses the threshold, not before.
5. **Read replicas for heavy reports.** A read replica is a continuously updated copy of the database used only for reading. Long reports and exports run there with strict time limits, so they cannot slow down people who are working.
6. **More cells.** When a shared database approaches about 1 TB or 2,000 tenants, new tenants are placed in a new cell. This is the platform's horizontal scaling mechanism and uses the same routing as regions.
7. **A dedicated database for a tenant** (see below).
8. **A separate reporting store** (a column-oriented analytics database such as ClickHouse). Deferred. It adds a second copy of the data in which isolation and permissions must be enforced again. It is justified only if rollups plus a read replica cannot meet the report-time budget for ad-hoc analysis over more than roughly 50 million rows in one tenant.

## When and how a tenant moves to a dedicated database

**When** (any one of):
- contractual or regulatory requirement, or the tenant buys the option;
- the tenant holds more than about 50 GB or 100 million rows;
- the tenant alone uses more than about 25 % of a shared cell's database capacity for a sustained week;
- the tenant needs a region or a restore/retention policy that differs from the shared cell.

**How:** the tenant-move procedure of decision 006. The dedicated database has the same schema, the same code and the same row-level security. Because it holds one tenant, staff may additionally *promote* a very large custom record type to its own real table with ordinary columns and indexes (decision 007), which removes the remaining performance ceiling.

## Consequences

- No design work is spent on per-user or per-tenant schemas.
- Rollups and a reporting store are named, deferred components with measurable triggers, so they are not built speculatively.
- The platform must keep per-tenant row counts and sizes; this doubles as the usage metering the admin app needs.

## When to revisit

- Rollup maintenance lags by more than a few minutes for many tenants.
- More than a handful of tenants need ad-hoc analytics over tens of millions of rows: evaluate the reporting store.
