# Review G: correctness under concurrency and failure, outside money

Independent review of the code on main (3ba862cac; `packages` and `apps` are the same at HEAD), 25 December
2026. The reviewer did not see the work being made. Nothing in the product, the tests or git was changed.

**Limits.** The cases ran in three temporary test files in `packages/server/test/zz-review-g/`, deleted afterwards.
Copies and the output (`out.txt`) are in `/tmp/claude-0/s/418002599696/scratchpad/review-g/`. No existing suite was
run. "The platform database is away" was simulated: `platformApi()` threw for as long as the case needed. The rest
of the path (dispatcher, scratch queue, `runJob`, `failEvent`, dead letters) was the real code, with a retry delay
of 0 instead of the real one. No call went to an outside service.

## 1. Proven findings

Six: 4 medium, 2 low.

### G1 (medium): a workflow schedule whose firing failed for good never fires again, and a publish does not repair it

- **Where:** `packages/server/src/workflows/schedules.ts:108-110` and `:129`. `job_pending` is true while the outbox
  row has `processed_at is null`. A job that failed for good keeps `processed_at` null and gets `attempts = 10`
  (`failEvent`, called at `packages/jobs/src/run.ts:428`), so a dead job counts as a waiting one.
- **Scenario:** `workflows.fire` fails five times (30 s doubling: about 7.5 minutes, for instance while the platform
  database is away). The next time is armed only by a firing that succeeds, so the schedule stands still. Every later
  publish answers "kept". Nothing else looks at these rows: `workflows.arm` runs on `config.published` only.
- **Against:** the head of the file: a row "is armed anew from `now` when its job is gone or done". The sister code
  handles this case (`packages/server/src/import-schedules/arm.ts:132`, `o.attempts >= FAILED_ATTEMPTS`).
- **Proof** (`wf.test.ts`, case 1): five failed runs; the row had `attempts` 10, `processed_at` null and no pointer
  left. A publish followed; its audit row says `kept: 1, armed: []`, with the same `outbox_id`.
- **What softens it:** the failure is a row of `jobs.failures`; a staff `jobs.retry` starts the schedule again (read,
  not run). Changing the trigger and publishing arms it too. The workspace itself is told nothing.
- **Smallest repair:** add `and o.attempts < 10` to `job_pending`, and arm lost rows daily as `import-schedules` does.

### G2 (medium): a workflow run stays `running` for ever when its step job fails for good outside the handler

- **Where:** only the handler closes a run (`packages/server/src/jobs/workflows-step.ts:275-285`). Two ways past it:
  - (a) `packages/jobs/src/run.ts:316` asks `tenant_runtime` before the handler starts. When that throws on the last
    attempt, the handler never runs.
  - (b) the last attempt stops waiting after 15 s (`LAST_ATTEMPT_RUNNER_MS`, line 196) because the limit is 20 s. In
    drain mode (no worker) the limit is what is left of 12 s (`packages/jobs/src/drain.ts:184`), so the run is cut
    off first and can record nothing. `steps/ai.ts` keeps the same 15 s.
- **Scenario:** a platform outage of about 7.5 minutes strands every run with a step due in it, waits included. In
  drain mode, one slow last attempt is enough: an outgoing call may take 10 s, and a job may start with 3 s left.
- **Against:** `docs/RUNBOOK.md:1508`: "A `workflows.step` job never ends there: on its last attempt it fails the step
  and the run with `retries_exhausted`, so `workflows.retry` the run."
- **Proof** (`wf.test.ts`): case 2 (a): run `running`, step `queued`, no error code; `retryRun` refuses with
  `not_failed`. Case 3 (b): a 14 s last attempt under a 12 s limit leaves the same state. Control: 18 s under the
  worker's 20 s ends `failed`, `retries_exhausted`.
- **What softens it:** a row in `jobs.failures` that staff can retry; an administrator can cancel the run, but not
  retry it. `workflows.cleanup` never touches an open run.
- **Smallest repair:** let the daily `workflows.cleanup` fail open step runs whose outbox row has `attempts >= 10`
  (as `webhooks.cleanup` ends `stuck` deliveries). Give the handler its real time limit in the job context and stop
  5 s before it. Correct the runbook until then.

### G3 (medium): a computed field stays "being calculated" for ever after the same kind of failure

- **Where:** `packages/server/src/jobs/formula-recalc.ts` (the handler alone sets `failed`),
  `packages/records/src/store/computed.ts:1347` (reconcile looks at the hash, not at the state),
  `packages/server/src/procedures/formulas.ts:417` (`formulas.retry` takes a `failed` field only).
- **Scenario:** `formula.recalc` (queue `bulk`) fails five times before its handler, about 15 minutes in all. The
  field stays `filling`. Publishing again does nothing, because the hash is the same; the retry refuses.
- **Against:** `docs/ARCHITECTURE.md`, formulas: "then `ready`, or `failed` after five failed runs".
- **Proof** (`more.test.ts`, case C): five failed runs, then a second reconcile and a full job pass with the platform
  back: state `filling`, `done` 0, no error, still one `formula.recalc` event, nothing ran. That `formulas.retry`
  refuses it is read, not run.
- **What softens it:** staff `jobs.retry`, or a change of the formula.
- **Smallest repair:** in reconcile, queue the recalculation again for a `filling` row whose job is gone or failed
  for good, or let `formulas.retry` accept such a row.

### G4 (medium where `changes.feed` is on; the key is in no plan today): the change feed never tells that a stored computed value changed

- **Where:** `packages/db/src/write-path.ts:196` and `:219`: only the four `record.*` topics write a `change_log` row.
  Stored values from other records are written with `formula.values.changed` alone
  (`packages/records/src/store/computed.ts:1107`, `:2106` and `recomputeChanged`). While the feed runs, the browser's
  30 s polling is off (`packages/runtime/src/data/cache.ts:69`).
- **Scenario:** a colleague adds a line; the invoice's stored total follows by job. The feed names the line's type
  only. An open invoice list or page keeps the old total until something else makes it read again. Without the feed
  the same screen is right within 30 s. `records.computed` does not help: it answers `job` fields only while not ready.
- **Proof** (`feed.test.ts`, case D): the total went from empty to 5.00 EUR; `readChanges` from before the line gave
  one row, the line `created`. The change log never got a second row for the invoice. That the open screen stays old
  follows from reading the browser code; no browser was run.
- **Smallest repair:** let `writeFeed` also write an `updated` row (no version) per id of `formula.values.changed`,
  with a bound: 500 ids in one change are possible.

### G5 (low): an error between claiming the schedules and sending their jobs loses that run for every tenant

- **Where:** `packages/jobs/src/schedules.ts:127` claims, which moves `next_run_at` one whole interval on. Only then
  `:130` reads the tenants from the platform. A failed `send` for one tenant is logged and not repeated.
- **Scenario:** the platform database is away, or the process ends, at that moment. The daily jobs (sweeps, cleanups,
  rechecks) that were due are skipped for all tenants until the next day. The only trace is one log line.
- **Proof** (`more.test.ts`, case A): the first call threw; the second, with the platform back, claimed 0. The next
  run was 23:59:59 away and no job waited.
- **Smallest repair:** read the tenants first, then claim. The exclusive key already makes a repeated send harmless.

### G6 (low): hourly schedules drift, and a daily summary set for 23:00 can miss its day

- **Where:** `packages/db/src/queue.ts:1400`: the next time is the time of the claim plus the interval, not the due
  time plus the interval. `packages/server/src/jobs/notifications-digest.ts:115` and `:322`.
- **Scenario:** each run is late by the polling delay (up to 10 s with a worker, about a minute in drain mode), and
  the delays add up. At some point two runs fall at 22:59:55 and 00:00:05: no run has the local hour 23. A person who
  chose 23 (allowed) gets that day's summary a day late.
- **Against:** the head of the digest job: "a run missed at the hour is caught up later that day".
- **Proof** (`more.test.ts`): with a claim 5 s after each due time, four hourly claims came at 0, 3605, 7210 and
  10815 s. Case B: with `digest_hour` 23, runs at 22:59:55, 00:00:05 and 01:00:15 left the row `digest`; it was sent
  at 23:00:05 the next evening. How often this happens in production was not measured.
- **Smallest repair:** keep the grid: next time = due time plus as many whole intervals as are needed to pass now.

G1, G2 and G3 have one root: only the handler writes the end state, and the runner can fail for good without it. One
hook in `runJob` beside `failEvent` (a job's own "failed for good" change) would close all three, except where the
tenant database is away as well; a daily check covers that.

## 2. Verdict per area

| Area | Verdict | Read |
| --- | --- | --- |
| Record create, update, delete | no fault found by reading | `store/{write,merge,commands,unique,links,owner,after-write,history}.ts`: row locks, version check, command replay, keys in the same transaction |
| Import | no fault found by reading | `records-import.ts`, the sweep, the arming and firing of import schedules; an import ends after 7 days, before its command log (14 days) goes |
| `commitChange`, audit, outbox, pointers | no fault found by reading | `write-path.ts`, `outbox.ts`: one transaction, a throw rolls all of it back |
| Queue, retries, once-only, dead letters | G2, G3, G5 | `packages/jobs/src/*`, `queue.ts` (part), `apps/worker/src/main.ts`. Two runs of one job for one event: the lock on the event row lets one commit |
| Schedules over a clock change | no fault in `nextRunAt`; G1, G6 beside it | `packages/workflow/src/schedule.ts`; 293,695 firings of 2026 in ten zones (Lord Howe, Nuuk, Cairo and Havana among them): no skip and no double against the written rule. The three lines the script reported for Nuuk are the rule itself: a skipped 23:30 fires at the first minute after the gap, which is the next date |
| Workflow engine | G1, G2 | `advance.ts`, `runs.ts`, `approvals.ts`, jobs trigger, step, arm, fire, escalate; steps create, update, wait, notify, email, connector. A step repeated after a crash replays the same command id or idempotency key |
| Outgoing webhooks | no fault found by reading | `webhooks-fanout.ts`, `webhooks-deliver.ts`, part of `webhooks/deliver.ts` |
| Numbering | no fault found by reading | `store/numbering.ts` |
| Stored totals | no fault found by reading | `store/rollup/*`, `totals-sync.ts`, `totals-check.ts`, `totals-memory.ts` |
| Computed values | G3, G4 | `computed.ts` (reconcile, recompute), jobs reconcile, recalc, recompute |
| Change feed | G4 | `change-feed.ts`, `feed/*`; the horizon rule neither skips nor doubles a transaction |
| Publishing while jobs run | no fault found by reading (part) | the published version is read again by every job; see suspicion 1 |

## 3. Suspicions, not proven

1. Two publishes close together: a reconcile or arm job that read the older configuration could commit after the
   newer one's job. Each queue takes one job per tenant at a time, so it needs an expired run still going.
2. When one subscriber of an event fails for good, `failEvent` marks the whole event. A later `jobs:rebuild`, or the
   second dispatch after two builds overlapped, would then leave out the event's other subscribers.
3. An email step that fails for good after some of its addresses were sent to ends `retries_exhausted`; whether the
   run shows who got the mail was not checked. `workflows.retry` uses a new command id, so they would get it again.
4. A digest that is cut off after the send and before the record puts the same items into the next day's summary.
5. A notification email whose job fails for good before its handler probably stays `queued`, by the root of G2.
6. An automatic number starts at 1 also when the field already holds typed numbers, so numbers may repeat.

## 4. Not looked at

- Restore and bulk change of records as whole paths; the paging of the record store and the restore of a tenant (with
  the keeper).
- `packages/automations`, `experiments/tenant-tick.ts`, `file-jobs.ts`, the jobs of inbox, knowledge, scheduling
  and advertising, and the staff worker's jobs.
- The publish path itself, and with it the deletion of a type or a field while records are written.
- The AI and approval step runners, incoming hooks and `workflows/usage.ts`; the index fill beyond its head.
- Real load, a killed process and two real workers: only single runs were made.

## 5. Left in the shared test database

The test tenants of the three test files' runs (closed by the suite's own set-up later). The two schedule rows and
the scratch queues of the cases were removed by the files themselves.
