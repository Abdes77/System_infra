# TUP5S08a · Measuring: KUP4, KUP7, KUP8, KUP13 and the quiet list

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S08a`, which holds your full run to the source tree as it is, and `... reviewed TUP5S08a`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S08a >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S08a-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S08a-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S08a`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

Each number the spec promises has a command that measures it on a real database and real processes, and a first reading. This step's gate runs them, and the acceptance step again.

## Read

- autobuild/SPEC.md: "KPIs of this track", Q47.5, Q47.9, last sentence of Q47.14; docs/design/part-47.md sections 11 and 12
- tools/kpi/personal.mjs (the runner of TUP5S02), tools/kpi/lib.mjs, tools/kpi/jobs.mjs with jobs-worker.ts (a database of its own, real workers, SIGKILL, waiting times), tools/kpi/limits-child.ts and tools/kpi/feed-run.ts (the API in a process outside Vitest), tools/kpi/feed-db-count.ts (counts statements)
- packages/db/src/env.ts lines 205 to 225 (targets), packages/server/src/personal/load.ts, sweep.ts, forget.ts, switch.ts; the line `Statements:` of autobuild/reports/TUP5S05.md and TUP5S05a.md (nothing else of them)

## Owns

- tools/kpi/personal/kup4.mjs, kup7.mjs, kup8.mjs, kup13.mjs, quiet.mjs and their helpers (new, in that folder); tools/kpi/test/personal-measures.test.ts (new)
- packages/server/src/personal/load.ts, sweep.ts, forget.ts: only when a measure misses its target, with a case beside the change; docs/DECISIONS.md (`- TUP5S08a:` lines). Written by commands: autobuild/kpi.json, docs/KPI_LOG.md

## Do not change

The `protect` list. No target, size, cap or timeout is changed to get a pass. tools/kpi/jobs.mjs and packages/db/src/env.ts stay: use the target `jobs` (database `erp_jobs_kpi`), which `pnpm kpi:jobs` makes anew each time, and make it anew yourself.

## Interfaces

The targets, word for word:

| KPI | Target |
| --- | --- |
| KUP4, first half | "features off: 0 statements and 0 requests more; on, user without a layer: `config.resolved` ≤ 3 ms more at p95; `me.get` unchanged" |
| KUP7, first half | "killed at each point and run twice: same end; a run ends within 60 s and goes on in the next; time a user measured first, the gate set at twice the reading, at most 100 ms" |
| KUP8 | "the server refuses and leaves out: ≤ 30 s one tenant, ≤ 10 s all. An open browser shows the role's app after the stop or a feature taken away: ≤ 75 s, with `changes.feed` ≤ 345 s, at once after a refused call; after the tenant's setting ≤ 60 s with `changes.feed`, without it at the next start or refused call" |
| KUP13 | "5,000 tenants, one in ten with 40 users of the part: the 5,000 daily jobs of one worker take ≤ 15 min in all, measured on 500 and said so; the queue's other jobs keep the waiting time of `pnpm kpi:jobs`" |
| QUIET | "10,000 hidden rows in front of a page do not make it slower than 200 ms at p95" |

- **KUP4**: two tenants alike but for the features, one warm process; `config.resolved` and `me.get` of the two called in turn, call by call, after a warm-up (at least 300 each), so that a stall weighs on both; the difference of the two p95. Statements are counted, not timed: with the features off `config.resolved` and `me.get` send exactly as many as the code before this track: the two numbers (a) of the lines `Statements:` stand in kup4.mjs as constants with the commit 640ee88df beside them. With a feature on `me.get` may add at most one shared reading of the switch
  in 5 s for the whole process. If 3 ms is missed, first find where the time goes; the allowed way out is a memory of the tenant's settings of at most 5 s in load.ts (TUP5S05). The requests of the browser are proven by apps/client/test/shell-personal.test.tsx; say so in `detail`.
- **KUP7**, two halves. *Kills*: the queue cannot carry them (a killed job is given out again only after 30 s, and 5 times in all), so a small tenant of 6 users (2 gone for 40 days, 1 newly gone, 1 back again, 2 members) with a part of the harness's own, chosen so that each kind of commit occurs (mark, unmark, delete, forget, stamp). A child process calls `sweepRun` with a job context made as the runner makes it;
  the harness counts the commits of an undisturbed run, that is the number of kill points, and prints it; then for each point a fresh tenant alike, SIGKILL right after that commit (as jobs.mjs shows when a kill counts), and the harness itself starts the next run until one ends `done`. The end state equals the undisturbed one, byte for byte but for times and ids. Fewer than 8 points, or a kill that
  came after the end, is no reading. *Undisturbed*: one worker on the real `bulk` queue, 250 users, 25 of them gone for 40 days, started by `runSchedules` or `queue.send` with `ref: null`, never `enqueueJob` (TUP5S07): the longest run and the time a user. Measure the time a user first, then write the gate into the file at twice the reading, at most 100 ms, with the reading, the date and the machine beside it.
- **KUP8**, the server: a second process that has everything warm; the switch set by the staff procedure's own function, the time until `config.resolved` leaves `personal.can` off, `me.get` leaves the keys out and `personalCaller` refuses; the feature taken from one tenant, the same; the tenant's setting, the same. Three times each, the worst counts. The browser: run
  `pnpm test apps/client/test/shell-personal.test.tsx` and take its result (fake time); `detail` says which half is measured and which is proven by test.
- **KUP13**: 500 tenants, 50 of them with 40 users; one worker; the seconds for the 500 jobs × 10 against 900 s, with "measured on 500" in `detail`; the 40 users have a part of the harness that reads and writes a row for each, so that the work is real; the jobs come from `runSchedules`. Meanwhile probe jobs that only note their start are queued at a steady rate on three places: `interactive`, `automation`, and `bulk` of a tenant that is not among the 500. Each place gives its own p95 in `detail` and at least 100 samples, else there is no reading.
  `interactive` and `automation` keep the limits of KJ2 and KJ3 (import the numbers from tools/kpi/jobs.mjs, do not repeat them) and decide the verdict. `bulk` works 2 jobs at a time in order, so a probe there can wait behind the sweep: its p95 against the same limit is written as met or missed, and a miss goes under `For the chain session:` with the number, not into the verdict (the spec speaks of "the queue's other jobs", and the queue has no order of precedence this track may change).
- **QUIET**: a tenant with 10,000 `personal.changed` rows newer than 100 ordinary rows; 200 readings of the first page as the admin's list reads it, in the new log table; p95.
- Each measure stops its workers and leaves no process, also when it fails; each prints what it does in one line a stage; none takes more than about 5 minutes (say why if one must). They run one at a time and alone.
- personal-measures.test.ts titles start `measure`: the pure parts (p95, scaling, the verdict of each measure at, above and below its target, a measure that saw nothing is no pass). It starts no worker.
- Rule 14: the helpers of tools/kpi are reused; no load tool is added.

Run each measure once by hand and write its line into the report: `KUP4:`, `KUP7:`, `KUP8:`, `KUP13:`, `QUIET:`, with the numbers. The gate runs all five again with `--gate`: leave the machine quiet.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases tools/kpi/test/personal-measures.test.ts 'measure=10'` passes
- `node tools/kpi/personal.mjs --only KUP4,KUP7,KUP8,KUP13,QUIET --gate` exits 0, alone, within 30 minutes, and the report has the five lines
- `node autobuild/steps/tup5-checks.mjs readings KUP4 KUP7 KUP8 KUP13 QUIET` passes (each reading is of the sources as they are)
- `pnpm test tools/kpi/test/personal.test.ts` passes
- `node autobuild/steps/tup5-checks.mjs surface` passes; the report also has the lines `Rule 14:` and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S08a` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Here a planted fault must turn a **measure** red: a `pg_sleep(0.01)` in `loadPersonal`; the switch's cache at 30 s; a sweep that stamps a user before their part ran; the final lock of `forgetPersonal` left out (say whether KUP7 sees it); `reader: 'tenant'` filtered after the page was read. Run KUP4 and QUIET yourself. Does a measure pass when it measured nothing, or a kill that came too late? Are the numbers in the report those of
autobuild/kpi.json?

## Out of scope

- The second halves of KUP4 and KUP7 (TUP1, TUP2), other KPIs, an entry in tools/accept/suites.json.

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

The constants of kup4.mjs name commit aaffa6cca, not 640ee88df (see the reports of TUP5S05 and TUP5S05a). The suite limit of `kpi:jobs` is 490 s, not 600.

## After the second merge of main (25 December 2026, commit cb441ab8a; this wins over the text above)

Nothing this brief names was moved. The constants of KUP4 (`Statements:` of TUP5S05 and TUP5S05a, counted on aaffa6cca) should still hold; count both once more on the merged code with the features off, and if a number differs, find out whether main or this track moved it before you write it down. Your reviewer also reads the merge: `git show --remerge-diff cb441ab8a -- apps packages`, above all apps/client/src/api.ts (`readMe`), apps/client/src/views/shell.tsx and packages/runtime/src/data/index.ts (`ownerOf`), resolved by hand.
