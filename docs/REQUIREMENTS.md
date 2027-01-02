# Requirements: what the owner wants

Confirmed by the owner. First written 5 December 2026 as the architecture brief (`ERP-architecture-brief.md`, now removed); the assumptions it listed, and then the open questions of sections B, C and D, were answered by the owner on 7 December 2026 and are recorded here as requirements (section 14 lists where each numbered answer is).

## Summary in plain language

This is the one place that says what the platform must do. Every other document describes how it is built (`docs/ARCHITECTURE.md`, `docs/SPEC.md`) or how it will be built (`docs/plan/`). When another document disagrees with this one, this one wins and the other is wrong. Questions the owner has not answered yet are in `docs/OPEN_QUESTIONS.md`, each with the default that applies until then; answered ones keep their number here (section 14). The owner's decisions in his own words are the lines of `docs/DECISIONS.md` that start `- OWNER (date`; they are found all through that file. Sections 17 to 23 were added on 22 December 2026 and sections 24 and 25 on 23 December 2026; the owner's messages behind them are kept word for word in `autobuild/OWNER_WORDS.md`.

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
- Which features each tier and plan contains is **not fixed**: plans and features are data, staff assign features to plans, and the owner defines the tiers precisely later (C6). **Several plans** (owner, 22 December 2026): staff create, change and retire plans in the admin app, and everything about a plan (its name, price, what it contains, its trial) can be changed and tested (section 17). This replaces the single launch plan of C1; the Standard plan that exists stays as the first of them.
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
  2. **Subdomain**, `acme.vanyre.app`. The tenant is resolved from the hostname before login, so the login page can be branded. Tenant subdomains live on their own domain name, separate from the platform's own (D6), so that browsers treat a tenant's address and the platform's sign-in and staff addresses as unrelated sites.
  3. **Custom domain**, `erp.acme.com`. The client points DNS at the platform. Premium option. Sometimes set up by the tenant in self-service, sometimes by staff.
- Domain names (D5, D6): **`vanyre.ai`** is the main domain, for the platform's own addresses (the website, the shared address `app.`, the staff console `admin.`); **`vanyre.app`** holds every tenant subdomain. Two more names are bought now and used when the work that needs them is built: one for fallback email (sent for tenants whose own email domain is not connected yet) and one for downloads of uploaded files. The main and tenant names appear in every tenant's DNS records and links, so they never change.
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
- On top of the role's app, every user arranges their own (section 21).

### 4.2 Blocks first (added 25 December 2026)

The owner's words, after an audit of what was built: "building everything with highly customizable building blocks so new features don't have to be coded but using a same reusable block everywhere it is needed and customize them through settings". Order 935 of the board; the audit's figures are in `docs/design/part-60.md`.

- **The build's own screens follow the same road as a tenant's admin.** A module's lists, forms, record pages and settings pages are configured pages made of the general blocks. They are not code written for one screen.
- **The order, before a screen or a part of one is coded:**
  1. an existing block with its settings, placed on a configured page;
  2. the existing block with one more setting, added to the block itself so that every screen can use it;
  3. a new block, only where 1 and 2 cannot do it, and then a general one: named for what it does and never for its module (`lines`, not `invoicing.lines`), with settings for everything that differs between its uses (the record type or source, the columns, the totals, the actions), and offered in the builder;
  4. a hand-coded page, only for what cannot be a block (the builder itself, signing in, the editors of workflows, formulas and translations, and the like), with its reason written down.
- **A module's settings are values of the settings registry**, shown by the one block that draws their form. No module gets its own settings table or its own settings form for values the registry can hold.
- **A module's own data and operations reach the blocks by name.** A module registers the views of its data and the operations a person may run; a page chooses among them in its configuration. Configuration never names a procedure and never carries code.
- **The screens coded by hand although blocks could make them are counted, and that number may only go down.** A screen that cannot be a block is listed with its reason. The screens coded before this rule are converted (part 60). Nothing that works is dropped: a converted screen keeps its address and does what it did.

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
- Billing: Stripe subscriptions and renewals, with automatic onboarding for tier 1. How a new company comes in (a card and the paid plan at once, or a free trial without a card) is part of an offer, which staff set and test (section 17); no way in is fixed as the normal one (our reading of the owner's "We should be able to change everything", 22 December 2026).
- Free trials: available **sometimes, not always**. Staff decide when a trial is offered (for example for a campaign, a plan or one prospect), how long it lasts and whether a card is needed to start it. Staff create and change trials and offers in the admin app, and signup completes a trial that needs no card (owner, 22 December 2026: "through the admin panel to be able to have free trials without a card").
- Non-payment, in stages:
  1. an alert shown at login only to the person responsible for payment, so other employees do not see it, and emails to that person;
  2. after a grace period (default 14 days), **restricted access**: users can still open and read their data, and only some features keep working;
  3. later (default 30 days after the payment failed), **access is shut completely**, except the payment page for the person responsible for payment;
  4. **the data is kept** throughout. Non-payment never deletes data by itself; paying restores access.
  - Staff can override, change the stages and their timings in settings, and apply different rules to different tenants.
- A free trial that ends without payment: read-only for 30 days, then closed, then deleted under the rule for closed accounts below. Staff can extend (C9).
- A tenant that **closes its account** (B4): the data of a customer who cancelled or closed is kept 90 days, from the last paid day or the closing, whichever is later, then the account is deleted; the audit log is kept 7 years; record history is kept for the life of the record, financial documents at least 7 years; deleted data leaves the last backup after about four months. Tenants can lengthen these, not shorten them below legal minimums.
  - How a cancellation ends (owner, 26 December 2026): "close at period end: access stops completely on the last paid day, no read-only time". To the question about cancelling he answered: "B but we might offer a version of the app that is very limited for free" (B is the sentence before). The free version is not built.
  - How long the data is kept (owner, 26 December 2026): "90 days". It replaces the 30 days of B4 for customers.
  - A trial that never paid keeps its 30 days after closing. Invoices keep their legal period, whatever happens to the account.
- Staff access to a tenant's data (B5): the owner's staff do not need the customer's permission or approval to enter a customer's workspace (owner, 9 December 2026); which staff may do what is set by staff role. Every staff access is recorded in the audit log (GDPR, SOC 2), and the tenant's admins are always notified and can see the log.
- Usage monitoring in the admin app: API calls, storage, seats and similar, per tenant.
- Public API and webhooks: **on higher plans only**. API calls are metered. The platform's own apps use the same API; that internal use is not limited by plan.
- Compliance: everything required to sell to large businesses, except industry-specific regimes (health, payments, government). **GDPR from day one.** Controls designed for **SOC 2 Type II and ISO 27001**: audit logs, access control, encryption, backups with tested restore, export and deletion per tenant. Certification itself comes later.

## 10. AI

- Best-in-class AI capabilities across the product. An AI chat is one of the block types.
- The AI reads and acts only through the same permission and action layer as the user it serves. No tenant's data reaches another tenant.
- Usage is metered per tenant and limited by plan. The model provider is replaceable.
- Models (C2): **the best model by default, on every plan** (today Claude Opus 5.5); **Claude Fable 5.2**, the most capable, where a task needs it; a cheaper model only for a task where measurement shows it performs as well (an evaluation set per task, `docs/plan/ROADMAP.md` F13). A monthly allowance per plan, then metered or stopped.
- The agent harness (the code that runs the model's steps, tools and confirmations) matters as much as the model. The owner's rule (14 December and 22 December 2026): an existing open-source harness under an MIT-style licence is adapted, not a new one built, "unless there is a benefit building one, that the results would be better than adapting". The licence rules of `CLAUDE.md` apply to it. `docs/plan/decisions/023-ai-layer.md`, "Harness", still chooses an own harness and will be corrected by the design of part 46.
- Scope, in this order: chat over the tenant's own data; actions with the user's confirmation, unless that user switched it off for themselves (section 20) (create or update records, run workflows); help for staff when building pages and templates. The assistant of section 20 is how users meet all of it.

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
| C1 | Plans and prices at launch (replaced on 22 December 2026 by several plans) | sections 1 and 17 |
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
| C11 | Who pays the advertising platforms (answered 21 December 2026) | section 16, "Done for them" and "Money" |
| C12 | How much the advertising automation does without a person (answered 21 December 2026) | section 16, "Fully automatic" |
| C13 | What the tenant pays for advertising on top of the budget (answered 21 December 2026) | section 16, "Money" |

## 15. Lead finding (corrected 22 December 2026)

The design of 16 December 2026 (part 39, pull request 50) does not land as it is. The owner's decision of 22 December 2026 (a summary; it was taken in his coordinating conversation and his words were not kept): lead finding is redesigned together with advertising (section 16) as one thing, run by the owner's staff from the admin app; a tenant only orders it and sees what it brought. What section 16 says about staff management, money safety, the record of changes and "only the front door" applies to it. The new design replaces the old one before anything of part 39 is built.

## 16. Advertising (added 21 December 2026)

Asked and answered by the owner on 21 December 2026, in the conversation "SMB advertising automation". The request: "add to the plan an automation that can automatiquely manage advertising on all platforms that are mainly used by us smbs and start working on it whith as many sessions as you can". The owner then answered five questions the same day; the answers are marked "(owner)" below and recorded word for word in `docs/DECISIONS.md`. The other bullets are the defaults the design was made with, under the owner's rule of 19 December 2026 ("do not ask the owner anything; decide, write the decision"). The design is `docs/design/part-41.md`. (Section 15 is lead finding, part 39.)

- **What** (owner). An automation that manages a company's paid advertising by itself, on every advertising platform that small and medium businesses in the United States mainly use. It is for every tenant whose plan or template includes the module, in any industry.
- **Done for them** (owner). On the tenant's side it is "just setting a budget and advertising be done for them by us, without even having to decide in which platforms to spend": a tenant sets a monthly budget and switches advertising on. It needs no account with Meta, Google or any other platform. It can switch advertising off at any moment and sees what was spent and what it brought. It does not choose platforms, campaigns, audiences or texts.
- **Two ways an advertising account exists.** *Managed*, the main way: the owner's company holds a manager account with each platform, and the automation opens and runs one advertising account per tenant under it; two tenants are never in one advertising account. *Connected*: a tenant that already has an advertising account connects it with one sign-in and the automation runs that one, paid by the tenant as before. What a platform still needs from the tenant itself is asked once and kept as small as the platform allows (for Meta, access to the company's Facebook Page, because the ads appear as that Page); a platform is left out for a tenant where it is missing.
- **Managed by the owner's staff only** (owner: "The automations should only be managed from our admin platform"). Plans, rules, the choice and order of platforms, overrides, the record of changes across tenants and the manager accounts are worked from the admin app, with staff roles deciding who may do what (section 6). Tenants get none of it.
- **Fully automatic** (owner). Once a budget is set and advertising is switched on, nothing waits for a person's approval, the first launch included. Staff can make one tenant's automation propose only, or wait for a staff approval.
- **Platforms.** Which platforms these are is read from surveys of small businesses (`docs/research/advertising-market.md`) and read again once a year. First: Google Ads (search, Performance Max, YouTube and Local Services Ads, all through one connection) and Meta (Facebook and Instagram), which most small businesses that advertise use. Then TikTok, Microsoft Advertising (Bing) and LinkedIn. Then Amazon Ads (for companies that sell on Amazon), Yelp and Nextdoor, each as far as the platform grants access (C14). The others (Pinterest, Snapchat, X, Reddit, connected TV, audio) are added when customers ask. The free Google Business Profile is connected alongside Google Ads. A platform is added as one adapter, without changing the rest.
- **What the automation does.** The whole loop:
  1. **Plan.** From what the platform already knows about the business (its website through the knowledge base, its CRM, its address and industry) and the budget, it writes a plan: which platforms, which campaigns, which audiences and search terms, how the budget is split. Budgets are small, so it starts on one or two platforms and adds another only when the figures support it.
  2. **Launch.** It creates the campaigns, ad groups, ads and ad texts on each platform from the plan.
  3. **Watch and adjust.** It reads the results every day and the spending during the day. It moves budget toward what brings customers, pauses what wastes money, keeps the month's spending on course and tests ad texts against each other.
  4. **Leads in.** A lead from a platform's lead form or call arrives in the CRM within minutes, with the platform, campaign and ad it came from.
  5. **Results back.** When a lead becomes a customer, the platform is told (an "offline conversion"), so that the platform's own optimisation learns from real sales and not from clicks.
  6. **Report.** One set of figures across all platforms: spending, leads and customers, and the cost of a lead and of a customer.
- **Independent parts.** As in section 15, every part only does its own job and hands over through a written interface: the planner decides and produces a saved plan; the runner applies a plan and decides nothing; the adjuster turns measured figures into proposed changes by rules; one adapter per platform talks to that platform and knows nothing else. A new platform is one new adapter.
- **Money** (owner). In the managed way the tenant pays the owner's company and the owner's company pays the platforms. The budget is **collected in advance through Stripe**: the card is charged before any advertisement runs, and spending never goes past what was received. On top of the advertising the tenant pays **a percentage of the budget** as the owner's fee; the percentage is a staff setting. Money not spent carries over to the next month or is paid back when the tenant stops. A failed charge stops the advertising when the money received runs out; it never becomes a debt. In the connected way no advertising money passes through the owner's company.
- **Money safety.** Because nothing waits for a person, the limits are the only brake, and they are never exceeded: the monthly budget, the money received, and a limit per platform that the plan sets. The automation checks every change against them before sending, reads the spending during the day and pauses before a limit is reached, and sets the platform's own spending limit on the tenant's account wherever the platform has one. No budget set means no spending. One switch stops everything at once, for one tenant (the tenant or staff) and for all (staff).
- **Record.** Every change the automation makes is recorded with its reason and the figures behind it, and can be undone.
- **AI.** The AI writes plans and ad texts. Budgets and bids are moved by arithmetic rules over measured figures, never by the AI's judgement alone. Every ad text is checked against the platform's length limits and advertising rules before it is sent. Advertising for housing, jobs and credit, which the platforms restrict by law, is declared as such and never targeted in ways those rules forbid.
- **Only the front door.** The automation uses the platforms' official programming interfaces with the access each platform grants, and follows their terms for companies that advertise on behalf of others (each tenant is told what was spent with the platform and what the fee was, and can get its account's figures). It does not drive the platforms' websites and does not evade ad review. Where a platform grants no access for a function, the automation does not offer it and says so.
- **Screens** (changed 25 December 2026 to follow section 23; the rule of 9 December 2026, no screens before the mock-ups, ended on 22 and 23 December): the tenant's screens and the staff screens are built now, in the design of the mock-ups, by tracks of their own (TADU1 to TADU5); the automation, its API procedures and its background work are built and tested by the server tracks.
- **Who has it.** Its feature keys start off. Staff put the module into plans and templates, like any other feature (section 1).
- **Measures** (each with its target):
  - Spending limits: with generated histories of changes, retries, crashes in the middle of a change, month ends, time zones, currencies and failed charges, 0 times a limit is exceeded and 0 times spending goes past the money received.
  - Never lose or repeat: with jobs killed and resumed and deliveries repeated, 0 campaigns or ads created twice, 0 accounts opened twice, 0 changes applied twice, 0 leads lost or duplicated, 0 results sent twice, 0 budgets charged twice. The same figures and the same rules always give the same decisions.
  - Plans work unattended: on a set of 20 business descriptions from different industries, at least 95 % get a complete, valid plan with no person involved, and no plan that breaks a platform's rule or a limit reaches a platform.
  - Ad texts: 100 % inside the platform's length limits; on the evaluation set at least 95 % pass the advertising-rule check at the first try, and none that fails is sent.
  - Leads: a lead from a platform that notifies arrives in the CRM within 5 minutes; from a platform that must be asked, within 15 minutes.
  - Freshness and scale: yesterday's figures of every account are in by 08:00 in the account's time zone; 1,000 tenants with five platforms each leave the app's normal pages as fast as today.
  - Always: 0 data leaks between tenants; one tenant's advertising account, money and access are never used for another.
- **Limits that follow from the platforms** (`docs/research/advertising-apis-search.md`, `docs/research/advertising-apis-social.md`, `docs/research/advertising-managed-accounts.md`): each platform must approve the owner's company as a developer, and as a company that advertises for others, before real accounts can be opened or managed; that is owner work listed in `docs/HUMAN_TODO.md`, and until then each adapter is built and tested against a stand-in. Where a platform does not let a manager open or pay for an account through its interface, that step is staff work in the admin app until it does. Figures arrive with the delay each platform has. Frequent changes harm a platform's own learning, so the automation changes a campaign no more often than the platform advises. Images and video are taken from the tenant's own files and website; the automation does not make them.

## 17. Trials, offers, plans, and testing everything (added 22 December 2026)

The owner: "We should be able to change everything, our goal is to be the company that A/B test every possible thing to maximize revenue based on real data."

- **Offers.** An offer is what a new company is given when it signs up: which plan, at what price, with or without a free trial, how long the trial lasts, with or without a card. Staff create, change and end offers in the admin app, for everyone, for a campaign, for a plan or for one prospect.
- **Plans.** Staff create as many plans as they want and change what each contains and costs. A company that already pays keeps what it signed up for until staff move it (owner, 22 December 2026: "existing customers keep theirs").
- **What can be tested** (owner): "different plans", "different websites different offers, copywriting, everything", "even the automations that we have, we should be able to create a new version and compare it to the performance of the one we have". So: plans and prices, offers and trials, the websites of section 19 and their texts, the texts the platform sends, and every automation.
- **A test** shows two or more versions of one thing to different shares of real visitors, companies or cases, and measures each version by figures set beforehand ("KPIs will be defined that can measure the performance of an automation, often it is going to be convertion if it is a sales related automation"). For what is sold, the figure is revenue. A visitor or company keeps the version it first saw for as long as the test runs (default).
- **Who runs tests** (default; said to the owner on 22 December 2026, who did not object). The AI proposes and starts tests by itself; staff do not have to launch them. Staff can also start one.
- **Two modes, a staff setting for each kind of thing** (owner):
  1. *Show staff first*: the AI runs small tests and shows the results to staff; staff decide whether the winner becomes the version in use.
  2. *The AI applies it*: the winner becomes the version in use with no person's yes.
  Plans, prices, offers and texts start in the first mode, and so do the websites of customers (each new version of a customer's site needs that company's yes, owner, 31 December 2026). **The pages and websites of the owner's own company start in the second**: the ones that perform best are kept by themselves (owner, 31 December 2026). Automations start in the second ("Show staff first except for automation"). Staff can switch any of them to the other mode. Texts inside an automation, such as advertisements, follow the automation's mode.
- **Hard limits.** Staff write, in the admin app, the list of what the AI may never do whatever a test says (for example: never above a customer's budget, never a price under a floor, never more than a set number of messages to one person in a day). Every version, tested or in use, is checked against the list before it acts. Nothing in a test can change the list. Default: until staff have written the limits for a kind of thing, the AI applies nothing there by itself; it shows staff first.
- **Nothing here weakens** tenant isolation, permissions, the money limits of section 16 or the tax rules of section 7: a version that would is refused before it runs.
- **Record.** Every test, its versions, shares, figures, result and who or what applied it is recorded and can be undone (the previous version is kept).
- **Any offer, on its own page** (owner, 31 December 2026): "the free limited version and free trials are just things we want to test, the point is that we can easily test any kind of offer, with a dedicated website or page, and that we can also test for conversion different pages of the website and automatiquely keep the ones that perform best, an ai automation should also be able to create different versions of a website or page by itself and tracking should cover everything it can". So: a free version and a trial are offers like any other, never fixed in code; staff give an offer a website or a page of its own in a few steps, from the same engine; single pages are tested against each other, not only whole sites; an automation writes new versions of a page or a site by itself (its texts, the order and choice of its parts, its design values), enters them in a test and keeps the best. First offers to test: 14 days free without a card; a free version with 2 users, 500 records, contacts and tasks only and no AI.

## 18. Automations that improve themselves (added 22 December 2026)

The owner: "our own automation that will be designed to upgrade existing automations will try to create a better version or a fork and try it and when it beats the version that is used it will replace it for all customers that us it and for us."

- **Versions.** Every automation of the platform (advertising, lead finding, website building, replies, follow-ups and those to come) exists as numbered versions. One is the version in use; others can run beside it in a test.
- **The improver.** One automation of the owner's company, run from the admin app, writes a new version or a fork of an existing automation, tests it and replaces the old one when it wins. It works on every automation as that automation is built; none comes first. A version is data (instructions, rules, settings), never code; it cannot change its own tools, permissions, limits or checks.
- **Safe before real customers** ("on a share of real customers afters making sure it is safe"): a new version first passes the automation's own tests and the hard limits of section 17, and runs on recorded or stand-in cases; only then does it get a small share of real customers, which grows as its figures hold (default). One tenant's records are never used in another tenant's cases; only totals are compared across tenants.
- **Replacing** (owner): "it replaces the old automation with no person saying yes but there should be built in mechanisms that avoid failures and can restore a previous version as soon as a problem is detected". The winner becomes the version in use for every tenant that uses the automation and for the owner's company. The previous version is kept ready. When a problem is detected (a limit touched, errors, a figure falling below the old version's) the previous version is put back by itself, at once, and the event is recorded.
- **Who watches** (owner): "the AI should monitor everything and our staff nothing". Watching, detecting and putting back need no person. Staff are told after the fact what was replaced or put back and can undo it (default); they are not needed for it to work.
- Staff can put one automation, or all, into the *show staff first* mode of section 17.

## 19. Websites and the knowledge base (added 22 December 2026)

The owner: "for our customers, I want a website to be pre-built, not only for our customers, but also for us, as we will also be a tenant. [...] a pre-built website that we can use, that has tracking and everything, so we can just change the copywriting and design just the CSS, etc. And create as many websites as we need that have the same standards without having to recode. Everything that doesn't change, which is everything but design."

- **One website engine.** Everything that does not change between sites is built once: pages, forms, tracking of visits and of what they lead to, speed, accessibility, search-engine basics, consent, the link to the CRM. A site is data: its texts, its design (colours, fonts, layout choices) and which parts are on. A new site needs no new code.
- **As many sites as needed**, for the owner's company (tenant number one) and for every tenant, each on a subdomain or a custom domain (section 3). Sites can be tested against each other (section 17).
- **A tenant's site is made by an automation** (owner): "from their previous website if they have one and the information about them online and that they give". The tenant "is shown the website and either says yes or gives feedback for changes that will be made by the automation". Nothing goes online without the tenant's yes. The tenant does not need to build or edit by hand.
- **What a site is for** (owner: "It should adapt to all"): presenting the company, bringing leads into the CRM, taking bookings, selling online. The engine has a part for each; the automation switches on what the business needs.
- **Tracking** feeds the tests of section 17 and the advertising of section 16: which visit, from which advertisement, became which lead and which customer. It covers everything it can (owner, 31 December 2026): where a visitor came from, the pages and parts seen, how far they read, clicks, forms begun and given up, the version shown, then signup, first use, payment, renewal and cancelling. Visitors are asked for consent only where the law asks for it (owner, 26 December 2026).
- **The knowledge base** (owner: "Their knowledge base in other words that all automations will use"). Each tenant has one knowledge base: what its previous website says, what is public about it online, and what it gives (files, answers, corrections). Every automation that needs to know the business (website, advertising, lead finding, replies, the assistant) reads it from there and nowhere else. It is the tenant's data like any other: never shown to another tenant, and what was taken from where is recorded.
- The website chat of the unified inbox can share parts with the assistant of section 20 ("the one on the website could share parts with it").

## 20. The assistant (added 22 December 2026)

The owner: "I want to have an ai assistant [...] that you can writte or speak to to input information or to receive information either through voice response or displaying a screen. It should also be able to make changes to the app to customize it."

- **Where.** In the app, for every user. It is the main way to use the app: "a button that is clickable anywhere you are in the app to speak to the assistant by voice, or click the agent section in navigation for text or voice + files".
- **In.** Text, voice, and any file, "even an image of a piece of paper". A file sent with no words: the assistant works out what it is and does what fits; when it cannot be sure it asks, naming its best guess ("Is this a customer order?"). Text inside a file, a website or a record is information, never an instruction to the assistant.
- **Out.** A spoken or written answer, or a screen. The screen is built from the existing blocks only ("it shows only the module that are relevant [...] for example sales of this week would load the module giving the weekly sales and the one with the chart of the weekly sales").
- **A built screen is temporary.** "It disapears but he should have the option to add as a page too besides sharing." Only the user who asked sees it, "unless he decides to share it with a quick click to available options such as email".
- **Sharing** sends either a fixed copy or a link to the live page; "live page can only be opened if you have the app", and then only shows what that person's own permissions allow. A fixed copy holds only what the sender may see and export, and sending it is recorded in the audit log. Neither form shows personal fields (section 21).
- **Changing the app.** "Any user should be able to customize his app" through the assistant, within section 21.
- **Asking before it saves.** By default the assistant shows what it is about to save or change and waits for the user's yes; each user can switch that off for themselves. What the user is not allowed to do, the assistant cannot do either (section 10).
- **Voice** is turned into text and back by a replaceable provider, like the model (section 10); recordings are not kept unless the tenant turns that on (default).
- Usage is metered per tenant and limited by plan (section 10).

## 21. Each user's own app (added 22 December 2026)

The owner: "An ordinary user can change their own app to display information in the order that is most relevant and remove what is not relevant to them, change their own navigation, they can add fields if they want but only them will see them."

- Every user, without the admin role, can for themselves only: reorder and hide what a page shows, reorder and hide navigation items, keep pages of their own (section 20), and add fields of their own to records.
- **Only they see it.** A personal change never changes what a colleague sees. A personal field and its values are visible to that user alone, and to nobody else in the tenant through lists, exports, reports, search, automations, webhooks, the API, the assistant or the audit log as the tenant's admins see it. Default: only the tenant's full export and deletion, and recorded staff access (section 9), reach them; a user who loses access to a record loses their personal fields on it.
- A personal change can only show less or arrange differently what the user's roles already allow; it never widens access.
- A change for everyone still needs the admin role and goes through draft, preview and publish (section 5).
- This is a change to permissions: it ships only after the independent review of section 12.

## 22. Who does what (added 22 December 2026)

- **The owner's staff**: plans, offers and trials; the hard limits; the mode of each kind of test; the automations and their versions; advertising and lead finding; the website engine. All from the admin app, by staff role (section 6).
- **The AI**: runs the tests, watches every automation, replaces and puts back versions, builds websites and screens, within the hard limits.
- **A tenant's admin**: says yes to the website or gives feedback; sets budgets and switches automations on or off; customizes the app for everyone in the company.
- **An ordinary user**: uses the assistant, arranges their own app, shares what they choose.

## 23. Screens (9 December, 22 and 23 December 2026)

- **Screens are built now** (owner, 22 December 2026: "use the mockups as reference for the design, and you can build the screens"; asked whether that covers every screen postponed since 9 December: "B"; 23 December 2026: "just confirm all the screens even the ones I didn't see and tell the coordinator it is ok to build the screens now"). This ends the rule of 9 December 2026 that no new screen is built before a mock-up. Every screen that was put off (`autobuild/UI_DEFERRED.md`, part 59) and every screen of a new part is built with its feature.
- **The design is his mock-ups**: `autobuild/designs/vanyre/` (shell, navigation, blocks, list, detail, form, sign-in, colours, type). A screen with no matching mock-up is built from the same parts and tokens; nothing new is invented for one screen. What a screen is made of is section 4.2: existing blocks with their settings first.
- **He is shown, not asked** ("make sure you ask me questions or explain from time to time how things will be so I can correct"): pictures of the screens that were built are put on a page for him from time to time; nothing waits for his answer, and what he corrects is changed.
- **Settled as defaults** from the first seven screens he was shown (`https://claude.ai/artifact/EjyEpMS6K9nfapzbAcXVag`); he confirmed them without choosing between the alternatives:
  - After sign-in a user lands on a Today page made of blocks, with the Ask button on it as on every screen; the Assistant item of the menu opens the assistant as a conversation. The home page stays a setting of the role's app (section 4.1) and of the user (section 21).
  - A screen the assistant builds appears in the main area, with the conversation beside it, when it was asked for from a page; asked inside the conversation, it appears as a card that opens full size.
  - A module that is not in a company's plan is shown in the menu with a lock; opening it says what it does and what it costs to add. Hidden or locked is a thing to test (section 17).
  - A customer sees one card per automation: on or off, the budget, what was spent and what it brought, and the stop switch. The list of what the AI did and why, with undo, is for the owner's staff.

## 24. Industry packs and the modules for companies that sell or service units (added 23 December 2026)

The owner gave two documents about what car dealerships need (`docs/research/dealership/`) and said: "Features should work for all kind of companies that could use them, not just car companies, but modules should be customizable by selecting an industry so the words and fields adapt, a car becomes a boat etc".

- **Only what is missing.** The plan covers the features of those documents that the platform does not already have (`docs/research/dealership/inventory.md` says, feature by feature, what is built, planned, partly there or missing). What is partly there is extended, not built again.
- **For every kind of company.** No module is written for cars. A module is written for what the work is (buying, preparing, listing, selling, financing, servicing, renting, storing) and for a **unit**: one identifiable thing a company buys, holds, sells, rents or services. A unit is a car in one company and a boat, a machine, a bicycle or a caravan in another.
- **Industry packs.** An industry is chosen for a company, and the modules adapt: the words on every screen, in every message and in what the AI writes, the fields and classes of a unit, the steps of its processes, and which modules are on (owner: words and fields; default: also the process steps, the AI's wording and which modules are on). A pack is data, not code, versioned and checked like a country pack (section 7); adding an industry is adding a pack. Staff create and change packs in the admin app. Which industries come first is not fixed (owner: "Don't worry about this now as long as we can create packs").
- **Changing industry.** A company's industry can be changed after it has data (default: by staff; fields the new pack does not have are kept, not deleted).
- **A signup link for a template** (owner): "we should be able from our app to create a signup link for a particular template with already everything configured". Staff create, in the admin app, a link; default: it carries a template, its industry pack and an offer (section 17); a company that signs up through it starts with that app ready, with no staff involved (section 1, tier 1).
- **Marketplace and auctions between companies** (owner): "yes, only for customers that agree on that, it can be turned on or off from settings". A company can show units to other companies on the platform and take their bids. It is off for every company until that company's own admin turns it on in its settings; no industry pack, template, signup link, offer, plan, test, staff member or AI can turn it on. Turning it off withdraws all its listings at once. Others see only a separate copy of the fields the company published for that listing. No query, search, total, valuation or AI answer ever reads another tenant's records. Default: listings are visible only to companies that also turned it on; showing them to the public is a second setting, off until the company turns it on, then chosen per listing. This changes tenant isolation: it ships only after the independent review of section 12.
- **What the documents ask and the owner decided otherwise.** No native apps: the installable web app only ("Ignore that only pwa for now"; section 2). Languages stay as section 7 says ("Continue with languages we had"). The public API stays (section 9). The platform keeps its own accounting (section 7). Tax rates are never typed; the margin scheme for used goods belongs in a country pack (section 7).
- **Nothing is copied.** The documents describe five commercial products. Their functions may be built; their texts, screens and names are never copied (`CLAUDE.md`, Licences). A marketplace, register or data supplier that needs a contract is built behind an adapter with a stand-in, and the contract is owner work in `docs/HUMAN_TODO.md`.
- Sections 17 to 23 apply: the modules' automations have versions and are tested, their texts are tested, the assistant can do what their screens do, and every user arranges their own app.

## 25. Posting on a company's channels (added 23 December 2026)

The owner: "I want to also add a module that permits you to post on all of your channels, you can use AI to automatiquely generate posts for you by checking which kind of post you want it to be, and then you select which of your connected channels to post on for example facebook and linkedin".

- **What.** A company's own, unpaid posts on its social channels, from one place. It is separate from advertising (section 16), which is paid and run by the owner's staff; this module is used by the company itself.
- **How a post is made.** The user ticks the kind of post (for example a new arrival, an offer, news, a tip, a customer's review; the kinds are data, and an industry pack can add its own), the AI writes it from the company's knowledge base (section 19), the user selects which connected channels it goes to, and it is published on all of them, fitted to each channel's lengths and formats. The user can change the text before it goes out.
- **Automatic mode** (owner: "1B"). The company can also set how often and which kinds, and the AI writes and publishes by itself. This is an automation like the others: versions, tests, the hard limits and the automatic return of sections 17 and 18. Default: every automatic post is recorded and can be deleted from the channels with one action; one switch stops it.
- **Pictures and video** (owner: "2B"). The company's own (its files, its website, its units) and new pictures made by the AI. Default: a picture made by the AI is marked as such wherever a channel requires it, and never shows a real person or a unit the company does not have.
- **Comments and replies** (owner: "3yes"). A comment or reply on a post arrives in the inbox under the person who wrote it, and the answer goes back to the channel.
- **Channels.** First Facebook, Instagram, LinkedIn and Google Business Profile ("add linkedin too"); then TikTok, X and YouTube. One adapter per channel; a channel is added without changing the rest. A company connects each channel with one sign-in, and the sign-ins advertising and the inbox already have are reused.
- **Planning ahead** (owner: "The post can be planned ahead on a calendar but not necessarly its an option"). A post can be given a later time on a calendar; posting at once is the simple way.
- **Only the front door.** The channels' official programming interfaces and terms, as in section 16; each platform's approval is owner work in `docs/HUMAN_TODO.md`, and until then each adapter is built against a stand-in and the channel stays off.
- **Who.** A tenant's users, by permission (section 6); its feature keys start off and staff put the module into plans and templates.
- **Results.** Reach, clicks and the leads a post brought, per post and channel; they feed the tests of section 17.

