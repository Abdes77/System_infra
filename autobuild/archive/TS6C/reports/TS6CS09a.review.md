# Review of TS6CS09a

One problem found and fixed. No frozen contract file changed.

## Fixed

1. **A note whose clearing failed was never cleared (medium).** `packages/jobs/src/worker.ts`, `look()`. The brief (5.) has the note cleared after the woken lane wrote its heartbeat, and `docs/DECISIONS.md` says a clearing that fails is tried again at every look. That retry never ran: `look()` first called `fallAsleep` for every lane, which marks each one as `dozing` at once, and then skipped every database that was `dozing`. After one failed write the note said "asleep" about an open database until its touch changed or its time was over, an hour at most. Nothing reads notes yet, but the drain pass and the feed's expiry will (TS6CS09b).
   - Now a lane whose note still stands gets the clearing first, and is asked for its next work only at a look after the note is gone. So a late clearing cannot remove a newer note.
   - New case in `packages/jobs/test/sleep.test.ts`: "a note whose clearing fails is cleared at a later look, and the database can sleep again". It failed before the fix and passes after it.

## Noted, not changed

- **A platform that hangs (low).** The watch waits up to 10 s for a look before it checks the due times, so while the platform does not answer at all a due database can open up to 10 s late. A platform that refuses causes no such delay.
- **A closing lane with a job still running (low).** A database touched at that moment is served again only after the old lane has closed, normally at once, but after a job of up to its grace (25 s) in the worst case.
- **A handler that outlived its run.** The deviation in the builder's report is acceptable: `run.ts` is frozen, and it refuses every `ctx.commit` after the limit. Only a handler that writes past `ctx.commit` could leave work without a touch; it then waits an hour at most.
- **Sleeping databases in `jobs.serves:worker`.** This goes beyond the brief's "Out of scope", but TS6CS09b (2.) asks for the same, and it holds only while the watch read the platform in the last 30 s. Kept.

## The questions of the brief

- **The race.** Read from the code:
  - pointer committed before the question: the question finds it;
  - committed after it, touch in time or late: the first look after the touch lands, 10 s at most, and the opening;
  - touch throttled: the earlier touch is at most 60 s old, so it either restarts the ten minutes or differs from the note's and wakes the database;
  - touch failed: an hour at most, or the next touch.
- **Work the closing lane still takes.** A dispatch or schedule pass that ends during the closing counts as activity, and the lane opens again at once (`due`).
- **A lane with a job running or a retry waiting.** With a job running it is not asked, and `nextWork` counts active jobs as due now. With a retry waiting it sleeps only when that is 5 minutes away or more, and wakes for it.
- **Starving a schedule that waits.** No: each has its own time of the last real claim and may be claimed again after an hour.
- **Sleeping off.** Lanes and schedules take the path of `main`; the staff worker starts no watch, so its lanes never sleep.

## Checked

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS09a`: ok; the new test file takes 11.3 s (limit 15 s).
- `packages/jobs/test/sleep.test.ts` alone, three times after the fix: 17 of 17 each time.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- No full `pnpm verify`, as `autobuild/steps/TS6C-common.md` section 4 says.
- Also read: the note and switch parsing, the threat model row, the log lines (ids and reasons only) and the changed fixture. No copied file, no new dependency.
