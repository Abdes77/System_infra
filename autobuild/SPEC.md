# Spec of track TS6C: the worker, the nightly copies and the capacity tick follow the registry; idle dedicated databases sleep

Part 30 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S6 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-30.md` (sections 2.12, 2.14, 2.15, 3.4,
4.3, 5.3, 6.2); it holds the exact names. Step ids `TS6CS01` to `TS6CS15` (09 as 09a and 09b). Migration: platform
`3020` to `3023`; no online step. Branch `claude/final-build-ts6c`.

Words: the *registry* is `platform.databases` (track TS6A); a database *sleeps* when nothing
queries it and its host suspends its compute; a *touch* is the API's note that a dedicated
database was written to.

## Where the track starts

Tracks TS6A, T02A and T01C are merged.

- From TS6A (design 4.1): `tenantDatabaseIds({ kinds, states, role })`, `databaseUrl`,
  `openTenantPool`, `listDatabases`, `platform_api.databases_list()` (with `touched_at`), the
  column `platform.databases.touched_at`, sealed credentials per role, the target `multi`.
- From T02A (`docs/design/part-02.md`, section 10 and 4): `packages/db/src/queue.ts`
  (`openQueue`), `packages/jobs` (worker, dispatcher `dispatchOnce`, drain pass, registry),
  `apps/worker`, the role `erp_dispatch` and its URLs, the admin cron route
  (`/api/internal/cron` in the admin API), `runJobsUntilIdle`, `job_cursor_get/set`.
- From T01C (`docs/design/part-01.md`, 2.9 and 4.8): `tools/backup` (`pnpm backup:run`,
  `pnpm backup:verify`, `BACKUP_DATABASES` as `name=url` pairs, the `file` store), the role
  `erp_backup`.

The first thing the planner does is compare these names with the code; where a name differs,
the code is right and the briefs map it.

### Compared with the code (22 December 2026)

T02A and T01C are in `main` (6befe96f). **TS6A is not**; it was read on its branch. By the owner's
order 15 the steps that need nothing of TS6A are built first; the others wait until TS6A is in
`main` and `main` is merged into this branch (`autobuild/plan.json`, milestones M1 and M2).

| Named here or in the design | In the code |
| --- | --- |
| `tenantDatabaseIds()` of part 6 | TS6A takes the name for the registry's list; the older, environment-only one becomes `configuredDatabaseIds` |
| `tenantDatabaseIds({ role: 'dispatch' })` | answers the environment's ids only: `erp_dispatch` holds nothing on `platform_api` and has no platform URL (tenancy §1.8, frozen). Settled below (Q30.41) |
| `databaseUrl`, `openTenantPool` | internal to `packages/db`, not exported from `@erp/db` |
| one queue per database id | `dispatchDatabaseIds()` in `queue.ts` (environment, read once at start) |
| the next due time of a schedule | `jobs.schedules.next_run_at`; many schedules run every 1 to 15 minutes (`inbox.email.poll` 60 s, `inbox.sweep` 300 s, `records.counts` 600 s, `limits.measure` 900 s) |
| the admin cron route | `packages/server-admin/src/app.ts`; the exemplar of an hourly look is `lifecycle/parts-tick.ts` |
| the job cursor | `platform_api.job_cursor_get`, `job_cursor_set` (existing) |
| `erp_backup` | made by hand on the host (`docs/RUNBOOK.md`); no migration or `db:setup` creates it |

## Where the build stops

**History first.** The probes and the contract check compare with the commit this branch shares with `main`; a cloud container starts with a
shallow clone, which does not have it. So at the start of the run, after the merge of step 3, and in every new container:
`git fetch --unshallow origin` (when `git rev-parse --is-shallow-repository` says `true`), `git fetch origin main`, and
`node tools/checks/frozen.mjs --reviewed` must exit 0 before a step is issued.

**What happened (23 December 2026).** TS6A finished and waits in the lane as pull request 140. A need in the lane counts as met
(`autobuild/COORDINATION.md` section 2), so its head `9b907688` was merged here in place of steps 2 and 3 below; `main` itself is merged
again before TS6CS14 only if TS6A is in it by then, else at the head of the lane. The probes of `ts6c-checks.mjs` compare with that head until `main` holds it. If TS6A gets
further commits, they are merged between two steps and `TS6A_HEAD` in the probes is moved. That happened after TS6CS05: `1d8fa6c3` (portal sign-in, setup of
target `multi`, `parts-tick.ts`), then `97c0c027` (migration 3000). The later briefs were corrected after it; the list is in `autobuild/PLAN_REVIEW.md`, "Changes after TS6CS05".

TS6CS01 to TS6CS04 need nothing of TS6A. TS6CS05 and every later step do. `ab.mjs` starts the next step by itself when a gate
passes, so the orchestrator stops it in this order; nobody waits for TS6CS05 to fail:

1. While **TS6CS04 is in progress** (its agent has reported, its last gate has not run yet: with a review, the gate after the
   review): `node autobuild/ab.mjs pause "TS6A is not in main"`. Then run that gate. It commits TS6CS04; the run then answers `paused` and
   does not issue TS6CS05. Never pause before the gate of its *build*: a paused run
   does not issue the review. If the gate after the review fails, `resume`, let the review be repeated, and pause again before its gate. If
   TS6CS04 is to be blocked, pause before the `block` command.
2. Wait until the pull request of TS6A is merged into `main`. The check-in stays on.
3. `git fetch origin main && git merge --no-edit origin/main`, conflicts by the rules of `autobuild/CHAIN.md`, `pnpm install`,
   `pnpm contract:record` with its merge line, `pnpm db:setup`, commit, push. This must be done **before** TS6CS05 is issued: a merge after that
   changes paths the step protects, and the attempt would fail.
4. `node autobuild/steps/ts6c-checks.mjs merged` and `node tools/checks/frozen.mjs --reviewed` must pass (the history rule above).
5. `node autobuild/ab.mjs resume`, then `next`.

**The Fable review** (COORDINATION section 13, kind 1; the chain session said yes on 23 December 2026). The review of TS6CS13 is the track's
independent review and runs on `fable` at `high`. `plan.json` names `opus` for it until then, because a plan that lists `fable` also lets a
failed build step climb to it. While the last step before TS6CS13 is in progress (before its last gate) the orchestrator pauses the run, lets
the gate pass, and reads the account's weekly Fable usage from the session's own rate-limit events. Under 70 %: `fable` is added to `models`, the
review of TS6CS13 is set to it, `validate`, commit, `resume`. In the pause before TS6CS14 `fable` leaves `models` again and the review of
TS6CS13 stands as `opus` in the file, with its real model in the review report. At 70 % or more, or when the usage cannot be read, the
review stays on Opus and the track owes the line of TS6CS15 in `autobuild/FABLE_OWED.md`.

**Before the acceptance step** (TS6CS14) the orchestrator pauses in the same way during TS6CS13, merges `origin/main` once more, runs
typecheck, lint, check and the tests of the packages this track changed, commits and resumes. If `main` has not moved since, the closing
only needs `pnpm test:e2e`; the other readings of TS6CS14 already hold on the current `main`.

## Requirements

- **Q30.40 Touch.** Platform migration `3020_database_activity.sql` adds
  `platform_api.database_touch(p_database_id text)` (design 3.4), executable by `erp_client` and
  `erp_admin`, listed in `client-role.extras.json`, with its row in tenancy §3. After a committed
  write transaction on a database of kind `dedicated`, `inTenantTransaction` calls it at most
  once per 60 s per process and database, after the commit, without waiting, and a failure only
  logs `db.touch_failed`. A test: a write on a shared database calls nothing; two writes within
  60 s on a dedicated one call it once; a failing call does not fail the write. A failed call
  counts for 5 s only, so a later write tries again. Completed against the code: the API runs as functions
  that freeze after the answer, so the touch is handed to the platform's `waitUntil` (the lookup of `auth/after-answer.ts`, moved
  to `packages/db`); a call is given up after 5 s; one-shot commands wait for it. The jobs of the client worker send no touch for the database
  their lane serves (it sees their work itself); those of the staff worker do.
- **Q30.41 The worker follows the registry.** `openQueue({ databaseId })` resolves the `dispatch`
  credential through the registry (handed over by TS6A: how `erp_dispatch` gets a sealed
  credential). `erp_dispatch` still holds nothing on `platform_api`: platform migration
  `3023_dispatch_endpoint.sql` adds `platform_api.dispatch_endpoint(p_database_id text)`, executable
  by `erp_client` and `erp_admin`, which answers the sealed `dispatch` credential of a database that
  is not of kind `restore`, and no other role's credential; the process opens it with
  `DATABASE_SECRET_KEYS`. `queue.ts` resolves URLs through the registry, the environment first. One
  credential that does not open leaves out that database only, never the others, and is reported by `worker_down`; an error of the
  platform while reading one closes no lane. The worker and the drain pass keep one queue per id of
  `tenantDatabaseIds({ role: 'dispatch' })` (kinds `shared` and `dedicated`), refreshed every
  60 s: a new registry database gets a queue without a restart; a retired or disabled one loses
  it. A `restore` database never gets one, also when the environment names it: until the first
  list of the registry answers only `main` is opened, never another id of the environment. Test on target `multi`,
  or on two databases of the test's own copied from the scratch template, with the second added to
  the registry while the worker runs: a job of a tenant in it runs within 70 s (the 60 s interval
  is a constant the test checks; the test itself runs with a short one).
  A pool that is pushed out by `TENANT_POOL_MAX` gives its running transactions the limit of the process (30 s in a worker), not 5 s (finding TS6A-F3).
  A schedule finds the tenants of its own database only: `platform_api.database_tenants(p_database_id
  text, p_after uuid, p_lim int)` (platform `3022`) with the index `platform.tenants (database_id,
  status, id)` (platform `3021`, handed over by TS6A), in place of a walk over every tenant of the
  platform per database and schedule; while the function does not exist yet (workers deployed before the migration) the old
  walk is used, so no schedule loses a run. A living worker writes `jobs.serves:<kind>` (a platform job cursor) every 10 s with the
  databases it serves, and the drain pass leaves those alone without a connection. A dedicated lane runs only as many polling loops as
  one tenant can use. The staff `jobs.*` procedures and the alert rules list the
  same databases as the worker.
- **Q30.42 Idle dedicated databases sleep.** The rule of design 2.15 in
  `packages/jobs/src/sleep.ts`: after 10 minutes without a claimed pointer and without a newer
  `touched_at`, the dispatcher reads the earliest `run_at` of `jobs.due` once and stops querying
  that database until that time or a newer `touched_at` (platform list read every 10 s). Shared
  databases never sleep. Log lines `db.sleep` and `db.wake` with the database id and the reason.
  KDB9 (`packages/jobs/test/sleep.test.ts`, fake clock and a statement counter on the database):
  0 queries to a sleeping database; woken by its due time and by a touch within 10 s; every
  pointer due while it slept runs after the wake.
  Completed against the code: (a) the time of the next work is the earliest of the due pointers,
  the queue's own waiting jobs (a retry, a continuation) and the schedules that would run a job for
  the database's tenant; a schedule marked `mayWait` (its job does nothing unless somebody wrote
  since) does not count, and on a dedicated lane that may sleep each one runs once after the opening, after a new touch, and at the
  latest an hour after its own last run; without that rule the product's own schedules (`records.counts` every 10 minutes for every tenant) would keep every
  database awake for ever. A touch found at the moment of falling asleep is activity and starts the ten minutes again. (b) Work less than 5 minutes away keeps the
  database awake (a host suspends after 5 minutes without a query), and a database sleeps at most
  one hour in one go, so a lost touch delays a pointer by an hour at most (reason `check` in
  `db.wake`). (c) The state is noted on the platform (`job_cursor_set`, `jobs.sleep:<kind>:<id>`), so
  the drain pass of the every-minute cron route, the staff worker and a worker that starts leave a
  sleeping database alone. (d) The alert rules `worker_down` and `jobs_failing` take a sleeping
  database for asleep, not for down, without a query to it, and the staff process keeps no queue
  open on a dedicated database it does not use; the Operations page answers for a sleeping one from its note.
  (e) **Off switch** (added by the plan's review; nothing here is switched by a deployment). Sleeping is **off for everybody** until
  an operator runs `pnpm db:databases sleep on`; `sleep off` ends it for all, `sleep off --id <id>` for one database (a dedicated
  database is one tenant), within 10 s. It is the platform job cursor `jobs.sleep`, JSON `{ "all": "on" | "off", "off": [ids] }`; missing or
  unreadable means off. It is switched on only after the worker, the drain and the staff side with TS6CS10 run
  (`docs/HUMAN_TODO.md` gets the line in TS6CS15). (f) A wrong note never counts: a kind other than `dedicated`, a start in the future or an
  end more than an hour away mean awake.
  (g) The expiry of the change feed (`feed-expire`, client cron route, every 10 minutes; since TS6A over every registry database) leaves a sleeping database out and does it
  at the next run that finds it awake (TS6CS09b).
- **Q30.43 Capacity.** `databaseCapacityTick()` in
  `packages/server-admin/src/databases/capacity.ts`, hourly in the admin cron route (cursor
  `databases.capacity`): for each `active` shared or dedicated database, `size_bytes` from
  `pg_database_size(current_database())` as `erp_admin` and `size_measured_at`; a dedicated
  database whose `touched_at` is older than its last measure is skipped; a shared database at
  90 % of `max_tenants` or `max_bytes` gets `accepts_new = false` and the log line
  `db.capacity_full`; nothing sets it back. A test with a statement log: the tick reads no table
  of schema `tenant`.
  **Deviation from design 2.12** (which closes at 90 % without exception): the last active, accepting, shared database of a
  region is never closed. TS6A's placement trigger raises `NO_DATABASE` when nothing accepts, so with `main` alone every sign-up would fail from
  1,800 tenants on, while the limit is a planning figure and the database still has room. It logs `db.capacity_full` with
  `lastOpen: true` and reports it once an hour, and the staff alert `database_last_open` stays open as long as it lasts (chain session, 23 December 2026). TS6CS11 writes the line in `docs/DECISIONS.md`.
- **Q30.44 Nightly copies of every database.** `BACKUP_DATABASES=registry` with
  `BACKUP_PLATFORM_URL` makes `pnpm backup:run` copy the platform database and every registry
  database of kind `shared` or `dedicated` in state `active` or `draining`, with the `backup`
  role's credential (environment `BACKUP_DATABASE_URL_<ID>`, else sealed). `pnpm backup:verify` and
  `pnpm backup:restore` understand `registry` too; a restore works while the platform is down. The template of the hosted job
  (`tools/backup/aws/backup.yml`, repository only, nothing deployed) gets optional parameters for the two secrets and a daily
  `backup:verify --registry`; with the parameters empty it is the same stack as before. `pnpm backup:verify --registry` exits 1 when one of
  them has no copy younger than 26 hours, naming it. Tests with the `file` store on target
  `multi` or on scratch databases of their own (another test file owns the credentials of `b`).
- **Q30.45 Isolation cases.** The cases of design 5.3 pass: no queue on a `restore` database;
  `database_touch` changes only `touched_at` of a dedicated row; the capacity tick touches no
  tenant table; no pointer lost across a sleep; `dispatch_endpoint` answers no other role's credential and
  nothing for a `restore` database; `database_tenants` names active tenants of that database only.
  K1 0 leaks.
- **Q30.46 Documents.** Added lines only: `docs/ARCHITECTURE.md` (the worker over the registry,
  sleeping databases, the capacity tick, the backup registry mode), `docs/RUNBOOK.md` ("A
  dedicated database is asleep", "Open a closed shared database to new tenants again", the
  backup registry mode), `.env.example` (`BACKUP_PLATFORM_URL`), `docs/HUMAN_TODO.md` (the
  backup job switched to `BACKUP_DATABASES=registry` once databases are registered).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; every tenant table and procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K3 list page | not worse than at the start (the touch is after the commit and throttled) | `pnpm kpi:k3` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K5, K6, K7 | not worse than at the start | `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KDB9 sleep | 0 worker queries after 10 idle minutes; awake within 10 s of a touch; 0 pointers lost | `pnpm test packages/jobs/test/sleep.test.ts` |

## What changes for people using the app

Nothing for shared databases. A tenant with a dedicated database may wait about a second
longer on the first click after a long idle time while the database wakes. Staff: the size
column of the Databases page fills (TS6B's page, when merged).

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §3, one row: `database_tenants(database_id text, after uuid, lim int)` | TS6CS01 |
| `docs/contracts/tenancy.md` | §3, one row: `database_touch(database_id text)` | TS6CS06 |
| `docs/contracts/tenancy.md` | §1.7, one sentence, and §3, one row: `dispatch_endpoint(database_id text)`; §1.8 unchanged | TS6CS07 |

Each with a `- CONTRACT` line and the review report of the step.

## Out of scope

- Teaching the hourly loops of parts 6 and 11 to skip a sleeping database (design 2.15 and
  section 11: a known cost).
- Moves (TS6D), restores (TS6E), creating databases and the staff page (TS6B).
- The alert rule for a closed database (TS6D, with part 11's alerts).
- A job refused because its tenant's database is read-only for a move uses an attempt (finding TS6A-F3): TS6D's, since nothing sets that state before moves exist.

## Decisions taken by default

- Only dedicated databases sleep, after 10 minutes; the API's touch is throttled to once a
  minute per process and database (design 2.15).
- The capacity tick closes a shared database to new tenants at 90 % and never opens it again by
  itself (2.12).
- The nightly copy wakes a sleeping database once a day; accepted.
- What only the platform sees while a database sleeps (staff give the tenant a feature or plan with a schedule that wakes, such as
  the mail poll) takes effect at the next wake, at most one hour later. Accepted; the runbook says so.
- The health pass of part 11 reads every tenant every 15 minutes in the code (the design says hourly), so a sleeping database is woken
  that often by the staff process. Out of scope as the design's known cost; the documents give the true figure.
- On a sleeping database the rows of the change feed go later than the 14th day after theirs: by about 1 h 15 min, or 2 h 30 min when a run just misses the waking (a sleep lasts an
  hour at most, runs are 10 to 11 minutes apart). The rows hold ids and no field value, their part is used again only two days later, and readers do not depend on it.
- The process that runs the queue reads the `dispatch` credential, not `erp_dispatch` itself.
  Rejected: opening the platform database to `erp_dispatch` (it sees the queue of every tenant, and
  §1.8 is frozen). The processes that may call the function already hold the dispatch URL in their
  environment, and the sealed value opens only with a key only they hold.
- A tenant whose features include a job that runs every few minutes for outside work
  (`inbox.email.poll`) keeps its dedicated database awake. Wanted: mail must arrive.
- The readiness route of the client API keeps looking at the environment's databases only (a probe
  must stay cheap); the databases of the registry are watched by the alert rules.
- At launch the platform database and `main` are one database, so registry mode copies it twice
  until they are apart. Accepted; `HUMAN_TODO.md` says so.

## Step outline

**Replaced by `autobuild/plan.json`** (16 steps; models by `autobuild/COORDINATION.md` section 13;
the steps that need nothing of TS6A first). Kept as the first outline:

Tier and effort are suggestions. "Review" is the step's independent review by an agent that
did not see the work. No step builds on Fable; the review of TS6CS13 runs on it ("The Fable review"). Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS6CS01 | Touch | build | Platform `3020`; `platformApi().databaseTouch`; the throttled call in `tenant-db.ts`; `client-role.extras.json`; tenancy §3 row with a record line; `packages/db/test/registry/touch.test.ts`. Proven by `pnpm db:migrate` twice, the test, `pnpm test:contract`, `pnpm kpi:k4 --gate` | opus, medium | opus, high | Q30.40 |
| TS6CS02 | Queues per registry database | build | `openQueue({ databaseId })`; the worker's and the drain pass's queue map with the 60 s refresh; `packages/jobs/test/registry-databases.test.ts`. Proven by `pnpm test packages/jobs/test packages/db/test` | opus, high | opus, high | Q30.41 |
| TS6CS03 | Sleep | build | `packages/jobs/src/sleep.ts` in the dispatcher and the drain pass; log lines; KDB9 test. Proven by `pnpm test packages/jobs/test/sleep.test.ts` | opus, high | opus, high | Q30.42 |
| TS6CS04 | Capacity tick | build | `packages/server-admin/src/databases/capacity.ts`, its entry in the admin cron route, `packages/server-admin/test/databases/capacity.test.ts` (with a statement log). Proven by the test | sonnet, high | opus, medium | Q30.43 |
| TS6CS05 | Nightly copies of every database | build | `tools/backup` registry mode, `backup:verify --registry`, tests with the `file` store on `multi`. Proven by `pnpm test tools/backup` | opus, medium | opus, medium | Q30.44 |
| TS6CS06 | Isolation cases | test | The cases of design 5.3; repairs. Proven by `pnpm kpi:k1 --gate` and the tests named above | opus, medium | opus, high | Q30.45 |
| TS6CS07 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table above through `pnpm accept:run` with the suites this track adds to `tools/accept/suites.json` (`sleep`, `worker-registry`, `backup-registry`); K3, K5, K6, K7 read once | sonnet, medium | none | all |
| TS6CS08 | Documents | docs | The added lines of Q30.46 | sonnet, medium | sonnet, medium | Q30.46 |

Order: TS6CS01 first; TS6CS02 after it; TS6CS03 after TS6CS02; TS6CS04 and TS6CS05 after
TS6CS01 (independent of the worker steps); TS6CS06 after TS6CS03 and TS6CS04; then TS6CS07 and
TS6CS08.
