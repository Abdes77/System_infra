# 005. Database engine and managed host

- **Status:** accepted, 5 December 2026
- **Reversibility:** the engine (PostgreSQL) is very hard to change and is not expected to change. The host is medium: it is standard PostgreSQL, movable with a planned, rehearsed migration.
- **Covers:** database engine and managed host; connection pooling; schema migrations across many databases; regions.

## In plain language

All business data lives in **PostgreSQL**, the most widely used open-source database, hosted by **Neon**, a company that runs PostgreSQL as a service. PostgreSQL is chosen because it has every feature this design leans on (row-level security, JSONB documents, exact decimals, strong transactions, full-text search) and because any developer hired later will know it. Neon is chosen because it fits two unusual needs of this platform especially well: giving one tenant **a database of its own that costs almost nothing while idle**, and making **instant copies of a database** for testing changes, previews and restore drills.

## Options considered (facts checked 5 December 2026)

| Host | Shared multi-tenant fit | Dedicated database per tenant | Regions | Other | Verdict |
| --- | --- | --- | --- | --- | --- |
| **Neon** | Built-in connection pooler (PgBouncer, transaction mode), up to 10,000 client connections per endpoint; compute scales automatically up to 56 CU (224 GB RAM); storage $0.35/GB-month; compute $0.222 per CU-hour on the Scale plan ($0.106 on Launch) | A separate *project* per tenant with no per-project fee; idle compute scales to zero, so an idle dedicated database costs storage only. 1,000 projects on Scale, more on request | Frankfurt, London, three US regions. **No Canada.** | Database branching; point-in-time restore up to 30 days (Scale); read replicas without extra storage; ISO 27001, SOC 2; uptime agreement and private networking on Scale. https://neon.com/pricing , https://neon.com/docs/connect/connection-pooling , https://neon.com/docs/introduction/regions | **Chosen** |
| AWS Aurora PostgreSQL (Serverless v2) | Excellent, most enterprise-credible | Can pause to zero, but not together with its connection proxy, and resume takes 15–30 seconds | All AWS regions including Canada | The proxy keeps a connection pinned if the tenant is set with `set_config(…)`; only a literal `SET LOCAL` avoids it. More to operate. https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/rds-proxy-pinning.html | Runner-up and exit path |
| Supabase | Good | Every project is an always-on instance from about $10/month; resizing causes downtime | Many | Bundles sign-in, storage and realtime that this design does not use. https://supabase.com/docs/guides/platform/compute-and-disk | Rejected |
| PlanetScale Postgres | Very fast | Every database is a separately billed cluster, no scale to zero | EU, US, Canada | Prices mostly not published on the page. https://planetscale.com/docs/postgres/pricing | Rejected |

A check that applies to every host: **does setting the tenant per transaction work through the connection pooler?** On Neon the pooler runs in transaction mode; session-level settings are not supported, and the documented method is a setting made inside a transaction, which reverts when the transaction ends. That is exactly what `withTenant` does (decision 006). PostgreSQL's own documentation confirms that `set_config(name, value, true)` applies only to the current transaction (https://www.postgresql.org/docs/current/functions-admin.html). The isolation test suite runs against a pooled Neon connection to prove it, not only against a local database.

## Decision

- **Engine:** PostgreSQL 18. It has been in production use for over a year and brings built-in time-ordered identifiers (`uuidv7()`) and faster input/output. PostgreSQL 19 was released on 19 November 2026 and will be adopted after its first few maintenance releases. https://www.postgresql.org/docs/18/release-18.html
- **Host:** Neon. The **Launch** plan while building and for the first tenants; the **Scale** plan (uptime agreement, 30-day restore window, private networking, SOC 2 report) before selling to businesses that ask for those.
- **Databases:**
  - one **platform database** (control plane), Frankfurt;
  - one **cell database** per shared cell (EU first, then NA);
  - one **Neon project per dedicated-database tenant**, in the tenant's chosen region.
  The platform database and the first cell database are separate databases from day one, with separate credentials and no queries that join across them, so that splitting them onto separate machines later is a configuration change.
- **Extensions:** only those that are part of standard PostgreSQL or universally available (`pg_trgm`, `btree_gin`, later `pgvector`). No Neon-specific extensions, so the exit path stays open. Neon retired or deprecated three extensions during 2026 (`pg_search`, `pg_mooncake`, `pg_duckdb`), which is the reason for this rule.
- **Connections:** the API and worker connect through the pooler; migrations, backups and the job queue's maintenance use a direct connection. Connection count depends on traffic, not on the number of tenants.
- **Data access library:** Drizzle ORM, with every query going through `withTenant`. Drizzle can declare row-level-security policies next to the table definitions (https://orm.drizzle.team/docs/rls). It is still pre-1.0 (0.45 stable, 1.0 at release-candidate stage), so migrations are kept as plain, reviewed SQL files that do not depend on it. Prisma was rejected: its current default install is a release candidate of a new major version (https://www.prisma.io/docs/orm/release-status). The few time-partitioned log tables are declared in hand-written SQL because Drizzle cannot describe partitions.
- **Migrations across many databases:** one schema for all cell databases, shared and dedicated. A migration runner applies each migration cell by cell, records the version of each, and refuses to deploy code to a cell whose schema is too old or too new for it.
- **Guard rails in the database:** a statement time limit for interactive queries, a longer one on the reporting replica, and a limit on idle transactions, so one bad query cannot hold the database hostage.

### Performance notes that shaped the data model

- Every index on a tenant table starts with `tenant_id`; the row-level-security rule reads the tenant setting once per query, not once per row (a documented pattern that changes query times by orders of magnitude: https://supabase.com/docs/guides/troubleshooting/rls-performance-and-best-practices-Z5Jjwv).
- JSONB documents larger than about 2 kB are stored out of line and become several times slower to scan (https://www.postgresql.org/docs/current/storage-toast.html). Long text fields are therefore kept in a separate column from the main record document (decision 007).

## Consequences

- Dedicated databases are cheap enough to offer as a product option rather than a special project.
- Branching gives the owner safe rehearsals: every risky migration is first run against a copy of production.
- **Canadian data residency is not available** on this host today. North American tenants are hosted in the US. A tenant that requires Canada would need the Aurora exit path for its dedicated database. Logged in `OPEN_QUESTIONS.md`.
- Neon is now part of Databricks and its product direction is moving. The mitigation is the standard-features-only rule and a rehearsed export to another PostgreSQL host.

## When to revisit

- Neon has repeated availability incidents, removes a feature this design uses, or changes pricing materially: execute the exit to Aurora.
- A single cell needs more than the largest compute size: this should never happen, because cells are split long before (decision 008).
