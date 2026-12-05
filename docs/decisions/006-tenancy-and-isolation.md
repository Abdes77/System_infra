# 006. Tenancy model and where isolation is enforced

- **Status:** accepted, 5 December 2026
- **Reversibility:** very hard. This shapes every table and every query.
- **Covers checklist items:** shared and dedicated topologies; routing a request to the right database; tenant isolation and how it is tested.

## In plain language

All clients share one application and, by default, one database. Every row of client data carries a label saying which client (tenant) owns it, and the database itself refuses to return rows carrying another client's label. A big or demanding client can be moved to a database of its own without any change to the code. Automated tests try to break this wall on every change.

## Context

The owner has decided: one deployment, one shared database with `tenant_id` by default, a dedicated database where a tenant requires it, EU and North American regions. Nobody will review code by reading it, so isolation cannot depend on every query being written correctly.

## Options considered

1. **A database or schema per tenant.** Strong isolation by construction. At 5,000 tenants it means 5,000 sets of tables to migrate, connection pools that no longer scale with traffic but with tenant count, and a PostgreSQL system catalogue (the database's internal list of tables) bloated to hundreds of thousands of entries, which is a known source of slow planning, slow backups and memory pressure. Rejected as the default.
2. **Shared tables with `tenant_id`, filtering in application code only.** Simple, but one forgotten filter leaks data. Rejected: there is no human reviewer to catch the forgotten filter.
3. **Shared tables with `tenant_id`, enforced twice: in one data-access layer and again by PostgreSQL row-level security (RLS).** RLS is a database feature that attaches a rule to a table so that rows not matching the rule are invisible to the connection. Chosen.

## Decision

- **Every tenant-owned table has `tenant_id` as the first column of its primary key** (`PRIMARY KEY (tenant_id, id)`), and every foreign key (a link from one table to another) includes `tenant_id` on both sides. A row in one tenant therefore cannot even reference a row in another tenant.
- **RLS is enabled and forced on every tenant-owned table** with one uniform rule: `tenant_id` must equal the tenant set for the current transaction. If no tenant is set, the rule matches nothing, so a mistake fails closed (returns no data) instead of open.
- **One function, `withTenant`, is the only way application code obtains a database connection.** It opens a transaction, sets the tenant with `set_config('app.tenant_id', …, true)` (transaction-local, so it is safe with pooled connections), and hands out the connection. A lint rule (an automated code check) fails the build if any other code touches the database driver.
- **RLS does tenant isolation only.** Record-level and field-level permissions are enforced in the record engine (decision 012), because those rules are tenant-defined data and change constantly.
- **Three database roles.** `app_client` (used by the tenant API and worker: RLS always applies, no access to control-plane tables), `app_admin` (used by the admin API: control-plane tables plus tenant data through the same `withTenant` path, never bypassing RLS in request handlers), and `platform_ops` (bypasses RLS; used only by the migration runner and named maintenance jobs such as tenant export, move and deletion).
- **Cells.** A *cell* is one data database plus the API and worker processes next to it. The platform starts with one shared cell in the EU; a North American cell is added when the first NA tenant needs it. A **dedicated database is simply a cell that holds one tenant**, with the identical schema, `tenant_id` columns and RLS. A *tenant directory* in the control-plane database records which cell each tenant lives in; the edge router and API read it (cached) to route each request.
- **Moving a tenant** between cells (to a dedicated database, to another region, or to rebalance) is a scripted operation: briefly make the tenant read-only, copy its rows table by table filtered on `tenant_id`, verify counts and checksums, switch the directory entry, release.

## How it is tested automatically

1. **Catalogue test:** every table that has a `tenant_id` column must have RLS enabled, forced, and the standard policy; every table without one must be on a short reviewed allow-list. Adding a table without isolation fails the build.
2. **Cross-tenant API matrix:** generated from the API contract. For every endpoint, a user of tenant A requests tenant B's identifiers and must get "not found".
3. **Canary data:** tenant B is seeded with unmistakable marker strings; every response body, export, PDF, search result, AI answer and cached client file produced for tenant A in the test run is scanned for them.
4. **Mutation testing** on the isolation and permission packages: the test tool deliberately breaks the code (for example removes the tenant filter) and the suite must notice. This proves the tests have teeth.

## Consequences

- Connection count depends on traffic, not on the number of tenants.
- One schema to migrate per cell, not per tenant.
- A noisy tenant can affect neighbours; mitigated by per-tenant rate limits, statement timeouts, queue fairness and, finally, a move to its own cell.
- RLS adds a small cost to every query; negligible when every index starts with `tenant_id`.
- RLS protects against forgotten filters, not against a fully compromised application server, because the application sets the tenant value. That residual risk is covered by network isolation, secret handling and audit logging (see `RISKS.md`).

## When to revisit

- A regulator or large customer requires physical separation for *all* tenants.
- A single shared cell exceeds roughly 1 TB or 2,000 tenants, or sustained database CPU passes 60 %: open another shared cell instead of growing the first.
