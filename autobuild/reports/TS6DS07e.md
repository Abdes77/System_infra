STATUS: DONE

# TS6DS07e · Jobs that meet the window

Verify: exit 0
Verify time: 2327 s

(The full run after the last change: `Test Files 2391 passed | 34 skipped (2425)`, `Tests 97498 passed | 63 skipped (97561)`.
It was the second full run. The first one was red because of this step, see `Findings:` 1.)

## Done when

- **`pnpm test packages/jobs`**: every file passed, with the new `moving.test.ts` (16 cases, slowest 0.73 s in the verify).
  My own run of the folder had 18 files passed and 1 skipped (`split.test.ts`, which needs `pnpm test:split`; passed there
  too). Every queue in `moving.test.ts` gives a job one attempt, so a refusal that used one would fail the job for good.
  - *`read_only`, `incoming`, `moved` without a new route*: twelve refusals each; attempt 1 every time, 30 s wait, `n` + 1,
    the event's `attempts` 0, one `job.waits` line, no error line, no report; then one run and one effect.
  - *A wrapped error* (two levels of `cause`) is `again`; a handler's own error with the text and code `TENANT_MOVING`
    still fails. *The settling job* goes back to `bulk`, where it came from, with its refs, also beside a second one.
    *`TenantBusyError`*: twelve times for a job, once for `@settle`; no `job.waits`, the tenant is not remembered.
  - *Outside calls*: one at the first refusal, none at 30, 59 and 100 s (clock moved by the test), one once it can write;
    the question leaves no audit row and is not asked again after it was answered. *A job that only reads* runs.
  - *After the switch*: an event with a pointer on both queues runs once, on `b`, whichever queue is first; a job without
    a `ref` on the old queue runs on `b`; `drainOnce` does the same.
  - *`loop`*: refused several times, goes on after the window; beside a second start refused 1, 2 or 3 times one is left.
  - *Another tenant* of the process: its job is done at once and it is never asked.
- **`pnpm test packages/server-admin/test/experiments/tick.test.ts`**: 26 of 26. New case: the tenant in `read_only` gives one
  log line, no error line, no report and no `error`; the next tenants are done, the next pass does it. An error with the
  code `no_answer` is still reported there; the real hang is held by the existing case next to it (5.2 s, its 5 s timeout).
- **typecheck, lint, check**: exit 0 each on their own. No vitest process is left.

**The code broken on purpose**, one change at a time; each made at least one case fail: no question before the handler; the
minute not started again; the tenant not forgotten; no search in `cause`; an event run on the old queue; every job of the
old queue skipped; `@settle` dropped when its key is taken, or sent to `interactive`; the loop kept on the old queue; a
loop without a schedule ended; a line per refusal; a busy tenant fails the job; the walk reports a refusal.

## What was built

- `packages/jobs/src/run.ts`: `refusalOf`, `rememberRefusal`, `askWritable`, `waitOf`, `sendAgain`, the check of the queue's
  database in `decide`. `packages/server-admin/src/experiments/walk.ts`: the quiet pass.
- Lines in `docs/ARCHITECTURE.md` (jobs), `docs/RUNBOOK.md` (`job.waits`) and four in `docs/DECISIONS.md`.
- Rule 14: no search; this is platform-specific code.

Deviations:

- **A loop on the old queue ends after its run** when the tenant has moved and a schedule starts the job. The brief says a
  job without a `ref` goes on. It does run, but the schedule starts the loop in the new database and the keys of two queues
  never meet, so a moved tenant would keep two `totals.sync` loops for ever. Cost: what `totals.check` had left waits for
  its next daily start.
- **`@settle` takes the next free key** when `n + 1` is taken: the waiting one holds other ids, whose pointers are deleted.
- **Test files changed outside "Owns"**, all needed by the decided behaviour:
  - `packages/server/test/procedures/webhooks-closing.test.ts`: three cases said that a run in a read-only database fails and
    finally ends for good. They now say that it waits. A delivery whose job waits is not `stuck`, so the cleanup leaves it
    alone; the stuck and send-again part stays, after `failEvent`. Two of the cases have a new name.
  - `import-schedules/fire-support.ts`, `limits/tenant-busy.test.ts`, `isolation/part-32.test.ts` (all in `packages/server/test`):
    their hand-made queues lacked `databaseId`, which the type `Queue` requires. Only that line was added. `part-32` is a
    tenant-isolation suite: for the reviewer.

Findings:

1. First full run: about 70 cases red in nine files, all from this step: the hand-made queues without `databaseId` and the
   three webhook cases above. Stopped after about 2,390 s and corrected; no failure was of another cause.
2. A scheduled job without a `ref` and without `loop` adds one waiting job per interval of the window, because `n + 1`
   (decided in the brief) never meets the key of an earlier start. After a window of 5 minutes the 60 s mail poll
   (`inbox/email/poll.ts`) can run about five times in a row. Not measured, and not changed.
3. The memory of 60 s is per process, as decided. Each worker process calls out once, and a drain that starts a new process
   every minute remembers nothing, so there a job may call once per pass.

Skipped: none.
