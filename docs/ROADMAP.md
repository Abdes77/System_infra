# Roadmap

Prepared 5 December 2026.

## Summary in plain language

The work is cut into phases. Each phase ends with something that can be **shown working**, and from phase 4 onward each one makes the product **sellable to a wider group of customers**.

- **Phases 0–1** prove the foundations with the thinnest possible working app: two tenants, one screen, real isolation, real permissions.
- **Phases 2–3** build the engine that turns configuration into apps, the staff console, and paid self-service signup.
- **Phase 4** adds the first business module, CRM. **This is the first sellable product** (tier 1: standard app, self-service).
- **Phase 5** lets tenants customize their own app (tier 2). **Phase 6** gives staff scripts, integrations and AI (tier 3).
- **Phase 7** lays the financial foundations. **Phase 8** adds what large companies ask for. After that, growth comes from new modules, block types and templates.

**What is realistic** (brief, Part 4 point 12). The full wish list describes a product class (configurable ERP platforms) that established vendors built with large teams over many years. One person with Claude Code cannot match that breadth quickly, and this plan does not pretend to. What makes it reachable is the order: a small, well-tested core; one module that sells; then breadth added mostly as configuration. Expect a solid core and a sellable CRM in roughly the first six to nine months of focused work, self-customization and AI in the months after, and financial modules in the second year. Early features will be thinner than those of incumbents. The limiting factor is not how fast code is written but how much one person can verify, which is why every phase ends in automated proof.

**The time ranges below are planning estimates, not promises.** Phase 1 is deliberately designed to measure the real pace; re-estimate everything after it.

---

## Buy, don't build

| Bought | From | Why |
| --- | --- | --- |
| Storing passwords and passkeys, corporate single sign-on, user provisioning | WorkOS | A subtle mistake here exposes everything |
| Card payments, subscriptions, tax calculation on the owner's own sales | Stripe | Regulated and heavily specialised |
| Certificates and custom domains, firewall | Cloudflare | Thousands of certificates, renewed automatically |
| Servers and database operation | Render, Neon | No machines to look after |
| Email delivery, file storage, virus scanning | AWS | Deliverability and scale |
| AI models | Anthropic (through AWS for the EU) | — |
| Monitoring, status page, alerts | Sentry, Better Stack | — |
| US and Canadian sales-tax rates and rules (when invoicing is built) | A tax service connected by each tenant | Thousands of changing jurisdictions |
| E-invoice network access (when invoicing is built) | One e-invoicing provider | Certification and country formats |
| Compliance tooling, audits, penetration tests, legal documents | Specialist firms | Cannot be done by software |

**Built in-house, because it is the product:** the configuration engine, record engine, permission engine, block system and builder, formula language, workflow interpreter.

---

## Phases

Each phase lists what is built, what the owner can see at the end, and the proof that must pass. "Proof" always includes the standing checks: `pnpm verify` green, the isolation suite, the permission matrix, a preview link and the one-page proof report (decision 026).

### Phase 0. Ground work (about 1–2 weeks)

**Build:** the repository with its rules file (`CLAUDE.md`), the single verify command, the delivery pipeline, the four environments, infrastructure described in files. Open the vendor accounts, protect each with hardware security keys, register the domains (main, mail fallback, file downloads). Ask Amazon for permission to send email in production now, because approval takes days.

**Shown at the end:** a placeholder app reachable on a real address, deployed automatically after a change, with a preview link for a pull request and a proof report.

### Phase 1. The thin end-to-end slice (about 4–6 weeks)

One narrow path through every hard decision, each in its simplest form.

**Build:** sign-in by email code through the central sign-in address · two demo tenants on subdomains · the tenant-locked database access (`withTenant`) and row-level security · one record type ("Contact") defined as configuration, stored in the generic records table · the record engine: create, read, update, delete, list with filter, sort and paging · the permission engine with two roles, one row rule ("own records only") and one hidden field · a page described as configuration and drawn by the runtime, with three block types (list, form, KPI) · the browser data layer: local copy, instant save, change feed · the public API description generated from the code · record history · the worker and outbox doing one job.

**Not yet:** any builder screens. Configuration is loaded from files.

**Shown at the end:** the owner signs in as two people in two tenants in two browser windows, sees different data and different fields, edits a contact in one window and watches it appear in the other within 15 seconds.

**Proof:** isolation suite and permission matrix exist and pass; mutation testing shows the tests catch a removed tenant filter; first-load and response-time budgets are measured.

**Why this first:** it tests the four decisions that are most expensive to change (tenancy, custom data storage, permission enforcement, client sync) before anything is built on them, and it reveals the real working pace.

### Phase 2. The configuration engine and builder (about 6–9 weeks)

**Build:** configuration objects, layers, drafts, publish, numbered releases, rollback · navigation of any depth; pages as full page, sub-page, drawer and modal · record types and fields created in the app, including custom types · formulas for computed fields, validation and conditional display · the builder: outline, settings forms generated from each block's schema, live preview · roles editor and the "why can this user see this?" tool · app profiles per role · themes and tenant branding · translations, with Arabic and right-to-left · block set: list, record detail, form, KPI, chart, text, tabs/side-menu container, button, filter bar · **ERP core, part A** (the pieces that shape every record): legal entities, org units, the money type and currencies with exchange rates, numbering schemes, attachments and comments.

**Shown at the end:** in the staff app, a small working app is built from nothing without code, published, changed, and rolled back. The same app is shown in Arabic.

**Proof:** generated tests of the layer merge; stored-settings compatibility test; end-to-end tests in English and Arabic; accessibility checks.

### Phase 3. Control plane, billing and self-service (about 5–7 weeks)

**Build:** the staff console: tenant list and lifecycle, staff roles, time-limited access grants and impersonation with audit · packages and templates; deploying a template to a new tenant · Stripe: plans, subscriptions, tax on the owner's sales, entitlements, metering of seats, API calls and storage · self-service signup → payment → tenant created from a template with no staff involved · non-payment rules: private banner for the billing contact, emails, grace period, suspension, staff overrides · all sign-in methods (passkeys, authenticator app, Google/Microsoft), tenant sign-in policies, the separate staff sign-in · custom domains in self-service · usage dashboards and the Operations page · independent nightly backups and the automated restore test · the public status page.

**Shown at the end:** a stranger signs up, pays with a test card and is working in their own app on their own subdomain in under two minutes. Staff see the tenant, its usage and its bill. A simulated failed payment walks through the whole non-payment sequence.

**Proof:** the admin code is absent from the client app's files (bundle scan); a tenant session is refused by the staff API and the reverse; restore test passes.

### Phase 4. The CRM module: first sellable product (about 5–7 weeks)

**Build:** CRM as a package of configuration and blocks: companies, contacts, leads, deals, activities; pipeline board, calendar and timeline blocks · import and export · search · notifications in the app, by email and by push · email from the tenant's own domain, with the fallback sender · print templates and PDF (quotes) · reports with PDF export · installable app on phones and desktops · load test with a synthetic 1,000-tenant data set.

**Outside the software, before launch:** terms of service, privacy notice, data-processing agreement, subprocessor list; an external penetration test; a first accessibility review.

**Shown at the end:** a complete, standard CRM that a small company can sign up for, pay for and use on a phone. **Tier 1 is on sale.**

### Phase 5. Tenant self-customization: tier 2 (about 4–6 weeks)

**Build:** the builder inside the client app for tenant admins, limited by plan · tenant overrides that survive upgrades · upgrade preview with the three-way comparison; rollouts in waves; change sets applied to many tenants · workflows and approval chains with a visual editor · saved queries as data sources · print template editor · API keys, webhooks and API documentation for tenants.

**Shown at the end:** a tenant admin adds a field, a page and an approval step to their own app. Staff then push a template improvement to fifty demo tenants, see the preview report, apply it in two waves and roll one tenant back. The tenant's own changes are intact.

### Phase 6. Staff toolkit and AI: tier 3 (about 4–6 weeks)

**Build:** staff scripts in the separate sandbox, with versions, secrets and run logs · HTTP connectors and scheduled integrations · the AI chat block over the tenant's data, actions with confirmation, AI help for builders · AI usage metering and plan limits · the AI evaluation set, including permission and planted-instruction tests.

**Shown at the end:** staff write a small script that brings in data from an outside system and shows it in a list block. A sales rep asks the AI about their pipeline and gets an answer that excludes what their role may not see; the same question as a manager shows more.

### Phase 7. Financial foundations: ERP core, part B (about 6–8 weeks)

**Build:** the draft → posted → reversed document lifecycle, enforced by the database · gap-free numbering · period locking · the tamper-evident audit chain · the tax interface with EU VAT rules and VAT-number checks · the framework for strictly typed financial tables with custom fields · stored, unalterable PDFs of posted documents.

**Shown at the end:** a simple demonstration invoice is posted, receives the next number with no gaps under simultaneous use, cannot be edited afterwards, and is refused when dated in a closed period.

**Why here and not earlier:** nothing before the first financial module needs these, and they are safest built immediately before their first real user.

### Phase 8. Enterprise readiness and scale (about 4–6 weeks, plus the organisational track)

**Build:** corporate single sign-on and user provisioning through the self-service portal · tenant approval for staff access · audit log export · network allow-lists · the dedicated-database option and the tooling to move a tenant between cells · the North American cell (can be brought forward to any point after phase 3 when the first NA customer appears) · the scale measures when their triggers are reached: indexed slot columns and the large-table guard, pre-computed totals, the read-only reporting copy.

**Shown at the end:** a demo tenant is moved to its own database while in use. A user signs in through a real corporate identity system and is removed automatically when deactivated there. A synthetic 5,000-tenant load test meets the response-time targets.

### Phase 9 onward. Modules

Invoicing (with the e-invoicing provider and the sales-tax connection), then inventory, purchasing, accounting. Each module is a package: record types, blocks, workflows, print templates and, only where the law or volume demands it, strictly typed tables. Country packs for tax and e-invoice formats are added per market.

---

## The organisational track (runs beside the phases)

| When | What |
| --- | --- |
| Before phase 0 ends | Company accounts protected by hardware keys; password manager; written break-glass procedure |
| Before the first paying tenant (phase 4) | Terms, privacy notice, data-processing agreement, subprocessor list; penetration test; incident response plan; cyber insurance considered |
| During phases 5–7 | Core security policies; vendor reviews; engage an independent reviewer for changes (the "second person" auditors expect) |
| With phase 8 | Start the SOC 2 process with a compliance-automation tool; accessibility conformance report; ISO 27001 afterwards if buyers ask |

---

## What waits for v2

| Item | Why it waits | What v1 already does for it |
| --- | --- | --- |
| Offline and weak-connection use | Large; needs field experience first | Repeat-safe commands, version-based merging, one browser data package (decision 013) |
| Portals for tenants' customers and suppliers; public links | A second audience and security surface | Per-hostname sites, signed file links, a permission model that admits external users |
| Changes appearing within a second (held-open connection) | Polling is acceptable to the owner | The change feed is the same; only the transport changes |
| Sharing a single record with a named person; deny rules | Complicates "why can they see this?" | Room left in the model |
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
