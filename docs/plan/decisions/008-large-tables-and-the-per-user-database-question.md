# 008. Large tables, and the per-user database question

**Status (7 December 2026): Holds, with changes.** The answer to the owner's question stands; `docs/REQUIREMENTS.md` section 3 points here. The MVP has the first measure only: keys and indexes that start with the tenant, and keyset paging (R8, R28). The rest is roadmap work rather than "from the first day": the guard on unindexed filters and the split into 32 parts (S1), time-split log tables and archiving (S5), more shared databases and dedicated databases (S6), pre-computed totals and a read-only reporting copy (S9), and moving a very large record type to its own table (S10). For speed now, the owner chose a shared index table for filtered fields, added before launch (`docs/DECISIONS.md`, `OWNER:` line on K3; decision 007).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** medium. Indexes, archives and rollups can be added later; the rule that every key starts with `tenant_id` cannot.
- **Covers:** the owner's question in `docs/REQUIREMENTS.md` section 3; reporting and KPI aggregation over large data.

## In plain language

**The direct answer to the owner's question: no. A database per user, tables per user, or tables per group of users would not make long tables faster, and would make the platform slower to operate and easier to break.** What makes a long table fast is that every lookup jumps straight to one tenant's rows through an index, so the size of everybody else's data does not matter. The useful form of "grouping users" already exists in this design: a tenant is the group, a shared database holds a group of tenants, the biggest tables are to be split into 32 parts by tenant (S1), and a very large tenant gets a database to itself.

## Why per-user storage does not help

- **Users of one company share the same data.** A deal, an invoice or a stock movement is read by many colleagues. Splitting by user would mean either copying shared data into every user's database (and keeping the copies consistent) or joining across databases for every screen. Both are slower and far more fragile than one table.
- **An index already does what the owner is hoping for.** An index is a sorted lookup structure, like the index of a book. Every index in this platform starts with `tenant_id`. Finding 50 deals for tenant X in a table of 300 million rows costs about the same as finding them in a table of 300 thousand, because the database walks directly to tenant X's section.
- **Many small tables cost more than one big one.** PostgreSQL keeps internal bookkeeping per table and per index. At hundreds of thousands of tables, planning queries, taking backups, running upgrades and automatic cleanup all degrade. Schema changes would have to be applied tens of thousands of times.
- **Connections do not scale that way.** Each database needs its own connections. Thousands of databases mean thousands of mostly idle connection pools.

## What is used instead, in order

1. **Tenant-first indexes and keyset pagination.** Every query is tenant-scoped and uses an index; lists page by "rows after this one", never by "skip 100,000 rows". Cost: nothing extra. In place in the MVP.
2. **Guardrails in the query engine.** The record engine keeps a periodically refreshed count of how many rows each tenant has in each record type. From 25,000 rows of one type in one tenant it warns and suggests which fields to index, and stops any query on an unindexed field after 2 seconds. From 50,000 rows it refuses to filter or sort on an unindexed field and names the field to index (decision 007). List totals above 10,000 are shown as "10,000+" instead of being counted exactly. This prevents a slow query from ever running for long.
3. **Splitting big tables into parts (partitioning).** *Partitioning* splits one logical table into physical pieces. Two kinds are planned (decision 006); neither is in the MVP. By tenant comes with S1, by time with S5:
   - **By tenant:** `record`, `record_link` and `record_unique_key` are split into 32 parts by a hash of `tenant_id`. Each part's indexes stay small and maintenance runs on parts in parallel.
   - **By time:** append-only tables (record history, the audit log, workflow and webhook logs, email log) are split by month, so old months can be archived to file storage or dropped according to retention rules without touching live data. The change feed is split by day and kept for 14 days.
4. **Pre-computed totals (rollups).** For KPIs on large record types, a background job maintains small summary tables (for example "sum of amount per day, per owner, per branch"). A KPI for any period is then a sum over a few hundred summary rows. A rollup has at most four dimensions and is used only for users whose data scope matches those dimensions; everyone else gets a live query within the guardrails or a refusal (decisions 012 and 022). Built when the first record type crosses the threshold, not before (S9).
5. **Read replicas for heavy reports.** A read replica is a continuously updated copy of the database used only for reading. Long reports and exports run there with strict time limits, so they cannot slow down people who are working.
6. **More shared databases.** When a shared database approaches about 1 TB or 2,000 tenants, new tenants are placed in a new shared database in the same region, served by the same API and worker processes. This is the platform's horizontal scaling mechanism and uses the same routing as regions.
7. **A dedicated database for a tenant** (see below).
8. **A separate reporting store** (a column-oriented analytics database such as ClickHouse). Deferred. It adds a second copy of the data in which isolation and permissions must be enforced again. It is justified only if rollups plus a read replica cannot meet the report-time budget for ad-hoc analysis over more than roughly 50 million rows in one tenant.

## When and how a tenant moves to a dedicated database

**When** (any one of):
- contractual or regulatory requirement, or the tenant buys the option;
- the tenant holds more than about 50 GB or 100 million rows;
- the tenant alone uses more than about 25 % of a shared database's capacity for a sustained week;
- the tenant needs a region or a restore/retention policy that differs from the shared database;
- one of its custom record types passes the generic-storage ceiling of roughly one to five million rows and should be promoted to a real table (decision 007).

**How:** the tenant-move procedure of decision 006, started when the trigger is reached and not long after: moving 50 GB is routine, moving 500 GB is a project. The dedicated database has the same schema, the same code and the same row-level security, and is served by the same regional API and worker processes. Because it holds one tenant, staff may additionally *promote* a very large custom record type to its own real table with ordinary columns and indexes (decision 007), which removes the remaining performance ceiling.

## Consequences

- No design work is spent on per-user or per-tenant schemas.
- Rollups and a reporting store are named, deferred components with measurable triggers, so they are not built speculatively.
- The platform must keep per-tenant row counts and sizes; this doubles as the usage metering the admin app needs.
- Tables split into parts need more careful schema changes (an index is built part by part). The migration tooling and its automated checks handle this (decision 004).
- The honest ceiling for one custom record type in generic storage is roughly one to five million rows per tenant (decision 007). The figure is replaced by a measurement in S1.

## When to revisit

- Rollup maintenance lags by more than a few minutes for many tenants.
- More than a handful of tenants need ad-hoc analytics over tens of millions of rows: evaluate the reporting store.
