# Spec of track T02A: the job worker and the outbox handlers

Work group S2 of `docs/plan/ROADMAP.md`, first half of part 2 of `docs/plan/BUILD_ORDER.md`. The
design is `docs/design/part-02.md` (sections 2.1 to 2.12, 3, 4, 5, 6, 10; the parts headed
T02A). Where this spec names a table, a function or a file without its full shape, the shape is
in that design. Requirement ids are `Q2.1` to `Q2.19`; step ids `T02AS01` and so on; migrations
`0200` to `0249`.

## Where the track starts

- The track needs no other track. Track T00 (the frozen-contract guard, `--gate`, `pnpm
  contract:record`, `pnpm accept:run --only … --strict`) is merged into the branch before the
  build starts; if `pnpm contract:record` is missing, write the record line in the form of
  `docs/design/part-00.md` by hand (`autobuild/CHAIN.md`, rule 6, repairs the manifest at merge).
- Every write goes through `commitChange` (`packages/db/src/write-path.ts`), which writes one
  `tenant.outbox` row per event. Nothing delivers them: `outboxHandlers` in
  `packages/server/src/cron.ts` is empty on `main` (parts 1, 3 and 5 add entries in their own
  tracks), and `processOutbox` is called once a minute by `outboxJob()` in the `jobs` list of
  that file.
- `enqueueJob(tx, name, payload)` in `packages/server/src/adapters/jobs.ts` writes an outbox row
  with topic `job.<name>`; no product code calls it.
- The invitation email and the sign-in code email are sent inside the request
  (`packages/server/src/auth/instance.ts`).
- The only clock is the route `/api/internal/cron` (`packages/server/src/routes/cron.ts`, every
  minute, `CRON_SECRET`, a 20-second budget, cursor `cron.sweep`). The admin API has no such route.
- Three database roles (`docs/contracts/tenancy.md` §1); row-level security is forced and binds
  the owner too, so no role reads a tenant table across tenants.
- `inTenantTransaction` (`packages/db/src/tenant-db.ts`) sets the tenant and a statement timeout
  of 10 seconds; a transaction has no limit of its own. PostgreSQL is version 16.
- `tools/checks/layout.mjs` allows exactly 2 apps and 14 packages; `tools/checks/db-access.mjs`
  allows drivers only in `packages/db`.
- No container host account exists. Nothing is deployed.

## Requirements

- **Q2.1 The queue library and its tables.** `pg-boss` 12.41.0 is pinned in the catalog of
  `pnpm-workspace.yaml` and used only by `packages/db` (`tools/checks/db-access.mjs` knows
  `pg-boss` and `pg`). Migration `0200_jobs_queue.sql` holds exactly the construction plan of
  that version for schema `pgboss`; a test fails when the file and
  `getConstructionPlans('pgboss', { createSchema: true })` differ. The file is in
  `THIRD_PARTY.md`. No process runs pg-boss's own migration or any other DDL at run time.
- **Q2.2 A fourth role and the pointer table.** `pnpm db:setup` creates `erp_dispatch`.
  Migration `0201_jobs_tables.sql` creates schema `jobs` with `jobs.due`, `jobs.schedules`,
  `jobs.workers`, `jobs.failures`, their policies and grants, exactly as design section 3, and
  stops with a clear message when the role is missing. `erp_dispatch` holds nothing outside
  `jobs` and `pgboss`. An app role can insert a pointer for its own tenant and can do nothing
  else in `jobs`.
- **Q2.3 A change writes its pointers.** `commitChange` inserts one `jobs.due` row per outbox
  row, in the same transaction; a change that rolls back leaves neither. An event may carry
  `availableAt`; the outbox row's `available_at` and the pointer's `run_at` take it.
- **Q2.4 "Done" per event and job.** Migration `0202_jobs_done.sql` creates `tenant.jobs_done`.
  `markEventDone` and `failEvent` (`@erp/db`) behave as design section 4. A second
  `markEventDone` for the same event and job changes nothing.
- **Q2.5 The queue client.** `packages/db/src/queue.ts` (entry `@erp/db/queue`) offers what
  design section 4 lists and runs a whole cycle (create queues, send, fetch, complete, fail,
  retry, dead letter, schedules, heartbeat, failures) connected as `erp_dispatch`. The six
  queues have the policies of design 2.5.
- **Q2.6 Registering work.** Package `packages/jobs` (`@erp/jobs`) exports `defineJob`,
  `onEvent`, `defineSchedule`, `enqueueJob`, `jobEvent`, `cancelJob`, `registerOutboxHandlers`
  with the shapes of design section 10. Refused at registration: a name used twice; a name that
  starts with `staff.` on another queue than `staff`, or the reverse; `onEvent` for a staff job;
  a schedule under 60 seconds. `packages/server/src/adapters/jobs.ts` re-exports `enqueueJob`
  with its present signature.
- **Q2.7 Dispatch.** `dispatchOnce` moves due pointers into the queue as design section 4
  describes: one queue job per subscribed job, exact topic before `<prefix>.*`; `job.<name>` to
  that job; topics without a subscriber settled in batches; an unknown job name left for 10
  tries, then a failure `unknown_job`. A pointer delivered twice queues one job.
- **Q2.8 Running a job.** `runJob` gives the handler the context of design section 10 and
  behaves as design section 4: skipped when recorded as done, when the outbox row is gone or
  processed, when the tenant is closed or gone, when the tenant lacks the job's feature; a
  20-second limit through `signal`; `ctx.commit` makes the database effect and "done" one
  transaction; `again` queues a continuation without using an attempt; a throw is retried with
  the queue's delays; after the last attempt `failEvent` runs and a row of `jobs.failures`
  appears. Nothing but a code and a scrubbed message of the error is stored anywhere.
- **Q2.9 Existing handlers run on the queue.** Every entry of `outboxHandlers`
  (`packages/server/src/cron.ts`) is a job `on.<key>` on queue `interactive`, called with `{ id,
  tenantId, topic, payload, attempts }`. `outboxJob()` is no longer in the `jobs` list of that
  file; the other entries of the list are untouched. `processOutbox` and its tests stay.
- **Q2.10 Worker processes.** `pnpm worker` (`apps/worker/src/main.ts`, role `client`, queues
  `interactive`, `automation`, `bulk`, `pdf`, dispatcher on) and `pnpm worker:staff`
  (`apps/admin/server/worker.ts`, role `admin`, queue `staff`, dispatcher off). Each writes a
  heartbeat every 10 seconds. On `SIGTERM` a worker takes no new job and lets running jobs end
  for up to 25 seconds. `tools/dev/stack.mjs` starts and stops both. The upgrade rehearsal
  (`pnpm rehearse:upgrade`) runs a worker for build A and one for build B and reports jobs lost
  or run twice.
- **Q2.11 The stand-in.** The cron route of the client API runs `drainOnce({ budgetMs: 12000 })`
  before the sweep when `DISPATCH_TENANT_DATABASE_URL` is set and no `worker` heartbeat is
  younger than 30 seconds; with a live worker it does not. The admin API gains
  `/api/internal/cron` (same secret rule, entry in `apps/admin/vercel.json`) that drains queue
  `staff` under the same condition for kind `staff`. A drain pass writes the log line
  `drain.run`.
- **Q2.12 Schedules.** `defineSchedule` rows live in `jobs.schedules`; a due schedule is claimed
  by one process and queues one job per active tenant. Two workers do not run one schedule twice
  for the same tenant and time.
- **Q2.13 Rebuild.** `pnpm jobs:rebuild [--tenant <id>]` writes pointers for every outbox row
  with `processed_at is null and attempts < 10`. After the queue's tables are emptied, a rebuild
  and a worker deliver every unprocessed event once.
- **Q2.14 Transaction limits.** A tenant transaction of an app role ends after 5 seconds in an
  API process and 30 seconds in a worker (`setTransactionLimitMs`; `TENANT_TX_LIMIT_MS`
  overrides, 0 is off; the migrator is exempt): the running statement is cancelled, later
  statements reject with `TransactionTimeoutError`, the transaction rolls back, and the pooled
  connection is returned without a tenant. Log lines `tx.slow` (over half the limit) and
  `tx.timeout`. The database backstops of design 2.10 are set in the statement that sets the
  timeout today. A request flow that does not fit is moved into a `bulk` job, not exempted.
- **Q2.15 The invitation email is a job.** `auth.invitation.email` (queue `interactive`,
  feature `core`) on topic `invitation.create` sends the email the request sends today, with
  the same text, the link built from the tenant's primary host. The request no longer sends it.
  The sign-in code email stays in the request. `docs/RUNBOOK.md` no longer says the scheduled
  job sends queued email.
- **Q2.16 Staff API.** Procedures `jobs.overview`, `jobs.failures`, `jobs.retry`, `jobs.discard`
  with the inputs, outputs and permissions of design section 4; permissions `jobs.read` (roles
  `owner`, `support`) and `jobs.manage` (`owner`) in `packages/api-contract-admin/src/roles.ts`;
  retry and discard write a staff audit row.
- **Q2.17 Staff page.** `/operations` in `apps/admin` shows workers, queues, waiting pointers
  and the failures, with Retry and Discard for a staff member who holds `jobs.manage`. Text
  comes from the catalog; layout uses logical directions.
- **Q2.18 Isolation.** Every attack case of design section 5 (T02A) exists and passes.
  `tools/kpi/k1.mjs` requires a case titled `tenant job <name>: …` for every registered job,
  `on.<key>` jobs included, and `pnpm kpi:k1:selftest` proves that a job without a case fails
  the KPI.
- **Q2.19 The repository knows the new parts.** `tools/checks/layout.mjs` and the imports check
  allow `packages/jobs` (imports `@erp/db` only) and `apps/worker`; staff jobs are defined only
  in `packages/server-admin`; `.env.example` and the env check know
  `DISPATCH_TENANT_DATABASE_URL` and `TENANT_TX_LIMIT_MS`; `docs/HUMAN_TODO.md` has the lines of
  design section 8 that concern T02A; `docs/HOWTO.md` gains "Add a job", "React to an event" and
  "Add a schedule".

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; every tenant table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the four `jobs.*` procedures included | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 requests; 0 jobs lost or run twice | `pnpm kpi:k4 --gate` |
| KJ1 delivery | 2,000 events, two jobs each, worker killed five times: 0 lost, 0 database effects twice | `pnpm kpi:jobs --gate` |
| KJ2 delay | p95 from commit to handler start at most 3 s with a worker | `pnpm kpi:jobs --gate` |
| KJ3 fairness | another tenant's jobs wait at most 5 s at p95 while one tenant has 2,000 queued | `pnpm kpi:jobs --gate` |
| K3, K5 to K7 | not worse than `autobuild/kpi.json` at the start (K3: the transaction prologue changes) | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

`pnpm kpi:jobs` is `tools/kpi/jobs.mjs`; it writes KJ1 to KJ3 into `autobuild/kpi.json` and
`docs/KPI_LOG.md` and is suite `kpi:jobs` of `tools/accept/suites.json`.

## What changes for people using the app

An invitation email arrives a second or two after the click; while no worker host exists, within
about a minute. A request that holds a transaction longer than 5 seconds fails with an error.
Staff get the page Operations. Nothing else.

## Frozen clauses changed

`docs/contracts/tenancy.md` §1 (a fourth role; new §1.8; §1.4 adds schema `jobs` and `INSERT` on
`jobs.due`), §4.1 (the transaction deadline), §5.1 and §5.2 (the pointer; `markEventDone`,
`failEvent`; `availableAt`), §5.4 (the product no longer calls `processOutbox`; `outboxHandlers`
entries are called by the queue), new §5.5 (delivery). Wording: design section 6. No frozen test
file is expected to change; one that fails because of the fourth role or the pointer insert is
changed under the same record line. Each change has a record line in `docs/DECISIONS.md` and an
independent review.

## Out of scope

- The container host, any deployment, any account.
- Automations, PDFs, webhooks, imports as jobs: the later parts that own them.
- The sign-in code email, the usage sweep, the domain re-check and every entry other parts add
  to the `jobs` list of `cron.ts`: they stay where they are.
- The record index fill of part 1 (T02B moves it).
- Alert rules in a hosted tool (a line in `docs/HUMAN_TODO.md`).
- Cleaning old outbox rows.

## Decisions taken by default

- A handler acts as the system actor; it never carries the permissions of the user who caused
  the event.
- Every job names a feature key; today's jobs name `core`. No new feature key.
- One queue per tenant database; a worker serves every configured database id.
- The worker is started with `pnpm`, without a container file; the host line in
  `docs/HUMAN_TODO.md` names the two commands.
- Tests run jobs in the test process with `runJobsUntilIdle()`; the browser suite and the KPIs
  use real worker processes.
- pg-boss opens its own `pg` pool (at most 4 connections) as `erp_dispatch`; it is the only use
  of that driver.
- If an existing request flow breaks the 5-second limit on the build machine, the step that adds
  the limit moves that flow into a `bulk` job and says so in its report.

## Step outline

Tier and effort are suggestions. Fable is used only for the independent reviews of changes to
isolation, sign-in and permissions; those steps come first where their dependencies allow. No
step is a design step: the forks are decided in the design.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T02AS01 | The queue library and its schema | build | Catalog pin, `THIRD_PARTY.md`, `db-access` check, `0200_jobs_queue.sql`, the test that compares it with the construction plan. Proven by `pnpm db:migrate`, `pnpm check`, `pnpm test packages/db/test/queue-schema.test.ts` | opus, medium | none | Q2.1 |
| T02AS02 | Role `erp_dispatch`, schema `jobs`, `tenant.jobs_done` | build | `tools/db/setup.mjs`, `DbRole` `'dispatch'`, `0201_jobs_tables.sql`, `0202_jobs_done.sql`, extras and row factory, `packages/db/test/jobs-roles.test.ts`, `tenancy.md` §1 with its record line. Proven by `pnpm db:setup`, `pnpm db:migrate`, the test, `pnpm test:contract` | opus, high | fable, high (isolation) | Q2.2, Q2.4 |
| T02AS03 | Transaction limits | build | Deadline and backstops in `packages/db/src/tenant-db.ts`, `TransactionTimeoutError`, `setTransactionLimitMs`, log lines, `packages/db/test/tx-limit.test.ts`, `tenancy.md` §4.1 with its record line. Proven by the test and `pnpm verify` | opus, high | fable, high (isolation: the function that sets the tenant) | Q2.14 |
| T02AS04 | The write path writes pointers | build | `commitChange` pointer insert, `availableAt`, `markEventDone`, `failEvent`, tests, `tenancy.md` §5 with its record line. Proven by `pnpm test packages/db` and `pnpm test:contract` | opus, high | fable, high (isolation: the write path) | Q2.3, Q2.4 |
| T02AS05 | The queue client | build | `packages/db/src/queue.ts`, the six queues, `packages/db/test/queue.test.ts` (a whole cycle as `erp_dispatch`, which owns nothing afterwards). Proven by the test | opus, high | opus, high | Q2.5 |
| T02AS06 | Package `@erp/jobs`: registry, dispatcher, runner | build | `packages/jobs` with `@erp/jobs/testing`, layout and imports checks, `registerOutboxHandlers`, `packages/server/src/jobs/index.ts`, `outboxJob()` out of the list; tests of every case of Q2.6 to Q2.9. Proven by `pnpm test packages/jobs`, `pnpm check` | opus, high | opus, high | Q2.6, Q2.7, Q2.8, Q2.9, Q2.19 |
| T02AS07 | The invitation email as a job | build | `packages/server/src/jobs/invitation-email.ts`, the request path without the send, tests, the invitation flow of `e2e` waiting for the mail. Proven by `pnpm test packages/server/test/background`, `pnpm test packages/server/test/contract` | opus, medium | fable, high (sign-in: the invitation link) | Q2.15 |
| T02AS08 | Staff procedures and permissions | build | `jobs.*` in `packages/api-contract-admin` and `packages/server-admin`, the two permissions, staff matrix rows, `packages/server-admin/test/jobs.test.ts`. Proven by the test and `pnpm kpi:k2 --gate` | opus, medium | fable, high (permissions) | Q2.16 |
| T02AS09 | Worker processes | build | `apps/worker`, `apps/admin/server/worker.ts`, `startWorker`, heartbeat, stop on `SIGTERM`, `pnpm worker`, `pnpm worker:staff`, `tools/dev/stack.mjs`, `.env.example`; a test that kills a worker in the middle of a job. Proven by that test and `pnpm test:e2e` | opus, medium | opus, high | Q2.10, Q2.19 |
| T02AS10 | The stand-in: drain mode in both cron routes | build | `drainOnce`, the client route, the admin route with its `vercel.json` entry and deploy-config check, tests with and without a heartbeat. Proven by `pnpm test packages/server/test/background`, `pnpm test packages/server-admin`, `pnpm check` | opus, medium | fable, high (a new route of the admin API opened by a secret) | Q2.11 |
| T02AS11 | Schedules and rebuild | build | `defineSchedule`, `claimSchedules`, `pnpm jobs:rebuild`, tests (two workers, one schedule; rebuild after the queue is emptied). Proven by `pnpm test packages/jobs` | opus, medium | none | Q2.12, Q2.13 |
| T02AS12 | The Operations page | build | Route `apps/admin/src/routes/operations`, components in `packages/blocks-staff`, catalog text, `e2e/admin/operations.spec.ts`. Proven by `pnpm test:e2e` | sonnet, high | none | Q2.17 |
| T02AS13 | Isolation hardening | harden | The attack cases of design section 5, the job dimension of `tools/kpi/k1.mjs` with its selftest, a case for every job found. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k1:selftest` | opus, high | opus, high | Q2.18 |
| T02AS14 | Measurements | build | `tools/kpi/jobs.mjs` (`pnpm kpi:jobs`, suite `kpi:jobs`), workers in `tools/rehearse/upgrade.mjs`. Proven by `pnpm kpi:jobs --gate`, `pnpm kpi:k4 --gate` | opus, medium | none | Q2.10, KJ1 to KJ3 |
| T02AS15 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:jobs --strict`, then `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T02AS16 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (jobs), `docs/RUNBOOK.md` (worker, drain mode, rebuild, failed jobs; the wrong sentence on queued email), `docs/HOWTO.md` (three recipes), `docs/HUMAN_TODO.md` (design section 8), `docs/BUILD_REPORT.md` | sonnet, high | none | Q2.15, Q2.19 |

Order and dependencies: T02AS02 needs T02AS01. T02AS03 needs nothing and may run beside them.
T02AS04 needs T02AS02; T02AS05 needs T02AS02; T02AS06 needs T02AS04 and T02AS05. T02AS07 and
T02AS08 need T02AS06 and come right after it because Fable reviews them. T02AS10 needs T02AS09.
T02AS11, T02AS12 need T02AS06 and T02AS08. T02AS13 and T02AS14 come after every build step.
