# 016. Background jobs and the workflow engine

**Status (7 December 2026): Holds, with changes.** The MVP has the transactional outbox but no job system: each change writes its outbox rows inside `commitChange`, and a scheduled call once a minute (`/api/internal/cron`) works through them in batches, with retries and repeat-safe handlers (`docs/ARCHITECTURE.md` §4 and §5; R44). Its handlers run inside the transaction that claims the rows, so the rule "no waiting on the outside world inside a transaction" below applies from the job system on. pg-boss, the dispatcher, the always-running worker and the `app_dispatch` login are roadmap group S2; Vercel functions do not run all the time, so S2 adds a small container host (for example Render or Fly) or a managed queue beside the MVP's stack (`docs/plan/ROADMAP.md`, "Where the MVP's stack runs out"). The role names here (`app_client`, `app_dispatch`) are those of the target design (decision 006); the MVP's logins are `erp_client`, `erp_admin` and `erp_migrator`. Workflows, automations and approvals are roadmap group F5; the MVP has none.

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** medium. The job queue sits behind a small interface and can be swapped; the workflow definition format and the run tables are harder to change once tenants have built automations.
- **Covers:** workflow and automation engine (triggers, schedules, approval chains, retries, long-running steps); background jobs and queues.

## In plain language

Much of an ERP's work happens after the user has clicked: sending an email, producing a PDF, running an automation, waiting three days for a manager's approval. Two things are decided here.

1. **The job queue** (the list of work waiting to be done in the background) lives **inside the same PostgreSQL database as the tenant's data**, using the open-source library **pg-boss**. Every business change writes a one-line note, "this happened", in the same database transaction (the *outbox*). A dispatcher turns notes into jobs. So a job can never be lost, and never runs for a change that was cancelled.
2. **The workflow engine** that tenants and staff configure visually is **the platform's own**, with its state stored in ordinary tenant tables. A bought workflow service is not used for it.

Two safety rules run through everything below. **A job never carries business data, only identifiers**, and the part of the system that can see all tenants' jobs can see nothing else. **Anything that waits (an approval, a timer, a schedule) is a row in a tenant table, not something only the queue knows**, so the queue itself can be thrown away and rebuilt.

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
| Vercel Workflows / Queues | Workflows generally available; Queues still beta; about $3,000/month at 50 million steps. https://vercel.com/docs/workflows/pricing | Rejected on 5 December 2026. Now **Vercel Queues is the runner-up for S2**: the managed queue inside the kept stack (`docs/plan/STACK.md`). pg-boss stays the default because a queue inside PostgreSQL is restored with the data and keeps tenant payloads in the database |

## Decision

### Job queue

- pg-boss runs in every database that holds tenants (shared and dedicated). Jobs are grouped by tenant, with a concurrency limit per tenant per queue.
- **Transactional outbox, and nothing else, inside the business transaction.** The record engine writes one small row to `outbox` (tenant, event identifier, kind, record identifier) in the same transaction as the business change. It does not create jobs there. This keeps every save short and keeps the application's ordinary database role away from the queue tables.
- **The dispatcher** is the only part of the worker that looks across tenants. It connects with the `app_dispatch` role (decision 006), which can read identifiers and timestamps only: new outbox rows, due waits and schedules, and the queue library's own tables. It turns them into jobs about once a second. It cannot read a business table.
- **Job payloads carry identifiers only**: "tenant T, event E, record R". No field values, no email text, no file contents. A break-in that reads the queue learns that something happened, not what.
- **Handlers** run in a separate part of the worker with the `app_client` role, inside `withTenant` for the job's tenant, through the same record engine as the API. A handler cannot see the queue tables or another tenant's rows. The automated isolation tests run every handler against the marked test tenants (decision 006, "background paths").
- **No waiting on the outside world inside a transaction.** A handler reads what it needs in one short transaction, calls the outside service (email, webhook, AI, PDF, file storage) with no transaction open, and records the outcome in a second short transaction. Bulk work (imports, mass updates, recomputation after a publish) runs in batches of at most 1,000 rows per transaction. Both rules exist because one long transaction delays the change feed for every tenant in the database (decision 013).
- Every job handler is **idempotent** (safe to run twice) and has a time limit, a retry policy and a dead-letter destination. Failed jobs are visible in the admin app in plain language.
- Queues are separated by kind (interactive, automation, bulk import/export, PDF) so that a bulk import cannot delay a password email.
- **The queue is disposable.** After a restore or a tenant move the queue tables are emptied and re-armed from the durable rows: undelivered `outbox` entries, `workflow_wait`, `schedule_state` and open `approval_task` rows.
- The queue is used through a small internal interface (`enqueue`, `schedule`, `handle`), so the library can be replaced.

### Workflow and automation engine

- A workflow is a **config object** (decision 009): a trigger and a graph of steps. Triggers: record created / changed / deleted with a condition, a schedule in the tenant's time zone, a button, an incoming webhook, an API call. Step types are an extension point (decision 010): condition, create or update record, send email, notify, approval, wait, call webhook, AI step, staff-script step.
- **Run state is the platform's own data**: `workflow_run`, `workflow_step_run`, `workflow_wait`, `approval_task`. Each step is executed as one job. A wait ("three days", "until the 1st of the month") is a row in `workflow_wait` with a due time; the dispatcher creates the job when it falls due. An approval is a row in `approval_task` that appears in the approver's inbox; the decision resumes the run. Nothing "sleeps" in a vendor's system or only in the queue.
- A run is pinned to the version of the definition it started with.
- **Limits** (per plan, enforced): runs per month, steps per run (default 100), loop size, and a maximum chain depth of five so that automations triggering each other cannot loop forever.
- **Whose rights a workflow uses** (decision 012): the user who triggered it, or a named service role that an admin attached when publishing. Nobody can attach a role that holds more than they hold themselves. Incoming webhook triggers must be signed and run as a declared role.
- Workflows and their visual editor are roadmap group F5 (the MVP has neither). The AI step comes with F13 and the staff-script step with F18. A step that calls an outside system (such as "call webhook") goes only through an approved connector and the gate for outgoing calls, built with F5 (`docs/plan/BUILD_ORDER.md`, part 8; `docs/REQUIREMENTS.md` section 14, C6).
- Tenant admins see the run history of their own workflows, with the reason for any failure.

### Why the workflow state is not bought

An approval that waits five days must be listed in someone's inbox, filtered by permissions, exported and deleted with the tenant, moved with the tenant to a dedicated database, and kept in the tenant's region. All of that is free if the state is tenant data, and awkward if it lives in an outside service.

## Consequences

- No additional vendor and no per-execution fee. The cost is database capacity.
- Job data follows the tenant: region, backup, export, deletion and dedicated databases all work without special cases.
- The dispatcher checks every database it serves about once a second. This is trivial for a handful of shared databases. Each dedicated database adds a loop of its own, and a database that is asked a question every second never goes to sleep. So for a dedicated database whose tenant has nobody signed in and nothing due soon, the dispatcher notes the next due time, stops checking, and lets the database suspend; a new request or the due time wakes it. A dedicated database in daily use is awake during that tenant's working hours and is priced accordingly (`docs/plan/COSTS.md`).
- Every save writes several rows: the record, its history entry, the change-feed entry and the outbox entry. This "write amplification" is measured per save when history and the change feed arrive (roadmap groups F1 and S3) and has a budget; the MVP's save writes the record, its `search_index` row (kept for every tenant, whatever the plan), one audit row and its outbox rows (`docs/ARCHITECTURE.md` sections 3 and 5). The audit hash chain is not built (roadmap group F12); once it is, it is computed afterwards in batches, not inside the save (decision 025).
- The platform owns a workflow interpreter. It is deliberately small: a state machine over step rows, with the difficult parts (timers, retries, fairness) delegated to pg-boss.
- pg-boss documents that concurrent fetches can briefly exceed a group limit. Limits are therefore fairness controls, not exact guarantees; anything that must be strictly one-at-a-time (gap-free numbering) is protected by a database lock instead.

## When to revisit

- A database sustains more than roughly 1,000 jobs per second, or queue tables become a visible share of database load: move the bulk queues to a managed queue behind the same interface, keeping the outbox.
- More than a few hundred dedicated databases in one region: give them their own worker processes (decision 006).
- Internal multi-step processes (tenant provisioning, tenant moves) become hard to follow as chained jobs: adopt DBOS for those only.
- pg-boss maintenance stalls (it is a single-maintainer project): DBOS is the replacement.
