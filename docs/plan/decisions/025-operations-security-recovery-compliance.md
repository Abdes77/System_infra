# 025. Operations: monitoring, security, recovery and compliance

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** easy for tools; hard for habits. The targets and the split of responsibilities below are commitments.
- **Covers:** Part 4 point 11 of the brief; logs, metrics, tracing, error tracking, audit log, per-tenant usage dashboards, alerts the owner can understand; threat model, secrets, encryption and key management, disaster recovery; backups, restore, export and deletion for a single tenant and for a single person; reliability and speed targets.

## In plain language

This record answers four questions. How will the owner know something is wrong, in words they can act on? What are the main ways the platform could be attacked, and what stops each? If data is lost or a provider fails, how much is lost and how long until service returns? And for selling to large companies: which compliance requirements does the software satisfy by design, and which can only be satisfied by the company doing things (writing policies, paying auditors, signing agreements)?

Three points were made more modest after the independent review, and are stated plainly:

- The availability target at launch is **99.5 %**, not 99.9 %. The higher figure is a later goal, to be claimed only after a year of measurements.
- Recovery within **24 hours** after losing a whole region is a **target that still has to be proven** by a full-size rehearsal. It is not to be promised to any customer before that.
- Automated checks and AI review **do not replace a human security expert**. Two paid human reviews are scheduled: at the end of phase 1 and before launch.

## 1. Targets (none were given; these are proposed)

| Target | Value | Meaning |
| --- | --- | --- |
| Availability at launch | 99.5 % per month | At most about 3.6 hours of unplanned downtime a month |
| Availability, later goal | 99.9 % per month (about 43 minutes) | Adopted as the target only once a year of measurements supports it |
| Data-loss window, normal failure (RPO) | 5 minutes or less | Restore to any moment in the retained history |
| Time to recover, normal failure (RTO) | 1 hour or less | Database restored or code rolled back |
| Data-loss window, loss of a whole region or of the database vendor | 24 hours or less while nightly copies are used; minutes once a standby copy exists (section 4) | Restore from the independent copy |
| Time to recover from that | 24 hours: **a target, not yet a fact** | A manual procedure; to be proven by a production-size rehearsal before it is promised to anyone |
| Navigation to a screen already visited | under 100 ms | Served from the device |
| First load at the start of a session | under 2.5 s | On a normal connection |
| API read / write, 95 % of calls | under 300 ms / 500 ms | Measured at the server |
| KPI tile / interactive report | under 500 ms / 3 s | Slower work becomes a background job; totals may be up to a minute old (decision 022) |
| A colleague's change appears | within 15 s | Change feed |

The platform depends on several vendors in a chain (front door, servers, database, sign-in), and only some of their plans carry an uptime commitment. No contractual uptime figure is offered at launch; measured uptime is published; 99.5 % can be offered in contracts after a year of data.

### What keeps working when a part fails (degraded modes)

| What is down | What users experience |
| --- | --- |
| The sign-in service or its vendor | People already signed in keep working: sessions are checked inside the cell (decision 014). New sign-ins wait. |
| The control plane (admin API, platform database) | Tenants keep working. Signup, billing changes, new custom domains and staff access wait. |
| The job system (worker or queue) | The app switches to **read-only with a banner**: reading and searching work; saving is paused, because every save must be able to hand its follow-up work (emails, webhooks, history tasks) to the job system reliably. |
| One tenant overloading the database | That tenant is slowed by its **cap on simultaneous database work** and its rate limits; others are unaffected (decision 006). |
| The database of one cell | That cell is down until restore or failover. Other cells are unaffected. |

## 2. Monitoring

### Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **Sentry** (errors, performance traces, logs) **+ Better Stack** (uptime checks, public status page, phone alerts) | Sentry Team plan $29/month including 50,000 errors, 5 million trace spans, 5 GB logs; data region Frankfurt, fixed when the account is created. Better Stack: 10 monitors and a status page free, $29/month per responder, EU storage. https://sentry.io/pricing/ , https://docs.sentry.io/organization/data-storage-location/ , https://betterstack.com/pricing | **Chosen** |
| Datadog | The most complete product; priced per server and per volume, typically many times the above at this size. https://www.datadoghq.com/pricing/ | Rejected: cost and complexity |
| Grafana Cloud | Generous free tier, very flexible; much more to configure and learn. https://grafana.com/pricing/ | Runner-up and exit path |

The application is instrumented with **OpenTelemetry**, a vendor-neutral standard, so the destination can change without touching application code.

### Decision

- Every log line, trace and error carries the tenant identifier, cell, request identifier and user identifier. **Identifiers only: never field values, names, email addresses or other personal data.** A scrubbing step removes anything else before telemetry leaves the cell, and the canary scan (decision 006) checks log lines and error reports for tenant data on every nightly run. This also keeps telemetry out of the way of personal-data erasure requests.
- **Alerts in plain language.** Each alert has: what users are experiencing, the likely cause, and the first thing to do, with a link to a short runbook. Example: *"EU: half of requests are taking over 1 second (normal 0.2). Last deployment was 12 minutes ago. First step: roll back (button). If no recent deployment: check the database status page."* Two levels only: *act now* (phone) and *look today* (daily digest).
- **An Operations page in the admin app** (a hand-built screen in v1, decision 011): each cell's health against the targets above, job queue delay, last backup and last successful restore test, last run of the isolation tests and of the hourly production check, open alerts.
- **Per-tenant usage**: API calls, storage, seats, AI usage, emails, PDF renders, job time and script runs are recorded as usage events and summed daily. The same figures drive the admin dashboards, plan limits and usage-based billing (decision 019).
- **Audit log (`audit_log`)**: security events, recorded per tenant in append-only tables that the tenant can read and export: sign-ins, permission and role changes, exports, staff access, configuration publishes, script runs. **It does not repeat data changes**; those are in the data history (`record_version`), which is also append-only. API-key use is summarised (one line per key per hour with a count), not logged call by call. Staff actions are recorded twice: in the platform's log and in the tenant's.
- **Tamper evidence.** Security events are linked into a hash chain (each entry carries a fingerprint of the one before). The chain is computed **by the worker in batches, shortly after the events are written**, not inside the business transaction, so no save waits on it. Once a day the latest fingerprint is copied to write-once storage, which makes a later rewrite of the log detectable even by someone with full database access (decision 024).

## 3. Security

### Threat model

| Threat | Main defences |
| --- | --- |
| One tenant reads another's data | Tenant label in every key; database row-level security that fails closed; one data-access path; four database roles; six kinds of automated isolation test, covering background jobs and maintenance tools as well as screens, plus an hourly check in production (decision 006) |
| A user sees more than their role allows | One enforcement point; permission matrix tests across every route including export, search, history, totals, PDF and AI (decision 012) |
| A shared cache serves one user's answer to another | Every signed-in response is marked `private, no-store` (no shared cache may keep it); nothing a user must be signed in to see is cached at the edge; tested by the canary scan |
| Stolen or guessed credentials | Passkeys and two-factor; bot and brute-force protection at the sign-in provider and the edge; device list and remote sign-out (decision 014) |
| Stolen session | Cookies unreadable by scripts and bound to one hostname; no access token exists in the page for a script to steal; idle limits; fresh sign-in for sensitive actions |
| Malicious content in the page (cross-site scripting) | Framework escapes all output; strict content security policy; rich text is cleaned on the server; uploads served from a separate domain; AI answers rendered as text and platform components only (decision 023) |
| Forged requests from another site | Same-site cookies, origin check, required custom header |
| The server tricked into calling internal addresses (through webhooks, connectors, scripts) | All tenant-configured outbound calls leave through one gate that blocks private addresses and applies allow-lists (decision 018); the PDF renderer makes no outbound requests at all (decision 021) |
| Injection through queries or formulas | Parameterised SQL only; no free SQL for tenants anywhere; formulas are parsed and compiled, never executed as code (decision 017) |
| Malicious uploads | Scan before availability; forced download; separate domain (decision 021) |
| Compromised staff account | Separate staff sign-in with passkeys; time-limited, reasoned access grants; destructive actions (delete tenant, bulk rollout) need confirmation with a fresh sign-in; everything audited (decisions 011, 012) |
| Compromised admin API | It holds no credential for any cell database (`app_control` reaches the platform database only). Staff reach tenant data only through the tenant API with a short-lived, signed access grant for one tenant (decision 006). The key that signs grants is held in the key-management service, not on the server's disk or in its settings, and every use is logged (decision 011) |
| Compromised tenant API server | It connects as `app_client`, which sees tenant tables only through row-level security and cannot read the job-queue tables; it holds no credential for the control plane; cells accept traffic only from the edge; secrets are scoped per service. Residual risk: it can set the tenant label, so it could read tenants in its own cell (stated in `RISKS.md`) |
| Mistake or misuse with production access | See "Who and what can touch production" below |
| Staff script misbehaves | Separate sandbox with no credentials and no network except through the gate (decision 018) |
| AI manipulated by planted text | AI acts only with the user's permissions; writes need confirmation; answers cannot load anything from the internet, so there is no outbound channel (decision 023) |
| Poisoned software dependency | Locked dependency versions; no major version younger than six months in production dependencies; a waiting period before newly published versions are accepted; automated vulnerability and secret scanning; build steps pinned; few dependencies by policy (decision 026) |
| Overload, or one tenant starving others | Rate limits at the edge by hostname, tenant, network address and API key; per-user limits in the API; a per-tenant cap on simultaneous database work; statement and transaction time limits; fair queues; finally a dedicated database |
| Takeover of a customer's domain | Hostnames removed from the edge the moment they are disconnected (decision 015) |
| Loss or theft of backups | Encrypted, write-once, in a separate account |
| The owner's own accounts (cloud, code, domain registrar) | Hardware security keys on every provider account, two keys stored apart, no shared passwords, a written break-glass procedure |

### Who and what can touch production

- **Production changes go only through the delivery pipeline.** Code, database changes and configuration of the infrastructure are applied by the pipeline after the automated checks pass and the owner approves.
- **The coding agent (Claude Code) never receives production credentials.** It works in the repository and in preview environments with seeded demo data. It cannot connect to a production database, a production vendor account or production secrets, and the repository rules forbid asking for them (decision 026).
- **The powerful database role, `platform_ops`, is used only for named jobs:** migrations and a short list of maintenance tools (tenant export, move, deletion, backup verification). Each use is started from the pipeline or from the admin console with a recorded approval and is written to the platform audit log. No request handler ever uses it (decision 006).
- **Database changes (migrations) follow fixed rules,** because a careless change can lock a large table and stop the service:
  - written as plain SQL files, reviewed by an automated **migration linter** (a checker that rejects known-dangerous statements, such as one that rewrites or locks a whole large table);
  - every statement runs with a lock timeout and a statement timeout, so a blocked change gives up instead of freezing the app;
  - three steps, in separate releases: **expand** (add the new shape), **backfill** (copy data in small batches), **contract** (remove the old shape once nothing uses it);
  - rehearsed first on a full-size copy of production (a database branch), by the pipeline only.
- **An hourly check runs against production:** every tenant table has row-level security enabled and forced, and application roles hold no privileges on individual table parts. A failure raises an *act now* alert.

### Secrets and keys

- **Platform secrets** (database passwords, vendor keys) live in the hosting providers' secret stores, one set per service and environment. The build system authenticates to AWS with short-lived tokens; no long-lived cloud keys are stored in it. Secret scanning blocks any commit that contains one.
- **Tenant secrets** (credentials for a tenant's integrations) and **fields marked secret** (bank details, tax numbers where a tenant chooses) are encrypted by the application before storage using *envelope encryption*: each tenant has its own data key, which is itself encrypted by a master key held in AWS's key management service. The API never returns a secret once saved; use is audited.
- **Per-record keys for personal history** (`record_key`): the stored history of fields tagged `personal` is encrypted with a key that belongs to that one record, itself protected by the tenant's data key. This is what makes erasure of one person possible in append-only history (section 4).
- **In transit:** TLS everywhere, including between the edge and the cells, with the cells accepting only authenticated edge connections.
- **At rest:** databases, file storage and backups are encrypted by the providers.
- Customer-managed master keys are an enterprise option for later, most naturally with a dedicated database.

## 4. Backups, restore and disaster recovery

### Backups

- **Continuous history in the database host:** restore to any moment in the last 7 days (30 days on the Scale plan). This meets the 5-minute target for ordinary failures and mistakes.
- **An independent nightly copy.** Every night each database is exported to write-once storage in a second region of the same jurisdiction, in a separate AWS account. The export reads from a **database branch** (an instant copy made by the database host), not from the live database, so production is not slowed. The export job runs **inside AWS**, next to the storage it writes to. Kept: 30 daily and 3 monthly copies, so the oldest copy is about four months old. This protects against loss of the database vendor, a locked account, or a destructive mistake that is noticed late.
- **Above roughly 500 GB per database, nightly dumps stop being practical** (they take too long to write and far too long to restore). From that size a **continuously replicated standby copy at a second provider** replaces the nightly dump for that database. It also shrinks the data-loss window after a regional failure from a day to minutes. Its cost is in `COSTS.md`.
- **Tested restore, automatically:** once a month a job restores the latest independent copy into a scratch database, runs verification queries and the isolation catalogue test, and reports the result on the Operations page. A backup that has not been restored is not counted as a backup.

### Rules for any restore

A restore **never rewinds live data in place**. The recovered data is opened side by side with the live data, and staff or the tenant choose what to copy back. Four things are never rewound, because their value lies in only moving forward:

| Never rewound | Why |
| --- | --- |
| Gap-free number counters | A reused invoice number breaks the legal series |
| Posted documents | They are immutable; a wrong one is reversed, not removed |
| The audit chain | A rewound log is indistinguishable from a tampered one |
| The outbox | Emails and webhooks already sent must not be sent again |

- **Restoring one tenant** (for example after a tenant's own mistake): a copy of the database as it was at the chosen moment is created (a branch, in seconds); that tenant's rows are extracted with the same filtered-copy tool used to move a tenant (decision 006) and loaded beside the live data as a "restored copy" for comparison. The tenant or staff then copy back the records they want. Other tenants are never touched.

### One tenant, one person

- **Export for one tenant:** a portable archive (structured data files, attachments, a manifest) on request, from the admin app or by the tenant's admin. Large exports read from a database branch, like backups. This also serves the EU rules on data portability and on switching providers.
- **Deletion for one tenant:** after the tenant is closed, its data is kept for the period listed in `DATA_MODEL.md` section 8 (30 days by default), then removed from every table by tenant identifier, in batches so that the deletion itself cannot slow other tenants, and from file storage, search and the edge routing table, with a deletion certificate. Remaining copies age out of backups within about four months; this is stated in the data-processing agreement.
- **Erasure of one person** (the GDPR "right to be forgotten", for a tenant's contact, customer or former employee):
  - current values of personal fields are cleared by an ordinary, audited update;
  - the **history** of fields tagged `personal` cannot be edited, because history is append-only. It is stored encrypted with a per-record key (`record_key`); erasing the person **destroys the keys** of their records' personal history, which makes it permanently unreadable without touching the history tables;
  - a user account is replaced in `tenant_user` by a **tombstone**: an anonymous placeholder that keeps references such as "created by" valid without naming anyone;
  - logs and error reports need no erasure because they carry identifiers only;
  - documents the law obliges the tenant to keep (posted invoices, for example) are kept for their legal period, and the tenant is told which.
- **Tenant export, tenant deletion and person erasure are built in phase 3,** before the first paying tenant. All retention periods are listed in one place: `DATA_MODEL.md` section 8.

### Loss of a whole region or vendor

Restore the independent copy (or promote the standby) at the exit-path database host in another region of the same jurisdiction and redeploy the containers there. This is the same procedure as leaving the vendor, written as a runbook and rehearsed twice a year on staging. It is manual.

**24 hours is a target, not a measured fact.** Restoring a database of several hundred gigabytes from an export can by itself take most of a day. Before any recovery time is promised to a customer, the procedure must be rehearsed once at production size and timed; the first such rehearsal is due before the first enterprise contract or when a database passes 200 GB, whichever comes first. A continuously running second region is deferred until revenue justifies doubling the infrastructure.

## 5. Proof and human review

- **Automated proof is tiered** (decision 026): a fast gate of about ten minutes on every change; heavy suites every night (mutation testing, the full cross-tenant and permission matrices, canary scans, end-to-end tests in two languages, accessibility); load tests at milestones (end of phases 1, 4 and 8).
- **Two paid reviews by an experienced human security engineer are part of the plan, not an option:**
  1. **At the end of phase 1**, of the three things most expensive to get wrong: tenancy and isolation, sign-in and sessions, permission enforcement. Nothing further is built on them until the findings are dealt with.
  2. **Before launch (phase 4)**, together with the external penetration test.
- Automated checks and an independent AI reviewer catch a great deal. They share blind spots with the AI that wrote the code, which is exactly why a human expert looks at the foundations.

## 6. Compliance: what the architecture supplies and what the company must do

| Area | Supplied by the architecture | Must be done by the company |
| --- | --- | --- |
| Access control | Single sign-on, two-factor, per-tenant policies, least-privilege roles, time-limited staff access with reasons | Access policy; joiner/leaver process; quarterly access reviews |
| Audit and evidence | Append-only, tamper-evident audit logs; configuration history; proof reports from automated checks | Keeping evidence for the audit period; an auditor |
| Change management | Every change goes through automated checks, a preview and a recorded approval; production reachable only through the pipeline; one-click rollback | A written change policy. **A second person**: auditors expect changes to be approved by someone other than their author. With one builder this needs an independent reviewer (a part-time contractor) before a SOC 2 Type II period starts. |
| Data protection | Encryption, isolation, region choice, per-tenant export and deletion, per-person erasure, retention settings, telemetry without personal data | Data-processing agreement; published subprocessor list; records of processing; impact assessment for AI features; an EU representative if the company is outside the EU |
| Availability | Backups with tested restores, monitoring, status page, degraded modes | Incident response plan; business continuity plan; customer communication; the production-size recovery rehearsal |
| Vulnerability management | Dependency and secret scanning; isolation tests; hourly production check | The two human security reviews above; an annual penetration test by an outside firm; a way to report vulnerabilities |
| Vendor management | Few vendors, each replaceable, all with security attestations | Vendor reviews; signed agreements with each (Cloudflare, Render, Neon, AWS, WorkOS, Stripe, Sentry, Better Stack, Anthropic) |
| People | — | Security training, background checks, managed laptops |
| Certification | Controls designed for SOC 2 Type II and ISO 27001 | The audits themselves, usually with a compliance-automation tool; typically six to twelve months from start to a Type II report |
| Accessibility | Components and tests aimed at WCAG 2.2 AA | A conformance report for buyers; periodic manual audit |
| AI regulation | Users are told when they are talking to AI; AI use is logged and can be switched off | Legal review of obligations under the EU AI Act as they phase in |

## Consequences

- Two monitoring tools, both replaceable, at tens of dollars a month to start.
- The launch availability target is modest (99.5 %) and honest. Large customers that need more need a standby, at extra cost.
- Regional disaster recovery in v1 is slow by enterprise standards (a day as a target, unproven until rehearsed). It is stated openly in `RISKS.md`.
- When the job system is down the app is read-only. That is a deliberate trade: no save is accepted that could lose its follow-up work.
- Restores are side-by-side, never in place. Recovering from a mistake therefore takes a deliberate copy-back step, and never undoes numbers, postings or sent messages.
- The software alone will not pass an audit. The organisational column is real work and real cost, listed in `ROADMAP.md` and `COSTS.md`, and it now includes two human security reviews before launch.

## When to revisit

- A customer contract requires a recovery time of minutes after a regional failure: add a standby in a second region for that cell (or that tenant's dedicated database).
- A year of measured uptime at or above 99.9 %: adopt it as the target and consider offering it in contracts on plans that include a standby.
- Monitoring bills grow faster than usage: move the telemetry destination to Grafana Cloud.
