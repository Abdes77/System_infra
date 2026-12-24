# Review of TS6CS09b

One problem found and fixed, one test added for a part the builder's report names as untested. No frozen contract file changed.

## Fixed

1. **The drain passes forgot every claim of a schedule that may wait (medium).** `packages/jobs/src/sleep.ts`, `parseDrainWatch`. The brief (1.) has the time of each schedule's last real claim kept between passes. A pass noted its own time (`seenAt`) at its start and a claim a few milliseconds later, and the next pass threw away every claim later than `seenAt`. With the clock of the product that is every claim. So on a dedicated database that may sleep, served by drain passes only, each `mayWait` schedule ran again whenever it was due, and each job it sent started the ten minutes again: one with a period of ten minutes or less kept the database awake for good. The tests give a pass one fixed time (`now`), so both times were equal there.
   - A claim now counts up to 60 s (`CLOCK_SLACK_MS`) after the start of its pass. One further ahead is still dropped.
   - New case in `packages/jobs/test/sleep-others.test.ts`: "a schedule that may wait is not claimed again by the next pass, by the clock of the product too". It runs passes without the seam `now`; it failed before the fix (2 runs, not 1) and passes after it.
2. **No test held that the staff lane leaves schedules out of its question (low).** New case in the same file: "the staff side is asked for its own queue only: …", on the real queue. The code was right.

## Noted, not changed

- **A staff job whose process died in its last attempt (low).** pg-boss moves it to `dead` when it expires, and nothing touches the database. While the client lane sleeps, the failure is recorded, and its event marked failed, up to an hour late. The brief names two hand-overs, not this one.
- **A dispatch pass that dies between sending a staff job and its touch (low).** The next pass finds the job already queued and sends no touch: the staff lane runs it an hour late at most.
- **Two machines whose clocks differ (low, from TS6CS09a).** `isAsleep` allows 60 s for a note's start but nothing for its end, so a reader whose clock is behind takes a new one-hour note for wrong until the difference has passed. That means awake: at most one needless opening.
- **The column `sleep` only for dedicated databases.** The builder's deviation is acceptable: an earlier case holds the whole line of a shared one.

## The questions of the brief

- **Can two processes disagree about a note for good?** No. A note ends at a touch or after an hour, and every process that opens the database clears it or writes over it. With two client workers whose sleeps overlap, each hour or so still has about ten minutes without a note.
- **Who clears the note of a worker that died?** The next worker or drain pass that opens the database. Without either it stops counting by itself.
- **Work one lane creates for the other without a touch.** Read `dispatch.ts`, `run.ts`, `rebuild.ts`, `schedules.ts`, `dead.ts` and the staff retry of a failure: only the first two notes above. A client pass counts a running job as due now (`nextWork`), so an overlapping pass does not put the database to sleep under it.
- **Can a database miss its expiry for days?** Not by a note left behind. A waking lasts ten minutes or more and the runs are 10 to 11 minutes apart, so a run can miss one waking, but the next one falls at another place in it. Only a note forged again and again could do it, which `CF-TS6C-5` says.

## Checked

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS09b`: ok, after the fix; the new test file takes 9.2 s (limit 12 s).
- `packages/jobs/test/sleep-others.test.ts` alone, three more times: 13 of 13 each time.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No full `pnpm verify`, as `autobuild/steps/TS6C-common.md` section 4 says.
- Also read: the switch command and its lock, the starting worker, the threat model row, and the log lines (ids, times and reasons only). No copied file, no new dependency, no second implementation of something the repository has.
