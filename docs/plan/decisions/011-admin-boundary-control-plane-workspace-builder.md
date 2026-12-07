# 011. The admin boundary: control plane, owner's workspace and builder

**Status (7 December 2026): Superseded in part.** Built as decided: two builds and two API entries from one repository, staff-only code in four packages (`apps/admin`, `api-contract-admin`, `server-admin`, `blocks-staff`), the import check and the marker scan of the built client files, a separate staff sign-in, and hand-built staff console screens (`docs/SPEC.md` section 5; `docs/ARCHITECTURE.md` section 13; decided by the owner, `docs/REQUIREMENTS.md` section 14, D8). Superseded: the owner's company is not a workspace in the admin app but tenant number one, an ordinary tenant with a `staff` entitlement in the client app (`docs/REQUIREMENTS.md` section 1; `docs/SPEC.md` section 5; `docs/DECISIONS.md`, `OWNER:` line on `staff`); its staff-only blocks wait for the staff-only workspace of roadmap group F18. The admin server is not kept from tenant data: its role `erp_admin` reaches tenant tables one tenant at a time through row-level security, for upgrades, tenant configuration, the audit trail, export and deletion (`docs/ARCHITECTURE.md` sections 3 and 13). Staff enter a tenant's app by support sign-in, a one-time link into the client app as one of the tenant's users, for at most one hour, with a banner and an audit of both identities (R22); access grants are F12, and separating the control plane from the regions is part of S7. Customizing is one grant, `customize`, not five capabilities (F9 splits it; the delegation check is F10). The builder came with the MVP (R14, R57).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** medium to hard. Package boundaries are cheap to keep and expensive to retrofit.
- **Covers:** the apps and the owner's company (`docs/REQUIREMENTS.md` sections 1 and 2); what each app is allowed to import; the separate auth boundary for the admin app.

## In plain language

"The admin app" has been used for three different things. They are separated here:

1. **The control plane**: the staff-only console that manages *all* tenants (create, bill, suspend, release templates, open a time-limited door into a tenant).
2. **The owner's own workspace**: the owner's company using the ERP for its own business. It is an ordinary tenant with extra modules: tenant number one, in the client app (Status above).
3. **The builder**: the tool for designing navigation, pages, record types, workflows and roles. It is a shared part used by staff and by tier-2 tenant admins, always working on exactly one tenant or one template at a time. It is in the MVP.

Only the first is "admin code" that must never reach a client's browser.

Two rules were tightened after the independent review:

- **The control plane cannot read any client's business data** (not what the MVP built; Status above). Its server holds no password for the databases where tenants' data lives. When staff need to look inside a tenant, they go through the same front door as that tenant's own users, with a signed, time-limited pass that the tenant can see in its log.
- **The control-plane screens are built by hand in the first version,** not assembled from configurable blocks. This is a requirement of `docs/REQUIREMENTS.md` (section 4: the admin app itself is configurable) that is deliberately not met to the letter; the reason is given below, and the owner agreed: the screens stay hand-built until the staff-only workspace of roadmap group F18 (`docs/REQUIREMENTS.md` section 14, D8).

## Context

The original brief asked for an admin app at `admin.mydomain.com` used by the owner's staff to run the platform *and* by the owner's company for its own business, whose code never ships to clients, and which is itself configurable. The owner has since placed the company in the client app as tenant number one (`docs/REQUIREMENTS.md` sections 1 and 2). The first draft of this record gave the admin server access to everything, including tenant databases, and made the control-plane screens configurable through the block system. The reviewer pointed out that this made the admin server the single place where one break-in exposes every tenant, and that it put platform-wide powers behind the configuration engine.

## Options considered

1. **One app, with admin features hidden by role.** A single build and a single server; staff simply have a powerful role. Cheapest to build. Rejected: the admin code and the names of every staff feature are delivered to every client's browser (`docs/REQUIREMENTS.md` section 2 forbids this), one mistake in a role check exposes cross-tenant functions to a tenant user, and the server that serves clients would have to hold control-plane credentials.
2. **Two builds and separate servers from one codebase.** One repository; the client app and the admin app are built separately from shared packages, with automated rules about which package may be used where; the admin server and the tenant-data server are separate services with separate credentials. Chosen.
3. **A completely separate admin product** (its own repository, or an off-the-shelf internal-tools product such as Retool pointed at the databases). Strongest separation of code. Rejected: the owner's own workspace and the builder need the *same* runtime, blocks and record engine as the client app, so a separate product would duplicate or fork them; and an internal-tools product works by holding direct database credentials for everything, which is exactly the concentration of access this record removes.

**What would change the choice:** a second engineering team dedicated to internal tooling would make option 3 affordable for the control-plane screens alone. A compliance regime that demands the control plane run in a separate company network would push the same way.

## Decision

### What is admin-only (lives in `apps/admin`, `packages/api-contract-admin`, `packages/server-admin`, `packages/blocks-staff`; this record planned `apps/admin-api` and `packages/admin-features`)

- Anything that sees more than one tenant: tenant list and search, cross-tenant usage and health dashboards.
- Tenant lifecycle: create, suspend, move to another database, export, delete.
- Billing operations: plans, prices, entitlements, overrides of non-payment rules, credits.
- Staff access to tenants: opening access grants, the staff role editor.
- The template and package library: authoring, publishing, rollout to a list of tenants, rollback across tenants.
- Staff scripts (F18): writing, testing, publishing, viewing invocation logs.
- Platform settings, feature flags, the block-type catalogue.

### Control-plane screens are hand-built in v1 (a requirement not met literally)

`docs/REQUIREMENTS.md` section 4 wants the admin app itself to be configurable. In v1 this is true of **the owner's workspace** (tenant number one, in the client app, built from the same configurable blocks) but **not of the control-plane screens**: the tenant list, billing, staff, rollouts and operations pages are ordinary hand-written screens (in the MVP, in `apps/admin`).

Reasons:

- The control plane has a handful of users and its screens change rarely, so configurability buys little.
- Making it configurable means exposing tenants, subscriptions and staff rights as editable record types. Platform-wide powers would then sit behind the configuration engine, where a wrong role or a faulty published release could hand them out.
- It keeps the configuration engine free of a second, special data back-end.

The screens still use the shared design system and the same list, form and chart components underneath, so they look and behave like the rest of the product. If staff later need to rearrange these screens often, making selected ones configurable is an additive change. This gap is listed in `docs/plan/RISKS.md` under "requirements that cannot be met exactly as written".

### What the admin server can and cannot reach

- `admin-api` connects to **the platform database only**, with the database role `app_control` (decision 006). It holds **no credential for any cell database** (a *cell* is one region's API and worker processes plus its shared database) and has **no network route** to cell databases or dedicated databases. (Target, not built: roadmap group F12, with S7. Today `erp_admin` reaches tenant tables one tenant at a time through row-level security; Status above.)
- It talks to cells in three narrow ways, all authenticated service-to-service calls with a retry queue: it **pushes settings** a cell needs (plan limits, billing state, hostnames, pinned package versions; applied within about a minute), it **receives usage figures** pushed by the cells, and it **requests named maintenance jobs** (export, move, deletion). Those jobs run inside the cell under the `platform_ops` role, each with a recorded approval in the platform audit log; the admin server asks, it does not perform.
- Templates and packages are authored in the platform database and *copied into* cells when a tenant is pinned to them, so cells never read the platform database either.

### How staff enter a tenant

Staff reach tenant data **only through the cell's tenant API**, the same one the tenant's users use, never through the admin API and never by a database login. (Target, roadmap group F12. Today staff enter a tenant's app by support sign-in, R22, and the admin app reads tenant data directly through `erp_admin`; Status above.)

1. A staff member with the right to do so opens an **access grant** in the control plane: one tenant, one role inside that tenant (read-only support by default), a reason, an expiry of **at most one hour**.
2. The control plane signs an **access-grant token** carrying exactly those facts.
3. The cell's API checks the signature and expiry and treats the caller as a *staff principal* with that role in that tenant, for that hour (decision 012). The token is exchanged for a short session; it is never kept where page scripts can read it (decision 014).
4. Tenant admins are notified, every action under the grant is written to the tenant's own audit log (which they can read) and to the platform audit log, and the screen shows a permanent banner. Tenants on eligible plans can require their own approval before a grant becomes valid.

The admin app shows the tenant's app inside its own shell during a grant; its data requests for that tenant go to the cell's tenant API, not to `admin-api`.

### The owner's company

- It is **tenant number one**: an ordinary tenant with the `staff` entitlement, a feature key that is off for every other tenant (`docs/REQUIREMENTS.md` section 1; `docs/DECISIONS.md`, `OWNER:` line on `staff`). It is the first tenant to receive every template upgrade (decision 009). This record first called it tenant zero, flagged `is_platform_owner`.
- Its people use it in the **client app**, at its own address, signing in like any tenant's users. This record had put it at `admin.mydomain.com` inside the admin app's shell; the owner replaced that.
- **Its data is reached through the tenant API like any other tenant's**, by people who are ordinary members of tenant number one with tenant-defined roles. The admin server has no special path to it (target, F12; today `erp_admin` reaches every tenant's tables, this one included, Status above). Working in tenant number one is membership, not staff access; staff access is for entering *other* tenants.
- Both apps run the **same runtime** (the code that turns configuration into screens). The difference is the *block registry* each is built with: the client build registers core and module blocks; the admin build registers those **plus** `blocks-staff`. Staff-only blocks are therefore physically absent from the files served to clients, not merely hidden. `blocks-staff` is still empty; the boundary and its test exist from the MVP so the first staff-only block cannot leak. Where tenant number one will use staff-only blocks is the staff-only workspace of roadmap group F18.

### The shared builder (lives in `packages/builder`, built in the MVP)

Editors for navigation, pages and blocks, record types and fields, formulas, workflows, roles and permissions, print templates, translations, and the draft / preview / publish / rollback controls. The builder receives a **target** (one tenant's own layer, or one template draft) from the app that hosts it:

| Host | Targets allowed | Extra capabilities |
| --- | --- | --- |
| Client app, tenant admin on an eligible plan | That tenant's own layer only | None. No scripts, no cross-tenant actions, limits set by plan. |
| Admin app, staff | Any template (stored in the platform database, through `admin-api`); any tenant for which the staff member holds a current access grant (through that tenant's cell API, as above) | Rollout, staff-only block types, entitlement overrides, scripts (F18). |

**The right to customize is five separate capabilities, not one "builder" switch:**

| Capability | Allows |
| --- | --- |
| `config.edit.pages` | Navigation, pages, blocks, themes, print templates, translations |
| `config.edit.data` | Record types and fields |
| `config.edit.workflows` | Workflows and approval chains |
| `config.edit.roles` | Roles, field rules, profile assignments |
| `config.publish` | Making a draft live, and rolling back |

A tenant can therefore let a team lead rearrange pages without being able to change who sees salaries, and can separate "prepares a change" from "publishes it".

**You may only delegate what you hold.** Nobody can use the builder to give out more than they have themselves: a role, workflow or page cannot grant a capability, a record scope or the visibility of a field that its author does not hold. The server checks this at publish, whatever the browser sends (decision 012).

**Preview** runs the draft with the previewing person's own live permissions and is **read-only by default**: buttons and workflows in a preview do not change real data unless the person deliberately switches preview to "live actions", which needs `config.publish`.

The builder is delivered to the client app as a separate chunk of code that is downloaded only for users who hold at least one `config.edit.*` capability. It contains no cross-tenant function, and the server refuses any builder call whose target is not the caller's own tenant.

### Enforcement

- **Import rules** (checked on every change): `apps/client` may not import `blocks-staff`, `api-contract-admin`, `server-admin` or `apps/admin` (R46; `docs/ARCHITECTURE.md` section 2; this record planned `admin-features`, `db` and `record-engine` here); pure packages may not import anything that performs input or output.
- **Bundle test:** after each client build, an automated check scans the produced files for marker strings that every admin module and staff block carries. Any hit fails the build.
- **Separate services and credentials:** the admin API is a separate deployable, reachable only on the admin hostname, with the `app_control` database role and its own secrets. The tenant API holds no credential that can read control-plane tables; the admin API holds none that can read tenant tables (target, roadmap group F12 with S7; today `erp_admin` reaches tenant tables one tenant at a time through row-level security, Status above). Role tests (decision 006) try both and must fail.
- **Separate sign-in:** staff identities are a separate user pool with mandatory two-factor sign-in, short sessions and optional network allow-listing (decision 014). A tenant session is never accepted by the admin API, and a staff session is accepted by a cell's API only in the form of a valid access-grant token or membership of tenant number one.
- **Tests:** the isolation suite includes "admin API tries to read a tenant table" (no route, no credential; this test needs roadmap group F12, with S7, because today `erp_admin` can read tenant tables one tenant at a time, `docs/ARCHITECTURE.md` section 3), "expired or wrong-tenant grant token" (refused), "builder publish that grants more than the author holds" (refused).

## Consequences

- Two front-end builds and two API services from one monorepo; no forked code.
- A break-in to the admin server exposes the tenant directory, billing state and templates, which is serious, but not any tenant's business records. (Once F12 is built. Today it could also read tenant business records, one tenant at a time, through `erp_admin`; Status above.) It could mint access grants only if the signing key is also taken; that key is kept in the key-management service, every grant is logged and tenant-visible, and grants expire within the hour.
- Staff support is slightly slower: a grant must be opened before looking at a tenant, and what staff can do inside is limited to the role on the grant.
- A tier-2 tenant gets a genuine builder without receiving any staff capability.
- A staff-only business module for the owner's company never ships to clients. This record paid for that by putting the owner's employees on the admin hostname; the owner chose the client app instead, and staff-only modules wait for the staff-only workspace of F18.
- Changing a control-plane screen in v1 is a code change by Claude Code, not a configuration change by staff.

## When to revisit

- The owner wants ordinary employees of the owner's company (not platform staff) kept away from the admin hostname: add a third build, "internal", which is the client shell plus selected staff blocks, still without control-plane features. This is now the staff-only workspace of roadmap group F18.
- Staff need to reshape control-plane screens often: make selected ones configurable, with control-plane data exposed read-only first.
- Support work regularly needs more than an hour inside a tenant: allow renewals with a fresh reason, not longer grants.
