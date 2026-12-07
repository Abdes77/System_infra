# 022. Search, reports and KPI aggregation

**Status (7 December 2026): Superseded in part** (the search design; the rest holds). Search and reports stay inside PostgreSQL and pass through the record store, as decided. The search the MVP built (extra `records.search`, part of the paid plan, R63; `docs/DECISIONS.md`, S099; `docs/ARCHITECTURE.md` §3 and §10) works differently from the design below: a separate `search_index` table (tenant, type, record, word list in the `simple` configuration) is kept up to date in the record's own change and holds **every** text, long text, email, phone and URL field, hidden ones included; every match is then tested again on the values the searching user may see, and a match found only in a hidden field is dropped (`docs/contracts/permissions.md` §5.2). Results are ordered by a score computed from visible values only, at most 50; every word is matched as a prefix; there is no typo tolerance and no per-tenant language. So the rule "sensitive fields never enter the shared index", and the refusal at publish that goes with it, are replaced by that re-test. Not built: the guard on large record types and capped counts (roadmap group S1), the shared short cache for totals (S3), rollups and the reporting copy (S9), report pages (F7) and the visual query builder (F8); the MVP refreshes visible lists and totals by polling every 30 seconds (R24). Before launch the owner decided to add a shared index table for filtered fields, so that a filtered, sorted list over 2,000,000 records answers within 300 ms at p95 (`docs/DECISIONS.md`, `OWNER:` lines; `docs/REQUIREMENTS.md` section 14, D2).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** easy to medium. Both sit behind the record engine; an outside engine can be added later without changing blocks.
- **Covers:** search; reporting and KPI aggregation over large data; the visual query builder.

## In plain language

Search and reports both stay **inside the main PostgreSQL database** for v1. The deciding reason is safety rather than speed: anything copied into a separate search or analytics product must have tenant isolation and every permission rule rebuilt and kept in step there. Inside PostgreSQL, search and reports pass through the record engine (the one piece of code that reads and writes business data and applies permissions) like any other query.

Three limits are stated up front, because they are the price of keeping this safe and fast:

1. **Free-text search never reveals a hidden value.** In the MVP every match is tested again on the fields the user may see, so a match found only in a hidden field is dropped (see the status). This record had proposed instead to leave such fields out of the shared search index. Hidden fields can still be filtered exactly by people who may see them.
2. **Large lists must be filtered on indexed fields.** Past a stated size the platform first warns, then limits how long an unindexed query may run, then refuses it and names the field to index.
3. **Totals on screen can be up to a minute old,** and very large lists show "10,000+" instead of an exact count.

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
| **PostgreSQL: tenant-first indexes, rollup tables, read-only copy** | No new component. Read-only copies (replicas) on the chosen host are billed as compute only. https://neon.com/pricing | **Chosen** |
| Column store inside PostgreSQL (`pg_duckdb`, `pg_mooncake`) | Deprecated on Neon on 1 December 2026. https://neon.com/blog/pg-mooncake-is-gone-long-live-mooncake | Rejected |
| ClickHouse Cloud with change-data-capture from PostgreSQL | Generally available, EU and Canadian regions, supports the chosen host as a source; isolation by row policies. https://clickhouse.com/docs/integrations/clickpipes/postgres | The named future option |
| MotherDuck, Tinybird, Tiger Cloud | Viable; no advantage over ClickHouse for this case. | Not pursued |

### How tenants build queries

| Option | Finding | Verdict |
| --- | --- | --- |
| Let tenants write SQL | Most flexible. Every statement would have to be parsed and rewritten to apply tenant isolation, row scopes and field rules; one mistake is a data leak. | Rejected for tenants, permanently |
| **A visual query builder that produces a saved-query object** | The user picks from lists; the result is the same structured object the API already accepts, so one enforcement path covers screens, API and reports. | **Chosen** |
| Embed an outside reporting product (Metabase, Superset) | A second place where permissions must be re-implemented, and a second sign-in surface. | Rejected for v1 |

## Decision

### Search

*The design as decided on 5 December 2026. The MVP's search replaced its exclusion rule with a re-test of every match (see the status at the top).*

- Every row of the generic `record` table has a `search` column (a *search vector*: a pre-processed list of the words in the record) built from the fields its record type marks as searchable, with field weights (title above body).
- **Sensitive fields never enter the shared search vector.** A field is excluded if it carries a classification tag (`personal`, `financial`, `secret`, or one the tenant defined) or if any role hides it. The reason: one search column is shared by everyone in the tenant, so a hidden value inside it could be detected by searching for it, even though it is never displayed. **Publishing a configuration that marks such a field as searchable is refused** with a message naming the field. A user who may see the field can still filter on it exactly ("equals", "starts with") through the normal field filter, which is permission-checked field by field.
- **Global search** (the search box) and **in-list search** both run through the record engine: the tenant condition and the user's row scope apply to the results, and the snippet shown under each result is built only from fields that user may see.
- Typing-as-you-go and tolerance for typos use trigram matching (comparison by three-letter fragments) on titles and numbers.
- Each tenant sets a default text-search language; mixed-language tenants use the language-neutral configuration.
- Attachments' text content is not searched in v1.

### The guard on large record types

A filter or sort on a field that has no index forces the database to read every row of that type. That is harmless on small data and ruinous on large data, so the record engine applies one rule everywhere (lists, API, reports, search refinements, AI tools):

| Rows of one record type in one tenant | What happens to a filter or sort on an unindexed field |
| --- | --- |
| Under 25,000 | Runs normally |
| 25,000 to 50,000 | Runs, limited to 2 seconds. The builder and the API response carry a warning that names the field and suggests marking it "indexed" (decision 007) |
| 50,000 and above | Refused, with a message that names the field to index |

- **Row counts per type are maintained periodically** by a background job, not counted live, so applying the guard costs nothing per request. A type can therefore pass a threshold a little before the guard notices; the 2-second limit covers that gap.
- **List totals are capped.** A list shows an exact total up to 10,000 rows and "10,000+" beyond that, because exact counts on large filtered lists are among the most expensive queries there are. Reports that need an exact total ask for it explicitly and run as aggregates (below).
- The generic store itself has a ceiling of roughly 1 to 5 million rows per record type per tenant; beyond that the type is promoted to a real table of its own (decision 007).

### Reports and KPIs

- A **report** is a page of report blocks (table, pivot, chart, KPI) with parameters (period, entity, branch). It renders on screen and, through the print pipeline, to PDF (decision 021). Export to spreadsheet is a separate, audited action.
- A **KPI block** declares a measure (count, sum, average of a field), a date field, a period ("this month", "last 12 months", any custom range), optional grouping and filters. It becomes one aggregate query through the record engine. A user who may not see the measured field gets no figure, not a masked one.
- **Refresh and sharing.** An aggregate on screen refreshes at most once a minute, however many changes arrive in between. Results are kept in a short server-side cache (at most 60 seconds) keyed by tenant + query + permission scope, so fifty people with the same rights looking at the same dashboard cause one query, while people with different rights never share a result. A figure on screen can therefore be up to a minute old; the block shows when it was computed.
- **Small and medium data:** the aggregate runs live against the main database with an index on the date field.
- **Large data** (a record type past the 50,000-row guard): the metric is backed by a **rollup table** (pre-computed totals) maintained by a background job from the outbox: one row per metric, day and combination of dimension values. Rules:
  - A rollup has **at most 4 dimensions** (for example org unit, owner, status, product group). More would multiply the number of stored rows beyond the saving.
  - A rollup is used for a user **only when that user's row scope maps exactly onto the rollup's dimensions** ("my own records" needs the owner dimension; "my branch and below" needs the org-unit dimension) **and the measured field is visible to them**.
  - Otherwise the query runs live inside the guard above, or is refused with a message to the person who built the page. The platform never answers from a rollup that is only approximately right for the user's permissions.
  - Row scopes written as free conditions on arbitrary fields cannot be mapped to dimensions. On large record types, KPI blocks therefore accept only the mappable scope shapes; the builder says so when the page is designed, not when a user opens it.
- **Heavy reports and exports** run as background jobs with a strict time limit and deliver a file with a notification. Each tenant has a cap on simultaneous database work (decision 006), so one tenant's reports cannot crowd out others. With roadmap group S9 these jobs read from a **read-only reporting copy** of the database; until then they run on the main database inside the same limits.
- **Budgets:** KPI on screen under 500 ms; interactive report under 3 seconds; anything slower becomes a background job by design.
- Rollups and the reporting copy are roadmap group S9, built when their triggers are reached. The guard and capped counts are part of S1 and the shared aggregate cache part of S3; none of them is in the MVP, which refreshes visible lists and totals by polling every 30 seconds (R24).

### The visual query builder (roadmap group F8)

Tenant admins and staff build their own lists, charts and KPIs without writing queries. The user picks a record type, the fields to show, filters, grouping and a chart type from lists. The result is a **saved-query object**: the same structured description that the API's query endpoint accepts and that views and KPI blocks already use.

- There is **no free SQL anywhere for tenants**, in the builder, the API, formulas or reports.
- The builder only offers what the guard allows: on a large type it marks unindexed fields and explains how to index them.
- A saved query runs with the permissions of the person viewing it, never of the person who built it.

### Triggers for adding more

| Signal | Step |
| --- | --- |
| Global search p95 above 500 ms, or users complain about relevance | Add Typesense Cloud as an index fed from the outbox. It is a copy of record data, so it follows the same rule as the built index (`docs/contracts/permissions.md` section 5.2): only record ids are taken from it, each result is read again through the record store as the searching user, every match is tested again on the fields that user may see, and nothing from it (snippet, count or order) reaches the user unless it can be recomputed from those rows |
| Tenants need ad-hoc analysis over more than ~50 million rows that rollups cannot serve | Add ClickHouse Cloud fed by change-data-capture, with tenant row policies, for the analytics blocks only |

## Consequences

- No second copy of tenant data to secure, back up, export and delete.
- Search quality is good, not best-in-class: no semantic ranking, limited typo tolerance on long text (none in the MVP), and a match found only in a field the reader may not see is dropped (Status above; this record first kept sensitive fields out of free-text search altogether).
- Users of large record types meet the guard: they are told which field to index instead of waiting on a slow screen. This is a visible limit and must be explained in the product.
- Totals can be up to a minute old and large counts are shown as "10,000+".
- Rollups must be designed per metric; they are created by configuration, not by hand, but they add background load and accept only simple permission shapes.

## When to revisit

The triggers above. Also when the AI layer adds semantic search over records and documents: that uses `pgvector` in the same database (decision 023), must follow the same rule as the built search (every match tested again on the fields the reader may see, `docs/contracts/permissions.md` section 5.2), and should be evaluated together with search.
