# TUP5S09a · Acceptance, first half: every reading on the finished source

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S09a`, which holds your full run to the source tree as it is. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S09a >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S09a-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S09a-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S09a`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

Every number of the track is read on the source as it will be merged and stands in docs/KPI_LOG.md with its date. Nothing is written about it here: TUP5S09b does that, so that a sentence corrected later makes no reading stale. This step has no review; its gate runs the suites itself.

`main` has been merged into the branch by the track session before this step (the closing asks for the readings "on the branch with the current `main` merged in"). Check it: `git merge-base --is-ancestor origin/main HEAD`; when it fails, say so under `For the chain session:` and go on. Do not merge yourself.

## Read

- autobuild/SPEC.md: "KPIs of this track"
- tools/kpi/personal.mjs (its options), `tail -n 5 docs/KPI_LOG.md` and `grep -n "| K1 |" docs/KPI_LOG.md | tail -n 2` (the form of a row)
- after a failure only: the log the gate names, and `grep -in "flak\|by chance" autobuild/FINDINGS.md` (the tests known to fail by chance)

## Owns

- autobuild/reports/TUP5S09a.md; rows added to docs/KPI_LOG.md. Written by commands: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json

## Do not change

The `protect` list: no code, no test, no tool, no other document. A failure is reported, not repaired.

## Interfaces

**Order.** One after the other, detached when it takes longer than a tool call may (as the gate note starts the verify), nothing beside it:

1. The full `pnpm verify` of the gate note.
2. `node autobuild/steps/tup5-checks.mjs surface`, `node tools/checks/frozen.mjs --reviewed`, and `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` (prints nothing).
3. `time pnpm check:selftest`; the matrix: `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/matrix.test.ts 'matrix'=17`; `time pnpm kpi:k1 --gate`; `time pnpm kpi:k2 --gate`.
4. Rows for KUP3, K1 and K2 at the end of docs/KPI_LOG.md, which no command writes: `| <date> | TUP5S09a | K1 | 0 leaks (<n> cases, 0 failed; …) | target met; pnpm kpi:k1 --gate, <s> s |`, from autobuild/kpi.json. KUP3 is the matrix run of point 3 and nothing else: `100 % (<n> of <n> matrix cases)`.

The gate then runs, in this order: the browser suite through `pnpm accept:run --only test:e2e --strict` (its own limit of 2,400 s and its least count of tests hold), K1, K2 and `node tools/kpi/personal.mjs --gate`, and compares the readings with the sources. You do not run the browser suite or personal.mjs yourself on the first try.

**When something is red** (this is a retry, or a command above failed): read its log, run that one test or suite once more, alone.
- Green alone: write both runs into the report, under `For the chain session:` too, and finish; the gate runs it again.
- Red again: first line `STATUS: BLOCKED`, with the paths of both logs, the failing title and the file you take for the cause. The one exception is a test whose name stands in the list of tests known to fail by chance **and** that this track's changes do not touch: name the line of autobuild/FINDINGS.md and go on. No limit is raised and no test skipped.

**Limits of the suites** (tools/accept/suites.json; the gate's own time limits are longer only so that a slow run still gives its number): K1 240 s, K2 100 s, self-test of the checks 70 s. The report has `K1 seconds: <n> of 240`, `K2 seconds: <n> of 100` and `Selftest: <n> of 70`; a number above its limit also goes under `For the chain session:`.

The report holds, each at the start of a line: `KUP3:`, `K1 seconds:`, `K2 seconds:`, `Selftest:`, `Frozen files:` (what frozen.mjs printed), `Deleted files:`, `For the chain session:` (`none` when there is nothing) and `Verify:`.

## Done when

- the full `pnpm verify` ran to exit 0 on this source, the merged `main` in it (gate note)
- `node autobuild/steps/tup5-checks.mjs lines TUP5S09a 'KUP3:' 'K1 seconds:' 'K2 seconds:' 'Selftest:' 'Frozen files:' 'Deleted files:' 'For the chain session:'` passes
- docs/KPI_LOG.md has a row of TUP5S09a for KUP3, K1 and K2
- `node autobuild/steps/tup5-checks.mjs surface` and `node tools/checks/frozen.mjs --reviewed` pass
- the gate's suites pass: the browser suite, K1, K2, `node tools/kpi/personal.mjs --gate`

## Out of scope

- Repairs (the track session makes a rescue step), documents (TUP5S09b), the merge of `main`, `pnpm kpi:jobs` (KUP13 measures the queues under the sweep).

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

`frozen.mjs --reviewed` needs the whole history: the track session ran `git fetch --unshallow`; if `git rev-parse --is-shallow-repository` says true, run it.

## After the second merge of main (25 December 2026, commit cb441ab8a; this wins over the text above)

The limit of the self-test is still 70 s. `pnpm kpi:k1 --gate` took 303 s as a whole command on this container after the merge, more than the 240 s of the suite in tools/accept/suites.json: write `K1 seconds:` with the number, measure `origin/main` alone once in a scratch clone if there is room, and put both numbers under `For the chain session:`. No limit is raised.

## After the third merge of main (25 December 2026, commit 117915a5c; this wins over the text above)

`pnpm kpi:k1 --gate` took 232 s as a whole command on 117915a5c (limit 240 s; 303 s after the second merge). That reading is old, and `main` has readings above 240 s since (section "After the fourth merge"): write `K1 seconds:` with the number whatever it is. `main` gives K1 and K2 five workers on four processors (tools/kpi/workers.ts); its own docs/acceptance/suites.json has K1 stopped at 240 s (FINDINGS.md: T15K-F5, TUI17-close-21). No limit is raised.

## After the fourth merge of main (25 December 2026, commit 2b04f9a59, `main` 1d977f9e2b; this wins over the text above)

- Least counts (tools/accept/suites.json): the browser suite 216, the a11y suite 31. The self-test runs 228 fixtures of 42 checks (tools/checks/index.json has 43 entries, one of them the self-test). When its last line says fewer, a fixture was lost: `STATUS: BLOCKED`.
- **K1 or K2 missed only on time** (`autobuild/CHAIN_F.md`, difference 9): every case passed, but the command took longer than the suite's limit. Run it once more directly to its end with nothing beside it, write both readings into the report, "missed on time, complete run passed" beside them and under `For the chain session:`, and go on. This holds for time alone: one failed case is red. K2 took 82 to 124 s on `main`. It does not hold for the self-test of the checks: above 70 s it goes under `For the chain session:` as before.
- The browser suite took 2,179.7 s of its 2,400 s at the last reading of `main`: nothing at all may run beside it.
- e2e/perf (`warm-start.spec.ts`) is not part of `pnpm test:e2e` (playwright.config.ts leaves it out; FINDINGS.md, K4-F3): its line in the list of tests known to fail by chance excuses nothing here.

## After the fifth merge of main (wins over the text above)

`main` d6a2ca746 was merged as 44252030f before TUP5S10a, not between TUP5S09 and this step; TUP5S10a made the first full verify on it. The check with `git merge-base --is-ancestor` stays: when `origin/main` went on since, say so under `For the chain session:` and go on.

- **K1 must see 138 tables**: `main`'s own reading is 137 of 137, and this track adds `personal_users`. The detail of K1 in autobuild/kpi.json, and the row you write, say 138 of 138. With 137 the new table was not looked at: `STATUS: BLOCKED`, also when no case failed. K1 and K2 in autobuild/kpi.json are `main`'s readings until this step runs.
- **All five readings of tools/kpi/personal.mjs are stale** by TUP5S10a (me.ts, perhaps kup4.mjs); the gate takes them again. KUP4 compares with a count made on `main` alone; the line `KUP4:` in autobuild/reports/TUP5S10a.md says which. When KUP4 is red by the number of statements only, write both numbers down and do not touch the constant.
- `frozen.mjs --reviewed`: the last record line of docs/contracts/configuration.md is one of `merge of:`; it names no review and needs none.
- The least counts and the counts of fixtures and checks can have grown by the merge (`knowledge-door` is new): read them in tools/accept/suites.json and tools/checks/index.json on the branch; a smaller number than above is never right.
- `surface` now also compares with the `main` merged last; `git fetch origin main` first, else it stops and says so.

## After the sixth merge of main (wins over the text above)

`main` 44bf6a0d12 was merged as 51eb6b3d66 after TUP5S10a (dca920f55); TUP5S09 made the first full verify on it.

- **K1 must see 141 tables**, not 138: `main`'s own reading is 140 of 140 (docs/KPI_LOG.md, row `TWS9head`), and this track adds `personal_users`. With 140 the new table was not looked at: `STATUS: BLOCKED`. The entries K1 and K2 of autobuild/kpi.json are `main`'s, and older than its last merges (137 tables), until this step runs.
- `main` read K1 in 251 s and K2 in 108 s on that state, both "missed on time, complete run passed": the rule for that (section "After the fourth merge") stands. No limit is raised.
- Least counts now: the browser suite 217, the a11y suite 34 (tools/accept/suites.json). `main` has two checks more, `url-can-parse` and `job-account`: read the counts of the self-test in tools/checks/index.json and tools/checks/fixtures; a smaller number than before is never right.
- **All five readings of tools/kpi/personal.mjs are stale**: `personal-sweep.ts` (its account) and `tools/kpi/personal/shared.mjs` are among their sources. TUP5S10a read KUP4 alone again (1.9 ms, 20 and 20 statements), before this merge. KUP7, KUP8, KUP13 and QUIET have **never run** with its changed `kpiEnv()` (`NODE_ENV: 'test'`, also for the migration `onDatabase` starts): when one ends without a reading, look there first. KUP13 is the one to look at: the schedules of jobs changed (packages/jobs/src/schedules.ts). For KUP4 (TUP5S10a counted 20 and 20 on `main` d6a2ca746 too), `main` may have changed the number of statements of `config.resolved` and `me.get` once more: red by the number only means both numbers are written down, and the constant is not touched.

## After the seventh and eighth merge of main (29 December 2026; wins over the text above)

`main` 5067f0a71 was merged as ea1307453f (reports/TUP5M5.md; TUP5S09's review made the full verify on it, 7,167 s), `main` 6e466b920 as bc32cd4bb5 (reports/TUP5M6.md); TUP5S09c then repaired `pnpm rehearse:restore`. This step makes the first full verify on that tree. `origin/main` has gone on since: say so and go on; the last merge is made when the pull request is at the head of the lane.

- **K1 must see 156 tables**, not 141: `main`'s own reading is 155 of 155 (autobuild/kpi.json, until this step runs), and this track adds `personal_users`. With 155 the new table was not looked at: `STATUS: BLOCKED`.
- All five readings of tools/kpi/personal.mjs are older than these merges; the gate takes them again. The other remarks of the section before (K1 and K2 missed only on time, statements of KUP4) stand.
- packages/server/test/sites/door/counters.test.ts was red by time between 22:30 and 23:00 UTC; its repair came with order 994. Red there in that half hour only: run it alone after 23:00, write both runs down.
- Wait for the full verify with the waiting command of the gate note; it takes about two hours.

## After the ninth merge of main (wins over the text above)

`main` 29de9b5ee was merged as a1f0b6325f (29 December 2026; autobuild/reports/TUP5M7.md). The first full verify of this step, before that merge, was red on one case only: `sleep-product-schedules` in packages/jobs/test/sleep.test.ts (exit 1 in 6901 s; green alone). Main repaired the case (TVSP2, pull request 196); the file is main's, unchanged. Name that first run in the report. The run that counts is a new full verify on the merged tree.

- **K1 must see 158 tables**, not 156: main alone has 157 (autobuild/kpi.json, until this step runs; main's own two new ones are `shared_screens` and `shared_screen_opens`), and this track adds `personal_users`. With 157 the new table was not looked at: `STATUS: BLOCKED`.
- Limits (tools/accept/suites.json): the self-test of the checks has **45 s** now, no longer 70: write `Selftest: <n> of 45`. K1 240 s and K2 100 s are unchanged; main read K1 in 289 s ("missed on time, complete run passed", that rule stands) and K2 in 96 s.
- Least counts: the browser suite 217, the a11y suite **46** (was 34). The self-test runs 267 fixtures of 47 checks (tools/checks/index.json has 48 entries); fewer: `STATUS: BLOCKED`.
- All five readings of tools/kpi/personal.mjs are older than the sources (now `sources 0d668a07ee7cfe90`); the gate takes them again.
- Known to be red by chance on a busy machine, main's own test, not touched by this track: apps/client/test/shared-list.test.tsx, "asks once at a visit, and once more at the next, whatever was loaded before", `expected 4 to be 3` (autobuild/FINDINGS.md, TUP5-F8). Run it alone, write both runs down.
- The clause of the personal layer in docs/contracts/permissions.md is **5.9** now; main took 5.8 for the shared screen.
- `node autobuild/steps/tup5-checks.mjs verify TUP5S09a` is unchanged: `pnpm verify` without arguments is still the whole gate.

## After the tenth and eleventh merge of main (30 December 2026; wins over the text above)

`main` 13d894911 was merged as f227c0281a and `main` 79c123d8e2 right after the early readings (only records and the lists of feature keys settled by hand). Four full verifies before that ended red or were stopped, each on tests of `main` alone: sleep.test.ts (repaired in `main`), ads-wire-google media.test.ts once (finding TUP5-F9), sites/door/review-order41.test.ts twice (TUP5-F10, repaired in `main` 79c123d8e2). Name them under `For the chain session:`.

The track session starts the full verify and waits for it; you do not start it. When you are started, `.tmp/TUP5S09a-verify.log` has its last line: begin with `node autobuild/steps/tup5-checks.mjs verified TUP5S09a` (it still asks for the report's line `Verify:`), then points 2 to 4 and the report. Early readings on the tree before the last merge, taken by the track session: K1 0 leaks, 4,655 cases, 158 of 158 tables, 299 s; K2 100 %, 111 s; the five personal KPIs met; 235 browser tests passed in 35.2 minutes. They are no readings of this step.

**On attempt 2.** The gate discarded attempt 1 only because the track session itself had changed this brief and carried the repair d4d0c906c of `main`'s test while the step was open. The readings and the report of attempt 1 (autobuild/reports/TUP5S09a.md, docs/KPI_LOG.md) are of this same source and stay: check that `node autobuild/steps/tup5-checks.mjs verified TUP5S09a`, `lines` and `surface` pass and that the three rows stand once in docs/KPI_LOG.md, add one line on attempt 1 to the report, and end. Do not run K1, K2 or the verify again.
