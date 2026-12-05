# 016. Background jobs and the workflow engine

- **Status:** accepted, 5 December 2026
- **Reversibility:** medium. The job queue sits behind a small interface and can be swapped; the workflow definition format and the run tables are harder to change once tenants have built automations.
- **Covers:** workflow and automation engine (triggers, schedules, approval chains, retries, long-running steps); background jobs and queues.

## In plain language

Much of an ERP's work happens after the user has clicked: sending an email, producing a PDF, running an automation, waiting three days for a manager's approval. Two things are decided here.

1. **The job queue** (the list of work waiting to be done in the background) lives **inside the tenant's own PostgreSQL database**, using the open-source library **pg-boss**. A job is added in the same database transaction as the business change that caused it, so a job can never be lost, and never runs for a change that was cancelled.
2. **The workflow engine** that tenants and staff configure visually is **the platform's own**, with its state stored in ordinary tenant tables. A bought workflow service is not used for it.

## Context

Needs: adding work atomically with a data change; per-tenant fairness so one tenant cannot starve the others; delays, schedules, retries with back-off; approvals that wait days; a dashboard; data staying in the tenant's region; as few vendors as possible.

## Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **pg-boss** (PostgreSQL library, MIT licence) | Version 12.41. Jobs can be created inside an existing database transaction through adapters for the common query libraries. Cron schedules, delays, retries with exponential back-off, dead-letter queues, priorities, a dashboard, and **per-group concurrency limits enforced in the database** (the "group" will be the tenant). No licence cost. Sources: https://pgboss.io/ , https://pgboss.io/api/workers , https://github.com/timgit/pg-boss/releases | **Chosen** |
| Graphile Worker (PostgreSQL library) | Still version 0.18. Always uses LISTEN/NOTIFY, which conflicts with pooled connections; no per-key concurrency above one; no dashboard. https://worker.graphile.org/docs/faq | Rejected |
| DBOS Transact (PostgreSQL library for durable workflows, MIT) | Good match technically: queues with per-tenant concurrency and rate limits. Smaller community; its management console is a paid service ($99–$499/month plus usage). https://docs.dbos.dev/typescript/tutorials/queue-tutorial , https://www.dbos.dev/dbos-pricing | Runner-up |
| Inngest (managed) | About $1,499/month at 50 million executions. All data stored in the United States; cross-tenant fairness needs an Enterprise contract. https://www.inngest.com/pricing , https://www.inngest.com/security | Rejected: EU residency |
| Trigger.dev v4 (managed) | EU execution region exists; where run data is stored could not be confirmed. About $2,000/month at 50 million runs. https://trigger.dev/pricing | Rejected: unverified residency, cost |
| Temporal Cloud (managed) | The reference product for durable workflows, EU regions, tenant fairness. About $2,100/month at 50 million actions, and the most complex programming model on this list. https://temporal.io/pricing | Rejected for a solo builder |
| Cloudflare Workflows and Queues | Generally available and cheap (about $400/month at 50 million steps). Cannot enqueue inside a PostgreSQL transaction and has no documented per-tenant fairness. https://developers.cloudflare.com/workflows/reference/limits/ | Rejected as the core queue |
| Vercel Workflows / Queues | Workflows generally available; Queues still beta; about $3,000/month at 50 million steps. https://vercel.com/docs/workflows/pricing | Rejected |

## Decision

### Job queue

- pg-boss runs in every cell database. Jobs carry `tenant_id` and are grouped by tenant, with a concurrency limit per tenant per queue.
- **Transactional outbox:** the record engine writes an event row (`outbox`) and, where needed, the job itself in the same transaction as the business change. The worker turns events into work: automation triggers, webhooks, emails, search and rollup updates.
- A separate **worker** process per cell executes jobs. It uses the same `withTenant` path and the same record engine as the API, so a job cannot escape tenant isolation or permissions.
- Every job handler is **idempotent** (safe to run twice) and has a time limit, a retry policy and a dead-letter destination. Failed jobs are visible in the admin app in plain language.
- Queues are separated by kind (interactive, automation, bulk import/export, PDF) so that a bulk import cannot delay a password email.
- The queue is used through a small internal interface (`enqueue`, `schedule`, `handle`), so the library can be replaced.

### Workflow and automation engine

- A workflow is a **config object** (decision 009): a trigger and a graph of steps. Triggers: record created / changed / deleted with a condition, a schedule in the tenant's time zone, a button, an incoming webhook, an API call. Step types are an extension point (decision 010): condition, create or update record, send email, notify, approval, wait, call webhook, AI step, staff-script step.
- **Run state is the platform's own data**: `workflow_run`, `workflow_step_run`, `approval_task`. Each step is executed as one job. A wait is a scheduled job. An approval is a row in `approval_task` that appears in the approver's inbox; the decision resumes the run. Nothing "sleeps" in a vendor's system.
- A run is pinned to the version of the definition it started with.
- **Limits** (per plan, enforced): runs per month, steps per run (default 100), loop size, and a maximum chain depth of five so that automations triggering each other cannot loop forever.
- Workflows run as a declared service role or as the triggering user (decision 012).
- Tenant admins see the run history of their own workflows, with the reason for any failure.

### Why the workflow state is not bought

An approval that waits five days must be listed in someone's inbox, filtered by permissions, exported and deleted with the tenant, moved with the tenant to a dedicated database, and kept in the tenant's region. All of that is free if the state is tenant data, and awkward if it lives in an outside service.

## Consequences

- No additional vendor and no per-execution fee. The cost is database capacity.
- Job data follows the tenant: region, backup, export, deletion and dedicated databases all work without special cases.
- The worker must poll every active cell. This is trivial for a handful of cells; dedicated-database tenants add one polling loop each.
- The platform owns a workflow interpreter. It is deliberately small: a state machine over step rows, with the difficult parts (timers, retries, fairness) delegated to pg-boss.
- pg-boss documents that concurrent fetches can briefly exceed a group limit. Limits are therefore fairness controls, not exact guarantees; anything that must be strictly one-at-a-time (gap-free numbering) is protected by a database lock instead.

## When to revisit

- A cell sustains more than roughly 1,000 jobs per second, or queue tables become a visible share of database load: move the bulk queues to a managed queue behind the same interface, keeping the outbox.
- Internal multi-step processes (tenant provisioning, tenant moves) become hard to follow as chained jobs: adopt DBOS for those only.
- pg-boss maintenance stalls (it is a single-maintainer project): DBOS is the replacement.
