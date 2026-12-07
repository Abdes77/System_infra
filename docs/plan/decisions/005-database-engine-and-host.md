# 005. Database engine and managed host

**Status (7 December 2026): Superseded in part.** PostgreSQL hosted by Neon in Frankfurt holds, and the plan keeps it. Changed: the MVP runs PostgreSQL 16 (locally, in CI and on the hosted database; `docs/SPEC.md` section 4), not 18, and makes its time-ordered ids in the application (R32). Data access is not Kysely: Drizzle ORM 0.45 describes the tables only, and every query is plain parameterized SQL through the `postgres` driver inside `getTenantDb(...).read` or `commitChange` (`docs/ARCHITECTURE.md` sections 3 to 5). Migrations are plain SQL files as decided, checked by squawk (`docs/ARCHITECTURE.md` section 15). The roles are `erp_migrator`, `erp_client` and `erp_admin`, not the four below; platform data and tenant data are separate logical targets with their own connection URLs, one database at launch (`docs/ARCHITECTURE.md` section 3; decision 006). Not built yet: tables in 32 parts (S1), statement and transaction time limits (S2), several and dedicated databases with migrations across them (S6), a North American region (S7), and the independent nightly backups outside Neon (decision 025; before the first paying customer, `docs/HUMAN_TODO.md` item 1.12; section "Independent backups" below). Added by the owner's answers (`docs/REQUIREMENTS.md` sections 8 and 14): a standby copy of the database in a second region, fed by logical replication, so service is back within 4 hours even when the whole Frankfurt region is lost (D4), as a later improvement, not a launch item (D10; roadmap group S7; section "Standby copy in a second region" below); until it exists, the nightly copies bring the platform back within about a day. Neon has no second EU region, so where the standby lives is open question D10, decided when it is built. A tenant that requires Canadian residency gets a dedicated database at a host with a Canadian region (B2).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** the engine (PostgreSQL) is very hard to change and is not expected to change. The host is medium: it is standard PostgreSQL, movable with a planned, rehearsed migration. The data-access library is easy to change, because migrations do not depend on it.
- **Covers:** database engine and managed host; connection pooling; data-access library; schema migrations across many databases; regions; where the independent backups come from.

## In plain language

All business data lives in **PostgreSQL**, the most widely used open-source database, hosted by **Neon**, a company that runs PostgreSQL as a service. PostgreSQL is chosen because it has every feature this design leans on (row-level security, JSONB documents, exact decimals, strong transactions, full-text search, splitting big tables into parts) and because any developer hired later will know it. Neon is chosen because it fits two unusual needs of this platform especially well: giving one tenant **a database of its own without buying an always-on server for it**, and making **instant copies of a database** for testing changes, rehearsing migrations, taking backups without loading production, and restore drills.

The code talks to the database through a small, well-established library that checks every query against the real shape of the database. Changes to that shape are written as plain SQL files that automated checks can read.

## Options considered (facts checked 5 December 2026)

### Host

| Host | Shared multi-tenant fit | Dedicated database per tenant | Regions | Other | Verdict |
| --- | --- | --- | --- | --- | --- |
| **Neon** | Built-in connection pooler (PgBouncer, transaction mode), up to 10,000 client connections per endpoint; compute scales automatically up to 56 CU (224 GB RAM); storage $0.35/GB-month; compute $0.222 per CU-hour on the Scale plan ($0.106 on Launch) | A separate *project* per tenant with no per-project fee; billed for storage plus the hours its compute is awake. 1,000 projects on Scale, more on request | Frankfurt, London, three US regions. **No Canada.** | Database branching; point-in-time restore up to 30 days (Scale); read replicas without extra storage; ISO 27001, SOC 2; uptime agreement and private networking on Scale (the uptime figure itself is not published on the pricing page). 500 GB of public data transfer per project per month included on Launch and Scale, then $0.09 per GB; private transfer $0.01 per GB on Scale. https://neon.com/pricing , https://neon.com/docs/introduction/plans , https://neon.com/docs/connect/connection-pooling , https://neon.com/docs/introduction/regions | **Chosen** |
| AWS Aurora PostgreSQL (Serverless v2) | Excellent, most enterprise-credible | Can pause to zero, but not together with its connection proxy, and resume takes 15–30 seconds | All AWS regions including Canada | The proxy keeps a connection pinned if the tenant is set with `set_config(…)`; only a literal `SET LOCAL` avoids it. More to operate. https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/rds-proxy-pinning.html | Runner-up and exit path |
| Supabase | Good | Every project is an always-on instance from about $10/month; resizing causes downtime | Many | Bundles sign-in, storage and realtime that this design does not use. https://supabase.com/docs/guides/platform/compute-and-disk | Rejected |
| PlanetScale Postgres | Very fast | Every database is a separately billed cluster, no scale to zero | EU, US, Canada | Prices mostly not published on the page. https://planetscale.com/docs/postgres/pricing | Rejected |

A check that applies to every host: **does setting the tenant per transaction work through the connection pooler?** On Neon the pooler runs in transaction mode; session-level settings are not supported, and the documented method is a setting made inside a transaction, which reverts when the transaction ends. That is exactly what `withTenant` does (decision 006). PostgreSQL's own documentation confirms that `set_config(name, value, true)` applies only to the current transaction (https://www.postgresql.org/docs/current/functions-admin.html). The isolation test suite runs against a pooled Neon connection to prove it, not only against a local database.

### Data-access library

An *ORM* (object-relational mapper) is a library that lets code work with database rows as objects and writes the SQL itself. A *query builder* is a thinner tool: the code spells out the query, and the tool checks it against the known tables and columns.

| Library | Finding | Verdict |
| --- | --- | --- |
| Drizzle ORM | Popular, and can declare row-level-security rules beside the table definitions (https://orm.drizzle.team/docs/rls). But the stable line is still 0.45 with 1.0 at release-candidate stage, so its first stable major version would be younger than six months for some time (the stability rule in decision 001). Its migration generator produces the SQL from the table definitions, which hides the statements that most need checking, and it cannot describe partitioned tables, which this design now uses for its largest tables. | Dropped after the review; the MVP uses its table definitions after all (Status above) |
| Prisma | Its current default install is a release candidate of a new major version (https://www.prisma.io/docs/orm/release-status). | Rejected |
| **Kysely** | A type-safe SQL query builder, in wide production use for several years. It does not own the schema and does not generate migrations; it only builds queries and checks them against types. Its exact version and release date were to be confirmed under the six-month rule before pinning. | **Chosen** here; not used (Status above) |

## Decision

- **Engine:** PostgreSQL. This record chose version 18, in production use for over a year, for its built-in time-ordered identifiers (`uuidv7()`) and faster input/output. The MVP was built and is hosted on PostgreSQL 16, and makes its time-ordered ids in the application instead (R32; Status above). PostgreSQL 19 was released on 19 November 2026 and will be adopted once it has been out for six months and has had its first few maintenance releases. https://www.postgresql.org/docs/18/release-18.html
- **Host:** Neon. The **Launch** plan while building and for the first tenants; the **Scale** plan (uptime agreement, 30-day restore window, private networking, SOC 2 report) from the first paying customer, because the reliability targets need its uptime commitment and 30-day restore history (`docs/plan/STACK.md`; `docs/HUMAN_TODO.md` item 2.2). This record first planned Scale only before selling to businesses that ask for those.
- **Databases:**
  - one **platform database** (control plane), Frankfurt;
  - one **shared database** per cell (EU first, then NA; a second in a region when the first approaches about 1 TB or 2,000 tenants);
  - one **dedicated database per tenant that buys one**, as its own Neon project in the tenant's chosen region. It has the identical schema, including `tenant_id` and row-level security, and is served by the same regional API and worker processes as the shared database (decision 006);
  - from launch, a **nightly copy** of each production database at a second provider, and later a **standby copy** of each in a second region (both below).
- **Day-one footprint:** **one Neon project holding two databases**, the platform database and the first EU cell database (at launch the MVP uses one database for both, kept apart by schemas and roles; Status above). They have separate logins, each denied the right to connect to the other database, and no query joins across them, so that moving them into separate projects later is a configuration change. Separate projects come with the second cell or the move to the Scale plan, whichever is first (decision 004).
- **Logins:** the four database roles of decision 006 (`app_client`, `app_dispatch`, `app_control`, `platform_ops`). The MVP has three roles instead: `erp_migrator`, `erp_client`, `erp_admin` (Status above). The admin API and sign-in service use `app_control`, which exists only for the platform database.
- **Extensions:** only those that are part of standard PostgreSQL or universally available (`pg_trgm`, `btree_gin`, later `pgvector`). No Neon-specific extensions, so the exit path stays open. Neon retired or deprecated three extensions during 2026 (`pg_search`, `pg_mooncake`, `pg_duckdb`), which is the reason for this rule.
- **Connections:** the API and worker connect through the pooler; migrations, backups and the job queue's maintenance use a direct connection. Connection count depends on traffic, not on the number of tenants; each dedicated database adds a small pool that is opened on demand. The API caps how much simultaneous database work one tenant may hold.
- **Data-access library: Kysely, with types generated from the database** (not built; Status above). After the migrations have been applied to a scratch database in the build, a generator reads that database and writes the TypeScript types for every table and column. A query that names a column that does not exist, or treats a number as text, fails the build. Every query goes through `withTenant`; nothing else may import the database driver (decision 001).
- **Migrations: plain SQL files**, each written out in full, numbered and kept in the repository. Row-level-security rules, partition definitions and grants are in those files too, where the catalogue test (decision 006) and the migration linter (decision 004) can read them. The delivery rules (linter, lock and statement timeouts, expand → backfill → contract, a dry run on a production-size branch run by the pipeline only) are in decision 004. The coding agent never receives production database credentials (one exception at launch: the first migration, the platform seed and the first staff owner, `docs/HUMAN_TODO.md` items 6.1, 6.2 and 7.1; after launch, migrations run from CI, item 10.2). The pipeline's dry run on a branch is not built (decision 004).
- **Migrations across many databases:** one schema for all cell databases, shared and dedicated. A migration runner applies each migration database by database, records the version of each, and refuses to deploy code to a region whose databases are too old or too new for it.
- **Partitioning:** the largest tables holding current data (`record`, `record_link`, `record_unique_key`) are to be split into 32 parts by a hash of `tenant_id` (planned from the first day; not built in the MVP, now S1); history and log tables are split by time (by month, and `change_log` by day). Decisions 006 and 008 give the reasons. The data-access layer always states the tenant in the query itself, as well as relying on the row-level-security rule, so that PostgreSQL can skip the 31 parts that cannot hold that tenant's rows.
- **Guard rails in the database:** a statement time limit for interactive queries, a longer one on the reporting replica, a limit on transaction length and on idle transactions, so one bad query cannot hold the database hostage or stall the change feed (decision 013).

### Standby copy in a second region

Added on 7 December 2026, because the owner wants service back within 4 hours even when the whole Frankfurt region is lost (`docs/REQUIREMENTS.md` section 14, D4). Later the same day the owner made it a later improvement, not a launch item (`docs/REQUIREMENTS.md` section 8, D10): it is built with roadmap group S7, once the owner has decided where it lives. Until then the independent backups below cover the loss of the region, within about a day.

- **How:** every production database (at launch one, holding the platform and tenant schemas) is copied continuously to a database in another region by PostgreSQL's logical replication. Neon's read-only copies stay in their own region; its documented way to keep a copy in another region is a second project fed by logical replication.
- **What that means in practice** (Neon's documentation, read 7 December 2026): switching logical replication on cannot be undone and restarts every compute; at most 10 replication slots; a slot left unused for about 40 hours is removed; restoring a branch deletes its slots, so the copy is set up again after a restore to a point in time; changes of table structure are not copied, so each migration (always additive) runs on the standby first; the standby connects directly, not through the pooler. https://neon.com/docs/guides/logical-replication-neon-to-neon · https://neon.com/docs/guides/logical-replication-neon · https://neon.com/docs/introduction/read-replicas
- **Checked all the time:** the scheduled call checks every minute how far behind the copy is; past about a minute an alert goes out, well inside the 5-minute target.
- **Where:** Frankfurt is Neon's only EU region; London (`aws-eu-west-2`) is the only other European one, and a project cannot change region (https://neon.com/docs/introduction/regions, read 7 December 2026). So the standby is either on Neon in London, in the UK and outside the EU, or at another PostgreSQL 16 host in an EU region, which also covers losing Neon itself, or in a second Neon region in the EU if one opens. The owner chooses when it is built: open question D10.
- **Switch-over:** decision 025, section 4.

### Independent backups

Neon's own point-in-time restore is the first line of recovery. The second is a copy the platform holds itself, outside Neon (decision 025), built before the first paying customer (`docs/HUMAN_TODO.md` item 1.12); until the standby copy exists, it is also how the platform comes back when the whole region is lost:

- **Nightly, from a branch.** The backup job first makes a Neon branch (an instant copy) and exports from that, so the export never competes with users for the production database.
- **Run inside AWS**, in the region next to the database, writing to the backup bucket in Stockholm (`eu-north-1`), write-once under Object Lock, in a separate AWS account (`docs/plan/STACK.md`, "Backups"). Kept: 30 daily and 3 monthly copies; a monthly job restores the latest one and checks it. On the Scale plan the export travels over the private link at $0.01 per GB; before that it uses the 500 GB of public data transfer included per project per month, then $0.09 per GB. Logical replication counts as data transfer on the same terms. (Prices read on https://neon.com/pricing and https://neon.com/docs/introduction/plans on 5 December 2026; the cost at each scale is in `docs/plan/COSTS.md`.)
- **At scale, a standby instead of dumps.** A nightly export of a database of a terabyte takes many hours and costs data transfer every night. For the largest databases it is replaced by a continuously replicated copy on the exit-path host; a standby at another host (D10) already is that copy.
- **What it is for:** losing the Frankfurt region, Neon itself or the account, or a destructive mistake noticed after the 30 days of restore history. Restoring from it takes up to about a day, with at most one day of data lost. Once the standby copy exists, it covers the loss of a region within 4 hours.

### Performance notes that shaped the data model

- Every index on a tenant table starts with `tenant_id`; the row-level-security rule reads the tenant setting once per query, not once per row (a documented pattern that changes query times by orders of magnitude: https://supabase.com/docs/guides/troubleshooting/rls-performance-and-best-practices-Z5Jjwv).
- JSONB documents larger than about 2 kB are stored out of line and become several times slower to scan (https://www.postgresql.org/docs/current/storage-toast.html). Long text fields are therefore kept in a separate column from the main record document (decision 007).

## To prove before building on it

| When | What |
| --- | --- |
| Before S6 and S7 (open question E3) | Re-read, on the vendors' own pages, every fact above that eliminated a host or that this design leans on: Neon's pooler mode and connection limits, project limits, private networking and uptime terms on Scale, data-transfer prices; the Aurora proxy behaviour. Most were read once, by one reader (see `docs/plan/STACK.md`, "How the facts were checked"). |
| — | No longer needed: Kysely is not used (Status above). |
| S1 | Benchmark the real combination, on Neon, **through the pooler**: the tenant set per transaction, row-level security forced, tables in 32 parts. Measure the cost per query of each, and confirm that queries touch one part only. |
| S1 | The worst-case shared-database benchmark of decision 007 (many tenants, a few very large ones, on one database). |

If the S1 benchmark misses its response-time budget (decision 025), the cause is found and dealt with before anything else is built on the database layer. If the cause turns out to be the host's pooler rather than the design, the exit-path host is the fallback.

## Consequences

- A dedicated database can be offered as a product option rather than a special project, but **it is not free while idle**. Its compute sleeps only when nothing touches it, and a tenant in daily use, with screens checking for changes and background work being dispatched, keeps it awake through the working day. It is priced as an add-on that covers its real running cost (`docs/plan/COSTS.md`).
- Branching gives the owner safe rehearsals: every risky migration is first run by the pipeline against a copy of production.
- Hand-written SQL migrations are more typing for the coding agent than generated ones. That is accepted: the statements that can lock or damage a live database are exactly the ones that must be visible to the linter and to the independent Claude review (`docs/REQUIREMENTS.md` section 12).
- With one Neon project on day one, the control plane and the first cell share compute and restore history. A restore of one therefore has to be done to a branch and copied across, never by rewinding the whole project (decision 025). This ends when they are in separate projects.
- **Canadian data residency is not available** on this host today. North American tenants are hosted in the US. A tenant that requires Canada gets a dedicated database at a host with a Canadian region, such as the Aurora exit path, as the owner decided (`docs/REQUIREMENTS.md` section 14, B2).
- Neon is now part of Databricks and its product direction is moving. The mitigation is the standard-features-only rule and a rehearsed export to another PostgreSQL host.

## When to revisit

- Neon has repeated availability incidents, removes a feature this design uses, or changes pricing materially: execute the exit to Aurora.
- A single shared database needs more than the largest compute size: this should never happen, because a second shared database is opened long before (decisions 006, 008).
- The number of dedicated databases approaches Neon's project limit: ask for an increase, or place further ones on the exit-path host.
