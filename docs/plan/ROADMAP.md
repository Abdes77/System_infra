# Roadmap: from the finished MVP to the final platform

Prepared 7 December 2026. This file replaces two earlier documents: the first roadmap of 5 December 2026 (phases 0 to 9, written before anything was built) and the gap analysis of 7 December 2026 (`MVP_TO_FINAL.md`, now removed). The old phases no longer exist; the work is now cut into groups with IDs (S1 to S10, F1 to F18, L1, L2, M1 to M5, V1, V2), and other documents refer to those IDs.

It starts from two things:

- **The finished MVP**: what is built and measured (`docs/SPEC.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`). Every build step ran, including the seven extras (S093 to S099) and the final acceptance (S110, S100). Nothing is deployed yet.
- **The target design** in `docs/plan/` (`ARCHITECTURE.md`, `DATA_MODEL.md`, `STACK.md` and the decision records in `docs/plan/decisions/`), checked against what the owner wants (`docs/REQUIREMENTS.md`, which wins when this file disagrees with it) and what is still open (`docs/OPEN_QUESTIONS.md`).

## Summary in plain language

- **The MVP is finished.** It is about 83,700 lines: 39,400 lines of product code (what runs for customers and staff), 7,100 lines of tooling (checks, drills, measurements), 1,100 lines of the build robot's own script and 36,100 lines of automated tests. A *line* here means a line of code that is not blank and not a comment.
- **Before the first paying customer** there is a short list of work (about 2,600 lines of code): `docs/HUMAN_TODO.md` section 1, items 1.1 to 1.10. Items 1.1 to 1.7 are the fixes the owner decided on 7 December 2026; items 1.8 to 1.10 follow from the requirements: a read-only stage when a customer has not paid, Stripe Tax on the owner's own sales, and the safety rules for custom domains. Item 12.9 adds one timed restore.
- **What is left in total is about 153,500 lines of code, plus about 109,500 lines of tests.** The finished platform would be roughly four times the size of the MVP. At the pace the MVP was built, that is about 340 build steps; expect it to go slower.
- The work splits into **10 scale groups** (about 26,500 lines of code) and **27 feature groups**: platform features (69,000), financial foundations (8,500), the first five business modules (35,500) and the two v2 items (11,500).
- **One group is the hub: S2, the background job system.** Most other groups need it, so build it first or very early.
- **Three items get more expensive every month they wait**: splitting the records table into parts (S1), record history and relation links (F1), and finer merging of tenant changes inside a page (F9). Details below, under "Cheap now, expensive later".
- **The owner's answers of 7 December 2026 added work**: every role gets its own app, with no fixed limit on roles (F9, F10); sign-in by password and with Google or Microsoft (F11); non-payment in stages and free trials that staff control (before launch, and F16); getting back online when a whole hosting region is lost (S7).
- **The stack stays the same.** The platform keeps the MVP's services (Vercel, Neon in Frankfurt, Better Auth, Resend, Stripe, Sentry) and adds something only where they cannot do the job.
- **Claude does all the work and all the review** (`docs/REQUIREMENTS.md` sections 1 and 12). The only outside people are an accountant for tax filings and, if and when the owner pursues certification (SOC 2, ISO 27001), an external auditor.

### Terms

| Term | Meaning |
| --- | --- |
| Tenant | A client company using the platform. Tenant number one is the owner's own company. |
| Scale group | Work that lets the same platform carry more tenants, bigger tenants or more users without slowing down, and stops one tenant from hurting the others. Customers get no new screen from it. |
| Feature group | Something a user, a tenant admin or a staff member can do that they cannot do today. |
| Group | Pieces that have to be built in one go, because they change the same part of the system or do not work without each other. Groups can be built in any order, as long as the groups in "Needs first" are already built. |
| Trigger | The moment a group becomes necessary. |
| Outbox | The table where each change leaves a "this happened" note for background work. It already exists in the MVP. |
| Background job system | A program that runs all the time and works through queued tasks (emails, imports, recalculations) with retries. The MVP has none: a scheduled call works through the outbox once a minute. |
| Feature key | A switch that turns one feature on or off per plan or per tenant. New keys start off. |
| Frozen contract | A rule of the built platform pinned by tests that build steps may not change. Changing one needs the owner's consent (`CLAUDE.md`). |
| Fair-use limit | A ceiling that protects the platform from one tenant using too much. It has a default per plan, and staff can raise it for one tenant. |
| p95 | The time within which 95 out of 100 requests answer. |

---

## How the lines were counted

**The MVP was counted, not estimated**, at build step S098. A script counted every line of TypeScript, JavaScript, SQL and CSS tracked in git, leaving out blank lines and comments. A file counts as a test if its path contains `test/`, `e2e/` or `fixtures/`, or its name contains `.test.` or `.spec.`. Data files are listed apart: JSON, language files and Markdown. The steps after S098 (the search extra S099 and the final acceptance S110 and S100) were estimated from the changes they made, with the same rules for blank lines, comments and tests.

**The rest was estimated** by comparing each group with MVP work of similar size. The seven optional extras serve as yardsticks:

| MVP extra | Code | Tests |
| --- | ---: | ---: |
| Drag-and-drop page editor | 913 | 941 |
| Admin screens for audit trail and usage | 542 | 352 |
| CSV import and export | 814 | 776 |
| AI chat block, read-only | 774 | 816 |
| Custom domain with DNS check | 918 | 593 |
| PDF of one record | 464 | 313 |
| Search across record types | ≈470 | ≈430 |

The first six were measured one by one. The search extra was estimated from the changes of its step (S099 and its review): about 360 lines of product code and 110 of tooling. That method counts slightly less than the file-by-file count of the other six.

Core subsystems were also used for comparison: the record store has 2,600 lines of code, the configuration engine 2,400, the ten block types 4,300 and the builder 6,300. Across the MVP, there are about 0.9 lines of tests for each line of product code.

**How to turn lines into build effort:** the MVP was built in 108 steps over about 36 hours of unattended building, about 770 lines (code plus tests) per step. Expect later work to go slower per line. It changes existing data and running tenants, and more of it needs review.

**How sure the totals are:** adding up the low and the high end of every group gives 122,000 to 185,000 lines of code. Treat the real margin as wider, about ±30 %.

---

## The MVP today

| Part | Code | Tests |
| --- | ---: | ---: |
| `packages/server` (tenant API: sign-in, request path, billing, adapters) | 5,288 | 8,736 |
| `packages/builder` (editors for pages, navigation, record types, roles) | 6,291 | 3,121 |
| `packages/blocks` (block contract, ten block types, field widgets) | 4,274 | 3,368 |
| `packages/db` (tables, migrations, tenant context, write path, outbox) | 3,298 | 3,038 |
| `packages/server-admin` (staff API, templates, upgrades, export, deletion) | 3,075 | 3,790 |
| `packages/ui` (design system, right-to-left) | 3,007 | 132 |
| `packages/records` (record store, filters, totals, expressions) | 2,584 | 1,972 |
| `packages/config` (versions, layers, resolve, upgrade) | 2,407 | 1,829 |
| `packages/runtime` (navigation, pages, data hooks, polling) | 1,695 | 1,887 |
| `packages/api-contract` and `api-contract-admin` | 1,273 | 411 |
| `packages/permissions`, `i18n`, `blocks-staff` | 428 | 1,298 |
| `apps/client` and `apps/admin` | 5,419 | 0 |
| **Product code at step S098, subtotal** | **39,039** | **29,582** |
| Browser tests (`e2e/`) | — | 4,429 |
| Tooling: checks, drills, KPI measurement, seeding, Stripe stand-in, configs | 7,018 | 1,558 |
| The build robot's own script (`autobuild/`) | 1,125 | — |
| **Total at step S098 (counted)** | **47,182** | **35,569** |
| Search extra (S099) and final acceptance (S110, S100), estimated from their changes | ≈480 | ≈500 |
| **Total today** | **≈47,660** | **≈36,070** |

**Grand total: about 83,700 lines.** Not counted above: the CRM template, which is configuration data (3,607 lines of JSON); the English and test-language text catalogues (2,280 lines); the generated API snapshots; and the documentation.

What the MVP covers, in short: isolated tenants in one shared database, ready to be split into several; sign-in by emailed code; a record store with 14 field types and two storage modes; roles with row and field rules, and navigation and pages limited by role; configuration in layers with draft, publish and rollback; template upgrades; ten block types (nine plus the AI chat); the builder with a drag-and-drop page editor; Stripe signup and the non-payment lock; the staff app with support sign-in; CSV import and export; a read-only AI chat; custom domains; PDF of one record; search across record types; an installable app.

---

## Before the first paying customer

This is neither scale nor features. It closes what the build left open. The work is `docs/HUMAN_TODO.md` section 1 (items 1.1 to 1.10), done by Claude Code in that order. Items 1.1 to 1.7 come from the owner's decisions of 7 December 2026 (the `OWNER:` lines at the end of `docs/DECISIONS.md`):

| Checklist item | What | Code | Tests |
| --- | --- | ---: | ---: |
| 1.1 | Close security finding F-01: the client database role loses its direct access to the sign-in library's tables; the sign-in adapter uses narrow database functions instead. Requirement R30 then counts as met without exception. | 300–600 | 200–400 |
| 1.2 | Close security finding F-02: the client role may no longer call the branding function. | under 50 | under 50 |
| 1.3 | Fix the missed speed target K3: add the shared index table for filtered fields (tenant, type, field, value, record), so a filtered, sorted list of 2,000,000 records answers within 300 ms at p95 (it was 570 ms). Also find why `pnpm kpi:k3` now stops on a statement timeout. | 600–1,000 | 500–800 |
| 1.4 | Fix the four accessibility scans that fail since the extras (R27, WCAG 2.2 AA). | 100–300 | under 100 |
| 1.5, 1.6 | Add the feature key `staff` (off, switched on for tenant number one only), and put the six tenant extras into the paid plan (`docs/DECISIONS.md`, `OWNER:` lines). `admin.core` is the staff API's key, which no tenant has; the staff screens for audit and usage (R58) sit under it and are always available to staff. | under 100 | under 100 |
| 1.7 | Nothing: findings F-06 and F-13 are accepted as they are. | — | — |
| 2 to 12 | Accounts, DNS, deployment, live checks, CI, legal texts, live payment test (the rest of `docs/HUMAN_TODO.md`) | settings only | — |
| | **Subtotal, items 1.1 to 1.7** | **≈1,000–2,050 (≈1,500)** | **≈700–1,450 (≈1,100)** |

**Four more items.** Items 1.8 to 1.10 of the same section follow from the requirements, not from the `OWNER:` lines; item 12.9 checks the reliability targets on the hosted database. Customers would meet them within their first month, so they belong here. What each item does is in `docs/HUMAN_TODO.md`; this table gives only its size:

| Checklist item | What | Why now | Code | Tests |
| --- | --- | --- | ---: | ---: |
| 1.8 | **A read-only stage before the full lock when a customer has not paid** (`docs/REQUIREMENTS.md` section 9): read-only from day 14, shut except the payment page from day 30 (defaults). Which further features stay on in the read-only stage is a setting added in F16. | The first failed renewal can come one month after the first paying customer. Today's lock (complete after 14 days, SPEC R19) is stricter than the owner wants. | 400–700 | 400–600 |
| 1.9 | **Stripe Tax switched on for the owner's own sales** (`docs/REQUIREMENTS.md` section 1). | VAT is owed on the first invoice. | 100–200 | 100–200 |
| 1.10 | **Custom-domain safety** (`docs/plan/decisions/015-hostnames-custom-domains-tls.md`): the platform's own CNAME target, set through the existing `HOSTING_CNAME_TARGET` setting, and the design's three safety rules, which need code. | The CNAME target is in each tenant's DNS, so it is set before the first tenant connects a domain. A hostname a tenant no longer controls must stop serving its workspace. | 250–500 | 200–400 |
| 12.9 | **One timed restore on the hosted database**, against the 4-hour and 5-minute targets. | The reliability targets (`docs/REQUIREMENTS.md` section 8) are only proven locally (`pnpm rehearse:restore`). | settings only | — |
| | **Total before the first paying customer** (both tables) | | **≈1,750–3,450 (≈2,600)** | **≈1,400–2,650 (≈2,000)** |

**Open questions to answer before launch** (`docs/OPEN_QUESTIONS.md`; checklist section 0): D6 (a separate domain name for tenant addresses), C1 (the launch price), D5 (the real domain names), C7 (how far white-labelling goes), D3 (changes by colleagues appear within about 30 seconds at launch) and D9 (accepting the departures from the requirements listed in `docs/plan/RISKS.md`, and the North American region built only when the first customer needs it, S7). **Before the first paying customer:** B1 (how strict "EU data" is), B4 (retention after an account closes, for the privacy notice) and B5 (whether tenants approve staff access). The hosting plan must be Vercel Pro for the every-minute cron (`docs/plan/STACK.md`; checklist item 2.1).

**Handled by hand until a group automates them:** creating the first staff owner on the hosted database (checklist item 7.1; a packaged command comes with F10) and cancelling the Stripe subscription of a deleted tenant (checklist item 12.8; automated in F16).

---

## Part A. Scale groups

| ID | Group | Trigger | Needs first | Code | Tests |
| --- | --- | --- | --- | ---: | ---: |
| S1 | Speed on large tables | Now. Splitting the table is cheapest while data is small. Must exist before any tenant has 25,000+ records of one type. | S2 recommended | 2–3k | 1.5–2.5k |
| S2 | Background job system (the hub) | Before the first features that send, import or recalculate in volume; soon after launch | — | 2–3k | 1.5–2k |
| S3 | Change feed in place of list polling | Before about 100 active tenants | — | 2–3k | 1.5–2.5k |
| S4 | Fair use: rate limits and per-tenant caps | Before about 100 tenants, or before the public API | — | 1–1.5k | 0.8–1.2k |
| S5 | Data lifecycle: retention, archiving, batched deletion | When append-only tables reach a few GB; before the first large tenant is deleted | S2 | 1.5–2.5k | 1–1.5k |
| S6 | Several databases and dedicated databases | About 2,000 tenants or 1 TB in one database, or the first buyer who requires a dedicated database | S2 | 3.5–5k | 3–4k |
| S7 | Second region (North America), and recovery when a whole region is lost | Recovery part: before the first enterprise contract (open question D4). Second-region part: the first customer who requires North American hosting | S2 (recovery); S6 (second region) | 3.5–5.5k | 2.5–3.5k |
| S8 | Fleet management: operating thousands of tenants | A few hundred tenants, or when upgrading tenants one by one becomes slow | S2 | 2.5–3.5k | 1.5–2k |
| S9 | Pre-computed totals and a read-only reporting copy | The first dashboard over a record type with 50,000+ records | S1, S2 | 2–3k | 1.5–2k |
| S10 | Moving a very large record type to its own table | One record type passes 1 to 5 million records in one tenant | S1, S2 | 1–2k | 1–1.5k |
| | **Total** | | | **21–32k (≈26.5k)** | **16–23k (≈19k)** |

### S1. Speed on large tables

The shared index table for filtered fields is added before launch (checklist item 1.3). It fixes the missed K3 target and makes the *indexed* flag of a field work. S1 builds the rest of what large tables need:

- An online job that fills the index entries when a field becomes indexed on a type that already has many records. Publishing such a change goes live only when the job has finished.
- A guard: a filter or sort on a field without an index is time-limited at 25,000 records of one type and refused at 50,000, with a message naming the field to index. Record counts per type are updated in the background.
- Counts capped at "10,000+" in lists.
- The other indexes that start with the tenant: by status, owner and creation date.
- The `records` table, and the index table with it, split into 32 parts by tenant. The target design had this from day one; the MVP does not.
- Long-text fields kept in a separate column, so each record stays small.
- Only if measurements show the shared index table is too slow for the busiest record types: real indexed columns ("slots") as in `docs/plan/decisions/007-storage-of-custom-record-types-and-fields.md`.

Why together: the guard tells users to mark a field indexed, which only helps on a large type once the fill job exists. Splitting the table belongs in the same pass because it touches the same tables and indexes. The trade-off the owner is asked to accept is open question D2.

### S2. Background job system

Built together:
- A program that runs all the time and works through jobs. Vercel functions cannot do this, so it needs a container host or a managed queue (see "Where the MVP's stack runs out").
- A job queue inside PostgreSQL.
- A dispatcher that sees only identifiers and turns outbox rows into jobs.
- Handlers that each work inside one tenant.
- Separate queues by kind (interactive, bulk, PDF), limits per tenant, retries, failed jobs set aside after the last retry, and handlers that are safe to run twice.
- A failed-jobs screen in the staff app.
- Rebuilding the queue from the outbox after a restore or a tenant move.
- Time limits on transactions (5 s for requests, 30 s for background work) and an alert on long ones.

This group unlocks S1 (fill jobs), S5, S6, S7, S8, S9 and S10, and the feature groups F2 to F8, F15 and F16.

### S3. Change feed in place of list polling

Built together:
- A `change_log` row written in the same transaction as each change (identifiers only), and a "what changed since…" endpoint with a cursor that never skips a change.
- "Nothing changed" answered from memory, so it costs no database query.
- In the browser: one poller shared by all tabs, polling every 15 s while active, 60 s while idle, never while hidden. It re-reads only what is on screen and has changed. A mass change shows as "many changes" instead of thousands of re-reads.
- A short server memory (60 s) for totals and dashboard figures, shared by users with the same rights.

Why it is scale: today every visible list and figure on every open screen asks the database again every 30 seconds. At 5,000 tenants that is thousands of queries a second, most of them answering "nothing new". This group cuts that load the most. Changes then appear within about 15 seconds (open question D3).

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
- Automatic deletion of accounts that were closed, after the retention period (open question B4). Non-payment never deletes data by itself (`docs/REQUIREMENTS.md` section 9).

### S6. Several databases and dedicated databases

Built together:
- A registry of databases that points to stored secrets. Today each database is a separate environment variable, which does not work for hundreds of dedicated databases.
- Connections to each database managed by the running app.
- A rule that places new tenants in a database.
- Migrations run on every database, recording each one's version, with the release held back until all are done.
- A tool that moves a tenant while it keeps working: copy, catch up, a few seconds of read-only, a check by counts and checksums, then the switch. The old database answers "moved".
- Creating dedicated databases through the database host's API, letting an idle dedicated database sleep, and restoring one tenant side by side.

Why together: a second shared database and a dedicated database are the same mechanism, and the move tool needs the registry and the migration runner. The MVP already prepared the seam: `getTenantDb`, `tenants.database_id`, and tests that pass with data split across three databases. Check the database host's project limit first (open question E3).

### S7. Second region, and recovery when a whole region is lost

Both parts need the same ability: running the platform somewhere other than Frankfurt.

**Recovery part, before the first enterprise contract.** Ordinary failures are covered, within the reliability targets of `docs/REQUIREMENTS.md` section 8, by the database host's restore to a point in time (`docs/RUNBOOK.md`). Losing the whole Frankfurt region is open question D4; its default is "back within a day", rehearsed before the first enterprise contract. Built together:
- Copies of every database and of stored files kept outside Frankfurt, independent of the database host.
- A written procedure that brings the whole platform back in another EU region from those copies within a day, rehearsed and timed.
- Later, on demand: a standby copy running in a second region, offered as a priced enterprise option (D4).

**Second-region part, with the first customer who requires North American hosting.** Built together:
- Routing each request to the tenant's region.
- A copy of each tenant's entitlements and billing state kept in its own database, so a region does not read the EU platform database on every request.
- Signed messages from the control plane to the regions (suspension, entitlements, removed members), delivered within 60 seconds and checked hourly.
- Sessions checked inside the region. Today they live in the EU platform database.
- Usage sent back to the platform.
- File storage, email and AI calls per region.
- The region chosen at signup; export and deletion that know about regions.

Canadian hosting is not planned (open question B2).

### S8. Fleet management

Built together:
- Template upgrades run as background jobs in waves, pausing automatically when tenants fail.
- A preview report across many tenants.
- One change applied across several templates.
- A staff tenant list with paging and search built for 5,000+ tenants.
- Per-tenant health and usage dashboards, alerts written in plain language, and a public status page.
- Uptime measured against the 99.9 % target and published (open question B3: no contractual figure at launch).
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

### Platform features (F1 to F18)

| ID | Group | Needs first | Code | Tests |
| --- | --- | --- | ---: | ---: |
| F1 | Record engine, part 2: history, relations, unique fields, repeat-safe saves | — | 3–4k | 2.5–3.5k |
| F2 | Files and attachments | S2 | 1.5–2.5k | 1–1.5k |
| F3 | Notifications and collaboration | S2 | 3–4k | 2–2.5k |
| F4 | Formulas and computed fields | S2, and S1's "publish waits for a job" | 4–6k | 3–4k |
| F5 | Workflows, automations and approvals | S2, F3, F4 | 7–10k | 5–6k |
| F6 | Public API and webhooks (higher plans only) | S2, S4 | 2–3k | 1.5–2k |
| F7 | Reports, print templates and PDF | S2 | 4–6k | 2.5–3.5k |
| F8 | Data sources and integrations | S2 | 3–4.5k | 2–3k |
| F9 | Configuration engine and builder, part 2, with one app per role | — | 4.5–7k | 3.5–5.5k |
| F10 | Permissions, part 2, with any number of roles and staff roles as data | — | 3–4.5k | 3.5–5k |
| F11 | Sign-in methods and tenant sign-in policies | — | 2–3k | 1.5–2k |
| F12 | Enterprise and compliance pack | F1, F11 | 4–5.5k | 3–4k |
| F13 | AI, part 2 | F1; F5 for the workflow actions | 3–4.5k | 2–3k |
| F14 | Languages and a translation editor | — | 1.5–2.5k | 0.8–1.2k |
| F15 | Email from the tenant's own domain | S2 | 2–3k | 1.5–2k |
| F16 | Billing, part 2: plans, trials, non-payment stages | S2 | 2.5–3.5k | 2–2.5k |
| F17 | Device cache for an instant start (step 1 towards offline use) | S3 | 1.5–2.5k | 1–1.5k |
| F18 | Staff scripts, the staff-only workspace and a console layout per staff role | F5, F6, F8, F11, F12 | 4–7k | 2.5–4k |
| | **Total** | | **55.5–83k (≈69k)** | **41–57k (≈49k)** |

**F1. Record engine, part 2**
- Record history, shown through the reader's field rules, with a history panel.
- A relations table: lists like "contacts of this company", many-to-many links, and what happens on delete.
- Fields marked "must be unique".
- Saves that are safe to repeat, so a save sent twice does not count twice.
- Simple automatic numbering.
- Two people saving the same record at once: their changes merged field by field where they do not touch the same field (`docs/plan/decisions/007-storage-of-custom-record-types-and-fields.md`, `013`). Today the second save is refused and the user reloads (R23).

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
- Steps: condition, create or update a record, email, notify, approval, wait, call a webhook. Calls to outside systems go through allow-listed connectors (open question C6).
- An approvals inbox with escalation, run history for tenant admins, and limits per plan.
- A choice of whose rights a workflow runs with, and a visual editor.

**F6. Public API and webhooks**
- **On higher plans only** (`docs/REQUIREMENTS.md` section 9): a feature key that is off by default and switched on by plan (open question C1) or by a staff override. The platform's own apps use the same API and are not limited by plan.
- API keys for tenants, each tied to a role.
- API calls metered per tenant, on top of the MVP's daily usage counters (R47).
- Published API documentation generated from the existing typed contract, and a versioning policy.
- Outgoing webhooks: signed, retried, with a delivery log and a screen to manage them.

**F7. Reports, print templates and PDF**
- Report pages with parameters (period, entity, branch): tables, pivot tables, charts, and figures compared across periods.
- Spreadsheet export, recorded in the audit log.
- A print template editor, and a PDF rendering service. The MVP's PDF of one record is made in the browser and is limited to simple layouts.
- Long reports run as jobs.
- Email templates as configuration.

**F8. Data sources and integrations**
- A visual query builder, with saved views used as data sources by any block.
- Connectors to outside systems over HTTP, with secrets encrypted per tenant.
- Scheduled imports, and a registry of integrations.

**F9. Configuration engine and builder, part 2, with one app per role**
- Merging tenant changes *inside* a page, property by property. The MVP merges whole objects.
- Upgrades reviewed item by item, comparing three versions (old template, new template, the tenant's changes).
- **One app per role** (`docs/REQUIREMENTS.md` section 4.1). What is built: roles are data per tenant (SPEC R9); navigation items and pages can be limited to roles (R12; `docs/contracts/configuration.md` §2.4, §2.5, §5.6, §5.7); a user with several roles sees what any of them may see. So each role can already have its own navigation and its own pages. What is missing:
  - **A home page per role.** Today the start address of a workspace shows the same welcome heading to everyone (`Welcome` in `apps/client/src/views/shell.tsx`). With several roles, the tenant sets an order that decides whose home page wins. A user still sees the combination of their roles (`docs/REQUIREMENTS.md` section 4.1); the order only decides what one role alone can have, such as the home page. A user's own display preferences stay preferences, not a configuration layer (`docs/plan/decisions/009-configuration-engine-versions-layers-rollout.md`).
  - **Blocks shown or hidden per role inside a page**, so a role's own block layout does not need its own copy of the page. Today a block's display condition can use the user's id but not the user's roles (`docs/contracts/records.md` §4.2).
  - **No fixed limits.** Today a tenant's configuration holds at most 2,000 objects (`CONFIG_OBJECTS_MAX`; every record type, field, navigation item, page and role is one object, so this also caps the number of roles), a page or navigation item can be given to at most 20 roles (`ROLE_LIST_MAX`), a page holds at most 500 blocks (`PAGE_NODES_MAX`) and navigation nests at most 4 levels (`NAV_DEPTH_MAX`), all fixed in `packages/config/src/contract.ts`. They become fair-use limits with a default per plan that staff raise per tenant (the plan limits and overrides of R18).
  - **A configuration that keeps growing stays fast**: the resolved configuration kept per tenant, version and set of roles; versions stored per object or as changes, not as a full copy of the whole document each time.
  - **Builder screens made for many roles**: search in the role pickers, preview of the app as a chosen role, and copying one role's app to a new role.
  - These change frozen clauses of `docs/contracts/configuration.md` (§1.1, §2.4, §2.5, §2.6, §4.1, §4.2, §6.7, and §2.8 if the home page is stored on the role). The owner's consent is recorded before the step; `docs/REQUIREMENTS.md` section 4.1 is the decision behind it.
- Separate builder permissions: edit, publish, edit roles.
- A theme editor, and pages that open as modal windows (the MVP has drawers only).

Why together: all of these change how the configuration is stored, merged and resolved for one user, and the builder that edits it.

**F10. Permissions, part 2, with any number of roles and staff roles as data**
- A tree of branches and departments, with a "my branch and below" rule, and groups of users.
- Rules that follow links ("accounts I own, then their contacts").
- Labels on sensitive fields (personal, financial, secret) that hide new fields automatically and keep them off the device.
- Finer-grained rights.
- A "why can this user see this?" tool.
- A rule that nobody can grant more than they hold. The MVP has no such check yet.
- **Any number of roles per user** (`docs/REQUIREMENTS.md` section 4.1). Today a user holds at most 20 roles in one tenant (`USER_ROLES_MAX` in `packages/permissions/src/contract.ts`, frozen in `docs/contracts/permissions.md` §7.3). It becomes a fair-use limit like those of F9.
- **Staff roles as data, as many as wanted** (`docs/REQUIREMENTS.md` sections 4.1 and 6). Today there are two staff roles, `owner` and `support` (SPEC R21). They are written to the `staff.roles` table, but the staff API's gate reads their permissions from code (`STAFF_ROLES` in `packages/api-contract-admin/src/roles.ts`, through `seededRolePermissions` in `packages/server-admin/src/gate.ts`). Needed: the gate reads `staff.roles`, and an editor lets the owner create and change staff roles. The console already shows its screens and buttons by permission, so a new staff role sees only what it may use. Each staff role's own layout of the console comes with the staff-only workspace (F18; open question D8).
- A packaged command that creates the first staff owner on a hosted database (checklist item 7.1 is a one-off until then).

Why together: most of these change one rule compiler and the 737-case permission test matrix. The staff-role part applies the same "roles are data" rule on the staff side.

**F11. Sign-in methods and policies**
- Every sign-in method the owner wants for every user (`docs/REQUIREMENTS.md` section 9): passkeys, an authenticator-app second factor, email and password (with a reset by email), and sign-in with Google or Microsoft. The emailed six-digit code stays. Today it is the only method for tenant users (R2).
- Users can choose to stay signed in, within the tenant's policy.
- Tenant policies: session length and required methods.
- A list of signed-in devices that can be ended.
- Most of this is plugins of the sign-in library already in use (Better Auth). Confirm its quality first (open question E1). The sign-in page on a tenant's address keeps the tenant's logo and colours, as built (R5), with a small platform name so users can tell a real sign-in page from a fake one (open question C7).

**F12. Enterprise and compliance pack**
- Company single sign-on (SAML and OIDC) and automatic user provisioning (SCIM), **on higher plans only** (open question C1). Through Better Auth if open question E1 confirms it is good enough; otherwise a hosted sign-in vendor (WorkOS) behind the existing sign-in adapter, for these two only.
- Staff access through time-limited grants with a reason, with optional prior approval by the tenant (open question B5). With them, the staff database role (`erp_admin`) loses its direct reach to tenant tables, which it has today (`docs/ARCHITECTURE.md` section 3), so the staff side can no longer read business data without a grant (`docs/plan/decisions/011-admin-boundary-control-plane-workspace-builder.md`, `012`). Tenant export, deletion and template upgrades, which today run through that reach, then need a narrow path of their own. S7 later adds the split between the control plane and the regions.
- Audit log export, and a tamper-evident chain on the audit log.
- Network allow-lists.
- GDPR: erasing one person (their history made unreadable by destroying its key) and exporting one person's data.
- Retention settings per tenant (open question B4).

**F13. AI, part 2**
- Actions with confirmation (create or update records, run workflows), through the normal save path.
- AI help for builders: pages, fields and workflows from a description.
- AI usage metering and plan limits (which model for which plan: open question C2).
- An evaluation set, including permission tests and tests against instructions planted in data.
- Conversation storage and retention, and a model route that keeps EU data in the EU (open question B1).

**F14. Languages and a translation editor**
- Not needed at launch: the platform launches in English only (`docs/REQUIREMENTS.md` section 7). Trigger: the first customer who needs another language. Right-to-left layout and a mirrored test language already exist (R26).
- An editor for built-in text and configured labels, and adding a language from the admin app.
- A language per user, and locale formats everywhere.
- The Arabic catalogue itself is translation work (about 1,100 lines of data), not code. Claude drafts and checks it; whether a native reader also checks it is the owner's choice.

**F15. Email from the tenant's own domain**
- Domain setup (DKIM, SPF, DMARC) with automatic checks, and the platform sender as fallback.
- A message log with delivery status, and bounce and complaint suppression per tenant.
- Thousands of sending domains, each tenant's reputation kept apart. Resend's domain count is already checked (`docs/plan/STACK.md`); reputation isolation per domain is still open (open question E2).

**F16. Billing, part 2**
- Several plans matching the three tiers (open question C1).
- **Free trials, offered only when staff choose** (`docs/REQUIREMENTS.md` section 9): for a campaign, a plan or one prospect. Staff set how long a trial lasts and whether a card is needed to start it. Today there is no trial: signup takes a card and starts the paid plan at once (R1), and that stays the normal path.
- **Non-payment stages as settings**: staff change the stages and their timings, choose which features stay on in the read-only stage, and apply different rules to different tenants. The read-only stage itself is built before the first paying customer (see above).
- Changing plans and seats in self-service, with proration.
- The owner's own reminder emails to the person responsible for payment (today Stripe's own emails are used, SPEC section 7).
- The full billing state from trial to closed.
- Limits by usage.
- Cancelling the Stripe subscription when a tenant is deleted (by hand until then, checklist item 12.8).

**F17. Device cache for an instant start**
- An encrypted copy of data on the device, unlocked by a key from the server.
- Configuration cached by release number, so a returning user's screens appear at once.
- Rules for wiping the copy.
- Wider prefetching.
- This is the first half of offline use (V1).

**F18. Staff scripts, the staff-only workspace and a console layout per staff role**
- A sandbox in a separate trust zone, with a gate for outgoing calls that adds secrets without showing them.
- Script versions, a second approval to publish, limits and an audit trail.
- Scripts used as workflow steps and data sources.
- The small third app for the owner's own staff-only modules (block types), which never ship in the client app (`docs/REQUIREMENTS.md` sections 1 and 2), configurable per staff role like any other app.
- **Each staff role's own layout of the admin console** (`docs/REQUIREMENTS.md` section 4.1; open question D8): the console's screens (tenants, billing, rollouts, operations) built from staff block types, so each staff role gets its own navigation, pages and home page through the same builder, draft, publish and rollback as any other app. The staff API keeps checking each staff permission, whatever the layout. Until then the console's screens are hand-built and show each staff role only what it may use (F10).
- Trigger: the first tier-3 customer whose need cannot be met by formulas, workflows and connectors. Whether scripts may run for tenants with strict data-location rules is open question B6.

Why together: the third app and the console layout per staff role both need staff-side configuration and staff block types.

### Financial foundations (L1, L2)

| ID | Group | Needs first | Code | Tests |
| --- | --- | --- | ---: | ---: |
| L1 | ERP core, part A: legal entities, currencies and exchange rates, numbering schemes | F1 | 2–3k | 1.5–2k |
| L2 | ERP core, part B: documents with financial-grade guarantees | F1, F7, L1 | 5–7k | 4–5k |
| | **Total** | | **7–10k (≈8.5k)** | **5.5–7k (≈6k)** |

**L1.**
- Legal entities inside a tenant.
- Currencies with exchange rates: European Central Bank rates plus manual entry, and conversion in money fields and totals.
- Numbering schemes per entity and year.

**L2.**
- Typed document tables with room for custom fields.
- The draft → posted → reversed lifecycle, enforced by the database itself.
- Gap-free numbering, fiscal periods and period locking.
- Stored, unchangeable PDFs of posted documents.
- A tax interface with EU VAT rules and VAT-number checks. Which countries come first is open question C4 (default: Sweden and the EU's common e-invoicing format).

Why together: these are all parts of one guarantee, "a posted document never changes", and none is useful alone. They are safest built just before their first real user, the invoicing module.

### Business modules (M1 to M5)

Each module is a package of record types, pages, blocks, workflows, print templates and, where the law or volume demands it, typed tables. **These are the least certain estimates**, because their scope depends on how deep each module goes and on the countries served.

| ID | Module | Needs first | Code | Tests |
| --- | --- | --- | ---: | ---: |
| M1 | CRM depth: calendar and timeline blocks, quotes, email logging | F3, F7 | 2–4k | 1.5–2.5k |
| M2 | Invoicing, with an e-invoicing provider and a sales-tax service for North America | L2, F5, F15 | 6–9k | 4–6k |
| M3 | Inventory and warehouses | L2, F5 | 7–10k | 5–7k |
| M4 | Purchasing | M3, F5 | 4–6k | 3–4k |
| M5 | Accounting and general ledger | L2 | 9–14k | 7–10k |
| — | Country pack: tax rules and e-invoice format for one country (not in the total) | L2 | 1–3k each | 1–2k each |
| | **Total (M1 to M5)** | | **28–43k (≈35.5k)** | **20.5–29.5k (≈25k)** |

### Version 2 (V1, V2)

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
| MVP today (product code, tooling and the build robot's script) | ≈47,660 | ≈36,070 |
| Before the first paying customer | ≈2,600 | ≈2,000 |
| Scale groups S1 to S10 | ≈26,500 | ≈19,000 |
| Platform features F1 to F18 | ≈69,000 | ≈49,000 |
| Financial foundations L1, L2 | ≈8,500 | ≈6,000 |
| Business modules M1 to M5 | ≈35,500 | ≈25,000 |
| Version 2 (V1, V2) | ≈11,500 | ≈8,500 |
| **Left to build** | **≈153,500 (122k to 185k)** | **≈109,500** |
| **Final platform** | **≈201,000** | **≈145,500** |

What changed against the gap analysis of 7 December: its "finishing the MVP" list (≈1,250) became "Before the first paying customer" (≈2,600), because S099, S110 and S100 have run, the K3 index table moved there from S1 (S1 −500), the read-only non-payment stage was added (+550), Stripe Tax moved there from F16 (+150) and custom-domain safety was added (+375; its CNAME target is a setting that already exists). The owner's answers also added recovery from a lost region to S7 (+1,000), one app per role and no fixed limits to F9 (+2,000), any number of roles and staff roles as data to F10 (+750), password sign-in to F11 (+500), and trials and non-payment settings to F16 (+500). Each staff role's own layout of the admin console moved from "What waits for v2" into F18 (+1,500), because `docs/REQUIREMENTS.md` section 4.1 ties it to the staff-only workspace (open question D8).

---

## What unlocks what

```
S2 job system ──┬─> S1 large tables ──┬─> S9 totals, reporting copy
                │                     └─> S10 move huge types to own table
                ├─> S5 data lifecycle
                ├─> S6 several databases ──> S7 second region (North America)
                ├─> S7 recovery from a lost region
                ├─> S8 fleet management
                ├─> F2 files   F3 notifications ──┐
                ├─> F4 formulas ──────────────────┴─> F5 workflows ──> F18 staff scripts
                ├─> F6 API, webhooks   F7 reports, PDF   F8 data sources
                └─> F15 tenant email   F16 billing 2

S3 change feed ──> F17 device cache ──> V1 offline
F1 record engine 2 ──> L1 ──> L2 financial documents ──> M2 invoicing, M3 inventory ──> M4 purchasing; M5 accounting
F1 + F11 sign-in ──> F12 enterprise and compliance
F10 permissions 2 + F11 ──> V2 portals
No prerequisites: S1, S2, S3, S4, F1, F9, F10, F11, F14
```

---

## Cheap now, expensive later

1. **Splitting the `records` table into parts (S1).** Today it is a copy-and-swap of small tables that takes seconds. With hundreds of millions of records it becomes a rehearsed operation of several hours. The shared index table added before launch grows with it and is split in the same pass.
2. **Record history and the relations table (F1).** Changes made before history exists are never recorded, and every existing reference must be copied into the relations table. That copy grows with the data.
3. **Merging tenant changes inside a page (F9).** Once tier-2 tenants have customized pages under the MVP's whole-object rule, switching to property-level merging means converting every existing tenant change. Do it before selling self-customization widely. The same holds for per-role apps: until blocks can be shown per role, tenants copy whole pages for each role, and those copies are harder to merge later.
4. **Separating the control plane from the regions (part of S7).** The tenant API reads sessions and billing state from the platform database. Each new feature that adds such a read makes the separation larger.

---

## Buy, don't build

The platform keeps the stack the MVP was built on and changes only what that stack cannot do (`docs/plan/STACK.md`).

| Bought or used | From | Why |
| --- | --- | --- |
| Hosting of the two apps and their APIs | Vercel (functions in Frankfurt) | No machines to look after |
| The database | Neon PostgreSQL (Frankfurt) | Managed PostgreSQL with branches for restores and copies |
| Sign-in methods: email codes, second factor, passkeys, Google and Microsoft | Better Auth, a library that runs inside the platform | A subtle mistake here exposes everything; a maintained library is safer than own code |
| Company single sign-on and user provisioning, only if Better Auth is not good enough (open question E1) | WorkOS, behind the existing sign-in adapter | Enterprise buyers test these hard |
| Card payments, subscriptions, tax calculation on the owner's own sales | Stripe, with Stripe Tax | Regulated and heavily specialised |
| Email delivery | Resend; Amazon SES behind the same adapter if Resend cannot keep each tenant domain's reputation apart (open question E2) | Deliverability |
| Error reports | Sentry (EU region) | — |
| AI models | Anthropic (model per plan: open question C2) | — |
| Added with their group: a small container host or managed queue for the job worker (S2), object storage with virus scanning (F2), a PDF rendering container (F7), a script sandbox such as Cloudflare Workers for Platforms (F18), a status page service (S8) | The planned choice for each is in `docs/plan/STACK.md`, confirmed when its group starts | Each does something Vercel functions cannot |
| US and Canadian sales-tax rates and rules (M2) | A tax service connected by each tenant | Thousands of changing jurisdictions |
| E-invoice network access (M2) | One e-invoicing provider | Certification and country formats |
| Compliance tooling and the certification audit, when the owner pursues certification | A compliance-automation tool and an external auditor | An audit must be done by an outside party |

**Built in-house, because it is the product:** the configuration engine, record engine, permission engine, block system and builder, formula language, workflow interpreter.

**Not bought:** a human security review or a penetration test. Claude does all review (`docs/REQUIREMENTS.md` sections 1 and 12).

## Where the MVP's stack runs out

| Group | Limit met | What is added |
| --- | --- | --- |
| Launch | A once-per-minute cron runs only on Vercel Pro (`docs/plan/STACK.md`) | Vercel Pro (checklist item 2.1) |
| S2 | Vercel functions do not run all the time | A small container host for the worker (the planned choice is in `docs/plan/STACK.md`), or a managed queue service |
| S3 | Answering "nothing changed" from memory needs a process that stays up, or a shared memory store | The same container host, or a small Redis |
| S6 | Neon's number of projects per account, once dedicated databases approach 1,000 (open question E3) | Further dedicated databases at another PostgreSQL host |
| S7 | Everything runs in Frankfurt: losing the region takes the apps and the database down together | Copies kept outside Frankfurt and a rehearsed redeploy in another region (open question D4) |
| S7 | Vercel fixes each function to set regions per project; it cannot choose a region per request | A second deployment in North America, with routing in front of it (Vercel middleware or Cloudflare) |
| F2 | The MVP keeps logos in the database; files need object storage | An object storage service behind the `storeFile` adapter |
| F7 | Rich reports need a headless browser to make PDFs | A PDF rendering container |
| F11, F12 | Better Auth may not reach enterprise quality for SAML, OIDC and SCIM (open question E1) | WorkOS behind the sign-in adapter, for these only |
| F15 | Thousands of sending domains, each tenant's reputation kept apart | Resend's domain count is already checked (`docs/plan/STACK.md`); if reputation isolation per domain falls short, Amazon SES behind the existing `sendEmail` adapter (open question E2) |
| F18 | Staff scripts must run outside the platform's trust zone | A sandbox service such as Cloudflare Workers for Platforms |
| When a customer requires EU-only traffic (B1) | Whether Vercel can keep traffic inside the EU is still open (open question E4). Custom domains are not the limit: a project takes up to 100,000 (`docs/plan/STACK.md`) | A front door (for example Cloudflare) in front of the hosting provider |

---

## The organisational track (runs beside the groups)

Work that needs no code but is on the path to paying and to large customers. Claude does it wherever it can; the owner does what needs the owner's name, money or signature.

| When | What | Who |
| --- | --- | --- |
| Before launch | Two-factor sign-in on every company account (checklist section 2); a password manager; a written break-glass procedure: how to get back into each account if a device is lost | Owner; Claude drafts the procedure |
| Before the first paying customer | Terms of service, privacy notice, data-processing agreement and the subprocessor list (Vercel, Neon, Stripe, Resend, Sentry, and Anthropic once the AI chat is switched on) | Claude drafts; the owner publishes (checklist items 12.3 to 12.5). Item 12.6 is a licence review by Claude; a lawyer's look at the legal texts and licences is optional, the owner's choice |
| Before the first paying customer | An incident response plan (checklist item 12.10): who is told, by when, and how (GDPR asks for a notice within 72 hours of a breach); the technical steps are in `docs/RUNBOOK.md` | Claude |
| Before the first paying customer | Accessibility: the automated scans pass (checklist item 1.4); a walk-through with a screen reader (item 9.5), which needs a person | Claude; the owner for the walk-through |
| Before the first paying customer | Cyber insurance considered (checklist item 12.11) | Owner |
| From the first sale | VAT registration and tax filings: Stripe Tax calculates the tax, filing stays with the company (checklist item 12.2) | Owner with an accountant |
| On every change, from now on | An independent Claude review of every change to tenant isolation, sign-in and permissions before it ships; the threat model (`docs/THREAT_MODEL.md`) kept up to date | Claude (`docs/REQUIREMENTS.md` section 12) |
| With the first enterprise prospects | Core security policies (access, change, backups, incidents, vendors); a review of each vendor's security terms; an accessibility conformance report from the scans and the walk-through; the region-loss rehearsal (S7) | Claude |
| When the owner pursues certification | SOC 2 Type II first, then ISO 27001 if buyers ask, with a compliance-automation tool. Before an audit period starts, ask the auditor whether the automated checks on every change, the independent Claude review of changes to isolation, sign-in and permissions, and the owner's approval of what ships satisfy the separation of duties auditors expect | Owner with an external auditor. With the accountant, the only outside people this plan needs |

---

## What waits for v2 (or later)

| Item | Why it waits | What exists already, or comes first |
| --- | --- | --- |
| Offline and weak-connection use (V1) | A substantial project of its own; needs field experience first | Blocks read data only through hooks (R41), so a sync engine can sit behind them; ids are made in the browser (R32); a second save of a changed record is refused, never silently applied (R23). First: S3, F1 (repeat-safe saves), F17 |
| Portals for tenants' customers and suppliers; public links (V2) | A second audience and security surface | Tenant from the hostname (R31); roles and rules as data (R9). First: F10, F11, S4 |
| Changes appearing within a second (held-open connection) | Polling is acceptable to the owner (`docs/REQUIREMENTS.md` section 8; open question D3) | The change feed of S3 is the same; only the transport changes |
| Sharing a single record with a named person; deny rules | Complicates "why can they see this?" | Role rules with conditions (R9) |
| Fully white-labelled sign-in (no platform name where people type credentials) | A choice for safety (open question C7) | The login page on a tenant's subdomain already shows the tenant's logo and colours (R5) |
| Marketing email; reading incoming email | Consent and deliverability work | The outbox and the `sendEmail` adapter (R44) |
| A separate analytics database; a dedicated search engine | Not needed until a measured trigger | Search runs in PostgreSQL (R63); both would be fed from the outbox |
| A test copy ("sandbox") of a tenant's app | Useful for tier 3, not essential | Draft, preview and rollback (R15); tenant export (R20) |
| A continuously running standby region | Roughly doubles the cost of the databases it covers | A priced enterprise option (open question D4); copies outside the region and a rehearsed procedure come first (S7) |
| Tenant-written scripts or block types | Would need a browser-side sandbox and a review process | Deliberately not planned: tenants do not write scripts (`docs/REQUIREMENTS.md` section 4) |
| Native mobile apps | Excluded by the requirements (`docs/REQUIREMENTS.md` section 2) | The installable web app (R25) |

---

## A suggested order

1. **Before the first paying customer**: answer open questions D6, C1, D5, C7, D3 and D9 before launch, and B1, B4 and B5 before the first paying customer (checklist section 0). Then checklist section 1 (items 1.1 to 1.10) and the timed restore (item 12.9), with the rest of `docs/HUMAN_TODO.md`.
2. **S2 and S1** while there is almost no data.
3. **F1 and F9** (cheap now, expensive later; F9 also gives every role its own home page), and **F11** (the sign-in methods every user should have).
4. **S3 and S4** before about 100 active tenants.
5. **F4 and F3**, then **F5, F6, F7 and F16**: what tier-2 and tier-3 buyers ask for first, and the plans, trials and non-payment settings.
6. **S5 and S8** as you pass a few hundred tenants.
7. **F10, F12 and the recovery part of S7** with the first enterprise prospects. **S6 and the second-region part of S7** when their triggers arrive.
8. **L1, L2**, then the modules.
9. **V1 and V2**.

The other feature groups come when customers ask for them: F2, F8, F13, F15, F17; F14 with the first customer who needs a language other than English; F18 with the first tier-3 need that formulas, workflows and connectors cannot meet.

---

## Rules for staying on course

1. A group starts only when the groups in its "Needs first" column are built. It is finished only when its proof passes: `pnpm verify` green, its own tests, the KPI readings it touches (K1 isolation and K2 permissions after any change to them), and something the owner can see working.
2. Every change to tenant isolation, sign-in or permissions has an independent Claude review before it ships (`docs/REQUIREMENTS.md` section 12).
3. A change to a frozen contract needs the owner's consent (`CLAUDE.md`). So do a new vendor and a migration that removes data.
4. New ideas go to a backlog and are sorted into one of the six extension points (`docs/plan/decisions/010-block-system-and-extension-points.md`) or "needs core work" before being scheduled.
5. After each group: update the cost figures from real bills (`docs/plan/COSTS.md`), re-estimate the groups that are left, and review `docs/plan/RISKS.md` and `docs/OPEN_QUESTIONS.md`.
6. When this file disagrees with `docs/REQUIREMENTS.md` or `docs/OPEN_QUESTIONS.md`, they win and this file is fixed (`docs/README.md`).
