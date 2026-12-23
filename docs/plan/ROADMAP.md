# Roadmap: from the finished MVP to the final platform

Prepared 7 December 2026. This file replaces two earlier documents: the first roadmap of 5 December 2026 (phases 0 to 9, written before anything was built) and the gap analysis of 7 December 2026 (`MVP_TO_FINAL.md`, now removed). The old phases no longer exist; the work is now cut into groups with IDs (S1 to S10, F1 to F18, L1, L2, M1 to M5, V1, V2), and other documents refer to those IDs.

**Later parts are not in this file.** Part 37 (modules), part 40 (switching in) and part 41 (advertising) are in `docs/plan/BUILD_ORDER.md` and `docs/design/`. Sizes and states below are those of 7 December 2026; `node autobuild/coord.mjs progress` says what is left now.

It starts from two things:

- **The finished MVP**: what is built and measured (`docs/SPEC.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`). Every build step ran, including the seven extras (S093 to S099) and the final acceptance (S110, S100). Nothing is deployed yet.
- **The target design** in `docs/plan/` (`ARCHITECTURE.md`, `DATA_MODEL.md`, `STACK.md` and the decision records in `docs/plan/decisions/`), checked against what the owner wants (`docs/REQUIREMENTS.md`, which wins when this file disagrees with it) and what is still open (`docs/OPEN_QUESTIONS.md`).

## Summary in plain language

- **The MVP is finished.** It is about 83,700 lines: 39,400 lines of product code (what runs for customers and staff), 7,100 lines of tooling (checks, drills, measurements), 1,100 lines of the build robot's own script and 36,100 lines of automated tests. A *line* here means a line of code that is not blank and not a comment.
- **Before the first paying customer** there is a short list of work (about 3,750 lines of code): `docs/HUMAN_TODO.md` section 1, items 1.1 to 1.13. Items 1.1 to 1.7 are the fixes the owner decided on 7 December 2026; items 1.8 to 1.13 follow from the requirements: a read-only stage when a customer has not paid, Stripe Tax on the owner's own sales, the safety rules for custom domains, customer workspaces on their own domain, a nightly copy of every database at a second provider in another EU region, and an email to a tenant's admins whenever staff sign in to their workspace. Items 12.9 and 12.12 add one timed restore and outside uptime monitoring with a status page.
- **What is left in total is about 156,000 lines of code, plus about 112,000 lines of tests.** The finished platform would be roughly four times the size of the MVP. At the pace the MVP was built, that is about 350 build steps; expect it to go slower.
- The work splits into **10 scale groups** (about 27,800 lines of code) and **27 feature groups**: platform features (69,000), financial foundations (8,500), the first five business modules (35,500) and the two v2 items (11,500).
- **One group is the hub: S2, the background job system.** Most other groups need it, so build it first or very early.
- **Three items get more expensive every month they wait**: splitting the records table into parts (S1), record history and relation links (F1), and finer merging of tenant changes inside a page (F9). Details below, under "Cheap now, expensive later".
- **The owner's answers of 7 December 2026 added work**: every role gets its own app, with no fixed limit on roles (F9, F10); sign-in by password and with Google or Microsoft (F11); non-payment in stages and free trials that staff control (before launch, and F16); nightly copies of every database at a second provider from launch (item 1.12), and getting back online within 4 hours when a whole hosting region is lost once a standby copy in a second region exists, a later improvement (S7); uptime promised in contracts from launch, with service credits capped at one month's fee (item 12.12); tenant admins told of every staff sign-in from launch (item 1.13); a very large record type moved to its own table automatically (S10).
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
| Frozen contract | A rule of the built platform pinned by tests. Under the owner's standing consent (`docs/REQUIREMENTS.md` section 14, D11), Claude Code changes one whenever the work needs it, without asking and without pausing the build; each change is recorded in `docs/DECISIONS.md` (which clause, why, in which commit) and passes an independent Claude review before it ships (`CLAUDE.md`). |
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

**How sure the totals are:** adding up the low and the high end of every group gives 124,000 to 189,000 lines of code. Treat the real margin as wider, about ±30 %.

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

This is neither scale nor features. It closes what the build left open. The work is `docs/HUMAN_TODO.md` section 1 (items 1.1 to 1.13), done by Claude Code in that order. Items 1.1 to 1.7 come from the owner's decisions of 7 December 2026 (the `OWNER:` lines at the end of `docs/DECISIONS.md`):

| Checklist item | What | Code | Tests |
| --- | --- | ---: | ---: |
| 1.1 | Close security finding F-01: the client database role loses its direct access to the sign-in library's tables; the sign-in adapter uses narrow database functions instead. Requirement R30 then counts as met without exception. | 300–600 | 200–400 |
| 1.2 | Close security finding F-02: the client role may no longer call the branding function. | under 50 | under 50 |
| 1.3 | Fix the missed speed target K3: add the shared index table for filtered fields (tenant, type, field, value, record), so a filtered, sorted list of 2,000,000 records answers within 300 ms at p95 (it was 570 ms). Also make `pnpm kpi:k3` record a reading on every run (it did three times on 7 December 2026; `docs/plan/BUILD_ORDER.md`). | 600–1,000 | 500–800 |
| 1.4 | Fix the four accessibility scans that fail since the extras (R27, WCAG 2.2 AA). | 100–300 | under 100 |
| 1.5, 1.6 | Add the feature key `staff` (off, switched on for tenant number one only), and put the six tenant extras into the paid plan (`docs/DECISIONS.md`, `OWNER:` lines). `admin.core` is the staff API's key, which no tenant has; the staff screens for audit and usage (R58) sit under it and are always available to staff. | under 100 | under 100 |
| 1.7 | Nothing: findings F-06 and F-13 are accepted as they are. | — | — |
| 2 to 12 | Accounts, DNS, deployment, live checks, CI, legal texts, live payment test (the rest of `docs/HUMAN_TODO.md`) | settings only | — |
| | **Subtotal, items 1.1 to 1.7** | **≈1,000–2,050 (≈1,500)** | **≈700–1,450 (≈1,100)** |

**Eight more items.** Items 1.8 to 1.13 of the same section follow from the requirements, not from the `OWNER:` lines; items 12.9 and 12.12 check the reliability targets on the hosted platform. One more, in item 10.2, makes a release wait for its migration; the audit of 7 December 2026 added it, and it is not counted among the eight. Customers would meet them within their first month, or they are promised from launch, so they belong here. What each item does is in `docs/HUMAN_TODO.md`; this table gives only its size:

| Checklist item | What | Why now | Code | Tests |
| --- | --- | --- | ---: | ---: |
| 1.8 | **A read-only stage before the full lock when a customer has not paid** (`docs/REQUIREMENTS.md` section 9): read-only from day 14, shut except the payment page from day 30 (defaults). Which further features stay on in the read-only stage is a setting added in F16. | The first failed renewal can come one month after the first paying customer. Today's lock (complete after 14 days, SPEC R19) is stricter than the owner wants. | 400–700 | 400–600 |
| 1.9 | **Stripe Tax switched on for the owner's own sales** (`docs/REQUIREMENTS.md` section 1). | VAT is owed on the first invoice. | 100–200 | 100–200 |
| 1.10 | **Custom-domain safety** (`docs/plan/decisions/015-hostnames-custom-domains-tls.md`): the platform's own CNAME target, set through the existing `HOSTING_CNAME_TARGET` setting, and the design's three safety rules, which need code. | The CNAME target is in each tenant's DNS, so it is set before the first tenant connects a domain. A hostname a tenant no longer controls must stop serving its workspace. | 250–500 | 200–400 |
| 1.11 | **Customer workspaces on their own domain** (`docs/REQUIREMENTS.md` section 3, D6): tenant subdomains move to `vanyreapp.com` (`acme.vanyreapp.com`), with a setting of their own beside `APP_DOMAIN`; the platform's own addresses (`app.`, `admin.`) stay on `vanyretechnologies.com`; and the long list of reserved subdomains of decision 015 in place of the five names of R31. It changes frozen contract tests, under the owner's standing consent (D11): each change recorded and independently reviewed. | Every tenant's address, links and DNS records name this domain, so it is set before the first tenant uses one. | 150–350 | 200–400 |
| 1.12 | **Nightly copies of every database at a second provider** (`docs/REQUIREMENTS.md` section 8, D10; `docs/plan/decisions/025-operations-security-recovery-compliance.md` section 4): every night each database is exported from a fresh database branch, compressed and stored write-once outside the database host, in another EU region (planned choice: Amazon S3 in Stockholm with Object Lock, in an AWS account of its own, `docs/plan/STACK.md`); 30 daily and 3 monthly copies are kept, so deleted data leaves the last copy after about four months (B4); a monthly job restores the latest copy into a scratch database and checks it; a missed or failed night raises an alert; a written procedure brings the platform back at another host from the latest copy. | Until the standby copy in a second region exists (a later improvement, S7), these copies are how the platform comes back when the whole Frankfurt region, the database host or its account is lost: within about a day, with at most one day of data lost. They also cover a destructive mistake noticed after the host's 30 days of restore history. | 400–700 | 250–450 |
| 1.13 | **Tenant admins told of staff access** (`docs/REQUIREMENTS.md` section 9, B5): when a support sign-in starts, every admin of that tenant gets an email saying who signed in and when, and tenant admins can read the list of staff accesses to their tenant in the client app, built from what the platform's and the tenant's audit logs already record. It touches the staff support flow, the client app (a new screen and API procedure) and one email; as a change to sign-in and permissions it gets an independent Claude review. | The owner decided that tenants are always told; the first support sign-in can come in the first week. Time-limited grants with a reason, and prior approval on enterprise plans, follow with F12. | 250–500 | 250–450 |
| 12.9 | **One timed restore on the hosted database**, against the 4-hour and 5-minute targets. | The reliability targets (`docs/REQUIREMENTS.md` section 8) are only proven locally (`pnpm rehearse:restore`). | settings only | — |
| 12.12 | **Outside uptime monitoring, a public status page and phone alerts** (Better Stack; `docs/REQUIREMENTS.md` section 8, B3, B7). | Contracts promise 99.9 % from launch, with service credits capped at one month's fee (B7), so downtime is measured from outside from the first day. | settings only | — |
| 10.2 | **A release waits for its migration** (`docs/plan/BUILD_ORDER.md`, part 1): the deployment of a push to `main` waits for the `migrate` job. | Today Vercel deploys on the same push without waiting, so new code could run before the column it needs exists. | CI workflow only | — |
| | **Total before the first paying customer** (both tables) | | **≈2,550–5,000 (≈3,750)** | **≈2,100–3,950 (≈3,050)** |

**Decided by the owner** (`docs/REQUIREMENTS.md` section 14): tenant addresses on their own domain (D6, item 1.11); one paid plan at launch, priced per seat (C1); the domain names (D5); how far white-labelling goes (C7); colleagues' changes appear within about 30 seconds at launch (D3); the departures from the requirements listed in `docs/plan/RISKS.md` are accepted, and the North American region is built when the first customer who needs it signs (D9, S7); what "EU data" means (B1); retention after an account closes (B4); tenants are told of staff access (B5, item 1.13); a whole lost region is back within 4 hours once the standby copy in a second region exists, which is a later improvement (D4, D10; S7), and until then within about a day from the nightly copies (item 1.12); 99.9 % is promised in contracts with service credits, the credit for one month capped at that month's fee (B3, B7; items 12.3 and 12.12); Claude Code changes a frozen contract test whenever the work needs it, recorded and independently reviewed, and the build never pauses for it (D11). **Still open** (`docs/OPEN_QUESTIONS.md`): the price per seat (C10), which the owner types into Stripe at checklist item 5.3; where the standby copy lives (D10), decided when the owner switches the standby on. The hosting plan must be Vercel Pro for the every-minute cron (`docs/plan/STACK.md`; checklist item 2.1).

**Handled by hand until a group automates them:** creating the first staff owner on the hosted database (checklist item 7.1; a packaged command comes with F10) and cancelling the Stripe subscription of a deleted tenant (checklist item 12.8; automated in F16).

---

## Part A. Scale groups

| ID | Group | Trigger | Needs first | Code | Tests |
| --- | --- | --- | --- | ---: | ---: |
| S1 | Speed on large tables | Now. Splitting the table is cheapest while data is small. Must exist before any tenant has 25,000+ records of one type. | S2 recommended | 2–3k | 1.5–2.5k |
| S2 | Background job system (the hub) | Before the first features that send, import or recalculate in volume; soon after launch | — | 2–3k | 1.5–2k |
| S3 | Change feed in place of list polling | Before about 100 active tenants | — | 2–3k | 1.5–2.5k |
| S4 | Fair use: rate limits and per-tenant caps | Before about 100 tenants, or before the public API | — | 1–1.5k | 0.8–1.2k |
| S5 | Data lifecycle: retention, archiving, batched deletion | When append-only tables reach a few GB; before the first large tenant is deleted | S2, F2 | 1.5–2.5k | 1–1.5k |
| S6 | Several databases and dedicated databases | About 2,000 tenants or 1 TB in one database, or the first buyer who requires a dedicated database | S2, S3 | 3.5–5k | 3–4k |
| S7 | Second region (North America) and the split between the control plane and the regions; the standby copy in a second region with a rehearsed switch-over | North America: the first customer who requires North American hosting signs (`docs/REQUIREMENTS.md` section 14, D9). Standby: a later improvement, built last, for any PostgreSQL host, and switched on when the owner decides where it lives (D10) | S6 for North America; none for the standby | 3.4–6.3k | 2.7–4.3k |
| S8 | Fleet management: operating thousands of tenants | A few hundred tenants, or when upgrading tenants one by one becomes slow | S2 | 2.5–3.5k | 1.5–2k |
| S9 | Pre-computed totals and a read-only reporting copy | The first dashboard over a record type with 50,000+ records | S1, S2 | 2–3k | 1.5–2k |
| S10 | Moving a very large record type to its own table, detected and prepared automatically | Before any record type nears 1 million records in one tenant | S1, S2 | 2–3k | 1.5–2k |
| | **Total** | | | **21.9–33.8k (≈27.8k)** | **16.5–24k (≈20.3k)** |

### S1. Speed on large tables

The shared index table for filtered fields is added before launch (checklist item 1.3). It fixes the missed K3 target and makes the *indexed* flag of a field work. S1 builds the rest of what large tables need:

- An online job that fills the index entries when a field becomes indexed on a type that already has many records. Publishing such a change goes live only when the job has finished.
- A guard: a filter or sort on a field without an index is time-limited at 25,000 records of one type and refused at 50,000, with a message naming the field to index. Record counts per type are updated in the background.
- Counts capped at "10,000+" in lists.
- The other indexes that start with the tenant: by status, owner and creation date.
- The `records` table, and the index table with it, split into 32 parts by tenant. The target design had this from day one; the MVP does not.
- Long-text fields kept in a separate column, so each record stays small.
- Only if measurements show the shared index table is too slow for the busiest record types: real indexed columns ("slots") as in `docs/plan/decisions/007-storage-of-custom-record-types-and-fields.md`.

Why together: the guard tells users to mark a field indexed, which only helps on a large type once the fill job exists. Splitting the table belongs in the same pass because it touches the same tables and indexes. The owner accepted the trade-off: until a very large type has moved to its own table (S10), filters on it use indexed fields (`docs/REQUIREMENTS.md` section 14, D2).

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

Why it is scale: today every visible list and figure on every open screen asks the database again every 30 seconds. At 5,000 tenants that is thousands of queries a second, most of them answering "nothing new". This group cuts that load the most. Changes then appear within about 15 seconds, as the owner decided (`docs/REQUIREMENTS.md` section 14, D3).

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
- Automatic deletion of accounts that were closed, after the retention period the owner decided (`docs/REQUIREMENTS.md` section 14, B4). Non-payment never deletes data by itself (`docs/REQUIREMENTS.md` section 9).

The independent nightly backup copies are no longer part of this group: the owner wants them from launch, so they are checklist item 1.12. The batched deletion and the archiving above follow their schedule, so deleted data leaves the last copy after about four months (`docs/REQUIREMENTS.md` section 14, B4).

### S6. Several databases and dedicated databases

Built together:
- A registry of databases that points to stored secrets. Today each database is a separate environment variable, which does not work for hundreds of dedicated databases.
- Connections to each database managed by the running app.
- A rule that places new tenants in a database.
- Migrations run on every database, recording each one's version, with the release held back until all are done.
- A tool that moves a tenant while it keeps working: copy, catch up, a read-only window of minutes for the last catch-up, announced in advance (decision 006), a check by counts and checksums, then the switch. The old database answers "moved".
- Creating dedicated databases through the database host's API, letting an idle dedicated database sleep, and restoring one tenant side by side.
- The platform database moved to a database host project of its own (at launch it shares one database with the tenant data, kept apart by schemas and roles).
- A dedicated database at another PostgreSQL host, with a Canadian region, for a tenant that requires Canadian hosting (`docs/REQUIREMENTS.md` section 14, B2): Neon has no Canadian region, so the registry, the connections and the migration runner work across hosts.

Why together: a second shared database and a dedicated database are the same mechanism, and the move tool needs the registry and the migration runner. The move tool finds the changes made during the copy through the change feed of S3, so S3 comes first. The MVP already prepared the seam: `getTenantDb`, `tenants.database_id`, and tests that pass with data split across three databases. Check the database host's project limit first (open question E3).

### S7. Second region (North America), the split between the control plane and the regions, and the standby region

Two parts with different triggers.

**The standby copy in a second region, with a rehearsed switch-over: a later improvement** (`docs/REQUIREMENTS.md` section 8, D4 and D10). The owner decided that the 4-hour target for losing the whole Frankfurt region is met once this standby exists, and that it is not a launch item. Until then the nightly copies of checklist item 1.12 bring the platform back within about a day, with at most one day of data lost. Where the standby lives stays open question D10: Neon in London, another PostgreSQL host in an EU region such as AWS in Stockholm, or a second Neon region in the EU if one opens. The standby is built last, for any PostgreSQL host given by a connection string, and stays switched off; where it lives is decided when the owner switches it on. Built together:
- The whole database (platform and tenant data) copied continuously to the standby by logical replication; migrations applied to the standby first; an alert when the copy falls more than a minute behind (`docs/plan/decisions/005-database-engine-and-host.md`).
- One command to switch the platform over (the functions and the scheduled call redeployed next to the standby, with no DNS change) and one to switch it back (`docs/plan/decisions/025-operations-security-recovery-compliance.md` section 4).
- A timed rehearsal before it counts, then twice a year. Whatever runs in Frankfurt by then (the worker of S2, the files of F2) joins the switch-over.
- Size: 900–1,750 lines of code and 700–1,300 of tests, included in the S7 row above.

**North America and the control-plane split**, built when the first customer who needs North American hosting signs (D9). The North American region gets its own standby in a second North American region once the standby above exists, using the same switch-over. Built together:
- Routing each request to the tenant's region.
- A copy of each tenant's entitlements and billing state kept in its own database, so a region does not read the EU platform database on every request.
- Signed messages from the control plane to the regions (suspension, entitlements, removed members), delivered within 60 seconds and checked hourly.
- Sessions checked inside the region. Today they live in the EU platform database.
- Usage sent back to the platform.
- File storage, email and AI calls per region.
- The region chosen at signup; export and deletion that know about regions.

A tenant that requires Canadian hosting gets a dedicated database at a host with a Canadian region (S6; `docs/REQUIREMENTS.md` section 14, B2).

### S8. Fleet management

Built together:
- Template upgrades run as background jobs in waves, pausing automatically when tenants fail.
- A preview report across many tenants.
- One change applied across several templates.
- A staff tenant list with paging and search built for 5,000+ tenants.
- Per-tenant health and usage dashboards, and alerts written in plain language. The outside uptime checks, the public status page and phone alerts come earlier, before the first paying customer (checklist item 12.12), because contracts promise 99.9 % from launch (`docs/REQUIREMENTS.md` section 14, B3).
- Service credits worked out each month from the measured uptime and applied to the next invoices, the credit for one month capped at that month's fee (`docs/REQUIREMENTS.md` section 14, B7). Until then they are worked out by hand from the monitoring's monthly figures.
- An hourly isolation check in production.
- More usage meters: storage and emails (AI requests and tokens are already counted).

### S9. Pre-computed totals and a read-only reporting copy

Built together:
- Totals per day and up to four dimensions, kept up to date from the outbox.
- These totals used only when a user's access rule maps exactly onto those dimensions.
- A warning in the builder when it does not.
- Heavy reports and exports read from a read-only copy of the database and delivered as files.

### S10. Moving a very large record type to its own table

The owner decided that the move is automatic: the platform detects the type and prepares the move, and staff at most confirm it with one click in the admin app (`docs/REQUIREMENTS.md` section 14, D2). The record store already supports typed tables (`storage: table`). Built together:
- **Detection** from S1's record counts per type: a type that nears the threshold (about 1 million records in one tenant) is flagged on the staff Operations page.
- **Preparation without staff:** a typed table generated from the type's fields, created by a generated, additive migration that runs through the normal migration path with the migration role, never by the app's own database roles; then an online copy of the records into it, kept caught up with new changes.
- **The move, with one click** in the admin app (or by itself, if staff set it to): a few seconds of read-only for that type, a check by counts and checksums, then the type's storage setting switches to the typed table. A failed check leaves the type where it was.
- Fields added to the type later go into the typed table's JSON column (`extra`, as in the built `tenant.rt_sample`) at once; a column of their own comes with the next generated migration.

Why together: detection without preparation would still leave the move to staff, and the one-click move needs the prepared table and copy. The copy, catch-up and check follow the same method as the tenant-move tool of S6.

---

## Part B. Feature groups

### Platform features (F1 to F18)

| ID | Group | Needs first | Code | Tests |
| --- | --- | --- | ---: | ---: |
| F1 | Record engine, part 2: history, relations, unique fields, repeat-safe saves | — | 3–4k | 2.5–3.5k |
| F2 | Files and attachments | S2 | 1.5–2.5k | 1–1.5k |
| F3 | Notifications and collaboration | S2 | 3–4k | 2–2.5k |
| F4 | Formulas and computed fields | S2, and S1's "publish waits for a job" | 4–6k | 3–4k |
| F5 | Workflows, automations and approvals | S2, F3, F4; the connectors and the gate for outgoing calls of F8 (built with F5 if F8 is not built yet) | 7–10k | 5–6k |
| F6 | Public API and webhooks (higher plans only) | S2, S4 | 2–3k | 1.5–2k |
| F7 | Reports, print templates and PDF | S2 | 4–6k | 2.5–3.5k |
| F8 | Data sources and integrations | S2 | 3–4.5k | 2–3k |
| F9 | Configuration engine and builder, part 2, with one app per role | — | 4.5–7k | 3.5–5.5k |
| F10 | Permissions, part 2, with any number of roles and staff roles as data | — | 3–4.5k | 3.5–5k |
| F11 | Sign-in methods and tenant sign-in policies | — | 2–3k | 1.5–2k |
| F12 | Enterprise and compliance pack | F1, F2, F11 | 4–5.5k | 3–4k |
| F13 | AI, part 2 | F1; F5 for the workflow actions | 3–4.5k | 2–3k |
| F14 | Languages and a translation editor | — | 1.5–2.5k | 0.8–1.2k |
| F15 | Email from the tenant's own domain | S2 | 2–3k | 1.5–2k |
| F16 | Billing, part 2: plans, trials, non-payment stages | S2 | 2.5–3.5k | 2–2.5k |
| F17 | Device cache for an instant start (step 1 towards offline use) | S3 | 1.5–2.5k | 1–1.5k |
| F18 | Staff scripts, the staff-only workspace and a console layout per staff role | F5, F6, F8, F10, F11, F12 | 4–7k | 2.5–4k |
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
- Steps: condition, create or update a record, email, notify, approval, wait, call a webhook. Calls to outside systems go through connectors the platform has approved, for tenants on tier 2 and above to start with (`docs/REQUIREMENTS.md` section 14, C6).
- An approvals inbox with escalation, run history for tenant admins, and limits per plan.
- A choice of whose rights a workflow runs with, and a visual editor.

**F6. Public API and webhooks**
- **On higher plans only** (`docs/REQUIREMENTS.md` section 9): a feature key that is off by default and switched on by plan or by a staff override. Which plans include it is data that staff assign (`docs/REQUIREMENTS.md` section 14, C1 and C6). The platform's own apps use the same API and are not limited by plan.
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
- **A gate for every outgoing call** that a tenant's configuration can make (workflow steps, connectors, webhooks, data sources, and later staff scripts): only approved connectors and addresses, private and internal addresses refused, secrets added at the gate without being shown (`docs/plan/decisions/025-operations-security-recovery-compliance.md`). It is built with the first of F5, F6 and F8 (`docs/plan/BUILD_ORDER.md`, part 8), because workflows call outside systems from then on, and only through approved connectors (`docs/REQUIREMENTS.md` section 14, C6).
- Connectors to outside systems over HTTP, approved by the platform, with secrets encrypted per tenant. They are on tier 2 and above to start with; that is a starting assignment of a feature key, which staff can change (`docs/REQUIREMENTS.md` section 14, C6).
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
  - These change frozen clauses of `docs/contracts/configuration.md` (§1.1, §2.4, §2.5, §2.6, §4.1, §4.2, §6.7, and §2.8 if the home page is stored on the role), under the owner's standing consent (`docs/REQUIREMENTS.md` section 14, D11): each change is recorded with its clause, reason and commit, and independently reviewed. `docs/REQUIREMENTS.md` section 4.1 is the decision behind them.
- Separate builder permissions in place of today's single `customize` grant (`docs/contracts/permissions.md` §1.2, §2.8): edit pages, edit data (record types and fields), edit workflows (used once F5 exists), edit roles, and publish (`docs/plan/decisions/011-admin-boundary-control-plane-workspace-builder.md`, `012`).
- A theme editor, and pages that open as modal windows (the MVP has drawers only).
- An install manifest generated per hostname from the tenant's branding, so the installed app carries the tenant's name and icon (`docs/REQUIREMENTS.md` section 3, C7; decisions 002 and 015).

Why together: all of these change how the configuration is stored, merged and resolved for one user, and the builder that edits it.

**F10. Permissions, part 2, with any number of roles and staff roles as data**
- A tree of branches and departments, with a "my branch and below" rule, and groups of users.
- Rules that follow links ("accounts I own, then their contacts").
- Labels on sensitive fields (personal, financial, secret) that hide new fields automatically and keep them off the device.
- Finer-grained rights.
- A "why can this user see this?" tool.
- A rule that nobody can grant more than they hold. The MVP has no such check yet.
- **Any number of roles per user** (`docs/REQUIREMENTS.md` section 4.1). Today a user holds at most 20 roles in one tenant (`USER_ROLES_MAX` in `packages/permissions/src/contract.ts`, frozen in `docs/contracts/permissions.md` §7.3). It becomes a fair-use limit like those of F9.
- **Staff roles as data, as many as wanted** (`docs/REQUIREMENTS.md` sections 4.1 and 6). Today there are two staff roles, `owner` and `support` (SPEC R21). They are written to the `staff.roles` table, but the staff API's gate reads their permissions from code (`STAFF_ROLES` in `packages/api-contract-admin/src/roles.ts`, through `seededRolePermissions` in `packages/server-admin/src/gate.ts`). Needed: the gate reads `staff.roles`, and an editor lets the owner create and change staff roles. The console already shows its screens and buttons by permission, so a new staff role sees only what it may use. Each staff role's own layout of the console comes with the staff-only workspace (F18; `docs/REQUIREMENTS.md` section 14, D8).
- A packaged command that creates the first staff owner on a hosted database (checklist item 7.1 is a one-off until then).

Why together: most of these change one rule compiler and the 737-case permission test matrix. The staff-role part applies the same "roles are data" rule on the staff side.

**F11. Sign-in methods and policies**
- Every sign-in method the owner wants for every user (`docs/REQUIREMENTS.md` section 9): passkeys, an authenticator-app second factor, email and password (with a reset by email), and sign-in with Google or Microsoft. The emailed six-digit code stays. Today it is the only method for tenant users (R2).
- Users can choose to stay signed in, within the tenant's policy.
- Tenant policies: session length and required methods.
- A list of signed-in devices that can be ended.
- Passkeys for staff in the admin app too (today staff use an emailed code and an authenticator app; decision 018 relies on staff passkeys).
- **Across addresses:** passkeys and Google or Microsoft sign-in run on the platform's own address (`app.vanyretechnologies.com`), because a passkey belongs to one domain and Google and Microsoft return only to registered addresses; the user then comes back to the workspace's own address through the existing one-time hand-off (`docs/contracts/tenancy.md` section 6). The emailed code, email and password and the authenticator-app code are entered on the workspace's own sign-in page, as the code is today (`docs/plan/decisions/014-sign-in-sessions-and-identity.md`; `docs/REQUIREMENTS.md` section 3).
- Most of this is plugins of the sign-in library already in use (Better Auth). Confirm its quality first (open question E1). The sign-in page on a tenant's address keeps the tenant's logo and colours, as built (R5), with a small platform name so users can tell a real sign-in page from a fake one (`docs/REQUIREMENTS.md` section 14, C7).

**F12. Enterprise and compliance pack**
- Company single sign-on (SAML and OIDC) and automatic user provisioning (SCIM), **on higher plans only** (`docs/REQUIREMENTS.md` section 9; which plans is data, C6). Through Better Auth if open question E1 confirms it is good enough; otherwise a hosted sign-in vendor (WorkOS) behind the existing sign-in adapter, for these two only.
- Staff access without the tenant's permission or approval (owner, 9 December 2026; `docs/REQUIREMENTS.md` section 9, B5): no time-limited grant and no approval step; staff permissions by staff role (T12A); every staff access recorded in the audit log, of which the tenant's admins are always told and which they can read. (Replaces the earlier "time-limited grants with a reason; prior approval as an enterprise option".) With them, the staff database role (`erp_admin`) loses its direct reach to tenant tables, which it has today (`docs/ARCHITECTURE.md` section 3), so the staff side can no longer read business data without a grant (`docs/plan/decisions/011-admin-boundary-control-plane-workspace-builder.md`, `012`). Tenant export, deletion and template upgrades, which today run through that reach, then need a narrow path of their own. S7 later adds the split between the control plane and the regions.
- Audit log export, and a tamper-evident chain on the audit log.
- Network allow-lists.
- GDPR: erasing one person (their history made unreadable by destroying its key) and exporting one person's data.
- Retention settings per tenant: tenants may lengthen the periods, not shorten them below legal minimums (`docs/REQUIREMENTS.md` section 14, B4).

**F13. AI, part 2**
- Actions with confirmation (create or update records, run workflows), through the normal save path.
- AI help for builders: pages, fields and workflows from a description.
- AI usage metering and plan limits: a monthly allowance per plan, then metered or stopped.
- An evaluation set, including permission tests and tests against instructions planted in data, and for each AI task a measure of answer quality, cost and time per model and effort setting. It applies the owner's rule (`docs/REQUIREMENTS.md` section 14, C2): the best model by default on every plan, Claude Fable 5.2 where a task needs it, and **a cheaper model only where measured as good** (`docs/plan/decisions/023-ai-layer.md`).
- `askModel` moved from the Vercel AI SDK to the official Anthropic SDK (`docs/plan/decisions/023-ai-layer.md`, "Harness"), and the AI step for workflows (`docs/plan/decisions/016-background-jobs-and-workflow-engine.md`).
- Conversation storage and retention, and a model route that keeps EU data in the EU, for when a signed customer requires it (`docs/REQUIREMENTS.md` section 14, B1).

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
- More plans than the one paid plan of launch (`docs/REQUIREMENTS.md` section 14, C1). Plans and features are data: which features each plan holds is a starting assignment that staff change, and the owner defines the three tiers precisely later (C6).
- **Free trials, offered only when staff choose** (`docs/REQUIREMENTS.md` section 9): for a campaign, a plan or one prospect. Staff set how long a trial lasts and whether a card is needed to start it. Today there is no trial: signup takes a card and starts the paid plan at once (R1), and that stays the normal path. A trial that ends without payment is read-only for 30 days, then closed and deleted like a closed account; staff can extend it (`docs/REQUIREMENTS.md` section 14, C9).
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
- A sandbox in a separate trust zone. Its outgoing calls pass the gate built with F8, which adds secrets without showing them.
- Script versions, a second approval to publish, limits and an audit trail.
- Scripts used as workflow steps and data sources.
- The small third app for the owner's own staff-only modules (block types), which never ship in the client app (`docs/REQUIREMENTS.md` sections 1 and 2), configurable per staff role like any other app.
- **Each staff role's own layout of the admin console** (`docs/REQUIREMENTS.md` section 4.1; section 14, D8): the console's screens (tenants, billing, rollouts, operations) built from staff block types, so each staff role gets its own navigation, pages and home page through the same builder, draft, publish and rollback as any other app. The staff API keeps checking each staff permission, whatever the layout. Until then the console's screens are hand-built and show each staff role only what it may use (F10).
- Trigger: the first tier-3 customer whose need cannot be met by formulas, workflows and connectors. Scripts may run for tenants with strict data-location rules; a per-tenant switch turns them off where a contract requires (`docs/REQUIREMENTS.md` section 14, B6).

Why together: the third app and the console layout per staff role both need staff-side configuration and staff block types.

### Financial foundations (L1, L2)

| ID | Group | Needs first | Code | Tests |
| --- | --- | --- | ---: | ---: |
| L1 | ERP core, part A: legal entities, currencies and exchange rates, numbering schemes | F1 | 2–3k | 1.5–2k |
| L2 | ERP core, part B: documents with financial-grade guarantees | F1, F2, F7, L1 | 5–7k | 4–5k |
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
- A tax interface with EU VAT rules and VAT-number checks. Sweden and the EU's common e-invoicing format (EN 16931) come first (`docs/REQUIREMENTS.md` section 14, C4).

Why together: these are all parts of one guarantee, "a posted document never changes", and none is useful alone. They are safest built just before their first real user, the invoicing module.

### Business modules (M1 to M5)

Each module is a package of record types, pages, blocks, workflows, print templates and, where the law or volume demands it, typed tables. **These are the least certain estimates**, because their scope depends on how deep each module goes and on the countries served.

| ID | Module | Needs first | Code | Tests |
| --- | --- | --- | ---: | ---: |
| M1 | CRM depth: calendar and timeline blocks, quotes, email logging | F3, F7 | 2–4k | 1.5–2.5k |
| M2 | Invoicing, with an e-invoicing provider and a sales-tax service for North America | L2, F5, F15 | 6–9k | 4–6k |
| M3 | Inventory and warehouses | L2, F5, F10 | 7–10k | 5–7k |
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
| Before the first paying customer | ≈3,750 | ≈3,050 |
| Scale groups S1 to S10 | ≈27,800 | ≈20,300 |
| Platform features F1 to F18 | ≈69,000 | ≈49,000 |
| Financial foundations L1, L2 | ≈8,500 | ≈6,000 |
| Business modules M1 to M5 | ≈35,500 | ≈25,000 |
| Version 2 (V1, V2) | ≈11,500 | ≈8,500 |
| **Left to build** | **≈156,000 (124k to 189k)** | **≈112,000** |
| **Final platform** | **≈203,500** | **≈148,000** |

What changed against the gap analysis of 7 December: its "finishing the MVP" list (≈1,250) became "Before the first paying customer" (≈2,600), because S099, S110 and S100 have run, the K3 index table moved there from S1 (S1 −500), the read-only non-payment stage was added (+550), Stripe Tax moved there from F16 (+150) and custom-domain safety was added (+375; its CNAME target is a setting that already exists). The owner's answers also added recovery from a lost region to S7 (+1,000; since moved, see below), one app per role and no fixed limits to F9 (+2,000), any number of roles and staff roles as data to F10 (+750), password sign-in to F11 (+500), and trials and non-payment settings to F16 (+500). Each staff role's own layout of the admin console moved from "What waits for v2" into F18 (+1,500), because `docs/REQUIREMENTS.md` section 4.1 ties it to the staff-only workspace (D8).

The owner's answers to the remaining questions (`docs/REQUIREMENTS.md` section 14) changed it again: tenant addresses on their own domain (item 1.11, +250) and a standby copy with a rehearsed switch-over from launch (then item 1.12, +1,300) came before the first paying customer (≈2,600 became ≈4,150); S7 lost its recovery part (−1,000, the standby being then a launch item) and kept the North American region and the control-plane split; the independent backup copies moved to S5 (+500); and S10 now detects and prepares the move by itself (+1,000).

The owner's further answers of the same day (`docs/REQUIREMENTS.md` section 14: D10, B7, D11, and B5 at launch) changed it a third time. The standby copy with its rehearsed switch-over left the launch list and went back into S7 as a later improvement, built last, for any PostgreSQL host, and switched on when the owner decides where it lives (−1,325 before the first paying customer, +1,325 in S7). The independent nightly copies moved from S5 to the launch list as item 1.12 (−500 in S5, +550 before launch: they need a scheduled job of their own, because S2's worker does not exist yet). Item 1.13 tells tenant admins of every staff sign-in (+375). Before the first paying customer went from ≈4,150 to ≈3,750 lines of code, and the scale groups from ≈27,000 to ≈27,800.

---

## What unlocks what

Drawn from the "Needs first" columns above. An arrow means "is needed by"; "also" names a group's other prerequisites.

```
S2 job system ──┬─> S1 large tables ──┬─> S9 totals, reporting copy
                │                     ├─> S10 move huge types to own table
                │                     └─> F4 formulas ("publish waits for a job")
                ├─> S5 data lifecycle (also F2)
                ├─> S6 several databases (also S3) ──> S7 North America
                ├─> S8 fleet management
                ├─> F2 files ──> S5, L2, F12
                ├─> F3 notifications ──> F5, M1
                ├─> F4 formulas ──> F5
                ├─> F8 data sources, connectors, gate for outgoing calls ──> F5 (or built with it), F18
                ├─> F5 workflows (also F3, F4, F8) ──> F13 actions, M2, M3, M4, F18
                ├─> F6 API, webhooks (also S4) ──> F18
                ├─> F7 reports, PDF ──> L2, M1
                ├─> F15 tenant email ──> M2
                └─> F16 billing 2

S3 change feed ──> S6, F17 device cache ──> V1 offline (also F1)
S4 fair use ──> F6, V2 portals
F1 record engine 2 ──> L1 ──> L2 financial documents (also F2, F7) ──┬─> M2 invoicing (also F5, F15)
                                                                      ├─> M3 inventory (also F5, F10) ──> M4 purchasing
                                                                      └─> M5 accounting
F1 ──> F12 enterprise and compliance (also F2, F11), F13 AI 2, V1
F10 permissions 2 ──> M3, F18, V2 (also F11, S4)
F11 sign-in ──> F12, F18, V2
F12 ──> F18 staff scripts and workspace (also F5, F6, F8, F10, F11)
No prerequisites: S2, S3, S4, F1, F9, F10, F11, F14, the standby region of S7 (built last, for any PostgreSQL host, and switched on when the owner decides where it lives, D10); S1 is best built after S2
```

---

## Cheap now, expensive later

1. **Splitting the `records` table into parts (S1).** Today it is a copy-and-swap of small tables that takes seconds. With hundreds of millions of records it becomes a rehearsed operation of several hours. The shared index table added before launch grows with it and is split in the same pass.
2. **Record history and the relations table (F1).** Every existing reference must be copied into the relations table, and history is filled in from the audit log, which already keeps the old and new value of every changed field (`docs/contracts/records.md` §6.12). Both copies grow with the data.
3. **Merging tenant changes inside a page (F9).** Once tier-2 tenants have customized pages under the MVP's whole-object rule, switching to property-level merging means converting every existing tenant change. Do it before selling self-customization widely. The same holds for per-role apps: until blocks can be shown per role, tenants copy whole pages for each role, and those copies are harder to merge later.
4. **Separating the control plane from the regions (part of S7).** The tenant API reads sessions and billing state from the platform database. Each new feature that adds such a read makes the separation larger.

---

## Buy, don't build

The platform keeps the stack the MVP was built on and changes only what that stack cannot do (`docs/plan/STACK.md`).

| Bought or used | From | Why |
| --- | --- | --- |
| Hosting of the two apps and their APIs | Vercel (functions in Frankfurt) | No machines to look after |
| The database | Neon PostgreSQL (Frankfurt); a standby copy in a second region later (S7; where is open question D10) | Managed PostgreSQL with branches for restores and copies |
| Nightly copies of every database outside the database host | Amazon S3 in Stockholm, write-once, in an AWS account of its own (checklist item 1.12; the planned choice, `docs/plan/STACK.md`) | Protects against losing the region, the database host or its account until the standby exists, and against a mistake noticed late |
| Outside uptime checks, a public status page and phone alerts | Better Stack (checklist item 12.12) | Contracts promise 99.9 % from launch; downtime must be measured from outside the platform |
| Sign-in methods: email codes, second factor, passkeys, Google and Microsoft | Better Auth, a library that runs inside the platform | A subtle mistake here exposes everything; a maintained library is safer than own code |
| Company single sign-on and user provisioning, only if Better Auth is not good enough (open question E1) | WorkOS, behind the existing sign-in adapter | Enterprise buyers test these hard |
| Card payments, subscriptions, tax calculation on the owner's own sales | Stripe, with Stripe Tax | Regulated and heavily specialised |
| Email delivery | Resend; Amazon SES behind the same adapter if Resend cannot keep each tenant domain's reputation apart (open question E2) | Deliverability |
| Error reports | Sentry (EU region) | — |
| AI models | Anthropic: the best model by default on every plan, Fable 5.2 where a task needs it, a cheaper model only where measured as good (`docs/REQUIREMENTS.md` section 14, C2) | — |
| Added with their group: a small container host or managed queue for the job worker (S2), object storage with virus scanning (F2), a PDF rendering container (F7), a script sandbox such as Cloudflare Workers for Platforms (F18) | The planned choice for each is in `docs/plan/STACK.md`, confirmed when its group starts | Each does something Vercel functions cannot |
| US and Canadian sales-tax rates and rules (M2) | A tax service connected by each tenant | Thousands of changing jurisdictions |
| E-invoice network access (M2) | One e-invoicing provider | Certification and country formats |
| Compliance tooling and the certification audit, when the owner pursues certification | A compliance-automation tool and an external auditor | An audit must be done by an outside party |

**Built in-house, because it is the product:** the configuration engine, record engine, permission engine, block system and builder, formula language, workflow interpreter.

**Not bought:** a human security review or a penetration test. Claude does all review (`docs/REQUIREMENTS.md` sections 1 and 12).

## Where the MVP's stack runs out

| Group | Limit met | What is added |
| --- | --- | --- |
| Launch | A once-per-minute cron runs only on Vercel Pro (`docs/plan/STACK.md`) | Vercel Pro (checklist item 2.1) |
| Launch | Everything runs in Frankfurt: losing the region takes the apps and the database down together. Neon has no other EU region, and Vercel moves functions to another region by itself only on Enterprise | Nightly copies of every database in another EU region at a second provider (item 1.12), and a written procedure to restore them at another host and redeploy the functions next to it: back within about a day. Later, a standby database outside Frankfurt with a rehearsed switch-over brings this to 4 hours (S7; where is open question D10); each group that adds something running in Frankfurt by then (the worker of S2, the files of F2) joins the switch-over |
| S2 | Vercel functions do not run all the time | A small container host for the worker (the planned choice is in `docs/plan/STACK.md`), or a managed queue service |
| S3 | Answering "nothing changed" from memory needs a process that stays up, or a shared memory store | The same container host, or a small Redis |
| S6 | Neon's number of projects per account, once dedicated databases approach 1,000 (open question E3) | Further dedicated databases at another PostgreSQL host |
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
| Before the first paying customer | Terms of service, privacy notice, data-processing agreement and the subprocessor list (Vercel, Neon, Stripe, Resend, Sentry, Amazon Web Services for the nightly copies of item 1.12, Better Stack for the uptime checks of item 12.12, and Anthropic once the AI chat is switched on) | Claude drafts; the owner publishes (checklist items 12.3 to 12.5). Item 12.6 is a licence review by Claude; a lawyer's look at the legal texts and licences is optional, the owner's choice |
| Before the first paying customer | An incident response plan (checklist item 12.10): who is told, by when, and how (GDPR asks for a notice within 72 hours of a breach); the technical steps are in `docs/RUNBOOK.md` | Claude |
| Before the first paying customer | Accessibility: the automated scans pass (checklist item 1.4); a walk-through with a screen reader (item 9.5), which needs a person | Claude; the owner for the walk-through |
| Before the first paying customer | Cyber insurance considered (checklist item 12.11) | Owner |
| From the first sale | VAT registration and tax filings: Stripe Tax calculates the tax, filing stays with the company (checklist item 12.2) | Owner with an accountant |
| On every change, from now on | An independent Claude review of every change to tenant isolation, sign-in and permissions before it ships; the threat model (`docs/THREAT_MODEL.md`) kept up to date | Claude (`docs/REQUIREMENTS.md` section 12) |
| With the first enterprise prospects | Core security policies (access, change, backups, incidents, vendors); a review of each vendor's security terms; an accessibility conformance report from the scans and the walk-through; a production-size rehearsal of restoring the nightly copies at another host (item 1.12), and of the switch-over to the standby once it exists (S7; then twice a year) | Claude |
| When the owner pursues certification | SOC 2 Type II first, then ISO 27001 if buyers ask, with a compliance-automation tool. Before an audit period starts, ask the auditor whether the automated checks on every change, the independent Claude review of changes to isolation, sign-in and permissions, and a merge only when every check is green and the independent reviews are done, without the owner approving each change, satisfy the separation of duties auditors expect | Owner with an external auditor. With the accountant, the only outside people this plan needs |

---

## What waits for v2 (or later)

| Item | Why it waits | What exists already, or comes first |
| --- | --- | --- |
| Offline and weak-connection use (V1) | A substantial project of its own; needs field experience first | Blocks read data only through hooks (R41), so a sync engine can sit behind them; ids are made in the browser (R32); a second save of a changed record is refused, never silently applied (R23). First: S3, F1 (repeat-safe saves), F17 |
| Portals for tenants' customers and suppliers; public links (V2) | A second audience and security surface | Tenant from the hostname (R31); roles and rules as data (R9). First: F10, F11, S4 |
| Changes appearing within a second (held-open connection) | Polling is acceptable to the owner (`docs/REQUIREMENTS.md` section 8; section 14, D3) | The change feed of S3 is the same; only the transport changes |
| Sharing a single record with a named person; deny rules | Complicates "why can they see this?" | Role rules with conditions (R9) |
| Fully white-labelled sign-in (no platform name where people type credentials) | A choice for safety (`docs/REQUIREMENTS.md` section 14, C7) | The login page on a tenant's subdomain already shows the tenant's logo and colours (R5) |
| Marketing email; reading incoming email | Consent and deliverability work | The outbox and the `sendEmail` adapter (R44) |
| A separate analytics database; a dedicated search engine | Not needed until a measured trigger | Search runs in PostgreSQL (R63); both would be fed from the outbox |
| A test copy ("sandbox") of a tenant's app | Useful for tier 3, not essential | Draft, preview and rollback (R15); tenant export (R20) |
| Tenant-written scripts or block types | Would need a browser-side sandbox and a review process | Deliberately not planned: tenants do not write scripts (`docs/REQUIREMENTS.md` section 4) |
| Native mobile apps | Excluded by the requirements (`docs/REQUIREMENTS.md` section 2) | The installable web app (R25) |
| Channels and lead bot (part 36): an email inbox, SMS, WhatsApp, Facebook Messenger, Instagram, website chat, the lead-qualifying bot, handoff to a person, calendar booking and CRM connectors | The owner's decision of 8 December 2026: added last, after every other part, and not built if the build is paused first | Ported from the owner's repository Abdes77/Customer-Support (branch `claude/autobuild`, commit 5e75fe3), adapted to this platform's rules; designed as a port when every other track is merged Changed 10 December 2026 (owner): the unified inbox (lead-centred) is split out of part 36 as TINB, TINB2, TINB3, TINB4 (priority 2, started), and the other useful packages are ported as separate modules in part 37 (knowledge, scheduling, OAuth, integrations, AI evaluations, settings, observability extras, widget client: `docs/design/part-37.md`); TCH keeps SMS, Gmail and Microsoft 365 mailboxes, voice notes, photo analysis, phone escalation and automatic follow-ups, still last. |

---

## A suggested order

The order is now in `docs/plan/BUILD_ORDER.md` (adopted by the owner on 7 December 2026): 22 parts, each leaving a usable app, with what each part interrupts for people already using the app. It replaces the nine-step list that stood here, which left S9 and S10 without a place and put F8, F15 and F17 after groups that need them.

That file also lists what an audit of the same day found in this roadmap before it was brought in line with the owner's answers of 7 December 2026; the status of each finding is noted there. Where this file disagrees with `docs/REQUIREMENTS.md`, the requirements win (rule 6 below).

---

## Rules for staying on course

1. A group starts only when the groups in its "Needs first" column are built. It is finished only when its proof passes: `pnpm verify` green, its own tests, the KPI readings it touches (K1 isolation and K2 permissions after any change to them), and something the owner can see working.
2. Every change to tenant isolation, sign-in or permissions has an independent Claude review before it ships (`docs/REQUIREMENTS.md` section 12).
3. A frozen contract test is changed whenever the work needs it, under the owner's standing consent (`docs/REQUIREMENTS.md` section 14, D11; `CLAUDE.md`): the build never pauses for it, and each change is recorded in `docs/DECISIONS.md` (which clause, why, in which commit) and passes an independent Claude review before it ships. The build never stops to ask: a new vendor is the planned choice of `docs/plan/STACK.md`, built against a stand-in until the owner opens the account (`docs/HUMAN_TODO.md`), and no migration removes data (a replaced table stays until the owner decides otherwise, `docs/plan/BUILD_ORDER.md`).
4. New ideas go to a backlog and are sorted into one of the six extension points (`docs/plan/decisions/010-block-system-and-extension-points.md`) or "needs core work" before being scheduled.
5. After each group: update the cost figures from real bills (`docs/plan/COSTS.md`), re-estimate the groups that are left, and review `docs/plan/RISKS.md` and `docs/OPEN_QUESTIONS.md`.
6. When this file disagrees with `docs/REQUIREMENTS.md` or `docs/OPEN_QUESTIONS.md`, they win and this file is fixed (`docs/README.md`).
