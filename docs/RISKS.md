# Risks

Prepared 5 December 2026.

## Summary in plain language

These are the ten things most likely to hurt the project, in order of seriousness, each with what is being done about it. The first three are about the project itself (too much scope for one person, nobody able to read the code, and the consequences of a data leak). The rest are about specific design choices and vendors.

After the ten risks come two further lists: **requirements that cannot be met exactly as written**, with what is offered instead, and **what the independent review found**, including what was deliberately left unchanged.

---

## The ten largest risks

### 1. The scope is larger than one person can build and verify

**What could happen.** The wish list matches products built by large teams over years. The project stalls half-built, or grows wide and shallow with nothing finished enough to sell.

**Mitigation.** A fixed build order in which each phase is shown working and, from phase 4, sellable (`ROADMAP.md`). A small core with six named extension points, so breadth is added as configuration rather than core work (decision 010). Everything that is not the product is bought. A backlog rule: new ideas are sorted, not started. Re-estimate after phase 1, which exists partly to measure the real pace.

**Early warning.** Phase 1 takes more than twice its estimate; phases start before the previous proof passes.

### 2. Nobody reads the code, so defects can hide

**What could happen.** Code written by an AI assistant passes its own tests but is wrong in ways the tests did not think of. Over time the codebase drifts from the design.

**Mitigation.** Rules that machines check on every change (import boundaries, one database access path, no vendor code outside adapters). Tests that are themselves tested by deliberately breaking the code. Generated test cases compared with simple reference implementations for the core engines. An independent AI review of every change by a session that did not write it. Preview links, recorded walk-throughs and a one-page proof report for the owner (decision 026). A paid, periodic review by an experienced engineer is recommended from phase 4 and is required anyway for SOC 2 (risk 9).

**Early warning.** Rising numbers of defects found by users rather than by checks; the builder and the reviewer disagreeing often.

### 3. One tenant sees another tenant's data

**What could happen.** A single incident of this kind can end a business that sells to companies.

**Mitigation.** Two independent barriers: one access function and database row-level security that returns nothing when no tenant is set. Tenant label inside every key, so rows cannot reference across tenants. Four kinds of automated attack on every change (decision 006). Things that could carry data sideways are designed not to: the change feed carries identifiers only, the cache is per user and hostname, the AI works only through the user's own permissions, search and reports stay inside the same database, files are fetched only through per-request links.

**Residual risk.** A fully compromised API server could set any tenant label, because the application chooses it. This is limited by least-privilege credentials, cells that accept traffic only from the front door, dependency controls and audit, and it is the first subject for the external penetration test.

### 4. The custom-data storage design does not hold at scale

**What could happen.** The shared `records` table with flexible documents becomes slow for large tenants, or tenants hit the limit on indexed fields, and changing the storage means touching everything.

**Mitigation.** Everything reads and writes through the record engine, which maps each field to where it physically lives; the physical form can change per record type without the rest noticing. Indexed "slot" columns, a guard that refuses unindexed queries on large types, long text kept apart, promotion of very large types to real tables, dedicated databases for the largest tenants (decisions 007, 008). A synthetic worst-case tenant is part of the load tests before each scale milestone.

**Early warning.** Tenants reaching 26 indexed fields on one type; list queries on large types missing the response-time budget.

### 5. The local cache shows data it should not, or the wrong data

**What could happen.** A user whose permission was removed still sees cached records. Two people's edits overwrite each other. A stale screen leads to a wrong business decision.

**Mitigation.** The device holds only what the server sent to that user; a permissions counter purges it when anything about the user's rights changes; the server enforces every request regardless. Version numbers with field-level merging; clashes are shown, not hidden. Financial postings are never shown as done until the server confirms (decision 013). End-to-end tests revoke a permission mid-session and check the data is gone.

**Residual risk.** Up to one checking interval (15–60 seconds) during which an idle screen still shows data sent before a permission was removed. Tenants needing stricter behaviour can switch off on-device storage and shorten sessions.

### 6. A vendor fails, changes its terms or raises prices

**What could happen.** Several vendors in this design are young or in motion: Neon was bought by Databricks and retired three extensions during 2026; Render and WorkOS are private companies; Cloudflare's SaaS-domain product has Enterprise-only features this design avoids but might later need.

**Mitigation.** Every vendor behind an adapter; only standard PostgreSQL features; standard containers; independent nightly backups in a separate account; tenants' DNS records pointing at names the platform owns, so a change of provider does not involve them. A written exit path for each vendor (`STACK.md`); the database exit doubles as the disaster-recovery procedure and is rehearsed twice a year.

**Residual risk.** Leaving the sign-in vendor is the costliest exit: every corporate single sign-on connection must be recreated with the customer's IT team, and users register passkeys again.

### 7. Availability and recovery fall short of what large customers expect

**What could happen.** The platform depends on a chain of vendors (front door, servers, database, sign-in). If any link is down, some or all users are affected. Recovery from the loss of a whole region is manual and could take a day.

**Mitigation.** People already signed in keep working when the sign-in service or control plane is down. Code rollback in one click; database restore to any moment in the last 7–30 days; monthly automated restore tests. A public status page. Honest targets: 99.9 % as a design goal, and no contractual promise above 99.5 % until a year of measurements exists (decision 025).

**Residual risk.** No standby region in v1. A customer that needs recovery within minutes of a regional failure needs a standby for its cell, at roughly double that cell's cost.

### 8. Variable costs outrun revenue

**What could happen.** AI usage, single sign-on connections, dedicated databases and constant "what changed?" checks cost more than plans bring in. One heavy tenant consumes far more than it pays for.

**Mitigation.** Every one of these is metered per tenant from the start and tied to plan limits (decisions 019, 023). The checking frequency drops when the user is idle, and a cheaper transport is ready when the cost passes a set threshold (decision 013). The usage dashboard shows cost against revenue per tenant (`COSTS.md`).

**Early warning.** AI cost per tenant above its allowance for several months; the edge-request line growing faster than users.

### 9. Compliance is needed to sell to large companies, and software alone does not provide it

**What could happen.** A large prospect asks for a SOC 2 report, a penetration-test summary, a data-processing agreement, or EU-only data handling, and the deal stalls. Auditors also expect every change to be approved by someone other than its author, which a company of one cannot satisfy.

**Mitigation.** The controls are designed in from day one: audit logs, access control, encryption, tested backups, per-tenant export and deletion. The organisational work is listed and scheduled (decision 025, `ROADMAP.md`): documents and a penetration test before the first paying tenant; an independent reviewer; the audit process from phase 8.

**Residual risk.** Sign-in data is processed in the United States by the chosen vendor, and requests are decrypted at the nearest edge location, which may be outside the EU. Both are common practice and can be changed (see "not met literally" below), but some EU buyers will ask.

### 10. Configuration grows into something nobody can reason about

**What could happen.** With layers, overrides, per-role profiles, formulas, workflows and scripts, a tenant's app becomes hard to understand and upgrades produce long lists of conflicts. Staff scripts turn into unreviewed custom software for each client.

**Mitigation.** Tier 1 tenants have no overrides, so their upgrades are always clean. Overrides are small and attached to permanent identifiers; upgrade previews show exactly what will change; any release can be rolled back (decision 009). The "why can this user see this?" tool for permissions. Scripts are versioned, logged, limited, can only use the public API, and are reserved for staff (decision 018). A rule of thumb for staff: if the same script is needed for a third client, it becomes a block type, workflow step or connector.

**Early warning.** Upgrade previews with many warnings per tenant; the number of scripts growing faster than the number of tier-3 tenants.

---

## Requirements that cannot be met exactly as written

| Requirement in the brief | What is not possible | What is offered instead |
| --- | --- | --- |
| "Everything is configurable … without limits" (2.4; Part 4 point 3) | A system configurable without limit is a programming language. | Six named extension points with stated limits, plus a plain list of what still needs core work (decision 010). |
| "Tax modules that handle everything for the tenant" (2.7) | No ERP can register a company with tax authorities or carry the legal responsibility for its returns; US sales-tax content and e-invoice networks need outside services. | Tax calculation, valid invoices, e-invoice creation and delivery through a provider, and figures prepared for returns. Filing stays with the tenant or its accountant (decision 024). |
| "Installable PWA on all platforms and devices" (2.8) | Firefox on desktop does not install web apps. On iPhone and iPad, installation is a manual "Add to Home Screen", and push notifications work only after that. | Installable on Chrome, Edge and Safari on desktop, on Android, and on iPhone/iPad as described; the app works in a normal tab everywhere (decision 002). |
| Custom domain "erp.acme.com" for any client domain (2.3) | The bare root of a domain (`acme.com`) and wildcard client domains need the front-door vendor's Enterprise plan. | Any subdomain of the client's domain, on self-serve pricing. Root domains if an Enterprise contract is bought (decision 015). |
| Branded login on the tenant's own address, with every strong method (2.3, 2.9) | Passkeys are tied to one web address by the web standard; they cannot be offered on thousands of client domains. | A tenant-branded welcome page, then sign-in on one central address showing the platform's name for the passkey step, then back to the tenant's address (decision 014). |
| "Each tenant sets its own policy for … required methods" (Part 3, assumption 4) | Password strength rules are one platform-wide setting at the chosen vendor. | Tenants choose allowed methods, two-factor, single sign-on and session length; those wanting stricter rules than the platform's strong default disable passwords. |
| Data "hosted in the EU by default" (Part 3, assumption 2) | Business data is stored and processed in the EU. Not everything else is: sign-in data is processed in the US; requests are decrypted at the nearest edge location; error reports and usage counts are in the EU but AI requests for NA tenants are in the US. Canada has no region at the chosen database host. | A precise statement for the data-processing agreement of what is where. Options at extra cost: Enterprise data localisation at the front door; the self-run sign-in exit path; a dedicated database on AWS for a tenant that needs Canada (`OPEN_QUESTIONS.md`). |
| "Feels instant … should not wait on loading" (2.8) | Screens never visited before, searches and filters over large data, reports and financial postings need the server. | Visited screens open from the device in under 100 ms; likely next screens are fetched ahead; server work has stated time budgets and shows progress (decisions 013, 025). |
| "Reliable … with thousands of tenants" (2.8) | No uptime figure can be guaranteed across a chain of vendors on self-serve plans. | Design target 99.9 %, measured and published; recovery targets stated; a standby region as a later, priced option (decision 025). |

---

## Independent review: findings and what was done

The brief requires a review by a separate reviewer that had not seen the reasoning behind these documents. Its findings, the changes made, and what was left unchanged are recorded in `decisions/027-independent-review.md`.
