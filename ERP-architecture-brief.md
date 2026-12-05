# ERP platform: architecture brief

Prepared 5 December 2026. No code exists yet.

This file does two things. Part 1 tells you (Claude) what to do in this session. Parts 2 to 5 hold the owner's requirements, the assumptions that are still unconfirmed, the points that need an explicit answer, and a checklist of the decisions to cover. Read all of it before you start.

---

## Part 1. Your task in this session

Act as the principal architect of a new multi-tenant ERP platform. Decide how it should be built: the system structure, the tech stack, the way configuration and data are modelled, and the build order.

The test of a good result: once the core exists, the platform can meet any client request by adding block types, templates and configuration, without the core structure being reworked.

**This session produces decisions and documents only. Do not write application code, scaffold a project, or create accounts.**

### How to work

1. **Choose the stack from scratch.** The owner is not committed to any vendor, framework or language. Ignore any services or tools that happen to be connected to the owner's account or session; they are not a preference. The one vendor the owner named is Stripe for subscription billing (section 2.9): treat it as the default, check that it fits, and say so if something else is better.
2. **Check facts against current sources.** For every service or framework you seriously consider, read its current documentation and pricing instead of relying on memory. Record the URL and the date. Look for hard limits that rule an option out at this scale: custom domains and TLS certificates per account, email sending domains per account, database connections and row-level security at thousands of tenants, regions available in the EU and North America, price at 5,000 tenants.
3. **Compare real options, then pick one.** For each layer, weigh at least two serious candidates against the goals, choose one, and state what would change your mind. "It depends" is not an answer. Where a choice rests on something unknown, take the default and log the question.
4. **Design for the person building it.** The owner builds alone with Claude Code and is not a developer. Nobody will review code by reading it. That makes the following real requirements:
   - mainstream, well-documented, strongly typed technology that coding agents handle reliably;
   - as few vendors and moving parts as the goals allow;
   - managed services in place of anything self-hosted;
   - automated checks that prove correctness, above all for tenant isolation and permissions;
   - ways for the owner to confirm that work is right without reading code;
   - technology common enough that a developer hired later can take over.
5. **Mark how reversible each decision is.** Spend the most care on the ones that are expensive to change later: the tenancy model, how configuration and custom data are stored, where permissions are enforced, how the client keeps data in sync.
6. **Challenge your own result.** Before you finish, have a separate subagent that has not seen your reasoning review the documents as a sceptical senior engineer. Ask it: where does this break at 5,000 tenants; where could one tenant see another's data; which requirement in Part 2 is not actually met; what is over-engineered for a solo builder. Fix what it finds, and list what you chose not to fix and why.
7. **Do not stop to ask questions.** Proceed on the assumptions in Part 3. Put anything only the owner can decide into `docs/OPEN_QUESTIONS.md`, each with your recommended default.
8. **Write for a non-developer.** Each document opens with a plain-language summary. Define a technical term the first time it appears.

### What to deliver

Write these files in `docs/`:

| File | Contents |
| --- | --- |
| `ARCHITECTURE.md` | One-page plain-language summary first. Then the full design: system shape, apps and packages, how a request flows, tenancy, the configuration engine, the block system, the logic layer, permissions, the performance approach. |
| `STACK.md` | One row per layer: the choice, alternatives rejected and why, limits checked, source URLs with date, exit path if the vendor fails. |
| `decisions/NNN-title.md` | One short record per significant decision: context, options, choice, consequences, reversibility, when to revisit. |
| `DATA_MODEL.md` | Core entities and the metadata model (templates, pages, blocks, record types, fields, permissions, versions), including how custom record types and fields are physically stored. |
| `ROADMAP.md` | Build phases in order, each ending in something that can be shown working. Phase 1 is a thin end-to-end slice. States what waits for v2. |
| `COSTS.md` | Estimated monthly running cost at 100, 1,000 and 5,000 tenants, with the assumptions behind the numbers. |
| `RISKS.md` | The ten largest risks with mitigations, including any requirement that cannot be met literally. |
| `OPEN_QUESTIONS.md` | Decisions for the owner, each with a recommended default. |

End your final message with: the ten most important decisions in plain language, the running cost at each scale, and the three questions the owner most needs to answer.

---

## Part 2. Requirements confirmed by the owner

### 2.1 Business

- The owner sells an ERP to client companies (tenants) through the owner's own platform.
- The owner's company runs its own operations on the same platform. Its version is the client ERP plus staff-only modules and wider permissions.
- Markets for the first two to three years: the European Union and North America.
- Scale: hundreds of tenants in year 1, thousands by year 3.
- The platform serves any industry and any company structure.
- Three tiers:
  1. **Tier 1**: the standard app from a template, no customization. Self-service signup and payment, fully automatic onboarding with no staff involved.
  2. **Tier 2**: the tenant's admins customize their own team's app themselves.
  3. **Tier 3**: everything custom, done by the owner's staff.
- Build order: core infrastructure first, with no business modules. Then one module, probably CRM. After that, growth comes from new block types and templates.
- Built by the owner alone with Claude Code. Managed services are preferred to anything self-hosted.

### 2.2 Apps and codebase (already decided)

- One monorepo with shared packages (UI, ERP modules, data models, business logic). No forked codebases.
- **Client app**: used by all tenants. Tenant-side admins are an ordinary role inside it.
- **Admin app** at admin.mydomain.com: the owner's staff only. Cross-tenant access, tenant creation, billing. Stricter auth rules (mandatory 2FA, tighter access) and a more privileged database role.
- No admin code or routes ship in the client app.

### 2.3 Tenancy and access (already decided)

- One multi-tenant deployment. No separate deployment per client.
- Three ways to reach it, all working at the same time, per tenant:
  1. **Shared address**, app.mydomain.com. The tenant is resolved after login from the user's membership. A user who belongs to several tenants sees a picker.
  2. **Subdomain**, acme.mydomain.com. The tenant is resolved from the hostname before login, so the login page can be branded.
  3. **Custom domain**, erp.acme.com. The client points DNS at the platform. Premium option. Sometimes set up by the tenant in self-service, sometimes by staff.
- A session does not need to carry across hosts. Logging in again after changing host is acceptable.
- Data: one shared database with `tenant_id` is the default. A dedicated database must be possible for tenants that require it.
- Tables may become very large. The owner asked whether a database per user, tables per user, or grouping users would make large tables faster; see point 4 in Part 4.

### 2.4 Configuration without code (the central requirement)

- Everything is configurable from the admin app without rewriting code, including the admin app itself. The list is not exhaustive: navigation, page layout, module settings, branding, UI, custom fields on existing records, entirely new record types, computed fields, numbering schemes, workflows and approval chains, automations, permissions, PDF and print templates, reports, translations.
- From the admin app, staff either deploy a saved template to a tenant or create a new one: define the navigation, then build each page block by block.
- A block (the owner says "module") is a pre-coded, configurable building unit. Block types must be able to cover anything, for example a KPI for any period or scope, input fields and forms, lists, an AI chat. Adding a block type must not require changes to the core.
- Beyond pre-coded blocks, new things can be created inside the app, including new data sources.
- Custom logic comes in two levels:
  - formulas plus visual builders for workflows and queries, for everyone allowed to customize;
  - small sandboxed scripts written inside the admin app, for the owner's staff only. Tenants do not write scripts.
- Navigation can take any shape and can nest: navigation inside a page, subpages, navigations inside other navigations, and pages that open from a button inside a page or subpage.
- Each user can be on a different template depending on role and access. Two people in the same company may never share the same navigation or pages.
- Who customizes what:
  - staff customize the app the owner's own employees use, the templates for new tenants, and existing tenants' apps;
  - tenants on eligible tiers customize their own team's app.

### 2.5 Versions and rollout

- Draft and publish, preview before deploy, rollback.
- Editing a template must not change the app of tenants already using it, unless that is intended.
- It must also be possible to push a change, such as a new feature, to many templates or many tenants and users at once.
- A feature can be limited to tenants on a given plan.

### 2.6 Permissions

- Fixed roles, custom roles per tenant, record-level rules ("sales reps see only their own deals"), field-level rules ("hide cost price"), scoping by branch or department.
- Roles are never hard-coded. Every company defines its own structure and what each role can reach.
- Only the owner's staff can reach every tenant's data and apps, and not all staff can. Staff roles are customizable in the same way.

### 2.7 ERP foundations

- Several legal entities in one tenant, several warehouses, several currencies.
- Tax modules that handle everything for the tenant.
- Multi-language, including Arabic (right-to-left).
- Invoices are sent from the tenant's own email domain.
- Reports are built from configurable blocks and can be exported as PDF.

### 2.8 Experience and performance

- Reliable and scalable with thousands of tenants.
- Feels instant. After the first load at the start of a work session, the user should not wait on loading while navigating or working.
- Live data: the app checks regularly for new or changed data and updates itself. Periodic checking is acceptable.
- Installable PWA on all platforms and devices.
- Offline and weak-connection use is planned for v2. The v1 architecture must not turn it into a rewrite.

### 2.9 Sign-in, billing, operations

- Sign-in: fast, low-friction options for users who want speed, and every strong method available for those who need it. Users can stay logged in if they prefer.
- Billing: Stripe subscriptions and renewals, with automatic onboarding for tier 1.
- Non-payment:
  - an alert shown at login only to the person responsible for payment, so other employees do not see it;
  - emails to that person;
  - loss of access after a grace period, for example two weeks;
  - staff can override, change the rules in settings, and apply different rules to different tenants.
- Usage monitoring in the admin app: API calls, storage, seats and similar, per tenant.
- Compliance: everything required to sell to large businesses, except industry-specific regimes.
- AI: best-in-class AI capabilities across the product. An AI chat is one of the block types.

### 2.10 Planned for v2 (must not be blocked by v1 choices)

- Portals for a tenant's own customers or suppliers, and public links.
- Offline use.

---

## Part 3. Assumptions to proceed on (not confirmed by the owner)

Work from these defaults. Repeat them at the top of `OPEN_QUESTIONS.md` so the owner can correct them.

1. **Tenant size.** A typical tenant has 5 to 200 users; the largest have a few thousand. The biggest tables reach hundreds of millions of rows across the platform.
2. **Regions.** Data is hosted in the EU by default, with a North American region available. A tenant's region is chosen at creation. Dedicated-database tenants choose their region.
3. **Compliance targets.** GDPR from day one. Controls designed for SOC 2 Type II and ISO 27001: audit logs, access control, encryption, backups with tested restore, export and deletion per tenant. Certification itself comes later.
4. **Enterprise sign-in.** SSO (SAML and OIDC) and SCIM user provisioning, limited by plan. Passkeys, authenticator-app 2FA and email magic links for everyone. Each tenant sets its own policy for session length and required methods.
5. **AI.** The AI reads and acts only through the same permission and action layer as the user it serves. No tenant's data reaches another tenant. Usage is metered per tenant and limited by plan. The model provider is replaceable. Scope, in order: chat over the tenant's own data; actions with confirmation (create or update records, run workflows); help for staff when building pages and templates.
6. **API.** Every tenant gets an API and webhooks, since API calls are metered. The apps use the same API.
7. **Languages.** English first. Any language can be added from the admin app. Right-to-left is in the design system from the start. Translations cover configured labels as well as built-in text.
8. **Mobile.** PWA only. No native apps.
9. **Accessibility.** WCAG 2.2 AA, which large buyers commonly require.
10. **Reliability and speed targets.** None were given. Propose targets for uptime, data-loss window and recovery time, plus response-time budgets for navigation and server calls, and design to them.
11. **Budget and deadline.** None were given. Show the cost at three scales and a phased roadmap.

Six items in the owner's original answers were left blank (numbers 4, 8, 24, 33, 34 and 35 of an earlier question list that is not available here). Infer nothing from them.

---

## Part 4. Points that need an explicit answer

1. **Admin boundary against tenant self-customization.** No admin code ships in the client app, yet tier 2 tenant admins must use the page and template builder inside the client app, and the admin app must be configurable by the same engine. Define exactly what is admin-only (cross-tenant access, tenant lifecycle, billing operations, impersonation, staff scripts, release management) and what is a shared builder package limited to one tenant.
2. **Three things are being called "the admin app".** They are the staff control plane, the owner's own company workspace, and the builder. Say whether the owner's company is modelled as an ordinary tenant with extra entitlements, and how staff-only blocks stay out of the code delivered to clients.
3. **"Without limits" has to become named extension points.** List them (block types, data sources, formula functions, workflow steps, staff scripts, integrations) with the limits of each, so "anything a client asks for" maps to one of them. State plainly what would still require core work.
4. **The per-user database question.** Answer the owner directly, with reasons: would a database or tables per user, or per group of users, help with very long tables? Compare that with indexing, partitioning, archiving, pre-computed totals and a separate reporting store. Define when and how a tenant moves to a dedicated database.
5. **Storage of custom record types and fields.** This is probably the most consequential choice. It must support indexing, filtering, reports, KPIs over any period, computed fields, record-level and field-level permissions and financial-grade integrity, across thousands of tenants and in dedicated databases too. Compare the realistic options and test your choice against a worst-case tenant.
6. **Template updates against local changes.** Reconcile three needs: editing a template leaves existing tenants untouched; a feature can be pushed to many tenants at once; a tenant's own customizations survive upgrades. Cover version pinning, layered overrides, bulk rollout with preview, and rollback.
7. **Instant feel against correctness.** A local cache makes the app feel instant, but it must never show data beyond the user's permissions. It must also cope with a permission or template change in mid-session, two people editing the same record, and data sets too large to hold on the device. Choose the sync approach with v2 offline use in mind.
8. **ERP primitives that belong in the core.** Business modules come later, but some things cut across all of them: legal entities, currencies and exchange rates, numbering sequences (gap-free where the law requires it), period locking, an unchangeable audit trail for financial documents, a tax layer that can cover EU VAT, North American sales tax and e-invoicing rules, document rendering to PDF, attachments. Decide which are core.
9. **Staff scripts.** Define the sandbox, its limits, how secrets are handled, auditing and versioning. Scripts must not run in the same trust zone as the core. Decide whether they also power custom data sources and integrations.
10. **Email from the tenant's domain.** Each tenant verifies its own sending domain (DKIM, SPF, DMARC). This has to work for thousands of tenants, with a fallback sender for tenants that have not set it up.
11. **Compliance is partly organizational.** Separate what the architecture supplies (controls and evidence) from what the company must do itself (policies, audits, penetration tests, data-processing agreements, a list of subprocessors).
12. **Scope against one non-developer builder.** The full list is comparable to mature low-code ERP platforms built by large teams. Say plainly what is realistic. Order the work so each phase is usable and sellable. Name what to buy instead of build.

---

## Part 5. Decision checklist

Cover every item. Each one gets a row in `STACK.md` or a decision record.

**Structure**
- Language, frameworks, monorepo layout, package boundaries, and what each app is allowed to import.
- API style and contract, validation, versioning, public API and webhooks, rate limits.

**Front end**
- Rendering model and routing that support nested navigation, subpages, modals and drawers.
- Local data cache, prefetching, optimistic updates, how and how often data refreshes.
- Loading block code on demand so the app stays fast as block types multiply.
- Design system with theming for tenant branding and right-to-left layouts.
- PWA installability and notifications.

**Data and tenancy**
- Database engine and managed host; shared and dedicated topologies; routing a request to the right database.
- Tenant isolation: where it is enforced and how it is tested automatically.
- Schema migrations across many databases; backups; restore, export and deletion for a single tenant; regions.
- Storage of custom record types and fields (Part 4, point 5).
- Reporting and KPI aggregation over large data.
- Search.
- File storage.

**Configuration engine**
- How templates, navigation, pages, blocks, record types, fields, permissions, print templates and translations are represented as versioned data.
- Inheritance layers: base template, tenant, role, user.
- Draft, preview, publish, rollback, bulk rollout.
- What happens to saved configuration when a block type changes.
- The block contract: settings schema, data needs, permissions, events and actions, translation, print and PDF output, responsive behaviour.
- How blocks on the same page talk to each other.

**Logic**
- Formula language for computed fields, validation, conditional display and numbering.
- Workflow and automation engine: triggers, schedules, approval chains, retries, long-running steps.
- Script sandbox for staff.
- Background jobs and queues.

**Access**
- Permission engine and every place it is enforced, including reports, exports, search, AI, the API and scripts.
- Sign-in methods, sessions per host, tenant policies, SSO and SCIM.
- The separate auth boundary for the admin app.
- Staff access to tenant data: granular staff roles, impersonation with audit, time-limited access.
- Subdomains, custom domains, automatic TLS, tenant resolution from the hostname.

**Product services**
- Billing, plans, entitlements, feature flags, seat and usage metering, non-payment rules, automatic provisioning for tier 1, tax on the owner's own subscriptions.
- Email from the platform and from tenant domains; in-app and push notifications.
- PDF generation and print templates.
- AI layer: provider access, grounding in tenant data, permission checks, metering, evaluation.
- Translation management.

**Operations**
- Hosting, CDN, environments, preview deployments, CI/CD, release and rollback.
- Logs, metrics, tracing, error tracking, audit log, per-tenant usage dashboards, alerts the owner can understand.
- Security: threat model, secrets, encryption and key management, disaster recovery.
- Cost model.

**Working method with Claude Code**
- Repository conventions and the contents of `CLAUDE.md`.
- Test strategy: unit, integration, end-to-end, tenant-isolation tests, permission tests.
- How the work divides into chunks that can each be proven done by commands.
- How the owner checks a finished chunk without reading code.
