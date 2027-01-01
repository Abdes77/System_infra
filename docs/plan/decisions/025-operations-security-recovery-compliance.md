# 025. Operations: monitoring, security, recovery and compliance

**Status (7 December 2026): Superseded in part.** Owner decisions replace three parts, and the body has been corrected for them: the reliability targets are 99.9 % availability, at most 5 minutes of data lost and back online within 4 hours (`docs/REQUIREMENTS.md` section 8), and, by the owner's answers of the same day (`docs/REQUIREMENTS.md` section 14), the 4 hours also cover the loss of a whole region once a standby copy in a second region exists, which the owner made a later improvement, with nightly copies at a second provider from launch until then (D4, D10), and the 99.9 % is promised in customer contracts from launch with service credits, the credit for one month capped at that month's fee (B3, B7); there is no human security engineer, standing reviewer or paid penetration test, and security review is an independent Claude review plus the automated isolation and permission tests and the threat model (`docs/REQUIREMENTS.md` sections 1 and 12), with the residual risk stated in section 5; and certification (SOC 2 Type II, ISO 27001) comes later, if pursued, with an external auditor as the only outside party. Built in the MVP: error reports to Sentry (inactive until `SENTRY_DSN` is set), restore to a point in time at the database host onto a copy beside the live data (`docs/RUNBOOK.md`, rehearsed by `pnpm rehearse:restore`), export and deletion of one tenant from the staff app, an append-only audit log, and a threat model with its findings closed by tests (`docs/THREAT_MODEL.md`, `docs/security/`). Not built: the independent nightly copy at a second provider, and outside uptime checks with a status page and phone alerts (both before the first paying customer, `docs/HUMAN_TODO.md` items 1.12 and 12.12), the standby copy in a second region and its rehearsed switch-over (later, roadmap group S7), plain-language alerts and the hourly isolation check in production (S8), batched deletion and retention (S5), and erasure of one person and the audit chain (F12). The vendors named in the threat model and the compliance table (Cloudflare, Render, AWS, WorkOS) are those of the first plan, except that AWS now holds the nightly copies from launch (item 1.12), and Better Stack is kept; the platform keeps the MVP's stack (`docs/plan/STACK.md`).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** easy for tools; hard for habits. The targets and the split of responsibilities below are commitments.
- **Covers:** operations, reliability and compliance (`docs/REQUIREMENTS.md` sections 8 and 9); logs, metrics, tracing, error tracking, audit log, per-tenant usage dashboards, alerts the owner can understand; threat model, secrets, encryption and key management, disaster recovery; backups, restore, export and deletion for a single tenant and for a single person; reliability and speed targets.

## In plain language

This record answers four questions. How will the owner know something is wrong, in words they can act on? What are the main ways the platform could be attacked, and what stops each? If data is lost or a provider fails, how much is lost and how long until service returns? And for selling to large companies: which compliance requirements does the software satisfy by design, and which can only be satisfied by the company doing things (writing policies, paying auditors, signing agreements)?

Three points were settled by the owner on 7 December 2026, and are stated plainly:

- The availability target is **99.9 %**, with at most 5 minutes of data lost and service back within 4 hours (`docs/REQUIREMENTS.md` section 8), **promised in customer contracts from launch, with service credits** when it is missed (section 14, B3), the credit for one month capped at that month's fee (B7). The independent review had lowered the launch target to 99.5 % because the platform depends on a chain of vendors; that concern stands, and none of the vendors' own commitments backs the credits (section 1).
- **The 4 hours also cover the loss of a whole region, once a standby copy exists** (D4): a standby copy of the database runs in a second region, and a rehearsed switch-over moves the platform to it (section 4). The owner made the standby a later improvement (D10); where it lives is decided when it is built. From launch, nightly copies at a second provider bring the platform back within about a day, with at most one day of data lost.
- **There is no human security expert.** All review, security review included, is done by Claude: independent review agents that have not seen the work, the automated isolation and permission tests and the threat model (`docs/REQUIREMENTS.md` sections 1 and 12). An AI reviewer shares blind spots with the AI that wrote the code; that residual risk is accepted, not removed (section 5).

## 1. Targets (availability, data loss and recovery set by the owner, `docs/REQUIREMENTS.md` section 8; the rest proposed)

| Target | Value | Meaning |
| --- | --- | --- |
| Availability | 99.9 % per month | At most about 45 minutes of downtime a month |
| Availability promised in contracts | 99.9 % per month from launch, with service credits, the credit for one month capped at that month's fee (B3, B7) | Measured from outside the platform; downtime and the credits are defined in the terms of service ("What the contracts promise" below) |
| Data-loss window, normal failure (RPO) | 5 minutes or less | Restore to any moment in the retained history |
| Time to recover, normal failure (RTO) | 4 hours or less | Database restored or code rolled back |
| Data-loss window, loss of a whole region (RPO) | Up to one day until the standby exists; then 5 minutes or less, normally under a minute (D4, D10) | What the last nightly copy, or later the standby, had not yet received (section 4) |
| Time to recover, loss of a whole region (RTO) | About a day until the standby exists; then 4 hours or less (D4, D10) | Restore the latest nightly copy at another host and redeploy the functions next to it; later, switch to the standby and redeploy next to it, timed in a rehearsal when it is built and twice a year after |
| Loss of the database vendor or the account | Up to 24 hours of data and up to a day to recover, from the independent nightly copies (from launch, `docs/HUMAN_TODO.md` item 1.12); as for a region if the standby, once built, is at another host (D10) | Restore from the independent copy at the exit-path host |
| Navigation to a screen already visited | under 100 ms | Served from the device |
| First load at the start of a session | under 2.5 s | On a normal connection |
| API read / write, 95 % of calls | under 300 ms / 500 ms | Measured at the server |
| KPI tile / interactive report | under 500 ms / 3 s | Slower work becomes a background job; totals may be up to a minute old (decision 022) |
| A colleague's change appears | within about 30 s at launch; about 15 s after S3 | At launch the app re-reads visible data every 30 s and when its window comes back into focus; the change feed (roadmap group S3) brings it to about 15 s (`docs/REQUIREMENTS.md` section 14, D3) |

### What the contracts promise

The platform depends on several vendors in a chain, and their own commitments do not add up to 99.9 % on the plans used (checked 7 December 2026; `docs/plan/STACK.md`, "Threat model, disaster recovery"): Vercel Pro makes none (Enterprise: 99.99 % for serving content, https://vercel.com/legal/sla); Neon commits to 99.95 % for compute on Scale, with "commercially reasonable efforts", credits of 10 % to 80 % of its own bill and outages of the underlying cloud excluded (https://neon.com/docs/legal/sla); Stripe provides its services "as is", with no commitment (https://stripe.com/en-se/legal/ssa, section 8.2); Resend commits to 99.99 % only on Enterprise (https://resend.com/legal/enterprise-terms). So the 99.9 % is the platform's own promise, and its credits are paid from its own margin.

What the platform needs from launch to keep that promise honestly:

- **Outside monitoring:** checks of the client and admin apps' health address (`/api/health`, which reaches the database) from several locations every 30 to 60 seconds (Better Stack; `docs/HUMAN_TODO.md` item 12.12). Its record is the measurement the credits are worked out from.
- **A public status page** on the main domain, updated during incidents, and **phone alerts** to the owner for *act now* alerts.
- **Terms of service** that define downtime (for example: the apps cannot be used, as the outside checks measure it, counted per calendar month, with announced maintenance up to a stated limit left out), how a customer claims, and the credit for each shortfall, never more than that month's fee (`docs/HUMAN_TODO.md` item 12.3; B7).
- **Nightly copies at a second provider**, a monthly restore check and a written procedure to come back at another host (section 4). The rehearsed switch-over to a standby region follows when the standby is switched on.

### What keeps working when a part fails (degraded modes)

| What is down | What users experience |
| --- | --- |
| The sign-in service or its vendor | People already signed in keep working: sessions are checked inside the cell (decision 014). New sign-ins wait. |
| The control plane (admin API, platform database) | Tenants keep working. Signup, billing changes, new custom domains and staff access wait. |
| The job system (worker or queue) | Screens and saving keep working. Every save writes its follow-up work (emails, webhooks, history tasks) to the outbox in the same transaction, and that work waits there until the job system returns; nothing is lost (decision 004; `docs/ARCHITECTURE.md` section 5). This record first switched the app to read-only with a banner here; the outbox already keeps every save's follow-up work safe. |
| One tenant overloading the database | That tenant is slowed by its **cap on simultaneous database work** and its rate limits; others are unaffected (decision 006). |
| The database of one cell | That cell is down until it recovers or is restored, or, once it exists, the platform switches to its standby copy (section 4). Other cells are unaffected. |
| The whole Frankfurt region | Everything is down until the platform is brought back at another host from the nightly copies, within about a day; once the standby exists, until the switch-over to it, started by hand and rehearsed to finish within 4 hours (section 4). |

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
| One tenant reads another's data | Tenant label in every key; database row-level security that fails closed; one data-access path; four database roles (three in the MVP: `erp_migrator`, `erp_client`, `erp_admin`); six kinds of automated isolation test, covering background jobs and maintenance tools as well as screens, plus an hourly check in production (decision 006) |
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
| Compromised admin API | Target (roadmap group F12, with S7; not built): it holds no credential for any cell database (`app_control` reaches the platform database only). Staff reach tenant data only through the tenant API with a short-lived, signed access grant for one tenant (decision 006). The key that signs grants is held in the key-management service, not on the server's disk or in its settings, and every use is logged (decision 011). **Today** the admin API's role `erp_admin` reaches tenant tables one tenant at a time through row-level security (for upgrades, configuration, the audit trail, export and deletion), so a compromised admin API could read tenant business data (`docs/ARCHITECTURE.md` section 3; decision 004) |
| Compromised tenant API server | It connects as `app_client`, which sees tenant tables only through row-level security and cannot read the job-queue tables; it holds no credential for the control plane; cells accept traffic only from the edge; secrets are scoped per service. Residual risk: it can set the tenant label, so it could read tenants in its own cell (stated in `docs/plan/RISKS.md`) |
| Mistake or misuse with production access | See "Who and what can touch production" below |
| Staff script misbehaves | Separate sandbox with no credentials and no network except through the gate (decision 018) |
| AI manipulated by planted text | AI acts only with the user's permissions; writes need confirmation; answers cannot load anything from the internet, so there is no outbound channel (decision 023) |
| Poisoned software dependency | Locked dependency versions; the pins check (`pnpm check`) fails on any major version other than the one `docs/SPEC.md` section 4 names; a waiting period before newly published versions are accepted and automated vulnerability and secret scanning (target, not built: the build has neither); build steps pinned to exact versions (target: the CI workflow names its actions by major version today); few dependencies by policy (decision 026) |
| Overload, or one tenant starving others | Rate limits at the edge by hostname, tenant, network address and API key; per-user limits in the API; a per-tenant cap on simultaneous database work; statement and transaction time limits; fair queues; finally a dedicated database |
| Takeover of a customer's domain | Hostnames removed from the edge the moment they are disconnected (decision 015) |
| Loss or theft of backups | Encrypted, write-once, in a separate account |
| The owner's own accounts (cloud, code, domain registrar) | Hardware security keys on every provider account, two keys stored apart, no shared passwords, a written break-glass procedure |

### Who and what can touch production

- **Production changes go only through the delivery pipeline.** Code, database changes and configuration of the infrastructure are applied by the pipeline after the automated checks pass; the build merges a part into `main` only when every check is green and the independent reviews are done (`docs/DECISIONS.md`, last `OWNER:` line); the owner gets a release note for each part and can hold a release back by writing "pause" to the session that drives the build, but does not approve each change. (Target in part: `.github/workflows/ci.yml` runs its `migrate` job after every green push to `main` once the secret of `docs/HUMAN_TODO.md` item 10.2 is set; deploys and rollback are Vercel's own, with no automatic smoke tests or rollback.)
- **The coding agent (Claude Code) never receives production credentials.** It works in the repository and in preview environments with seeded demo data. It cannot connect to a production database, a production vendor account or production secrets, and the repository rules forbid asking for them (decision 026). One exception, decided by the owner on 7 December 2026 because there is no human developer: the one-off launch steps of `docs/HUMAN_TODO.md` (first migration, platform seed and the first staff owner, items 6.1, 6.2 and 7.1), and the backup account and nightly copy job of items 2.7 and 1.12, are run by Claude Code with the hosted database's addresses and the backup account's access. After launch, migrations run from the CI pipeline (item 10.2).
- **The powerful database role, `platform_ops`, is used only for named jobs:** migrations and a short list of maintenance tools (tenant export, move, deletion, backup verification). Each use is started from the pipeline or from the admin console with a recorded approval and is written to the platform audit log. No request handler ever uses it (decision 006). (Not built: the MVP has no `platform_ops` role. Migrations run as `erp_migrator`, and tenant export and deletion run in the staff app as `erp_admin`.)
- **Database changes (migrations) follow fixed rules,** because a careless change can lock a large table and stop the service:
  - written as plain SQL files, reviewed by an automated **migration linter** (a checker that rejects known-dangerous statements, such as one that rewrites or locks a whole large table);
  - every statement runs with a lock timeout and a statement timeout, so a blocked change gives up instead of freezing the app;
  - three steps, in separate releases: **expand** (add the new shape), **backfill** (copy data in small batches), **contract** (remove the old shape once nothing uses it);
  - rehearsed first on a full-size copy of production (a database branch), by the pipeline only (not built: the CI `migrate` job applies migrations directly).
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
- **A standby copy in a second region**, a later improvement (roadmap group S7; `docs/REQUIREMENTS.md` section 8, D10): every production database copied continuously by logical replication, normally less than a minute behind (decision 005). Once it exists, it covers the loss of a whole region within 4 hours (below).
- **An independent nightly copy**, from launch (`docs/HUMAN_TODO.md` item 1.12). Every night each database is exported to write-once storage in a second region of the same jurisdiction (for the EU, Amazon S3 in Stockholm under Object Lock; `docs/plan/STACK.md`, "Backups"), in a separate AWS account. The export reads from a **database branch** (an instant copy made by the database host), not from the live database, so production is not slowed. The export job runs **inside AWS**, next to the database, over the host's private path; the monthly restore check runs next to the copies. Kept: 30 daily and 3 monthly copies, so the oldest copy is about four months old. This protects against the loss of the region until the standby exists, loss of the database vendor, a locked account, or a destructive mistake that is noticed late.
- **Above roughly 500 GB per database, nightly dumps stop being practical** (they take too long to write and far too long to restore). From that size a **continuously replicated copy at a second provider** replaces the nightly dump for that database; a standby at another host (D10) already is that copy. Its cost is in `docs/plan/COSTS.md`.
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
- **Deletion for one tenant:** after the tenant is closed, its data is kept for the period listed in `docs/plan/DATA_MODEL.md` section 8 (90 days for a customer, 30 for a trial that never paid, as the owner decided, `docs/REQUIREMENTS.md` section 9, B4), then removed from every table by tenant identifier, in batches so that the deletion itself cannot slow other tenants, and from file storage, search and the edge routing table, with a deletion certificate. Remaining copies age out of backups within about four months; this is stated in the data-processing agreement.
- **Erasure of one person** (the GDPR "right to be forgotten", for a tenant's contact, customer or former employee):
  - current values of personal fields are cleared by an ordinary, audited update;
  - the **history** of fields tagged `personal` cannot be edited, because history is append-only. It is stored encrypted with a per-record key (`record_key`); erasing the person **destroys the keys** of their records' personal history, which makes it permanently unreadable without touching the history tables;
  - a user account is replaced in `tenant_user` by a **tombstone**: an anonymous placeholder that keeps references such as "created by" valid without naming anyone;
  - logs and error reports need no erasure because they carry identifiers only;
  - documents the law obliges the tenant to keep (posted invoices, for example) are kept for their legal period, and the tenant is told which.
- **Tenant export and tenant deletion are in the MVP** (the staff app; `docs/RUNBOOK.md`); deletion in small batches is roadmap group S5 and erasure of one person is F12. All retention periods are listed in one place: `docs/plan/DATA_MODEL.md` section 8.

### Loss of a whole region

The owner wants service back within 4 hours, with at most 5 minutes of data lost, even when the whole Frankfurt region is lost, once a standby copy exists (`docs/REQUIREMENTS.md` section 8; section 14, D4). The standby is a later improvement, not a launch item (D10; roadmap group S7).

**Until the standby exists** (from launch, `docs/HUMAN_TODO.md` item 1.12): the latest nightly copy is restored at the exit-path host in another EU region (for example Amazon RDS in Stockholm, next to the copies), and the functions and the scheduled call are redeployed to the Vercel region next to it, with the new connection settings and no DNS change. Back within about a day, with at most one day of data lost. The procedure is written in the runbook and rehearsed on a small database before the first paying customer, then at production size with the first enterprise prospects.

**With the standby** (S7), built together:

- **The standby copy** of every production database in a second region, watched every minute (decision 005).
- **A switch-over command:** stop the copy, check row counts, point the platform at the standby (the connection settings in the hosting provider's environment) and redeploy the functions and the scheduled call to the hosting region next to it. On Vercel Pro this is a redeploy started by hand: functions that move to another region by themselves are an Enterprise feature, while Vercel's CDN sends traffic for the app files to the next closest region on every plan (https://vercel.com/docs/functions/configuring-functions/region, https://vercel.com/docs/regions, read 7 December 2026). **No DNS change:** every address, tenant subdomains and custom domains included, points at Vercel, which serves from any region. The platform's own CNAME target (`HOSTING_CNAME_TARGET`) is for leaving Vercel, not for losing a region.
- **A switch-back command:** the old database is rebuilt as the new standby by a fresh copy, then a planned switch-over at a quiet hour.
- **A timed rehearsal** on staging before the standby counts, then twice a year, at production size once a database passes 200 GB; each time is written into `docs/KPI_LOG.md`.
- **Every later group that adds something running in Frankfurt joins the switch-over:** the job worker of S2 (Render's only European region is Frankfurt, https://render.com/docs/regions, so it needs a second place to run) and file storage of F2 (whose files already have a copy in a second region).

**Where the standby lives is open question D10**, decided when it is switched on; it is built to work with any PostgreSQL host. Neon's only EU region is Frankfurt, and its only other European region is London (https://neon.com/docs/introduction/regions, read 7 December 2026). The options:

1. **Neon in London** (`aws-eu-west-2`), with functions in Vercel's London region (`lhr1`): one vendor and its tools. A copy of EU tenants' data sits in the UK, outside the EU; the EU's adequacy decision for the UK allows it and runs until 27 December 2031 (https://hunton.com/privacy-and-information-security-law/european-commission-renews-uk-data-adequacy-decisions, read 7 December 2026). The privacy notice and the data-processing agreement say so.
2. **Another PostgreSQL 16 host in an EU region**, for example Amazon RDS in Stockholm, Paris or Dublin, with functions in Vercel's `arn1`, `cdg1` or `dub1`: the data stays in the EU, and it also covers losing Neon or the Neon account. One more vendor and set of tools, and no automatic scaling of compute, so it is sized for full load (`docs/plan/COSTS.md`).
3. **Ask Neon for a second EU region:** Neon takes such requests, with no date or commitment.

### Loss of the database vendor or the account

Restore the independent nightly copy (`docs/HUMAN_TODO.md` item 1.12) at the exit-path database host in an EU region and redeploy the application next to it, unless the standby, once built, already runs at another host (option 2 above). This is the same procedure as for the loss of the region until the standby exists, and as leaving the vendor, written as a runbook and rehearsed on staging. For a database of several hundred gigabytes it can take most of a day.

## 5. Proof and review

- **Automated proof.** In the MVP, `pnpm verify` runs on every change (types, lint, the registered checks, the fast tests), and the slower suites (end-to-end, accessibility, the isolation and permission suites K1 and K2, the speed and upgrade measurements, the restore rehearsal) are separate commands, all run at acceptance (`docs/BUILD_REPORT.md`). The tiers of decision 026 (a nightly run, load tests before each scale step) apply to the work after it.
- **Security review is done by Claude** (owner decision, 7 December 2026; `docs/REQUIREMENTS.md` section 12): a threat model kept up to date (`docs/THREAT_MODEL.md`), and an independent Claude review, by a session that has not seen the work, of every change to tenant isolation, sign-in and permissions before it ships. Before launch it also tests the deployed system, in place of a paid penetration test. There is no human security engineer and no paid penetration test.
- **Residual risk, accepted by the owner.** Automated checks and an independent AI reviewer catch a great deal, but they share blind spots with the AI that wrote the code, and no person looks at the foundations. The isolation and permission suites, which prove behaviour by running it, are the main protection against that.

## 6. Compliance: what the architecture supplies and what the company must do

| Area | Supplied by the architecture | Must be done by the company |
| --- | --- | --- |
| Access control | Single sign-on, two-factor, per-tenant policies, least-privilege roles, time-limited staff access with reasons | Access policy; joiner/leaver process; quarterly access reviews |
| Audit and evidence | Append-only, tamper-evident audit logs; configuration history; proof reports from automated checks | Keeping evidence for the audit period; an auditor |
| Change management | Every change goes through automated checks, a preview and the record of the independent review; production reachable only through the pipeline; one-click rollback | A written change policy. **A second reviewer**: auditors expect changes to be approved by someone other than their author. Here that is the independent Claude review; whether an auditor accepts it is settled only if and when certification is pursued. |
| Data protection | Encryption, isolation, region choice, per-tenant export and deletion, per-person erasure, retention settings, telemetry without personal data | Data-processing agreement; published subprocessor list; records of processing; impact assessment for AI features; an EU representative if the company is outside the EU |
| Availability | Backups with tested restores (nightly copies at a second provider from launch), a standby region with a rehearsed switch-over (later), outside monitoring, status page, degraded modes | Incident response plan; business continuity plan; customer communication; the production-size recovery rehearsal |
| Vulnerability management | Dependency and secret scanning; isolation tests; hourly production check | The independent Claude security reviews above; a way to report vulnerabilities. No paid penetration test is planned (owner decision) |
| Vendor management | Few vendors, each replaceable, all with security attestations | Vendor reviews; signed agreements with each (today Vercel, Neon, Stripe, Resend, Sentry, Amazon Web Services for the nightly copies (item 1.12) and Better Stack (item 12.12), and Anthropic once AI chat is on; `docs/HUMAN_TODO.md` items 12.4 and 12.5) |
| People | — | Security training, background checks, managed laptops |
| Certification | Controls designed for SOC 2 Type II and ISO 27001 | Later, and only if pursued: the audits themselves by an external auditor, the one outside party the plan needs, usually with a compliance-automation tool; typically six to twelve months from start to a Type II report |
| Accessibility | Components and tests aimed at WCAG 2.2 AA | A conformance report for buyers, from the automated scans and the owner's walk-through with a screen reader (`docs/HUMAN_TODO.md` item 9.5); in place of a periodic manual audit by a person, an independent Claude review of accessibility (decision 002; `docs/REQUIREMENTS.md` section 1) |
| AI regulation | Users are told when they are talking to AI; AI use is logged and can be switched off | Legal review of obligations under the EU AI Act as they phase in |

## Consequences

- Two monitoring tools, both replaceable, at tens of dollars a month to start.
- The availability target is 99.9 %, promised in contracts from launch with service credits that no vendor backs; a missed month is paid from the platform's own margin, the credit for one month capped at that month's fee (`docs/plan/RISKS.md`, risk 7).
- The nightly copies run from launch: about $40, $190 and $900 a month at 100, 1,000 and 5,000 tenants (`docs/plan/COSTS.md`). Until the standby exists, losing the Frankfurt region costs about a day and up to a day of data. The standby, when built, adds about $160, $650 and $2,750 a month, roughly half again the database bill, or double if it must run at full size; its switch-over is started by hand on Vercel Pro.
- When the job system is down, saving continues and the follow-up work waits in the outbox until it returns (section 1). No save can lose its follow-up work, because the outbox row is written in the same transaction as the save. (This record first made the app read-only then.)
- Restores are side-by-side, never in place. Recovering from a mistake therefore takes a deliberate copy-back step, and never undoes numbers, postings or sent messages.
- The software alone will not pass an audit. The organisational column is real work and real cost, listed in `docs/plan/COSTS.md`. It includes no human security review (owner decision); an external auditor is needed only if certification is pursued.

## When to revisit

- A customer contract requires recovery within minutes after a regional failure, or switch-overs use up the month's allowed downtime: move to Vercel Enterprise, whose functions move to another region by themselves, and automate the switch-over.
- Measured uptime below 99.9 % in any month: find the cause and weigh the vendors' higher plans against the credits paid.
- Monitoring bills grow faster than usage: move the telemetry destination to Grafana Cloud.
