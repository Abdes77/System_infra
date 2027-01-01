# TIMPU: hand-over

Track TIMPU: documents in the intake. Chain E's since 31 December 2026, branch `claude/final-build-timpu-e`. PARKED on 1 January 2027 (board order 1343).
Work goes on from 5 January (chains A, C, D) or 7 January, 21:00 UTC (chain E's account). No pull request. `intake.documents` stays off.

## Closed (4 of 16)

TIMPUS01a, TIMPUS01b, TIMPUS02, TIMPUS03a (`cf5264e46d`; whole verify exit 0 in 4,905 s). Main `2efc83bb8f` is merged (`b4ca37bd05`).
After TIMPUS03a the plan, the briefs and `timpu-gate.mjs` were corrected and independently reviewed (`19c479fa7c`): order 1263 is in the checks. `verify <id> packages` is a run
of the packages touched, all that use them and every test that reaches into them by path; whole runs stay at TIMPUS05, 08, 10, 12 and 13.
The reviewer's own addition to the script (it only adds tests to a run) was read by nobody else, and no real package run has been made yet.

## Half done: TIMPUS03b (built; NOT verified, NOT reviewed, not in the code)

- It stands in `TIMPUS03b.build.patch` beside this file, with the builder's report. Base: `19c479fa7c`.
- The builder reports: own tests 47 of 47, neighbours 262 of 262, all of `packages/server/test/intake` with its isolation files 8,293 of 8,293 (before a last edit of two test files), `phases`, `outside`, `fences` ok.
- DUE: the package run, the gate, the review (Opus, high), and the run again when the review repairs something.
- For the reviewer: two existing tests of `collect.test.ts` were changed (the brief now ends a second reading of the same bytes); `nextSource` in `store.ts` was changed outside "Owns".

## The next builder first

1. A new container: fetch the branch whole (`git fetch --unshallow`), `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. On another branch name: change `branch` in `autobuild/plan.json`
   before anything else, else `ab.mjs` refuses. A check-in of your own, then `node autobuild/ab.mjs takeover --lean` and `watchdog <id>`.
2. Merge main (bundle 3 with TIMPU3, pull request 368, when it is in) BEFORE `next`. Look that `autobuild/plan.json`, `state.json` and the briefs are still this track's and `autobuild/archive` is main's.
   Lists (`docs/DECISIONS.md`, `autobuild/FINDINGS.md`) conflict: keep both sides; `packages/db/test/tenant-tables.test.ts` has counts to add up. Then `pnpm install`, `pnpm db:migrate`.
3. `node autobuild/ab.mjs resume`, `next`. It issues the build of TIMPUS03b: start no agent, `git apply --3way autobuild/handoff/TIMPU/TIMPUS03b.build.patch` instead, then `git reset -q`.
   (`docs/DECISIONS.md` may conflict; put its lines beside the others of TIMPUS03a.)
4. `node autobuild/steps/timpu-gate.mjs wait TIMPUS03b` in the background: it makes the package run, about an hour. Then `node autobuild/ab.mjs gate --wait 540`, and its review as it prints.
5. At the boundary after it, run paused: bring what TIMPU3 left into the briefs (next section), `replan`, `resume`. Delete the patch.

## From TIMPU3 (its reports: `autobuild/archive/TIMPU3` once it is in main)

- The `PageSource` of this track has to state `hiddenText: 'none'` for photos too, else they are held back like scanned PDFs.
- TIMPU3-F1: a tall page with an empty top that lies upside down or on its side can end without rows and without a word to the person.
- TIMPU3-F2: an entry with very different boxes in two bands can stand twice, unmarked.
- TIMPU3 in main before TIMPUS10: a step that joins the picture pages comes after TIMPUS10 (`TIMPU-common.md`, "For the session").

## Later

- After TIMPUS08, and again after TIMPUS11: a Fable review (high, by an agent that did not see the work) of isolation and permissions. `autobuild/FABLE_OWED.md` has no line for TIMPUS01a to 03b: name them in the first one.
- TIMPUS10 needs TIMPUR in main (pull request 331), TIMPUS11 needs TIMPS: `ab.mjs pause` there and tell the chain session.
- TIMPS lists the runs that touch staged rows without `extract` (`intake/report.ts`, `intake/known.ts`): read, not tested; TIMPUS12 has a case for it.
- To the last report: a hosted server without a worker gives a job 12 s and reads no document (`reader_no_time`). A worker has to run before `intake.documents` is switched on.
- This folder goes when the track is closed.
