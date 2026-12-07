# From the MVP to the final platform: what is left to build

Prepared 7 December 2026. This compares two things:

- **The MVP as built**: branch `claude/intelligent-turing-4gggt3`, up to commit `9a22fc6` (build step S098). The build is not quite finished: step S099 (search across record types) and the final acceptance steps S110 and S100 have not run yet.
- **The final design**: branch `claude/ecstatic-lovelace-yemmys` (`docs/ARCHITECTURE.md`, `docs/DATA_MODEL.md`, `docs/ROADMAP.md` and decision records 001 to 028), plus the brief's v2 items (offline use, portals).

## Summary in plain language

- **The MVP today is about 82,800 lines**: 39,000 lines of product code (what runs for customers and staff), 7,000 lines of tooling (checks, drills, measurements) and 35,600 lines of automated tests. A *line* here means a line of code that is not blank and not a comment.
- **What is left is about 147,000 lines of code, plus about 105,000 lines of tests.** The finished platform would be roughly four times the size of the MVP. These are estimates with a margin of about ±30% (range 118,000 to 177,000 lines of code).
- The work splits into **10 scale groups** (about 26,000 lines of code) and **27 feature groups**: platform features (64,000), financial foundations (8,500), the first five business modules (35,500) and the two v2 items (11,500).
- **One group is the hub: S2, the background job system.** Most other groups need it, so build it first or very early.
- **Three items get more expensive every month they wait**: splitting the records table into parts (S1), record history and relation links (F1), and finer merging of tenant changes inside a page (F9). Details below, under "Cheap now, expensive later".

### Terms

| Term | Meaning |
| --- | --- |
| Scale group | Work that lets the same platform carry more tenants, bigger tenants or more users without slowing down, and stops one tenant from hurting the others. Customers get no new screen from it. |
| Feature group | Something a user, a tenant admin or a staff member can do that they cannot do today. |
| Group | Pieces that have to be built in one go, because they change the same part of the system or do not work without each other. Groups can be built in any order, as long as the groups in "Needs first" are already built. |
| Trigger | The moment a group becomes necessary. |
| Outbox | The table where each change leaves a "this happened" note for background work. It already exists in the MVP. |
| Background job system | A program that runs all the time and works through queued tasks (emails, imports, recalculations) with retries. The MVP has none: a scheduled call works through the outbox once a minute. |

---

## How the lines were counted

**The MVP was counted, not estimated.** A script counted every line of TypeScript, JavaScript, SQL and CSS tracked in git, leaving out blank lines and comments. A file counts as a test if its path contains `test/`, `e2e/` or `fixtures/`, or its name contains `.test.` or `.spec.`. Data files are listed apart: JSON, language files and Markdown.

**The rest was estimated** by comparing each group with MVP work of similar size. Six optional extras were measured one by one:

| MVP extra | Code | Tests |
| --- | ---: | ---: |
| Drag-and-drop page editor | 913 | 941 |
| Admin screens for audit trail and usage | 542 | 352 |
| CSV import and export | 814 | 776 |
| AI chat block, read-only | 774 | 816 |
| Custom domain with DNS check | 918 | 593 |
| PDF of one record | 464 | 313 |

Core subsystems were also used for comparison: the record store has 2,600 lines of code, the configuration engine 2,400, the nine block types 4,300 and the builder 6,300. Across the MVP, there are about 0.9 lines of tests for each line of product code.

**How to turn lines into build effort:** the MVP was built in 108 steps over about 36 hours of unattended building, about 770 lines (code plus tests) per step. Expect later work to go slower per line. It changes existing data and running tenants, and more of it needs review.

---

## The MVP today

| Part | Code | Tests |
| --- | ---: | ---: |
| `packages/server` (tenant API: sign-in, request path, billing, adapters) | 5,288 | 8,736 |
| `packages/builder` (editors for pages, navigation, record types, roles) | 6,291 | 3,121 |
| `packages/blocks` (block contract, nine block types, field widgets) | 4,274 | 3,368 |
| `packages/db` (tables, migrations, tenant context, write path, outbox) | 3,298 | 3,038 |
| `packages/server-admin` (staff API, templates, upgrades, export, deletion) | 3,075 | 3,790 |
| `packages/ui` (design system, right-to-left) | 3,007 | 132 |
| `packages/records` (record store, filters, totals, expressions) | 2,584 | 1,972 |
| `packages/config` (versions, layers, resolve, upgrade) | 2,407 | 1,829 |
| `packages/runtime` (navigation, pages, data hooks, polling) | 1,695 | 1,887 |
| `packages/api-contract` and `api-contract-admin` | 1,273 | 411 |
| `packages/permissions`, `i18n`, `blocks-staff` | 428 | 1,298 |
| `apps/client` and `apps/admin` | 5,419 | 0 |
| **Product code, subtotal** | **39,039** | **29,582** |
| Browser tests (`e2e/`) | — | 4,429 |
| Tooling: checks, drills, KPI measurement, seeding, Stripe stand-in, configs | 7,018 | 1,558 |
| The build robot's own script (`autobuild/`) | 1,125 | — |
| **Total** | **47,182** | **35,569** |

**Grand total: 82,751 lines.** Not counted above: the CRM template, which is configuration data (3,607 lines of JSON); the English and test-language text catalogues (2,280 lines); the generated API snapshots; and 14,605 lines of documentation.

What the MVP already covers, in short: isolated tenants in one shared database, ready to be split into several; sign-in by emailed code; a record store with 14 field types and two storage modes; roles with row and field rules; configuration in layers with draft, publish and rollback; template upgrades; nine block types; the builder with a drag-and-drop page editor; Stripe signup and the non-payment lock; the staff app with support sign-in; CSV import and export; a read-only AI chat; custom domains; PDF of one record; an installable app.

---

## Before the first paying customer: finishing the MVP

This is neither scale nor features: it closes what the build report and `docs/HUMAN_TODO.md` leave open.

| Item | Code | Tests |
| --- | ---: | ---: |
| Run the remaining build steps: S099 (search across record types) and the final acceptance (S110, S100) | 600–900 | 500–800 |
| Owner decisions on security findings F-01 and F-02. The code is needed only if you choose the fix (narrow functions in place of direct table access). | 300–600 | 200–400 |
| Small gaps: the `staff` entitlement for tenant one, a command that creates the first staff owner, cancelling the Stripe subscription when a tenant is deleted | 200–400 | 200–300 |
| Deploying, DNS, live checks for email and Stripe, CI on GitHub, error alerts (`docs/HUMAN_TODO.md`) | settings only | — |
| **Subtotal** | **about 1,000–1,500** | **about 1,000–1,500** |

The missed speed target K3 (lists over 2 million records) is fixed by scale group S1.

---

## Part A. Scale groups

| ID | Group | Trigger | Needs first | Code | Tests |
| --- | --- | --- | --- | ---: | ---: |
| S1 | Speed on large tables | Now. Splitting the table is cheapest while data is small. Must exist before any tenant has 25,000+ records of one type. | S2 recommended | 2.5–3.5k | 2–3k |
| S2 | Background job system (the hub) | Before the first features that send, import or recalculate in volume; soon after launch | — | 2–3k | 1.5–2k |
| S3 | Change feed in place of list polling | Before about 100 active tenants | — | 2–3k | 1.5–2.5k |
| S4 | Fair use: rate limits and per-tenant caps | Before about 100 tenants, or before the public API | — | 1–1.5k | 0.8–1.2k |
| S5 | Data lifecycle: retention, archiving, batched deletion | When append-only tables reach a few GB; before the first large tenant is deleted | S2 | 1.5–2.5k | 1–1.5k |
| S6 | Several databases and dedicated databases | About 2,000 tenants or 1 TB in one database, or the first buyer who requires a dedicated database | S2 | 3.5–5k | 3–4k |
| S7 | Second region (North America) | The first customer who requires North American hosting | S6 | 3–4.5k | 2–3k |
| S8 | Fleet management: operating thousands of tenants | A few hundred tenants, or when upgrading tenants one by one becomes slow | S2 | 2.5–3.5k | 1.5–2k |
| S9 | Pre-computed totals and a read-only reporting copy | The first dashboard over a record type with 50,000+ records | S1, S2 | 2–3k | 1.5–2k |
| S10 | Moving a very large record type to its own table | One record type passes 1 to 5 million records in one tenant | S1, S2 | 1–2k | 1–1.5k |
| | **Total** | | | **21–31.5k (≈26k)** | **16–23k (≈19k)** |

### S1. Speed on large tables

Built together:
- Real indexed columns ("slots") for fields marked *indexed*. Today that flag has no effect.
- An online job that fills those columns when a field becomes indexed. Publishing such a change goes live only when the job has finished.
- A guard: a filter or sort on a field without an index is time-limited at 25,000 records of one type and refused at 50,000, with a message naming the field to index. Record counts per type are updated in the background.
- Counts capped at "10,000+" in lists.
- The other indexes that start with the tenant: by status, owner and creation date.
- The `records` table split into 32 parts by tenant. The final design had this from day one; the MVP does not.
- Long-text fields kept in a separate column, so each record stays small.

Why together: the guard tells users to mark a field indexed, which only helps once slots exist, and slots need the fill job. Splitting the table belongs in the same pass because it touches the same table and indexes. This group fixes the missed K3 target: lists took 570 ms against a 300 ms target at 2,000,000 records.

### S2. Background job system

Built together:
- A program that runs all the time and works through jobs. Vercel functions cannot do this, so it needs a container host or a managed queue (see "Where the MVP's hosting runs out").
- A job queue inside PostgreSQL.
- A dispatcher that sees only identifiers and turns outbox rows into jobs.
- Handlers that each work inside one tenant.
- Separate queues by kind (interactive, bulk, PDF), limits per tenant, retries, failed jobs set aside after the last retry, and handlers that are safe to run twice.
- A failed-jobs screen in the staff app.
- Rebuilding the queue from the outbox after a restore or a tenant move.
- Time limits on transactions (5 s for requests, 30 s for background work) and an alert on long ones.

This group unlocks S1 (fill jobs), S5, S6, S8, S9 and S10, and the feature groups F2 to F8, F15 and F16.

### S3. Change feed in place of list polling

Built together:
- A `change_log` row written in the same transaction as each change (identifiers only), and a "what changed since…" endpoint with a cursor that never skips a change.
- "Nothing changed" answered from memory, so it costs no database query.
- In the browser: one poller shared by all tabs, polling every 15 s while active, 60 s while idle, never while hidden. It re-reads only what is on screen and has changed. A mass change shows as "many changes" instead of thousands of re-reads.
- A short server memory (60 s) for totals and dashboard figures, shared by users with the same rights.

Why it is scale: today every visible list and figure on every open screen asks the database again every 30 seconds. At 5,000 tenants that is thousands of queries a second, most of them answering "nothing new". This group cuts that load the most.

### S4. Fair use

Built together:
- Rate limits per tenant and per API key, at the front door and in the API.
- A cap on how much database work one tenant can run at the same time.
- Bulk work (imports, mass updates) cut into transactions of at most 1,000 rows.
- Plan quotas enforced: storage, record counts, AI.

### S5. Data lifecycle

Built together:
- Monthly or daily parts for the tables that only grow (audit log, outbox, usage, and later history and change feed), with automatic clean-up.
- Moving months older than 13 to file storage.
- Tenant deletion in small batches. Today it is one function call, which for a large tenant becomes one long transaction that slows every other tenant.
- Tenant export read from a temporary copy of the database, not from the live one.
- Automatic closing and deletion of tenants that stayed suspended past the retention period.

### S6. Several databases and dedicated databases

Built together:
- A registry of databases that points to stored secrets. Today each database is a separate environment variable, which does not work for hundreds of dedicated databases.
- Connections to each database managed by the running app.
- A rule that places new tenants in a database.
- Migrations run on every database, recording each one's version, with the release held back until all are done.
- A tool that moves a tenant while it keeps working: copy, catch up, a few seconds of read-only, a check by counts and checksums, then the switch. The old database answers "moved".
- Creating dedicated databases through the database host's API, letting an idle dedicated database sleep, and restoring one tenant side by side.

Why together: a second shared database and a dedicated database are the same mechanism, and the move tool needs the registry and the migration runner. The MVP already prepared the seam: `getTenantDb`, `tenants.database_id`, and tests that pass with data split across three databases.

### S7. Second region

Built together:
- Routing each request to the tenant's region.
- A copy of each tenant's entitlements and billing state kept in its own database, so a region does not read the EU platform database on every request.
- Signed messages from the control plane to the regions (suspension, entitlements, removed members), delivered within 60 seconds and checked hourly.
- Sessions checked inside the region. Today they live in the EU platform database.
- Usage sent back to the platform.
- File storage, email and AI calls per region.
- The region chosen at signup; export and deletion that know about regions.

### S8. Fleet management

Built together:
- Template upgrades run as background jobs in waves, pausing automatically when tenants fail.
- A preview report across many tenants.
- One change applied across several templates.
- A staff tenant list with paging and search built for 5,000+ tenants.
- Per-tenant health and usage dashboards, alerts written in plain language, and a public status page.
- An hourly isolation check in production.
- More usage meters: storage, emails, AI tokens.

### S9. Pre-computed totals and a read-only reporting copy

Built together:
- Totals per day and up to four dimensions, kept up to date from the outbox.
- These totals used only when a user's access rule maps exactly onto those dimensions.
- A warning in the builder when it does not.
- Heavy reports and exports read from a read-only copy of the database and delivered as files.

### S10. Moving a very large record type to its own table

An online copy into a typed table created for that record type, then a switch of its storage setting. The record store already supports typed tables (`storage: table`).

---

## Part B. Feature groups

### B1. Platform features

| ID | Group | Needs first | Code | Tests |
| --- | --- | --- | ---: | ---: |
| F1 | Record engine, part 2: history, relations, unique fields, repeat-safe saves | — | 3–4k | 2.5–3.5k |
| F2 | Files and attachments | S2 | 1.5–2.5k | 1–1.5k |
| F3 | Notifications and collaboration | S2 | 3–4k | 2–2.5k |
| F4 | Formulas and computed fields | S2, and S1's "publish waits for a job" | 4–6k | 3–4k |
| F5 | Workflows, automations and approvals | S2, F3, F4 | 7–10k | 5–6k |
| F6 | Public API and webhooks | S2, S4 | 2–3k | 1.5–2k |
| F7 | Reports, print templates and PDF | S2 | 4–6k | 2.5–3.5k |
| F8 | Data sources and integrations | S2 | 3–4.5k | 2–3k |
| F9 | Configuration engine and builder, part 2 | — | 3–4.5k | 2.5–3.5k |
| F10 | Permissions, part 2 | — | 2.5–3.5k | 3–4k |
| F11 | Sign-in methods and tenant sign-in policies | — | 1.5–2.5k | 1–1.5k |
| F12 | Enterprise and compliance pack | F1, F11 | 4–5.5k | 3–4k |
| F13 | AI, part 2 | F1; F5 for the workflow actions | 3–4.5k | 2–3k |
| F14 | Languages and a translation editor | — | 1.5–2.5k | 0.8–1.2k |
| F15 | Email from the tenant's own domain | S2 | 2–3k | 1.5–2k |
| F16 | Billing, part 2 | S2 | 2–3k | 1.5–2k |
| F17 | Device cache for an instant start (step 1 towards offline use) | S3 | 1.5–2.5k | 1–1.5k |
| F18 | Staff scripts and the staff-only workspace | F5, F6, F8 | 3–5k | 2–3k |
| | **Total** | | **51.5–76.5k (≈64k)** | **38–52k (≈45k)** |

**F1. Record engine, part 2**
- Record history, shown through the reader's field rules, with a history panel.
- A relations table: lists like "contacts of this company", many-to-many links, and what happens on delete.
- Fields marked "must be unique".
- Saves that are safe to repeat, so a save sent twice does not count twice.
- Simple automatic numbering.

Why together: all of these change the single save transaction and its measured cost, and existing references must be copied into the relations table in the same migration.

**F2. Files and attachments**
- Object storage behind the existing `storeFile` adapter. Logos move there too.
- Uploads through signed links, and virus scanning.
- An attachment field type and block, with file access checked through the record.
- Storage metering.

**F3. Notifications and collaboration**
- Notifications created from the outbox: an inbox in the app, email notifications, and push notifications to phones through the installed app.
- Each user's own preferences.
- Comments with @mentions, and an activity timeline block.

**F4. Formulas and computed fields**
- A spreadsheet-style formula language: parser, type checker and function library, run in the browser and on the server, and turned into SQL for stored formulas.
- Computed fields, validation rules, conditional display, default values and numbering patterns.
- A formula editor with suggestions in the builder.
- Recalculation as a job when a formula changes.
- The MVP's JSON condition format is the base it compiles to.

**F5. Workflows, automations and approvals**
- Workflows stored as configuration, run by the platform's own engine.
- Triggers: a record changes, a schedule, a button, a signed incoming webhook.
- Steps: condition, create or update a record, email, notify, approval, wait, call a webhook.
- An approvals inbox with escalation, run history for tenant admins, and limits per plan.
- A choice of whose rights a workflow runs with, and a visual editor.

**F6. Public API and webhooks**
- API keys for tenants, each tied to a role.
- Published API documentation generated from the existing typed contract, and a versioning policy.
- Outgoing webhooks: signed, retried, with a delivery log and a screen to manage them.

**F7. Reports, print templates and PDF**
- Report pages with parameters (period, entity, branch): tables, pivot tables, charts, and figures compared across periods.
- Spreadsheet export, recorded in the audit log.
- A print template editor, and a PDF rendering service. The MVP's in-process PDF is limited to simple layouts.
- Long reports run as jobs.
- Email templates as configuration.

**F8. Data sources and integrations**
- A visual query builder, with saved views used as data sources by any block.
- Connectors to outside systems over HTTP, with secrets encrypted per tenant.
- Scheduled imports, and a registry of integrations.

**F9. Configuration engine and builder, part 2**
- Merging tenant changes *inside* a page, property by property. The MVP merges whole objects.
- Upgrades reviewed item by item, comparing three versions (old template, new template, the tenant's changes).
- App profiles (navigation and home page per role, group or user, in priority order), and a layer per user.
- Separate builder permissions: edit, publish, edit roles.
- A theme editor, and pages that open as modal windows (the MVP has drawers only).

**F10. Permissions, part 2**
- A tree of branches and departments, with a "my branch and below" rule, and groups of users.
- Rules that follow links ("accounts I own, then their contacts").
- Labels on sensitive fields (personal, financial, secret) that hide new fields automatically and keep them off the device.
- Finer-grained rights.
- A "why can this user see this?" tool.
- A rule that nobody can grant more than they hold. The MVP has no such check yet.
- An editor for staff roles.

Why together: all of these change one rule compiler and the 737-case permission test matrix.

**F11. Sign-in methods and policies**
- Passkeys, an optional authenticator-app code for tenant users, and sign-in with Google or Microsoft.
- Tenant policies: session length and required methods.
- A list of signed-in devices that can be ended.
- Most of this is plugins of the sign-in library already in use.

**F12. Enterprise and compliance pack**
- Company single sign-on (SAML and OIDC) and automatic user provisioning (SCIM), by plan.
- Staff access through time-limited grants with a reason, with optional approval by the tenant.
- Audit log export, and a tamper-evident chain on the audit log.
- Network allow-lists.
- GDPR: erasing one person (their history made unreadable by destroying its key) and exporting one person's data.
- Retention settings per tenant.

**F13. AI, part 2**
- Actions with confirmation (create or update records, run workflows), through the normal save path.
- AI help for builders: pages, fields and workflows from a description.
- AI usage metering and plan limits.
- An evaluation set, including permission tests and tests against instructions planted in data.
- Conversation storage and retention, and a model route that keeps EU data in the EU.

**F14. Languages and a translation editor**
- An editor for built-in text and configured labels, and adding a language from the admin app.
- A language per user, and locale formats everywhere.
- The Arabic catalogue itself is translation work (about 1,100 lines of data), not code, and needs a native reader's review.

**F15. Email from the tenant's own domain**
- Domain setup (DKIM, SPF, DMARC) with automatic checks, and the platform sender as fallback.
- A message log with delivery status, and bounce and complaint suppression per tenant.
- An email provider that accepts thousands of sending domains.

**F16. Billing, part 2**
- Several plans matching the three tiers, and trials.
- Changing plans and seats in self-service, with proration.
- Stripe Tax on the owner's own sales.
- The owner's own reminder emails, and non-payment policies per tenant.
- The full billing state from trial to closed.
- Limits by usage.

**F17. Device cache for an instant start**
- An encrypted copy of data on the device, unlocked by a key from the server.
- Configuration cached by release number, so a returning user's screens appear at once.
- Rules for wiping the copy.
- Wider prefetching.
- This is the first half of offline use (V1).

**F18. Staff scripts and the staff-only workspace**
- A sandbox in a separate trust zone, with a gate for outgoing calls that adds secrets without showing them.
- Script versions, a second approval to publish, limits and an audit trail.
- Scripts used as workflow steps and data sources.
- The small third app for the owner's own staff-only block types.

### B2. Financial foundations

| ID | Group | Needs first | Code | Tests |
| --- | --- | --- | ---: | ---: |
| E1 | ERP core, part A: legal entities, currencies and exchange rates, numbering schemes | F1 | 2–3k | 1.5–2k |
| E2 | ERP core, part B: documents with financial-grade guarantees | F1, F7, E1 | 5–7k | 4–5k |
| | **Total** | | **7–10k (≈8.5k)** | **5.5–7k (≈6k)** |

**E1.**
- Legal entities inside a tenant.
- Currencies with exchange rates: European Central Bank rates plus manual entry, and conversion in money fields and totals.
- Numbering schemes per entity and year.

**E2.**
- Typed document tables with room for custom fields.
- The draft → posted → reversed lifecycle, enforced by the database itself.
- Gap-free numbering, fiscal periods and period locking.
- Stored, unchangeable PDFs of posted documents.
- A tax interface with EU VAT rules and VAT-number checks.

Why together: these are all parts of one guarantee, "a posted document never changes", and none is useful alone.

### B3. Business modules

Each module is a package of record types, pages, blocks, workflows, print templates and, where the law or volume demands it, typed tables. **These are the least certain estimates**, because their scope depends on how deep each module goes and on the countries served.

| ID | Module | Needs first | Code | Tests |
| --- | --- | --- | ---: | ---: |
| M1 | CRM depth: calendar and timeline blocks, quotes, email logging | F3, F7 | 2–4k | 1.5–2.5k |
| M2 | Invoicing, with an e-invoicing provider and a sales-tax service for North America | E2, F5, F15 | 6–9k | 4–6k |
| M3 | Inventory and warehouses | E2, F5 | 7–10k | 5–7k |
| M4 | Purchasing | M3, F5 | 4–6k | 3–4k |
| M5 | Accounting and general ledger | E2 | 9–14k | 7–10k |
| — | Country pack: tax rules and e-invoice format for one country (not in the total) | E2 | 1–3k each | 1–2k each |
| | **Total (M1 to M5)** | | **28–43k (≈35.5k)** | **20.5–29.5k (≈25k)** |

### B4. Version 2

| ID | Group | Needs first | Code | Tests |
| --- | --- | --- | ---: | ---: |
| V1 | Offline and weak-connection use | F17, F1 | 5–8k | 4–6k |
| V2 | Portals for tenants' customers and suppliers, and public links | F10, F11, S4 | 4–6k | 3–4k |
| | **Total** | | **9–14k (≈11.5k)** | **7–10k (≈8.5k)** |

**V1.**
- A sync engine behind the existing data hooks, fed by the server's permission-filtered change feed.
- Saves queued on the device and sent when the connection returns.
- A screen for resolving conflicts.

**V2.**
- An external kind of user who exists inside one tenant only.
- A portal app on its own address, reusing the runtime, the blocks and the permissions.
- Public links with expiry.

---

## Totals

| | Code | Tests |
| --- | ---: | ---: |
| MVP today (product code and tooling) | 47,182 | 35,569 |
| Finishing the MVP | ≈1,250 | ≈1,250 |
| Scale groups S1 to S10 | ≈26,000 | ≈19,000 |
| Platform features F1 to F18 | ≈64,000 | ≈45,000 |
| Financial foundations E1, E2 | ≈8,500 | ≈6,000 |
| Business modules M1 to M5 | ≈35,500 | ≈25,000 |
| Version 2 (V1, V2) | ≈11,500 | ≈8,500 |
| **Left to build** | **≈147,000 (118k to 177k)** | **≈105,000** |
| **Final platform** | **≈194,000** | **≈140,000** |

---

## What unlocks what

```
S2 job system ──┬─> S1 large tables ──┬─> S9 totals, reporting copy
                │                     └─> S10 move huge types to own table
                ├─> S5 data lifecycle
                ├─> S6 several databases ──> S7 second region
                ├─> S8 fleet management
                ├─> F2 files   F3 notifications ──┐
                ├─> F4 formulas ──────────────────┴─> F5 workflows ──> F18 staff scripts
                ├─> F6 API, webhooks   F7 reports, PDF   F8 data sources
                └─> F15 tenant email   F16 billing 2

S3 change feed ──> F17 device cache ──> V1 offline
F1 record engine 2 ──> E1 ──> E2 financial documents ──> M2 invoicing, M3 inventory ──> M4 purchasing; M5 accounting
F1 + F11 sign-in ──> F12 enterprise and compliance
F10 permissions 2 + F11 ──> V2 portals
No prerequisites: S1, S2, S3, S4, F1, F9, F10, F11, F14
```

---

## Cheap now, expensive later

1. **Splitting the `records` table into parts (S1).** Today it is a copy-and-swap of small tables that takes seconds. With hundreds of millions of records it becomes a rehearsed operation of several hours.
2. **Record history and the relations table (F1).** Changes made before history exists are never recorded, and every existing reference must be copied into the relations table. That copy grows with the data.
3. **Merging tenant changes inside a page (F9).** Once tier-2 tenants have customized pages under the MVP's whole-object rule, switching to property-level merging means converting every existing tenant change. Do it before selling self-customization widely.
4. **Separating the control plane from the regions (part of S7).** The tenant API reads sessions and billing state from the platform database. Each new feature that adds such a read makes the separation larger.

## Where the MVP's hosting runs out

The MVP was built on Vercel, Neon, Better Auth and Resend. The final design chose Render, Cloudflare, WorkOS, AWS SES and Neon. This document assumes you keep the MVP's stack and change only what it cannot do:

| Group | Limit met | What is added |
| --- | --- | --- |
| S2 | Vercel functions do not run all the time | A small container host (for example Render or Fly) for the worker, or a managed queue service |
| S3 | Answering "nothing changed" from memory needs a process that stays up, or a shared memory store | The same container host, or a small Redis |
| S7 | Vercel fixes each function to set regions per project; it cannot choose a region per request | A second deployment in North America, with routing in front of it (Vercel middleware or Cloudflare) |
| F7 | Rich reports need a headless browser to make PDFs | A PDF rendering container |
| F15 | Thousands of sending domains | Check Resend's per-account domain limit, or switch to SES behind the existing `sendEmail` adapter |
| F18 | Staff scripts must run outside the platform's trust zone | A sandbox service such as Cloudflare Workers for Platforms |

## Not code

These need no lines of code but are on the path to large customers (`docs/ROADMAP.md`, the organisational track): a human security review of tenancy, sign-in and permissions; a penetration test before launch; terms of service, privacy notice, data-processing agreement and subprocessor list; a manual accessibility audit; and SOC 2, then ISO 27001 if buyers ask.

## A suggested order, if you want one

1. Finish the MVP, then **S2 and S1** while there is almost no data.
2. **S3 and S4** before about 100 active tenants.
3. **F1 and F9** (cheap now, expensive later), then **F4 and F3**.
4. **F5, F6, F7 and F16**: what tier-2 and tier-3 buyers ask for first.
5. **S5 and S8** as you pass a few hundred tenants.
6. **F10, F11 and F12** with the first enterprise prospects. **S6 and S7** when their triggers arrive.
7. **E1, E2**, then the modules.
8. **V1 and V2**.
