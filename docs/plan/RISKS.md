# Risks

Prepared 5 December 2026, before the MVP was built; revised the same day after the independent review (`docs/plan/decisions/027-independent-review.md`), and on 7 December 2026 for the situation after the MVP and the owner's answers.

**Status.** This document belongs to the target design in `docs/plan/`. What is built is described by `docs/ARCHITECTURE.md` and the contracts in `docs/contracts/`; where they differ from this document for something already built, the built version stands unless `docs/plan/ROADMAP.md` says it changes. Group IDs (S1 to S10, F1 to F18, L1 and L2, M1 to M5, V1 and V2) are the roadmap's work groups. Security findings are written with a hyphen (F-01, F-02 and so on): they are the findings of `docs/security/findings.json`, not roadmap groups.

## Summary in plain language

These are the ten things most likely to hurt the project now that the MVP is built, in order of seriousness, each with what is being done about it. The first four are about the project itself: too much left to build for one person, nobody able to read the code, no person reviewing security, and the consequences of a data leak or a stolen account. The rest are about specific design choices and vendors.

What changed since the first version:

- The MVP is built and measured, so the risks of building the first product are behind us: the sellable CRM, the builder, billing and the staff app exist (`docs/BUILD_REPORT.md`).
- The owner decided that no person reviews the code or its security (`docs/REQUIREMENTS.md` sections 1 and 12). That is now a risk of its own (risk 3).
- The copy of data on the device is not built yet (F17), so its risk is folded into risk 4 until then.
- Before launch, findings F-01 and F-02 are fixed, the shared index table for filtered fields is added, and the failing accessibility scans are made to pass (`docs/HUMAN_TODO.md` section 1; `docs/DECISIONS.md`, `OWNER:` lines). The roadmap adds two items before the first paying customer: a read-only stage before the full lock when a customer has not paid, and one timed restore on the hosted database (`docs/plan/ROADMAP.md`).

After the ten risks come two further lists: **requirements that cannot be met exactly as written**, with what is offered instead, and a pointer to **what the independent review found**.

---

## The ten largest risks

### 1. What is left is larger than one person can build and verify

**What could happen.** The full wish list matches products built by large teams over years. What is left after the MVP is about 152,000 lines of code plus about 108,000 lines of tests, roughly four times the MVP's size (`docs/plan/ROADMAP.md`). The project grows wide and shallow, with nothing finished enough to sell to the next group of customers, or later work slows down because it changes existing data and running tenants.

**Mitigation.** The MVP proves the core: tenants, records, permissions, configuration in layers, the builder, billing and the staff app, built in 108 steps with every requirement proven by a command. The rest is cut into groups, each with a trigger (the moment it becomes necessary) and a suggested order: the background job system (S2) first, and early the three items that get more expensive every month they wait (S1, F1, F9). A small core with six named extension points, so breadth is added as configuration rather than core work (decision 010). Managed services for everything that is not the product. A backlog rule: new ideas are sorted into a group, not started.

**Honest position.** The estimates carry a margin of about ±30 %, and later work goes slower per line than the MVP did, because more of it changes running tenants and needs review.

**Early warning.** A group taking more than twice its estimate; a group started before the groups it needs are proven; a trigger reached (for example about 100 active tenants, the trigger of S3 and S4) with its group not built.

### 2. Nobody reads the code, so defects can hide

**What could happen.** Code written by an AI assistant passes its own tests but is wrong in ways the tests did not think of. Over time the codebase drifts from the design.

**Mitigation.** Rules that machines check on every change (`pnpm verify`): import boundaries, one database access path, no vendor code outside adapters, no staff code in the client app's built files, a migration checker, licence checks. Contract tests for tenancy, records, permissions and configuration that build steps may not change. Tests that are themselves tested by deliberately breaking the code (built: the isolation suite goes red on three planted leaks). Generated test cases compared with simple reference implementations for the core engines (built: 737 permission cases). An independent review of every change by a Claude session that did not write it. Preview links, recorded walk-throughs and a one-page proof report for the owner (decision 026). The coding agent never holds production credentials; production changes only through the pipeline.

**Early warning.** Rising numbers of defects found by users rather than by checks; the builder and the reviewer disagreeing often; a reading that gets worse between runs without anyone examining it, as the accessibility scans and the large-list measurement did after the MVP's extras (`docs/BUILD_REPORT.md`).

### 3. No person reviews security

**What could happen.** All review is done by Claude: there is no human security engineer and no paid penetration test (`docs/REQUIREMENTS.md` sections 1 and 12; `docs/DECISIONS.md`, `OWNER:` lines). A class of flaw that neither the tests nor the reviewing sessions think of reaches production, because the reviewers share the author's way of thinking. Separately, a large buyer's security questionnaire asks for a penetration-test report or a named security reviewer, and the deal stalls.

**Mitigation.** An independent Claude review, by sessions that have not seen the work, of every change to tenant isolation, sign-in and permissions before it ships; for the deployed system, an independent Claude review tests it in place of a paid penetration test (`docs/THREAT_MODEL.md`). A threat model kept up to date, with every gap recorded as a finding with a fix or a stated reason for accepting it (`docs/security/findings.json`: 16 findings in the MVP, 12 closed by a test; of the 4 accepted, F-01 and F-02 are now fixed before launch and F-06 and F-13 stay accepted). Automated isolation and permission tests on every change (in the MVP: 343 attack cases with no leak, 737 permission cases all correct). The rules of tenancy, records, permissions and configuration pinned by contract tests (`docs/contracts/`).

**Residual risk.** The reviewers and the author are the same kind of model, so a blind spot can be shared. Large buyers may still ask for a penetration-test report; the owner then decides whether to buy one for that deal. The only outside party planned is the external auditor, if and when certification is pursued (risk 9).

**Early warning.** A security problem reported from outside (a customer, a researcher, a provider's alert) that no suite covered; independent reviews that stop finding anything; prospects' security questionnaires asking for third-party testing.

### 4. One tenant sees another tenant's data, or an account is taken over

**What could happen.** A single incident of either kind can end a business that sells to companies.

**Mitigation: data.** Two independent barriers: one access function (`getTenantDb`) and database row-level security that returns nothing when no tenant is set (built). The tenant label first in every key. Separate database logins, none of which bypasses row-level security; both apps refuse to start with one that could (built). The client app reaches platform data only through narrow functions; with the fix of F-01 before launch, that includes the sign-in library's tables, so a bug in the client app can no longer read every email address or forge a session. Job messages carry identifiers, never data (S2). Automated attacks on every path to the data, including background jobs, emails, logs and caches, on every change (built: 343 cases), and an hourly check in production (S8). Nothing a signed-in user receives may be stored by a shared cache. Fields hidden from a role are also kept out of filters, totals, field lists and search results (built), history (F1) and pre-computed totals (S9) (decisions 006, 012).

**Mitigation: accounts.** Sign-in runs inside the platform's own API through a sign-in library whose reachable endpoints are on an allow-list, tested against every route the library registers (built). Sessions are cookies for one hostname that scripts cannot read, and each session is bound to the tenant it was issued for (built). Staff sign in to a separate app with their own secret and a mandatory authenticator-app code (built). Passkeys and an authenticator-app second factor for every user come with F11. A company's single sign-on can open only that company's tenant and can never change a person's account elsewhere (F12; decision 014).

**On the device.** The MVP keeps data in memory only and clears it on sign-out, tenant switch and permission change (built). A role change reaches a signed-in user's screen within 60 seconds, which an end-to-end test checks (built); until then an idle screen can still show what was sent before. The encrypted copy on the device (F17) brings further risks: a laptop opened after its owner's account was closed, data the user may no longer see. Its design answers them: the copy is unreadable without a key the server hands out per sign-in, the most sensitive fields never go to the device, a permissions counter purges the copy when the user's rights change, and tenants needing stricter behaviour can switch device storage off (decision 013).

**Residual risk.** A fully compromised API server could set any tenant label, because the application chooses it. This is limited by least-privilege database logins, dependency controls and audit, and it is the first subject of the independent review and the threat model. Tenant subdomains share one parent domain with the sign-in and staff addresses; this is mitigated but not removed, and a separate domain name for tenant addresses is recommended before launch (decision 015; `docs/OPEN_QUESTIONS.md`, D6). Two low findings are accepted as they are: the one-time link that carries a session to a tenant's address, valid 60 seconds for one tenant's address (F-06 and F-13).

### 5. The custom-data storage design does not hold at scale

**What could happen.** The shared `records` table with flexible JSON documents becomes slow for large tenants, and changing the storage means touching everything.

**Where it stands.** The MVP measured it: with one tenant holding 2,000,000 records of one type among 1,000 small tenants, a filtered, sorted list took 570 ms at p95 against a target of 300 ms; grouped totals met theirs. The last run stopped on a statement timeout instead of recording a reading (`docs/BUILD_REPORT.md`).

**Mitigation.** The owner decided to add the shared index table for filtered fields before launch, so that this list meets 300 ms (`docs/HUMAN_TODO.md` item 1.3). Everything reads and writes through the record store, which maps each field to where it physically lives; the same tests pass on the shared table and on a typed table (built). S1 adds the rest while data is small: the table split into 32 parts, a guard that time-limits and then refuses filters on unindexed fields of large types, long text kept apart, capped counts. Very large types move to their own table (S10); the largest tenants get a dedicated database (S6) (decisions 007, 008).

**Honest position.** The shared table is expected to be comfortable up to roughly one to five million records of one type per tenant, and on large types only filters on indexed fields are fast. Both limits are stated to tenants (`docs/OPEN_QUESTIONS.md`, D2).

**Early warning.** `pnpm kpi:k3` missing its target after the index table; list queries on large types missing the response-time budget in production; a tenant passing 25,000 records of one type before S1 is built; the amount written per save over budget.

### 6. A vendor fails, changes its terms or raises prices; or a tool version breaks

**What could happen.** The platform keeps the MVP's stack (`docs/plan/STACK.md`): Vercel for hosting, Neon for the database, Better Auth as the sign-in library, Resend for email, Stripe for payments, Sentry for error reports, and an AI provider. Several are young or in motion: Neon was bought by Databricks and retired three extensions during 2026; Better Auth is a young open-source library; Resend's limits for thousands of sending domains were never checked. Each has limits the platform will reach (`docs/OPEN_QUESTIONS.md`, E1 to E5): Vercel functions do not run all the time; Neon has no Canadian region; the sign-in library's company single sign-on and provisioning are not yet proven at the quality enterprise buyers expect. Separately, a new major version of a tool can carry faults that a solo non-developer cannot diagnose.

**Mitigation.** Every vendor behind an adapter (built: `sendEmail`, `askModel`, the hosting adapter for custom domains, `storeFile`); only standard PostgreSQL features; the server is a standard Node program and the client is static files (`docs/SPEC.md` section 4). Each known limit has a named fallback, checked before the work that depends on it: WorkOS behind the sign-in adapter for single sign-on and provisioning only (E1); Amazon SES behind `sendEmail` (E2); another PostgreSQL host for further dedicated databases (E3); a front door such as Cloudflare in front of the hosting (E4); a small container host for background work (S2). A written exit path for each vendor (`docs/plan/STACK.md`). Database restores are rehearsed (`pnpm rehearse:restore`, `docs/RUNBOOK.md`). Exact versions are pinned and checked against the package registry; a major-version upgrade is its own step, with the full test suite.

**Residual risk.** The costliest exit is the sign-in library: its tables hold every user, session and membership. They live in the platform's own database, so leaving means migrating the platform's own data rather than asking a vendor for it; but company single sign-on connections made through a hosted vendor (E1) would have to be set up again with each customer's IT team.

### 7. Availability and recovery fall short of what large customers expect

**What could happen.** The platform depends on a chain of vendors (hosting, database, email, payments). If the hosting or the database is down, every user is affected. A whole hosting region can be lost.

**Targets.** 99.9 % availability (about 45 minutes of downtime a month at most), at most 5 minutes of data lost in a failure, back online within 4 hours (`docs/REQUIREMENTS.md` section 8). For the loss of a whole region, the launch default is up to a day (`docs/OPEN_QUESTIONS.md`, D4). No uptime figure is promised in contracts at launch; the measured uptime is published (B3).

**Mitigation.** The previous build can be put back at the hosting provider; upgrades cause no failed requests (built: 0 of 5,109 requests failed in the rehearsed upgrade); the database is restored to any moment of the host's continuous history, always side by side and never over live data, and the restore is rehearsed (`docs/RUNBOOK.md`), locally today and once against the hosted database, timed against the 4-hour target, before the first paying customer (`docs/plan/ROADMAP.md`); a public status page and plain-language alerts (S8) (decision 025).

**Residual risk.** At launch there is one region, one database and no standby: an outage of the database host in Frankfurt stops every tenant. In the MVP, people already signed in do not keep working while the platform database is down, because sessions and billing state are read from it on every request; S7 moves them into each region. Recovery from the loss of a region within a day is a target that has **not been proven**: S7 builds it (copies of every database and of stored files outside Frankfurt, independent of the database host, and a written procedure to bring the platform back in another EU region); it is rehearsed at production size before the first enterprise contract or when a database passes 200 GB. A customer that needs recovery within minutes needs a standby region, at roughly double the cost of the databases covered, offered as a priced enterprise option (D4).

### 8. Variable costs outrun revenue

**What could happen.** AI usage, company single sign-on connections (if a hosted vendor is used, E1), dedicated databases and the regular re-reading of lists by every open screen cost more than plans bring in. One heavy tenant consumes far more than it pays for. The cost of one AI answer is uncertain by a factor of four.

**Mitigation.** Usage is counted per tenant from the start (built: API calls, seats, records, AI requests and tokens, with a daily AI limit per tenant). Plan quotas are enforced by S4, and limits by usage come with F16 (decisions 019, 023). The costly features belong to higher plans: the public API and webhooks, single sign-on and provisioning, the best AI model, dedicated databases (`docs/OPEN_QUESTIONS.md`, C1 and C2). The change feed (S3) replaces the re-reading of lists before about 100 active tenants: today every visible list on every open screen asks the database again every 30 seconds. The usage dashboard shows cost against revenue per tenant (`docs/plan/COSTS.md`).

**Early warning.** AI cost per tenant above its allowance for several months; hosting function calls or database compute growing faster than users; database growth per tenant above what was measured.

### 9. Compliance is needed to sell to large companies, and software alone does not provide it

**What could happen.** A large prospect asks for a SOC 2 report, a penetration-test summary, a data-processing agreement, or EU-only data handling, and the deal stalls. Auditors also expect every change to be approved by someone other than its author.

**Mitigation.** The controls are designed in (`docs/REQUIREMENTS.md` section 9: GDPR from day one, controls designed for SOC 2 Type II and ISO 27001): audit logs, access control, encryption, tested backups, export and deletion per tenant (built), erasure of one person's data without destroying history (F12). Before the first paying customer: terms of service, privacy notice, data-processing agreement and subprocessor list (`docs/HUMAN_TODO.md`). Certification comes later, only if buyers ask, with an external auditor (decision 025). Changes: Claude writes each change, an independent Claude session reviews it, and the owner approves it.

**Residual risk.** Whether an auditor accepts an independent AI review plus the owner's approval as the separation of duties SOC 2 expects is not known; it is asked of the auditor before an audit period starts. Some processing happens outside the EU: requests may be opened at the hosting provider's nearest edge location, and email sending, payments and AI process limited personal data under their agreements (error reports stay in Sentry's EU region) (`docs/OPEN_QUESTIONS.md`, B1 and E5). Business data and sign-in data stay in Frankfurt. Some EU buyers will ask.

### 10. Configuration grows into something nobody can reason about

**What could happen.** With layers, overrides, one app per role, formulas, workflows and scripts, a tenant's app becomes hard to understand and upgrades produce long lists of conflicts. Because a tenant can create as many roles as it wants, each with its own navigation and pages (`docs/REQUIREMENTS.md` section 4.1), its configuration can grow far beyond the CRM template. A tenant admin uses the builder to give themselves, or a workflow, more power than they hold. Staff scripts turn into unreviewed custom software for each client.

**Mitigation.** Few layers: the pinned template versions and the tenant's own layer (built). Tier 1 tenants have no changes of their own, so their upgrades are always clean. A tenant's changes are attached to permanent identifiers; the upgrade change list shows what will change and what is kept (built), with item-by-item review in F9; any version can be rolled back (built), with a warning when a rollback would loosen security (target). Property-level merging inside a page (F9) before self-customization is sold widely, so tenant changes do not have to be converted later. Fair-use limits on configuration that staff can raise per tenant, in place of the MVP's fixed limits (2,000 objects per document, 20 roles per page or navigation item, 500 blocks per page and 4 navigation levels, closed by F9; 20 roles per user, closed by F10), which are gaps listed in `docs/plan/ROADMAP.md`. The rule "you may only delegate what you hold" for roles, workflows and scripts, and a "why can this user see this?" tool (F10); separate builder permissions (F9; decision 012). Scripts come only with F18, are versioned, logged, limited, can only use the public API, need a second approval to publish, and are reserved for staff (decision 018). A rule of thumb for staff: if the same script is needed for a third client, it becomes a block type, workflow step or connector.

**Early warning.** Upgrade change lists with many kept items per tenant; tenants approaching the configuration limits; the number of scripts growing faster than the number of tier-3 tenants.

---

## Requirements that cannot be met exactly as written

| Requirement (`docs/REQUIREMENTS.md`) | What is not possible | What is offered instead |
| --- | --- | --- |
| "Everything is configurable … without limits" (section 4) | A system configurable without limit is a programming language. | Six named extension points with stated limits, plus a plain list of what still needs core work (decision 010). |
| The admin app is configurable like the client app, including one app per staff role (sections 4 and 4.1) | Building the staff console (tenants, billing, rollouts, operations) from the same blocks would put platform-wide powers behind the configuration engine, for screens that few people use and that rarely change. | The owner's own company (tenant number one, in the client app) and every client app are fully configurable. The staff console's own screens are hand-built until the staff-only workspace (F18; decision 011; `docs/OPEN_QUESTIONS.md`, D8). |
| "Draft and publish, preview before deploy, rollback" (section 5) | A publish or rollback that needs existing data to be copied or checked (a field newly marked indexed, a new uniqueness rule, a changed stored formula) cannot take effect at once on large data. | Most publishes and rollbacks take effect at once (built). The rest say so, run a background job first, and go live when it finishes (S1; decision 009). |
| "Tax modules that handle everything for the tenant" (section 7) | No ERP can register a company with tax authorities or carry the legal responsibility for its returns; US sales-tax content and e-invoice networks need outside services. | Tax calculation, valid invoices, e-invoice creation and delivery through a provider, and figures prepared for returns. Filing stays with the tenant or its accountant (decision 024). |
| "Installable PWA on all platforms and devices" (sections 2 and 8) | Firefox on desktop does not install web apps. On iPhone and iPad, installation is a manual "Add to Home Screen", and push notifications work only after that. | Installable on Chrome, Edge and Safari on desktop, on Android, and on iPhone/iPad as described; the app works in a normal tab everywhere (decision 002). |
| Custom domain such as `erp.acme.com` (section 3) | Not yet confirmed for thousands of tenants: the hosting provider's limit on custom domains per project is still to be checked (`docs/OPEN_QUESTIONS.md`, E4). | Built: the tenant adds a domain, creates the DNS record shown, and the domain goes live once the hosting provider verifies it. If the limit does not hold, a front door such as Cloudflare is put in front (E4); bare root domains (`acme.com`) may then need that vendor's Enterprise plan (decision 015). |
| Branded sign-in on the tenant's own address, with every strong method (sections 3 and 9) | Passkeys are bound by the web standard to one registered domain name, so one passkey cannot serve thousands of client domains. | Tenant subdomains show the tenant's logo and colours on the sign-in page (built). On a client's own domain, passkey sign-in needs a platform address (decision 014). Which credential screens carry the tenant's brand and which the platform's is open (`docs/OPEN_QUESTIONS.md`, C7). |
| "Each tenant sets its own policy for … required sign-in methods" (section 9) | A person has one account across every tenant they belong to, so one password; its strength rule is one platform-wide setting. | Tenants choose allowed methods, the second factor, single sign-on (higher plans) and session length (F11, F12); tenants wanting stricter rules than the platform's strong default turn passwords off. |
| Data "hosted in the EU (Frankfurt) by default" (section 3) | Business data and sign-in data are stored and processed in Frankfurt. Not everything else: requests may be opened at the hosting provider's nearest edge location, which may be outside the EU; email sending, payments and AI requests process limited personal data under their providers' agreements (error reports stay in Sentry's EU region); the database host has no Canadian region. | A precise statement of what is where in the privacy notice and the data-processing agreement (`docs/OPEN_QUESTIONS.md`, B1, E5). Options when a signed customer requires more: a front door that keeps traffic in the EU (E4); a dedicated database at a provider with a Canadian region (B2). |
| "Feels instant … should not wait on loading" (section 8) | Screens never visited before, searches and filters over large data, reports and financial postings need the server. A returning user's saved data appears only after one short server call, because it is encrypted. | Visited screens open from memory within a session (built: 68 ms at p95 against a target of 150 ms); likely next screens are fetched ahead (built); a returning user's screens appear from the device once F17 is built; server work has stated time budgets and shows progress (decisions 013, 025). |
| "Push a change … to many templates or many tenants and users at once" (section 5) | Possible, but the full machinery is not needed for the first hundreds of tenants. | Built: a new template version applied to a chosen list of tenants after a change list, with rollback per tenant. Waves that pause on failures, and one change applied across several templates, come with S8 (decision 009). |
| "Reliable … with thousands of tenants" (section 8) | No uptime figure can be guaranteed across a chain of vendors on self-serve plans. | Design targets of 99.9 % availability, at most 5 minutes of data lost and back within 4 hours, measured and published; no contractual figure at launch (`docs/OPEN_QUESTIONS.md`, B3); recovery from the loss of a region marked unproven until rehearsed (D4); a standby region as a later, priced option (decision 025). |
| "Entirely new record types", with no size limit stated (section 4) | Flexible storage has a ceiling: roughly one to five million records of one type per tenant, and on large types only filters on indexed fields are fast. | Above the ceiling staff move the type to its own table (S10), typically on a dedicated database (decision 007; `docs/OPEN_QUESTIONS.md`, D2). |

The first version of this table also listed "staff build each page block by block from the admin app", because the builder was then planned after the first revenue. The MVP built it, so that row is gone.

---

## Independent review: findings and what was done

Before the MVP was built, these documents were reviewed by a separate Claude reviewer that had not seen the reasoning behind them. It returned 46 findings, five of them critical, and its verdict on the first draft was that it should not be built as specified. The findings, the changes made, and what was left unchanged and why are recorded in `docs/plan/decisions/027-independent-review.md`. Some of its answers name the first version's vendors and its retired roadmap phases; where they differ from the kept stack and the roadmap's groups, `docs/plan/STACK.md` and `docs/plan/ROADMAP.md` stand.
