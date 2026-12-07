# Risks

Prepared 5 December 2026; revised the same day after the independent review (`decisions/027-independent-review.md`).

## Summary in plain language

These are the ten things most likely to hurt the project, in order of seriousness, each with what is being done about it. The first three are about the project itself (too much scope for one person, nobody able to read the code, and the consequences of a data leak or a stolen account). The rest are about specific design choices and vendors.

After the ten risks come two further lists: **requirements that cannot be met exactly as written**, with what is offered instead, and a pointer to **what the independent review found**, including what was deliberately left unchanged.

---

## The ten largest risks

### 1. The scope is larger than one person can build and verify

**What could happen.** The wish list matches products built by large teams over years. The project stalls half-built, or grows wide and shallow with nothing finished enough to sell.

**Mitigation.** A fixed build order in which each phase is shown working and, from phase 4, sellable (`ROADMAP.md`). The largest single piece of work, the visual builder, comes **after** the first revenue; until then apps are configuration files written by Claude Code. A small core with six named extension points, so breadth is added as configuration rather than core work (decision 010). Everything that is not the product is bought. A backlog rule: new ideas are sorted, not started. A written cut list for the case that phase 1 overruns.

**Honest position.** The first sellable product is expected after roughly 9 to 15 months of focused work, and that range is itself a guess until phase 1 has measured the real pace.

**Early warning.** Phase 1 takes more than twice its upper estimate; phases start before the previous proof passes.

### 2. Nobody reads the code, so defects can hide

**What could happen.** Code written by an AI assistant passes its own tests but is wrong in ways the tests did not think of. Over time the codebase drifts from the design.

**Mitigation.** Rules that machines check on every change (import boundaries, one database access path, no vendor code outside adapters, no network call inside a database transaction). Tests that are themselves tested by deliberately breaking the code. Generated test cases compared with simple reference implementations for the core engines. An independent AI review of every change by a session that did not write it. Preview links, recorded walk-throughs and a one-page proof report for the owner (decision 026). The coding agent never holds production credentials; production changes only through the pipeline.

**What AI checks do not replace.** A human security engineer reviews tenancy, sign-in and permissions at the end of phase 1 and again, with a penetration test, before the first paying tenant. A standing reviewer for changes to those three areas is recommended from then on, and is required anyway for SOC 2 (risk 9).

**Early warning.** Rising numbers of defects found by users rather than by checks; the builder and the reviewer disagreeing often; a human review that finds a class of problem the automated suites had no test for.

### 3. One tenant sees another tenant's data, or an account is taken over

**What could happen.** A single incident of either kind can end a business that sells to companies.

**Mitigation: data.** Two independent barriers: one access function and database row-level security that returns nothing when no tenant is set. Tenant label inside every key, so rows cannot reference across tenants. Four separate database logins, so the job system, the staff console and the maintenance tools each reach only what they need; the staff console has no login to any tenant database at all. Job messages carry identifiers, never data. Six kinds of automated attack on every path to the data, including background jobs, emails, logs and caches, and an hourly check in production (decision 006). Nothing a signed-in user receives may be stored by a shared cache. Fields hidden from a role are also kept out of search, history, totals and field lists (decision 012).

**Mitigation: accounts.** Credentials are typed only on the sign-in vendor's page. The return to the tenant's address uses a published standard through a certified library. A company's single sign-on can open only that company's tenant and can never change a person's global account. Sessions are cookies that scripts cannot read; there are no tokens in the browser (decision 014).

**Residual risk.** A fully compromised API server could set any tenant label, because the application chooses it. This is limited by least-privilege credentials, regions that accept traffic only from the front door, dependency controls and audit, and it is the first subject for the human review and the penetration test. Tenant subdomains share one parent domain with the sign-in and staff addresses; this is mitigated but not removed (decision 015; `OPEN_QUESTIONS.md`, D6).

### 4. The custom-data storage design does not hold at scale

**What could happen.** The shared `record` table with flexible documents becomes slow for large tenants, or tenants hit the limit on indexed fields, and changing the storage means touching everything.

**Mitigation.** Everything reads and writes through the record engine, which maps each field to where it physically lives; the physical form can change per record type without the rest noticing. The table is split into 32 parts from the first day. Indexed "slot" columns, a guard that warns and then refuses unindexed queries on large types, long text kept apart, promotion of very large types to real tables, dedicated databases for the largest tenants (decisions 007, 008).

**Honest position.** The generic storage is expected to be comfortable up to roughly one to five million rows of one type per tenant, and not every combination of filters and sort orders is fast on large types. Both limits are stated to tenants. The figures are estimates until the phase 1 test with a synthetic shared database of 2,000 tenants replaces them; that test runs before anything else is built on the storage.

**Early warning.** Tenants reaching 26 indexed fields on one type; list queries on large types missing the response-time budget; the amount written per save over budget.

### 5. The local cache shows data it should not, or the wrong data

**What could happen.** A user whose permission was removed still sees cached records. Someone opens a laptop after its owner's account was closed. Two people's edits overwrite each other. A stale screen leads to a wrong business decision.

**Mitigation.** The device holds only what the server sent to that user. The saved copy is encrypted with a key the server hands out per sign-in, so it is unreadable without a valid session; the most sensitive fields are never saved to the device. A permissions counter purges the copy when anything about the user's rights changes; the server enforces every request regardless. Items the server reports as changed are fetched before they are shown. Version numbers with field-level merging; clashes are shown, not hidden. Financial postings are never shown as done until the server confirms (decision 013). End-to-end tests revoke a permission mid-session and check the data is gone.

**Residual risk.** Up to one checking interval (15–60 seconds) during which an idle screen still shows data sent before a permission was removed. Tenants needing stricter behaviour can switch off on-device storage and shorten sessions.

### 6. A vendor fails, changes its terms or raises prices; or a new tool version breaks

**What could happen.** Several vendors in this design are young or in motion: Neon was bought by Databricks and retired three extensions during 2026; Render and WorkOS are private companies; Cloudflare's SaaS-domain product has Enterprise-only features this design avoids but might later need. Separately, a brand-new major version of a programming tool can carry faults that a solo non-developer cannot diagnose.

**Mitigation.** Every vendor behind an adapter; only standard PostgreSQL features; standard containers; independent nightly backups in a separate account; tenants' DNS records pointing at names the platform owns, so a change of provider does not involve them. A written exit path for each vendor (`STACK.md`); the database exit doubles as the disaster-recovery procedure and is rehearsed. A six-month rule: no major version of a tool goes into production until it has been generally available for six months (decision 001).

**Residual risk.** Leaving the sign-in vendor is the costliest exit: every corporate single sign-on connection must be recreated with the customer's IT team, and users register passkeys again.

### 7. Availability and recovery fall short of what large customers expect

**What could happen.** The platform depends on a chain of vendors (front door, servers, database, sign-in). If any link is down, some or all users are affected. Recovery from the loss of a whole region is manual.

**Mitigation.** People already signed in keep working when the sign-in service or control plane is down. Code rollback in one click; database restore to any moment in the last 7–30 days, always side by side and never over live data; monthly automated restore tests. A public status page. Honest targets: **99.5 % as the design target at launch**, 99.9 % as a later goal once a year of measurements exists, and no contractual promise before that (decision 025).

**Residual risk.** No standby region in v1. Recovery from the loss of a region within 24 hours is a target that has **not been proven**; it is rehearsed at production size before the first enterprise contract or when a database passes 200 GB. A customer that needs recovery within minutes needs a standby, at roughly double the cost of the databases covered.

### 8. Variable costs outrun revenue

**What could happen.** AI usage, single sign-on connections, dedicated databases and constant "what changed?" checks cost more than plans bring in. One heavy tenant consumes far more than it pays for. The cost of one AI answer is uncertain by a factor of four.

**Mitigation.** Every one of these is metered per tenant from the start and tied to plan limits (decisions 019, 023). The checking frequency drops when the user is idle, and a cheaper transport is ready when the cost passes a set threshold (decision 013). The usage dashboard shows cost against revenue per tenant (`COSTS.md`). People-and-compliance costs are listed separately so they are not forgotten.

**Early warning.** AI cost per tenant above its allowance for several months; the edge-request line growing faster than users; database growth per tenant above the phase 1 measurement.

### 9. Compliance is needed to sell to large companies, and software alone does not provide it

**What could happen.** A large prospect asks for a SOC 2 report, a penetration-test summary, a data-processing agreement, or EU-only data handling, and the deal stalls. Auditors also expect every change to be approved by someone other than its author, which a company of one cannot satisfy.

**Mitigation.** The controls are designed in from day one: audit logs, access control, encryption, tested backups, export and deletion per tenant, erasure of one person's data without destroying history. The organisational work is listed and scheduled (decision 025, `ROADMAP.md`): documents and a penetration test before the first paying tenant; an independent reviewer; the audit process from phase 8.

**Residual risk.** Sign-in data is processed in the United States by the chosen vendor, and requests are decrypted at the nearest edge location, which may be outside the EU. Both are common practice and can be changed (see "not met literally" below), but some EU buyers will ask.

### 10. Configuration grows into something nobody can reason about

**What could happen.** With layers, overrides, per-role profiles, formulas, workflows and scripts, a tenant's app becomes hard to understand and upgrades produce long lists of conflicts. A tenant admin uses the builder to give themselves, or a workflow, more power than they hold. Staff scripts turn into unreviewed custom software for each client.

**Mitigation.** Three layers only (platform, package, tenant). Tier 1 tenants have no overrides, so their upgrades are always clean. Overrides are small and attached to permanent identifiers; upgrade previews show exactly what will change; any release can be rolled back, with a warning when a rollback would loosen security (decision 009). The rule "you may only delegate what you hold" for roles, workflows and scripts; builder rights split into five separate permissions (decision 012). The "why can this user see this?" tool. Scripts are built only when a customer needs them, are versioned, logged, limited, can only use the public API, need a second approval to publish, and are reserved for staff (decision 018). A rule of thumb for staff: if the same script is needed for a third client, it becomes a block type, workflow step or connector.

**Early warning.** Upgrade previews with many warnings per tenant; the number of scripts growing faster than the number of tier-3 tenants.

---

## Requirements that cannot be met exactly as written

| Requirement in the brief | What is not possible | What is offered instead |
| --- | --- | --- |
| "Everything is configurable … without limits" (2.4; Part 4 point 3) | A system configurable without limit is a programming language. | Six named extension points with stated limits, plus a plain list of what still needs core work (decision 010). |
| The admin app is configurable like the client app (2.4) | Building the staff console (tenants, billing, rollouts, operations) from the same blocks would put platform-wide powers behind the configuration engine, for screens that few people use and that rarely change. | The owner's own company workspace (tenant zero) and every client app are fully configurable. The staff console's own screens are hand-built in v1 (decision 011). |
| Staff "build each page block by block" from the admin app (2.4) | Not impossible, but not first: building the visual builder before any revenue is the largest schedule risk. | Until roadmap phase 5, apps are the same configuration, written as files by Claude Code and published with a tool. Tier 1 does not need the builder. |
| "Draft and publish, preview before deploy, rollback" (2.5) | A publish or rollback that needs existing data to be copied or checked (a field newly marked indexed, a new uniqueness rule, a changed stored formula) cannot take effect at once on large data. | Most publishes and rollbacks are a switch that takes effect at once. The rest say so, run a background job first, and go live when it finishes (decision 009). |
| "Tax modules that handle everything for the tenant" (2.7) | No ERP can register a company with tax authorities or carry the legal responsibility for its returns; US sales-tax content and e-invoice networks need outside services. | Tax calculation, valid invoices, e-invoice creation and delivery through a provider, and figures prepared for returns. Filing stays with the tenant or its accountant (decision 024). |
| "Installable PWA on all platforms and devices" (2.8) | Firefox on desktop does not install web apps. On iPhone and iPad, installation is a manual "Add to Home Screen", and push notifications work only after that. | Installable on Chrome, Edge and Safari on desktop, on Android, and on iPhone/iPad as described; the app works in a normal tab everywhere (decision 002). |
| Custom domain "erp.acme.com" for any client domain (2.3) | The bare root of a domain (`acme.com`) and wildcard client domains need the front-door vendor's Enterprise plan. | Any subdomain of the client's domain, on self-serve pricing. Root domains if an Enterprise contract is bought (decision 015). |
| Branded login on the tenant's own address, with every strong method (2.3, 2.9) | Passkeys are tied to one web address by the web standard; they cannot be offered on thousands of client domains. For the other methods, tenant-branded credential screens are possible but would be security-critical screens of our own. | A tenant-branded welcome page, then one sign-in page showing the platform's name for every method, then back to the tenant's address (decision 014). Tenant-branded screens for non-passkey methods can be added later (`OPEN_QUESTIONS.md`, C7). |
| "Each tenant sets its own policy for … required methods" (Part 3, assumption 4) | Password strength rules are one platform-wide setting at the chosen vendor. | Tenants choose allowed methods, two-factor, single sign-on and session length; those wanting stricter rules than the platform's strong default disable passwords. |
| Data "hosted in the EU by default" (Part 3, assumption 2) | Business data is stored and processed in the EU. Not everything else is: sign-in data is processed in the US; requests are decrypted at the nearest edge location; error reports and usage counts are in the EU but AI requests for NA tenants are in the US. Canada has no region at the chosen database host. | A precise statement for the data-processing agreement of what is where. Options at extra cost: Enterprise data localisation at the front door; the self-run sign-in exit path; a dedicated database on AWS for a tenant that needs Canada (`OPEN_QUESTIONS.md`). |
| "Feels instant … should not wait on loading" (2.8) | Screens never visited before, searches and filters over large data, reports and financial postings need the server. A returning user's saved data appears after one short server call, because it is encrypted. | Visited screens open from the device in under 100 ms within a session; likely next screens are fetched ahead; server work has stated time budgets and shows progress (decisions 013, 025). |
| "Push a change … to many templates or many tenants and users at once" (2.5) | Possible, but the full machinery (staged waves, portable change sets applied across different templates) is not needed for the first hundreds of tenants. | From phase 3: a new package version applied to a chosen list of tenants, tenant zero first, with rollback per tenant. Waves and change sets in phase 8 (decision 009). |
| "Reliable … with thousands of tenants" (2.8) | No uptime figure can be guaranteed across a chain of vendors on self-serve plans. | Design target 99.5 % at launch, measured and published; recovery targets stated, with the regional one marked unproven until rehearsed; a standby region as a later, priced option (decision 025). |
| "Entirely new record types", with no size limit stated (2.4; Part 4 point 5) | Flexible storage has a ceiling: roughly one to five million rows of one type per tenant, and not every filter-and-sort combination is fast on large types. | Above the ceiling staff promote the type to its own table, typically on a dedicated database (decision 007). |

---

## Independent review: findings and what was done

The brief requires a review by a separate reviewer that had not seen the reasoning behind these documents. It returned 46 findings, five of them critical, and its verdict on the first draft was that it should not be built as specified. The findings, the changes made, and what was left unchanged and why are recorded in `decisions/027-independent-review.md`.
