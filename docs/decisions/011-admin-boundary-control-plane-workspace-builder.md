# 011. The admin boundary: control plane, owner's workspace and builder

- **Status:** accepted, 5 December 2026
- **Reversibility:** medium to hard. Package boundaries are cheap to keep and expensive to retrofit.
- **Covers:** Part 4 points 1 and 2 of the brief; what each app is allowed to import; the separate auth boundary for the admin app.

## In plain language

"The admin app" has been used for three different things. They are separated here:

1. **The control plane**: the staff-only console that manages *all* tenants (create, bill, suspend, release templates, look inside a tenant with permission).
2. **The owner's own workspace**: the owner's company using the ERP for its own business. It is an ordinary tenant with extra rights.
3. **The builder**: the tool for designing navigation, pages, record types, workflows and roles. It is a shared part used by staff and by tier-2 tenant admins, always working on exactly one tenant or one template at a time.

Only the first is "admin code" that must never reach a client's browser.

## Decision

### What is admin-only (lives in `apps/admin`, `apps/admin-api`, `packages/admin-features`, `packages/blocks-staff`)

- Anything that sees more than one tenant: tenant list and search, cross-tenant usage and health dashboards.
- Tenant lifecycle: create, suspend, move between cells, export, delete.
- Billing operations: plans, prices, entitlements, overrides of non-payment rules, credits.
- Staff access to tenants: access grants, impersonation, the staff role editor.
- The template and package library: authoring, publishing, bulk rollout, rollback across tenants.
- Staff scripts: writing, testing, publishing, viewing invocation logs.
- Platform settings, feature flags, the block-type catalogue.

### What is the shared builder (lives in `packages/builder`)

Editors for navigation, pages and blocks, record types and fields, formulas, workflows, roles and permissions, print templates, translations, and the draft / preview / publish / rollback controls. The builder receives a **target** (one tenant's own layer, or one template draft) and a **capability list** from the app that hosts it:

| Host | Targets allowed | Extra capabilities |
| --- | --- | --- |
| Client app, tenant admin on an eligible plan | That tenant's own layer only | None. No scripts, no cross-tenant actions, limits set by plan. |
| Admin app, staff | Any template; any tenant for which the staff member holds a current access grant | Scripts, rollout, staff-only block types, entitlement overrides. |

The builder is delivered to the client app as a separate chunk of code that is downloaded only for users who hold the "customize" permission. It contains no cross-tenant function, and the server refuses any builder call whose target is not the caller's own tenant, whatever the browser sends.

### The owner's company

- It is **tenant zero**: an ordinary tenant row in the shared database, flagged `is_platform_owner`, with entitlements that unlock staff-only modules.
- Its people sign in through the staff sign-in boundary and use it at **admin.mydomain.com**, inside the admin app's shell. They never use the client app for it.
- Both apps run the **same runtime** (the code that turns configuration into screens). The difference is the *block registry* each is built with: the client build registers core and module blocks; the admin build registers those **plus** `blocks-staff`. Staff-only blocks are therefore physically absent from the files served to clients, not merely hidden.
- Control-plane data (tenants, subscriptions, templates, rollouts) is exposed to the runtime as record types served only by the admin API. That is how the admin app is itself configurable by the same engine: staff build the tenant list, billing screens and dashboards from the same list, form and KPI blocks.

### Enforcement

- **Import rules** (checked on every change): `apps/client` may not import `admin-features`, `blocks-staff`, `db` or `record-engine`; pure packages may not import anything that performs input or output.
- **Bundle test:** after each client build, an automated check scans the produced files for marker strings that every admin module and staff block carries. Any hit fails the build.
- **Separate services and credentials:** the admin API is a separate deployable with its own database role and secrets, reachable only on the admin hostname. The client API holds no credential that can read control-plane tables.
- **Separate sign-in:** staff identities are a separate user pool with mandatory two-factor sign-in, short sessions and optional network allow-listing (decision 014). A tenant session is never accepted by the admin API.

## Consequences

- Two front-end builds and two API services from one monorepo; no forked code.
- A tier-2 tenant gets a genuine builder without receiving any staff capability.
- A staff-only business module for the owner's company never ships to clients, at the price that the owner's employees use the admin hostname.

## When to revisit

- The owner wants ordinary employees of the owner's company (not platform staff) kept away from the admin hostname: add a third build, "internal", which is the client shell plus selected staff blocks, still without control-plane features.
