STATUS: DONE

# TS6CS09b: the drain pass, a starting worker, the staff worker and the feed's expiry leave a sleeping database alone, and the operator's switch

Sleeping is still off for everybody. Nothing here switches it on.

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS09b`: `ts6c-checks cases TS6CS09b: ok`; the new test file takes 7.5 s there (limit 12 s). No earlier case was changed.
- The full run: 57,977 passed, 48 skipped, 0 failed; typecheck, lint and check ok; 1,754 s. It was the second full run. The first had two failures in files this step does not touch: `packages/server-admin/test/plans/billing-policies.test.ts` (one case) and `tools/kpi/test/kpi.test.ts` (a hook at its 10 s limit). Both pass alone and are in `autobuild/FINDINGS.md` as TS6C-09b-1 and TS6C-09b-2. After the green run only the cause named in the second of those lines was corrected.

Verify: exit 0

Rule 14: nothing generic in this step

Decided: eight lines in docs/DECISIONS.md:
- what the drain passes remember of a database that is awake stands under the cursor of its note and means awake to every other reader; after ten minutes without a pass it is not used;
- with sleeping on, a pass reads the list of databases anew at its start and again before the question, and looks for a worker's heartbeat before it writes the note; when it cannot read the switch, the list or the note it logs one line, runs as if there were no sleep, and writes nothing;
- with sleeping off, a pass still reads the note of each dedicated database, to clear one that is left;
- a worker looks at a note once, when it first sees the database, takes a sleep over under its own id, and clears anything else once the database is open;
- the staff side's `db.sleep` and `db.wake` lines have `"kind":"staff"`;
- the staff lane asks for its own queue only, not for `dead` or schedules; the pointers of `jobs.due` count for it too;
- the column `sleep` of `list` stands at the end, for dedicated databases only;
- the word for all keeps the ids that are kept awake one by one.

## How it is proven

- `packages/jobs/test/sleep-others.test.ts` (11 cases) runs real queues on a scratch database behind a server that counts connections and bytes. Passes and workers take their clock from the file, and the times that stand in the database are moved with it. Two things are stand-ins: the loops of a queue begin with its first job, and `ensureQueues` is skipped because `beforeAll` ran it.
- `sleep-command:` runs the command on a scratch platform; six operators at once change six ids.
- `feed-expire-asleep:` runs the real rule of `@erp/jobs`, but the list, the switch and the notes it reads come from the test, not from a database. No case expires a real sleeping database.
- I broke the code in 22 places, one at a time; 18 were caught at once. A 19th (the touch seen at the start of a pass) is caught since I extended `sleep-drain-due:`. Three stay uncaught:
  - a sent scheduled job as activity of a drain pass: the same pass runs that job, which counts too;
  - the opening time in a fresh memory: without a claim every schedule is due anyway;
  - the staff lane leaving schedules out of its question: the tests give the workers no schedule, so **no test holds this one**.

Deviations:
- **The column `sleep` is missing for databases that are not dedicated.** The brief gives every line the column. An earlier case holds the whole line of a shared database, and earlier cases may not change.
- `docs/THREAT_MODEL.md` has a new row CF-TS6C-5, which the brief does not name: row CF-TS6C-4 says that a worker reads no note, and rows of before may not be changed.
- `packages/jobs/src/sleep.ts` got the reading, writing and log lines that worker and drain share, and `lane.ts` the question before a sleep, so neither exists twice.

Skipped: none. The step has no live check.

UI: none.

## For the reviewer

- **Can two processes disagree about a note for good?** No. A note counts for an hour at most and only until the next touch. The cases I found, each over within the hour:
  - one client worker sleeps while a second has the database open: the note says asleep although the second one serves it;
  - a pass writes its note in the moment between its look for a heartbeat and a worker's opening: the note says asleep about an open lane;
  - one worker wakes and clears the note while the second still sleeps: the note says awake.
- **Who clears the note of a worker that died?** The next worker or drain pass that opens the database. Without either it stops counting by itself.
- **Work without a touch that is left:** a staff job whose *process* died in its last attempt. pg-boss moves it to `dead` when it expires, no code of ours runs, and a sleeping client lane records the failure up to an hour late. The brief names two hand-overs and this is a third; I left it, since only the record is late.
- **Can a database miss its expiry for days?** Not by a note left behind: it counts for an hour at most, and a database that woke stays open for ten minutes or more. A note forged again and again could do it, but that needs SQL as `erp_client`, which can already stop the expiry of every database with the cursor `feed.expire`.
- For TS6CS15: the drain pass, not only a worker, writes `db.sleep` and `db.wake`, and a worker that takes over a sleep writes `db.sleep` again.
