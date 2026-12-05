# ERP platform: MVP build brief (version 2)

Prepared 5 December 2026. No code exists yet.

Version 1 of this brief (`ERP-architecture-brief.md`) describes the whole platform. It stays in the repository unchanged, and this document calls it **the full plan**. Version 2 answers a narrower question: what is the first working product that Claude can build in two weeks of the owner's Claude Ultra subscription, from open-source code plus its own code, in a way that lets everything in the full plan be added afterwards while customers keep using the app?

The summary is for the owner. Parts 1 to 9 are instructions for Claude in the build sessions. Part 10 lists the sources that were checked.

---

## Summary for the owner

**What changes from version 1.** Version 1 asked for design documents only and left every technology choice open. Version 2 makes the choices needed to start building, limits the first product to what fits the budget, and adds two things version 1 did not have: a list of open-source building blocks whose licences allow commercial use, and a set of rules that let the product be upgraded without downtime.

**What you will have at the end.** This is the MVP ("minimum viable product"): the smallest version a paying customer can use.

1. A company signs up, pays by card and gets its own workspace at `company.yourdomain.com` within a minute, with nobody on your side involved.
2. The workspace is a small CRM: companies, contacts, deals on a board, tasks, notes, and a dashboard with key figures.
3. That CRM is not hand-coded. It is a template made of record types, pages and blocks, so the next module is added as configuration, not as a new program.
4. A customer's admin can add fields, create new record types, rearrange pages block by block, change the navigation and define roles ("sales reps see only their own deals", "hide cost price"). Changes are drafted, previewed, published, and can be rolled back.
5. Your staff app at `admin.yourdomain.com`: create and manage customers, edit templates, roll a new template version out to one or many customers, switch features on by plan or by customer, see usage, sign in as a customer's user for support (recorded and time-limited), and manage what happens when a customer does not pay.
6. Your own company runs on it as the first customer.
7. It installs like an app on phones and computers, and it is ready for more languages, including right-to-left ones such as Arabic.

**What waits.** Workflows and approvals, formulas, staff scripts, reports and PDF, tax, multi-currency accounting, warehouses, company sign-in (SSO), a public API, sending email from the customer's domain, custom domains, dedicated databases, a North American region, offline use and portals. Part 8 has one row for each, saying how it is added later and how risky that is.

**How later upgrades stay safe.** The risky parts of a platform are the ones that touch every row of data, every saved page and every customer at once. Those are built in the first week, even where the MVP barely uses them (Part 5). Everything else is designed to be added next to what exists, switched off at first, and turned on for your own company before any customer (Part 6). No later item in the full plan needs the app to be taken offline. The few that touch existing data are marked "medium" in Part 8 and use a rehearsed step-by-step procedure.

**The budget.** The Ultra plan gives a weekly allowance across all models and a separate weekly allowance for the top model. Two weeks means two of each. The build is split into eleven packages with a ceiling for each on the usage bar you see in Settings > Usage. If a package ends above its ceiling, a fixed cut list applies. Paid extra usage is never accepted.

**Three things to be clear about.**

- Two weeks cannot be promised in advance. Anthropic describes the Ultra allowance as ten times the Pro plan per week, not as a number, so nobody can calculate beforehand how much building it buys. The plan deals with this by building the parts that make upgrades safe first and cutting from the other end.
- The MVP is a small CRM that can be sold, on a real platform core. It is not the ERP. Nothing financial (invoices, tax, ledgers) is in it.
- Four decisions from the full plan are deliberately not made here, because the MVP does not need them and making them in a hurry would be the real hazard: the sync technology for offline use, the sandbox for staff scripts, the reporting store for very large data, and the email provider for thousands of customer domains. Each has a prepared place in the code (Part 5) and is decided when its phase starts.

---

## Part 1. Your task in the build sessions

Build the MVP defined in Part 2, on the foundations in Parts 3 and 4, with the safeguards in Parts 5 and 6, in the order and within the budget of Part 7.

### How to work

1. **Build, do not re-decide.** The stack and the rules in Parts 3 to 6 are fixed for the MVP. Change one only if a fact check fails (a licence changed, a package was abandoned, a hard limit appeared). Then take the listed fallback and record it in `docs/DECISIONS.md`.
2. **Reuse before you write.** Order of preference: an installed package under an allowed licence; a copied component under an allowed licence, recorded in `THIRD_PARTY.md`; your own code. Spend your own code on what makes this product different: tenancy, the record store, permissions, the configuration engine, the block contract.
3. **One package per session.** Each work package in Part 7 ends with its proof passing, a commit, a push, a preview link and a plain-language note for the owner. Start the next package in a fresh session so context stays small and usage stays low.
4. **Keep the ledger.** At the start of every session the owner gives you the two percentages from Settings > Usage (all models, top model). Write them into `docs/BUDGET.md` with the package name. Apply the cut list in Part 7 when a ceiling is passed. Never accept usage credits or API billing.
5. **Never trade away the safeguards.** The items in "never cut" (Part 7) are what make every later upgrade safe. Cut features, not those.
6. **Do not stop to ask questions.** Use the defaults in Part 9 and add anything only the owner can decide to `docs/OPEN_QUESTIONS.md` with a recommended default.
7. **Accounts and secrets.** The owner creates the accounts in Part 9 and stores keys in the hosting and environment settings. Do not create accounts. Never ask for a secret in chat and never commit one.
8. **Write for a non-developer.** Every note to the owner says what now works, how to see it (a link and a few clicks), and what comes next. Define a technical term the first time it appears.

### Day 0 fact check (first thirty minutes of the first session)

Versions and licences move. Before scaffolding, re-run the registry check for every package in Part 3 (name, latest version, licence, date of last release), confirm that the scaffolding tool's flags still exist with `--help`, and confirm the hosting and database limits in Part 4 against the pages in Part 10. Record the result and the date in `docs/DECISIONS.md`. Pin exact versions and do not upgrade a major version during the two weeks.

### Documents the build produces

Keep them short. `CLAUDE.md` (the rules of Parts 4 to 6 as short commands, plus how to run the checks), `docs/DECISIONS.md` (one paragraph per decision, appended), `docs/BUDGET.md` (the usage ledger), `docs/RUNBOOK.md` (deploy, roll back, restore, in plain language), `docs/OPEN_QUESTIONS.md`, `THIRD_PARTY.md`. The eight documents listed in version 1 are still owed for the decisions this version postpones. They are written after the MVP, not during it.

---

## Part 2. The MVP

A *tenant* is one customer company with its own users and data.

### 2.1 What works at the end

Each line becomes an automated end-to-end test (a script that clicks through the real app in a browser) and one step in the owner's click-through.

| # | Scenario |
| --- | --- |
| A1 | A visitor signs up, pays in Stripe Checkout and lands in a working workspace created from the CRM template. No staff action. |
| A2 | Sign-in by email link and by passkey. Optional authenticator-app second factor. Invite a colleague. A user in two tenants sees a picker at the shared address. A tenant's subdomain shows its logo and colours before login. |
| A3 | Isolation: a user of tenant A cannot read or change tenant B's data through the app, through the API with guessed IDs, or through SQL run as the app's database role. |
| A4 | The CRM works: create a company, a contact and a deal; drag the deal between stages; the dashboard figures follow. |
| A5 | Permissions: a sales rep sees only their own deals. A hidden field is absent from the server's answer, not merely hidden on screen. A role change takes effect without logging in again. |
| A6 | Customizing: a tenant admin adds a field and a new record type, builds a page from blocks, adds it to the navigation, previews it, publishes it, and rolls it back. |
| A7 | Templates: staff edit a template and publish version 2. A tenant on version 1 is unchanged. Staff upgrade one tenant, then several at once, after seeing a list of what will change. The tenant's own customizations survive. Rollback works. |
| A8 | Plans: a feature limited to a plan is invisible to tenants without it. Staff can override this for one tenant. |
| A9 | Non-payment: after a failed payment only the billing contact sees the alert. After the grace period the workspace is locked except for the payment page. Paying restores access. Staff can extend the period and change the rules for one tenant. |
| A10 | Staff: the admin app refuses sign-in without a second factor. Signing in as a customer's user is time-limited and appears in the audit log. An automated check proves the client app's code contains no admin code. |
| A11 | Two people edit the same record: the second save is told about the conflict. Nothing is silently overwritten. |
| A12 | The app installs on a phone and a computer. Switching to the built-in test language mirrors the layout right-to-left and replaces every built-in text. |
| A13 | Upgrade drill: a database change and a new feature are deployed while simulated users keep working. No request fails. The change is then rolled back. |
| A14 | Restore drill: the database is restored to an earlier moment as a copy. One tenant's data is exported and then deleted. |

### 2.2 Stretch items, in this order, only from unused budget

1. AI chat block that answers questions about the tenant's own records, read-only, through the same permission checks as the user.
2. CSV import and export for any record type.
3. Custom domain set up by the tenant (`erp.acme.com`).
4. PDF of a record from a simple print layout.
5. Search across all record types.

### 2.3 Not in the MVP

Everything else in the full plan. Part 8 lists each item with its later path. Until a feature is built, nothing in the product pretends it exists: no empty menus, no disabled buttons.

---

## Part 3. Open-source foundations

*Open source* means the code is published for others to use. The *licence* says under what conditions. Some licences allow use inside a closed commercial product. Others require you to publish your own code if you build on theirs. The rule below keeps the platform on the safe side. It is an engineering rule, not legal advice; a lawyer should look at `THIRD_PARTY.md` and the dependency list before the first paying customer.

### 3.1 Licence rule

- **Allowed** to install or copy: MIT, Apache-2.0, BSD, ISC, Unlicense, the PostgreSQL licence. Development-only tools may also be MPL-2.0.
- **Not allowed** anywhere in the codebase: AGPL, GPL, LGPL, SSPL, "business source", "fair code", "sustainable use" and similar custom licences, and anything with no licence.
- Mixed repositories (an open core with an `ee/` or enterprise folder) count as not allowed unless the exact files used are under an allowed licence.
- Copied code keeps its copyright notice and gets a line in `THIRD_PARTY.md`: source URL, commit, licence, what was changed.
- An automated licence check runs on every change and fails the build on anything outside the allowed list.

### 3.2 Used in the MVP

Versions and licences are from the npm registry and the projects' licence files on 5 December 2026.

| Need | Open-source piece | Licence | What it saves |
| --- | --- | --- | --- |
| Project skeleton | `create-better-t-stack` 3.49 | MIT | Generates the monorepo already wired with the router, API, database layer, auth and PWA choices below. |
| Language and build | TypeScript 7.0, Vite 8.4, Turborepo 2.11, Biome 2.6 | Apache-2.0 / MIT | Standard tooling. |
| App screens | React 19.3, TanStack Router 1.170, TanStack Query 5.108 | MIT | Routing, data cache, prefetching, background refresh. |
| Design system | shadcn/ui (CLI 4.24), Tailwind CSS 4.3, Radix | MIT | Accessible components, colour theming per tenant, official right-to-left mode (`rtl: true`). |
| App shell | `satnaing/shadcn-admin` | MIT | Sidebar layout, command search, settings and sign-in screens, right-to-left support. Copied and adapted. |
| Server and API | Hono 4.13, oRPC 1.17, Zod 4.6 | MIT | One typed API used by both apps. The same definitions can later publish a documented public API. |
| Database access | Drizzle ORM 0.45, drizzle-kit 0.31 | Apache-2.0 / MIT | Typed queries and migrations for PostgreSQL. |
| Sign-in and membership | Better Auth 1.7 with its organization, admin, passkey, two-factor and magic-link plugins | MIT | Users, sessions, tenants and members, invitations, passkeys, authenticator codes, email links, support sign-in limited to one hour. |
| Billing | `@better-auth/stripe` 1.7, `stripe` 23.2 | MIT | Checkout, subscription per tenant, seats, signed webhook handling. Stripe's own retry and reminder emails cover dunning. |
| Page builder | Puck (`@puckeditor/core` 0.24) | MIT | Drag-and-drop editing of a page as a tree of configurable components with nested slots and per-component permissions. |
| List block | TanStack Table 9.3 with patterns from `sadmann7/tablecn` | MIT | Server-side sorting, filtering, paging, advanced filter bar. |
| Filter and rule editor | `react-querybuilder` 8.29 | MIT | Visual editor for conditions, used for list filters and permission rules. |
| Board, charts | A board component from an MIT shadcn registry (Dice UI or Kibo UI), Recharts 3.11 | MIT | Deal board and dashboard charts. |
| CRM template | `marmelab/atomic-crm` as the model | MIT | A proven set of CRM entities and screens (contacts, deals board, tasks, notes) to reproduce as configuration. |
| Email content | React Email 6.11 | MIT | Sign-in and invitation emails as components. |
| Languages | i18next 27, react-i18next 18 | MIT | Text catalogs that can be loaded at run time, so languages can later be added from the admin app. |
| Installable app | `vite-plugin-pwa` 2.0 | MIT | App manifest, service worker, update prompt. |
| Tests | Vitest 5.1, Playwright 1.65 | MIT / Apache-2.0 | Unit, integration and browser tests. |
| Safety gates | `squawk-cli` 2.74, `dependency-cruiser` 18.9, `license-checker-rseidelsohn` 5.0 | Apache-2.0 or MIT / MIT / BSD-3 | Reject unsafe database changes, forbidden imports and forbidden licences. |

Caveats found during the check, to design around:

- **Puck is below version 1.0** and its older `zones` format is being replaced by `slots`. Pages are therefore stored in our own format and converted to and from Puck's only inside the builder (Part 5, row 8). Puck's hosted cloud and AI add-ons are paid products and are not used. Its documentation does not mention right-to-left support, so the editor itself may not mirror; the pages it produces are drawn by our own code and do.
- **Better Auth** does not enforce the second factor after passkey or email-link sign-in by default, and does not write an audit record for support sign-in. Both are added in our code and proven by test. Its default limit of 100 members per organization is replaced by the plan's seat limit. Its self-service SSO onboarding belongs to a paid product; the SSO and SCIM plugins themselves are MIT.
- **Better-T-Stack's** flags for this stack exist (`--frontend tanstack-router --backend hono --api orpc --database postgres --orm drizzle --auth better-auth`, add-ons `turborepo`, `pwa`, `biome`), but the exact way to pass several add-ons was not verified. Check `--help`.
- **TanStack DB** is still a release candidate (1.0.0-rc). It is not used in the MVP.

### 3.3 Reserved for later phases

Named now so later work does not start from zero. None is installed during the MVP unless a stretch item needs it. Each choice is confirmed when its phase starts.

| Later need | Candidates | Licence |
| --- | --- | --- |
| Company sign-in and user provisioning | `@better-auth/sso`, `@better-auth/scim` 1.7 | MIT |
| Public API keys | Better Auth API-key plugin (keys owned by a tenant, built-in rate limits) | MIT |
| Workflow builder screen | `@xyflow/react` 13 | MIT |
| Long-running jobs | `pg-boss` 12, Vercel `workflow` 5.9, Inngest SDK 4, Trigger.dev SDK 4 | MIT / Apache-2.0 |
| PDF | `@react-pdf/renderer` 4.9, `@pdfme/generator` 6.2 | MIT |
| AI | Vercel AI SDK `ai` 7.1 with a replaceable provider, `assistant-ui` or AI Elements for the chat screen | Apache-2.0 / MIT |
| Offline and sync | TanStack DB once stable, Electric 1.5, Zero 1.12, PowerSync 2.7 | MIT / Apache-2.0 |
| Formula evaluation | `json-logic-engine` 5, `@marcbachmann/cel-js` 8, `@formulajs/formulajs` 4.6 | MIT |
| Script sandbox | `quickjs-emscripten` 0.32, `isolated-vm` 7, or a managed isolate service | MIT / ISC |

### 3.4 Look, do not copy

These projects solve similar problems and are worth opening to see how a feature behaves. Their licences do not fit a closed commercial product, so no code, schema file or text is copied from them: Twenty (AGPL with commercial files), NocoBase (its own licence agreement), ERPNext (GPL), Odoo (LGPL), Budibase (GPL), ToolJet (AGPL), Plane (AGPL), Midday (AGPL), IDURAR (AGPL), Directus (custom licence), HyperFormula (GPL or paid), and the mixed repositories Teable, Baserow, Dub and Medusa. Do not use `expr-eval` (unmaintained since 2019) or the Puck AI plugin (no open licence listed).

Two permissively licensed platforms may be studied freely for their data models, although they are not in our language: Frappe Framework (MIT; the model behind ERPNext's custom record types, permissions and print formats) and Appsmith (Apache-2.0).

---

## Part 4. Fixed decisions for the MVP

Reversibility: **easy** means a change behind one module; **medium** means an online migration with a rehearsed procedure; **hard** means it touches everything, so it is decided now on purpose.

| Layer | Choice | Why, and what would change it | Reversibility |
| --- | --- | --- | --- |
| Language | TypeScript everywhere, strict mode | One language for one builder; the mainstream choice coding agents handle best. | Hard |
| Client | Single-page app: React, Vite, TanStack Router and Query | After the first load, navigation never waits for a server-drawn page, which is what "feels instant" and later offline use both need. A server-rendered framework (Next.js) was the alternative; it makes offline harder. | Hard |
| API | Hono with an oRPC contract, always served under `/api` on the same hostname as the app | Typed end to end; cookies stay first-party on every hostname, including custom domains later; the same contract later becomes the public API. | Medium |
| Database | PostgreSQL | Row-level security (the database itself refuses rows of another tenant), JSON columns, mature tooling. | Hard |
| Database host | Neon, Frankfurt region, pooled connections | Managed; a copy of the database per preview; restore to a point in time; EU and North American regions. The app uses plain PostgreSQL features only, so any PostgreSQL host can replace it. | Easy |
| Tenancy | One shared database, `tenant_id` on every tenant table, row-level security as the backstop | Already decided in version 1. | Hard |
| Custom records | One `records` table per tenant-data database, values in a JSON column keyed by permanent field IDs, behind a record store with a per-type storage switch | Fastest to build and flexible. The switch lets a heavy or financial record type move to its own typed table later. JSON mode does not claim financial-grade integrity; financial modules will use typed tables. | Medium |
| Permissions | Roles and rules are data. Enforced in one place, the record store, on the server. | Every reader of data (screens, exports, AI, API) passes through it. | Hard |
| Configuration | Immutable versions, layers, one resolve function (Part 5, row 8) | Lets templates change without touching tenants and tenants customize without blocking upgrades. | Hard |
| Sign-in | Better Auth; one user store; separate, stricter configuration for the admin app | Covers today's methods and has MIT plugins for SSO and SCIM later. | Medium |
| Billing | Stripe | Named by the owner; fits self-service subscriptions and handles retries and reminder emails. | Medium |
| Hosting | Vercel Pro, two projects (client, admin), functions in Frankfurt | Checked limits below. Chosen on those limits, not because any account is connected. The server is a standard Node program and the client is static files, so a container host or Cloudflare can replace it. | Easy |
| Background work | An outbox table processed by a scheduled call every minute | Enough for the MVP's emails and grace-period checks; no extra vendor. A durable job runner is chosen with the workflow phase. | Easy |
| Email sending | One provider behind a `sendEmail` function, platform sender only | The provider for thousands of tenant domains is decided in that phase after checking limits; switching is one module. Default for the MVP: Resend. Its limits were not checked for the later use. | Easy |

**Limits checked on 5 December 2026.** Vercel Pro: $20 a month per developer seat including $20 of usage; unlimited custom domains per project with a soft limit of 100,000; wildcard subdomains need the domain's nameservers at Vercel or delegated certificate validation; functions default to a US region and must be set to Frankfurt; up to five regions on Pro; scheduled calls once a minute on Pro; instant rollback; gradual rollout for one project on Pro; per-tenant preview addresses are Enterprise only, so previews select the tenant by a parameter that is refused in production. Neon: Launch plan is pay-as-you-go with no minimum ($0.106 per compute hour, $0.35 per GB a month); regions Frankfurt, London, N. Virginia, Ohio, Oregon; a database copy per preview through its Vercel integration; restore history up to 7 days on Launch and 30 on Scale; pooled connections up to 10,000 clients in transaction mode, where the tenant must be set with `SET LOCAL` inside a transaction.

**Running cost of the MVP:** about $35 to $50 a month for hosting and database at launch volume, plus the email provider's entry tier and Stripe's fee per payment. The cost model at 100, 1,000 and 5,000 tenants is still owed from version 1.

### Repository layout and import rules

```
apps/client        the app every tenant uses, with its API entry
apps/admin         the staff app, with its own API entry and database role
packages/ui        design system, theming, right-to-left
packages/i18n      text catalogs, test language
packages/db        tables, migrations, tenant context, isolation rules
packages/records   record types, fields, storage, filters, totals
packages/permissions  roles, rules, enforcement
packages/config    versions, layers, resolve, publish, rollback
packages/blocks    block contract, registry, standard block types
packages/blocks-staff  staff-only block types
packages/runtime   draws navigation and pages from configuration
packages/builder   editors for pages, navigation, record types, roles
packages/api-contract  typed API definitions
packages/server    tenant-side API handlers
packages/server-admin  staff-only API handlers
```

`apps/client` may not import `blocks-staff`, `server-admin` or anything from `apps/admin`. An automated check enforces this on every change.

### Three answers version 1 asked for, as built here

- **Admin boundary (Part 4, point 1).** Admin-only means: access across tenants, creating and closing tenants, billing operations, support sign-in, the template library and rollouts, staff-only blocks, and later staff scripts. These exist only in `apps/admin`, `server-admin` and `blocks-staff`. The builder is a shared package that always works on exactly one tenant's configuration; in the client app it loads only for users with the customize permission on a plan that includes it.
- **Three things called "the admin app" (Part 4, point 2).** The staff control plane is `apps/admin`. The owner's company is tenant number one, an ordinary tenant with a `staff` entitlement. Its employees open their workspace inside the admin app's address, where the same runtime is loaded together with `blocks-staff`. That is how staff-only blocks never reach the code delivered to customers.
- **A database or tables per user (Part 4, point 4).** No. Splitting by user does not make long tables faster; it multiplies the work of every change by the number of pieces. What keeps large tables fast is that every query is narrowed to one tenant by an index, then, as data grows, indexes on the fields a tenant filters by, moving heavy record types to their own tables, archiving old rows, pre-computed totals, and a dedicated database for the few largest tenants. Each of these has a prepared path in Part 5. The full comparison is still owed from version 1.

---

## Part 5. Build now so nothing has to be rebuilt later

A *seam* is a place where one part can be replaced without touching the rest. Each row below is cheap in week one and expensive to add once customers and data exist. All of them are in the MVP even where the MVP barely uses them.

| # | Build now | What it makes safe later |
| --- | --- | --- |
| 1 | `tenant_id` on every tenant table, as the first part of the primary key. Row-level security enabled and forced. A test that fails if any table lacks it. | Tenant isolation at any scale; moving a tenant; partitioning. |
| 2 | Platform data (tenants, domains, users, billing, template library) and tenant data in separate schemas with no SQL joins between them. All tenant queries go through `getTenantDb(tenantId)`. `tenants.region` and `tenants.database_id` exist. | Dedicated databases and a North American region without changing application code. |
| 3 | A `tenant_domains` table. One function turns a hostname into a tenant. Subdomains are rows in it. | Custom domains are more rows plus a call to the host's domain API. |
| 4 | IDs are UUID version 7, created by the app and creatable in the browser. | Offline creation, merging data between databases. |
| 5 | One write path. Every change goes through the record store or the configuration service, which checks permission, validates, and writes an audit entry and an outbox event in the same transaction. The audit table is append-only for the app's database roles. | Workflows, webhooks, search indexing and notifications subscribe to events that already exist. Compliance evidence exists from day one. |
| 6 | Record values keyed by permanent field IDs, never by names. Every record type has a `storage` setting (`json` now, `table` later). | Renaming never touches data. Heavy or financial types move to typed tables through dual-write and backfill while the app runs. |
| 7 | `version`, `updated_at` and `deleted_at` on every record. Updates state the version they started from. | Conflict detection today; change feeds and sync later without altering data. |
| 8 | Configuration as immutable published versions. A tenant runs a pinned template version plus its own layer of object-level overrides. One pure function, `resolveConfig(tenant, roles, user)`, produces what a user sees. Every object and block has a permanent ID. Every document carries a schema version and has migrations. Published versions are kept as test fixtures. Pages are stored in our own format, with a converter to the editor's format. | Role and user layers, finer merges, bulk rollouts and a different editor are additions inside one function. No saved page ever stops opening. |
| 9 | The block contract: type, version, settings schema, a `migrate` function, declared data needs, required feature, lazily loaded component. Unknown or broken blocks show a placeholder. Staff-only blocks live in their own package. | New block types never touch the core. Old saved settings keep working when a block changes. |
| 10 | Blocks get data only through hooks from the runtime (`useRecords`, `useRecord`, `useTotals`). They never call the API or the database. The data cache lives in memory only and is cleared on sign-out, tenant switch and permission change. | The polling cache can be replaced by a sync engine without rewriting blocks. No stale data outlives a permission change. |
| 11 | Filters, display conditions and permission rules are stored as versioned JSON, never as code or SQL. One module turns them into SQL; one evaluates them in the browser; both share test cases. | Formulas, computed fields and workflow conditions extend the same structure. A text syntax can be added on top without converting saved rules. |
| 12 | Plans, features and limits in tables. One function answers "may this tenant use X" and "how much of Y". Per-tenant overrides. | New plans, metered limits and gradual feature rollout are data changes. |
| 13 | Every configured label is a map from language to text. Built-in text comes from catalogs. Layout uses start and end, never left and right; a lint rule enforces it. A built-in test language proves it. | Arabic and any other language are content, not a rewrite. |
| 14 | Money is stored as whole minor units with a currency code. Times are stored in UTC. Dates without a time are stored as dates. | Multi-currency and tax modules build on correct values. |
| 15 | Small adapters with one implementation each: `sendEmail`, `enqueueJob`, `storeFile`, `askModel`. | Vendors for email, jobs, files and AI can be chosen or changed in one module. |
| 16 | The API only grows: fields are added, not renamed or removed, within a release. The client sends its version; the server can ask it to refresh. | Installed apps running yesterday's code keep working during and after a deploy. |
| 17 | Two apps, two database roles, the import check, a second factor enforced on the admin app. | The admin boundary never has to be retrofitted. |
| 18 | A per-tenant, per-day usage counter table, filled by the API layer. | Usage dashboards, metered billing and plan limits read existing data. |
| 19 | No code written by a user or by staff runs anywhere in the MVP. | The script sandbox arrives as a separate trust zone and is never mixed into the core. |

---

## Part 6. Rules that keep the app running during every later upgrade

These apply from the first deploy. `CLAUDE.md` repeats them as commands.

1. **Database changes are additive first.** A *migration* is a scripted change to the database. Add the new column or table, release code that works with both old and new, move data in small batches in the background, and remove the old part only in a later release after a stable week. The migration checker rejects changes that lock or rewrite a large table.
2. **Migrations run before the new code goes live** and must work with the code that is still running.
3. **Every new feature ships switched off.** It is turned on for tenant number one (the owner's company), then for a few tenants, then for all. Switching it off is the first rollback.
4. **Saved configuration never breaks.** A change to a block or to the configuration format comes with a migration and must open every stored fixture. Removing a block type is done by replacing it, never by deleting it.
5. **The API stays compatible with the previous release.** Installed apps may run old code for days.
6. **Deploys are atomic and reversible.** The host switches to the new version in one step and can switch back in one step. The client app uses gradual rollout once there are customers.
7. **Every change is seen before it is live.** Each change gets a preview address with its own copy of the database. The owner checks the preview.
8. **Restore is rehearsed.** Restore history is set to 7 days. A restore drill is run before any change that removes data, and at least monthly.
9. **Large data work is throttled.** Backfills and index builds run in batches or with the database's concurrent mode, outside peak hours for the tenants concerned.
10. **A procedure that touches existing data is rehearsed on a copy first.** This covers every "medium" row in Part 8.

---

## Part 7. Build order and usage budget

### What the budget is

Checked on Anthropic's help pages on 5 December 2026. The Ultra plan is the former Max 20x plan at $200 a month and gives ten times the Pro plan's usage each week. It has a weekly limit across all models and a separate weekly limit for the top model. Verified accounts have no five-hour limit. Claude and Claude Code share the same limits. When a limit is reached, Claude Code offers paid usage credits or API billing; declining keeps the cost inside the plan. The pages give no number for the allowance and do not say when the week resets, so this plan measures usage as the percentage shown in Settings > Usage (or `/status` in Claude Code), and assumes unused allowance does not carry into the next week.

### Rules

- Two consecutive plan weeks. Week one builds the foundations, week two builds what the customer sees.
- The top model is used for the four foundation packages and the final review, because mistakes there are the expensive ones. Everything else runs on a cheaper model, which draws only on the all-models allowance.
- The ceiling column is the highest reading of the weekly usage bar at which the package may end. It is a limit, not a forecast. Ending below it is expected; the spare allowance flows to the next package.
- If a package ends above its ceiling, apply the next unused cut from the cut order before starting the following package.
- If the top model's bar runs ahead of the all-models bar, finish the current package and move the next foundation package to the cheaper model, with a short top-model review of the result.

### Work packages

"Day" means a day of building, not a deadline.

| Package | Day | Model | Ceiling | Content | Proof |
| --- | --- | --- | --- | --- | --- |
| WP0 Skeleton and pipeline | 1 | cheaper | week 1: 10% | Scaffold, layout of Part 4, both apps deployed, preview per change with a database copy, all safety gates, `CLAUDE.md`, one command `pnpm verify`. | Sign-in page reachable on the shared address, a tenant subdomain and the admin address. Gates fail on a planted violation. |
| WP1 Tenancy and isolation | 2 | top | 25% | Seams 1 to 5 and 17: schemas, tenant context, isolation rules, database roles, hostname lookup, audit and outbox tables. | A3 passes, including the SQL attempt. |
| WP2 Sign-in and membership | 3 | cheaper | 37% | Email link, passkey, authenticator code, tenants as organizations, invitations, picker, tenant branding on the login page, admin second factor, staff flag. | A2 and the sign-in part of A10 pass. |
| WP3 Record store | 4–5 | top | 61% | Seams 6, 7, 11, 14: record types and fields as data, field types, validation, filters, sorting, paging, totals, conflict detection. | Tests create a record type at run time and exercise every field type, filter and total. A11 passes at the API. |
| WP4 Permissions | 6 | top | 74% | Roles and rules as data, own-records rule, field hiding and read-only, enforcement inside the record store. | A generated matrix of role × action × record × field passes. A5 passes at the API. |
| WP5 Configuration engine | 7 | top | 90% | Seams 8 and 12: versions, template pin, tenant layer, resolve, draft, preview, publish, rollback, plan features. | A7 and A8 pass at the API. Fixtures of two schema versions both open. |
| WP6 Runtime and blocks | 8–9 | cheaper | week 2: 22% | Seams 9, 10, 13, 16: block contract and registry, navigation (sidebar, groups, tabs, subpages, page in a drawer), blocks: list, record form and detail, board, key figure, chart, text, container with tabs, button. Polling refresh and optimistic updates. | A4 passes on a hand-written configuration. The test language mirrors the layout. |
| WP7 Builder | 10 | cheaper | 37% | Page editor on Puck with the format converter, editors for record types and fields, navigation, roles and rules, draft and publish screens. | A6 passes. |
| WP8 Template, signup, billing | 11 | cheaper | 50% | CRM template as configuration, public signup, Stripe Checkout, automatic provisioning, billing contact alert, grace period and lock, seat limit. | A1 and A9 pass in Stripe test mode. |
| WP9 Admin app | 12 | cheaper | 61% | Tenants, template library and versions, upgrade one or many with a change list, feature and plan overrides, support sign-in with audit, usage, audit viewer, tenant export and deletion, the owner's workspace with `blocks-staff`. | A7, A8, A10 and A14 pass through the screens. |
| WP10 Proof and review | 13 | top for the review | 72% | Full end-to-end suite, install check, upgrade drill, restore drill, accessibility scan of the main screens, then a review by a fresh subagent that has not seen the build: where can one tenant see another's data, which scenario is not really met, which rule of Part 6 is not enforced by a check. Fix what it finds; list what was not fixed and why. | A1 to A14 pass. `docs/RUNBOOK.md` is complete. |
| Reserve and stretch | 14 | — | rest of week 2 | Overruns first, then Part 2.2 in order. | — |

### Cut order when a ceiling is passed

1. Stretch items not yet started.
2. Chart and board blocks (deals use the list block; the stage is a field).
3. Upgrading many tenants in one action (keep one at a time).
4. Passkeys (keep email link and authenticator code).
5. The roles and rules editor for tenants (roles stay data; staff edit them).
6. The builder inside the client app (staff do all customizing from the admin app).

### Never cut

Isolation tests. Permission tests. The audit and outbox writes. Configuration versioning with fixtures. The safety gates. The upgrade drill and the restore drill. If the budget ends before WP10, the two drills and the isolation proof are run with whatever exists, before any customer is invited.

---

## Part 8. The full plan, item by item

**Status:** *Built* (in the MVP), *Prepared* (the seam exists and is tested, the feature is not built), *Later* (an addition next to what exists).
**Hazard of adding it later:** *Low* means new tables, blocks or settings, nothing existing changes. *Medium* means existing data or behaviour is touched, using an online procedure rehearsed on a copy (Part 6, rule 10). Nothing in the full plan is left at *High*, meaning downtime or a rewrite.

| Full plan item | Status | How it is added later | Hazard |
| --- | --- | --- | --- |
| **2.1 Business** | | | |
| Tier 1: self-service signup and payment | Built | — | — |
| Tier 2: tenant admins customize | Built, plan feature | More editors arrive as builder screens. | Low |
| Tier 3: staff customize everything | Built | — | — |
| Owner's company on the platform with staff-only modules | Prepared | Staff modules are block types in `blocks-staff`. | Low |
| **2.2 Apps and codebase** | | | |
| One monorepo, client and admin apps, no admin code in the client | Built, enforced by a check | — | — |
| **2.3 Tenancy and access** | | | |
| Shared address with tenant picker; branded subdomain | Built | — | — |
| Custom domain | Prepared (stretch 3) | Rows in `tenant_domains`, the host's domain API, a verification screen. | Low |
| Dedicated database for a tenant | Prepared | Copy the tenant's rows, keep both in step, switch `database_id`. A few seconds of read-only for that tenant alone, at an agreed time. | Medium |
| North American region | Prepared | A second database and function region, chosen by `tenants.region`. | Medium |
| Very large tables | Prepared | Indexes built concurrently for filtered fields, typed tables for heavy types, archiving, pre-computed totals. | Medium |
| **2.4 Configuration without code** | | | |
| Navigation of any shape; pages built from blocks; branding | Built | — | — |
| Custom fields and new record types | Built | — | — |
| New block types without core changes | Built | — | — |
| Different navigation and pages per role | Built | — | — |
| A different template per individual user | Prepared | A user layer inside `resolveConfig`. | Low |
| Computed fields and formulas | Later | Arithmetic and functions on the stored JSON expressions; stored results filled by a background job. | Low to medium |
| Numbering schemes, gap-free where the law requires | Later | A sequence service with one locked counter row per series; a `sequence` field type. | Low |
| Workflows, approval chains, automations | Later | An engine subscribed to the outbox, a visual builder, a durable job runner. Large in effort, additive in risk. | Low |
| Custom data sources created in the app | Later | A `DataSource` interface whose first implementation is the record store; blocks already ask for data by source. | Low to medium |
| Staff scripts in a sandbox | Later | A separate runtime called from workflow steps and data sources. The sandbox choice is owed. | Low for the existing app; security-critical in itself |
| Admin screens themselves built from blocks | Later | Platform data offered to staff blocks as read-only data sources. | Low |
| PDF and print templates | Later (stretch 4) | A print renderer slot in the block contract. | Low |
| Reports | Later | Report pages from blocks over the totals API; a reporting store when volume demands it. | Low to medium |
| Translations managed from the admin app | Prepared | A translation editor writing to catalogs loaded at run time. | Low |
| **2.5 Versions and rollout** | | | |
| Draft, preview, publish, rollback | Built | — | — |
| Editing a template leaves its tenants untouched | Built | — | — |
| Push a change to many tenants | Built (object-level) | Finer merges inside one page; pushing one feature across several templates. | Low |
| Feature limited to a plan | Built | — | — |
| **2.6 Permissions** | | | |
| Custom roles, record-level and field-level rules | Built | — | — |
| Scoping by branch or department | Later | Attributes on users plus conditions in the existing rule format. | Low |
| Customizable staff roles | Prepared | Two staff roles ship as data; an editor comes later. | Low |
| **2.7 ERP foundations** | | | |
| Legal entities, warehouses | Later | Core record types in typed tables, referenced by other records. | Low |
| Currencies and exchange rates | Prepared | Money is already stored correctly; a rates table and conversion come later. | Low |
| Tax (EU VAT, North American sales tax, e-invoicing) | Later | A tax module, probably around a bought tax engine. | Low |
| Period locking and an unchangeable trail for financial documents | Later | Typed financial tables with database rules; the audit trail exists. | Low |
| Arabic and right-to-left | Prepared | Arabic catalog and review by a native reader. | Low |
| Invoices from the tenant's email domain | Later | A domain verification screen and per-tenant sender behind `sendEmail`, with the platform sender as fallback. Provider choice owed. | Low |
| Attachments | Later | An `attachment` field type and object storage behind `storeFile`. | Low |
| **2.8 Experience and performance** | | | |
| Instant feel after first load | Built (first version) | Wider prefetching; then the sync engine. | Low |
| Live data by periodic checking | Built | — | — |
| Installable app | Built | Push notifications. | Low |
| Offline use | Prepared | A sync engine behind the data hooks; IDs, versions and soft deletes are in place. The engine choice, and how it respects permissions, is owed. | Medium |
| **2.9 Sign-in, billing, operations** | | | |
| Fast and strong sign-in, staying logged in | Built | — | — |
| SSO and SCIM by plan; per-tenant sign-in policy | Later | The same auth library's plugins and a policy screen. | Low |
| Stripe subscriptions and automatic onboarding | Built | Tax on subscriptions through Stripe Tax. | Low |
| Non-payment rules with staff override | Built | Own reminder emails in place of Stripe's. | Low |
| Usage monitoring per tenant | Built (API calls, seats, record counts) | Storage and AI usage as further counters. | Low |
| Public API and webhooks | Prepared | Tenant API keys, published documentation from the contract, rate limits, webhooks fed by the outbox. | Low |
| AI across the product | Later (stretch 1) | Chat block first; then actions with confirmation through the same write path; then builder help. | Low |
| Compliance controls | Prepared | Audit trail, isolation proof, export and deletion, restore drill exist. Policies, audits, penetration tests, data-processing agreements and the subprocessor list are the company's work. | Low |
| Search | Later (stretch 5) | PostgreSQL full-text first; a search service only if needed. | Low |
| Accessibility (WCAG 2.2 AA) | Prepared | Accessible components and an automated scan exist; a manual audit is owed. | Low |
| **2.10 Version 2 items** | | | |
| Portals and public links | Later | An external user type and a third app reusing runtime, blocks and permissions. | Low to medium |

Still owed from version 1 and not replaced by this document: the comparison behind the storage choice tested against a worst-case tenant (point 5), the sync approach (point 7), the script sandbox (point 9), email at thousands of domains (point 10), the cost model at three scales, the top ten risks, and the reliability targets. They are the first work after the MVP, and none of them blocks it.

---

## Part 9. What the owner provides and decides

### Before day 1

| Needed | Why |
| --- | --- |
| A domain name whose nameservers can be pointed at the host | Subdomains per tenant need a wildcard certificate, which the host can only issue that way or through delegated validation. |
| Vercel account on the Pro plan | Hosting, previews, rollback. |
| Neon account, Launch plan | Database. Set restore history to 7 days. |
| Stripe account, test mode at first | Billing. Create one product with a monthly price per seat. Switch on Stripe's failed-payment emails. |
| Email provider account with the domain verified | Sign-in and invitation emails. |
| Optional: an AI provider API key | Only for stretch item 1. |

Keys go into the host's environment settings, never into chat or the repository.

### Defaults Claude will use unless told otherwise

1. Data is hosted in the EU (Frankfurt).
2. One paid plan, priced per seat, with a 14-day trial. The builder for tenant admins is a feature of that plan and can be moved to a higher plan later.
3. Non-payment: alert to the billing contact from the first failed payment; workspace locked after 14 days except for the payment page; data kept; staff can extend.
4. Customers stay signed in for 30 days per device. Staff sessions last 12 hours and always need a second factor.
5. The CRM template follows the usual shape: companies, contacts, deals with six stages, tasks, notes.
6. English only at launch.

### How to check a finished package without reading code

1. The note for the package shows `pnpm verify` ending in green. That one command runs every test and gate.
2. Open the preview link and follow the listed clicks (never more than ten).
3. Read the two usage percentages in Settings > Usage and compare them with the ceiling.
4. If any of the three fails, say so before the next package starts.

---

## Part 10. Sources checked on 5 December 2026

- Package versions, licences and release dates: `https://registry.npmjs.org/<package>` for every package named in Part 3.
- Licence files read on GitHub: `puckeditor/puck`, `AmanVarshney01/create-better-t-stack`, `satnaing/shadcn-admin`, `marmelab/atomic-crm`, `sadmann7/tablecn`, `sadmann7/diceui`, `haydenbleasel/kibo`, `assistant-ui/assistant-ui`, `vercel/ai-elements`, `frappe/frappe`, `appsmithorg/appsmith`, and the projects in section 3.4.
- Claude Ultra plan: https://support.claude.com/en/articles/17728952-what-is-the-ultra-plan and https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan
- Better Auth: https://www.better-auth.com/docs (plugins: organization, admin, passkey, 2fa, magic-link, sso, scim, stripe, api-key; integrations: hono; adapters: drizzle; concepts: cookies)
- Puck: https://puckeditor.com/docs and https://github.com/puckeditor/puck
- Better-T-Stack: https://www.better-t-stack.dev/docs
- shadcn/ui right-to-left: https://ui.shadcn.com/docs/rtl
- Vercel: https://vercel.com/docs/platforms/multi-tenant-platforms/limits , https://vercel.com/docs/frameworks/backend/hono , https://vercel.com/docs/frameworks/frontend/vite , https://vercel.com/docs/cron-jobs/usage-and-pricing , https://vercel.com/docs/functions/configuring-functions/region , https://vercel.com/docs/rolling-releases , https://vercel.com/docs/instant-rollback , https://vercel.com/pricing
- Neon: https://neon.com/pricing , https://neon.com/docs/introduction/regions , https://neon.com/docs/introduction/branching , https://neon.com/docs/guides/row-level-security , https://neon.com/docs/connect/connection-pooling

Not checked, and marked as such where they appear: the email provider's pricing and limits, error-tracking services, and hosting alternatives to Vercel and Neon.
