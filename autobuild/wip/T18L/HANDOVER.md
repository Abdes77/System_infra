# Track T18L: hand-over note (30 December 2026, 22:15 UTC)

RESTS until Tuesday 5 January 2027, 21:00 UTC (the week's limit; the chain session calls). Nothing runs. The hourly check-in of
this track is switched off (not deleted): switch it on again when work goes on.

## Where it stands

23 of 26 steps closed; T18LS20 the last (597a67966e). The build is PAUSED ("main and repairs join"), no step is open.
Finished, reviewed, not on the branch as steps: T18LS21 and T18LS26 (its numbers of T18LS25 are missing). Not begun: T18LS25 (the acceptance).

- `stack-after-T18LS20.patch.gz`: three commits on the code of 597a67966e: T18LS21, "S21 links", T18LS26.
- `for-the-pause.patch`: two reviewed commits: the check `personal-tables` counts the ledger; `t18l-checks.mjs beside` runs its
  static checks one after another; `kept-kinds.test.ts` at the turn of a year. Protected inside a step: put them in at a pause.
- `helpers/`: scripts of this session and the text on top of each build report. Their folders (/home/user/pg2, wt-verify,
  wt-int) exist only in the container they were made in; `in.sh` needs a copy of the data folder of PostgreSQL in `pg2/data`.
- Reviews: `autobuild/reports/T18L{stack,order,pause}.review.md`, `T18LmergeMain4.review.md`, `T18LmergeMain5.review.md`.

## What runs have proved (30 December)

- K1 alone on the machine: 0 leaks of 4,928 cases without T18LS14 (316 s) and of 4,953 with it (291 s).
- Shared whole run, green at the fifth start; it proves T18LS08b, T18LS14, T18LS15, T18LS18, T18LS20:
  1. 166,879 passed, 2 red: a test that pins the text of `role-access.ts` (corrected in T18LS08b), and test databases that still
     listed the removed migration 1806 (make erp_test, erp_moved_* and erp_multi_* anew before a run).
  2. stopped: PostgreSQL had no connection left for a minute (100), three tests of main timed out.
  3. 166,880 passed, 1 red: undefined order of two equal balances in `isolation/part-18.test.ts` (corrected in T18LS15).
  4. stopped at 50 minutes, 1 red so far: `packages/market/test/hostile.test.ts` (main's, a limit of 5 ms under load; alone 148 of 148).
     Main had repaired it (58afd2692b); that commit is taken over unchanged (aaa472063c) and lies under the stack.
  5. GREEN: exit 0 in 5,289 s, run db11ab2a, 166,881 passed, 0 failed, on the stack's commit of T18LS20 (dd8890146e).
- The gates of the five steps: all passed. In both gates of T18LS14 the test set was red once and green when the gate repeated it, each
  time another test of main: `builder-access-rules.test.ts` met its limit of 5 s (all static checks beside the tests;
  `for-the-pause.patch` runs them one after another), and `screens-hostile.test.ts` replaced the digits 7654 inside a random id (main
  has the repair).
- `beside` of T18LS21: see the last line of this note.

NOT PROVED: a whole run of T18LS21 and T18LS26; anything together with main after 2f26226093; test:e2e, test:a11y, K2, K4, K6 and the
restore rehearsals on the final code (T18LS25).

## Next, in this order

1. `git fetch origin main`, read the board and the messages. The build stays paused for points 2 to 4.
2. `git am autobuild/wip/T18L/for-the-pause.patch` (an independent review has read it).
3. Merge main (the repaired `ab.mjs` is in it from 9a262aa7a4; conflicts on 30 December only in ARCHITECTURE, BUILD_REPORT, DECISIONS and FABLE_OWED;
   keep OUR plan.json, state.json, SPEC.md, PLAN_REVIEW.md), renumber the migration as below, independent review, `beside` of the ledger folders.
4. `commit_trailer` in `autobuild/plan.json` set to the running session, `node autobuild/ab.mjs replan`, commit, push, `node autobuild/ab.mjs resume`,
   `node autobuild/ab.mjs next`. No `takeover`.
5. T18LS21 from the patch; one whole run may prove T18LS21 with later steps (order 1214: on the last commit, each with its own review and
   its own checks green). T18LS25; T18LS26 (fill `TO FILL (T18LS25)`); close.

Before landing: `platform/4174_retained_kinds.sql` holds main's list of that moment plus `ledgeraccounts` (T15I adds `payments`, T16C
`stockledger`), under a number above the highest in main and above T15I's 4175, which runs after 4174 and writes a list without
`ledgeraccounts` (order 1205): renumber at the pause, main's six kinds plus `payments` plus `ledgeraccounts`. This folder goes away at the close.

## For the closing report

What TUI15 has to build and the texts it needs (report of T18LS20); the case `apps/admin/test/upgrade-choices.test.ts` handed on; the
points for T18A; K6: main's shell is 348 kB against 320 at our start, so `k6 compare` needs its ceiling line with the reason;
`e2e/README.md` lacks finance@acme.test; the connections of run 2 above; `advertising.test.ts` line 261 (main's) can go red at
the turn of a year; rows of `tools/checks/report.mjs` red from main; a leftover local database `erp_s15_scratch`.

`beside` of T18LS21 with its links tests, on this stack and with the script of `for-the-pause.patch` (17:59 UTC): exit 0 in 290 s, typecheck, lint,
`pnpm check` and 3,142 tests passed. With the old script, all four at once, three cases of one second each had met their limit of 5 s.
