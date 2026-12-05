# ERP platform: MVP build brief (version 2)

Prepared 5 December 2026. No code exists yet.

Version 1 of this brief (`ERP-architecture-brief.md`) describes the whole platform. It stays in the repository unchanged, and this document calls it **the full plan**. Version 2 answers a narrower question: what is the first working product that Claude can build in two weeks of the owner's Claude Ultra subscription, from open-source code plus its own code, in a way that lets everything in the full plan be added afterwards while customers keep using the app?

The summary is for the owner. Parts 1 to 9 are instructions for Claude in the build sessions. Part 10 lists the sources that were checked.

**If the build is run unattended with the autobuild skill**, its only input is `docs/SPEC.md`, which restates this brief as numbered requirements and measurable targets. In that mode the per-package sessions, usage ceilings and cut order of Part 7 do not apply: the spec orders the work so that the core is finished and reported before the optional extras start, and nothing is deployed by the run.

---

## Summary for the owner

**What changes from version 1.** Version 1 asked for design documents only and left every technology choice open. Version 2 makes the choices needed to start building, limits the first product to what fits the budget, and adds two things version 1 did not have: a list of open-source building blocks whose licences allow commercial use, and a set of rules that let the product be upgraded without downtime.

**What you will have at the end.** This is the MVP ("minimum viable product"): the smallest version a paying customer can use.

1. A company signs up, pays by card and gets its own workspace at `company.yourdomain.com` within a minute, with nobody on your side involved.
2. The workspace is a small CRM: companies, contacts, deals on a board, tasks, notes, and a dashboard with key figures.
3. That CRM is not hand-coded. It is a template made of record types, pages and blocks, so the next module is added as configuration, not as a new program.
4. A customer's admin can add fields, create new record types, rearrange pages block by block, change the navigation and define roles ("sales reps see only their own deals", "hide cost price"). Changes are drafted, previewed, published, and can be rolled back.
5. Your staff app at `admin.yourdomain.com`: create and manage customers, edit templates, roll a new template version out to one or many customers, customize one customer's app, switch features on by plan or by customer, see usage, sign in as a customer's user for support (recorded and time-limited), and manage what happens when a customer does not pay.
6. Your own company uses it as the first customer.
7. People sign in with a code sent to their email and can stay signed in. Your staff always need a second factor.
8. It installs like an app on phones and computers, and it is ready for more languages, including right-to-left ones such as Arabic.

**What waits.** Workflows and approvals, formulas, staff scripts, reports and PDF, tax, multi-currency accounting, warehouses, passkeys and company sign-in (SSO), a public API, sending email from the customer's domain, custom domains, dedicated databases, a North American region, offline use and portals. Part 8 has one row for each, saying how it is added later and how risky that is.

**How later upgrades stay safe.** The risky parts of a platform are the ones that touch every row of data, every saved page and every customer at once. Those are built first, even where the MVP barely uses them (Part 5). Everything else is designed to be added next to what exists, switched off at first, and turned on for your own company before any customer (Part 6). The design aims for no later item to need the whole app offline. The one known exception is a few seconds of read-only for a single customer at the moment that customer moves to its own database. Items that touch existing data are marked "medium" in Part 8 and use a procedure rehearsed on a copy.

**The budget.** The Ultra plan gives a weekly allowance across all models and a separate weekly allowance for its top model (the one with its own bar in Settings > Usage). Two weeks means two of each. The build is split into twelve packages, each with a ceiling on those bars. If a package ends above its ceiling, a fixed cut list applies. If a week's allowance runs out, work pauses until the bar resets. Paid extra usage is never accepted.

**Four things to be clear about.**

- Two weeks cannot be promised in advance. Anthropic describes the Ultra allowance as ten times the Pro plan per week, not as a number, so nobody can calculate beforehand how much building it buys. The plan deals with this by building the parts that make upgrades safe first and cutting visible extras from a fixed list.
- The MVP is a small CRM that can be sold, on a real platform core. It is not the ERP. Nothing financial (invoices, tax, ledgers) is in it.
- A working product is not yet a business ready for customers. Part 9 lists what must exist before the first paying customer (live payments, tax settings, terms, a licence review).
- Four decisions from the full plan are deliberately not made here, because the MVP does not need them and making them in a hurry would be the real hazard: the sync technology for offline use, the sandbox for staff scripts, the reporting store for very large data, and the email provider for thousands of customer domains. Each has a prepared place in the code (Part 5) and is decided when its phase starts.

---

## Part 1. Your task in the build sessions

Build the MVP defined in Part 2, on the foundations in Parts 3 and 4, with the safeguards in Parts 5 and 6, in the order and within the budget of Part 7.

### How to work

1. **Build, do not re-decide.** The stack and the rules in Parts 3 to 6 are fixed for the MVP. Change one only if a fact check fails (a licence changed, a package was abandoned, a hard limit appeared). Then take the listed fallback and record it in `docs/DECISIONS.md`.
2. **Reuse before you write.** Order of preference: an installed package under an allowed licence; a copied component under an allowed licence, recorded in `THIRD_PARTY.md`; your own code. Spend your own code on what makes this product different: tenancy, the record store, permissions, the configuration engine, the block contract.
3. **One package per session.** Each work package in Part 7 ends with its proof passing, a commit, a push, a preview link and a plain-language note for the owner. Start the next package in a fresh session so context stays small and usage stays low.
4. **Keep the ledger.** At the start of every session the owner gives you the two percentages from Settings > Usage (all models, top model). Write them into `docs/BUDGET.md` with the package name. Apply the rules in Part 7 when a ceiling is passed. Never accept usage credits or API billing.
5. **Never trade away the safeguards.** The items in "never cut" (Part 7) are what make every later upgrade safe. Cut features, not those.
6. **Do not stop to ask questions.** Use the defaults in Part 9 and add anything only the owner can decide to `docs/OPEN_QUESTIONS.md` with a recommended default.
7. **Accounts and secrets.** The owner creates the accounts in Part 9 and stores keys in the hosting and environment settings. Do not create accounts. Never ask for a secret in chat and never commit one. Tests must not need one: `pnpm verify` runs against a local PostgreSQL that you start, a fake inbox and Stripe's test mode.
8. **Write for a non-developer.** Every note to the owner says what now works, how to see it (a link and a few clicks), and what comes next. Define a technical term the first time it appears.

### Day 0 fact check (first thirty minutes of the first session)

Versions and licences move. Before scaffolding:

- Re-run the registry check for every package in Part 3 (name, latest version, licence, date of last release).
- Confirm the scaffolding tool's flags with `--help`.
- Confirm the hosting and database limits in Part 4 against the pages in Part 10.
- Confirm five things this brief relies on but did not read at the source: that the migration tool can run a step outside a transaction, or else that such steps go through the separate runner (Part 6, rule 1); how the host's protection against version mismatch is switched on for a Vite app and how long it lasts; that the database host can create preview copies from a staging branch; that the sign-in library's email-code plugin exists as described; that an error-tracking service on its entry tier covers error alerts and an uptime check.

Record the result and the date in `docs/DECISIONS.md`. Pin exact versions and do not upgrade a major version during the two weeks.

### Documents the build produces

Keep them short. `docs/SETUP.md` (the owner's click-by-click setup, written first), `CLAUDE.md` (the rules of Parts 4 to 6 as short commands, plus how to run the checks), `docs/DECISIONS.md` (one paragraph per decision, appended), `docs/BUDGET.md` (the usage ledger), `docs/RUNBOOK.md` (deploy, roll back, restore, in plain language), `docs/OPEN_QUESTIONS.md`, `THIRD_PARTY.md`. The eight documents listed in version 1 are still owed for the decisions this version postpones. They are written after the MVP, not during it.

---

## Part 2. The MVP

A *tenant* is one customer company with its own users and data.

### 2.1 What works at the end

Each line becomes an automated end-to-end test (a script that clicks through the real app in a browser) and one step in the owner's click-through.

| # | Scenario |
| --- | --- |
| A1 | A visitor signs up, pays in Stripe Checkout and lands in a working workspace created from the CRM template. No staff action. |
| A2 | Sign-in with a six-digit code sent by email. The user stays signed in. Invite a colleague. A user in two tenants sees a picker at the shared address. A tenant's subdomain shows its logo and colours before login. |
| A3 | Isolation: a user of tenant A cannot read or change tenant B's data through the app, through the API with guessed IDs, or through SQL run as the client app's database role. That role can reach platform data (users, sessions, billing) only through a short list of narrow functions; the test lists its permissions. The tenant-selecting parameter used in previews is ignored in production. |
| A4 | The CRM works: create a company, a contact and a deal; drag the deal between stages; the dashboard figures follow. |
| A5 | Permissions: a sales rep sees only their own deals. A hidden field is absent from the server's answer, cannot be used to filter, sort or total, and is left unchanged when that user saves the record. A role change takes effect without logging in again. |
| A6 | Customizing: a tenant admin adds a field and a new record type, builds a page from blocks, adds it to the navigation, previews it, publishes it, and rolls it back. |
| A7 | Templates: a tenant has added its own field to Deal and edited a page. Staff publish template version 2, which adds another field to Deal and changes that same page. The tenant is unchanged until upgraded. The change list shown before the upgrade says what will change and what is kept. After the upgrade the tenant has both fields and keeps its own page. Staff upgrade one tenant, then several at once. Rollback works. |
| A8 | Plans: a feature limited to a plan is invisible to tenants without it and absent from what the server sends them. Staff can override this for one tenant. |
| A9 | Non-payment: after a failed payment only the billing contact sees the alert. After the grace period the workspace is locked except for the payment page. Paying restores access. Staff can extend the period and change the rules for one tenant. |
| A10 | Staff: the admin app refuses sign-in without a second factor and refuses a session issued by the client app. Support sign-in as a customer's user is time-limited, shows a banner, and every change made is recorded with both identities. An automated check proves the built client app contains no admin code. |
| A11 | Two people edit the same record: the second save is told about the conflict. Nothing is silently overwritten. |
| A12 | The app passes the automated installability check (manifest, service worker, start without network shows the shell) and the owner installs it by hand on a phone and a computer. Switching to the built-in test language mirrors the layout right-to-left and replaces every built-in text. |
| A13 | Upgrade drill: a database change and a new feature are deployed while simulated users keep working. No request fails. A browser that loaded the app before the deploy keeps working after it, including opening a block it had not yet loaded. The change is then rolled back. |
| A14 | Restore drill: the database is restored to an earlier moment as a copy. One tenant's data is exported and then deleted. |
| A15 | Two roles in one tenant see different navigation and pages. Staff edit one tenant's page from the admin app. The usage screen shows that tenant's API calls and seats. A test adds a new block type without changing the runtime, configuration or record packages. |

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

Versions and licences are from the npm registry and the projects' repositories on 5 December 2026.

| Need | Open-source piece | Licence | What it saves |
| --- | --- | --- | --- |
| Project skeleton | `create-better-t-stack` 3.49 | MIT | Generates the monorepo already wired with the router, API, database layer, auth and PWA choices below. |
| Language and build | TypeScript 7.0, Vite 8.4, Turborepo 2.11, Biome 2.6 | Apache-2.0 / MIT | Standard tooling. |
| App screens | React 19.3, TanStack Router 1.170, TanStack Query 5.108 | MIT | Routing, data cache, prefetching, background refresh. |
| Design system | shadcn/ui (CLI 4.24), Tailwind CSS 4.3, Radix | MIT | Accessible components, colour theming per tenant, official right-to-left mode (`rtl: true`). |
| App shell | `satnaing/shadcn-admin` | MIT | Sidebar layout, command search, settings and sign-in screens, right-to-left support. Copied and adapted. |
| Server and API | Hono 4.13, oRPC 1.17, Zod 4.6 | MIT | One typed API used by both apps. The same definitions can later publish a documented public API. |
| Database access | Drizzle ORM 0.45, drizzle-kit 0.31 | Apache-2.0 / MIT | Typed queries and migrations for PostgreSQL. |
| Sign-in and membership | Better Auth 1.7 with its organization, admin, email-code and two-factor plugins | MIT | Users, sessions, tenants and members, invitations, emailed codes, authenticator codes for staff, support sign-in limited to one hour. |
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
| Error alerts | Sentry SDK (`@sentry/node` 11.23) | MIT | Errors and an uptime check reported to the owner by email. The service's tiers were not checked. |

Caveats found during the check, to design around:

- **Puck is below version 1.0** and its older `zones` format is being replaced by `slots`. Pages are therefore stored in our own format and converted to and from Puck's only inside the builder (Part 5, row 8). Puck's hosted cloud and AI add-ons are paid products and are not used. Its documentation does not mention right-to-left support, so the editor itself may not mirror; the pages it produces are drawn by our own code and do.
- **Better Auth serves its own endpoints** and writes its own tables. By default any signed-in user can create an organization, the second factor is not enforced after email sign-in, support sign-in is not audited, and an organization is limited to 100 members. Each of these is closed in our code (Part 5, rows 5 and 17) and proven by test. Its self-service SSO onboarding belongs to a paid product; the SSO and SCIM plugins themselves are MIT.
- **Better-T-Stack's** flags for this stack exist (`--frontend tanstack-router --backend hono --api orpc --database postgres --orm drizzle --auth better-auth`, add-ons `turborepo`, `pwa`, `biome`), but the exact way to pass several add-ons was not verified. Check `--help`.
- **TanStack DB** is still a release candidate (1.0.0-rc). It is not used in the MVP.

### 3.3 Reserved for later phases

Named now so later work does not start from zero. None is installed during the MVP unless a stretch item needs it. Each choice is confirmed when its phase starts.

| Later need | Candidates | Licence | Note |
| --- | --- | --- | --- |
| Passkeys | `@better-auth/passkey` 1.7 | MIT | A passkey is tied to one domain for good. Use the main domain (`yourdomain.com`). Passkeys will not work on a tenant's custom domain. |
| Company sign-in and user provisioning | `@better-auth/sso`, `@better-auth/scim` 1.7 | MIT | |
| Public API keys | Better Auth API-key plugin | MIT | Keys owned by a tenant, built-in rate limits. |
| Workflow builder screen | `@xyflow/react` 13 | MIT | |
| Long-running jobs | `pg-boss` 12, Vercel `workflow` 5.9, Inngest SDK 4, Trigger.dev SDK 4 | MIT / Apache-2.0 | |
| PDF | `@react-pdf/renderer` 4.9, `@pdfme/generator` 6.2 | MIT | |
| AI | Vercel AI SDK `ai` 7.1, `assistant-ui` or AI Elements for the chat screen | Apache-2.0 / MIT | Provider stays replaceable. |
| Offline and sync | TanStack DB once stable, Electric 1.5, Zero 1.12, PowerSync 2.7 | MIT / Apache-2.0 | Must be fed through our own permission-filtered feed (Part 5, row 20). Engines that copy tables directly cannot hide single fields stored in JSON. |
| Formula evaluation | `json-logic-engine` 5, `@marcbachmann/cel-js` 8, `@formulajs/formulajs` 4.6 | MIT | |
| Script sandbox | `quickjs-emscripten` 0.32, `isolated-vm` 7, or a managed isolate service | MIT / ISC | |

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
| Database host | Neon, Frankfurt region, pooled connections | Managed; preview copies; restore to a point in time; EU and North American regions. The app uses plain PostgreSQL features only, so another host can replace it by an online move. | Medium |
| Tenancy | One shared database, `tenant_id` on every tenant table, row-level security as the backstop | Already decided in version 1. | Hard |
| Custom records | One `records` table per tenant-data database. System values (type, owner, created, updated, version, deleted) are real columns. Custom values sit in a JSON column keyed by permanent field IDs. A record store hides the storage and supports a second mode, a typed table per record type, which the tests exercise from the start. | Fastest to build and flexible. JSON mode does not claim financial-grade integrity; financial modules will use typed tables. Speed for one large tenant among many small ones is measured in WP3 before anything is built on top. | Hard as the default; medium per record type |
| Permissions | Roles and rules are data, owned by our permission package. Enforced in one place, the record store, on the server. The sign-in library's own roles are not used for access decisions. | Every reader of data (screens, exports, AI, API) passes through it. | Hard |
| Configuration | Immutable versions, ordered layers, one resolve function (Part 5, row 8) | Lets templates change without touching tenants and tenants customize without blocking upgrades. | Hard |
| Sign-in | Better Auth; one user store; emailed code for tenants; a separate, stricter configuration with its own signing secret for the admin app | Covers today's needs and has MIT plugins for passkeys, SSO and SCIM later. An emailed code also works inside an installed phone app, where an emailed link opens the browser instead. | Medium |
| Billing | Stripe, card taken at signup | Named by the owner; fits self-service subscriptions and handles retries and reminder emails. | Medium |
| Hosting | Vercel Pro, two projects (client, admin), functions in Frankfurt | Checked limits below. Chosen on those limits, not because any account is connected. The server is a standard Node program and the client is static files, so a container host or Cloudflare can replace it. | Easy |
| Background work | An outbox table processed by a scheduled call every minute | Enough for the MVP's emails and grace-period checks; no extra vendor. A durable job runner is chosen with the workflow phase. | Easy |
| Email sending | One provider behind a `sendEmail` function, platform sender only | The provider for thousands of tenant domains is decided in that phase after checking limits; switching is one module. Default for the MVP: Resend. Its limits were not checked for the later use. | Easy |

**Limits checked on 5 December 2026.** Vercel Pro: $20 a month per developer seat including $20 of usage; unlimited custom domains per project with a soft limit of 100,000; wildcard subdomains need the domain's nameservers at Vercel or delegated certificate validation; functions default to a US region and must be set to Frankfurt; up to five regions on Pro, fixed per function, not chosen per request; scheduled calls once a minute on Pro; instant rollback; per-tenant preview addresses are Enterprise only, so previews select the tenant by a parameter that is ignored in production. Neon: Launch plan is pay-as-you-go with no minimum ($0.106 per compute hour, $0.35 per GB a month); regions Frankfurt, London, N. Virginia, Ohio, Oregon; a database copy per preview through its Vercel integration; restore history up to 7 days on Launch and 30 on Scale; pooled connections up to 10,000 clients in transaction mode, where the tenant must be set with `SET LOCAL` inside a transaction.

**Running cost of the MVP:** about $35 to $50 a month for hosting and database at launch volume, plus the entry tiers of the email and error-alert services and Stripe's fee per payment. The cost model at 100, 1,000 and 5,000 tenants is still owed from version 1.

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
packages/blocks-staff  staff-only block types (empty in the MVP)
packages/runtime   draws navigation and pages from configuration
packages/builder   editors for pages, navigation, record types, roles
packages/api-contract        typed API definitions for tenants
packages/api-contract-admin  typed API definitions for staff
packages/server    tenant-side API handlers
packages/server-admin  staff-only API handlers
```

`apps/client` may not import `blocks-staff`, `api-contract-admin`, `server-admin` or anything from `apps/admin`. Two automated checks enforce this on every change: one reads the imports, the other searches the built client files for a marker string placed in every staff-only package.

### Four answers version 1 asked for, as built here

- **Admin boundary (Part 4, point 1).** Admin-only means: access across tenants, creating and closing tenants, billing operations, support sign-in, the template library and rollouts, staff-only blocks, and later staff scripts. These exist only in `apps/admin`, `api-contract-admin`, `server-admin` and `blocks-staff`. The builder is a shared package that always works on exactly one tenant's configuration. In the client app it loads only for users with the customize permission on a plan that includes it. In the admin app staff open it for one chosen tenant.
- **Three things called "the admin app" (Part 4, point 2).** The staff control plane is `apps/admin`. The owner's company is tenant number one, an ordinary tenant with a `staff` entitlement, and in the MVP its employees use the client app like everyone else. Staff-only modules arrive later as block types in `blocks-staff`, delivered by a third small app (the client runtime plus `blocks-staff`) on its own address, using the ordinary tenant database role fixed to tenant one. Employees therefore never sign in to the control plane to do their daily work, and staff-only blocks never reach the code delivered to customers.
- **Named extension points (Part 4, point 3).** In the MVP: record types and fields, block types, pages and navigation, roles and rules, plan features. Later, each as its own registry next to the block registry: formula functions, workflow steps, data sources, print layouts, integrations, staff scripts. What still needs core work: a new kind of field, a new kind of layer, a new dimension of permission, and a new extension point itself. The limits of each point are still owed from version 1.
- **A database or tables per user (Part 4, point 4).** No. Splitting by user does not make long tables faster; it multiplies the work of every change by the number of pieces. What keeps large tables fast is that every query is narrowed to one tenant by an index, then, as data grows, a shared index table for the fields a tenant filters by, moving heavy record types to their own tables, archiving old rows, pre-computed totals, and a dedicated database for the few largest tenants. Each of these has a prepared path in Part 5. The full comparison is still owed from version 1.

---

## Part 5. Build now so nothing has to be rebuilt later

A *seam* is a place where one part can be replaced without touching the rest. Each row below is cheap at the start and expensive to add once customers and data exist. All of them are in the MVP even where the MVP barely uses them.

| # | Build now | What it makes safe later |
| --- | --- | --- |
| 1 | `tenant_id` on every tenant table, as the first part of the primary key. Row-level security enabled and forced. A test that fails if any table lacks it. | Tenant isolation at any scale; moving a tenant; partitioning. |
| 2 | Platform data (tenants, domains, users, billing, template library) and tenant data in separate schemas with no SQL joins between them. All tenant queries go through `getTenantDb(tenantId)`. `tenants.region` and `tenants.database_id` exist. The client app's database role reaches platform data only through a short, reviewed list of narrow functions. The test suite also runs with platform data, tenant data and one tenant in three separate databases. | Dedicated databases and a North American region, with changes confined to `getTenantDb`, one API entry per region and session lookup. |
| 3 | A `tenant_domains` table. One function turns a hostname into a tenant. Subdomains are rows in it. The names `admin`, `app`, `api`, `www` and `staging` are reserved. | Custom domains are more rows plus a call to the host's domain API. |
| 4 | IDs are UUID version 7, created by the app and creatable in the browser. | Offline creation, merging data between databases. |
| 5 | One write path. Every change goes through the record store or the configuration service, which checks permission, runs a list of pre-commit checks (empty in the MVP), validates, and writes an audit entry and an outbox event in the same transaction. Changes made by the sign-in library (members, invitations, organizations) pass through its hooks into the same audit and outbox. Only an allow-list of its endpoints is reachable; users cannot create organizations. The audit table is append-only for the app's database roles. | Workflows, approvals, webhooks, search indexing and notifications attach to hooks and events that already exist. Compliance evidence exists from day one. |
| 6 | Record values keyed by permanent field IDs, never by names. Every record type and field also has an unchangeable short key. Every record type has a `storage` setting (`json` or `table`). Filters, totals and permission rules reach a field through one "field to SQL" resolver, and the same tests pass against the JSON table and a typed table. | Renaming never touches data. Public API, imports and formulas have stable names. Heavy or financial types use typed tables without new core code. |
| 7 | `version`, `updated_at` and `deleted_at` on every record. Updates state the version they started from. | Conflict detection today; change feeds and sync later without altering data. |
| 8 | Configuration as immutable published versions. Record types, fields, navigation items, pages and roles are separate objects with permanent IDs. A tenant runs an ordered list of pinned layers (one template today) plus its own layer. A tenant's added field is a new field object in its layer, never a copy of the record type. An override records the ID and version of the template object it replaced. One pure function, `resolveConfig(tenant, roles, user)`, produces what a user sees, including which navigation and pages each role sees. Every document carries a schema version and has migrations. Published versions are kept as test fixtures. Pages are stored in our own format, with a converter to the editor's format. | Second modules, user layers, finer merges, bulk rollouts and a different editor are additions inside one function. Template upgrades and tenant changes do not collide. No saved page ever stops opening. |
| 9 | The block contract: type, version, settings schema, a `migrate` function, declared data needs that each name a source (only `records` today), required feature, declared events, an optional print renderer, a lazily loaded component. A page has parameters and variables. Saved settings bind a block's event to one of a fixed list of actions (open page, open in drawer, create or update record, set variable). Unknown or broken blocks show a placeholder. | New block types never touch the core. Old saved settings keep working when a block changes. Data sources and print output have a place to plug in. Blocks talk to each other in one defined way. |
| 10 | Blocks get data only through hooks from the runtime (`useRecords`, `useRecord`, `useTotals`). They never call the API or the database. The data cache lives in memory only and is cleared on sign-out, tenant switch and permission change. | The polling cache can be replaced by a sync engine without rewriting blocks. No stale data outlives a permission change. |
| 11 | Filters, display conditions and permission rules are stored as versioned JSON, never as code or SQL. One module turns them into SQL; one evaluates them in the browser; both share test cases. | Formulas, computed fields and workflow conditions extend the same structure. A text syntax can be added on top without converting saved rules. |
| 12 | Plans, features and limits in tables. One function answers "may this tenant use X" and "how much of Y". Per-tenant overrides. Every block type and API procedure names a feature key; a test fails if one is missing, and new keys start switched off. | New plans, metered limits and gradual feature rollout are data changes. |
| 13 | Every configured label is a map from language to text, from the first stored record type onward. Built-in text comes from catalogs. Layout uses start and end, never left and right; a lint rule enforces it. A built-in test language proves it. | Arabic and any other language are content, not a rewrite. |
| 14 | Money is stored as whole minor units with a currency code. Times are stored in UTC. Dates without a time are stored as dates. | Multi-currency and tax modules build on correct values. |
| 15 | Small adapters with one implementation each: `sendEmail`, `enqueueJob`, `storeFile` (small images such as logos, kept in the database in the MVP). An outbox processor that works in batches and can safely repeat a step. | Vendors for email, jobs and files can be chosen or changed in one module. |
| 16 | The API only grows. At every release the contract is exported, and the checks fail if a field or procedure was removed or renamed, or a required input added, compared with any release from the last 30 days. The client sends its build; the server can ask it to refresh. The service worker keeps every file of its own build and never caches `/api` or the start page. | Installed apps running older code keep working during and after a deploy. |
| 17 | Two apps, two database roles, two API contracts, the two import checks. The admin app has its own signing secret; a session records which app issued it; the admin API refuses a client session. A second factor is enforced on the admin app. Support sign-in happens in the client app on the tenant's address through a one-time hand-off link, shows a banner, and is audited with both identities. Two staff roles exist as data. | The admin boundary never has to be retrofitted. Staff roles become editable by adding a screen. |
| 18 | A per-tenant, per-day usage counter table, filled in batches by the API layer. | Usage dashboards, metered billing and plan limits read existing data. |
| 19 | No code written by a user or by staff runs anywhere in the MVP. | The script sandbox arrives as a separate trust zone and is never mixed into the core. |
| 20 | Any copy of record data outside the `records` storage (search index, pre-computed totals, AI index, sync feed) is keyed by tenant, type and record ID, and is returned to a user only after the record store has re-checked the IDs and removed hidden fields. Pre-computed totals serve only roles with unrestricted read on that type. A sync engine is fed by our own permission-filtered change feed, not by copying tables. Audit entries are readable by staff only in the MVP. | Search, reports, AI and offline use cannot become a way around permissions. |

---

## Part 6. Rules that keep the app running during every later upgrade

These apply from the first deploy. `CLAUDE.md` repeats them as commands.

1. **Database changes are additive first.** A *migration* is a scripted change to the database. Add the new column or table, release code that works with both old and new, move data in small batches in the background, and remove the old part only in a later release after a stable week. Index builds on existing tables and data backfills are "online steps": resumable, run by the job runner outside the migration tool. The migration checker rejects changes that lock or rewrite a large table.
2. **Migrations run in one place, before the new code goes live.** One job in the pipeline runs them over a direct database connection, under a lock so two runs cannot overlap, with a lock timeout and retry. They must work with the code that is still running.
3. **Every new feature ships switched off.** It is turned on for tenant number one (the owner's company), then for a few tenants, then for all. Switching it off is the first rollback. Row 12 of Part 5 enforces this.
4. **Saved configuration never breaks.** A change to a block or to the configuration format comes with a migration applied when configuration is read, and must open every stored fixture. The new format is written back only after a stable week, so a rollback can still read what was saved. Removing a block type is done by replacing it, never by deleting it.
5. **The API accepts every client build from the last 30 days.** Older builds are told to refresh, and the client obeys. Row 16 of Part 5 enforces this.
6. **Deploys are atomic and reversible.** The host switches to the new version in one step and can switch back in one step. The host's protection against version mismatch is on, so a browser on the previous build still gets that build's files. A file that fails to load shows the refresh prompt instead of an error.
7. **Every change is seen before it is live, without customer data.** Each change gets a preview address. Preview databases are copies of a staging database with seeded demo tenants, never of production. A staging address (`*.staging.yourdomain.com`) shows subdomains and branded login.
8. **Restore is rehearsed.** Restore history is set to 7 days. The owner runs the restore drill from the runbook once a month and before any change that removes data.
9. **Large data work is throttled.** Online steps run in batches or with the database's concurrent mode, outside peak hours for the tenants concerned.
10. **A procedure that touches existing data is rehearsed on a copy first.** This covers every "medium" row in Part 8. A rehearsal on a copy of production runs as a job with no web address, and the copy is deleted afterwards.

---

## Part 7. Build order and usage budget

### What the budget is

Checked on Anthropic's help pages on 5 December 2026. The Ultra plan is the former Max 20x plan at $200 a month and gives ten times the Pro plan's usage each week. It has a weekly limit across all models and a separate weekly limit for the top model. Verified accounts have no five-hour limit. Claude and Claude Code share the same limits. When a limit is reached, Claude Code offers paid usage credits or API billing; declining keeps the cost inside the plan. The pages add that other caps may be applied at Anthropic's discretion. They give no number for the allowance and do not say when the week resets, so this plan measures usage as the percentage shown in Settings > Usage (or `/status` in Claude Code), and assumes unused allowance does not carry into the next week.

### Rules

- Two consecutive plan weeks. Start right after a weekly reset with both bars near zero, and use the subscription for nothing else during the two weeks.
- The top model is used for the four foundation packages and the final review, because mistakes there are the expensive ones. They are split two per week so neither week's top-model allowance carries all of them. Everything else runs on a cheaper model.
- The two ceiling columns are the highest readings of the two weekly bars at which a package may end. They are limits, not forecasts. Ending below them is expected; the spare allowance flows to the next package.
- If a package ends above its all-models ceiling, apply the next unused cut from the cut order before starting the following package.
- If a top-model package passes its top-model ceiling, finish it on the cheaper model and spend a short top-model session reviewing the result.
- If a week's allowance runs out, work stops until the bar resets. No foundation package is shortened to fit. Unfinished packages move into the next week and the cut order is applied there.

### Work packages

"Day" means a day of building, not a deadline.

**Week 1**

| Package | Day | Model | Ceiling: all models | Ceiling: top model | Content | Proof |
| --- | --- | --- | --- | --- | --- | --- |
| WP0 Skeleton and pipeline | 1 | cheaper | 10% | — | `docs/SETUP.md` first. Scaffold, layout of Part 4, both apps deployed to production and staging, previews from the staging database, checks on every push, the migration job, all safety gates, error and uptime alerts to the owner, `CLAUDE.md`, one command `pnpm verify` that needs no secret. | A placeholder page is reachable on the shared address, a tenant subdomain and the admin address. Each gate fails on a planted violation. The commit shows a green tick. The owner receives a test alert. |
| WP1 Tenancy and isolation | 2 | top | 28% | 35% | Seams 1 to 5, 15, 18 and the database part of 17: schemas, tenant context, isolation rules, database roles, narrow platform access, hostname lookup, audit and outbox tables, outbox processor, adapters, usage counters. | A3 passes, including the SQL attempt and the list of permissions. The suite passes with data split across three databases. A first, small run of the upgrade drill and the restore drill passes. |
| WP2 Sign-in and membership | 3 | cheaper | 40% | — | Emailed code, staying signed in, tenants as organizations, invitations through our service, picker, logo and colours on the login page, the admin app's stricter sign-in, two staff roles, support sign-in hand-off, the endpoint allow-list. | A2 and the sign-in parts of A10 pass. A test lists every route the sign-in library registers and fails on an unlisted one. Sign-in is tried once on a real phone with the app installed. |
| WP3 Record store | 4–5 | top | 63% | 85% | Seams 6, 7, 11, 13, 14: record types and fields as data, field types, validation, filters, sorting, paging, totals, the resolver, conflict detection. | Tests create a record type at run time and exercise every field type, filter and total against both storage modes. A11 passes at the API. A measurement with one tenant holding two million records of one type among a thousand small tenants: time for a filtered, sorted list and a total, written to `docs/DECISIONS.md` with the target (list under 300 ms, total under 1 s). If it misses, the shared index table for filtered fields is built here, before WP4. |
| WP4 Runtime and blocks | 6–7 | cheaper | 85% | — | Seams 9, 10, 16 and the layout part of 13: page and navigation formats, block contract and registry, navigation (sidebar, groups, tabs, subpages, page in a drawer), blocks: list, record form and detail, board, key figure, chart, text, container with tabs, button. Polling refresh, optimistic updates, the build handshake. | A4 passes on a hand-written configuration. A list selection drives a detail block using only the contract. The block-type test of A15 passes. The test language mirrors the layout. A11 passes on screen. |

**Week 2**

| Package | Day | Model | Ceiling: all models | Ceiling: top model | Content | Proof |
| --- | --- | --- | --- | --- | --- | --- |
| WP5 Permissions | 8 | top | 13% | 35% | Seam 20 and the permission package: roles and rules as data, own-records rule, field hiding and read-only, enforcement inside the record store. | A generated matrix of role × action × record × field passes, including filter, sort and total on a hidden field, relation labels and conflict replies. A5 passes at the API and on screen. |
| WP6 Configuration engine | 9 | top | 28% | 75% | Seams 8 and 12: objects, versions, pinned layers, overrides with their origin, resolve with role visibility and plan features, draft, preview, publish, rollback, upgrade with a change list. | A7 and A8 pass at the API. Fixtures of two schema versions both open. Two roles receive different navigation. Hidden pages and plan-limited features are absent from the server's answer. |
| WP7 Data editors | 10 | cheaper | 39% | — | Editors for record types and fields, navigation, roles and rules. Settings forms generated from each schema. | The field, record type and navigation steps of A6 pass. |
| WP8 Page editor and publishing | 11 | cheaper | 50% | — | Page editor on Puck with the format converter. Draft, preview, publish and rollback screens. The builder inside the client app for tenant admins. | A6 passes in full. |
| WP9 Template, signup, billing | 12 | cheaper | 63% | — | CRM template as configuration, public signup, Stripe Checkout, automatic provisioning, billing contact alert, grace period and lock, seat limit. | A1 and the tenant side of A9 pass in Stripe test mode. |
| WP10 Admin app | 13 | cheaper | 74% | — | Tenants, template library and versions, upgrade one or many with a change list, editing one tenant's configuration, feature and plan overrides, non-payment overrides, usage, audit viewer, tenant export and deletion. | A7, A8, the staff side of A9, A10, A14 and A15 pass through the screens. |
| WP11 Proof and review | 14 | top for the review | 85% | 85% | Full end-to-end suite, the old-browser part of A13, both drills in full, accessibility scan of the main screens, then a review by a fresh subagent that has not seen the build: where can one tenant see another's data, which scenario is not really met, which rule of Part 6 is not enforced by a check. Fix what it finds; list what was not fixed and why. | A1 to A15 pass. `docs/RUNBOOK.md` is complete. |

Whatever remains under the ceilings at the end goes to overruns first, then to Part 2.2 in order.

### Cut order when a ceiling is passed

A cut scenario is marked "cut" in the ledger and in the note to the owner. It is never silently skipped.

1. Stretch items not yet started.
2. The audit viewer and usage screens in the admin app. The audit writes and usage counters stay.
3. The drag-and-drop page editor. Fall back to an ordered list of blocks with settings forms generated from each block's schema.
4. The roles and rules editor for tenants. Roles stay data; staff edit them.
5. The builder inside the client app. Staff do all customizing from the admin app.
6. The chart block.
7. The board block. Deals use the list block; the stage is a field.

### Never cut

Isolation tests. Permission tests. The audit and outbox writes. Configuration versioning with fixtures. The safety gates. The upgrade drill and the restore drill, which first run in WP1 so that they exist long before the end. If the budget ends before WP11, both drills and the isolation proof are run in full with whatever exists, before any customer is invited.

---

## Part 8. The full plan, item by item

**Status:** *Built* (in the MVP), *Prepared* (the seam exists and is tested, the feature is not built), *Later* (an addition next to what exists).
**Hazard of adding it later:** *Low* means new tables, blocks or settings, nothing existing changes. *Medium* means existing data, saved configuration or core behaviour is touched, using an online procedure rehearsed on a copy (Part 6, rule 10). Nothing in the full plan is knowingly left at *High*, meaning downtime or a rewrite. The ratings for items whose design is still owed are estimates.

| Full plan item | Status | How it is added later | Hazard |
| --- | --- | --- | --- |
| **2.1 Business** | | | |
| Tier 1: self-service signup and payment | Built (A1) | — | — |
| Tier 2: tenant admins customize | Built, plan feature (A6) | More editors arrive as builder screens. | Low |
| Tier 3: staff customize a tenant's app | Built (A15) | — | — |
| Owner's company on the platform | Built as tenant one | — | — |
| Staff-only modules for the owner's company | Prepared | Block types in `blocks-staff`, delivered by a third small app. | Low |
| **2.2 Apps and codebase** | | | |
| One monorepo, client and admin apps, no admin code in the client | Built, enforced by two checks (A10) | — | — |
| **2.3 Tenancy and access** | | | |
| Shared address with tenant picker; branded subdomain | Built (A2) | — | — |
| Custom domain | Prepared (stretch 3) | Rows in `tenant_domains`, the host's domain API, a verification screen. Sign-in there uses the emailed code and later SSO; passkeys do not carry over. | Low to medium |
| Dedicated database for a tenant | Prepared | Copy the tenant's rows, keep both in step, switch `database_id`. A few seconds of read-only for that tenant alone, at an agreed time. | Medium |
| Schema changes across many databases | Later | A runner that migrates each listed database, records its version, and holds the deploy until all are done. Needed with the first dedicated database or second region. | Medium |
| North American region | Prepared | A second database and an API entry in that region, chosen by `tenants.region`. | Medium |
| Very large tables | Prepared | A shared index table for filtered fields, typed tables for heavy types, archiving, pre-computed totals. Partitioning the records table is a copy-and-swap. | Medium |
| Restore of a single tenant | Later | Restore a copy of the database, export that tenant from it, import over the live tenant. Uses the MVP's export. | Medium |
| **2.4 Configuration without code** | | | |
| Navigation of any shape; pages built from blocks; branding | Built (A4, A6) | — | — |
| Custom fields and new record types | Built (A6) | — | — |
| New block types without core changes | Built (A15) | — | — |
| Different navigation and pages per role | Built (A15) | — | — |
| A different template per individual user | Prepared | A user layer inside `resolveConfig`. | Low |
| Computed fields and formulas | Later | Arithmetic and functions on the stored JSON expressions; stored results filled by a background job. | Low to medium |
| Numbering schemes, gap-free where the law requires | Later | A sequence service with one locked counter row per series; a `sequence` field type. | Low |
| Workflows and automations | Later | An engine subscribed to the outbox, a visual builder, a durable job runner. Large in effort. | Low |
| Approval chains | Later | A pre-commit check in the write path (the hook exists) plus workflow steps. | Low to medium |
| Custom data sources created in the app | Later | Further sources behind the `source` name every block data need already carries. | Low to medium |
| Staff scripts in a sandbox | Later | A separate runtime called from workflow steps and data sources. The sandbox choice is owed. | Low for the existing app; security-critical in itself |
| Admin screens themselves built from blocks | Later | Platform data offered to staff blocks as read-only data sources. | Low |
| PDF and print templates | Later (stretch 4) | The print renderer in the block contract. | Low |
| Reports | Later | Report pages from blocks over the totals API; a reporting store when volume demands it. | Low to medium |
| Translations managed from the admin app | Prepared | A translation editor writing to catalogs loaded at run time. | Low |
| **2.5 Versions and rollout** | | | |
| Draft, preview, publish, rollback | Built (A6) | — | — |
| Editing a template leaves its tenants untouched | Built (A7) | — | — |
| Push a template version to many tenants | Built, object-level (A7) | — | — |
| Merging changes inside one page; one feature across several templates | Later | More layers in the ordered list and a finer merge inside `resolveConfig`. | Medium |
| Feature limited to a plan | Built (A8) | — | — |
| **2.6 Permissions** | | | |
| Custom roles, record-level and field-level rules | Built (A5) | — | — |
| Scoping by branch or department | Later | Attributes on users plus conditions in the existing rule format. | Low |
| Customizable staff roles | Prepared | Two staff roles ship as data; an editor comes later. | Low |
| **2.7 ERP foundations** | | | |
| Legal entities, warehouses | Later | Core record types in typed tables, referenced by other records. | Low to medium |
| Currencies and exchange rates | Prepared | Money is already stored correctly; a rates table and conversion come later. | Low |
| Tax (EU VAT, North American sales tax, e-invoicing) | Later | A tax module, probably around a bought tax engine. | Low |
| Period locking and an unchangeable trail for financial documents | Later | Typed financial tables with database rules and a pre-commit check; the audit trail exists. | Medium |
| Arabic and right-to-left | Prepared (A12) | Arabic catalog and review by a native reader. | Low |
| Invoices from the tenant's email domain | Later | A domain verification screen and per-tenant sender behind `sendEmail`, with the platform sender as fallback. Provider choice owed. | Low |
| Attachments and file storage | Later | An `attachment` field type and object storage behind `storeFile`. Logos move there too. | Low |
| **2.8 Experience and performance** | | | |
| Instant feel after first load | Built (first version) | Wider prefetching within the current cache. | Low |
| Live data by periodic checking | Built | — | — |
| Installable app | Built (A12) | — | — |
| In-app and push notifications | Later | A notification table fed by the outbox; push through the service worker. | Low |
| Offline use | Prepared | A sync engine behind the data hooks, fed by our own permission-filtered feed. IDs, versions and soft deletes are in place. The engine choice is owed. | Medium |
| **2.9 Sign-in, billing, operations** | | | |
| Fast sign-in, staying logged in | Built (A2) | — | — |
| Passkeys and an optional second factor for tenant users | Later | Plugins of the same library. The passkey domain is fixed at that moment. | Low |
| SSO and SCIM by plan; per-tenant sign-in policy | Later | The same library's plugins and a policy screen. | Low |
| Stripe subscriptions and automatic onboarding | Built (A1) | Tax on subscriptions through Stripe Tax. | Low |
| Non-payment rules with staff override | Built (A9) | Own reminder emails in place of Stripe's. | Low |
| Usage monitoring per tenant | Built: API calls, seats, record counts (A15) | Storage and AI usage as further counters. | Low |
| Logs, error tracking, alerts the owner can understand | Built: error and uptime alerts by email | Dashboards, tracing, per-tenant views. | Low |
| Public API and webhooks | Prepared | Tenant API keys, published documentation, rate limits, webhooks fed by the outbox. Publishing freezes the contract it exposes, so that contract is reviewed first. | Low to medium |
| AI across the product | Later (stretch 1) | Chat block first; then actions with confirmation through the same write path; then builder help. | Low |
| Compliance controls | Prepared | Audit trail, isolation proof, export and deletion, restore drill exist. Policies, audits, penetration tests, data-processing agreements and the subprocessor list are the company's work. | Low |
| Search | Later (stretch 5) | PostgreSQL full-text first, under row 20 of Part 5; a search service only if needed. | Low to medium |
| Accessibility (WCAG 2.2 AA) | Prepared | Accessible components and an automated scan exist; a manual audit is owed. | Low |
| **2.10 Version 2 items** | | | |
| Portals and public links | Later | An external user type and a further app reusing runtime, blocks and permissions. | Low to medium |

Still owed from version 1 and not replaced by this document: the full comparison behind the storage choice (point 5; WP3 supplies the measurement), the limits of each extension point (point 3), the sync approach (point 7), which ERP primitives belong in the core (point 8), the script sandbox (point 9), email at thousands of domains (point 10), the cost model at three scales, the top ten risks, and the reliability targets. They are the first work after the MVP, and none of them blocks it.

---

## Part 9. What the owner provides and decides

### Before and during day 1

The first thing Claude writes is `docs/SETUP.md`: numbered, click-by-click steps for everything below, each with a way to confirm it worked. Allow about two hours.

| Needed | Why |
| --- | --- |
| GitHub account with this repository | The code, and the automatic checks on every change. |
| A domain name whose nameservers can be pointed at the host | Subdomains per tenant need a wildcard certificate, which the host can only issue that way or through delegated validation. |
| Vercel account on the Pro plan, connected to the repository | Hosting, previews, rollback. Two projects: client and admin. |
| Neon account, Launch plan | Database. A production database and a staging database. Restore history set to 7 days. |
| Stripe account, test mode at first | Billing. One product with a monthly price per seat. Stripe's failed-payment emails switched on. |
| Email provider account with the domain verified | Sign-in and invitation emails. |
| Error-alert service account | Emails you when the app fails or is unreachable. |
| Optional: an AI provider API key | Only for stretch item 1. |

Keys go into the host's environment settings, never into chat or the repository.

### Starting each session

Open a new session and paste one sentence, with the numbers from Settings > Usage:

> Read `ERP-mvp-build-brief.md` and `CLAUDE.md`. Build WP*n*. Usage now: all models *X*%, top model *Y*%.

### Defaults Claude will use unless told otherwise

1. Data is hosted in the EU (Frankfurt).
2. One paid plan, priced per seat, card taken at signup, no free trial. The builder for tenant admins is a feature of that plan and can be moved to a higher plan later.
3. Non-payment: alert to the billing contact from the first failed payment; workspace locked after 14 days except for the payment page; data kept; staff can extend.
4. Customers stay signed in for 30 days per device. Staff sessions last 12 hours and always need a second factor.
5. The CRM template follows the usual shape: companies, contacts, deals with six stages, tasks, notes.
6. English only at launch.

### How to check a finished package without reading code

1. On GitHub, the latest commit shows a green tick. That tick is the automatic run of every test and gate, not Claude's own report.
2. Open the preview or staging link in the package note and follow the listed clicks (never more than ten).
3. Read the two usage percentages in Settings > Usage and compare them with the package's ceilings.
4. If any of the three fails, say so before the next package starts.

### Before the first paying customer

The MVP being finished does not cover these. They are yours to do or to commission.

- Stripe account verified for live payments; decision on Stripe Tax and collecting tax IDs.
- Terms of service, privacy notice and a data-processing agreement.
- A lawyer's look at `THIRD_PARTY.md` and the dependency licences.
- A test alert received, and one restore drill done by you from the runbook.

---

## Part 10. Sources checked on 5 December 2026

- Package versions, licences and release dates: `https://registry.npmjs.org/<package>` for every package named in Part 3.
- Licence files or the licence shown on the repository page, on GitHub: `puckeditor/puck`, `AmanVarshney01/create-better-t-stack`, `satnaing/shadcn-admin`, `marmelab/atomic-crm`, `sadmann7/tablecn`, `sadmann7/diceui`, `haydenbleasel/kibo`, `assistant-ui/assistant-ui`, `vercel/ai-elements`, `frappe/frappe`, `appsmithorg/appsmith`, and the projects in section 3.4.
- Claude Ultra plan: https://support.claude.com/en/articles/17728952-what-is-the-ultra-plan and https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan
- Better Auth: https://www.better-auth.com/docs (plugins: organization, admin, passkey, 2fa, magic-link, sso, scim, stripe, api-key; integrations: hono; adapters: drizzle; concepts: cookies)
- Puck: https://puckeditor.com/docs and https://github.com/puckeditor/puck
- Better-T-Stack: https://www.better-t-stack.dev/docs
- shadcn/ui right-to-left: https://ui.shadcn.com/docs/rtl
- Vercel: https://vercel.com/docs/platforms/multi-tenant-platforms/limits , https://vercel.com/docs/frameworks/backend/hono , https://vercel.com/docs/frameworks/frontend/vite , https://vercel.com/docs/cron-jobs/usage-and-pricing , https://vercel.com/docs/functions/configuring-functions/region , https://vercel.com/docs/rolling-releases , https://vercel.com/docs/instant-rollback , https://vercel.com/pricing
- Neon: https://neon.com/pricing , https://neon.com/docs/introduction/regions , https://neon.com/docs/introduction/branching , https://neon.com/docs/guides/row-level-security , https://neon.com/docs/connect/connection-pooling

Not checked at the source, and marked as such where they appear: the email provider's and the error-alert service's pricing and limits, hosting alternatives to Vercel and Neon, and the five items listed under the Day 0 fact check.

This brief was challenged once by an independent reviewer before publication. Its findings on the sign-in library as a second write path, template layering, permission checks on copies of data, the budget structure, live-upgrade rules and the admin boundary are built into the text above. Two were taken only in part: the shared index table for filtered fields is built in WP3 only if the measurement there misses its target, and the monthly restore drill is a task for the owner, not an automated job.
