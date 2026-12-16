# Requirements: what the owner wants

Confirmed by the owner. First written 5 December 2026 as the architecture brief (`ERP-architecture-brief.md`, now removed); the assumptions it listed, and then the open questions of sections B, C and D, were answered by the owner on 7 December 2026 and are recorded here as requirements (section 14 lists where each numbered answer is).

## Summary in plain language

This is the one place that says what the platform must do. Every other document describes how it is built (`docs/ARCHITECTURE.md`, `docs/SPEC.md`) or how it will be built (`docs/plan/`). When another document disagrees with this one, this one wins and the other is wrong. Questions the owner has not answered yet are in `docs/OPEN_QUESTIONS.md`, each with the default that applies until then; answered ones keep their number here (section 14). The owner's decisions about the launch checklist (security findings, extras in the plan) are the `OWNER:` lines of `docs/DECISIONS.md`.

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
- Which features each tier and plan contains is **not fixed**: plans and features are data, staff assign features to plans, and the owner defines the tiers precisely later (C6). **At launch** there is one paid plan, priced per seat, with the builder and every extra built for tenants (C1; `docs/DECISIONS.md`, `OWNER:` lines).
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
  2. **Subdomain**, `acme.vanyreapp.com`. The tenant is resolved from the hostname before login, so the login page can be branded. Tenant subdomains live on their own domain name, separate from the platform's own (D6), so that browsers treat a tenant's address and the platform's sign-in and staff addresses as unrelated sites.
  3. **Custom domain**, `erp.acme.com`. The client points DNS at the platform. Premium option. Sometimes set up by the tenant in self-service, sometimes by staff.
- Domain names (D5, D6): **`vanyretechnologies.com`** is the main domain, for the platform's own addresses (the website, the shared address `app.`, the staff console `admin.`); **`vanyreapp.com`** holds every tenant subdomain. Two more names are bought now and used when the work that needs them is built: one for fallback email (sent for tenants whose own email domain is not connected yet) and one for downloads of uploaded files. The main and tenant names appear in every tenant's DNS records and links, so they never change.
- White-labelling (C7): the app, the sign-in page on the tenant's own address (logo and colours), emails (once the tenant's own sending domain is verified) and the welcome page carry the tenant's brand. A small platform name stays on screens where people type credentials, so users can tell a real sign-in page from a fake one, and on the fallback email sender. Passkey prompts always show the platform's domain; that cannot be avoided.
- A session does not need to carry across hosts. Logging in again after changing host is acceptable.
- Data: one shared database with `tenant_id` is the default. A dedicated database must be possible for tenants that require it.
- Regions: data is hosted in the EU (Frankfurt) by default, with a North American region available. A tenant's region is chosen when it is created. Tenants with a dedicated database choose their region. The North American region is built when the first customer who needs it signs, not before launch (D9). North American tenants are hosted in the US; a tenant that requires Canada gets a dedicated database at a host with a Canadian region (B2).
- What "EU data" means (B1): tenant business data and sign-in data are stored and processed in Frankfurt. Accepted and said plainly in the privacy notice and the data-processing agreement: encrypted traffic may be opened at the hosting provider's nearest edge location, which may be outside the EU, and email sending, payments and the AI provider process limited personal data outside the EU under their data-processing agreements (error reports stay in Sentry's EU region). Revisited when a signed customer requires otherwise.
- Tables may become very large. The owner asked whether a database per user, tables per user, or grouping users would make large tables faster; the answer is `docs/plan/decisions/008-large-tables-and-the-per-user-database-question.md`.
- A single record type that grows very large in one tenant (about 1 to 5 million records) moves to its own table **automatically**: the platform detects it and prepares the move, and staff at most confirm it with one click in the admin app. Until it has moved, filters on such a type use indexed fields (D2).

## 4. Configuration without code (the central requirement)

- Everything is configurable from the admin app without rewriting code, including the admin app itself. The list is not exhaustive: navigation, page layout, module settings, branding, UI, custom fields on existing records, entirely new record types, computed fields, numbering schemes, workflows and approval chains, automations, permissions, PDF and print templates, reports, translations.
- From the admin app, staff either deploy a saved template to a tenant or create a new one: define the navigation, then build each page block by block.
- A block is a pre-coded, configurable building unit. Block types must be able to cover anything, for example a KPI for any period or scope, input fields and forms, lists, an AI chat. Adding a block type must not require changes to the core.
- Beyond pre-coded blocks, new things can be created inside the app, including new data sources.
- Custom logic comes in two levels:
  - formulas plus visual builders for workflows and queries, for everyone allowed to customize;
  - small sandboxed scripts written inside the admin app, for the owner's staff only. Tenants do not write scripts. Scripts may run for tenants with strict data-location rules; a per-tenant switch turns them off where a contract requires (B6).
- Tenants on tier 2 and above may call outside systems from their workflows, through connectors the platform has approved (C6).
- Navigation can take any shape and can nest: navigation inside a page, subpages, navigations inside other navigations, and pages that open from a button inside a page or subpage.
- Who customizes what:
  - staff customize the app the owner's own employees use, the templates for new tenants, and existing tenants' apps;
  - tenants on eligible tiers customize their own team's app.

### 4.1 One app per role, and as many roles as wanted (added 7 December 2026)

- **Every role can have its own app**: its own navigation, its own pages, its own home page and its own block layout. Two people in the same company need not see the same navigation or pages.
- **A tenant can create as many roles as it wants.** There is no fixed upper limit on the number of roles, on how many roles one page or navigation item can be given to, or on how much configuration a tenant's apps can hold, other than fair-use limits that staff can raise per tenant.
- This applies in every tenant, including the owner's own company (tenant number one, section 1). The owner's staff roles in the admin app follow the same rule for what each role can reach (section 6): they are data, unlimited in number. Until then the staff console's own screens (tenants, billing, operations) stay hand-built; giving each staff role its own layout of the admin console comes with the staff-only workspace (D8; `docs/plan/ROADMAP.md`, F18).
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
- Tax modules that handle everything for the tenant. Invoicing is built first for Sweden and the EU's common e-invoicing format (EN 16931); other countries follow as customers need them, and the mandate dates are re-checked when that work starts (C4).
- Accounting works for Sweden and the United States at launch and adapts to the country (added 9 December 2026). Each country is a country pack held as data, not code: starter chart of accounts, tax rules and rates, tax reports, invoice legal mentions and numbering rules, e-invoice formats, fiscal-year default, date, number and currency defaults. A workspace and each legal entity use the pack of their country; adding a country is adding a pack and its tests. First packs: Sweden (EU VAT, SIE, Peppol) and United States. Tax rates come only from a country pack (maintained by staff, tested) or the tax-provider adapter; a tenant never types a tax rate. For an entity in a country without a pack, accounting and invoicing are not offered until a pack exists (or the provider covers it), and the workspace says so.
- Selling in several countries: the tax is chosen from the seller entity, the buyer's location and the item type: EU domestic VAT, EU B2B reverse charge, EU B2C distance sales (OSS), exports zero-rated, US sales tax by destination with economic-nexus thresholds tracked per state.
- United States: sales tax for states, counties and cities through a tax-provider adapter (first Stripe Tax's calculation API, a fake in tests; no manual-rate fallback: if the provider is unavailable the invoice stays a draft and is retried, never issued with a guessed or typed rate); no VAT; a US starter chart; nexus tracking per state; a report of sales tax due per jurisdiction; a vendor 1099 flag and yearly 1099-NEC totals; a fiscal year that starts in any month.
- Multi-language, including Arabic (right-to-left). **English only at launch.** Right-to-left layout is part of the design system from the start. Any further language can be added from the admin app. Translations cover configured labels as well as built-in text.
- Invoices are sent from the tenant's own email domain.
- Reports are built from configurable blocks and can be exported as PDF.

## 8. Experience, performance and reliability

- Reliable and scalable with thousands of tenants.
- Feels instant. After the first load at the start of a work session, the user should not wait on loading while navigating or working.
- Live data: the app checks regularly for new or changed data and updates itself. Periodic checking is acceptable: colleagues' changes appear within about 30 seconds at launch, and within about 15 seconds once the change feed is built (D3).
- Installable PWA on all platforms and devices.
- Offline and weak-connection use is planned for v2. The v1 architecture must not turn it into a rewrite.
- Accessibility: **WCAG 2.2 level AA**.
- Reliability: **99.9 % availability** (about 45 minutes of downtime a month at most); **at most 5 minutes of data lost** in a failure; **back online within 4 hours**, including when a whole hosting region is lost (D4), once the standby copy in a second region exists. That standby is a later improvement, not a launch item, and where it lives is decided when it is switched on (D10): the build prepares it to work with any PostgreSQL host and leaves it switched off. From launch, every database is also copied each night to a second provider in another EU region, so that until the standby exists the loss of the whole Frankfurt region, of the database host or of its account means back within about a day with at most one day of data lost.
- The 99.9 % is **promised in customer contracts from launch, with service credits** when it is missed (B3), although the providers underneath promise less; the credit for one month is capped at that month's fee, and availability is measured from outside, with a public status page, from launch (B7).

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
- A free trial that ends without payment: read-only for 30 days, then closed, then deleted under the rule for closed accounts below. Staff can extend (C9).
- A tenant that **closes its account** (B4): the account is deleted 30 days after closing; the audit log is kept 7 years; record history is kept for the life of the record, financial documents at least 7 years; deleted data leaves the last backup after about four months. Tenants can lengthen these, not shorten them below legal minimums.
- Staff access to a tenant's data (B5): the owner's staff do not need the customer's permission or approval to enter a customer's workspace (owner, 9 December 2026); which staff may do what is set by staff role. Every staff access is recorded in the audit log (GDPR, SOC 2), and the tenant's admins are always notified and can see the log.
- Usage monitoring in the admin app: API calls, storage, seats and similar, per tenant.
- Public API and webhooks: **on higher plans only**. API calls are metered. The platform's own apps use the same API; that internal use is not limited by plan.
- Compliance: everything required to sell to large businesses, except industry-specific regimes (health, payments, government). **GDPR from day one.** Controls designed for **SOC 2 Type II and ISO 27001**: audit logs, access control, encryption, backups with tested restore, export and deletion per tenant. Certification itself comes later.

## 10. AI

- Best-in-class AI capabilities across the product. An AI chat is one of the block types.
- The AI reads and acts only through the same permission and action layer as the user it serves. No tenant's data reaches another tenant.
- Usage is metered per tenant and limited by plan. The model provider is replaceable.
- Models (C2): **the best model by default, on every plan** (today Claude Opus 5.5); **Claude Fable 5.2**, the most capable, where a task needs it; a cheaper model only for a task where measurement shows it performs as well (an evaluation set per task, `docs/plan/ROADMAP.md` F13). A monthly allowance per plan, then metered or stopped.
- The agent harness (the code that runs the model's steps, tools and confirmations) matters as much as the model. The choice between building it, using an open-source one and using one run by the AI provider is made in `docs/plan/decisions/023-ai-layer.md`, "Harness".
- Scope, in this order: chat over the tenant's own data; actions with the user's confirmation (create or update records, run workflows); help for staff when building pages and templates.

## 11. Planned for v2 (must not be blocked by v1 choices)

- Portals for a tenant's own customers or suppliers, and public links.
- Offline use.

## 12. How correctness is proven

- Nobody reads code, and no person reviews it (section 1). Correctness is proven by commands: automated tests for tenant isolation, permissions and every requirement, run on every change.
- Security review is done by Claude: a threat model kept up to date, and an independent Claude review of every change to tenant isolation, sign-in and permissions before it ships.

## 13. Inputs left blank

Six items in the owner's original answers were left blank (numbers 4, 8, 24, 33, 34 and 35 of an earlier question list that is not in the repository). The owner chose to leave them blank on 7 December 2026. Nothing is inferred from them.

## 14. Answered questions, by number

The owner answered these questions of `docs/OPEN_QUESTIONS.md` on 7 December 2026 (B7 and D11 were opened and answered the same day; D10 is answered in part). Other documents cite them by number; each answer is written once, in the section named here.

| # | Subject | Answer in |
| --- | --- | --- |
| B1 | What "EU data" means | section 3 |
| B2 | Canadian data residency | section 3 |
| B3 | Uptime promised in contracts | section 8 |
| B4 | Retention after an account is closed | section 9 |
| B5 | Staff access to a tenant's data | section 9 |
| B6 | Staff scripts and data location | section 4 |
| C1 | Plans and prices at launch | section 1 |
| C2 | AI models | section 10 |
| C4 | Countries first for invoicing | section 7 |
| C6 | Connectors to outside systems; tiers stay flexible | sections 1 and 4 |
| C7 | White-labelling | section 3 |
| C9 | Free trial that ends without payment | section 9 |
| D2 | Very large record types | section 3 |
| D3 | How quickly colleagues' changes appear | section 8 |
| D4 | Recovery when a whole hosting region is lost | section 8 |
| D10 | The standby region later, nightly copies from launch (where the standby lives stays open) | section 8 |
| B7 | Service credits capped although the providers promise less | section 8 |
| D11 | Frozen contract tests: standing consent, the build never pauses for it | `docs/DECISIONS.md`, `OWNER:` lines; `CLAUDE.md` |
| D5 | Domain names | section 3 |
| D6 | A separate domain for tenant addresses | section 3 |
| D8 | Hand-built staff console screens until F18 | section 4.1 |
| D9 | Accepted departures and the North American region after launch | section 3 (region); the departures are accepted as `docs/plan/RISKS.md` lists them, "Requirements that cannot be met exactly as written" |

## 15. Lead finding (added 16 December 2026)

Confirmed by the owner on 16 December 2026, in the conversation "Leadrank automation integration". The design is `docs/design/part-39.md`.

- **What.** The lead-finding automation of the owner's own project leadrank (`github.com/Abdes77/leadrank`, private) comes into the platform, for **every tenant**. It is rebuilt inside the platform; the platform does not call leadrank as an outside service. leadrank itself is left untouched.
- **Independent parts.** The automation is cut into parts, and every part only does its own job, independently, handing over through a written interface:
  1. **The planner.** It is given information about the business and decides where and how to target, filter and score leads. Its output is a saved plan.
  2. **The runner.** It is fed the output of the planner and just executes it. It decides nothing.
  3. **Learning.** Results from any channel become measured rates, test groups (A/B tests) and suggested adjustments. It never changes a plan itself.
  Either automation can be chosen and used on its own, from any member's app that has the module.
- **Email marketing comes later, separately.** The automation will be connected to email marketing and use its data to make adjustments and run A/B tests. That is a separate module, built separately. This work only leaves the interface it plugs into.
- **Sources.** The automation does not work only with Google Maps: it works with every possible source, limited only by the budget. New sources can be added.
- **Filtering and scoring** are flexible enough to match any way of filtering and scoring leads.
- **Scale.** It is planned in the best way to scale, while enabling the platform to scale too. It is reliable, and it adds no more code than necessary.
- **Scope.** Everything leadrank does, in four stages, each built and merged on its own: (1) plan, search, filters, do-not-contact lists, scoring, leads in the CRM; (2) reading company websites, buying signals, contacts; (3) the rest of leadrank's lead sources; (4) learning from results.
- **No screens yet** ("engine only", section 4 and the owner's rule of 9 December 2026): only the automations and their API are built. They are started from workflows, schedules and the API. The screens wait for the owner's mockups.
- **Money.** The owner's accounts pay for everything (Apify for the searches, the AI provider). Tenants pay the owner for the lead generation service, so what a search costs is not charged on to them. Every search and AI call is counted per tenant, with a spending cap per run and per month that is never exceeded.
- **Who has it.** There is no switch that staff turn per tenant. The module is on for everyone, and staff include it only in the template that some companies use. A tenant whose template does not include it can spend nothing.
- **Measures** (each with its target):
  - Same results as leadrank: on leadrank's own labelled sample data, at least 98 % of the matching, filter and scoring decisions are identical, and every difference is explained in writing.
  - Plans work unattended: on a set of 20 business descriptions from different industries and countries, at least 95 % get a complete, valid plan with no person involved, and no plan that breaks a rule reaches a run.
  - Runs never lose or repeat: with runs killed and resumed and deliveries repeated, 0 lost leads, 0 duplicate leads, 0 searches paid twice; the same plan on the same data always gives the same scores.
  - Speed and scale: one tenant's run of 5,000 leads finishes in under 2 hours, and 100 tenants running at the same time leave the app's normal pages as fast as today.
  - Always: 0 data leaks between tenants; 0 times a spending cap is exceeded.
- **Defaults the owner saw and accepted** (16 December 2026):
  - Reuse before port: the platform's records, background jobs, gate for outgoing calls, AI kit and the website crawl of part 37 are used; results come from the CRM's own deals, not from CSV files.
  - Website reading always respects a site's robots rules.
  - Page-speed checks come from a public service, not from a browser of the platform's own.
  - A search result or a company's public pages are fetched once and reused for any tenant that needs them, for a set time; which tenant searched what stays private to that tenant.
  - Only leads that pass the filters become CRM records; raw material stays in the module's own tables and is purged on schedule.
  - Each tenant's country rules and retention periods for prospects' personal data are enforced as in leadrank.
- **Limits the owner accepted** (16 December 2026): no access controls are ever got around (no CAPTCHA solving, no login or paywall bypass, no block evasion); a rule can only use facts that some source or tool can collect; the AI writes rules and never judges a single lead; websites that show their content only through JavaScript are read only through a paid source; leads are not exclusive between tenants; scores start as estimates until results arrive; a run stops at its budget and resumes in the next period; the law of each country stays with each tenant.
