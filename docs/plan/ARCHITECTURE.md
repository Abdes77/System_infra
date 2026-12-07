# Architecture

Prepared 5 December 2026; revised the same day after the independent review (`decisions/027-independent-review.md`). No code exists yet. This document describes how the platform is to be built. Each choice is argued in a numbered record in `decisions/`; the technology and its sources are listed in `STACK.md`.

---

## Summary in plain language (one page)

**What is being built.** One web application that many client companies (*tenants*) share. Each tenant sees only its own data and its own version of the app. The owner's company uses the same platform for its own work and has an extra, staff-only console for managing all tenants.

**The central idea.** Almost nothing about a tenant's app is programmed. Menus, pages, record types, fields, roles, workflows, print layouts and translations are **configuration**: data that describes the app. A small, stable core reads that configuration and turns it into a working app. Programmers (in practice, Claude Code) add to the platform in six named places only, the most important being new **block types**: pre-built screen pieces such as a list, a form, a KPI tile or an AI chat. Once the core exists, a client request is met by configuration, or by adding to one of those six places, without reworking the core.

**How it is laid out.**

- A **front door** (Cloudflare) answers on every address, including each client's own domain, and sends each request to the right region.
- Each **region** (the EU first, North America when needed) runs the server programs and one or more **databases**. By default tenants share a database. A tenant that needs a database of its own gets one, served by the same programs. Nothing in the code differs between these cases.
- A **control plane** holds what concerns all tenants: the tenant list, plans and billing, the library of templates, staff accounts. It holds no tenant business data and has no access to the tenants' databases.

**How tenants are kept apart.** Every row of data carries the tenant's label, and the database itself refuses to return rows with another tenant's label, even if the program above it makes a mistake. Automated tests attack this wall on every change and on every path: screens, background work, emails, logs and caches.

**How permissions work.** Each tenant defines its own roles. Rules such as "sales reps see only their own deals" or "hide cost price" are stored as data and enforced in a single place on the server that every route to the data passes through: screens, the public interface for other software (API), reports, exports, search, PDFs and the AI assistant alike.

**How it feels instant.** After the first load, the app keeps what the user has seen on their device (encrypted) and shows it immediately, checking quietly for changes every few seconds. Saving shows the result at once and is confirmed by the server a moment later.

**How the owner can trust it without reading code.** Every piece of work ends with a command that passes or fails, a preview copy of the app to click through, a recorded walk-through, a one-page proof report and a second, independent AI review. Because that is still not the same as an expert reading the code, a human security engineer reviews the three most dangerous areas (tenant separation, sign-in, permissions) after the first building phase and again before launch.

**What it costs to run.** Roughly $1,150 a month at 100 tenants, $3,850 at 1,000 and $13,750 at 5,000, before payment fees, people-and-compliance costs and three costs that depend on use (AI, corporate single sign-on, dedicated databases). See `COSTS.md`.

**What cannot be promised literally.** "Without limits", a configurable staff console, "tax handles everything", "installable on every platform", root-level custom domains, tenant-branded sign-in screens, strictly EU-only processing and unlimited size for custom record types each have a stated limit. See `RISKS.md`.

**Realism.** The full list of wishes is comparable to products built by large teams over many years. This design makes it reachable for one person with Claude Code by building a small core first, buying everything that is not the product (sign-in, payments, email delivery, tax content, e-invoice networks), and adding breadth as configuration. A sellable CRM for tier 1 is the first commercial milestone, expected after roughly 9 to 15 months; the visual builder, self-service customization, AI, finance-grade documents and enterprise features follow in that order. See `ROADMAP.md`.

### Terms used throughout

| Term | Meaning |
| --- | --- |
| Tenant | One client company and everything it owns on the platform |
| Tenant zero | The owner's own company, which is an ordinary tenant |
| Region | A geographic location (EU, North America) with its own servers and databases |
| Shared database / dedicated database | A database holding many tenants / exactly one tenant. Same structure and rules |
| Cell | One region's server programs together with one shared database. In the decision records, "cell database" and "tenant database" both mean a database that holds tenants, as opposed to the platform database |
| Control plane | The part that manages all tenants (list, billing, templates, staff). The staff console is its screen |
| Configuration | Data that describes an app: its menus, pages, record types, roles and so on |
| Release | A frozen, numbered version of a tenant's configuration |
| Block | A pre-built, configurable piece of a screen |
| Record type / record | A kind of business object ("Deal") / one of them |
| Record engine | The one server component through which all business data is read and written |
| Row-level security (RLS) | A database rule that hides rows not belonging to the current tenant |
| Outbox | A table of "this happened" notes written together with each change, from which background work is started |
| Change feed | A list of "this record changed" notes that apps poll to stay up to date |
| API | The interface other software (and the platform's own apps) use to reach the platform |
| Session | The server's record that a particular browser is signed in |
| SSO / SCIM | A company's own sign-in system / its automatic creation and removal of users |

---

## 1. System shape

```
                users' browsers · installed apps · tenants' other software
                                       │
     ┌─────────────────────────────────▼─────────────────────────────────────┐
     │ EDGE (Cloudflare)                                                      │
     │ certificates for every hostname · firewall and rate limits ·           │
     │ app files · hostname → tenant → region · signs what it forwards        │
     └──────┬───────────────────────┬──────────────────────────┬─────────────┘
            │ tenant requests        │ tenant requests           │ admin.mydomain.com
            │                        │                           │ auth.mydomain.com
     ┌──────▼─────────┐       ┌──────▼─────────┐         ┌──────▼──────────────┐
     │ REGION EU      │       │ REGION NA      │         │ CONTROL PLANE (EU)  │
     │ api · worker   │       │ api · worker   │  signed │ admin-api · auth    │
     │ pdf renderer   │◄──────┤ pdf renderer   │◄────────┤ platform database   │
     │ shared db(s)   │ calls │ shared db(s)   │  calls  │ (tenants, people,   │
     │ dedicated dbs  │ only  │ dedicated dbs  │  only   │  plans, templates)  │
     │ file storage   │       │ file storage   │         │ no tenant database  │
     └────────────────┘       └────────────────┘         │ credentials         │
                                                         └─────────────────────┘

     Bought services: sign-in (WorkOS) · payments (Stripe) · email delivery (AWS SES) ·
     AI models (Anthropic, through AWS for EU tenants) · monitoring (Sentry, Better Stack)
     Separate trust zone, built when first needed: sandbox for staff scripts
```

Four properties of this shape matter more than any product name:

1. **Regions with stateless servers and several databases.** Growth beyond one database, and dedicated databases, are the same mechanism: a tenant directory says which database a tenant lives in, the edge routes to the region and the API picks the database. Each database also knows which tenants it hosts and refuses any other. (Decisions 004, 006)
2. **A small control plane that cannot read tenant data.** It talks to the regions only through signed calls to their API. If it is down, people already signed in keep working. A break-in there does not expose tenants' business data. (Decisions 006, 011, 014)
3. **Every outside service behind an adapter.** No code outside one package may use a vendor's library, so each vendor can be replaced. (Decision 026, `STACK.md`)
4. **Nothing a signed-in user receives is ever kept by a shared cache.** The edge caches only the app's public files. (Decisions 003, 015)

On day one this is much smaller than the picture: one region, one small instance of each program, and one hosting project holding the platform database and the first tenant database as two separate databases (decision 004).

---

## 2. Apps and packages

One repository, one language (TypeScript, a strictly typed form of JavaScript), shared packages, no forks. (Decision 001)

| App | What it is | Runs |
| --- | --- | --- |
| `client` | The tenant-facing app | In the browser; files served from the edge |
| `admin` | The staff app at `admin.mydomain.com` | In the browser |
| `api` | Tenant data interface | One deployment per region |
| `worker` | Background jobs: a dispatcher that sees identifiers only, and handlers that each work inside one tenant | One deployment per region |
| `admin-api` | Control-plane interface, staff only | Control plane |
| `auth` | Central sign-in service at `auth.mydomain.com` | Control plane |
| `edge` | Hostname lookup and routing | Cloudflare |
| `sandbox` (roadmap phase 8) | Dispatcher and outbound gate for staff scripts | Cloudflare, separate zone |

Plus one ready-made PDF renderer container per region.

| Package group | Packages | Rule |
| --- | --- | --- |
| Pure logic (no input or output; easiest to prove correct) | `config-schema`, `config-engine`, `formula`, `permissions`, `contract` | May be used anywhere |
| Server | `db`, `record-engine`, `workflows`, `erp-core`, `integrations` | Never in a browser build; `record-engine` and tenant database access never in `admin-api` |
| Browser | `data-client`, `runtime`, `ui`, `i18n`, `builder`, `blocks-core`, `blocks-<module>` | Never touch the database |
| Admin only | `admin-features`, `blocks-staff` | Never in the client build; checked by an import rule and by scanning the built files |

The back end is a **modular monolith**: a handful of deployable programs built from the same packages, talking through function calls and the outbox. No microservices.

### The three things called "the admin app" (Part 4, points 1 and 2; decision 011)

| Name | What it is | Where the code lives |
| --- | --- | --- |
| **Control plane** | Anything that sees more than one tenant: tenant lifecycle, billing operations, staff access grants, the template library and rollouts, platform settings | Admin-only packages. Never shipped to clients. **Its screens are hand-built in v1**, not configurable (see `RISKS.md`, "not met literally"). |
| **The owner's workspace** | The owner's company using the ERP. It is an ordinary tenant ("tenant zero") with extra entitlements, used inside the admin app's shell and reached through the tenant API like any other tenant. | Same runtime as every tenant; staff-only block types are compiled into the admin build only, so they are absent from client files, not merely hidden. |
| **The builder** (roadmap phase 5) | The editors for navigation, pages, record types, formulas, workflows, roles, print templates and translations | A shared package. It always works on exactly one target (one tenant's own layer, or one template). In the client app it is downloaded only for users holding a builder permission and can target only their own tenant; the server refuses anything else. |

Until the builder exists, configuration is written as files by Claude Code and published with a command-line tool through the same validation and release steps (decision 009).

---

## 3. How a request flows

**Opening the app**

1. The browser asks for `acme.mydomain.com` (or `erp.acme.com`, or the shared address `app.mydomain.com`). The edge presents the right certificate and serves the app's files from a location near the user.
2. Not signed in: the tenant's branded welcome page is shown. Sign-in itself happens on the sign-in vendor's page, reached through `auth.mydomain.com`; the browser returns, by the standard OAuth 2.0 code flow, with a session cookie for that hostname only. No sign-in token is ever readable by scripts in the browser. (Decision 014)
3. The app makes one **bootstrap** call and receives the user, their capabilities, the compiled configuration for their app profile, and the key that unlocks what was saved on the device in an earlier session.

**Reading data**

4. A page is a set of blocks. Each block *declares* the data it needs; the runtime gathers the declarations into one request.
5. The edge looks up hostname → tenant → region and forwards to that region's `api`, adding a signature the API verifies.
6. The API checks the session, checks that the tenant in the address, the hostname and the session all agree, picks the tenant's database, and opens a database transaction that is locked to the tenant (`withTenant`).
7. The **record engine** asks the permission engine for three things: is this allowed, which rows, which fields. It builds one database query containing the tenant condition and the row condition, runs it, strips hidden fields, and returns the result, marked as not storable by any shared cache.
8. The client stores the result locally and draws the blocks.

**Writing data**

9. The user saves. The screen updates at once; a **command** with its own unique identifier goes to the API.
10. The record engine checks permission field by field, validates, calculates stored formulas, and writes the record, its history entry, a change-feed row and one outbox row, all in one short transaction. Nothing else happens inside the save.
11. The worker's dispatcher turns the outbox row into jobs that carry identifiers only. Handlers then work inside that one tenant: workflows, notifications, webhooks, totals.
12. Other users' apps notice the change at their next "what changed?" check and refresh what is on screen.

---

## 4. Tenancy and isolation (decisions 006, 008)

- **Default:** tenants share a database. Every tenant-owned table has `tenant_id` first in its primary key, and every link between tables includes it, so a row cannot even reference another tenant's row.
- **Enforced twice:** by the single data-access function `withTenant`, and by PostgreSQL *row-level security*. If no tenant is set, nothing is returned.
- **Dedicated database:** a separate database with one tenant, served by the same regional programs. Same schema, same code, same rule. A tenant is moved by a scripted copy while it keeps working, with a short read-only window at the end.
- **Four database logins** with different reach: the tenant API and job handlers (always subject to the rule); the job dispatcher (all tenants, but identifiers and times only); the control plane (the platform database only, no tenant database at all); and a maintenance login used only by migrations and named, approved jobs.
- **Staff reach a tenant's data only through that tenant's own API,** with a time-limited, signed access grant for one tenant and one role.
- **The biggest tables are split into 32 parts by tenant from the first day**, so they never have to be split under load.
- **Tested automatically** in six ways: every table is checked for the rule, hourly in production too; every API endpoint is called as tenant A with tenant B's identifiers; tenant B's data contains marker strings that are searched for in everything produced for tenant A, including emails, logs and cached files; every background job and maintenance tool is run against the same markers; each database login is tested against what it must not reach; and the tests themselves are tested by deliberately breaking the code.

**The owner's question about a database or tables per user** (Part 4, point 4) is answered in decision 008: no. Colleagues share data, so splitting by user would mean copying or joining across databases. What keeps long tables fast is that every lookup goes straight to one tenant's rows through an index. The order of measures is: tenant-first indexes; tables split into parts; a guard that warns about and then refuses unindexed queries on large record types; pre-computed totals; a read-only copy for heavy reports; more shared databases; a dedicated database; and only then a separate reporting store.

---

## 5. The configuration engine (decision 009; `DATA_MODEL.md` section 5)

**Configuration objects.** Navigation, page, record type, role, app profile, workflow, print template, report, numbering scheme, translation catalogue, theme, data source, settings. Each is a document checked against a schema. Every object and every part inside it has a permanent identifier, and anything a tenant may reorder is stored as keyed entries with an order key, never as a numbered list. This is what allows changes to be merged.

**Three layers.** The app a tenant gets is the result of merging, property by property:

```
platform base → packages at pinned versions (the template) → the tenant's own layer
```

Each layer stores only what it changes. On top of the merged result, an **app profile** selects which navigation and home page a role gets; it is a selection, not a fourth layer. Two people in one company can have entirely different navigation and pages because they are on different profiles. A person's own display preferences (column widths, personal views) are ordinary data.

**Draft, preview, publish, rollback.** Editing happens in a draft. Preview runs the real app against the draft for the editor only, with the editor's own permissions. Publishing validates everything and compiles a numbered, frozen *release*. Most publishes then take effect at once by switching the tenant's "live" pointer. A publish that needs existing data to be copied or checked (a field newly marked indexed, a new uniqueness rule, a changed stored formula) says so, runs a background job first, and goes live when it finishes. Rollback switches the pointer back, with a confirmation when it would loosen security. Publishing never moves or deletes data: where a field's values are physically stored is tracked separately from configuration.

**Template updates against local changes** (Part 4, point 6).

| Need | Mechanism |
| --- | --- |
| Editing a template must not change existing tenants | Each tenant is pinned to a specific frozen version |
| Push a feature to many tenants at once | A *rollout* moves a chosen list of tenants to a newer version, tenant zero first, with rollback per tenant. Staged waves and portable *change sets* (one list of edits applied across different templates) are added in roadmap phase 8 |
| A tenant's customizations survive upgrades | They are small overrides attached to permanent identifiers in the tenant's own layer, re-applied on top of the new version |
| Preview | For tenants with no changes of their own the upgrade is clean by construction. For the rest, a three-way comparison (old version, new version, the tenant's overrides) lists what applies cleanly, what the tenant has overridden, and what needs a decision. Nothing is applied until accepted. |
| Limit by plan | Packages, pages, blocks and features can require an entitlement; the compiler leaves out what the plan does not include |

**When a block type changes,** it supplies an upgrade step for its saved settings; the app accepts the current and the previous settings version; a test keeps samples from every past version and fails if any can no longer be upgraded.

**Translations** (decision 028). Built-in text lives in translation files per package. Configured labels (a page title, a field name, a menu entry) are collected from configuration into translation catalogues, which are themselves configuration objects. The app falls back from the user's language to the tenant's default to English. Dates, numbers, currencies and plurals follow the user's locale through the browser's built-in formatting. Right-to-left languages flip the layout automatically because the design system uses direction-neutral spacing throughout. Translating the *values* tenants type into fields is not in v1.

---

## 6. The block system and the six extension points (decision 010)

"Anything a client asks for" maps to one of these (Part 4, point 3):

| Extension point | Added by | Main limits |
| --- | --- | --- |
| **Block type** | Developer | Runs in the browser; gets data only through declared needs; cannot call the network; receives only data already trimmed for the user |
| **Data source** | Staff or tenant by configuration | Saved query, HTTP connector or script; row and time limits; no raw SQL |
| **Formula function** | Developer | Pure calculation; no side effects |
| **Workflow step type** | Developer; staff via a script step | Must be safe to repeat; time-limited |
| **Staff script** (built when first needed) | Owner's staff only | Separate sandbox; reaches the platform only through the public API with a narrow, short-lived key; second approval to publish |
| **Integration** | Developer for packaged ones; staff for one-offs | Secrets encrypted and never shown; rate limits |

Record types, fields, templates and packages are configuration and need none of these.

**Still requires core work:** a new kind of storage or integrity guarantee (for example a ledger); a new whole-app presentation (the v2 portal, offline mode); a new kind of permission rule; a new field data type; country-specific legal logic; anything that must run inside the database transaction of a save beyond formulas and validation.

**The block contract.** Each block type declares: identity and version; audience (client or staff) and required plan feature; a settings schema, from which the builder draws its settings form; upgrade steps for old settings; its **data needs**; the page variables it reads and sets, the events it emits and the actions it offers; required permissions; which settings are translatable text; a screen renderer and a print renderer; responsive behaviour; an accessibility checklist. Because blocks declare data instead of fetching it, the runtime can batch, prefetch, cache, permission-check and print them centrally.

**Blocks talk through the page,** never to each other: a page has named variables (also reflected in the address bar); blocks set them, emit events and bind their settings to them with formulas.

**Block code loads on demand,** so the first download does not grow as block types multiply.

**Navigation** is a tree of any depth; pages can be shown full-size, as a sub-page, in a drawer or in a modal window, each with its own address so it can be linked and survives reload. (Decision 002)

---

## 7. The logic layer

| Level | What | Who | Decision |
| --- | --- | --- | --- |
| **Formulas** | A spreadsheet-style language for computed fields, validation, conditional display, default values, numbering patterns and permission conditions. Parsed and type-checked, never run as program code. Formulas that depend only on the record are calculated on save and stored, so they can be filtered and totalled; formulas that read other records are calculated when read, with the reader's permissions. | Everyone allowed to customize | 017 |
| **Visual query builder** (phase 5) | Produces saved queries used by lists, KPIs, reports and data sources | Everyone allowed to customize | 010, 022 |
| **Workflows and automations** | Triggers (record change, schedule, button, signed incoming webhook), conditions, steps, approval chains with escalation, waits, retries. Run by the platform's own interpreter on a job queue inside PostgreSQL. Every wait is a row in a tenant table. | Everyone allowed to customize | 016 |
| **Staff scripts** (built when first needed) | Small TypeScript programs written in the admin app, versioned and audited, for what configuration cannot express: custom data sources, integrations, special workflow steps | Owner's staff only | 018 |

**Staff scripts** (Part 4, point 9) run in a separate vendor-hosted sandbox with no credentials, no database access and no network except through an outbound gate that applies allow-lists and injects secrets without revealing them. A script acts through the public API with a short-lived key bound to one tenant and one role that its author is entitled to grant. Publishing a script needs a second approval. Limits on processor time, memory and calls. Scripts do power custom data sources and integrations; they cannot run inside a save. The sandbox is designed now and built when the first customer needs it.

**ERP primitives in the core** (Part 4, point 8; decision 024): legal entities, org units, currencies and exchange rates with a money type, numbering sequences (gap-free where the law requires), the draft → posted → reversed document lifecycle with database-enforced immutability, period locking, an append-only audit trail, a tax interface with EU VAT built in, document rendering with stored originals, attachments and comments, import and export. Parties, products, the general ledger and stock belong to modules. US and Canadian sales tax and e-invoice networks are connected services behind interfaces. Filing tax returns is out of scope.

---

## 8. Permissions (decision 012)

- **Model:** roles are tenant-defined data. A role holds capability grants ("may edit pages", "may publish") and, per record type, allowed actions, an optional **row scope** ("owner is me", "in my branch or below", "accounts I own → their contacts") and **field rules** (hidden, read-only), which can target a classification tag such as "financial" so that new fields with that tag are hidden automatically. Roles add up; nothing is allowed unless granted. Code checks capabilities, never role names.
- **One enforcement point:** the record engine. The row scope becomes part of the database query, so lists, counts, totals and KPIs are right by construction. Hidden fields are removed before data leaves the server and are refused as filter, sort or total inputs.
- **The side doors are closed too.** A hidden field is also kept out of the search index, masked in record history, inherited by any formula that uses it, left out of the field lists sent to the app, and excluded from pre-computed totals. These six rules are tested with the rest.
- **Nobody can hand out more than they hold.** A person editing roles, workflows or scripts cannot grant a right they do not have themselves.
- **Every route passes through it:** screens, public API, webhooks, reports, exports, search, PDF, AI, workflows, scripts, notifications. The local cache holds only what the server already returned to that user; the change feed carries identifiers only.
- **Staff access to a tenant** needs a time-limited access grant with a reason and a role, goes through the tenant's own API, is shown by a banner, and is recorded in both the platform's and the tenant's audit log. Staff roles use the same model.
- **Tested** by a permission matrix run against every route, by generated cases compared with a simple reference implementation, and by deliberately breaking the code.

---

## 9. Performance approach

**Targets** (proposed; decision 025): navigation to a visited screen under 100 ms; first load under 2.5 s; API reads under 300 ms and writes under 500 ms for 95 % of calls; KPI tiles under 500 ms; interactive reports under 3 s; a colleague's change visible within 15 s; 99.5 % availability at launch, 99.9 % as a later goal.

**In the browser** (decisions 002, 013)

- The app is a single-page application: after the first load, moving between screens needs no page reload.
- App files come from the edge, close to the user, and are kept by the browser.
- Local copy of data on the device, encrypted; show first, re-check after; prefetch likely next screens.
- Lists draw only visible rows and load pages on demand; block code loads when first needed.
- Instant saves, confirmed by the server; financial postings wait for the server.

**On the server** (decisions 005, 007, 008, 013, 022)

- Every index starts with the tenant; lists page by "after this row", never by skipping.
- Custom fields marked *indexed* get a real indexed column (a "slot"); the engine warns about, time-limits and finally refuses unindexed filters on large record types instead of running a slow query.
- Stored computed fields; pre-computed totals for KPIs on large data; heavy reports and exports run as background jobs.
- A change feed that answers "nothing changed" from memory and stays small however much changed; totals shared between viewers for up to a minute.
- Short transactions by rule: 5 seconds for a request, 30 for background work, bulk work in batches. One long transaction would delay everyone's change feed.
- Rate limits, a cap on simultaneous work per tenant and fair queues, so one tenant cannot starve others.

**Scaling path:** bigger database → read-only copy → second shared database (at about 1 TB or 2,000 tenants) → dedicated databases for the largest tenants → promotion of very large record types to their own tables → reporting store. Each step has a measurable trigger and none changes application code.

**Measured, not assumed.** The key figures (the cost of the isolation rule through the connection pooler, list and save times in a large shared database, how much one save writes, the change feed under load) are measured at the end of roadmap phase 1, before anything else is built on them.

---

## 10. The remaining points that needed an explicit answer

| Brief, Part 4 | Answer | Where |
| --- | --- | --- |
| 5. Storage of custom record types and fields | A flexible JSONB document per record in one shared table, with a limited set of real indexed "slot" columns for fields marked indexed, strictly typed tables for money-critical documents, and promotion of very large custom types to their own table. One record engine hides the difference. Tested against a worst-case tenant, with the honest result: comfortable to roughly one to five million rows of one type per tenant, promotion beyond. | Decision 007, `DATA_MODEL.md` |
| 7. Instant feel against correctness | An encrypted local cache of server answers, a change feed polled every few seconds, commands with field-level merge, counters that purge the cache when permissions or configuration change, windowed lists for large data. v2 offline use is a substantial project, but nothing in v1 has to be undone for it. | Decision 013 |
| 10. Email from the tenant's domain | Amazon SES with one verified domain per tenant, records checked automatically, per-tenant reputation isolation, a fallback sender on a separate platform domain, no outside email from trial accounts. | Decision 020 |
| 11. Compliance split | A table of what the architecture supplies and what the company must do; notably a second person for change approval before a SOC 2 Type II period. | Decision 025 |
| 12. Scope against one builder | Stated in the summary above and in `ROADMAP.md`: what is realistic, the order that keeps each phase sellable, and what is bought. | `ROADMAP.md` |

Other topics: API and webhooks (decision 003), hosting and environments (004), database (005), sign-in (014), domains (015), billing and non-payment rules (019), files and PDF (021), search and reports (022), AI (023), working method (026), languages (028), the independent review (027).

---

## 11. Not blocked for v2

| v2 item | Why v1 does not block it |
| --- | --- |
| **Offline use** | Writes are already repeat-safe commands with client-made identifiers; clashes are already resolved by version and field-level merge; all data access already goes through one browser package. What v2 still has to build is listed in decision 013; it is a project, not a switch. |
| **Portals and public links** | External users fit the permission model as a further kind of user that exists within one tenant only; every hostname is already its own site; files are already served only through signed, expiring links. |

Tenant-written scripts and tenant-written block types are deliberately not planned for either version.
