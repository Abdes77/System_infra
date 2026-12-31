# TS6BS14c · On a host only the workers need the queue's login

Track TS6C (pull request 220) is in `main` since 25691b4a5 and was merged into this branch between TS6BS14 and TS6BS14a; the key ring is the next step, TS6BS14d. Look first: `git merge-base --is-ancestor 25691b4a5 HEAD` exits 0, else `STATUS: BLOCKED`. This text was compared on 29 December 2026 with this branch joined with main 5067f0a71 (merge d165b5a3c, its repairs 992e442b6 and f26d5e96e): main 25691b4a5 and main 1a94b9df1, TS6BS14, TS6BS14a and the repairs M1 to M6 of the merge review (autobuild/reports/TS6BmergeMain1a94b.review.md) are in it, and the code of TS6BS14b as it was before its review; that step touches none of the files of the table. No code was run. Where the code differs, the code wins and the difference goes under "Deviations".

## Outcome

Order 748: on a hosted deployment only the two workers can become the database role `erp_dispatch`. Today the client and the staff process hold its login (`DISPATCH_TENANT_DATABASE_URL`, `_<ID>`) for two things: to **read the queue's figures** (readiness, alerts, tenant health, the rollout gate, Operations) and to **stand in for a missing worker** (the cron routes). After this step they need it for the second only, and only as long as there are no workers:

- every page, alert and readiness fact works **without** that login, through functions that run as `erp_client` or `erp_admin` and answer named figures;
- with live workers the owner's side takes the variable out of both projects and nothing gets worse; readiness says which of the two states a deployment is in;
- in development and tests nothing changes.

The third way to that role, a sealed `dispatch` credential opened with `DATABASE_SECRET_KEYS`, is closed by the next step.

## Where the login is used outside the workers

Lines of the joined tree (main 5067f0a71 is in it). `C` in this text is 220's code, as the merge joined it. Search again on this tree: `git grep -nE "openQueue\(|jobsQueueOf|dispatchConfigured\(|dispatchDatabaseIds\(|localDispatchIds\(|queueDatabases\(|drainOnce\(" -- packages apps ':!*/test/*'`. The report lists every hit with its owner.

| Use | Lines | What it needs |
| --- | --- | --- |
| Readiness, packages/server/src/health/facts.ts | :182, :183 (`localDispatchIds`, the region's own), :188, :210 | per database: the age of the oldest due pointer; the age of the oldest ready job of `interactive`, `automation`, `bulk`, `pdf` (not `webhooks`, `staff`, `dead`); the open failures of the last hour outside `staff`. And whether the queue is configured at all (`JOB_QUEUE_MISSING`) |
| Client cron, packages/server/src/routes/cron.ts | :52, :64, :135 | the whole role: the stand-in drain. **Stays** |
| Staff cron, packages/server-admin/src/app.ts | :414, :417 | the same for queue `staff`. **Stays** |
| Alerts, fleet/alert-rules.ts, `worker_down` | :120, :140, :141, :296, :297 | per database and kind (`worker`, `staff`): seen within 24 hours, seen within 5 minutes, at `ctx.now`; in C also which databases a worker cannot serve (`unserved`) |
| Alerts, `jobs_failing` | :120, :140, :335 | per database: the number of open failures |
| Tenant health, fleet/health.ts | :204, :226 | the open failures of a page's tenants, by tenant |
| Rollout gate, fleet/rollouts/gate.ts | :96 (`openCountsSince`), :121 | the open failures of named tenants, each since a time of its own |
| Operations, procedures/jobs.ts, `jobs.overview` | :55, :227, :250, :254, :275, :358 | the workers seen in 24 hours (id, kind, queues, build, time); per queue the waiting and active jobs and the age of the oldest ready one; count and age of the due pointers; the open failures |
| Operations, `jobs.failures`, `.retry`, `.discard` | :468, :515, :543, :578, :608 | **rows**, not figures: a page of failures, one failure by id, and one write: `open` to `retried` or `discarded` |

Not deployed, stays as it is: `tools/kpi/*`, `tools/dev/lib.mjs`, `tools/rehearse/*`, `packages/db/src/testing.ts`, `packages/jobs/src/testing.ts`, `e2e/db.ts`.

**What exists already.** The drain leaves a database with a live worker alone (`liveWorker`, 30 seconds; in C also by the platform note `jobs.serves:<kind>`) and does not run without the variable; the RUNBOOK describes it ("When no worker is alive (drain mode)"). In C a sleeping database is judged by its note on the platform (`readSleepNote`) without a connection. Both app roles have `USAGE` on schema `jobs`. No function for the figures exists. Readiness does the opposite of the target: in production a project **without** the variable is `configuration-missing` and answers 503.

## 1. The functions

Tenant migration `packages/db/migrations/tenant/3011_queue_figures.sql` (3010 to 3019 are this track's block, docs/DECISIONS.md "TS6A plan (review round 1)"; 3010 to 3014 and what TS6BS14b took of 3016 on are files of the folder `platform`; in `tenant` 3011 was free in every branch at GitHub on 25 December 2026, evening, and is free in the joined tree, which has `3001_hosting.sql` alone of the 30xx there; look again: `git ls-tree -r --name-only <ref> packages/db/migrations | grep /301`). Additive. All functions in schema `jobs`, `security definer`, `set search_path = pg_catalog, pg_temp`, every table and type with its schema (packages/db/test/security/definer-rules.ts), `stable` but for the write, no dynamic SQL and **no schema argument**: they read `pgboss.job` and no other queue schema. `revoke all … from public`, then one grant each.

**The order's "counts and ages only" holds for the functions 1 to 4. It cannot hold for the page of failed jobs**, which shows rows today, retries and discards. Those three (5 to 7) are for `erp_admin` alone and give exactly what the page gets today. None answers a pointer, the data of a job, or a tenant's name.

| # | Function | Role | Answers |
| --- | --- | --- | --- |
| 1 | `jobs.readiness_figures()` | `erp_client` | one row of three integers: `lag_seconds` (the larger of the oldest due pointer and the oldest ready job of the four queues, at least 0), `dead_jobs` (open, not `staff`, failed within the last hour), `worker_seen_seconds` (since the newest heartbeat of kind `worker`; null when there is none) |
| 2 | `jobs.staff_queue_figures()` | `erp_admin` | per queue of `QUEUE_NAMES`: `queued`, `active`, `oldest_seconds`; one row for the due pointers (count, age); the number of open failures. One statement or one `jsonb`, as is simplest to type |
| 3 | `jobs.staff_workers(within_seconds, at)` | `erp_admin` | the heartbeats seen within the window before `at` (null: now): `id`, `kind`, `queues`, `build`, `seen_at`. The columns the page shows; `liveWorker` is answered from them |
| 4 | `jobs.staff_open_failures(tenants uuid[], since timestamptz[])` | `erp_admin` | `tenant_id`, `n`: the open failures by tenant (null tenants: all, a row without a tenant included); with `since` only those later than the tenant's own time |
| 5 | `jobs.staff_failures(state, tenant, before_at, before_id, page)` | `erp_admin` | the columns of `FailureRow` (queue.ts), newest first, at most 100 |
| 6 | `jobs.staff_failure(id)` | `erp_admin` | the columns of `FailureDetail` |
| 7 | `jobs.staff_failure_resolve(id, state, staff)` | `erp_admin` | whether it changed: only from `open`, only to `retried` or `discarded`; sets `resolved_at` and `resolved_by` and nothing else |

- **The trap of `jobs.due`.** The table has *forced* row-level security, which binds its owner too, and `erp_migrator`, the owner of the functions, has an insert policy only: a definer function would count **0 pointers without an error**. The migration adds a policy of its own (`for select to erp_migrator using (true)`). The migrator's login is in no hosting project; the threat model names it. `jobs.workers`, `jobs.failures` and `pgboss.job` have no row-level security: look that this is still so.
- The conditions are those of `stats()`, `failures.*` and `liveWorker` in queue.ts, word for word where possible, the `tries` leases of the due pointers' age and the start time of a delayed job included. Those stay for the workers and the scratch queues; a test compares both on the same rows, so neither can drift alone.
- A total over a whole database is new knowledge for SQL run as `erp_client`: three numbers, no id. That is why function 1 is a separate and smaller one.

## 2. The reader

`packages/db/src/queue-figures.ts`, exported as `@erp/db/queue-figures`; it never loads pg-boss and never reads a `DISPATCH_*` variable. Statements go through `openTenantPool` and `tenantStatement` (the region guard, sealed credentials and refused passwords stay theirs), as role `client` for function 1 and `admin` for the rest.

- For the staff process it answers the part of `Queue` that process uses (`databaseId`, `liveWorker`, `stats`, `failures.list/get/resolve/openCounts/openCountsSince`), so the rules, the health pass, the gate and the procedures change where they get it and not what they do with it. The cursor of `failures.list` keeps its form.
- **A hanging read must not hold a connection of the app.** Today a queue is opened for one readiness read and closed after the deadline; now the read runs on the pool that serves requests. Give the statement a limit in the database (`set local statement_timeout` in a read-only transaction of its own), not only a timer in the process.
- **A database whose migration is behind** has no such function (SQLSTATE 42883, `isUndefinedFunction`): the figure is *not known*, one log line with the database id per process. It is no `worker_down`, no "0 failures" and no 503. In `worker_down` and `jobs_failing` such a database is named once in the log and goes to `ctx.notReached` (TS6BS14, finding F8; alert-rules.ts :307 calls it already for one that does not answer), so its open alerts stay, and `jobs_failing` ends none while one is missing. A database that does **not answer** still opens `worker_down`, as 220 built it.

## 3. Who uses it

1. **procedures/jobs.ts**: `jobsQueueOf` answers the reader. The databases are the registry's shared and dedicated ones in service (`queueMayRunOn`), `main` first, no longer `queueDatabases()`; a sleeping one is still not opened, its note speaks for it. What closed queues for idleness or for a refused password in C goes out where the pool does it already; look that a dedicated database without use still gets no statement from this process. `dispatch_not_configured` is never answered any more; the code stays in the contract, the texts and the page. The seam `setJobsQueueOpener` stays: tests put scratch queues in.
2. **fleet/alert-rules.ts, health.ts, rollouts/gate.ts**: no `dispatchConfigured()` in front of them any more; the two queue rules keep 220's form (`DATABASES_AT_ONCE`, `DATABASE_WAIT_MS`, a sleeping database is not asked) with what the join carried over from TS6BS14's F8. The one thing the login told and the reader does not is `unserved`, "a worker cannot open this database's credential". Judge it by what the workers write themselves, for `worker` and `staff` each:
   - a heartbeat of the kind in 24 hours: as today, `worker_down` when there is none in 5 minutes;
   - none in 24 hours: `worker_down` only when a worker of that kind lives elsewhere, by a platform note `jobs.serves:<kind>` **of the database's region** (packages/jobs/src/lane.ts) as fresh as `servedByWorker` of drain.ts asks that does not name this database, **and** no heartbeat of kind `drain` was seen here in 5 minutes. Without a fresh note nothing is raised, as today for a kind nobody ran.

   **A fresh note that does not name a database proves nothing alone:** there is one note per kind and region (the merge put `servesCursor` through `regionCursor`), so an old and a new worker overwrite each other's during a deployment, and `servesCursor` in the staff process, which has no region, names the EU's: read the note of the region that serves the database (`servingRegion`, `regionCursor` of packages/db/src/regions.ts), and for kind `staff` the one there is; and a database registered a minute ago is in no note yet. Cases: an old and a new worker live and the other's note is the last one; a database of another region, served by that region's worker, with the EU's note not naming it (no alert); a region whose cron still stands in while the EU has workers; a database just registered (the workers read their list every `DATABASES_EVERY_MS`); a database whose sealed credential no worker can open, which must be raised. 220's one note for all regions was finding TS6C-L2-4; the merge settled it, and autobuild/FINDINGS.md says so. The note itself is not changed here. A sleeping database keeps its own rule.
3. **facts.ts**: function 1 on every **shared** database in service that the deployment's region serves (`localDatabaseIds`, the registry's kind; `main` when the list cannot be read). A dedicated one is left out also when a variable names it: readiness is asked every few seconds and would never let it sleep; `worker_down` and `jobs_failing` watch it. That is the one difference in what is shown, and it gets a line in docs/DECISIONS.md. Restored copies fall out with it.
4. The drain in both cron routes: no change of code. `dispatchConfigured()` in front of it is right.

## 4. The state "the cron stands in", named by readiness

`job queue` is a missing setting only when production has **neither** the variable **nor** a heartbeat of kind `worker` in the last 24 hours: then nobody runs jobs. When the figures cannot be read it is not named (a fact that is not known gives no code). A project without the variable whose workers live is **ready**.

`GET /api/health/ready` gets, for the holder of `CRON_SECRET` only and only when there is something to say, `"notes": […]` beside `codes`. A note never makes a deployment not ready:

- `jobs-by-cron`: the variable is set and no worker was seen in the last 5 minutes. The state of every host before go-live;
- `dispatch-login-left`: a worker is alive and this project still has the variable: take it out.

`READINESS_CODES` (with main's `client-address-missing` and its fact `signInWithoutAddress`), the answer without the token and the limits stay as they are. The route is mounted by the client app only: the portal and the staff app answer `/api/health` alone, so nothing names a staff project that still has the variable. The runbook's step says that the staff project is looked at by hand; no new route is built for it. Outside production neither note is given. No process refuses to start or to answer because of a variable that is there or missing.

## The red tests first

Write them before the code, run them on the unchanged tree, put the failing lines into the report:

1. packages/server/test/health/, "only-workers: a client project without the queue's login is ready while a worker lives, and knows lag and dead jobs": production settings, no `DISPATCH_*` name, a heartbeat, a pointer and failures in the database. Today: `configuration-missing`, both facts null.
2. packages/server-admin/test/jobs.test.ts, "only-workers: overview, failures, retry and discard without the queue's login". Today: `dispatch_not_configured`.
3. fleet/alert-rules.test.ts, health.test.ts, rollouts gate: `worker_down`, `jobs_failing`, a tenant's open failures and `job_failures` without the login. Today: no condition, 0, `unchecked`.
4. packages/server/test/isolation/dispatch-role.test.ts, "only-workers: neither a client nor a staff process can become erp_dispatch": `set role erp_dispatch` and `set session authorization erp_dispatch` are refused (42501) for both roles in every tenant database (green today, it stays so); with the environment of a project after go-live (no `DISPATCH_*` name) `openQueue` rejects for `main` and for a registry database without a sealed `dispatch` row. **The same with such a row and `DATABASE_SECRET_KEYS` is the next step's red test**: leave the case out here and say so in the report; do not write it as passing or skipped.

Then, each failing before its part is built:

- **The functions answer nothing else**: the exact result columns from the catalog; each callable by its one role and refused (42501) to every other `erp_` role and PUBLIC; `erp_client` and `erp_admin` still read no row of `jobs.due`, `jobs.workers`, `jobs.failures` or `pgboss.job` directly; `staff_failure_resolve` changes no resolved row and takes no other state; a planted error text, tenant name and job data appear in no answer of 1 to 4.
- **Same as before**: on the same rows the reader and `openQueue` give the same `stats()`, counts, pages and `liveWorker`, with a delayed job, a job waiting to retry, a pointer claimed three times, a pointer with a past time, a failure without a tenant and more failures than one page. Shared tables: count differences or own tenants, never absolute totals.
- a pointer of another tenant is counted (the row-level security trap); a database without the function; a function that hangs holds no connection past the deadline; a dedicated database that sleeps gets no connection; the notes, each alone and neither in development; no `DISPATCH_*` name is read by the reader.

These existing cases state the old rule and change with it, recorded in docs/DECISIONS.md: jobs.test.ts "without the dispatch URL every procedure answers dispatch_not_configured" (:621), alert-rules.test.ts "returns no condition without the dispatch URL" (:395), rollouts/gate.test.ts "records job_failures as unchecked without a queue" (:275; only its first half, the default without the login: `queueOf: null` stays `unchecked`), packages/server/test/health/ready-route.test.ts "without a configured queue both queue facts are null and nothing is opened" (:339) and, in one half only, "in production every unset setting and an unconfigured queue are missing; outside production none" (:375: `job queue` **stays** missing there with neither the variable nor a heartbeat of kind `worker` in the last 24 hours, section 4; what is added is a case with such a heartbeat, where it is not missing); and registry-rows.slow.test.ts "worker_down opens for main and for an active row without a dispatch URL, which no worker serves; …" (:155; the case at :307 expects the same alert): its database `nourl` has no admin connection either, so it cannot be asked. No worker serves it, and the alert must still open for it: through the workers' note when a fresh one leaves it out, else because it does not answer. The log line (:171, `"role":"dispatch"`) is then no longer that of the credential. They get the opposite and stronger claim. No other assertion is loosened. Four files lean on the old way without stating it; look at each, they stand in the gate: packages/server-admin/test/fleet/tick.test.ts (:27) and rollouts/tick.test.ts (:42) mock `dispatchConfigured` as false **so that no queue is asked**, which no longer keeps the rules and the gate away from a database: put the seam (`setJobsQueueOpener` or the parts' `queueOf`) in its place. packages/server/test/isolation/fleet.test.ts (:88 to :121) counts by spies of `openQueue` and `jobsQueueOf` which queues are opened: the spies follow to the reader, so that the proof stays one. packages/server-admin/test/tenant-access/logged.test.ts (:367 to :385) lists three texts of procedures/jobs.ts that name `openQueue`: the list says what stands there now, and `openTenantPool` or the reader is not left out of its pattern (`OPENER`, :76) when the new code reaches a tenant database by it. The other cases of ready-route.test.ts use the seam `openQueue`: the deadline, the closed connection and the one scrubbed log line are asserted for the new read too.

## Contracts and texts

- **docs/contracts/tenancy.md** (frozen; the owner's standing consent, CLAUDE.md), three clauses: §1.4, `jobs`: `EXECUTE` on `jobs.readiness_figures`; §1.7: `EXECUTE` on the six `jobs.staff_*`; §5.5 (b): only `erp_dispatch` reads, claims and deletes pointers, and their count and age leave through those functions. §1.8 does not change. Main added text of its own to §1.4 and §1.7 (the tables of track T15D, `tenant_fn.close_tenant_writes`): the new words go beside it and take nothing out; the record line starts from the hash the file has then (1e698245… in the joined tree). The added text is short: the functions, their roles, "no pointer and no job data". Then `pnpm contract:record` and one `- CONTRACT <date> | file | sha256 | clause | reason` line in docs/DECISIONS.md, in the form docs/HOWTO.md gives ("How to change a frozen contract"); the step's review is the review it names. `packages/*/test/contract/**` needs no change by this reading: when one is needed, the same rule and a line each.
- The lists that name grants and functions: packages/db/test/client-role.extras.json, jobs-roles.test.ts, `SURFACE` and `ThreatRow` of packages/server/test/isolation/client-functions.test.ts where they list schema `jobs`, packages/db/test/write-path/exports.test.ts, docs/THREAT_MODEL.md: a row each for function 1, for the six and for the migrator's policy.
- **docs/RUNBOOK.md**: "When no worker is alive (drain mode)": on a host this is a state that ends at go-live; its item 1 gets the new rule. "Run the job workers", a last item: when Operations shows both workers, take `DISPATCH_TENANT_DATABASE_URL` and every `DISPATCH_TENANT_DATABASE_URL_<ID>` out of the client projects (each region's) and the staff project, redeploy, and look that `/api/health/ready` with the token names neither note. **Should the workers fail later**, the way back is to restart them; putting the variable back is the emergency way and is said as such. "Readiness": the notes, and the changed meaning of the job queue in `configuration-missing`.
- **docs/HUMAN_TODO.md** 2.10, 3.2 and 5.6: an added line each: the variable is in the client and staff projects only until the workers run ("Without it nothing runs the jobs of that project" in 5.6 is true only until then); the variables of the client project for the first worker are those **plus** this one. `.env.example`, the comment above `DISPATCH_TENANT_DATABASE_URL` (lines 24 to 28): which processes hold it, and until when; no line of the comment that is still true goes. docs/ARCHITECTURE.md 20.9 and the list of variables. docs/RUNBOOK.md "Open the North American region", step 3: `/api/health/ready` names the job queue as missing only while there is **neither** the variable **nor** a heartbeat of kind `worker` in the last 24 hours in the databases that region serves (section 4). Two sentences of 220 are no longer true and get such a line too: `/api/health/ready` asks every database a variable names and so wakes a sleeping one (docs/HOWTO.md "Register a database and its credentials"; docs/RUNBOOK.md, item 5 of the list on a sleeping database). Lines of other tracks are not rewritten: an added line beside each says what holds now.

## Read

- autobuild/coord.mjs orders 606, 615 and 748 (`node autobuild/coord.mjs orders | grep -E '^(606|615|748)\. '`)
- autobuild/reports/TS6BS14.md (F8, "Design"), autobuild/reports/TS6BmergeMain1a94b.review.md (M1, M2 and "Suspected or only worth knowing"), autobuild/reports/TS6BS14b.md (what it hands on); the files of the table; packages/db/src/queue.ts (its head, `stats`, `failures`, `liveWorker`; main's `dueSchedules` is for whoever holds the queue's login, the workers, and stays as it is), tenant-db.ts (`openTenantPool`, `tenantStatement`), region-sweep.ts (`localDatabaseIds`); packages/jobs/src/lane.ts and drain.ts (`parseServesNote`, `servedByWorker`), sleep.ts
- packages/db/migrations/tenant/0200_jobs_queue.sql, 0201_jobs_tables.sql; 0600_change_feed.sql for a policy and a definer function of the same kind; docs/HOWTO.md: "a migration", "How to change a frozen contract"

## Owns

- the migration, packages/db/src/queue-figures.ts and its export; facts.ts, readiness.ts, routes/health.ts; procedures/jobs.ts, fleet/alert-rules.ts, fleet/health.ts, fleet/rollouts/gate.ts; their tests; the three clauses of tenancy.md with their record; the lists and documents above

## Do not change

- migrations that exist; the grants of `erp_dispatch`; `drainOnce` and both cron routes; the workers; seal.ts, registry.ts and the commands (the next step); the staff API's contract and permissions; any limit of an alert or of readiness
- no hosted project, no live key: unset `NEON_API_KEY`; the owner sets nothing in this step

## Done when

- the failing lines of the red tests on the unchanged code stand in the report, and the tests pass
- the search of the table's section shows, in packages/server and packages/server-admin, the two cron routes as the only code that uses the login; readiness and the notes only look whether the variable is set
- `pnpm db:migrate` run twice changes nothing the second time; the packages/db/test/security files pass
- `node autobuild/steps/ts6b-checks.mjs frozen` prints ok; the files this step's check `gate` names in autobuild/plan.json pass with `node autobuild/steps/ts6b-checks.mjs tests <files>`; `pnpm kpi:k1 --gate` reads 0 leaks
- the report has `For HUMAN_TODO:`, `For THREAT_MODEL:`, `For FINDINGS:` and the `<ref> → <owner>` list of the search
- `pnpm verify` exits 0 in one full run, with the line `Verify: exit 0 in <seconds> s` in the report

## Out of scope

The key ring (next step); hosting the workers and taking the variable out of a real project (go-live, HUMAN_TODO 2.10); new pages or new figures; removing drain mode from the code.

## For the reviewer

Read the code before this brief's reasons. As `erp_client`, then as `erp_admin`, call every function with every argument you can think of: is there an answer that is not in its row of the table, a pointer, job data, an error text beyond what the page shows, another role that may call it? Does the new policy on `jobs.due` open anything to a login that a deployed process holds? Take the login out of both processes and walk through each page, alert, gate and fact: which one is silent, zero or green where it was right before? Do the same for a database that sleeps, one behind on migrations, one registered a minute ago, a region other than the EU with workers of its own, and workers that died an hour ago. Can a slow count starve the requests of the client process? You repair what you find, and say it.
