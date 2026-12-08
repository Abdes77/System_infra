# 006. Tenancy model and where isolation is enforced

**Status (7 December 2026): Superseded in part.** The core is built as decided: shared tables with `tenant_id` first in every primary key, row-level security enabled and forced on every tenant table with one policy, the tenant set per transaction with `set_config(..., true)`, and one data layer, `getTenantDb(tenantId)` for reads and `commitChange` for writes, in place of `withTenant` (`docs/contracts/tenancy.md`; `docs/ARCHITECTURE.md` sections 3 to 5). Changed: three database roles, not four: `erp_migrator` (owns the tables, runs migrations, no bypass of row-level security), `erp_client` and `erp_admin`, with no dispatch role (the outbox processor visits tenants one at a time). `erp_admin` reaches tenant tables, one tenant at a time through row-level security, for template upgrades, tenant configuration, the audit trail, export and deletion. Staff enter a tenant's app by a one-time support sign-in of at most one hour (R22), not an access-grant token; access grants are roadmap group F12, and separating the control plane from the regions is part of S7. Not built yet: the 32 parts (S1), moving a tenant (S6), the hourly check in production (S8), and an automated check against network calls inside a tenant transaction. The isolation suite found 0 leaks in 291 cases at S087, and in 343 cases after the extras (`docs/BUILD_REPORT.md`, K1), and `pnpm kpi:k1:selftest` shows it catches three planted leaks (`docs/KPI_LOG.md`, K1).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** very hard. This shapes every table and every query.
- **Covers checklist items:** shared and dedicated topologies; routing a request to the right database; tenant isolation and how it is tested.

## In plain language

All clients share one application and, by default, one database. Every row of client data carries a label saying which client (tenant) owns it, and the database itself refuses to return rows carrying another client's label. A big or demanding client can be given a database of its own without any change to the code. Automated tests try to break this wall on every change, on every path to the data: screens, background work, maintenance tools and caches.

## Context

The owner has decided: one deployment, one shared database with `tenant_id` by default, a dedicated database where a tenant requires it, EU and North American regions. Nobody will review code by reading it, so isolation cannot depend on every query being written correctly.

## Options considered

1. **A database or schema per tenant.** Strong isolation by construction. At 5,000 tenants it means 5,000 sets of tables to migrate, connection pools that no longer scale with traffic but with tenant count, and a PostgreSQL system catalogue (the database's internal list of tables) bloated to hundreds of thousands of entries, which is a known source of slow planning, slow backups and memory pressure. Rejected as the default.
2. **Shared tables with `tenant_id`, filtering in application code only.** Simple, but one forgotten filter leaks data. Rejected: there is no human reviewer to catch the forgotten filter.
3. **Shared tables with `tenant_id`, enforced twice: in one data-access layer and again by PostgreSQL row-level security (RLS).** RLS is a database feature that attaches a rule to a table so that rows not matching the rule are invisible to the connection. Chosen.

## Decision

### Keys and the rule

- **Every tenant-owned table has `tenant_id` as the first column of its primary key** (`PRIMARY KEY (tenant_id, id)`), and every foreign key (a link from one table to another) includes `tenant_id` on both sides. A row in one tenant therefore cannot even reference a row in another tenant.
- **RLS is enabled and forced on every tenant-owned table** with one uniform rule: `tenant_id` must equal the tenant set for the current transaction. If no tenant is set, the rule matches nothing, so a mistake fails closed (returns no data) instead of open.
- **One function, `withTenant`, is the only way application code obtains a database connection for tenant data** (built as `getTenantDb` for reads and `commitChange` for writes; Status above). It opens a transaction, sets the tenant with `set_config('app.tenant_id', …, true)` (transaction-local, so it is safe with pooled connections), and hands out a database handle. A lint rule (an automated code check) fails the build if any other code touches the database driver, and a second rule forbids calling the network (email, HTTP, AI, file storage) from inside `withTenant`, so that a transaction can never be held open while waiting for an outside service.
- **RLS does tenant isolation only.** Record-level and field-level permissions are enforced in the record engine (decision 012), because those rules are tenant-defined data and change constantly.

### Four database roles

Planned. The MVP has three roles (Status above; `docs/ARCHITECTURE.md` section 3).

| Role | Used by | Can reach |
| --- | --- | --- |
| `app_client` | The tenant API, and every background job *while it works for one tenant* | Tenant tables, always through RLS. No job-queue tables, no cross-tenant view of anything. |
| `app_dispatch` | The part of the worker that decides *which* work to start | Cross-tenant, but **identifiers and timestamps only**: the outbox (tenant, event id, kind), the change-feed position per tenant, due schedules, and the job-queue library's own tables. No business table, no field values. |
| `app_control` | The admin API and the sign-in service | The platform database only (tenants, people, plans, templates). **No credential for any cell database.** |
| `platform_ops` | The migration runner and a short list of named maintenance jobs (tenant export, move, deletion, backup verification) | Bypasses RLS. Never used by a request handler. Each use is started from the delivery pipeline or from the admin console with a recorded approval, and is written to the platform audit log. |

Two consequences worth stating plainly:

- **Job payloads carry identifiers only**, never field values. A job handler receives "tenant T, record R, event E", enters `withTenant(T)` as `app_client`, and loads what it needs through the record engine. The job-queue tables therefore contain nothing sensitive, and `app_client` cannot read them at all.
- **Staff reach tenant data through the tenant API, not through the admin API** (not what the MVP built; Status above). The control plane mints a short-lived *access-grant token* (one tenant, one role, an expiry of at most an hour, signed) which the cell's API accepts as a staff principal (decision 012). The admin API never holds a cell database credential, so a break-in there does not expose tenant business data. Usage figures travel the other way through an authenticated internal call, not a shared database login.

### Regional fleets, shared databases, dedicated databases

- A **cell** is a region's stateless API and worker processes plus one **shared database**. The platform starts with one cell in the EU; a North American cell is added when the first NA tenant needs it; a second shared database is opened in a region when the first approaches about 1 TB or 2,000 tenants.
- A **dedicated database** is a separate database with the identical schema, `tenant_id` columns and RLS, holding one tenant. It is served by the same regional API and worker processes, which pick the database per request. It is not a separate set of servers.
- A **tenant directory** in the platform database records which database each tenant lives in. The edge router uses it to choose the region; the API uses it to choose the database. Every database also knows which tenants it currently hosts and refuses requests for any other (it answers "moved"), so a stale routing entry cannot cause a write in the wrong place.
- **The large tables that hold current data (`record`, `record_link`, `record_unique_key`) are to be split into 32 parts by a hash of `tenant_id`** (PostgreSQL *hash partitioning*; planned from the first day, not built in the MVP, now S1). This keeps each part's indexes small, lets routine database maintenance run on parts in parallel, and avoids the very hard job of splitting a terabyte-sized table later. Append-only history and log tables are split by time instead (by month; the change feed by day), so old parts can be archived or dropped (decision 008). Application roles are granted access to the parent table only, never to a part directly, so the RLS rule cannot be side-stepped.

### Moving a tenant

Moving a tenant to a dedicated database, to another shared database or to another region is a scripted operation run under `platform_ops`:

1. **Small tenants (up to roughly 20 GB):** a copy of the tenant's rows table by table filtered on `tenant_id`, verification by counts and checksums, a switch of the directory entry, release. The copy takes minutes to a couple of hours; the tenant is read-only only for the final catch-up, a window of minutes, announced in advance (`docs/plan/ROADMAP.md` S6). This record first made the whole copy a read-only window.
2. **Larger tenants:** the bulk copy runs while the tenant keeps working; changes made meanwhile are found through the change feed and copied again; only the final catch-up needs a read-only window of minutes.
3. **Pending work moves with the tenant** because waits, approvals and schedules are rows in tenant tables (decision 016); the job queue itself is treated as disposable and is re-armed from those rows after the move.
4. **Files** stay where they are when the move is within a region (storage is per region, decision 021) and are copied when the region changes.
5. **Open sessions and change-feed cursors are invalidated** by the move; apps re-validate and continue.

The rule of thumb that keeps this manageable: move a tenant when it reaches the size trigger in decision 008 (about 50 GB), not after it has grown far beyond it.

## How it is tested automatically

1. **Catalogue test:** every table that has a `tenant_id` column must have RLS enabled, forced, and the standard policy; application roles must hold no privileges on individual table parts; every table without `tenant_id` must be on a short reviewed allow-list. Adding a table without isolation fails the build. **The same check runs hourly against production,** because some table parts are created while the system runs.
2. **Cross-tenant API matrix:** generated from the API contract. For every endpoint, a user of tenant A requests tenant B's identifiers and must get "not found".
3. **Canary data:** tenant B is seeded with unmistakable marker strings; every response body, export, PDF, search result, AI answer, email, webhook, log line, error report and cached client file produced for tenant A in the test run is scanned for them. Response headers are checked too: no authenticated response may be cacheable by a shared cache.
4. **Background paths:** every job handler, every scheduled task and every maintenance tool is run against the canary tenants, with the same scan. A job started for tenant A that touches tenant B fails the build.
5. **Role tests:** connecting as each of the four roles and attempting what that role must not do (for example `app_client` reading the job-queue tables, `app_dispatch` reading a business table). In the MVP the roles are the three named in the Status, `erp_migrator`, `erp_client` and `erp_admin`.
6. **Mutation testing** on the isolation and permission packages: the test tool deliberately breaks the code (for example removes the tenant filter) and the suite must notice. This proves the tests have teeth. (Target, not built: the MVP has no mutation testing, decision 026 Status. `pnpm kpi:k1:selftest` plants three leaks by hand.)

## Consequences

- Connection count depends on traffic, not on the number of tenants. Each dedicated database adds a small, on-demand pool.
- One schema to migrate per database, not per tenant.
- A noisy tenant can affect neighbours; mitigated by per-tenant rate limits, a cap on simultaneous database work per tenant in the API, statement and transaction time limits, queue fairness and, finally, a dedicated database.
- RLS adds a small cost to every query; negligible when every index starts with `tenant_id`. This is measured on the real host, through the connection pooler, in S1.
- RLS protects against forgotten filters, not against a fully compromised application server, because the application sets the tenant value. That residual risk is covered by network isolation, secret handling and audit logging (see `docs/plan/RISKS.md`).
- Partitioned tables need more careful schema changes (indexes are built part by part). The migration tooling handles this (decision 004).

## When to revisit

- A regulator or large customer requires physical separation for *all* tenants.
- More than a few hundred dedicated databases in one region: give them their own API and worker processes.
- A single shared database exceeds roughly 1 TB or 2,000 tenants, or sustained database CPU passes 60 %: open another shared database instead of growing the first.
