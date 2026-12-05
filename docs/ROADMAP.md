# Roadmap

Prepared 5 December 2026; restructured the same day after the independent review (`decisions/027-independent-review.md`).

## Summary in plain language

The work is cut into phases. Each phase ends with something that can be **shown working**, and from phase 4 onward each one makes the product **sellable to a wider group of customers**.

- **Phase 0** sets up the workshop and tests the riskiest vendor assumptions before anything depends on them.
- **Phase 1** proves the foundations with the thinnest possible working app: two tenants, one screen, real isolation, real permissions. It ends with a paid review by a human security engineer and a re-estimate of everything after it.
- **Phases 2–3** build the engine that turns configuration into apps, the staff console, and paid self-service signup.
- **Phase 4** adds the first business module, CRM. **This is the first sellable product** (tier 1: standard app, self-service).
- **Phase 5** builds the visual builder and lets tenants and staff customize apps (tiers 2 and 3). **Phase 6** adds AI and integrations.
- **Phase 7** lays the financial foundations. **Phase 8** adds what large companies ask for. After that, growth comes from new modules, block types and templates.

**The biggest change after the review: the visual builder comes after the first revenue, not before it.** Until phase 5, apps are still pure configuration, but the configuration is written as files by Claude Code and published with a tool. Tier 1 customers use a standard app and never see a builder, so nothing they are sold depends on it. This removes the largest single piece of work from the path to the first paying customer.

**What is realistic** (brief, Part 4 point 12). The full wish list describes a product class (configurable ERP platforms) that established vendors built with large teams over many years. One person with Claude Code cannot match that breadth quickly, and this plan does not pretend to. What makes it reachable is the order: a small, well-tested core; one module that sells; then breadth added mostly as configuration.

**Expect the first sellable product after roughly 9 to 15 months of focused work**, the builder and AI in the year after that, and financial modules in the second to third year. Early features will be thinner than those of incumbents. The limiting factor is not how fast code is written but how much one person can verify, which is why every phase ends in automated proof and two of them end in a human review.

**The time ranges below are planning estimates with wide margins, not promises.** Phase 1 is deliberately designed to measure the real pace; everything after it is re-estimated then. If phase 1 takes more than twice its upper estimate, the scope of phases 2–4 is cut before continuing (see "Rules for staying on course").

---

## Buy, don't build

| Bought | From | Why |
| --- | --- | --- |
| Storing passwords and passkeys, the sign-in page, corporate single sign-on, user provisioning | WorkOS | A subtle mistake here exposes everything |
| Card payments, subscriptions, tax calculation on the owner's own sales | Stripe | Regulated and heavily specialised |
| Certificates and custom domains, firewall | Cloudflare | Thousands of certificates, renewed automatically |
| Servers and database operation | Render, Neon | No machines to look after |
| Email delivery, file storage, virus scanning | AWS | Deliverability and scale |
| AI models | Anthropic (through AWS for the EU) | — |
| Monitoring, status page, alerts | Sentry, Better Stack | — |
| A human security review and a penetration test | An independent security engineer or firm | Nobody else reads the code |
| US and Canadian sales-tax rates and rules (when invoicing is built) | A tax service connected by each tenant | Thousands of changing jurisdictions |
| E-invoice network access (when invoicing is built) | One e-invoicing provider | Certification and country formats |
| Compliance tooling, audits, legal documents | Specialist firms | Cannot be done by software |

**Built in-house, because it is the product:** the configuration engine, record engine, permission engine, block system and builder, formula language, workflow interpreter.

---

## Phases

Each phase lists what is built, what the owner can see at the end, and the proof that must pass. "Proof" always includes the standing checks: the fast gate green on every change, the nightly suites green, a preview link and the one-page proof report (decision 026).

### Phase 0. Ground work and proofs (about 2–4 weeks)

**Build:** the repository with its rules file (`CLAUDE.md`), the single verify command, the delivery pipeline, the environments, infrastructure described in files. Open the vendor accounts, protect each with hardware security keys, register the domains (main, mail fallback, file downloads). Ask Amazon for permission to send email in production now, because approval takes days.

**Prove, before anything depends on them:**

| Assumption | Test | If it fails |
| --- | --- | --- |
| Sign-in through WorkOS can hand a user back to a subdomain and a custom domain, including with a passkey and inside an installed phone app (decision 014) | The eight-point checklist in decision 014 | Switch to the self-run exit path now |
| A tenant's email domain can be set up with DNS names the platform owns (decision 020) | The five-point checklist in decision 020 | Use Amazon's standard records |
| The facts that eliminated options are still true (decision 005 and `STACK.md`) | Re-read each source | Reconsider the affected choice |
| Vendor questions in `OPEN_QUESTIONS.md` section E | Ask the vendors | Use the stated defaults |

**Shown at the end:** a placeholder app reachable on a real address, deployed automatically after a change, with a preview link for a pull request and a proof report; a test user signing in on a subdomain and on a custom domain.

### Phase 1. The thin end-to-end slice (about 6–12 weeks)

One narrow path through every hard decision, each in its simplest form.

**Build:** sign-in through the central sign-in service · two demo tenants on subdomains · the four database logins, the tenant-locked database access (`withTenant`) and row-level security · the `record` table in 32 parts with its slot columns created empty · one record type ("Contact") defined as configuration · the record engine: create, read, update, delete, list with filter, sort and paging · the permission engine with two roles, one row rule ("own records only") and one hidden field, including the side doors (search, history, metadata) · a page described as configuration and drawn by the runtime, with three block types (list, form, KPI) · the browser data layer: encrypted local copy, instant save, change feed · the public API description generated from the code · record history · the outbox, the dispatcher and one job handler.

**Not yet:** any builder screens. Configuration is loaded from files.

**Shown at the end:** the owner signs in as two people in two tenants in two browser windows, sees different data and different fields, edits a contact in one window and watches it appear in the other within 15 seconds.

**Proof:**

- the isolation suite (all six kinds of test in decision 006, including background jobs and the four logins) and the permission matrix exist and pass; mutation testing shows the tests catch a removed tenant filter;
- **measurements on the real host:** row-level security through the connection pooler with 32 table parts; a synthetic shared database with 2,000 tenants and several hundred million rows; how much one save writes; the change feed with thousands of open apps, a large import and one deliberately slow transaction; first-load and response-time budgets;
- **a paid review by a human security engineer** of tenancy, sign-in and permissions (a few days of their time). Their findings are fixed before phase 2 starts.

**Why this first:** it tests the four decisions that are most expensive to change (tenancy, custom data storage, permission enforcement, client sync) before anything is built on them, and it reveals the real working pace. **Everything after this line is re-estimated when phase 1 ends.**

### Phase 2. The configuration engine and runtime, without a builder (about 8–14 weeks)

**Build:** configuration objects in three layers, drafts, publish (instant, or after a data job), numbered releases, rollback · a command-line tool that validates and publishes configuration written as files · a read-only viewer in the staff app showing any tenant's configuration and releases · navigation of any depth; pages as full page, sub-page, drawer and modal · record types and fields, including custom types · formulas for computed fields, validation and conditional display · roles, the six field-protection rules and the "why can this user see this?" tool · app profiles per role · themes and tenant branding · translations, with Arabic and right-to-left (decision 028) · block set: list, record detail, form, KPI, chart, text, tabs/side-menu container, button, filter bar · files with virus scanning; PDF rendering; platform emails · **ERP core, part A** (the pieces that shape every record): legal entities, org units, the money type and currencies with exchange rates, numbering schemes, attachments and comments.

**Shown at the end:** the owner describes a small app in plain words; Claude Code writes it as configuration files; it is published, shown working, changed and rolled back, with no application code changed. The same app is shown in Arabic.

**Proof:** generated tests of the layer merge; stored-settings compatibility test; end-to-end tests in English and Arabic; accessibility checks; the permission matrix covers every new route.

### Phase 3. Control plane, billing and self-service (about 7–12 weeks)

**Build:** the staff console (hand-built screens): tenant list and lifecycle, staff roles, time-limited access grants into a tenant through that tenant's own API, with audit · packages and templates; deploying a template to a new tenant; **clean upgrades** of tenants that have no changes of their own · Stripe: plans, subscriptions, tax on the owner's sales, entitlements, metering of seats, API calls and storage · self-service signup → trial → payment, with no staff involved · the single billing state (`trialing → active → past_due → suspended → closed`) with its banner, emails, grace period and staff overrides · all sign-in methods (passkeys, authenticator app, Google/Microsoft), tenant sign-in policies, the separate staff sign-in · custom domains in self-service · **tenant export and deletion; erasing one person** · usage dashboards and the Operations page · independent nightly backups and the automated restore test · the public status page.

**Shown at the end:** a stranger signs up and is working in their own app on their own subdomain in under two minutes, then pays with a test card. Staff see the tenant, its usage and its bill. A simulated failed payment walks through the whole non-payment sequence. A tenant is exported, deleted, and shown to be gone.

**Proof:** the admin code is absent from the client app's files (bundle scan); a tenant session is refused by the staff API and the reverse; the admin API has no credential that opens a tenant database; a suspension reaches the tenant's region within 60 seconds; restore test passes.

### Phase 4. The CRM module: first sellable product (about 7–12 weeks)

**Build:** CRM as a package of configuration and blocks: companies, contacts, leads, deals, activities; pipeline board, calendar and timeline blocks · import and export · search · notifications in the app, by email and by push · email from the tenant's own domain, with the fallback sender · print templates and PDF (quotes) · reports with PDF export · installable app on phones and desktops · API keys and API documentation for tenants · load test with a synthetic 1,000-tenant data set.

**Outside the software, before launch:** terms of service, privacy notice, data-processing agreement, subprocessor list; **an external penetration test together with the second human security review**; a first accessibility review.

**Shown at the end:** a complete, standard CRM that a small company can sign up for, pay for and use on a phone. **Tier 1 is on sale.**

### Phase 5. The visual builder and self-customization: tiers 2 and 3 (about 10–16 weeks)

**Build:** the builder: outline, settings forms generated from each block's schema, live preview with the previewer's own permissions · record types, fields and roles edited in the app · the builder inside the client app for tenant admins, limited by plan and by the split builder permissions · tenant overrides that survive upgrades · upgrade preview with the three-way comparison · workflows and approval chains with a visual editor · the visual query builder and saved queries as data sources · print template editor · webhooks.

**Shown at the end:** a tenant admin adds a field, a page and an approval step to their own app. Staff customize another tenant's app the same way. Staff then apply a template improvement to twenty demo tenants, see the preview report, and roll one tenant back. The tenants' own changes are intact. **Tiers 2 and 3 are on sale** (tier 3 meaning: staff customize for the client with the builder, formulas, workflows and connectors).

### Phase 6. AI and integrations (about 5–9 weeks)

**Build:** the AI chat block over the tenant's data, actions with confirmation, AI help for builders · AI usage metering and plan limits · the AI evaluation set, including permission and planted-instruction tests · HTTP connectors and scheduled integrations.

**Shown at the end:** a sales rep asks the AI about their pipeline and gets an answer that excludes what their role may not see; the same question as a manager shows more. A scheduled connector brings in data from an outside system and shows it in a list block.

### Phase 7. Financial foundations: ERP core, part B (about 8–12 weeks)

**Build:** the draft → posted → reversed document lifecycle, enforced by the database · gap-free numbering · period locking · the tamper-evident audit chain · the tax interface with EU VAT rules and VAT-number checks · the framework for strictly typed financial tables with custom fields · stored, unalterable PDFs of posted documents.

**Shown at the end:** a simple demonstration invoice is posted, receives the next number with no gaps under simultaneous use, cannot be edited afterwards, and is refused when dated in a closed period.

**Why here and not earlier:** nothing before the first financial module needs these, and they are safest built immediately before their first real user.

### Phase 8. Enterprise readiness and scale (about 6–10 weeks, plus the organisational track)

Each item is built when its trigger arrives, which may be earlier than this phase:

**Build:** corporate single sign-on and user provisioning through the self-service portal (first enterprise prospect) · tenant approval for staff access · audit log export · network allow-lists · the dedicated-database option and the tooling to move a tenant between databases (first tenant near 50 GB, or first buyer) · the North American region (first NA customer; possible any time after phase 3) · **the staff script sandbox** (first tier-3 customer whose need cannot be met by formulas, workflows and connectors) · rollouts in waves and portable change sets (when applying upgrades tenant by tenant becomes slow) · pre-computed totals and the read-only reporting copy (first record type past the threshold) · promotion of a very large record type to its own table.

**Shown at the end:** a demo tenant is moved to its own database while in use. A user signs in through a real corporate identity system and is removed automatically when deactivated there. A synthetic 5,000-tenant load test meets the response-time targets.

### Phase 9 onward. Modules

Invoicing (with the e-invoicing provider and the sales-tax connection), then inventory, purchasing, accounting. Each module is a package: record types, blocks, workflows, print templates and, only where the law or volume demands it, strictly typed tables. Country packs for tax and e-invoice formats are added per market.

---

## The organisational track (runs beside the phases)

| When | What |
| --- | --- |
| Before phase 0 ends | Company accounts protected by hardware keys; password manager; written break-glass procedure; a security engineer chosen for the phase 1 review |
| End of phase 1 | First paid human security review |
| Before the first paying tenant (phase 4) | Terms, privacy notice, data-processing agreement, subprocessor list; penetration test and second human review; incident response plan; cyber insurance considered |
| During phases 5–7 | Core security policies; vendor reviews; a standing arrangement with an independent reviewer for changes to isolation, sign-in and permissions (the "second person" auditors expect) |
| With phase 8 | Start the SOC 2 process with a compliance-automation tool; accessibility conformance report; ISO 27001 afterwards if buyers ask |

---

## What waits for v2

| Item | Why it waits | What v1 already does for it |
| --- | --- | --- |
| Offline and weak-connection use | A substantial project of its own; needs field experience first | Repeat-safe commands, version-based merging, one browser data package. Nothing in v1 has to be undone (decision 013) |
| Portals for tenants' customers and suppliers; public links | A second audience and security surface | Per-hostname sites, signed file links, a permission model that admits tenant-only external users |
| Changes appearing within a second (held-open connection) | Polling is acceptable to the owner | The change feed is the same; only the transport changes |
| Sharing a single record with a named person; deny rules | Complicates "why can they see this?" | Room left in the model |
| A configurable control plane (staff console screens built from blocks) | Few users, rare changes, platform-wide powers | Tenant zero's own workspace and all client apps are configurable; the console is hand-built (decision 011) |
| Tenant-branded sign-in screens for non-passkey methods | More security-critical screens of our own | Tenant-branded welcome page; one sign-in page for all (decision 014) |
| Marketing email; reading incoming email | Consent and deliverability work | Outbox and adapter exist |
| A separate analytics database; a dedicated search engine | Not needed until measured triggers | Both fed from the outbox when added |
| A test copy ("sandbox") of a tenant's app | Useful for tier 3, not essential | Releases and tenant copy tooling exist |
| A continuously running standby region | Doubles infrastructure cost | Independent backups and a rehearsed manual procedure |
| Tenant-written scripts or block types | Would need a browser-side sandbox and a review process | Deliberately not planned |
| Native mobile apps | Excluded by the brief | — |

---

## Rules for staying on course

1. No phase starts until the previous phase's proof passes.
2. Anything on the stop list in `CLAUDE.md` (new vendor, change to isolation or permissions, destructive migration) needs the owner's explicit yes.
3. New ideas go to a backlog and are sorted into one of the six extension points or "needs core work" before being scheduled.
4. After each phase: update the cost figures from real bills, re-estimate the remaining phases, and review `RISKS.md` and `OPEN_QUESTIONS.md`.
5. **The cut list, used if phase 1 runs past twice its upper estimate.** In this order: drop Arabic from phase 2 (keep the right-to-left foundations); drop custom domains from phase 3 (subdomains only at launch); drop push notifications and the calendar block from phase 4; launch tier 1 in one region only. The four foundations tested in phase 1 are never cut.
