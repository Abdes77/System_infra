# Architecture

Prepared 5 December 2026, before the MVP was built; revised the same day after the independent review (`docs/plan/decisions/027-independent-review.md`), and on 7 December 2026 to agree with the owner's answers and with the MVP. Each choice is argued in a numbered record in `docs/plan/decisions/`; the technology is listed in `docs/plan/STACK.md`.

**Status.** This document is the target: how the finished platform is meant to work. What is built is described by `docs/ARCHITECTURE.md` and the contracts in `docs/contracts/`. Where they differ from this document for something already built, the built version stands unless `docs/plan/ROADMAP.md` says it changes. Where this document describes something not built yet, it names the roadmap group that builds it: scale groups S1 to S10, feature groups F1 to F18, the financial foundations L1 and L2, the business modules M1 to M5 and the v2 items V1 and V2. What the owner wants is `docs/REQUIREMENTS.md`; it wins over everything here.

---

## Summary in plain language (one page)

**What is being built.** One web application that many client companies (*tenants*) share. Each tenant sees only its own data and its own version of the app. The owner's company uses the same platform for its own work: it is tenant number one, an ordinary tenant in the client app with a `staff` entitlement. Its staff-only modules never ship in the client app; they live on the staff side (F18). The owner's staff also have a separate staff app for managing all tenants.

**The central idea.** Almost nothing about a tenant's app is programmed. Menus, pages, record types, fields, roles, workflows, print layouts and translations are **configuration**: data that describes the app. A small, stable core reads that configuration and turns it into a working app. Every role can have its own app (its own navigation, pages and home page), and a tenant can create as many roles as it wants (`docs/REQUIREMENTS.md` section 4.1). Claude Code adds to the platform in six named places only, the most important being new **block types**: pre-built screen pieces such as a list, a form, a KPI tile or an AI chat. Once the core exists, a client request is met by configuration, or by adding to one of those six places, without reworking the core.

**How it is laid out.**

- **Hosting** (Vercel) answers on every address, including each client's own domain, serves the app's files and runs the server programs as functions in Frankfurt. Work that must run all the time, such as background jobs, runs on a small container host added with S2.
- Each **region** (the EU first; North America when a customer requires it, S7) runs the server programs and one or more **databases** (PostgreSQL at Neon). By default tenants share a database. A tenant that needs a database of its own gets one, served by the same programs (S6). Nothing in the code differs between these cases.
- A **control plane** holds what concerns all tenants: the tenant list, sign-in, plans and billing, the library of templates, staff accounts. It holds no tenant business data. In the MVP it shares one database with the tenants, in separate schemas that are never joined, and the staff app reaches a tenant's data one tenant at a time under the same database rule as the client app. The target is a control plane that the regions do not need on every request (S7, below).

**How tenants are kept apart.** Every row of data carries the tenant's label, and the database itself refuses to return rows with another tenant's label, even if the program above it makes a mistake. Automated tests attack this wall on every change and on every path: screens, background work, emails, logs and caches. In the MVP, 343 attack cases found no leak.

**How permissions work.** Each tenant defines its own roles. Rules such as "sales reps see only their own deals" or "hide cost price" are stored as data and enforced in a single place on the server that every route to the data passes through: screens, the public interface for other software (API, on higher plans), reports, exports, search, PDFs and the AI assistant alike.

**How it feels instant.** After the first load, the app keeps what the user has seen in memory and shows it immediately, checking quietly for changes. Saving shows the result at once and is confirmed by the server a moment later. Later groups keep an encrypted copy on the device, so a returning user's screens appear at once (F17), and replace the regular re-reading of lists with a small "what changed?" check (S3).

**How the owner can trust it without reading code.** Every piece of work ends with a command that passes or fails (the automated checks run on every change), a preview copy of the app to click through, a recorded walk-through and a one-page proof report; the build merges a part into `main` only when every check is green and the independent reviews are done (`docs/DECISIONS.md`, last `OWNER:` line); the owner gets a release note for each part and can hold a release back by writing "pause" to the session that drives the build, but does not approve each change. No person reviews the code: Claude does all work and all review, security review included (`docs/REQUIREMENTS.md` sections 1 and 12). The three most dangerous areas (tenant separation, sign-in, permissions) therefore get three safeguards: a mandatory independent review of every change, by a Claude session that did not do the work, before it ships; a threat model kept up to date (`docs/THREAT_MODEL.md`); and automated attack tests on every change. The only people outside the company involved are an accountant for tax filings and, if and when certification is pursued, an external auditor. `docs/plan/RISKS.md` (risk 3) says what this leaves open.

**What it costs to run.** The monthly cost at 100, 1,000 and 5,000 tenants, and the costs that rise with use (AI, company single sign-on, dedicated databases), are in `docs/plan/COSTS.md`.

**What cannot be promised literally.** "Everything configurable without code", a configurable staff console before F18, "tax handles everything", "installable on every platform", tenant-branded sign-in screens for every method, strictly EU-only processing and unlimited size for one custom record type each have a stated limit. See `docs/plan/RISKS.md`.

**Realism.** The full list of wishes is comparable to products built by large teams over many years. It is reachable for one person with Claude Code by building a small core first, using managed services for everything that is not the product (hosting, database, payments, email delivery, and later tax content and e-invoice networks), and adding breadth as configuration. The MVP already delivers the first sellable product: the CRM for tier 1 with self-service signup and payment, and the builder that tier 2 needs. What is left, about three times the MVP's size, is cut into groups with triggers and a suggested order in `docs/plan/ROADMAP.md`.

### Terms used throughout

| Term | Meaning |
| --- | --- |
| Tenant | One client company and everything it owns on the platform |
| Tenant number one | The owner's own company: an ordinary tenant in the client app, with the `staff` entitlement switched on |
| Region | A geographic location (EU, North America) with its own servers and databases |
| Shared database / dedicated database | A database holding many tenants / exactly one tenant. Same structure and rules |
| Cell | One region's server programs together with one shared database. In the decision records, "cell database" and "tenant database" both mean a database that holds tenants, as opposed to the platform database |
| Control plane | The part that manages all tenants (list, billing, templates, staff). The staff app is its screen |
| Configuration | Data that describes an app: its menus, pages, record types, roles and so on |
| Version (release) | A frozen, numbered version of a tenant's configuration |
| Block | A pre-built, configurable piece of a screen |
| Record type / record | A kind of business object ("Deal") / one of them |
| Record engine | The one server component through which all business data is read and written (the *record store* in the MVP's code) |
| Row-level security (RLS) | A database rule that hides rows not belonging to the current tenant |
| Outbox | A table of "this happened" notes written together with each change, from which background work is started |
| Change feed | A list of "this record changed" notes that apps poll to stay up to date (S3; the MVP re-reads visible lists every 30 seconds instead) |
| API | The interface other software (and the platform's own apps) use to reach the platform. Other software gets it on higher plans only (F6) |
| Session | The server's record that a particular browser is signed in |
| SSO / SCIM | A company's own sign-in system / its automatic creation and removal of users (higher plans, F12) |

---

## 1. System shape

```
                 users' browsers · installed apps · tenants' other software
                                        │
     ┌──────────────────────────────────▼────────────────────────────────────┐
     │ HOSTING (Vercel)                                                       │
     │ certificates for every hostname, client domains included · app files · │
     │ routing to the tenant's region (S7)                                    │
     └──────┬────────────────────────┬──────────────────────────┬────────────┘
            │ tenant requests         │ tenant requests          │ admin.<domain>
     ┌──────▼──────────┐       ┌──────▼──────────┐        ┌──────▼──────────────┐
     │ REGION EU       │       │ REGION NA (S7)  │        │ CONTROL PLANE (EU)  │
     │ api · worker    │       │ api · worker    │ signed │ admin api           │
     │ pdf renderer    │◄──────┤ pdf renderer    │◄───────┤ platform database   │
     │ shared db(s)    │ signed│ shared db(s)    │ calls  │ (tenants, sign-in,  │
     │ dedicated dbs   │ calls │ dedicated dbs   │ (S7)   │  plans, templates,  │
     │ file storage    │ (S7)  │ file storage    │        │  staff)             │
     └─────────────────┘       └─────────────────┘        └─────────────────────┘

     Kept from the MVP: database (Neon, Frankfurt; nightly copies at a second provider from launch;
     a standby copy in a second region later, S7) ·
     sign-in library inside each API (Better Auth) ·
     payments (Stripe) · email delivery (Resend) · AI models behind an adapter · error reports (Sentry)
     Added when their groups need them: a container host for the worker (S2) · object storage for
     files (F2) · a PDF renderer (F7) · a separate trust zone for staff scripts (F18)
```

Four properties of this shape matter more than any product name:

1. **Regions with stateless servers and several databases.** Growth beyond one database, and dedicated databases, are the same mechanism: a tenant directory says which database a tenant lives in (built: `platform.tenants.database_id`, read by `getTenantDb`), routing sends the request to the tenant's region (S7) and the API picks the database. Each database also knows which tenants it hosts and refuses any other (S6). (Decisions 004, 006)
2. **A small control plane that cannot read tenant data.** In the target it talks to the regions only through signed calls to their API; if it is down, people already signed in keep working; a break-in there does not expose tenants' business data. The MVP is not there yet: the client API reads sessions and billing state from the platform database on every request (cached for 30 seconds), and the staff API reaches tenant tables one tenant at a time with its own database role. That direct reach goes with F12's staff access grants. Moving sessions, entitlements and billing state into each region, with signed messages from the control plane, is part of S7; the roadmap lists this separation among the items that get more expensive the longer they wait. (Decisions 006, 011, 014)
3. **Every outside service behind an adapter.** No code outside one package may use a vendor's library, so each vendor can be replaced (built: `sendEmail`, `askModel`, the hosting adapter for custom domains, `storeFile`). (Decision 026, `docs/plan/STACK.md`)
4. **Nothing a signed-in user receives is ever kept by a shared cache.** The hosting provider caches only the app's public files. (Decisions 003, 015)

At launch this is much smaller than the picture: one region (Frankfurt), two hosting projects (the client app with its API, the staff app with its API), and one database that holds the platform schemas and the tenant schemas side by side, copied each night to write-once storage at a second provider in another EU region, from which the platform is brought back at another host within about a day if Frankfurt is lost (checklist item 1.12; decision 025). A standby database in a second region, kept continuously up to date, comes later and brings that to 4 hours (S7; where it lives is open question D10). Each is reached through its own connection settings, and the test suite already passes with them in three separate databases, so splitting them needs no code change (decision 004; `docs/ARCHITECTURE.md` section 3).

---

## 2. Apps and packages

One repository, one language (TypeScript, a strictly typed form of JavaScript), shared packages, no forks. (Decision 001)

| App | What it is | Runs |
| --- | --- | --- |
| `apps/client` | The tenant-facing app and its API, served under `/api` on every tenant hostname | Static files and one function at the hosting provider (built) |
| `apps/admin` | The staff app at `admin.<domain>` and its own API, with its own sign-in and database role | Static files and one function (built) |
| worker | Background jobs: a dispatcher that sees identifiers only, and handlers that each work inside one tenant. Until then, a scheduled call works through the outbox once a minute | A small container host (S2) |
| sandbox | Dispatcher and outbound gate for staff scripts | A separate trust zone (F18) |
| staff workspace | A small third app for the owner's own staff-only block types | F18 |

Plus a PDF renderer container per region (F7). There is no separate sign-in service and no edge program: sign-in runs inside each API through the sign-in library, and the API resolves the hostname to a tenant.

| Package group | Packages | Rule |
| --- | --- | --- |
| Shared logic (no input or output of its own; easiest to prove correct) | `records/expr` and `records/model`, `permissions`, `config`, `api-contract`, `i18n` | May be used in the browser and on the server |
| Server | `db`, `records` (the record store), `server`, and the server parts of `permissions` and `config` | Never in a browser build; only `db` holds database drivers |
| Browser | `ui`, `blocks`, `runtime`, `builder` | Never touch the database; blocks get data only through the runtime's hooks |
| Admin only | `api-contract-admin`, `server-admin`, `blocks-staff`, `apps/admin` | Never in the client build; checked by an import rule and by scanning the built files for marker strings |

These are the MVP's packages (`docs/SPEC.md` section 5). Later groups add packages beside them, for example for formulas, workflows, the ERP core and integrations; the rules stay.

The back end is a **modular monolith**: a handful of deployable programs built from the same packages, talking through function calls and the outbox. No microservices.

### The three things called "the admin app" (`docs/REQUIREMENTS.md` section 2; decision 011)

| Name | What it is | Where the code lives |
| --- | --- | --- |
| **Control plane** | Anything that sees more than one tenant: tenant lifecycle, billing operations, support sign-in and staff access, the template library and rollouts, platform settings | Admin-only packages and `apps/admin`. Never shipped to clients. **Its screens are hand-built**, not configurable, until the staff-only workspace exists (F18; `docs/REQUIREMENTS.md` section 14, D8; see `docs/plan/RISKS.md`, "Requirements that cannot be met exactly as written"). |
| **The owner's workspace** | The owner's company using the ERP. It is tenant number one: an ordinary tenant with the `staff` entitlement, in the client app, reached through the tenant API like any other tenant. | Same runtime as every tenant. Staff-only block types never ship in the client app: they live in `blocks-staff` (empty today) and, from F18, in a small third app for the owner's staff, so they are absent from client files, not merely hidden. |
| **The builder** | The editors for navigation, pages, record types, fields and roles (built, with a drag-and-drop page editor); formulas (F4), workflows (F5), print templates (F7), app profiles and themes (F9) and translations (F14) are added by their groups | A shared package. It always works on exactly one target (one tenant's configuration, or one template). In the client app it is downloaded only for users holding the customize permission on a plan that includes it, and can target only their own tenant; the server refuses anything else. In the staff app, staff open it for one chosen tenant or template. |

Templates are written as files under `templates/` and published into the template library with a command (`pnpm seed:templates`), through the same validation as the builder (decision 009).

---

## 3. How a request flows

**Opening the app**

1. The browser asks for a tenant's address, `acme.vanyreapp.com` (or its own domain `erp.acme.com`, or the shared address `app.vanyretechnologies.com`). Tenant subdomains live on a domain of their own, apart from the platform's own addresses on the main domain (`docs/REQUIREMENTS.md` section 14, D6; checklist item 1.11). The hosting provider presents the right certificate and serves the app's files from a location near the user.
2. Not signed in: the tenant's sign-in page on its own address, with its logo and colours. Sign-in runs inside the tenant API through the sign-in library and ends with a session cookie for that hostname only, which scripts in the browser cannot read. The MVP signs in with a six-digit code sent by email; passkeys, an authenticator-app second factor, email and password, and Google or Microsoft follow for every user (F11), and company single sign-on on higher plans (F12). On the shared address, a user who belongs to several tenants picks one and is carried to its address by a one-time link. (Decision 014)
3. The app makes one **bootstrap** call and receives the user, their features and grants, and the configuration resolved for their roles. From F17 it also receives the key that unlocks what was saved on the device in an earlier session.

**Reading data**

4. A page is a set of blocks. Each block *declares* the data it needs; the runtime fetches it through its data hooks, so blocks never call the API themselves.
5. The API resolves the hostname to a tenant. With a second region (S7), routing in front of the API first sends the request to that tenant's region.
6. The API checks the session, checks that the session was issued for this tenant and that the user is a member, picks the tenant's database, and opens a database transaction that is locked to the tenant (`getTenantDb`).
7. The **record engine** applies the user's access policy: is this allowed, which rows, which fields. It builds one database query containing the tenant condition and the row condition, runs it, strips hidden fields, and returns the result, marked as not storable by any shared cache.
8. The client keeps the result in memory (and on the device from F17) and draws the blocks.

**Writing data**

9. The user saves. The screen updates at once; a **command** with its own unique identifier goes to the API.
10. The record engine checks permission field by field, validates, and writes the record, an audit entry and one outbox row, all in one short transaction (built: `commitChange`). Later groups add to the same transaction the history entry (F1), stored formulas (F4) and a change-feed row (S3). Nothing else happens inside the save.
11. Background work turns the outbox row into jobs that carry identifiers only; handlers then work inside that one tenant: workflows, notifications, webhooks, totals. In the MVP a scheduled call works through the outbox once a minute; the worker and its dispatcher come with S2.
12. Other users' apps notice the change at their next check and refresh what is on screen (the MVP re-reads visible lists every 30 seconds and on window focus; S3 replaces this with the change feed).

---

## 4. Tenancy and isolation (decisions 006, 008)

- **Default:** tenants share a database. Every tenant-owned table has `tenant_id` first in its primary key, and every link between tables includes it, so a row cannot even reference another tenant's row.
- **Enforced twice:** by the single data-access function `getTenantDb`, which sets the tenant inside each transaction, and by PostgreSQL *row-level security*. If no tenant is set, nothing is returned. (Built.)
- **Dedicated database:** a separate database with one tenant, served by the same regional programs. Same schema, same code, same rule. A tenant is moved by a scripted copy while it keeps working, with a read-only window of minutes at the end, announced in advance (decision 006). (S6)
- **Separate database logins** with different reach. Built: three. The client app's login is always subject to the rule and reaches platform data only through a short list of narrow functions; with the fix of finding F-01 before launch, that includes the sign-in library's tables. The staff app's login reaches platform tables, and tenant tables one tenant at a time under the same rule. A migration login owns the tables. None bypasses the rule, and both apps refuse to start with a login that could. The first version of this design had two further logins: a job dispatcher that sees identifiers and times only, and a control-plane login with no access to any tenant database. They are not built. The first comes with S2 if the dispatcher needs it. The second is what the staff app's login becomes with F12: staff access grants take away its direct reach to tenant tables, so tenant export, deletion and upgrades, which use that reach today, then need a narrow path of their own; S7 adds the split between the control plane and the regions. Until then the built three stand.
- **Staff reach a tenant's data as a user of that tenant.** Built: support sign-in is a one-time link into the tenant's own app, for at most one hour, with a banner, and every change is audited with both identities. From launch, the tenant's admins get an email when a support sign-in starts and can read the list of staff accesses to their tenant (checklist item 1.13; `docs/REQUIREMENTS.md` section 14, B5). Time-limited access grants with a reason and a role, of which the tenant's admins are always told, with prior approval as an option on enterprise plans, come with F12. Exporting and deleting a whole tenant are staff operations of the admin app.
- **The biggest tables are split into 32 parts by tenant** while data is still small, so they never have to be split under load (S1; the MVP's `records` table is not split yet, and the roadmap lists this among the items that get more expensive every month).
- **Tested automatically** in six ways: every table is checked for the rule (built), hourly in production too (S8); every API endpoint is called as tenant A with tenant B's identifiers (built); tenant B's data contains marker strings that are searched for in everything produced for tenant A, including emails, logs and cached files; every background job and maintenance tool is run against the same markers; each database login is tested against what it must not reach (built); and the tests themselves are tested by deliberately breaking the code (built: the isolation suite goes red on three planted leaks).

**The owner's question about a database or tables per user** (`docs/REQUIREMENTS.md` section 3) is answered in decision 008: no. Colleagues share data, so splitting by user would mean copying or joining across databases. What keeps long tables fast is that every lookup goes straight to one tenant's rows through an index. The order of measures is: tenant-first indexes; a shared index table for fields marked indexed (added before launch); tables split into parts and a guard that warns about and then refuses unindexed queries on large record types (S1); pre-computed totals and a read-only copy for heavy reports (S9); more shared databases and dedicated databases (S6); moving a very large record type to its own table (S10); and only then a separate reporting store.

---

## 5. The configuration engine (decision 009; `docs/plan/DATA_MODEL.md` section 5)

**Configuration objects.** Built: record type, field, navigation item, page and role. Later groups add app profile and theme (F9), workflow (F5), print template and report (F7), numbering scheme (F1, then gap-free schemes in L1 and L2), data source and saved view (F8) and staff script (F18). Each is a document checked against a schema. Every object, and every block inside a page, has a permanent identifier, and every object has a short key that never changes.

**Merging.** Built: a tenant's change to a template object replaces that object whole. The target is merging inside a page, property by property (F9), so that a tenant's change to one block survives a template change to another. That needs anything a tenant may reorder to be stored as keyed entries with an order key instead of a numbered list. F9 converts the tenant changes that exist by then, so it should come before self-customization is sold widely.

**Layers.** The app a tenant gets is the result of overlaying, in order:

```
templates at pinned versions → the tenant's own layer
```

Built: a tenant pins an ordered list of template versions (one today) and has its own layer on top; each layer stores only what it changes. The first version of this design also had a separate platform base layer; it is not built, and shared objects live in the templates.

**One app per role** (`docs/REQUIREMENTS.md` section 4.1). Every role can have its own navigation, pages, home page and block layout, and a tenant can create as many roles as it wants. Built: navigation items and pages can be limited to roles, and what a user sees is the combination of their roles. F9 adds a home page per role, with an order the tenant sets for whose home page wins where only one thing can apply, and blocks shown or hidden per role inside a page (`docs/plan/ROADMAP.md` F9). The MVP's fixed limits on configuration size and roles are gaps closed by F9 and F10 (`docs/plan/ROADMAP.md`); the target has only fair-use limits with a default per plan that staff can raise per tenant. A person's own display preferences (column widths, personal views) are ordinary data, not a configuration layer (`docs/plan/ROADMAP.md` F9; decision 009).

**Draft, preview, publish, rollback.** Editing happens in a draft (built: one working draft per tenant). Preview runs the real app against the draft for the editor only, with the editor's own permissions (built). Publishing validates everything and writes a numbered, frozen version that takes effect at once (built). A publish that needs existing data to be copied or checked (a field newly marked indexed, a new uniqueness rule, a changed stored formula) says so, runs a background job first, and goes live when it finishes (from S1). Rollback writes a new version that copies an earlier one (built); a confirmation when a rollback would loosen security is part of the target. Publishing never moves or deletes data: where a field's values physically live is not something a publish can change (`docs/plan/DATA_MODEL.md` section 5.4).

**Template updates against local changes** (`docs/REQUIREMENTS.md` section 5).

| Need | Mechanism |
| --- | --- |
| Editing a template must not change existing tenants | Each tenant is pinned to a specific frozen version (built) |
| Push a feature to many tenants at once | An upgrade moves a chosen list of tenants to a newer template version, after a change list, with rollback per tenant (built); tenant number one goes first. Waves that pause on failures, and one change applied across several templates, come with S8 |
| A tenant's customizations survive upgrades | They are overrides attached to permanent identifiers in the tenant's own layer, re-applied on top of the new version (built; whole objects until F9) |
| Preview | Built: a change list shows what will change and what is kept because the tenant changed it. For tenants with no changes of their own the upgrade is clean by construction. Reviewing item by item with a three-way comparison (old version, new version, the tenant's changes) comes with F9. Nothing is applied until accepted. |
| Limit by plan | Pages, blocks and API procedures name a feature key; what the plan does not include is left out of what is sent and refused by the server (built) |

**When a block type changes,** it supplies an upgrade step for its saved settings, run when a page is read; samples of every published configuration format are kept and a test fails if any can no longer be opened (built).

**Translations** (decision 028). Built-in text lives in translation files per language and is loaded at run time (built). Each configured label (a page title, a field name, a menu entry) is a map from language to text inside its own object (built); the separate translation catalogues of the first version of this design are not built, and the translation editor (F14) works on these maps unless F14 decides otherwise. **English only at launch** (`docs/REQUIREMENTS.md` section 7); any further language, Arabic included, is added from the admin app (F14). The app falls back from the user's language to the tenant's default to English. Dates, numbers, currencies and plurals follow the user's locale through the browser's built-in formatting. Right-to-left languages flip the layout automatically because the design system uses direction-neutral spacing throughout (built, and tested with a generated right-to-left test language). Translating the *values* tenants type into fields is not in v1.

---

## 6. The block system and the six extension points (decision 010)

"Anything a client asks for" (`docs/REQUIREMENTS.md` section 4) maps to one of these:

| Extension point | Added by | Main limits |
| --- | --- | --- |
| **Block type** (built: ten, nine plus the AI chat) | Claude Code | Runs in the browser; gets data only through declared needs; cannot call the network; receives only data already trimmed for the user |
| **Data source** (F8) | Staff or tenant by configuration | Saved query, HTTP connector or script; row and time limits; no raw SQL |
| **Formula function** (F4) | Claude Code | Pure calculation; no side effects |
| **Workflow step type** (F5) | Claude Code; staff via a script step | Must be safe to repeat; time-limited |
| **Staff script** (F18) | Owner's staff only | Separate sandbox; reaches the platform only through the public API with a narrow, short-lived key; second approval to publish |
| **Integration** (F8) | Claude Code for packaged ones; staff for one-offs | Secrets encrypted and never shown; rate limits |

Record types, fields, templates and roles are configuration and need none of these.

**Still requires core work:** a new kind of storage or integrity guarantee (for example a ledger); a new whole-app presentation (the v2 portal, offline mode); a new kind of permission rule; a new field data type; country-specific legal logic; anything that must run inside the database transaction of a save beyond formulas and validation.

**The block contract.** Built: each block type declares its type and version; a settings schema, from which the builder draws its settings form; an upgrade step for old settings; its **data needs**; the feature key it requires; the events it emits; an optional print renderer; and a component loaded on demand. The target adds: audience (client or staff), the page variables it reads and sets and the actions it offers, required permissions, which settings are translatable text, responsive behaviour and an accessibility checklist. Because blocks declare data instead of fetching it, the runtime can batch, prefetch, cache, permission-check and print them centrally.

**Blocks talk through the page,** never to each other: a page has named parameters and variables; blocks set them, emit events and bind them to actions (built). Reflecting variables in the address bar is part of the target.

**Block code loads on demand,** so the first download does not grow as block types multiply (built).

**Navigation** is a tree; pages can be shown full-size, as a sub-page, in a drawer or in a modal window, each with its own address so it can be linked and survives reload. (Decision 002) Built: navigation up to four levels deep, sub-pages, tabs and drawers; modal windows come with F9.

---

## 7. The logic layer

| Level | What | Who | Decision |
| --- | --- | --- | --- |
| **Formulas** (F4) | A spreadsheet-style language for computed fields, validation, conditional display, default values, numbering patterns and permission conditions. Parsed and type-checked, never run as program code. Formulas that depend only on the record are calculated on save and stored, so they can be filtered and totalled; formulas that read other records are calculated when read, with the reader's permissions. Built today: filters, display conditions and permission conditions as versioned JSON, compiled to parameterized SQL on the server and evaluated in the browser; formulas compile to that format. | Everyone allowed to customize | 017 |
| **Visual query builder** (F8) | Produces saved queries used by lists, KPIs, reports and data sources | Everyone allowed to customize | 010, 022 |
| **Workflows and automations** (F5) | Triggers (record change, schedule, button, signed incoming webhook), conditions, steps, approval chains with escalation, waits, retries. Run by the platform's own interpreter on a job queue inside PostgreSQL (S2). Every wait is a row in a tenant table. | Everyone allowed to customize | 016 |
| **Staff scripts** (F18) | Small TypeScript programs written in the admin app, versioned and audited, for what configuration cannot express: custom data sources, integrations, special workflow steps | Owner's staff only | 018 |

**Staff scripts** (`docs/REQUIREMENTS.md` section 4) run in a separate vendor-hosted sandbox with no credentials, no database access and no network except through an outbound gate that applies allow-lists and injects secrets without revealing them. A script acts through the public API with a short-lived key bound to one tenant and one role that its author is entitled to grant. Publishing a script needs a second approval. Limits on processor time, memory and calls. Scripts do power custom data sources and integrations; they cannot run inside a save. The sandbox is built with F18, when the first customer needs it.

**ERP primitives in the core** (`docs/REQUIREMENTS.md` section 7; decision 024; roadmap groups L1 and L2): legal entities, org units, currencies and exchange rates with a money type, numbering sequences (gap-free where the law requires), the draft → posted → reversed document lifecycle with database-enforced immutability, period locking, an append-only audit trail, a tax interface with EU VAT built in, document rendering with stored originals, attachments and comments, import and export. Parties, products, the general ledger and stock belong to modules. US and Canadian sales tax and e-invoice networks are connected services behind interfaces. Filing tax returns is out of scope.

---

## 8. Permissions (decision 012)

- **Model:** roles are tenant-defined data, as many as a tenant wants (`docs/REQUIREMENTS.md` section 4.1; the MVP's fixed role limits are gaps closed by F9 and F10, `docs/plan/ROADMAP.md`). A role holds capability grants (built: customize, manage members; finer builder rights such as "may publish" come with F9) and, per record type, allowed actions with an optional condition (built: for example "owner is me") and **field rules** (hidden, read-only; built). Row scopes over a tree of branches ("in my branch or below") and along links ("accounts I own → their contacts"), and classification tags such as "financial" that hide new fields with that tag automatically, come with F10. Roles add up; nothing is allowed unless granted. Code checks capabilities, never role names.
- **One enforcement point:** the record engine (built). The row condition becomes part of the database query, so lists, counts, totals and KPIs are right by construction. Hidden fields are removed before data leaves the server and are refused as filter, sort or total inputs.
- **The side doors are closed too.** A hidden field cannot find a record through search (built: every search match is re-checked against the values the user may see), is masked in record history (F1), is inherited by any formula that uses it (F4), is left out of the field lists sent to the app (built), and is excluded from pre-computed totals (S9). These rules are tested with the rest.
- **Nobody can hand out more than they hold.** A person editing roles, workflows or scripts cannot grant a right they do not have themselves (F10; the MVP has no such check yet).
- **Every route passes through it:** screens, public API, webhooks, reports, exports, search, PDF, AI, workflows, scripts, notifications. In the MVP that is screens, CSV export, search, the PDF of one record and the read-only AI chat. The local cache holds only what the server already returned to that user; the change feed carries identifiers only.
- **Staff access to a tenant** goes through the tenant's own app, is shown by a banner, and is recorded in both the platform's and the tenant's audit log (built: support sign-in, at most one hour). The tenant's admins are emailed when it starts and can read the list of staff accesses, from launch (checklist item 1.13). Time-limited grants with a reason and a role come with F12. Staff roles use the same model; there can be as many as wanted, and an editor for them comes with F10.
- **Tested** by a permission matrix run against every route (built: 737 generated cases, all correct), by generated cases compared with a simple reference implementation, and by deliberately breaking the code.

---

## 9. Performance approach

**Targets** (decision 025): navigation to a visited screen under 100 ms (the MVP's measured target is 150 ms at p95; it measured 68 ms); first load under 2.5 s; API reads under 300 ms and writes under 500 ms for 95 % of calls; KPI tiles under 500 ms; interactive reports under 3 s; a colleague's change visible within 15 s (S3; `docs/REQUIREMENTS.md` section 14, D3). Reliability: the targets of `docs/REQUIREMENTS.md` section 8, decided by the owner (section 14, B3, B7, D4 and D10): 99.9 % availability, promised in contracts from launch with service credits capped at one month's fee and measured from outside the platform (checklist item 12.12); at most 5 minutes of data lost; back within 4 hours, also when the whole Frankfurt region is lost once a standby copy in a second region exists. From launch, every database is copied each night to write-once storage at a second provider in another EU region, with a monthly restore check, so the loss of the region, the database host or its account is recovered within about a day, with at most one day of data lost: the latest copy is restored at another host and the functions are redeployed next to it, with no DNS change (checklist item 1.12; decision 025). The standby, with a rehearsed switch-over to it, is a later improvement (S7); where it lives is open question D10.

**In the browser** (decisions 002, 013)

- The app is a single-page application: after the first load, moving between screens needs no page reload (built).
- App files come from the hosting provider, close to the user, and are kept by the browser (built).
- Data the user has seen is kept in memory and shown first, then re-checked (built); an encrypted copy on the device comes with F17; likely next screens are prefetched (built: on hover or focus of a navigation item).
- Lists draw only visible rows and load pages on demand; block code loads when first needed.
- Instant saves, confirmed by the server; financial postings wait for the server.

**On the server** (decisions 005, 007, 008, 013, 022)

- Every index starts with the tenant; lists page by "after this row", never by skipping (built).
- Custom fields marked *indexed* get entries in a shared index table (tenant, record type, field, value, record), added before launch by the owner's decision on K3 and split into parts together with `records` in S1. The first version of this design used a fixed set of indexed "slot" columns instead; slots come back only if S1's measurements show the index table too slow for the busiest record types (decision 007). The engine warns about, time-limits and finally refuses unindexed filters on large record types instead of running a slow query (S1).
- Stored computed fields (F4); pre-computed totals for KPIs on large data (S9); heavy reports and exports run as background jobs (S2, F7).
- A change feed that answers "nothing changed" from memory and stays small however much changed; totals shared between viewers for up to a minute (S3).
- Short transactions by rule: 5 seconds for a request, 30 for background work, bulk work in batches (S2, S4). One long transaction would delay everyone's change feed.
- Rate limits, a cap on simultaneous work per tenant and fair queues, so one tenant cannot starve others (S4).

**Scaling path:** bigger database → read-only copy (S9) → second shared database at about 1 TB or 2,000 tenants (S6) → dedicated databases for the largest tenants (S6) → moving very large record types to their own tables (S10) → reporting store. Each step has a measurable trigger and none changes application code.

**Measured, not assumed.** The MVP measured the key figures (`docs/KPI_LOG.md`, `docs/BUILD_REPORT.md`): no isolation leak, every permission case correct, no failed request during an upgrade, navigation within budget. One target was missed: a filtered, sorted list over 2,000,000 records of one type took 570 ms at p95 against 300 ms. The shared index table is added before launch to meet it. How much one save writes and the change feed under load are measured again by S1 and S3 before more is built on them.

---

## 10. The remaining points that needed an explicit answer

| Question | Answer | Where |
| --- | --- | --- |
| Storage of custom record types and fields | One flexible JSON document per record in one shared table, keyed by permanent field identifiers (built); a shared index table for fields marked indexed (before launch, split into parts with `records` in S1; slot columns only if S1's measurements show it too slow); typed tables, created by migrations only, for money-critical documents (L2) and for very large record types, which the platform detects and prepares by itself and staff move with at most one click (S10). One record engine hides the difference (built: the same tests pass on both storage forms). The honest result: comfortable to roughly one to five million records of one type per tenant; beyond that the type moves to its own table (`docs/REQUIREMENTS.md` section 14, D2). | Decision 007, `docs/plan/DATA_MODEL.md`, `docs/contracts/records.md` |
| Instant feel against correctness | Built: a memory cache of server answers, cleared on sign-out, tenant switch and permission change; visible lists re-read every 30 seconds; a conflict message instead of a silent overwrite. Target: an encrypted copy on the device (F17), a change feed polled every 15 seconds (S3), field-level merge, windowed lists for large data. v2 offline use (V1) is a substantial project, but nothing built has to be undone for it. | Decision 013 |
| Email from the tenant's domain | Resend (kept from the MVP) with one verified sending domain per tenant, records checked automatically, per-tenant reputation isolation, a fallback sender on a separate platform domain, no outside email from trial accounts (F15). Resend's plan holds thousands of sending domains at a published price (`docs/plan/STACK.md`); if each tenant's reputation cannot be kept apart there, Amazon SES behind the existing `sendEmail` adapter (`docs/OPEN_QUESTIONS.md`, E2). | Decision 020 |
| Compliance split | A table of what the architecture supplies and what the company must do. There is no human reviewer and no paid penetration test (owner's decision); an external auditor only if certification is pursued. A SOC 2 Type II auditor expects every change to be approved by someone other than its author: here Claude writes, every change passes the automated checks, an independent Claude session reviews every change to tenant isolation, sign-in and permissions, and the build merges a part into `main` only when every check is green and the independent reviews are done (`docs/DECISIONS.md`, last `OWNER:` line); the owner gets a release note for each part and can hold a release back by writing "pause" to the session that drives the build, but does not approve each change; whether that satisfies an auditor is asked before an audit period starts (`docs/plan/RISKS.md`, risk 9). | Decision 025 |
| Scope against one builder | Stated in the summary above and in `docs/plan/ROADMAP.md`: what is realistic, the groups with their triggers and a suggested order, and what is kept as a managed service. | `docs/plan/ROADMAP.md` |

Other topics: API and webhooks (decision 003), hosting and environments (004), database (005), sign-in (014), domains (015), billing and non-payment rules (019), files and PDF (021), search and reports (022), AI (023), working method (026), languages (028), the independent review (027).

---

## 11. Not blocked for v2

| v2 item | Why v1 does not block it |
| --- | --- |
| **Offline use** (V1) | Records already get identifiers made in the browser; every save already carries the version it was based on, so a clash is detected and never silently overwritten; blocks reach data only through the runtime's hooks, so a sync engine can be placed behind them (all built). Saves become safe to repeat with F1. What v2 still has to build is listed in decision 013 and V1; it is a project, not a switch. |
| **Portals and public links** (V2) | External users fit the permission model as a further kind of user that exists within one tenant only; every hostname is already its own site with its own sessions (built); files are served only through signed, expiring links (F2). |

Tenant-written scripts and tenant-written block types are deliberately not planned for either version.
