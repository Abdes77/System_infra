# 025. Operations: monitoring, security, recovery and compliance

- **Status:** accepted, 5 December 2026
- **Reversibility:** easy for tools; hard for habits. The targets and the split of responsibilities below are commitments.
- **Covers:** Part 4 point 11 of the brief; logs, metrics, tracing, error tracking, audit log, per-tenant usage dashboards, alerts the owner can understand; threat model, secrets, encryption and key management, disaster recovery; backups, restore, export and deletion for a single tenant; reliability and speed targets.

## In plain language

This record answers four questions. How will the owner know something is wrong, in words they can act on? What are the main ways the platform could be attacked, and what stops each? If data is lost or a provider fails, how much is lost and how long until service returns? And for selling to large companies: which compliance requirements does the software satisfy by design, and which can only be satisfied by the company doing things (writing policies, paying auditors, signing agreements)?

## 1. Targets (none were given; these are proposed)

| Target | Value | Meaning |
| --- | --- | --- |
| Availability | 99.9 % per month | At most about 43 minutes of unplanned downtime a month |
| Data-loss window, normal failure (RPO) | 5 minutes or less | Restore to any moment in the retained history |
| Time to recover, normal failure (RTO) | 1 hour or less | Database restored or code rolled back |
| Data-loss window, loss of a whole region or of the database vendor | 24 hours or less | Restore from the nightly independent copy |
| Time to recover from that | 24 hours or less | A rehearsed but manual procedure |
| Navigation to a screen already visited | under 100 ms | Served from the device |
| First load at the start of a session | under 2.5 s | On a normal connection |
| API read / write, 95 % of calls | under 300 ms / 500 ms | Measured at the server |
| KPI tile / interactive report | under 500 ms / 3 s | Slower work becomes a background job |
| A colleague's change appears | within 15 s | Change feed |

99.9 % is a design target, not yet a promise to customers. The platform depends on several vendors in a chain, and only some of their plans carry an uptime commitment. Do not sign a customer agreement above 99.5 % until a year of measurements exists.

## 2. Monitoring

### Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **Sentry** (errors, performance traces, logs) **+ Better Stack** (uptime checks, public status page, phone alerts) | Sentry Team plan $29/month including 50,000 errors, 5 million trace spans, 5 GB logs; data region Frankfurt, fixed when the account is created. Better Stack: 10 monitors and a status page free, $29/month per responder, EU storage. https://sentry.io/pricing/ , https://docs.sentry.io/organization/data-storage-location/ , https://betterstack.com/pricing | **Chosen** |
| Datadog | The most complete product; priced per server and per volume, typically many times the above at this size. https://www.datadoghq.com/pricing/ | Rejected: cost and complexity |
| Grafana Cloud | Generous free tier, very flexible; much more to configure and learn. https://grafana.com/pricing/ | Runner-up and exit path |

The application is instrumented with **OpenTelemetry**, a vendor-neutral standard, so the destination can change without touching application code.

### Decision

- Every log line, trace and error carries the tenant identifier, cell, request identifier and user identifier. **Never field values or personal data.**
- **Alerts in plain language.** Each alert has: what users are experiencing, the likely cause, and the first thing to do, with a link to a short runbook. Example: *"EU: half of requests are taking over 1 second (normal 0.2). Last deployment was 12 minutes ago. First step: roll back (button). If no recent deployment: check the database status page."* Two levels only: *act now* (phone) and *look today* (daily digest).
- **An Operations page in the admin app**, built from ordinary blocks: each cell's health against the targets above, job queue delay, last backup and last successful restore test, last run of the isolation tests, open alerts.
- **Per-tenant usage**: API calls, storage, seats, AI usage, emails, PDF renders, job time and script runs are recorded as usage events and summed daily. The same figures drive the admin dashboards, plan limits and usage-based billing (decision 019).
- **Audit log**: every sign-in, permission change, configuration publish, export, staff access and data change is recorded per tenant in append-only tables that the tenant can read and export. Security events are chained by hash so tampering is detectable (decision 024). Staff actions are recorded twice: in the platform's log and in the tenant's.

## 3. Security

### Threat model

| Threat | Main defences |
| --- | --- |
| One tenant reads another's data | Tenant label in every key; database row-level security that fails closed; one data-access path; four kinds of automated isolation test (decision 006) |
| A user sees more than their role allows | One enforcement point; permission matrix tests across every route including export, search, PDF and AI (decision 012) |
| Stolen or guessed credentials | Passkeys and two-factor; bot and brute-force protection at the sign-in provider and the edge; device list and remote sign-out (decision 014) |
| Stolen session | Cookies unreadable by scripts and bound to one hostname; idle limits; fresh sign-in for sensitive actions |
| Malicious content in the page (cross-site scripting) | Framework escapes all output; strict content security policy; rich text is cleaned on the server; uploads served from a separate domain |
| Forged requests from another site | Same-site cookies, origin check, required custom header |
| The server tricked into calling internal addresses (through webhooks, connectors, scripts) | All tenant-configured outbound calls leave through one gate that blocks private addresses and applies allow-lists (decision 018) |
| Injection through queries or formulas | Parameterised SQL only; formulas are parsed and compiled, never executed as code (decision 017) |
| Malicious uploads | Scan before availability; forced download; separate domain (decision 021) |
| Compromised staff account | Separate staff sign-in with passkeys; time-limited, reasoned access grants; destructive actions (delete tenant, bulk rollout) need confirmation with a fresh sign-in; everything audited (decisions 011, 012) |
| Compromised application server | Least-privilege database roles; the tenant API holds no credential for the control plane; cells accept traffic only from the edge; secrets scoped per service |
| Staff script misbehaves | Separate sandbox with no credentials and no network except through the gate (decision 018) |
| AI manipulated by planted text | AI acts only with the user's permissions; writes need confirmation; no outbound channel (decision 023) |
| Poisoned software dependency | Locked dependency versions; a waiting period before newly published versions are accepted; automated vulnerability and secret scanning; build steps pinned; few dependencies by policy |
| Overload, or one tenant starving others | Rate limits at the edge per tenant and per key; query time limits; fair queues; move to a dedicated cell |
| Takeover of a customer's domain | Hostnames removed from the edge the moment they are disconnected (decision 015) |
| Loss or theft of backups | Encrypted, write-once, in a separate account |
| The owner's own accounts (cloud, code, domain registrar) | Hardware security keys on every provider account, two keys stored apart, no shared passwords, a written break-glass procedure |

### Secrets and keys

- **Platform secrets** (database passwords, vendor keys) live in the hosting providers' secret stores, one set per service and environment. The build system authenticates to AWS with short-lived tokens; no long-lived cloud keys are stored in it. Secret scanning blocks any commit that contains one.
- **Tenant secrets** (credentials for a tenant's integrations) and **fields marked secret** (bank details, tax numbers where a tenant chooses) are encrypted by the application before storage using *envelope encryption*: each tenant has its own data key, which is itself encrypted by a master key held in AWS's key management service. The API never returns a secret once saved; use is audited.
- **In transit:** TLS everywhere, including between the edge and the cells, with the cells accepting only authenticated edge connections.
- **At rest:** databases, file storage and backups are encrypted by the providers.
- Customer-managed master keys are an enterprise option for later, most naturally with a dedicated database.

## 4. Backups, restore and disaster recovery

- **Continuous history in the database host:** restore to any moment in the last 7 days (30 days on the Scale plan). This meets the 5-minute target for ordinary failures and mistakes.
- **An independent nightly copy:** each cell database is exported every night to write-once storage in a second region of the same jurisdiction, in a separate AWS account, keeping 30 daily and 3 monthly copies. This protects against loss of the database vendor, a locked account, or a destructive mistake that is noticed late.
- **Tested restore, automatically:** once a month a job restores the latest independent copy into a scratch database, runs verification queries and the isolation catalogue test, and reports the result on the Operations page. A backup that has not been restored is not counted as a backup.
- **Restoring one tenant** (for example after a tenant's own mistake): a copy of the database as it was at the chosen moment is created (a Neon branch, in seconds), that tenant's rows are extracted with the tenant-export tool, and loaded either beside the live data as a "restored copy" tenant for comparison, or in place after the tenant confirms. Other tenants are never rewound.
- **Export for one tenant:** a portable archive (structured data files, attachments, a manifest) on request, from the admin app or by the tenant's admin. This also serves the EU rules on data portability and on switching providers.
- **Deletion for one tenant:** suspended and hidden for 30 days, then removed from every table by tenant identifier, from file storage, search and the edge routing table, with a deletion certificate. Remaining copies age out of backups within about 90 days; this is stated in the data-processing agreement.
- **Loss of a whole region or vendor:** restore the independent copy into the exit-path database host in another region of the same jurisdiction and redeploy the containers there. This is the same procedure as leaving the vendor, written as a runbook and rehearsed twice a year on staging. It takes hours and is manual. A continuously running second region is deferred until revenue justifies doubling the infrastructure.

## 5. Compliance: what the architecture supplies and what the company must do

| Area | Supplied by the architecture | Must be done by the company |
| --- | --- | --- |
| Access control | Single sign-on, two-factor, per-tenant policies, least-privilege roles, time-limited staff access with reasons | Access policy; joiner/leaver process; quarterly access reviews |
| Audit and evidence | Append-only audit logs; configuration history; proof reports from automated checks | Keeping evidence for the audit period; an auditor |
| Change management | Every change goes through automated checks, a preview and a recorded approval; one-click rollback | A written change policy. **A second person**: auditors expect changes to be approved by someone other than their author. With one builder this needs an independent reviewer (a part-time contractor) before a SOC 2 Type II period starts. |
| Data protection | Encryption, isolation, region choice, per-tenant export and deletion, retention settings | Data-processing agreement; published subprocessor list; records of processing; impact assessment for AI features; an EU representative if the company is outside the EU |
| Availability | Backups with tested restores, monitoring, status page | Incident response plan; business continuity plan; customer communication |
| Vulnerability management | Dependency and secret scanning; isolation tests | Annual penetration test by an outside firm; a way to report vulnerabilities |
| Vendor management | Few vendors, each replaceable, all with security attestations | Vendor reviews; signed agreements with each (Cloudflare, Render, Neon, AWS, WorkOS, Stripe, Sentry, Better Stack, Anthropic) |
| People | — | Security training, background checks, managed laptops |
| Certification | Controls designed for SOC 2 Type II and ISO 27001 | The audits themselves, usually with a compliance-automation tool; typically six to twelve months from start to a Type II report |
| Accessibility | Components and tests aimed at WCAG 2.2 AA | A conformance report for buyers; periodic manual audit |
| AI regulation | Users are told when they are talking to AI; AI use is logged and can be switched off | Legal review of obligations under the EU AI Act as they phase in |

## Consequences

- Two monitoring tools, both replaceable, at tens of dollars a month to start.
- Regional disaster recovery in v1 is slow by enterprise standards (hours to a day). It is stated openly in `RISKS.md`.
- The software alone will not pass an audit. The organisational column is real work and real cost, listed in `ROADMAP.md` and `COSTS.md`.

## When to revisit

- A customer contract requires a recovery time of minutes after a regional failure: add a standby in a second region for that cell (or that tenant's dedicated database).
- Monitoring bills grow faster than usage: move the telemetry destination to Grafana Cloud.
