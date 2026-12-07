# Requirements: what the owner wants

Confirmed by the owner. First written 5 December 2026 as the architecture brief (`ERP-architecture-brief.md`, now removed); the assumptions it listed were answered by the owner on 7 December 2026 and are recorded here as requirements.

## Summary in plain language

This is the one place that says what the platform must do. Every other document describes how it is built (`docs/ARCHITECTURE.md`, `docs/SPEC.md`) or how it will be built (`docs/plan/`). When another document disagrees with this one, this one wins and the other is wrong. Questions the owner has not answered yet are in `docs/OPEN_QUESTIONS.md`, each with the default that applies until then. The owner's decisions about the launch checklist (security findings, extras in the plan) are the `OWNER:` lines of `docs/DECISIONS.md`.

Terms used below: a **tenant** is a client company using the platform. A **template** is a saved app (navigation, pages, record types, roles) that a tenant's app starts from. A **block** is a pre-built, configurable building unit of a page; the owner calls it a "module". A **role** is a named set of permissions and app settings given to users.

---

## 1. Business

- The owner sells an ERP to client companies (tenants) through the owner's own platform.
- The owner's company runs its own operations on the same platform. Its version is the client ERP plus staff-only modules and wider permissions. It is modelled as tenant number one, an ordinary tenant with a `staff` entitlement: its ERP is the client app, configured like any tenant's. Its staff-only modules never ship in the client app (section 2); they come in a separate staff-side app with the staff-only workspace (`docs/plan/ROADMAP.md`, F18).
- Markets for the first two to three years: the European Union and North America.
- Scale: hundreds of tenants in year 1, thousands by year 3. A typical tenant has 5 to 200 users; the largest have a few thousand. The biggest tables reach hundreds of millions of rows across the platform.
- The platform serves any industry and any company structure.
- Three tiers:
  1. **Tier 1**: the standard app from a template, no customization. Self-service signup and payment, fully automatic onboarding with no staff involved.
  2. **Tier 2**: the tenant's admins customize their own team's app themselves.
  3. **Tier 3**: everything custom, done by the owner's staff.
- Build order: core infrastructure first, with no business modules. Then one module: **CRM** (confirmed). After that, growth comes from new block types and templates.
- The owner's company is established in **Sweden** (EU). It sells the subscriptions itself, with tax calculated by Stripe Tax (no reseller acting as "merchant of record").
- Built by the owner alone with Claude Code. Managed services are preferred to anything self-hosted.
- **All work is done by Claude, including security review.** No human developer, security engineer or paid penetration test is planned. Review that the plan gave to a person is done by Claude instead: independent review agents that have not seen the work, plus the automated checks (section 12).
- Budget and deadline: no fixed running-cost ceiling and no fixed date. Costs are shown at 100, 1,000 and 5,000 tenants (`docs/plan/COSTS.md`); the work is split into groups, each usable on its own (`docs/plan/ROADMAP.md`).

## 2. Apps and codebase

- One monorepo with shared packages (UI, ERP modules, data models, business logic). No forked codebases.
- **Client app**: used by all tenants. Tenant-side admins are an ordinary role inside it.
- **Admin app** at `admin.<domain>`: the owner's staff only. Cross-tenant access, tenant creation, billing. Stricter sign-in rules (mandatory second factor, tighter access) and a more privileged database role.
- No admin code or routes ship in the client app.
- Mobile: an installable web app (PWA) on all platforms and devices. No native apps.

## 3. Tenancy and access

- One multi-tenant deployment. No separate deployment per client.
- Three ways to reach it, all working at the same time, per tenant:
  1. **Shared address**, `app.<domain>`. The tenant is resolved after login from the user's membership. A user who belongs to several tenants sees a picker.
  2. **Subdomain**, `acme.<domain>`. The tenant is resolved from the hostname before login, so the login page can be branded. (Whether tenant subdomains move to a separate domain name is open: `docs/OPEN_QUESTIONS.md`, D6.)
  3. **Custom domain**, `erp.acme.com`. The client points DNS at the platform. Premium option. Sometimes set up by the tenant in self-service, sometimes by staff.
- A session does not need to carry across hosts. Logging in again after changing host is acceptable.
- Data: one shared database with `tenant_id` is the default. A dedicated database must be possible for tenants that require it.
- Regions: data is hosted in the EU (Frankfurt) by default, with a North American region available. A tenant's region is chosen when it is created. Tenants with a dedicated database choose their region.
- Tables may become very large. The owner asked whether a database per user, tables per user, or grouping users would make large tables faster; the answer is `docs/plan/decisions/008-large-tables-and-the-per-user-database-question.md`.

## 4. Configuration without code (the central requirement)

- Everything is configurable from the admin app without rewriting code, including the admin app itself. The list is not exhaustive: navigation, page layout, module settings, branding, UI, custom fields on existing records, entirely new record types, computed fields, numbering schemes, workflows and approval chains, automations, permissions, PDF and print templates, reports, translations.
- From the admin app, staff either deploy a saved template to a tenant or create a new one: define the navigation, then build each page block by block.
- A block is a pre-coded, configurable building unit. Block types must be able to cover anything, for example a KPI for any period or scope, input fields and forms, lists, an AI chat. Adding a block type must not require changes to the core.
- Beyond pre-coded blocks, new things can be created inside the app, including new data sources.
- Custom logic comes in two levels:
  - formulas plus visual builders for workflows and queries, for everyone allowed to customize;
  - small sandboxed scripts written inside the admin app, for the owner's staff only. Tenants do not write scripts.
- Navigation can take any shape and can nest: navigation inside a page, subpages, navigations inside other navigations, and pages that open from a button inside a page or subpage.
- Who customizes what:
  - staff customize the app the owner's own employees use, the templates for new tenants, and existing tenants' apps;
  - tenants on eligible tiers customize their own team's app.

### 4.1 One app per role, and as many roles as wanted (added 7 December 2026)

- **Every role can have its own app**: its own navigation, its own pages, its own home page and its own block layout. Two people in the same company need not see the same navigation or pages.
- **A tenant can create as many roles as it wants.** There is no fixed upper limit on the number of roles, on how many roles one page or navigation item can be given to, or on how much configuration a tenant's apps can hold, other than fair-use limits that staff can raise per tenant.
- This applies in every tenant, including the owner's own company (tenant number one, section 1). The owner's staff roles in the admin app follow the same rule for what each role can reach (section 6): they are data, unlimited in number. Giving each staff role its own layout of the admin console itself comes with the staff-only workspace (`docs/OPEN_QUESTIONS.md` D8).
- A user can hold several roles; what they see is the combination of their roles.
- Roles are never hard-coded (section 6). Customizing a role's app uses the same builder, draft, preview, publish and rollback as any other configuration (section 5).

## 5. Versions and rollout

- Draft and publish, preview before deploy, rollback.
- Editing a template must not change the app of tenants already using it, unless that is intended.
- It must also be possible to push a change, such as a new feature, to many templates or many tenants and users at once.
- A feature can be limited to tenants on a given plan.

## 6. Permissions

- Fixed roles, custom roles per tenant, record-level rules ("sales reps see only their own deals"), field-level rules ("hide cost price"), scoping by branch or department.
- Roles are never hard-coded. Every company defines its own structure and what each role can reach.
- Only the owner's staff can reach every tenant's data and apps, and not all staff can. Staff roles are customizable in the same way.

## 7. ERP foundations

- Several legal entities in one tenant, several warehouses, several currencies.
- Tax modules that handle everything for the tenant.
- Multi-language, including Arabic (right-to-left). **English only at launch.** Right-to-left layout is part of the design system from the start. Any further language can be added from the admin app. Translations cover configured labels as well as built-in text.
- Invoices are sent from the tenant's own email domain.
- Reports are built from configurable blocks and can be exported as PDF.

## 8. Experience, performance and reliability

- Reliable and scalable with thousands of tenants.
- Feels instant. After the first load at the start of a work session, the user should not wait on loading while navigating or working.
- Live data: the app checks regularly for new or changed data and updates itself. Periodic checking is acceptable.
- Installable PWA on all platforms and devices.
- Offline and weak-connection use is planned for v2. The v1 architecture must not turn it into a rewrite.
- Accessibility: **WCAG 2.2 level AA**.
- Reliability targets: **99.9 % availability** (about 45 minutes of downtime a month at most); **at most 5 minutes of data lost** in a failure; **back online within 4 hours**. Whether the 4-hour target also covers the loss of a whole hosting region is open (`docs/OPEN_QUESTIONS.md`, D4). These are design targets; what is promised in contracts is open (B3).

## 9. Sign-in, billing, operations

- Sign-in: fast, low-friction options for users who want speed, and every strong method for those who need it. Users can stay logged in if they prefer. For every user:
  - passkeys (fingerprint or face unlock);
  - an authenticator-app second factor;
  - one-time sign-in by email (sent as a six-digit code, which works inside an installed app; see `docs/plan/decisions/014-sign-in-sessions-and-identity.md`);
  - email and password;
  - sign-in with Google or Microsoft.
- Company single sign-on (SAML and OIDC) and automatic user provisioning (SCIM) on higher plans only.
- Each tenant sets its own policy for session length and required sign-in methods.
- Billing: Stripe subscriptions and renewals, with automatic onboarding for tier 1. Normal signup takes a card and starts the paid plan at once.
- Free trials: available **sometimes, not always**. Staff decide when a trial is offered (for example for a campaign, a plan or one prospect), how long it lasts and whether a card is needed to start it.
- Non-payment, in stages:
  1. an alert shown at login only to the person responsible for payment, so other employees do not see it, and emails to that person;
  2. after a grace period (default 14 days), **restricted access**: users can still open and read their data, and only some features keep working;
  3. later (default 30 days after the payment failed), **access is shut completely**, except the payment page for the person responsible for payment;
  4. **the data is kept** throughout. Non-payment never deletes data by itself; paying restores access.
  - Staff can override, change the stages and their timings in settings, and apply different rules to different tenants.
- Usage monitoring in the admin app: API calls, storage, seats and similar, per tenant.
- Public API and webhooks: **on higher plans only**. API calls are metered. The platform's own apps use the same API; that internal use is not limited by plan.
- Compliance: everything required to sell to large businesses, except industry-specific regimes (health, payments, government). **GDPR from day one.** Controls designed for **SOC 2 Type II and ISO 27001**: audit logs, access control, encryption, backups with tested restore, export and deletion per tenant. Certification itself comes later.

## 10. AI

- Best-in-class AI capabilities across the product. An AI chat is one of the block types.
- The AI reads and acts only through the same permission and action layer as the user it serves. No tenant's data reaches another tenant.
- Usage is metered per tenant and limited by plan. The model provider is replaceable.
- Scope, in this order: chat over the tenant's own data; actions with the user's confirmation (create or update records, run workflows); help for staff when building pages and templates.

## 11. Planned for v2 (must not be blocked by v1 choices)

- Portals for a tenant's own customers or suppliers, and public links.
- Offline use.

## 12. How correctness is proven

- Nobody reads code, and no person reviews it (section 1). Correctness is proven by commands: automated tests for tenant isolation, permissions and every requirement, run on every change.
- Security review is done by Claude: a threat model kept up to date, and an independent Claude review of every change to tenant isolation, sign-in and permissions before it ships.

## 13. Inputs left blank

Six items in the owner's original answers were left blank (numbers 4, 8, 24, 33, 34 and 35 of an earlier question list that is not in the repository). The owner chose to leave them blank on 7 December 2026. Nothing is inferred from them.
