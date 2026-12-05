# 022. Search, reports and KPI aggregation

- **Status:** accepted, 5 December 2026
- **Reversibility:** easy to medium. Both sit behind the record engine; an outside engine can be added later without changing blocks.
- **Covers:** search; reporting and KPI aggregation over large data.

## In plain language

Search and reports both stay **inside the main PostgreSQL database** for v1. The deciding reason is safety rather than speed: anything copied into a separate search or analytics product must have tenant isolation and every permission rule rebuilt and kept in step there. Inside PostgreSQL, search and reports pass through the record engine like any other query, so they are correct by construction.

## Options considered (facts checked 5 December 2026)

### Search

| Option | Finding | Verdict |
| --- | --- | --- |
| **PostgreSQL full-text search + trigram matching** | Built in. Arabic word stemming has been included since PostgreSQL 12 (https://www.postgresql.org/docs/release/12.0/). The `btree_gin` extension lets one index combine `tenant_id` with the text index (https://www.postgresql.org/docs/current/btree-gin.html). Both extensions are available on the chosen host (https://neon.com/docs/extensions/pg-extensions). | **Chosen** |
| Neon's `pg_search` / `lakebase_text` | `pg_search` was retired on Neon in September 2026; the replacement is specific to that vendor. https://neon.com/docs/extensions/migrate-pg-search-to-lakebase-text | Rejected: lock-in, churn |
| Typesense Cloud, Meilisearch Cloud | Good products with per-tenant scoped keys, EU regions. A second copy of the data; field-level permissions would have to be re-implemented. https://cloud.typesense.org/pricing , https://www.meilisearch.com/pricing | Deferred |
| Algolia | About $20,000/month at 50 million records on list prices. https://www.algolia.com/pricing | Rejected |

### Reporting store

| Option | Finding | Verdict |
| --- | --- | --- |
| **PostgreSQL: tenant-first indexes, rollup tables, read replica** | No new component. Read replicas on the chosen host are billed as compute only. https://neon.com/pricing | **Chosen** |
| Column store inside PostgreSQL (`pg_duckdb`, `pg_mooncake`) | Deprecated on Neon on 1 December 2026. https://neon.com/blog/pg-mooncake-is-gone-long-live-mooncake | Rejected |
| ClickHouse Cloud with change-data-capture from PostgreSQL | Generally available, EU and Canadian regions, supports the chosen host as a source; isolation by row policies. https://clickhouse.com/docs/integrations/clickpipes/postgres | The named future option |
| MotherDuck, Tinybird, Tiger Cloud | Viable; no advantage over ClickHouse for this case. | Not pursued |

## Decision

### Search

- Every record has a `search` column built from the fields its record type marks as searchable, with field weights (title above body).
- **Global search** (the search box) and **in-list search** both run through the record engine: tenant condition, row scope and field mask apply. A field the user may not see is not searched for that user.
- Typing-as-you-go and tolerance for typos use trigram matching on titles and numbers.
- Each tenant sets a default text-search language; mixed-language tenants use the language-neutral configuration.
- Attachments' text content is not searched in v1.

### Reports and KPIs

- A **report** is a page of report blocks (table, pivot, chart, KPI) with parameters (period, entity, branch). It renders on screen and, through the print pipeline, to PDF (decision 021). Export to spreadsheet is a separate, audited action.
- A **KPI block** declares a measure (count, sum, average of a field), a date field, a period ("this month", "last 12 months", any custom range), optional grouping and filters. It becomes one aggregate query through the record engine.
- **Small and medium data:** the aggregate runs live against the primary database with an index on the date field. Results are cached briefly per user scope.
- **Large data** (a record type past the guardrail threshold, decision 008): the metric is backed by a **rollup table** maintained by a background job from the outbox: one row per metric, day and combination of grouping values, including the owner and org unit so that "only my branch" still filters correctly. If a permission rule cannot be mapped onto the rollup's grouping columns, the engine falls back to the live query with a time limit and tells the builder.
- **Heavy reports and exports** run as background jobs on a **read replica** with a strict time limit, and deliver a file with a notification. They cannot slow interactive users.
- **Budgets:** KPI on screen under 500 ms; interactive report under 3 seconds; anything slower becomes a background job by design.

### Triggers for adding more

| Signal | Step |
| --- | --- |
| Global search p95 above 500 ms, or users complain about relevance | Add Typesense Cloud as an index fed from the outbox; results are still re-checked through the record engine before display |
| Tenants need ad-hoc analysis over more than ~50 million rows that rollups cannot serve | Add ClickHouse Cloud fed by change-data-capture, with tenant row policies, for the analytics blocks only |

## Consequences

- No second copy of tenant data to secure, back up, export and delete.
- Search quality is good, not best-in-class: no semantic ranking, limited typo tolerance on long text.
- Rollups must be designed per metric; they are created by configuration, not by hand, but they do add background load.

## When to revisit

The triggers above. Also when the AI layer adds semantic search over records and documents: that uses `pgvector` in the same database (decision 023) and should be evaluated together with search.
