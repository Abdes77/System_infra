# TWS8S07t · One waiting run stands for all

## Outcome

However many leads came in, a workspace has one waiting run of `sites.entries.tell`, not one for each lead. Nothing is told twice, late or never because of it, and the figures for staff are those of the last change.

## Needs

S04n, S06n, main merged in. This step goes before S07n by order of the chain session (2 January 2027); it is a condition before `sites.forms` goes on for anybody.

## Read

- packages/server/src/sites/entries/tell.ts (whole), store.ts (`SITES_TELL_JOB`), job.ts, decide.ts, day.ts (who queues it); packages/server/test/sites/entries/tell.test.ts
- packages/jobs/src: run.ts (`again`, the number of a continuation, what a retry does), lane.ts, testing.ts; how another job lets one run stand for many (`git grep -n "again:" packages/server/src`), before you think of something new
- the rulings on notices in autobuild/handoff/TWS8/NOTES.md; the lines of TWS8S04n in docs/DECISIONS.md

## What is there now

Each entry that ends queues a run of its own. A run reads every untold entry, and while somebody was told a short while ago it asks to come again when that time is over. So with many leads on a day many runs wait for the same thing and each reads all of it.

## Interfaces

1. At most one run of a workspace waits for the time at which somebody may be told again. A run that finds another one waiting, or that could tell nothing before the same moment, ends without reading what the other will read. What a run that is not the waiting one costs does not grow with the number of untold entries.
2. Nothing is lost by it. The cases, each with a test: the entry that arrives while the waiting run is at work; two runs at the same moment in two processes; the waiting run killed (`SIGKILL`) before, during and after its telling; its job failed for good; the next moment gets EARLIER than the one that is waited for (the limit was raised, the day ended, another person is responsible who was told nothing yet); a workspace that was paused, or had its website feature off and on again; a deploy in which old runs still wait, which end quietly.
3. The rules on notices stay word for word: at most once in 5 minutes a person, on a day over its limit at most once an hour until the day ends, who shares an entry is told together; a first lead on a quiet day is told at once.
4. The figures for staff (`site_entries_waiting`, `site_entries_stuck`): after the last change the figure is the right one, also when two runs measure at once. A later reading never loses to an earlier one.
5. **Measured**, before and after, in the report: a workspace over its day's limit with 200, 1,000 and 4,000 leads in an hour: how many runs there were in that hour and the next ones, how many rows they read, how long they took together. After: the runs that read everything are as many as the notices, give or take a few; the cost of a lead does not grow with the leads before it. A test holds the count of runs and statements (never a time) for a small number, 50 against 200.

Prefer what is there (the job's own continuation, `told_at`, the notices, an advisory lock). If a mark must be stored, it is one additive tenant migration, 4511, with everything a new column or table needs (docs/HOWTO.md), and it can be too old without harm.

## Owns

packages/server/src/sites/entries/**, packages/server/test/sites/entries/**, packages/db/migrations/tenant/4511_* only if needed (and then the lists a table or column needs), docs/DECISIONS.md (end), docs/RUNBOOK.md (the part of this job, if it changes).

## Do not change

packages/jobs/**, packages/server/src/notifications/**, the door, the files of TWS1, TWS7 and TWS18, autobuild/plan.json, the briefs, tools/checks/**. If it cannot be done without a change in packages/jobs, stop and report BLOCKED with the reason and the change you would make.

## Done when

- `pnpm test packages/server/test/sites/entries` passes; each case of Interface 2 was red without its part of the code.
- typecheck, lint and check exit 0; `node tools/kpi/sites.mjs --only KWS8 --seed 7 --histories 100` is green.
- The table of Interface 5 is in the report.

## For the reviewer

You did not see the work and try to break it. Can an entry stay untold although somebody could be told: kill processes, turn the clock, change who is responsible, let two processes meet in every order? Can anybody be told twice? Count the runs yourself with 300 leads. Is a figure for staff ever left wrong after the last change? Break each guard once and see a test turn red. Read also the change of the plan described below. Run the step's tests, follow each new function to ALL its callers, and list what you ran and what you only read. If you change anything outside autobuild/ and docs/, say so in the first lines of your report.

**The plan (order 1574).** From this step on a green GitHub run on exactly the code that closes stands in place of the local package tests: autobuild/handoff/TWS8/run-check.sh, and the checks of S07t, S07n and S08n in autobuild/plan.json. The track session wrote it, so somebody else reads it: can the closing gate pass without a green run on this very code? Is any check of the step gone that no run covers? Say "the plan is right" or what is wrong; you do not change those files.

## Proving it

- **A refused command.** When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report it under 'Refused:' and end; the track session decides.
- `pg_ctlcluster 16 main start` first. Experiments use `erp_test`, never `erp_dev`. Made-up people under `.example.test`; nothing is sent to a real address. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite").
- The package tests run on GitHub; you run every test you wrote and every test that names a file you changed (`git grep -l <name> -- '*.test.ts*'`). Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S07t: `. The report (autobuild/reports/TWS8S07t.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has `Used:`, `Deviations:`, `Refused:` ("none" when nothing was), `Other tracks' files:` and `For the chain session:`, each at the beginning of a line.
- **The repository is public.** A way past a limit that is still open never goes into a file, a test name or a commit message: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push; the gate does that. Stop every server you started. Take every mutation out again.

## Out of scope

The attack on the rest (S07n), the documents (S08n), new notices.
