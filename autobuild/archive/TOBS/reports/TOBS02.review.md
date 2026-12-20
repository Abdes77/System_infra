No changes needed.

What was checked (diff 912db6a..33d00d7, reviewed as a tenant-isolation change):

- `report.ts`: `reportableError` builds a new `Error` with only the given message, a name matching
  the brief's pattern (else `Error`), and frame lines after the header is cut (startsWith rule,
  else up to the message's last line, at index >= message lines - 1). No `cause`, no fields
  (`name` is a non-enumerable own property). Getters that throw on `name`/`stack`/`message` are
  caught. Probed with a scratch script: a subclass that renames itself after `super`, a name
  changed after construction, a message prefixed or replaced after construction, a message ending
  in a newline, an `AggregateError`, an empty message; none leaked a message line. Only a
  hand-built `stack` whose frame lines themselves hold a value keeps it. That is by design: the
  brief keeps frame lines.
- `throttledReport`: no reporter means a no-op that does not count toward the throttle. The
  10-minute window is per key. A synchronous throw is caught. A rejection is caught on the
  tracked promise, which leaves the pending set when it settles. Old keys are pruned once the
  map holds 500. `settleReports`: capped at 5000 ms, the timer is cleared, it never rejects and
  returns at once when nothing is pending.
- `run.ts`: `error` is set only in `decide(...).catch(...)`. It is not passed to `queue.fail`,
  `failureOf` or the `job.failed` line. The report comes after `queue.fail`, only on
  `lastAttempt`, is not awaited and sits in a try/catch. The job name in the message has passed
  `isQueueJobName`. The message is the scrubbed one. The request id is the queue job id; no
  tenant id is sent. The report also covers a `bad_data` refusal on its last attempt. That is a
  reasonable reading of "every final failed run" and has a DECISIONS line.
- `worker.ts`: `reportStray` writes the same `worker.error` line synchronously, then reports with
  the key `worker:<step>:<code|none>`. `stopOnSignal` calls `worker.stop()` (idempotent:
  `stopped ??=`) before anything is awaited. Without a reporter it exits 1 synchronously, so the
  T02A case in `packages/server/test/isolation/queue.test.ts` passes unchanged. With a reporter
  the exit comes after at most about 2 s.
- `registry.ts`: a call without `report` clears it, as the brief asks. With `scrub` dropped,
  `scrubMessage` returns a fixed text, so nothing leaks.
- Tests (`packages/jobs/test/report.test.ts`): cases (a) to (g) are present and each asserts real
  behaviour: a real scratch queue, the queue output checked, `Alice` checked to be absent from
  every reported field and log line, fake timers for the 2 s and 5 s bounds. No existing test of
  `packages/jobs/test/`, and nothing under `packages/server/**`, was changed. No frozen contract
  file was changed.
- `docs/DECISIONS.md`: three `- TOBS02:` lines, appended at the end. Nothing is copied from
  elsewhere, so no `THIRD_PARTY.md` row is needed. No `@sentry/` dependency.

A note for TOBS03, not a defect of this step: `packages/server-admin/src/jobs/index.ts` also calls
`configureJobs({ scrub })`. In a process that loads both server modules, whichever call comes
last decides, so a later call without `report` clears the reporter.

Commands run:
- `pnpm verify`: `Test Files 503 passed | 11 skipped (514)`, `verify: ok`, exit 0.
- Plan checks 0 to 3 for TOBS02: report.test.ts 15/15 passed. run, registry, drain, dead, worker
  and the isolation queue suite passed, 71/71. The tsx reportableError/throttle check exited 0.
  The `@sentry/` grep found nothing.
