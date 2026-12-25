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

This is the list after the first part. The second part (sections 5 to 8) took up several of these; what is
still open is section 8.

- Restore and bulk change of records as whole paths; the paging of the record store and the restore of a tenant (with
  the keeper).
- `packages/automations`, `experiments/tenant-tick.ts`, `file-jobs.ts`, the jobs of inbox, knowledge, scheduling
  and advertising, and the staff worker's jobs.
- The publish path itself, and with it the deletion of a type or a field while records are written.
- The AI and approval step runners, incoming hooks and `workflows/usage.ts`; the index fill beyond its head.
- Real load, a killed process and two real workers: only single runs were made.

# Second part

Same rules. Two temporary files, `p2.test.ts` and `kill.test.ts` with its worker script `child.ts`, ran in
`packages/server/test/zz-review-g/` and were deleted; copies, `out2.txt` and the logs are in
`/tmp/claude-0/s/418002599696/scratchpad/review-g/`. No existing suite was run. In the kill test the workers were
real processes with the product's own jobs, on a scratch queue with an expiry of 5 s (product: 30 s) and a retry
delay of 0. In the import cases of G8 the worker ran inside the test process. Calendly's deliveries were made up.

## 5. Proven findings of the second part

Six: 3 medium, 3 low.

### G7 (medium): a worker that was frozen ends the import that another worker carries on; it stays "running"

- **Where:** `packages/server/src/jobs/records-import.ts:574-576`. "Another run is ahead: this run stops" returns
  nothing. For the runner that means "the job is done for this event" (`packages/jobs/src/run.ts`, `markEventDone`
  at the end of `decide`), and it closes the event. The other worker's next continuation finds the event closed and
  is skipped.
- **Scenario:** worker B stands still in the middle of a slice for longer than the queue's expiry (a suspended
  machine, a long stall). The job expires, worker C takes it and goes on. B wakes, sees that C is ahead, and closes
  the event. The import stops, with no failure recorded.
- **Proof** (`kill.test.ts`, 2,500 rows): B got SIGSTOP for 9 s. Before SIGCONT: event open, C at row 474. After it:
  event closed, `jobs_done` written. End: import `running`, 817 of 2,500 records, progress 514, no import job
  waiting, no row in `jobs.failures`. An earlier run with four freezes ended the same way at 582.
- **What it costs:** the user sees an import that never ends. The daily sweep marks it `expired` only after 7 days
  (`IMPORT_CHUNKS_KEEP_DAYS`). Importing the file again as "create" would write the first records twice (by reading).
- **Limits:** the freeze must outlast the expiry, so it is rare. A killed worker does not cause it (section 6).
- **Smallest repair:** when `stored` is false, read the import again: still `queued` or `running` means
  `{ again: { afterSeconds: 0 } }`; only a finished or cancelled import returns nothing.

### G8 (medium): a file import running across a publish leaves values uncomputed and duplicates in a unique field

- **Where:** `packages/server/src/procedures/csv.ts:354`: `records.importCsv` writes all its rows with the schema
  loaded when the request began. The fill of a new computed field walks the records once
  (`packages/records/src/store/computed.ts`), and the unique build reads them once
  (`packages/records/src/store/unique.ts`). Rows written later with the old schema get neither a value nor a key.
- **Proof** (`p2.test.ts`, case A): a 1,500-row import; 0.3 s after its start a publish added the computed field
  `probability * 2` and made a text field unique. At 5.9 s both were `ready` and `active`; the import ended at
  14.7 s. With every event handled, **1,015 of 1,500 records had no computed value**, and the field that is
  "active" as unique **held 5 duplicate values**. An earlier run gave 1,288 and 5, with
  events still waiting. With 200 rows (3 s) no value was
  missing and the build found the duplicates (`failed`), as it should.
- **Against:** the head of `unique.ts`: "While `building` and `active` every save writes the record's key".
- **What it costs:** lists, filters and totals over the computed field are wrong until each record is saved again.
  The window is the length of the request. More than 200 rows are accepted inline only while the limits are observed
  and not enforced, which is the default (`inlineLimit`, `csv.ts:536`). The job `records.import` loads the schema per
  slice and shares a one-per-tenant queue with the fill, so it does not meet it (by reading).
- **Smallest repair:** in `importCsv`, load the store again when the published version changed (check every batch of
  rows). More complete: a save compares its schema version with the published one inside its transaction.

### G9 (low): a field removed and added again under its id with another type breaks every record that holds an old value

- **Where:** `packages/config/src/format/stack.ts:282` (`changeIssues`) compares only the two neighbouring versions.
  Publish "removed", then "added as a number": no issue. The old text values are still in the records.
- **Proof** (case E2, through the API as the workspace's admin): text field with the value `abc`, removed, added again
  as `number`; all three publishes answered 200. Then `records.update` of **another** field of that record and
  `records.list` sorted by the field answered **500**. In the store (case E) filter, sort, sum and update all failed
  with Postgres error 22P02; a plain list still returned `abc`. A rollback was accepted; the records were not tried
  again after it.
- **Limits:** contract 4.4 allows this comparison as written, so it is a gap in the rule, not a slip in the code. It
  needs a caller that sends the old id again through the API. The schema editor gives every added field a new id
  (`SchemaEditor.tsx:236`), so its normal use does not meet it; AI tools and templates were not checked.
- **Smallest repair:** at publish, refuse `type_changed` for an object that is new in the stack but has the id of a
  field of an earlier version with another type.

### G10 (medium): a Calendly booking whose record was not written within 10 minutes is lost, though Calendly delivers it again

- **Where:** `packages/server/src/schedule/calendly-events.ts:228`. The hold is written first and the record after
  it. If the record fails, the sweep's rule 3 cancels the hold after 10 minutes (`schedule/sweep.ts:48`). A later
  delivery finds a cancelled hold and answers "unchanged", as for a real cancellation.
- **Against:** `docs/DECISIONS.md:3973`: such a hold "keeps the time busy until Calendly sends the delivery again,
  which finishes the record with the same ids".
- **Proof** (case B1): a hold without a record, older than 10 minutes, then the sweep, then the same delivery:
  answer `unchanged`, hold `cancelled`, no record. The meeting stands in Calendly; here its time is free again.
- **Smallest repair:** in `repeat`, a cancelled hold **without a record** is taken up again (state `confirmed`, then
  the record). A real cancellation of such a hold needs a mark of its own to be told apart.

### G11 (low): a Calendly cancellation that arrives before its booking is forgotten

- **Where:** `calendly-events.ts:302`: an unknown invitee answers `unknown` and nothing is stored.
- **Proof** (case B2): `invitee.canceled`, then the delayed `invitee.created` of the same invitee: `unknown`, then
  `booked`; the booking stays `confirmed`. It needs a creation that failed at first and a cancellation before its
  retry.
- **Smallest repair:** store a cancelled hold for the unknown invitee, so the late creation finds it.

### G12 (low): a message held back by the mailbox's limit collects one more waiting job every 5 minutes

- **Where:** `packages/server/src/inbox/sweep.ts` (`QUEUED_AFTER_SECONDS`) and `inbox/send/job.ts:248-249`. The send
  job waits up to a day with `again`, while the message stays `queued`; the sweep takes it for lost and queues
  another job, which waits as well.
- **Proof** (case D): five sweeps, each with the message made 5 minutes old: 1, 2, 3, 4, 5 waiting send jobs, each
  due in about 22 hours. At one sweep per 5 minutes that is up to 288 a day per message.
- **What it costs:** queue rows, and a burst when the limit opens. The claim on the message should keep it from being
  sent twice (by reading).
- **Smallest repair:** store the time a held message may go, and let the sweep leave it alone until then.

## 6. Verdict per area, second part

| Area | Verdict |
|---|---|
| Bulk change and undo | No such path was found in the server, runtime or blocks. `docs/plan/ROADMAP.md:193` promises mass updates in transactions of at most 1,000 rows; only the import exists. |
| Publish, two at once, rollback | Writes lock `config_state` and check the version. Of two publishes at once one was refused (`no_draft`) and one version was written. Faults: G8, G9. |
| Import during a publish | The import job reloads the schema for every slice: a removed type, field or right ends it with a code (read). The request form is G8. |
| Workflows holding a removed id | Not run; the publish check refuses missing references (read). |
| `packages/automations` | The parts read are pure functions; no other package imports it yet. No finding. |
| Inbox jobs | G12. The other parts read (send, sweep, media, ingest) are sound. D1 to D5 of report D left out as asked. |
| Knowledge jobs | Crawl, source lock and recovery are sound by reading; one suspicion (section 7). |
| Scheduling, double bookings | No double booking found by reading: one row lock per tenant covers holds, sweep and moves. The calendar sync is sound by reading. Calendly: G10, G11. |
| Advertising | The managers' lease is read again under its id; sound by reading, only partly read. |
| Worker killed in the middle | Sound in the run: SIGKILL in an import at about 150 rows, the next worker carried on. |
| Two workers on one job | Every row written was there once, automatic numbers were unique, computed values right (817 records). The fault is the end of the chain: G7. |

## 7. Suspicions of the second part, not proven

1. `knowledge/extract.ts:507-520`: the platform is asked before the page is marked on the last attempt. After an
   outage on every attempt the page would keep its hash without facts, and the next crawl would call it unchanged
   (the root of G2 and G3).
2. G8 for other long requests: any request that holds its store across a publish has the same window, only shorter.

## 8. Still not looked at

- `advertising/accounts.ts`, `connected.ts`, `reach.ts`, `managed.ts`, the steps of the experiments, `file-jobs.ts`,
  the staff worker's jobs, the AI and approval step runners, incoming hooks and `workflows/usage.ts`.
- The restore of records as a whole path, and what stays with the keeper (paging, restore of a tenant).
- A workflow run that waits while the type or field it names is removed: not run.
- Killed and frozen workers were tried with the import only (the publish's own jobs ran beside it), not with the send,
  crawl or delivery jobs. No real load.

## 9. Left in the shared test database

The test tenants of the three test files' runs (closed by the suite's own set-up later). The two schedule rows and
the scratch queues of the cases were removed by the files themselves.

Second part: the test tenants of `p2.test.ts` and `kill.test.ts`. Their scratch queues were dropped by the files
themselves.
The workers that were killed could not sign off, so up to six old heartbeat rows of theirs may stand in `jobs.workers`
(no build, last seen 25 December 2026); they were not deleted, because other runs write such rows too.
