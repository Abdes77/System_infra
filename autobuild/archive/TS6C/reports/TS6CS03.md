STATUS: DONE

Verify: exit 0
Rule 14: nothing generic in this step

## Done when

1. `node autobuild/steps/ts6c-checks.mjs cases TS6CS03` passes, all of `packages/jobs` and `packages/db/test/queue.test.ts` with it.
   Output: `the step's new test files take 0.4 s (limit 6 s)`, `ts6c-checks cases TS6CS03: ok`.
2. `node autobuild/steps/ts6c-checks.mjs report TS6CS03` passes: `ts6c-checks report TS6CS03: ok` (run in the command that wrote this file).
3. The full `pnpm verify` ran once, alone, over the finished code: `Test Files 1503 passed | 26 skipped`, `Tests 57623 passed | 48 skipped`,
   `verify: ok in 1271.6 s`, `TS6C-EXIT 0`. The skipped ones are the suites that need another mode, `pnpm test:split` among them; that was not run.

## What was built

- `packages/jobs/src/sleep.ts` (new, pure): the four constants, `mayAsk`, `mayWaitDue`, `decideSleep`, `wakeReason`.
- `packages/db/src/queue.ts`: `Queue.nextWork({ queues, schedules, tenantIds? })`, one select, and its lines in the contract comment.
- `packages/jobs/src/registry.ts`, `schedules.ts`, `index.ts`: `mayWait` of `defineSchedule`, `wakingSchedules`, the exports.
- `mayWait: true` at five schedules in `packages/server/src`; `docs/HOWTO.md` "Add a schedule" line 5.
- **Nothing calls the rule, `nextWork` or `wakingSchedules` yet.** That is planned: TS6CS09a does. Until then `mayWait` changes nothing:
  `runSchedules` claims such a schedule as any other (tested).

Schedules that wait: (period in seconds; all 17 schedules of `registerServerJobs()`)

| Schedule | Period | Waits | Reason, from the handler |
| --- | --- | --- | --- |
| `records.counts` | 600 | yes | Counts live records; they change by writes only. With nothing written it only renews `counted_at`, once an hour; the guard of `list` and `totals` reads the count, not its age. |
| `limits.measure` | 900 | yes | Records and stored bytes change by writes only. Two inputs live on the platform: seats (no quota this job serves reads them; the daily sweep writes them too) and a newly given quota (first measured up to an hour late, until then the daily sweep's value counts). |
| `records.index.fill` | 3600 | yes | Safety net of the event `config.published`, which is a write. A fill under way continues as a waiting job, which `nextWork` sees. |
| `inbox.sweep` | 300 | yes | Repairs rows a crash left half-way (`staged`, `queued`, `sending`, lost drafts). It acts on their age, so such a repair can come up to an hour late. |
| `schedule.holds.sweep` | 600 | yes | Follows changes of booking records, which are writes, and repairs abandoned holds: one can block its slot up to an hour instead of about 20 minutes. It writes `updated_at` even when nothing changed. |
| `notifications.digest` | 3600 | no | Calendar: each user's local hour. |
| `inbox.email.poll` | 60 | no | Outside: mail arrives in the mailbox without a write here. |
| `connections.oauth.refresh` | 1800 | no | Tokens run out by the clock. |
| `schedule.calendly.sync` | 86400 | no | Outside: asks Calendly. |
| `inbox.routes.reconcile` | 86400 | no | Compares with the platform's routes, which change without a write to the tenant's data. |
| `records.commands.sweep` | 86400 | no | Calendar: rows older than 14 days. |
| `records.import.sweep` | 86400 | no | Calendar: 7 and 30 days; raw cells must be gone in time. |
| `files.sweep` | 86400 | no | Calendar: files detached 30 days ago, scans older than a day. |
| `notifications.cleanup` | 86400 | no | Calendar (180 days), and members who left, which the platform knows. |
| `workflows.cleanup` | 86400 | no | Calendar: 1 day to 25 months. |
| `print.outputs.cleanup` | 86400 | no | Calendar: `expires_at`. |
| `lifecycle.sweep` | 86400 | no | Calendar: 14 and 15 days. |

## For TS6CS09a and the reviewer

- `nextWork` sees only what is named. Final failures wait in queue `dead`, so a lane that takes them must name `dead` (the brief of TS6CS09a
  says so). A claimed pointer counts at the time it comes back (60 s), so the database stays awake for it. Both are tested.
- A tenant with `inbox.email` never sleeps (a poll every 60 s), and neither does one with `connectors.oauth` for longer than 30 minutes at a time.
  One with `notifications.email` wakes every hour. This follows from the brief.
- A write within 60 s after a touch sends no touch of its own. If a `mayWait` schedule was claimed between the two, it sees that write only
  after the next touch or an hour. This is the limit the brief accepts; for a booking a member moved it means its hold can be an hour old.
- Within one turn of the lane: note the touch first, then ask `mayWaitDue`, with the same clock value. `touchedAt` of `mayWaitDue` is when the
  touch was **seen** (own clock); the `Touch` of `wakeReason` is the platform's value: pass a `Date` as `getTime()`.

Decided: (the same as in `docs/DECISIONS.md`)
- `askAt` is when the near work is due, at least 60 s later. An answer that is no number keeps the database awake.
- `nextWork` takes `dead` like any other queue name, and rounds up to a millisecond; `tenantIds` limits the pointers only.
- `Touch` is a string, a number or null, not a `Date`, because it is compared with `===`.
- A claim in the same millisecond as the opening or the touch counts as one after it.
- `mayWait` stands in a `ScheduleDef` only when it is true.

Deviations:
- One small test outside "Owns": `packages/server/test/background/schedules-may-wait.test.ts` pins the five names, because `packages/jobs`
  cannot see the product's schedules. A later schedule that may wait has to be named there.
- "At most 0 when something is due": an overdue pointer, waiting job or schedule gives a negative number; a running job gives 0.

Skipped: none
