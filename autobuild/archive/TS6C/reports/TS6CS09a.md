STATUS: DONE

# TS6CS09a: an idle dedicated database sleeps, and wakes in time (the worker lane)

Once an operator switches it on, the client worker closes the lane of a dedicated database after ten idle minutes and opens it again when its next work is due, after a new touch, after an hour, or when it is switched off. While it sleeps the worker sends that database nothing. With sleeping off (the default) lanes and schedules run as before.

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS09a`: `ts6c-checks cases TS6CS09a: ok`, run twice on the final code. The new test file takes 11.1 s and 11.7 s (limit 15 s). No earlier test was changed.
- The full run, started once, with nothing beside it: 57,960 passed, 48 skipped, 0 failed; typecheck, lint and check ok; 1,752 s.

KDB9: queries while asleep 0; wake after touch 10 s; pointers lost 0

Verify: exit 0

Rule 14: nothing generic in this step

How the `KDB9:` numbers were taken:
- **Queries.** Every URL of the database leads through a small TCP proxy. From the closing of the lane to the wake: 0 connections open, 0 new, 0 bytes. The hour is an injected clock; 1.1 s of it are real, longer than pg-boss's timers in the test (1 s).
- **Wake.** The product's 10 s interval on a fake clock, in steps of 1 s, with the touch right after a look: the longest wait. The queue in that case is a stand-in, so the opening of a real one comes on top (about 50 ms here, on a local database).
- **Pointers.** 54 pointers: before, twice during, just after falling asleep, and 50 due while asleep. Each ran once.

Decided: eight lines in docs/DECISIONS.md:
- the look of the watch is itself the fresh read of `touched_at` before the question, and the watch also wakes at the exact due time between two looks;
- a switch the platform does not answer is a failed look, not "off"; only a missing or malformed cursor is "off";
- a due database wakes although the last list failed (TS6CS08 opens nothing then), unless a successful look showed it out of service;
- sleeping databases are named in `jobs.serves:<kind>` while the watch works;
- activity during the question or the writing of the note gives the sleep up; a sent scheduled job counts as activity;
- without its note no database sleeps; an empty cursor clears a note; its times are milliseconds;
- jobs run inside `withoutTouch` only while their database may sleep;
- four test seams of `startWorker`: `now`, `touchPollMs`, `dispatchEveryMs`, `scheduleEveryMs`.

## How it is proven

- All tags are in `packages/jobs/test/sleep.test.ts` (16 cases). The `kdb9-` cases but the interval one, `sleep-late-write:`, `sleep-list-fails:` and `sleep-product-schedules:` use a real queue on a scratch database. The others use a queue that only keeps schedules.
- In the real-queue cases the test moves the times that stand in the database together with the injected clock, starts pg-boss's loops with the first job or after 200 ms, and ends the idle `getTenantDb` pools by hand (the real 20 s do not pass).
- `sleep-product-schedules:` runs `registerServerJobs()` for a tenant with the CRM template, bound, and one confirmed booking a day ahead. Each of the five `mayWait` schedules ran once.
- I broke the code in 19 places, one at a time; 18 were caught, two of them only after I tightened the cases. The one left drops the activity mark at the start of a job; its end and the claimed pointer mark the same moment.
- `docs/THREAT_MODEL.md` has the new row CF-TS6C-4.

Deviations:
- **Sleeping databases in `jobs.serves:<kind>`.** The brief says the drain pass keeps opening every database until TS6CS09b. With this it leaves alone those a live worker watches. The review notes of TS6CS08 ask for it and TS6CS09b counts on it. It is one line in `say()` of `worker.ts`.
- **A handler that outlived its run.** The brief counts it as a job that runs. The lane sees only `runJob`, which gives up on a handler after 20 s, and `run.ts` is frozen. A handler that ignores its abort signal for more than ten minutes would not keep the lane open, and its later writes send no touch.
- The fixture `registry-databases.ts` got a counting proxy, a query helper and a prefix per test file, because it drops leftovers by prefix and two files now run at once.

Skipped: none. The step has no live check.

UI: none.

## For the reviewer

Longest delay in each race, with the database asleep or falling asleep:
- pointer committed before the question's query: none, the question finds it;
- committed after it, touch in time or late: the next look after the touch lands, 10 s at most, and the opening;
- touch throttled: the earlier touch is at most 60 s old, so it is either new to the look before the question (the ten minutes start again) or wakes the database at the next look;
- touch failed or lost: an hour at most (reason `check`), or the next touch.

A lane does not sleep with a job running (its own count, and `nextWork` counts active jobs as due now). With a retry waiting it sleeps only when that is 5 minutes away or more, and wakes for it. A schedule that waits is claimed at least once an hour while a lane stays open.

For TS6CS09b:
- A worker that starts opens every database and does not clear a note a dead worker left; nothing reads notes yet.
- With two workers, one that wakes clears the note of the other (there is one cursor per kind and database). That only means "awake".
- If a worker dies between a job's untouched write and its dispatch while a second worker has the database asleep, that pointer waits an hour at most.
